// The app's record-files rule against theadoc-core's fixtures.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { imageReferences } from '../src/entities/workspace/recordFiles.js';

const examples = new URL('../vendor/thia-gestalts/examples/', import.meta.url);
const records = new Map();
for (const version of await readdir(examples)) {
  const file = new URL(`${version}/records.json`, examples);
  const list = await readFile(file, 'utf8').then(JSON.parse, () => []);
  for (const record of list) records.set(JSON.stringify([record.kind, record.id]), record);
}
const cases = JSON.parse(await readFile(new URL('v8/files.json', examples), 'utf8'));
for (const { record, files } of cases) {
  assert.deepEqual(imageReferences(records.get(JSON.stringify(record))).map((ref) => ref.id), files, record.join(' '));
}
console.log(`Record files match core's ${cases.length} fixtures.`);
