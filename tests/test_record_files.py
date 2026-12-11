"""Record files follow theadoc-core's one rule, checked against its fixtures."""
import base64
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from record_files import image_ids
from replica import AccountStore
from store import Store

CORE = Path(__file__).resolve().parents[1] / "vendor" / "thia-gestalts" / "examples"
RECORDS = {(record["kind"], record["id"]): record
           for path in CORE.glob("v*/records.json") for record in json.loads(path.read_text())}
FILES = json.loads((CORE / "v8" / "files.json").read_text())


class RecordFilesTest(unittest.TestCase):
    def test_file_order_matches_core_fixtures(self):
        for case in FILES:
            with self.subTest(record=case["record"]):
                self.assertEqual(image_ids(RECORDS[tuple(case["record"])]), case["files"])

    def test_image_bytes_stay_while_any_kind_of_record_holds_them(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        store = Store(Path(directory.name))
        self.addCleanup(store.close)
        card = RECORDS["card", "8d2f4b6a-1c3e-4a5f-9b7d-0e2c4a6f8b1d"]
        image = card["frontImage"]["id"]
        with store.transaction():
            store.db.execute("INSERT INTO images VALUES (?,?,?,?,?)", (image, "sketch.svg", "image/svg+xml", "x", b"<svg/>"))
            store.put(card)
            store.delete_unused_image(image)
        self.assertIsNotNone(store.db.execute("SELECT 1 FROM images WHERE id=?", (image,)).fetchone())
        with store.transaction():
            store.delete("card", card["id"])
            store.delete_unused_image(image)
        self.assertIsNone(store.db.execute("SELECT 1 FROM images WHERE id=?", (image,)).fetchone())

    def test_a_synced_card_keeps_its_image_through_an_edit_here(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        store = AccountStore(Path(directory.name))
        self.addCleanup(store.close)
        card = RECORDS["card", "8d2f4b6a-1c3e-4a5f-9b7d-0e2c4a6f8b1d"]
        image = {**card["frontImage"], "name": "sketch.svg", "data": base64.b64encode(b"<svg/>").decode()}
        store.save({}, [("card", card["id"], card, [image])])
        self.assertEqual(store.db.execute("SELECT data FROM images WHERE id=?", (image["id"],)).fetchone()[0], b"<svg/>")
        plan = store.prepare("saveCard", [{"front": "", "back": "il piatto!"}, card["id"]])
        [change] = plan["changes"]
        self.assertEqual(change["value"]["frontImage"], card["frontImage"])
        self.assertEqual(change["images"], {}, "an unchanged image keeps its Olymp file")
        store.save({}, [("card", card["id"], None, [])])
        self.assertIsNone(store.db.execute("SELECT 1 FROM images WHERE id=?", (image["id"],)).fetchone(),
                          "a deleted card's image bytes go with it")


if __name__ == "__main__":
    unittest.main()
