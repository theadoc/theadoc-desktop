// Extract the verified runtime into the independently deployable application.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const archive = fileURLToPath(new URL('../vendor/thia-olymp-2.0.0.tgz', import.meta.url));
const checksum = 'fe1553a614044ddf486f8aece12ea9c2466a2900af041441ec852cbae47519ac';
if (createHash('sha256').update(readFileSync(archive)).digest('hex') !== checksum)
  throw Error('Olymp SDK checksum mismatch');
const output = fileURLToPath(new URL('../dist/olymp/', import.meta.url));
mkdirSync(output, { recursive: true });
execFileSync('tar', ['-xzf', archive, '-C', output, '--strip-components=2', 'package/web'], { stdio: 'inherit' });
