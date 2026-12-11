# theadoc-core

theadoc apps share schemas for notes, topics, artifacts, annotations and cards. Apps own their UI, persistence, and additional record shapes. Compare a record's `(kind, id)` pair to determine its identity.

## Topics and artifacts

Topics and artifacts each derive their ID from their name. Keep the original display spelling in `name`. To derive the ID, normalize the name to NFC, collapse runs of Unicode White_Space to one ASCII space, and trim. Reject an empty result. Apply Unicode 16.0 full case folding without Turkic tailoring and normalize to NFC again. Encode the UTF-8 bytes as lowercase hexadecimal and prefix `name:`. See the [identity fixtures](../examples/v1/identity.json).

An edit with the same derived ID changes the display spelling. When a rename changes the ID, update references to that record. An artifact can carry a primary URL, labeled alternative URLs, and a thumbnail image. Multiple app-owned citation entries can refer to one artifact.

## Notes and annotations

Assign a lowercase hyphenated UUIDv4 to each new note or annotation. Preserve the ID when editing or copying the record. A note can carry a title, Main Markdown, Extra Markdown, aliases, tags, attachments, and links to related records. Image references point to bytes in app-owned attachment storage. When apps sync through Olymp, a note's files pair with its attachments in order, and an artifact's first file holds its thumbnail. An annotation points to a typed record and can carry a locator such as a page number.

## Cards and reviews

Assign a lowercase hyphenated UUIDv4 to each new card and never change it: review history refers to it. A card has a Markdown `front` and `back`. Apps show Markdown they can't render as written. A card can be `suspended` (hidden from review, history kept), carry `tags` (a deck is a tag), name the things it practises in `about` as learning-signal refs such as `vie-word:xin chào`, and link `related` records, such as the artifact of the view that provided it.

A card stores no schedule. A review is a progress event of the view `cards`, which every app records the same way:

- Olymp key `vizint/progress/"cards"/<event UUID>`, written once and never changed.
- Value `{ "view": "cards", "id": <event UUID>, "at": <Unix milliseconds>, "data": { "card": <card UUID>, "grade": "again" | "hard" | "good" | "easy", "device": <optional short name> } }`.

An app rebuilds a card's schedule by replaying all its review events in `at` order through FSRS (theadoc's `theadoc/srs`). Ignore events with `at` before 2025-01-01, since they come from an unset clock. A deleted card's events stay and are ignored.

## Plain-file folders

An app can mirror the whole Olymp base into a folder of JSON files and back. [folder.md](folder.md) defines the mapping.

Run `python3.14 scripts/validate_examples.py` from the repository root to verify the schemas and example references.
