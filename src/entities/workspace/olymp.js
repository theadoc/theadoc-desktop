// Session credentials stay in Chromium's IndexedDB. Account manifests, encrypted
// chunks and the projection used by Notes all live in SQLite. The renderer talks
// to the Olymp relay directly over a WebSocket; HTTP goes through the app scheme.
const runtime = '/olymp/';
const sdk = await import(/* @vite-ignore */ runtime + 'client.js');
const { remembered } = await import(/* @vite-ignore */ runtime + 'browser.js');
const service = await window.gestalter.serviceOrigin();
const stored = await remembered.read();
export const session = stored?.origin === service ? stored : null;
const scope = session && JSON.stringify([service, session.account.id]);
const sql = (method, ...args) => window.gestalter.call('account', scope, method, args);
const lock = work => navigator.locks.request('olymp:' + scope, work);
const sourceKinds = new Set(['artifact', 'annotation', 'gestalter-academic-source']);
const learningKinds = new Set(['card', 'learningEvent']);
const projectionKinds = new Set(['note', 'topic', 'gestalter-inbox-text', ...sourceKinds, ...learningKinds]);
let localNames = new Map();
let replica;
// Plain-file copy state; see the mirror section at the end.
let mirror = { folder: null, status: 'Off', paused: 0, refused: [], conflicts: 0 };
const mirrorListeners = new Set();
let mirrorQueue = Promise.resolve();
let mirrorTimer;

function visible(group) {
  if (!group) return;
  // Concurrent names for one normalized artifact or topic can share a display label.
  // Leave both heads in the whole-base manifest.
  const versions = group.versions.length === 1 ? group.versions
    : group.versions.filter(version => ['artifact', 'topic'].includes(version.value?.kind))
      .sort((a, b) => a.ids[0] < b.ids[0] ? -1 : 1);
  return versions.find(({ value, deleted }) => !deleted && projectionKinds.has(value?.kind)
    && typeof value.id === 'string' && value.id && sdk.recordKey(value) === group.key);
}

async function save(state) {
  const previous = await sql('state');
  const before = new Map(sdk.entries(previous?.base.heads ?? []).map(g => [g.key, visible(g)]));
  const rows = [];
  for (const group of sdk.entries(state.base.heads)) {
    const old = before.get(group.key);
    const next = visible(group);
    // Kinds added to the projection later are projected once from the whole base.
    const backfill = (!previous?.academicProjection && sourceKinds.has(next?.value.kind))
      || (!previous?.learningProjection && learningKinds.has(next?.value.kind));
    if (!backfill && JSON.stringify(old?.ids) === JSON.stringify(next?.ids)) continue;
    if (!next) {
      if (old) rows.push([old.value.kind, old.value.id, null, []]);
      continue;
    }
    const { value, files } = next;
    const images = [];
    if (value.kind === 'note') {
      const refs = value.attachments ?? [];
      if (refs.length !== files.length) throw Error('Note image references do not match its files.');
      for (const [i, ref] of refs.entries()) {
        const prior = old?.value.attachments?.findIndex(r => r.id === ref.id) ?? -1;
        if (prior !== -1 && JSON.stringify(old.files[prior]) === JSON.stringify(files[i])) continue;
        const bytes = await replica.attachment(files[i]);
        images.push({ ...ref, name: localNames.get(ref.id) ?? ref.id, data: bytes.toBase64() });
      }
    }
    // An artifact's first file holds its thumbnail.
    const thumbnail = value.kind === 'artifact' ? value.thumbnail : undefined;
    if (thumbnail?.id && files[0]) {
      const same = old?.value.thumbnail?.id === thumbnail.id && JSON.stringify(old.files[0]) === JSON.stringify(files[0]);
      if (!same) {
        const bytes = await replica.attachment(files[0]);
        images.push({ ...thumbnail, name: thumbnail.id, data: bytes.toBase64() });
      }
    }
    rows.push([value.kind, value.id, value, images]);
  }
  await sql('save', { ...state, academicProjection: true, learningProjection: true }, rows);
  if (rows.length) window.dispatchEvent(new Event('replica-change'));
}

if (session) {
  replica = new sdk.Replica(session, {
    scope, lock, state: () => sql('state'), save,
    chunk: async id => {
      const data = await sql('chunk', id);
      return data && Uint8Array.fromBase64(data);
    },
    saveChunk: (id, bytes) => sql('saveChunk', id, bytes.toBase64()),
  }, { socket: () => new WebSocket(service.replace(/^http/, 'ws') + '/v1/relay') });
  await lock(async () => {
    const previous = await sql('state');
    if (previous && !(previous.academicProjection && previous.learningProjection)) await save(previous);
  });
  replica.start();
  addEventListener('pagehide', () => replica.close());
  replica.addEventListener('change', () => scheduleMirror());
  window.gestalter.onMirrorChange?.(() => scheduleMirror());
  setInterval(() => scheduleMirror(), 60_000);
  const folder = await sql('mirrorFolder');
  if (folder) await watchMirror(folder);
}
export const status = () => replica?.syncStatus() ?? 'Local workspace';
// HTTP calls use the app's /v1 proxy, so they take the relative origin.
const api = (path, method = 'GET') => sdk.request('', path, { session, method });
export const devices = () => api('devices');
export const revokeDevice = id => api('devices/' + encodeURIComponent(id), 'DELETE');
export async function deleteAccount() {
  await api('account', 'DELETE');
  replica.close();
  await remembered.clear(session);
  location.reload();
}
export async function login(name, password, signup) {
  const unlocked = await sdk.signIn('', { name, password, signup, device: 'theadoc-desktop' });
  await remembered.save({ ...unlocked, origin: service });
  location.reload();
}
export async function logout() {
  await sdk.logout({ ...session, origin: '' });
  replica.close();
  await remembered.clear(session);
  location.reload();
}

