"""SQLite adapter for Olymp. The manifest and the app's queryable view commit together."""
import base64
from contextlib import contextmanager
import hashlib
import json

from academic import artifact_for
import mirror
from record_files import image_ids, image_references
from store import READS, WRITES, Store, identity


class AccountStore(Store):
    def __init__(self, directory):
        super().__init__(directory)
        self.changes = None
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS manifest (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS chunks (id TEXT PRIMARY KEY, data BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS mirror (id INTEGER PRIMARY KEY CHECK(id=1), folder TEXT, base TEXT NOT NULL);
        """)
        self.mirror_pending = None

    def state(self):
        row = self.db.execute("SELECT state FROM manifest WHERE id=1").fetchone()
        return json.loads(row[0]) if row else None

    def chunk(self, id):
        row = self.db.execute("SELECT data FROM chunks WHERE id=?", (id,)).fetchone()
        return base64.b64encode(row[0]).decode() if row else None

    def save_chunk(self, id, encoded):
        with self.transaction():
            self.db.execute("INSERT OR REPLACE INTO chunks VALUES (?,?)",
                            (id, base64.b64decode(encoded, validate=True)))

    @contextmanager
    def transaction(self):
        if self.changes is None:
            with super().transaction():
                yield
        else:
            yield  # The proposed editor change runs inside prepare's savepoint.

    def put(self, record):
        self.track(*identity(record))
        super().put(record)

    def delete(self, kind, id):
        self.track(kind, id)
        super().delete(kind, id)

    def track(self, kind, id):
        key = (kind, id)
        if self.changes is not None and key not in self.changes:
            self.changes[key] = self.get(*key)

    def prepare(self, method, args):
        """Run normal validation/edit logic, describe its writes, then roll back.
        The SDK encrypts/stages bytes and calls save exactly once to commit.
        """
        self.db.execute("SAVEPOINT proposal")
        self.changes = {}
        try:
            result = getattr(self, WRITES[method])(*args)
            changes = []
            for (kind, id), old in self.changes.items():
                value = self.get(kind, id)
                if old == value:
                    continue
                images = {}
                if value:
                    # Olymp keeps existing files first and appends uploads, so from
                    # the first new image on, every image is uploaded, in file order.
                    previous = image_ids(old)
                    upload = False
                    for index, ref in enumerate(image_references(value)):
                        upload = upload or previous[index:index + 1] != [ref["id"]]
                        if upload:
                            row = self.db.execute("SELECT name,data FROM images WHERE id=?", (ref["id"],)).fetchone()
                            if row is None:
                                raise ValueError("An image's bytes are missing on this device.")
                            images[ref["id"]] = {"name": row[0], "data": base64.b64encode(row[1]).decode()}
                changes.append({"kind": kind, "id": id, "value": value, "images": images})
            return {"result": result, "changes": changes}
        finally:
            self.db.execute("ROLLBACK TO proposal")
            self.db.execute("RELEASE proposal")
            self.changes = None

    def save(self, state, rows):
        with self.transaction():
            cleanup = set()
            for kind, id, value, images in rows:
                previous = self.get(kind, id)
                cleanup.update(image_ids(previous))
                if value is None:
                    self.delete(kind, id)
                    continue
                if kind == "artifact":
                    name = value.get("name")
                    try:
                        valid = isinstance(name, str) and artifact_for(name)["id"] == id
                    except ValueError:
                        valid = False
                    if not valid:
                        self.delete(kind, id)
                        continue
                for image in images:
                    data = base64.b64decode(image["data"], validate=True)
                    digest = hashlib.sha256(data).hexdigest()
                    stored = self.db.execute("SELECT digest FROM images WHERE id=?", (image["id"],)).fetchone()
                    if stored and stored[0] != digest:
                        raise ValueError("Conflicting content for an image ID.")
                    self.db.execute("INSERT OR IGNORE INTO images VALUES (?,?,?,?,?)",
                                    (image["id"], image["name"], image["mediaType"], digest, data))
                self.put(value)
            for ref in cleanup:
                self.delete_unused_image(ref)
            self.db.execute("INSERT OR REPLACE INTO manifest VALUES (1,?)", (json.dumps(state),))

    def mirror_settings(self):
        row = self.db.execute("SELECT folder, base FROM mirror WHERE id=1").fetchone()
        return (row[0], json.loads(row[1])) if row else (None, {})

    def mirror_folder(self):
        return self.mirror_settings()[0]

    def set_mirror_folder(self, folder):
        """Choose the folder (or None to stop). A new folder starts with an empty base."""
        if folder is not None and not (isinstance(folder, str) and folder.startswith("/")):
            raise ValueError("Choose a folder.")
        with self.transaction():
            self.db.execute("INSERT OR REPLACE INTO mirror VALUES (1,?,?)", (folder, "{}"))
        self.mirror_pending = None
        return folder

    def mirror_plan(self, groups, mode="normal"):
        """Plan one pass against the replica's record groups. The renderer writes the
        returned `olymp` changes, then calls mirror_apply with the new head ids."""
        folder, base = self.mirror_settings()
        if folder is None:
            raise ValueError("No mirror folder is set.")
        result = mirror.plan(groups, mirror.scan(folder), base, mode)
        self.mirror_pending = None if result.get("paused") else result
        return {key: result[key] for key in ("olymp", "attachments", "refused", "conflicts", "deletions")
                } | {"paused": result.get("paused", 0)}

    def mirror_apply(self, ids, attachments=None):
        result, self.mirror_pending = self.mirror_pending, None
        if result is None:
            raise ValueError("No mirror pass is waiting.")
        if len(ids) != len(result["olymp"]):
            raise ValueError("The written changes don't match the plan.")
        folder, base = self.mirror_settings()
        decoded = {path: [base64.b64decode(data, validate=True) for data in files]
                   for path, files in (attachments or {}).items()}
        mirror.apply_files(folder, result, decoded)
        base.update(result["base"])
        for change, id in zip(result["olymp"], ids):
            base[change["key"]] = {"ids": [id], "hash": change["hash"]}
        with self.transaction():
            self.db.execute("UPDATE mirror SET base=? WHERE id=1", (json.dumps(base),))
        return {"written": len(result["files"]) + len(result["deletes"]), "pushed": len(ids),
                "copies": len(result["copies"])}

    def call(self, method, args):
        api = {**READS, "prepare": "prepare", "state": "state", "chunk": "chunk",
               "saveChunk": "save_chunk", "save": "save", "mirrorFolder": "mirror_folder",
               "setMirrorFolder": "set_mirror_folder", "mirrorPlan": "mirror_plan", "mirrorApply": "mirror_apply"}
        return getattr(self, api[method])(*args)
