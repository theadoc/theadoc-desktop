"""Mirror a learner's whole Olymp base to a folder of plain JSON files and back.

The mapping between keys and paths is theadoc-core's doc/folder.md. Planning is pure:
`plan` takes the replica's record groups (the SDK's `entries`), a scan of the folder and
the last synced base, and returns what to write on each side. Nothing here reads
Olymp or the folder except `scan` and `apply_files`.
"""
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re

from academic import artifact_for

# Gestalt kinds whose records get a folder of their own (`<kind>s/<id>.json`).
FOLDER_KINDS = ("note", "topic", "artifact", "annotation", "card",
                "gestalter-inbox-text", "gestalter-academic-source")
FOLDERS = {kind + "s": kind for kind in FOLDER_KINDS}
PROGRESS = "progress"
RESERVED = set(FOLDERS) | {PROGRESS}
UUID_KINDS = {"note", "annotation", "card"}
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
SAFE = frozenset(b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-")
CONFLICT = ".sync-conflict-"
PROGRESS_PREFIX = "vizint/progress/"

# Mass-deletion guard: a pass deleting more than this pauses and asks.
GUARD_ABSOLUTE = 25
GUARD_MINIMUM = 5
GUARD_SHARE = 0.10


def js_string(value):
    """JSON.stringify of a string or list of strings, as the SDK builds keys."""
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def encode(segment):
    if segment == "":
        return "%"
    out = "".join(chr(b) if b in SAFE else f"%{b:02X}" for b in segment.encode("utf-8"))
    if out.startswith("."):
        out = "%2E" + out[1:]
    return out


def decode(segment, encoder=None):
    """Inverse of `encode` (or of `encoder`); refuses anything but the canonical form."""
    if segment == "%":
        text = ""
    else:
        data = bytearray()
        i = 0
        while i < len(segment):
            if segment[i] == "%":
                pair = segment[i + 1:i + 3]
                if not re.fullmatch(r"[0-9A-F]{2}", pair):
                    raise ValueError("Not an encoded segment.")
                data.append(int(pair, 16))
                i += 3
            else:
                data.append(ord(segment[i]) if ord(segment[i]) < 128 else 0)
                i += 1
        text = data.decode("utf-8")
    if (encoder or encode)(text) != segment:
        raise ValueError("Not the canonical encoding.")
    return text


def encode_directory(segment):
    """A folder segment may not look like an attachment folder (`*.files`)."""
    out = encode(segment)
    if out.endswith(".files"):
        out = out[:-len(".files")] + "%2Efiles"
    return out


def encode_id(id):
    if id.startswith("name:"):
        return "name-" + encode(id[len("name:"):])
    out = encode(id)
    return "name%2D" + out[len("name-"):] if out.startswith("name-") else out


def decode_id(name):
    if name.startswith("name-"):
        return "name:" + decode(name[len("name-"):])
    if name.startswith("name%2D"):
        return "name-" + decode(name[len("name%2D"):])
    return decode(name)


def key_to_path(key):
    """The folder path (POSIX, relative) of an Olymp key."""
    if key.startswith("gestalt/"):
        try:
            pair = json.loads(key[len("gestalt/"):])
        except ValueError:
            pair = None
        if (isinstance(pair, list) and len(pair) == 2 and pair[0] in FOLDER_KINDS
                and isinstance(pair[1], str) and pair[1] and js_string(pair) == key[len("gestalt/"):]):
            return f"{pair[0]}s/{encode_id(pair[1])}.json"
    if key.startswith(PROGRESS_PREFIX):
        rest = key[len(PROGRESS_PREFIX):]
        view, slash, id = rest.rpartition("/")
        try:
            name = json.loads(view) if slash else None
        except ValueError:
            name = None
        if isinstance(name, str) and name and js_string(name) == view and id:
            return f"{PROGRESS}/{encode_directory(name)}/{encode(id)}.json"
    segments = key.split("/")
    parts = [encode_directory(s) for s in segments[:-1]] + [encode(segments[-1]) + ".json"]
    if len(segments) > 1 and segments[0] in RESERVED:
        parts[0] = "%" + segments[0]
    elif len(segments) == 1 and segments[0] in RESERVED:
        parts[0] = "%" + segments[0] + ".json"
    return "/".join(parts)


def path_to_key(path):
    """The Olymp key of a folder path, or None if the path holds no record."""
    parts = path.split("/")
    if not parts[-1].endswith(".json") or any(p.startswith(".") or CONFLICT in p for p in parts):
        return None
    if any(p.endswith(".files") for p in parts[:-1]):
        return None
    parts[-1] = parts[-1][:-len(".json")]
    try:
        if len(parts) == 2 and parts[0] in FOLDERS:
            return "gestalt/" + js_string([FOLDERS[parts[0]], decode_id(parts[1])])
        if len(parts) == 3 and parts[0] == PROGRESS:
            return PROGRESS_PREFIX + js_string(decode(parts[1], encode_directory)) + "/" + decode(parts[2])
        if parts[0] in RESERVED:
            return None
        escaped = parts[0].startswith("%") and parts[0][1:] in RESERVED
        first = [parts[0][1:]] if escaped else []
        rest = parts[1:] if escaped else parts
        segments = first + [decode(p, encode_directory) for p in rest[:-1]] + ([decode(rest[-1])] if rest else [])
        if escaped and len(parts) == 1:
            segments = first
    except (ValueError, UnicodeDecodeError):
        return None
    key = "/".join(segments)
    return key if key_to_path(key) == path else None


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                                     ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def render(value):
    return json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + "\n"


def scan(folder):
    """Every record file in the folder: {key: {"path", "hash", "value"} or {"path", "error"}}."""
    folder = Path(folder)
    found = {}
    for directory, dirs, files in os.walk(folder):
        dirs[:] = [d for d in dirs if not d.startswith(".") and not d.endswith(".files")]
        for name in files:
            full = Path(directory) / name
            rel = full.relative_to(folder).as_posix()
            key = path_to_key(rel)
            if key is None:
                continue
            try:
                value = json.loads(full.read_text(encoding="utf-8"))
                found[key] = {"path": rel, "hash": digest(value), "value": value}
            except (OSError, ValueError) as error:
                found[key] = {"path": rel, "error": f"Not readable JSON: {error.__class__.__name__}"}
    return found


def check(key, value, current):
    """Why a folder value can't be pushed for this key, or None."""
    if key.startswith("gestalt/"):
        kind, id = json.loads(key[len("gestalt/"):])
        if not isinstance(value, dict) or value.get("kind") != kind or value.get("id") != id:
            return "Its kind and id must match the file's folder and name."
        if kind in UUID_KINDS and not UUID.match(id):
            return "Its id must be a lowercase UUIDv4."
        if kind == "artifact":
            try:
                if artifact_for(value.get("name"))["id"] != id:
                    return "Its id must derive from its name."
            except (ValueError, TypeError, AttributeError):
                return "Its id must derive from its name."
        before = (current or {}).get("value") or {}
        if kind == "note" and [r.get("id") if isinstance(r, dict) else r for r in value.get("attachments", [])] \
                != [r.get("id") for r in before.get("attachments", [])]:
            return "Images can't be attached or removed in the folder."
        if kind == "artifact" and value.get("thumbnail") != before.get("thumbnail"):
            return "Thumbnails can't be changed in the folder."
    elif key.startswith(PROGRESS_PREFIX):
        if not isinstance(value, dict):
            return "A progress event must be a JSON object."
    return None


def conflict_name(path, source, now):
    stem = path[:-len(".json")]
    stamp = now.strftime("%Y%m%d-%H%M%S")
    return f"{stem}{CONFLICT}{stamp}-{source}.json"


def plan(groups, found, base, mode="normal", now=None):
    """Decide one pass. `groups` are the SDK's entries, `found` a scan, `base` the
    last synced state {key: {"ids": [...], "hash": str|None}}.

    mode: "normal" pauses when many records would be deleted, "apply" deletes them,
    "restore" puts them back from the other side instead.
    """
    now = now or datetime.now(timezone.utc)
    olymp = {}
    for group in groups:
        versions = group["versions"]
        ids = sorted(i for v in versions for i in v["ids"])
        live = [v for v in versions if not v.get("deleted")]
        olymp[group["key"]] = {"ids": ids, "live": live}

    result = {"olymp": [], "files": [], "deletes": [], "copies": [], "attachments": [],
              "base": {}, "refused": [], "conflicts": 0, "deletions": 0}

    def write_file(key, version):
        path = key_to_path(key)
        result["files"].append({"path": path, "content": render(version["value"])})
        if version.get("files"):
            result["attachments"].append({"path": path[:-len(".json")] + ".files", "files": version["files"]})

    def copy(key, value, source):
        result["copies"].append({"path": conflict_name(key_to_path(key), source, now), "content": render(value)})

    def push(key, value, o, current):
        result["olymp"].append({"key": key, "value": value, "deleted": False, "observed": o["ids"],
                                "files": (current or {}).get("files", []), "hash": digest(value)})

    def remove(key, o):
        result["olymp"].append({"key": key, "value": None, "deleted": True, "observed": o["ids"], "hash": None})

    deferred = []
    for key in sorted(set(olymp) | set(found) | set(base)):
        o = olymp.get(key, {"ids": [], "live": []})
        f = found.get(key)
        b = base.get(key, {"ids": [], "hash": None})
        if f and "error" in f:
            result["refused"].append({"path": f["path"], "reason": f["error"]})
            continue
        f_hash = f["hash"] if f else None
        o_changed = o["ids"] != b["ids"]
        f_changed = f_hash != b["hash"]
        main = o["live"][0] if o["live"] else None
        o_hash = digest(main["value"]) if main else None
        if not o_changed and not f_changed:
            continue
        if f_changed and not o_changed:
            if f is None:
                deferred.append(("olymp-delete", key, o, main))
                continue
            reason = check(key, f["value"], main)
            if reason:
                result["refused"].append({"path": f["path"], "reason": reason})
                continue
            push(key, f["value"], o, main)
            continue
        # Olymp changed (and maybe the folder too).
        if f_changed and f_hash == o_hash and len(o["live"]) <= 1:
            result["base"][key] = {"ids": o["ids"], "hash": o_hash}
            continue
        if main is None:
            if f is not None and not f_changed:
                deferred.append(("file-delete", key, o, f))
                continue
            if f is not None:  # Deleted in Olymp, edited in the folder: keep the edit beside it.
                copy(key, f["value"], "folder")
                result["deletes"].append(key_to_path(key))
                result["conflicts"] += 1
            result["base"][key] = {"ids": o["ids"], "hash": None}
            continue
        write_file(key, main)
        for other in o["live"][1:]:
            copy(key, other["value"], "theadoc")
        if len(o["live"]) > 1:
            result["conflicts"] += 1
        if f_changed and f is not None and f_hash != o_hash:
            copy(key, f["value"], "folder")
            result["conflicts"] += 1
        result["base"][key] = {"ids": o["ids"], "hash": o_hash}

    total = len({k for k, o in olymp.items() if o["live"]} | set(found))
    deletions = len(deferred)
    result["deletions"] = deletions
    guarded = deletions > GUARD_ABSOLUTE or (deletions >= GUARD_MINIMUM and deletions > GUARD_SHARE * total)
    if guarded and mode == "normal":
        result["paused"] = deletions
        return result
    for action, key, o, other in deferred:
        if action == "olymp-delete":
            if mode == "restore" and other is not None:
                write_file(key, other)
                result["base"][key] = {"ids": o["ids"], "hash": digest(other["value"])}
            else:
                remove(key, o)
        else:
            if mode == "restore":
                reason = check(key, other["value"], None)
                if reason:
                    result["refused"].append({"path": other["path"], "reason": reason})
                else:
                    push(key, other["value"], o, None)
            else:
                result["deletes"].append(other["path"])
                result["base"][key] = {"ids": o["ids"], "hash": None}
    return result


def write_atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name("." + path.name + ".tmp")
    with open(temporary, "wb") as file:
        file.write(data)
        file.flush()
        os.fsync(file.fileno())
    os.replace(temporary, path)


def apply_files(folder, result, attachments=None):
    """Carry out a plan's folder side. `attachments` maps an attachment folder to its files' bytes."""
    folder = Path(folder)

    def inside(rel):
        target = (folder / rel).resolve()
        if folder.resolve() not in target.parents:
            raise ValueError("A mirror path left the folder.")
        return target

    for item in result["files"] + result["copies"]:
        write_atomic(inside(item["path"]), item["content"].encode("utf-8"))
    for rel in result["deletes"]:
        target = inside(rel)
        target.unlink(missing_ok=True)
        files = target.with_name(target.name[:-len(".json")] + ".files")
        if files.is_dir():
            for child in files.iterdir():
                child.unlink()
            files.rmdir()
    for rel, contents in (attachments or {}).items():
        directory = inside(rel)
        for i, data in enumerate(contents):
            write_atomic(directory / str(i), data)
