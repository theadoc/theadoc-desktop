from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import tempfile
import unittest
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from academic import artifact_for
import mirror
from mirror import apply_files, key_to_path, path_to_key, plan, scan

NOW = datetime(2026, 12, 9, 12, 0, 0, tzinfo=timezone.utc)


def note_key(id):
    return 'gestalt/["note","' + id + '"]'


def group(key, *versions):
    return {"key": key, "versions": [
        {"ids": [v[0]], "value": v[1], "files": v[2] if len(v) > 2 else [], "deleted": v[1] is None}
        for v in versions]}


class KeysTest(unittest.TestCase):
    def test_round_trip(self):
        keys = [
            note_key(str(uuid4())),
            'gestalt/["card","' + str(uuid4()) + '"]',
            'gestalt/["artifact","name:74686561646f63"]',
            'gestalt/["gestalter-inbox-text","abc"]',
            'gestalt/["unknown-kind","abc"]',
            'gestalt/["note","name-looking"]',
            'gestalt/["learningEvent","' + str(uuid4()) + '"]',
            'odd/view.files/x',
            'theadoc/opened/v1/"world-map"',
            "todos/202612081200", "todos/schema", "calendar/x",
            "notes", "notes/plain", "learningEvents/x/y", "cards",
            ".hidden/x", "a//b", "", "a.files/b", "a/b.files", "%25", "ü/ß",
        ]
        paths = set()
        for key in keys:
            path = key_to_path(key)
            self.assertEqual(path_to_key(path), key, path)
            paths.add(path)
        self.assertEqual(len(paths), len(keys))

    def test_core_paths_are_readable(self):
        id = str(uuid4())
        self.assertEqual(key_to_path(note_key(id)), f"notes/{id}.json")
        self.assertEqual(key_to_path('gestalt/["topic","name:62"]'), "topics/name-62.json")
        self.assertEqual(key_to_path('gestalt/["learningEvent","' + id + '"]'), f"learningEvents/{id}.json")
        self.assertEqual(key_to_path("todos/202612081200"), "todos/202612081200.json")

    def test_non_records(self):
        for path in [".stignore.json", "notes/.x.json.tmp", "notes/a.sync-conflict-20261209-120000-mac.json",
                     "notes/a.md", "todos/.x.json", "notes/a.files/0", "a.files/0.json", "notes/x/y.json",
                     "learningEvents/x/y.json", "notes", "%XY.json", "a%41.json", ".dot/approved.json"]:
            self.assertIsNone(path_to_key(path), path)


class CheckTest(unittest.TestCase):
    def test_learning_events_are_written_once(self):
        id = str(uuid4())
        key = 'gestalt/["learningEvent","' + id + '"]'
        event = {"kind": "learningEvent", "id": id, "at": 1765440000000, "about": [{"ref": "card:x"}],
                 "score": 1, "source": "j2/cards"}
        self.assertIsNone(mirror.check(key, event, None))
        self.assertIsNone(mirror.check(key, event, {"value": event}))
        self.assertIn("never changed", mirror.check(key, {**event, "score": -2}, {"value": event}))
        self.assertIn("UUIDv4", mirror.check('gestalt/["learningEvent","x"]', {**event, "id": "x"}, None))


class PlanTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.folder = Path(self.directory.name)
        self.base = {}

    def write(self, rel, value):
        path = self.folder / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(value if isinstance(value, str) else json.dumps(value))

    def run_pass(self, groups, mode="normal"):
        result = plan(groups, scan(self.folder), self.base, mode, NOW)
        if result.get("paused"):
            return result
        apply_files(self.folder, result)
        self.base.update(result["base"])
        for change in result["olymp"]:  # What writeBatch would do, with a predictable head id.
            self.base[change["key"]] = {"ids": ["pushed-" + change["key"]], "hash": change["hash"]}
        return result

    def note(self, text="hello", id=None):
        id = id or str(uuid4())
        return id, {"kind": "note", "id": id, "text": text}

    def test_first_run_copies_both_ways(self):
        id, value = self.note()
        self.write("todos/1.json", {"title": "t", "done": False})
        result = self.run_pass([group(note_key(id), ("h1", value))])
        self.assertEqual(json.loads((self.folder / f"notes/{id}.json").read_text()), value)
        self.assertEqual([(c["key"], c["value"]) for c in result["olymp"]],
                         [("todos/1", {"title": "t", "done": False})])
        self.assertEqual(result["olymp"][0]["observed"], [])

    def test_olymp_edit_writes_the_file(self):
        id, value = self.note()
        self.run_pass([group(note_key(id), ("h1", value))])
        edited = {**value, "text": "edited"}
        result = self.run_pass([group(note_key(id), ("h2", edited))])
        self.assertEqual(result["olymp"], [])
        self.assertEqual(json.loads((self.folder / f"notes/{id}.json").read_text()), edited)

    def test_folder_edit_pushes_with_observed_heads_and_keeps_files(self):
        id, value = self.note()
        value["attachments"] = [{"id": str(uuid4()), "mediaType": "image/png"}]
        self.run_pass([group(note_key(id), ("h1", value, [["chunk"]]))])
        self.write(f"notes/{id}.json", {**value, "text": "from the Mac", "extra": "kept"})
        result = self.run_pass([group(note_key(id), ("h1", value, [["chunk"]]))])
        [change] = result["olymp"]
        self.assertEqual(change["observed"], ["h1"])
        self.assertEqual(change["files"], [["chunk"]])
        self.assertEqual(change["value"]["extra"], "kept")

    def test_reformatting_is_not_an_edit(self):
        id, value = self.note()
        groups = [group(note_key(id), ("h1", value))]
        self.run_pass(groups)
        self.write(f"notes/{id}.json", json.dumps(value, indent=8, sort_keys=True))
        self.assertEqual(self.run_pass(groups)["olymp"], [])

    def test_same_edit_on_both_sides_just_updates_the_base(self):
        id, value = self.note()
        self.run_pass([group(note_key(id), ("h1", value))])
        edited = {**value, "text": "same"}
        self.write(f"notes/{id}.json", edited)
        result = self.run_pass([group(note_key(id), ("h2", edited))])
        self.assertEqual((result["olymp"], result["files"], result["copies"]), ([], [], []))
        self.assertEqual(self.base[note_key(id)]["ids"], ["h2"])

    def test_different_edits_keep_the_folder_version_as_a_conflict_copy(self):
        id, value = self.note()
        self.run_pass([group(note_key(id), ("h1", value))])
        self.write(f"notes/{id}.json", {**value, "text": "folder"})
        result = self.run_pass([group(note_key(id), ("h2", {**value, "text": "olymp"}))])
        self.assertEqual(result["olymp"], [])
        self.assertEqual(json.loads((self.folder / f"notes/{id}.json").read_text())["text"], "olymp")
        copy = self.folder / f"notes/{id}.sync-conflict-20261209-120000-folder.json"
        self.assertEqual(json.loads(copy.read_text())["text"], "folder")
        self.assertEqual(result["conflicts"], 1)

    def test_olymp_versions_become_copies_and_a_folder_edit_resolves_them(self):
        id, value = self.note()
        groups = [group(note_key(id), ("a", {**value, "text": "one"}), ("b", {**value, "text": "two"}))]
        result = self.run_pass(groups)
        self.assertEqual(result["conflicts"], 1)
        self.assertEqual(len(list(self.folder.glob("notes/*.sync-conflict-*-theadoc.json"))), 1)
        self.write(f"notes/{id}.json", {**value, "text": "merged"})
        [change] = self.run_pass(groups)["olymp"]
        self.assertEqual(change["observed"], ["a", "b"])

    def test_deletions_become_tombstones_and_tombstones_delete_files(self):
        first, a = self.note()
        second, b = self.note()
        groups = [group(note_key(first), ("h1", a)), group(note_key(second), ("h2", b))]
        self.run_pass(groups)
        (self.folder / f"notes/{first}.json").unlink()
        [change] = self.run_pass(groups)["olymp"]
        self.assertEqual((change["key"], change["deleted"], change["observed"]), (note_key(first), True, ["h1"]))
        self.run_pass([group(note_key(first), ("t", None)), group(note_key(second), ("h3", None))])
        self.assertFalse((self.folder / f"notes/{second}.json").exists())

    def test_edit_beats_a_remote_deletion_as_a_copy(self):
        id, value = self.note()
        self.run_pass([group(note_key(id), ("h1", value))])
        self.write(f"notes/{id}.json", {**value, "text": "keep me"})
        self.run_pass([group(note_key(id), ("t", None))])
        self.assertFalse((self.folder / f"notes/{id}.json").exists())
        self.assertEqual(len(list(self.folder.glob("notes/*-folder.json"))), 1)

    def test_mass_deletion_pauses_then_applies_or_restores(self):
        notes = [self.note() for _ in range(30)]
        groups = [group(note_key(id), ("h" + id, value)) for id, value in notes]
        self.run_pass(groups)
        for id, _ in notes:
            (self.folder / f"notes/{id}.json").unlink()
        paused = self.run_pass(groups)
        self.assertEqual(paused["paused"], 30)
        self.assertEqual(self.run_pass(groups, "restore")["olymp"], [])
        self.assertEqual(len(list(self.folder.glob("notes/*.json"))), 30)
        for id, _ in notes:
            (self.folder / f"notes/{id}.json").unlink()
        self.assertEqual(len(self.run_pass(groups, "apply")["olymp"]), 30)

    def test_few_deletions_pass_the_guard(self):
        notes = [self.note() for _ in range(30)]
        groups = [group(note_key(id), ("h" + id, value)) for id, value in notes]
        self.run_pass(groups)
        for id, _ in notes[:2]:
            (self.folder / f"notes/{id}.json").unlink()
        self.assertEqual(len(self.run_pass(groups)["olymp"]), 2)

    def test_bad_files_are_refused(self):
        id = str(uuid4())
        self.write("todos/broken.json", "{not json")
        self.write(f"notes/{id}.json", {"kind": "note", "id": str(uuid4()), "text": "wrong id"})
        self.write("notes/not-a-uuid.json", {"kind": "note", "id": "not-a-uuid", "text": "x"})
        self.write("artifacts/name-61.json", {"kind": "artifact", "id": "name:61", "name": "b"})
        result = self.run_pass([])
        self.assertEqual(result["olymp"], [])
        self.assertEqual(len(result["refused"]), 4)

    def test_valid_artifact_and_attachment_rules(self):
        artifact = artifact_for("Some book")
        self.write(f"artifacts/{key_to_path('gestalt/[\"artifact\",\"' + artifact['id'] + '\"]').split('/')[1]}",
                   artifact)
        id, value = self.note()
        value["attachments"] = [{"id": str(uuid4()), "mediaType": "image/png"}]
        self.write(f"notes/{id}.json", value)
        result = self.run_pass([])
        self.assertEqual([c["key"].split('"')[1] for c in result["olymp"]], ["artifact"])
        self.assertEqual(result["refused"][0]["reason"], "Images can't be added, removed or changed in the folder.")

    def test_attachments_are_written_one_way(self):
        id, value = self.note()
        result = plan([group(note_key(id), ("h1", value, [["c1"], ["c2"]]))], {}, {}, now=NOW)
        self.assertEqual(result["attachments"], [{"path": f"notes/{id}.files", "files": [["c1"], ["c2"]]}])
        apply_files(self.folder, result, {f"notes/{id}.files": [b"one", b"two"]})
        self.assertEqual((self.folder / f"notes/{id}.files/1").read_bytes(), b"two")
        self.assertEqual(scan(self.folder).keys(), {note_key(id)})

    def test_paths_cannot_leave_the_folder(self):
        with self.assertRaises(ValueError):
            apply_files(self.folder, {"files": [{"path": "../x.json", "content": "{}"}], "copies": [], "deletes": []})


if __name__ == "__main__":
    unittest.main()