const noteWrites = new Set(['saveNote', 'deleteNote', 'link', 'attachImage', 'detachImage', 'placeNote']);
const writes = new Set([...noteWrites, 'importInbox', 'deferInbox', 'removeInbox', 'restoreRecord',
  'importSources', 'saveSource', 'deleteSource', 'editSourceLinks', 'reconcileSource', 'addAnnotation', 'saveList',
  'startGoal', 'addProgress', 'saveCard', 'deleteCard', 'reviewCard']);
export async function call(method, args, observed) {
  if (!session || method === 'pickInboxFolder' || method === 'saveBibtexFile' || method === 'openUrl')
    return window.gestalter.call(method, ...args);
  if (!writes.has(method)) {
    if (method !== 'getNote') return sql(method, ...args);
    return lock(async () => {
      const note = await sql(method, ...args);
      if (note) {
        const group = sdk.entries(await replica.records()).find(g => g.key === sdk.recordKey(note));
        note.olympHeads = visible(group).ids;
      }
      return note;
    });
  }
  let result;
  let noteKey;
  let existingIds;
  let noteChangeIndex;
  const ids = await replica.writeBatch(async groups => {
    const byKey = new Map(groups.map(g => [g.key, g]));
    if (noteWrites.has(method)) {
      noteKey = sdk.recordKey({ kind: 'note', id: args[0] });
      existingIds = visible(byKey.get(noteKey))?.ids ?? [];
      if (observed && JSON.stringify(existingIds) !== JSON.stringify(observed))
        throw Error('This note changed on another device. Reopen it before editing.');
    }
    const plan = await sql('prepare', method, args);
    result = plan.result;
    localNames = new Map();
    return plan.changes.map((change, index) => {
      const key = sdk.recordKey(change);
      if (key === noteKey) noteChangeIndex = index;
      const group = byKey.get(key);
      if (group?.versions.length > 1) throw Error('This record has conflicting versions.');
      const prior = visible(group);
      const files = [];
      const attachments = [];
      const refs = change.kind === 'note' ? change.value?.attachments ?? [] : [];
      for (const ref of refs) {
        const image = change.images[ref.id];
        if (image) {
          localNames.set(ref.id, image.name);
          attachments.push(Uint8Array.fromBase64(image.data));
        } else {
          const index = prior.value.attachments.findIndex(r => r.id === ref.id);
          files.push(prior.files[index]);
        }
      }
      return { key, value: change.value, deleted: change.value === null,
        files: change.kind === 'note' || !change.value ? files : prior?.files, attachments };
    });
  });
  scheduleMirror();
  if (noteKey && result) result.olympHeads = noteChangeIndex === undefined ? existingIds : [ids[noteChangeIndex]];
  return result;
}

// Plain-file copy: the whole base mirrored to a folder of JSON files and back
// (theadoc-core doc/folder.md). Planning and file writes happen in Python; this
// loop plans inside writeBatch, so the plan and the Olymp writes see one snapshot.

function updateMirror(patch) {
  mirror = { ...mirror, ...patch };
  for (const listener of mirrorListeners) listener(mirror);
}
export const mirrorState = () => mirror;
export function onMirror(listener) {
  mirrorListeners.add(listener);
  return () => mirrorListeners.delete(listener);
}

async function watchMirror(folder) {
  updateMirror({ folder, status: folder ? 'Waiting' : 'Off', paused: 0, refused: [], conflicts: 0 });
  await window.gestalter.call('watchMirror', folder);
  scheduleMirror();
}

function scheduleMirror(mode = 'normal') {
  if (!replica || !mirror.folder) return;
  clearTimeout(mirrorTimer);
  const run = () => { mirrorQueue = mirrorQueue.then(() => mirrorPass(mode)).catch(error =>
    updateMirror({ status: 'Stopped: ' + error.message })); };
  if (mode === 'normal') mirrorTimer = setTimeout(run, 1500);
  else run();
  return mirrorQueue;
}

async function mirrorPass(mode) {
  if (!mirror.folder) return;
  let plan;
  const ids = await replica.writeBatch(async groups => {
    plan = await sql('mirrorPlan', groups, mode);
    return plan.paused ? [] : plan.olymp.map(({ key, value, deleted, observed, files }) =>
      ({ key, value, deleted, observed, files: files ?? [] }));
  });
  const shown = { refused: plan.refused, conflicts: plan.conflicts };
  if (plan.paused) {
    updateMirror({ ...shown, paused: plan.paused, status: `Paused: ${plan.paused} records would be deleted` });
    return;
  }
  const attachments = {};
  for (const { path, files } of plan.attachments)
    attachments[path] = await Promise.all(files.map(async file => (await replica.attachment(file)).toBase64()));
  await sql('mirrorApply', ids, attachments);
  updateMirror({ ...shown, paused: 0, status: 'In step · ' + new Date().toLocaleTimeString() });
}

export const pickMirrorFolder = () => window.gestalter.call('pickMirrorFolder');
export async function setMirrorFolder(folder) {
  await sql('setMirrorFolder', folder);
  await watchMirror(folder);
}
// After a pause: 'apply' carries out the deletions, 'restore' puts the records back.
export const resolveMirror = mode => scheduleMirror(mode);
