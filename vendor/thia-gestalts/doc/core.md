# theadoc-core

theadoc apps share schemas for notes, topics, artifacts, annotations, cards and learning events. Apps own their UI, persistence, and additional record shapes. Compare a record's `(kind, id)` pair to determine its identity.

## Topics and artifacts

Topics and artifacts each derive their ID from their name. Keep the original display spelling in `name`. To derive the ID, normalize the name to NFC, collapse runs of Unicode White_Space to one ASCII space, and trim. Reject an empty result. Apply Unicode 16.0 full case folding without Turkic tailoring and normalize to NFC again. Encode the UTF-8 bytes as lowercase hexadecimal and prefix `name:`. See the [identity fixtures](../examples/v1/identity.json).

An edit with the same derived ID changes the display spelling. When a rename changes the ID, update references to that record. An artifact can carry a primary URL, labeled alternative URLs, and a thumbnail image. Multiple app-owned citation entries can refer to one artifact.

## Notes and annotations

Assign a lowercase hyphenated UUIDv4 to each new note or annotation. Preserve the ID when editing or copying the record. A note can carry a title, Main Markdown, Extra Markdown, aliases, tags, attachments, and links to related records. Image references point to bytes in app-owned attachment storage. An annotation points to a typed record and can carry a locator such as a page number.

## Cards

Assign a lowercase hyphenated UUIDv4 to each new card and never change it: learning events refer to it. Each side of a card is Markdown (`front`, `back`), an image (`frontImage`, `backImage`), or both, the image shown above the text. Apps show Markdown they can't render as written, and show images, SVG included, as images, never inline as markup. A card can be `suspended` (hidden from review, history kept), carry `tags` (a deck is a tag), name the things it practises in `about` as learning-signal refs such as `vie-word:xin chào`, and link `related` records, such as the artifact of the view that provided it. A card stores no schedule.

## Record files

Image references (`{ "id", "mediaType" }`) point to bytes in app-owned attachment storage. When apps sync through Olymp, a record's files are the bytes of its image references, one file per reference, in this order: the record's top-level fields sorted by key (Unicode code points), skipping `data`; a field holding an image reference gives one, a field holding an array gives its image references in index order. Any other value gives none, and image references nested deeper are not files. So a note's files are its attachments, an artifact's its thumbnail, and a card's its `backImage`, then its `frontImage`. Apps find a record's image references by this rule alone, whatever its kind, and refuse a record whose files don't match them. See the [file fixtures](../examples/v8/files.json).

## Learning events

Everything a learner does is a learning event, the one record of learning history. Assign it a lowercase hyphenated UUIDv4, write it once and never change or delete it. It says when (`at`, Unix milliseconds, not before 2025-01-01), what about (`about`: learning-signal refs, each with an optional display `label`), who recorded it (`source`, an app and optionally its view, such as `theadoc/world-map` or `j2/cards`), and, when the work was assessed, how it went: an integer `score`, negative for failed and positive for succeeded. Spaced repetition uses -2 (again), -1 (hard), 1 (good) and 2 (easy); right-or-wrong work uses -1 and 1. Unassessed work, such as reading, has no score. A source may keep its own details in `data`; other apps ignore them.

Apps derive everything else from events and store none of it:

- A card review is an event about `card:<card id>`. A card's schedule is the replay of its scored events in `at` order (ties by `id`) through FSRS, theadoc's `theadoc/srs`, with -2, -1, 1 and 2 as Again, Hard, Good and Easy. Events of deleted cards are ignored.
- A view's own history is its events, by `source`.
- What the learner has been doing with a thing, for hints across views, is the events about its ref, and for a card, also about the card's `about` refs.

## Plain-file folders

An app can mirror the whole Olymp base into a folder of JSON files and back. [folder.md](folder.md) defines the mapping.

Run `python3.14 scripts/validate_examples.py` from the repository root to verify the schemas and example references.
