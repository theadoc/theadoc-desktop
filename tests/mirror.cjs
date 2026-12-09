// End-to-end check of the plain-file copy against a real Olymp service:
// folder -> app, app -> folder, edits, deletions, and a second device receiving
// a record the app has no view for (`todos/1`) through Olymp into its own folder.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { _electron } = require('playwright');

const connected = /^(No other device online|In sync with \d+ devices?)$/;

async function until(check, what) {
  for (let i = 0; i < 150; i++) {
    const result = await check().catch(() => undefined);
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw Error('Timed out waiting for ' + what);
}

async function main() {
  const serverPath = process.env.OLYMP_TEST_SERVER;
  assert.ok(serverPath, 'Set OLYMP_TEST_SERVER to a built Olymp service.');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'theadoc-mirror-'));
  const children = new Set();
  const failures = [];
  const server = spawn(serverPath, [], {
    env: { ...process.env, OLYMP_LISTEN: '127.0.0.1:0', OLYMP_SIGNUP: 'open', OLYMP_DATA: path.join(temp, 'service') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const stopped = once(server, 'exit');
  try {
    let address;
    for await (const line of createInterface({ input: server.stdout })) {
      const match = line.match(/listening on (.*)/);
      if (match) { address = match[1]; break; }
    }
    assert.ok(address, 'Olymp did not start.');
    const start = async (profile) => {
      const app = await _electron.launch({
        executablePath: require('electron'),
        args: [path.resolve(__dirname, '..'), '--ozone-platform=x11'],
        chromiumSandbox: process.env.GESTALTER_TEST_SANDBOX !== '0',
        env: { ...process.env, OLYMP_ORIGIN: 'http://' + address,
          XDG_DATA_HOME: path.join(temp, profile, 'data'), XDG_CONFIG_HOME: path.join(temp, profile, 'config') },
        timeout: 15000,
      });
      children.add(app);
      const page = await app.firstWindow();
      page.setDefaultTimeout(20000);
      page.on('pageerror', (error) => failures.push(error.message));
      return { app, page };
    };
    const signIn = async (page, button) => {
      await page.getByRole('link', { name: 'Account' }).click();
      if (button === 'Create account') await page.getByRole('button', { name: 'Create account', exact: true }).click();
      await page.getByLabel('Login name').fill('mirror-proof');
      await page.getByLabel('Password').fill('mirror acceptance password');
      await page.getByRole('button', { name: button, exact: true }).click();
      await page.getByText(connected).waitFor();
    };
    const mirrorTo = async ({ app, page }, folder) => {
      await app.evaluate(({ dialog }, chosen) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] });
      }, folder);
      await page.getByRole('button', { name: 'Choose folder' }).click();
      await page.getByText(/^In step/).waitFor();
    };
    const notes = (page) => page.evaluate(async () => {
      const { remembered } = await import('/olymp/browser.js');
      const session = await remembered.read();
      const scope = JSON.stringify([session.origin, session.account.id]);
      return window.gestalter.call('account', scope, 'listNotes', ['']);
    });
    const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));

    const vault = path.join(temp, 'vault');
    const seeded = randomUUID();
    await fs.mkdir(path.join(vault, 'notes'), { recursive: true });
    await fs.mkdir(path.join(vault, 'todos'), { recursive: true });
    await fs.writeFile(path.join(vault, 'notes', seeded + '.json'),
      JSON.stringify({ kind: 'note', id: seeded, text: 'From the folder', future: { kept: true } }));
    await fs.writeFile(path.join(vault, 'todos', '1.json'), JSON.stringify({ title: 'Water plants', done: false }));
    await fs.writeFile(path.join(vault, 'notes', 'broken.json'), '{ not json');

    const author = await start('author');
    await signIn(author.page, 'Create account');
    await mirrorTo(author, vault);
    await author.page.getByText('1 files not synced').waitFor();
    await until(async () => (await notes(author.page)).some((n) => n.title === 'From the folder'), 'the seeded note');

    // A note written in the app appears as a file.
    await author.page.getByRole('link', { name: 'Notes', exact: true }).click();
    await author.page.getByRole('link', { name: 'New note', exact: true }).click();
    const field = author.page.getByLabel('Note Markdown');
    await field.fill('# Made in the app');
    await field.press('Control+s');
    await author.page.getByText('Saved', { exact: true }).waitFor();
    const madeFile = await until(async () => {
      for (const name of await fs.readdir(path.join(vault, 'notes'))) {
        if (!name.endsWith('.json') || name === 'broken.json') continue;
        const value = await readJson(path.join(vault, 'notes', name));
        if (value.text === '# Made in the app') return path.join(vault, 'notes', name);
      }
    }, 'the app note in the folder');

    // A folder edit keeps unknown fields and reaches the app; a deleted file deletes the note.
    const seededFile = path.join(vault, 'notes', seeded + '.json');
    await fs.writeFile(seededFile, JSON.stringify({ ...(await readJson(seededFile)), text: 'Edited in the folder' }));
    await until(async () => (await notes(author.page)).some((n) => n.title === 'Edited in the folder'), 'the folder edit');
    assert.deepEqual((await readJson(seededFile)).future, { kept: true });
    await fs.rm(madeFile);
    await until(async () => !(await notes(author.page)).some((n) => n.title === 'Made in the app'), 'the deletion');

    // A second device gets everything, including the record no app view knows.
    const peer = await start('peer');
    await signIn(peer.page, 'Sign in');
    await peer.page.getByText('In sync with 1 device', { exact: true }).waitFor();
    const other = path.join(temp, 'other');
    await fs.mkdir(other);
    await mirrorTo(peer, other);
    assert.deepEqual(await until(() => readJson(path.join(other, 'todos', '1.json')), 'the todo on the peer'),
      { title: 'Water plants', done: false });
    assert.equal((await until(() => readJson(path.join(other, 'notes', seeded + '.json')), 'the note on the peer')).text,
      'Edited in the folder');
    await assert.rejects(fs.access(madeFile.replace(vault, other)));
    assert.deepEqual(failures, []);
    console.log('Plain-file copy: folder and app edits, deletions and unknown records went both ways and to a second device.');
  } finally {
    for (const app of children) {
      const exited = app.waitForEvent('close').catch(() => {});
      app.process().kill('SIGKILL');
      await exited;
    }
    if (server.exitCode === null) server.kill();
    await stopped;
    await fs.rm(temp, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
