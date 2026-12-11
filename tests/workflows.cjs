const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { _electron } = require('playwright');

const connected = /^(No other device online|In sync with \d+ devices?)$/;

async function main() {
  const serverPath = process.env.OLYMP_TEST_SERVER;
  assert.ok(serverPath, 'Set OLYMP_TEST_SERVER to a built Olymp service.');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'gestalter-workflows-'));
  const source = path.join(temp, 'source');
  const children = new Set();
  const failures = [];
  const server = spawn(serverPath, [], {
    env: { ...process.env, OLYMP_LISTEN: '127.0.0.1:0', OLYMP_SIGNUP: 'open', OLYMP_DATA: path.join(temp, 'service') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const stopped = once(server, 'exit');
  let address;
  try {
    for await (const line of createInterface({ input: server.stdout })) {
      const match = line.match(/listening on (.*)/);
      if (!match) continue;
      address = match[1];
      break;
    }
    assert.ok(address, 'Olymp did not start.');
    const launcher = process.env.GESTALTER_TEST_LAUNCHER;
    const start = async (profile) => {
      const app = await _electron.launch({
        executablePath: launcher ?? require('electron'),
        args: [...(launcher ? [] : [path.resolve(__dirname, '..')]), '--ozone-platform=x11'],
        chromiumSandbox: process.env.GESTALTER_TEST_SANDBOX !== '0',
        env: { ...process.env, OLYMP_ORIGIN: 'http://' + address,
          XDG_DATA_HOME: path.join(temp, profile, 'data'), XDG_CONFIG_HOME: path.join(temp, profile, 'config') },
        timeout: 15000,
      });
      children.add(app);
      const page = await app.firstWindow();
      page.setDefaultTimeout(15000);
      page.on('pageerror', (error) => failures.push(error.message));
      return { app, page };
    };
    const close = async ({ app }) => {
      const exited = app.waitForEvent('close');
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
      await exited;
      children.delete(app);
    };
    const signIn = async (page, button) => {
      await page.getByRole('link', { name: 'Account' }).click();
      if (button === 'Create account') await page.getByRole('button', { name: 'Create account', exact: true }).click();
      await page.getByLabel('Login name').fill('inbox-proof');
      await page.getByLabel('Password').fill('inbox acceptance password');
      await page.getByRole('button', { name: button, exact: true }).click();
      await page.getByText(connected).waitFor();
    };

    await fs.mkdir(path.join(source, 'nested'), { recursive: true });
    const sources = {
      '01-observations.txt': Buffer.from('Café: observations for two notes.\n'),
      '02-later.md': Buffer.from('Revisit this text later.'),
      'blank.txt': Buffer.from('  \n'),
      'binary.txt': Buffer.from([65, 0, 66]),
      'invalid.txt': Buffer.from([0xc0, 0x80]),
      'nested/ignored.txt': Buffer.from('Nested text'),
    };
    for (const [name, bytes] of Object.entries(sources)) await fs.writeFile(path.join(source, name), bytes);
    await fs.symlink('01-observations.txt', path.join(source, 'linked.txt'));
    const author = await start('author');
    const { page } = author;
    await signIn(page, 'Create account');
    // The dialog return value is injected. Reading the selected directory and saving it use real IPC.
    await author.app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async (_window, options) => {
        if (!options.properties.includes('openDirectory')) throw Error('Expected a directory picker.');
        return { canceled: false, filePaths: [folder] };
      };
    }, source);
    await page.getByRole('link', { name: 'Plaintext inbox' }).click();
    const importFolder = page.getByRole('button', { name: 'Import folder' }).first();
    await importFolder.click();
    await page.getByText('Imported 2. Already in inbox 0. Skipped 4.').waitFor();
    await page.getByText('blank.txt · Empty text.', { exact: true }).waitFor();
    await page.getByText('invalid.txt · Content is not UTF-8.', { exact: true }).waitFor();
    await page.getByText('binary.txt · Contains binary control characters.', { exact: true }).waitFor();
    await page.getByText('linked.txt · Not a regular file.', { exact: true }).waitFor();
    assert.equal(await page.getByText('ignored.txt', { exact: true }).count(), 0);
    await importFolder.click();
    await page.getByText('Imported 0. Already in inbox 2. Skipped 4.').waitFor();
    await openObservations(page);

    async function openObservations(view) {
      await view.getByText('Café: observations for two notes.').or(view.getByText('Revisit this text later.'))
        .first().waitFor();
      if (!await view.getByText('Café: observations for two notes.').isVisible()) {
        await view.getByRole('button', { name: 'Defer', exact: true }).click();
      }
      await view.getByText('Café: observations for two notes.').waitFor();
    }

    const field = page.getByLabel('Note Markdown');
    const notes = page.getByRole('region', { name: 'Notes from this text' });
    for (const label of ['First observation', 'Second observation']) {
      await page.getByRole('button', { name: 'New note', exact: true }).click();
      await page.getByLabel('Title', { exact: true }).fill(label);
      await field.fill('Observation from imported text.');
      await field.press('Control+s');
      await notes.getByRole('link', { name: label }).waitFor();
    }
    await field.fill('Updated in the shared editor.');
    await field.press('Control+s');
    await page.getByText('Saved', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Defer', exact: true }).click();
    await page.getByText('Revisit this text later.').waitFor();
    const outline = (view) => view.getByRole('region', { name: 'Outline' });
    async function focusNote(view, title) {
      const id = await view.evaluate(async (query) => {
        const { call } = await import('/olymp/browser.js').then(async ({ remembered }) => {
          const session = await remembered.read();
          const scope = JSON.stringify([session.origin, session.account.id]);
          return { call: (...args) => window.gestalter.call('account', scope, ...args) };
        });
        return (await call('listNotes', [query])).find((note) => note.title === query).id;
      }, title);
      await view.evaluate((path) => { location.hash = path; }, '/zettelkasten/' + id);
    }
    const placement = page.getByRole('region', { name: 'Zettelkasten placement' });
    await focusNote(page, 'First observation');
    await placement.getByRole('button', { name: 'Make root' }).click();
    await outline(page).getByRole('button', { name: 'First observation', exact: true }).waitFor();
    await focusNote(page, 'Second observation');
    await placement.getByLabel('Placement target').selectOption({ label: 'First observation' });
    await placement.getByRole('button', { name: 'Place after', exact: true }).click();
    await outline(page).getByRole('button', { name: 'Second observation', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Notes', exact: true }).click();
    await page.getByRole('link', { name: 'New note', exact: true }).click();
    await field.fill('# Side thought');
    await field.press('Control+s');
    await page.getByText('Saved', { exact: true }).waitFor();
    await focusNote(page, 'Side thought');
    await placement.getByRole('button', { name: 'Exclude', exact: true }).click();
    await placement.getByRole('button', { name: 'Include again' }).click();
    await placement.getByLabel('Placement target').selectOption({ label: 'First observation' });
    await placement.getByRole('button', { name: 'Branch from', exact: true }).click();
    await outline(page).getByRole('button', { name: 'Side thought', exact: true }).waitFor();

    // A card, practised once: the review is a learning event that syncs with the card.
    await page.getByRole('link', { name: 'Cards', exact: true }).click();
    await page.getByRole('link', { name: 'New card' }).click();
    await page.getByLabel('Front').fill('# xin chào');
    await page.getByLabel('Back').fill('hello');
    await page.getByLabel(/^Tags/).fill('Vietnamese');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('0 due · 1 new', { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Practise' }).click();
    await page.getByRole('heading', { name: 'xin chào' }).waitFor();
    await page.keyboard.press('Space');
    await page.getByRole('region', { name: 'Practice' }).getByText('hello', { exact: true }).waitFor();
    await page.keyboard.press('3');
    await page.getByText('All done for now.').waitFor();
    await page.getByText('0 due · 0 new', { exact: true }).waitFor();
    await close(author);

    async function verify(view, withImport) {
      await view.getByRole('link', { name: 'Zettelkasten' }).click();
      await outline(view).getByRole('button', { name: 'Expand', exact: true }).click();
      await outline(view).getByRole('button', { name: 'Side thought', exact: true }).waitFor();
      await focusNote(view, 'Second observation');
      await view.getByRole('region', { name: 'Zettelkasten placement' }).getByText(/follows/).waitFor();
      await view.getByText('Updated in the shared editor.', { exact: true }).waitFor();
      await view.getByRole('link', { name: 'Plaintext inbox' }).click();
      if (withImport) {
        await openObservations(view);
        const links = view.getByRole('region', { name: 'Notes from this text' }).getByRole('link');
        const expected = ['First observation', 'Second observation'];
        // The region re-renders when the workspace revision changes; wait for it to settle.
        for (let i = 0; JSON.stringify(await links.allTextContents()) !== JSON.stringify(expected); i++) {
          if (i === 50) assert.deepEqual(await links.allTextContents(), expected);
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      } else {
        await view.getByText('Revisit this text later.').waitFor();
        await view.getByText('1 left', { exact: true }).waitFor();
      }
    }
    const restarted = await start('author');
    await verify(restarted.page, true);
    console.log('Folder import, two notes from one text, and Zettelkasten placements survived restart.');

    // Olymp only relays: the peer receives everything while the author is online too.
    const peer = await start('peer');
    await signIn(peer.page, 'Sign in');
    await peer.page.getByText('In sync with 1 device', { exact: true }).waitFor();
    await peer.page.getByText('theadoc-desktop · online', { exact: true }).waitFor();
    await peer.page.getByText('theadoc-desktop (this device)', { exact: true }).waitFor();
    await verify(peer.page, true);
    await peer.page.getByRole('button', { name: 'Delete', exact: true }).first().click();
    await peer.page.getByText('1 left', { exact: true }).waitFor();
    await peer.page.getByRole('link', { name: 'Cards', exact: true }).click();
    await peer.page.getByRole('link', { name: /xin chào/ }).waitFor();
    await peer.page.getByText('0 due · 0 new', { exact: true }).waitFor();
    await verify(restarted.page, false);
    await close(peer);
    await close(restarted);
    const returned = await start('author');
    await verify(returned.page, false);
    await close(returned);
    for (const [name, bytes] of Object.entries(sources)) assert.deepEqual(await fs.readFile(path.join(source, name)), bytes);
    assert.equal(await fs.readlink(path.join(source, 'linked.txt')), '01-observations.txt');
    assert.deepEqual(failures, []);
    console.log('A fresh Olymp profile received the inbox, note links, root, follower, branch and a practised card from the online author. Its removal synced back live.');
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
