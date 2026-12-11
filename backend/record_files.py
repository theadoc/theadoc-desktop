"""Which image references a record's Olymp files hold, for every kind alike.

theadoc-core doc/core.md, "Record files": the record's top-level fields sorted
by key, `data` skipped; a field holding an image reference gives it, an array
gives its image references in index order. vendor/thia-gestalts/examples/v8/
files.json pins the order; tests/test_record_files.py checks it.
"""


def is_image_reference(value):
    return isinstance(value, dict) and set(value) == {"id", "mediaType"}


def image_references(record):
    """The record's image references, in file order."""
    refs = []
    for key in sorted(record or {}):
        value = record[key]
        if key == "data":
            continue
        if is_image_reference(value):
            refs.append(value)
        elif isinstance(value, list):
            refs.extend(item for item in value if is_image_reference(item))
    return refs


def image_ids(record):
    return [ref["id"] for ref in image_references(record)]
