# Plain-file folders

A learner's Olymp base can be mirrored to a folder of plain JSON files and back. Tools that know nothing of Olymp can then read and write the learner's records, and the folder is a readable copy of everything. Every Olymp key has exactly one path and every path at most one key.

## Keys and paths

| Olymp key | Path |
|---|---|
| `gestalt/["<kind>","<id>"]` for a folder kind (below) | `<kind>s/<id>.json`, so `notes/`, `topics/`, `artifacts/`, `annotations/`, `cards/` |
| `vizint/progress/"<view>"/<id>` (progress events) | `progress/<view>/<id>.json` |
| any other key `a/b/c` | `a/b/c.json`, each segment encoded as below |

The folder kinds are the core kinds `note`, `topic`, `artifact`, `annotation` and `card`, plus `gestalter-inbox-text` and `gestalter-academic-source` (theadoc-desktop's inbox texts and sources). A gestalt key of any other kind, or one not written exactly as `JSON.stringify([kind, id])` writes it, takes the last row.

In a folder-kind path, the ID is encoded like a segment (below), except that a `name:<hex>` ID is written `name-<hex>`, and an ordinary ID that starts with `name-` is written `name%2D…` so the two cannot collide.

A segment of another key is encoded byte-wise on its UTF-8 bytes: `A–Z a–z 0–9 . _ -` stay, every other byte becomes `%XX` (uppercase hex), and a leading `.` becomes `%2E`. An empty segment is `%`. A key whose first segment is one of the folder names above (`notes`, `topics`, `artifacts`, `annotations`, `cards`, `progress`) is encoded with its first segment prefixed by `%`, so the two kinds of path never collide. A key that is a single reserved name, such as `notes`, becomes `%notes.json`. A view name in a progress path is encoded the same way as a segment. A folder segment (every segment but the last, and a progress view name) that would end in `.files` ends in `%2Efiles` instead, so no record folder looks like an attachment folder.

Reading a path back follows the same rules in reverse and accepts only the canonical form: a path that the key it decodes to would not be written as is not a record.

Files and folders whose name starts with `.` are not records, and neither are Syncthing-style conflict copies, whose names contain `.sync-conflict-`, files not ending in `.json`, or anything inside a `*.files` folder. Tools keep their own state in dotfiles.

## Content

A file holds the record's value as JSON, UTF-8, ideally indented with two spaces and ending in a newline. Mirrors compare values, not bytes, so formatting changes are not edits. A core record's `kind` and `id` must match its path.

Attachments are written one way, from Olymp to `<path without .json>.files/<i>`, numbered from 0 in the record's file order. Editing them in the folder changes nothing in Olymp.

## Conflicts and deletions

When the base and the folder changed the same record differently, or Olymp holds several versions of it, the mirror writes one version to the record's path and every other one beside it as `<name>.sync-conflict-<UTC YYYYMMDD-HHMMSS>-<source>.json`. Edit the record's file to the merged result and delete the copies. Saving the record's file resolves the conflict in Olymp.

Deleting a record's file deletes the record, and a deleted record's file is removed. A mirror that would delete many records in one pass stops and asks first.
