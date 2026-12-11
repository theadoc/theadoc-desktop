/**
 * Which image references a record's Olymp files hold, for every kind alike
 * (theadoc-core doc/core.md, "Record files"): the record's top-level fields
 * sorted by key, `data` skipped; a field holding an image reference gives it,
 * an array gives its image references in index order. backend/record_files.py
 * is the same rule; tests/record-files.mjs checks this one against core's fixtures.
 */
const isImageReference = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join() === 'id,mediaType';

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** @param {Record<string, any> | null | undefined} record @returns {{ id: string, mediaType: string }[]} */
export function imageReferences(record) {
  const refs = [];
  for (const key of Object.keys(record ?? {}).sort(byCodePoint)) {
    const value = record[key];
    if (key === 'data') continue;
    if (isImageReference(value)) refs.push(value);
    else if (Array.isArray(value)) refs.push(...value.filter(isImageReference));
  }
  return refs;
}
