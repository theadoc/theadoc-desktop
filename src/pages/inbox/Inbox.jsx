import { flushOpenEditor } from '../../features/note-edit/editorFlush';
import { Clock, FolderUp, Plus, Trash2 } from 'lucide-react';
import { InlineMarkdown } from '../../dumb/InlineMarkdown';
import { useToast } from '../../dumb/Toasts';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { OpenNote } from '../../features/note-edit/note-route';
import { useRead } from '../../entities/workspace/useRead';
import { call } from '../../entities/workspace/storage';

const route = '/inbox';

export function Inbox() {
  const { itemId, id } = useParams();
  const { state } = useLocation();
  const { revision, changed } = useOutletContext();
  const { value: items, error: listError } = useRead('listInbox', undefined, revision);
  // Items being deferred or deleted in the background; the view has already moved on.
  const leaving = useRef(new Set());
  const available = items?.filter((entry) => !leaving.current.has(entry.id));
  const [drawn, setDrawn] = useState();
  const current = itemId ?? (available?.some((entry) => entry.id === drawn) ? drawn : undefined);
  useEffect(() => {
    if (current || !available?.length) return;
    setDrawn(available[Math.floor(Math.random() * available.length)].id);
  }, [current, available]);
  const { value: item, error: itemError, stale } = useRead('getInboxItem', current ?? null, revision,
    { keep: Boolean(current) });
  const { value: notes } = useRead('listNotes', '', revision);
  const navigate = useNavigate();
  const [newId, setNewId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);
  const { toast } = useToast();

  const run = async (work) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const importFolder = () => run(async () => {
    const folder = await call('pickInboxFolder');
    if (!folder) return;
    const result = await call('importInbox', folder.files);
    setReport({ ...result, skipped: folder.skipped });
    changed();
  });

  // Move to the next item right away; the write finishes in the background.
  const leave = async (method) => {
    const left = current;
    if (!left || leaving.current.has(left)) return;
    setError('');
    leaving.current.add(left);
    if (!await flushOpenEditor()) {
      leaving.current.delete(left);
      return;
    }
    const next = items?.find((entry) => !leaving.current.has(entry.id));
    setNewId(crypto.randomUUID());
    navigate(next ? `${route}/${next.id}` : route, { replace: true });
    try {
      const removed = await call(method, left);
      if (method === 'removeInbox') toast(`Deleted ${removed.name} from the inbox.`, { action: { label: 'Undo', run: async () => {
        await call('restoreRecord', removed);
        changed();
        navigate(`${route}/${left}`, { replace: true });
      } } });
    } catch (failure) {
      setError(failure.message);
    } finally {
      leaving.current.delete(left);
      changed();
    }
  };

  const itemPath = `${route}/${current}`;
  useEffect(() => {
    if (current && item === null) navigate(route, { replace: true });
  }, [current, item, items, navigate]);

  const upload = <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={importFolder}>
    <FolderUp size={16} /> Import folder
  </button>;

  return <main className="flex min-h-0 flex-1 flex-col" aria-label="Plaintext inbox">
    <div className="flex items-center gap-2 border-b border-base-300 p-2">
      <span className="min-w-0 flex-1 truncate font-semibold">{item?.name}</span>
      {available && <span className="text-sm text-base-content/60">{available.length} left</span>}
      {upload}
    </div>
    {(error || listError || itemError) && <p role="alert" className="alert alert-error">{error || listError || itemError}</p>}
    {report && <div className="border-b border-base-300 p-2 text-sm">
      <p role="status">Imported {report.added}. Already in inbox {report.duplicates}. Skipped {report.skipped.length}.</p>
      {!!report.skipped.length && <ul>{report.skipped.map(({ name, reason }) => <li key={name}>{name} · {reason}</li>)}</ul>}
    </div>}
    {available?.length === 0 && <div className="flex flex-1 flex-col items-center justify-center gap-3 text-base-content/60">
      <p>The inbox is empty.</p>{upload}
    </div>}
    {item && <div className="grid min-h-0 flex-1 md:grid-cols-2">
      <div className={`flex min-h-0 flex-col border-base-300 md:border-e ${stale ? 'opacity-60' : ''}`} aria-busy={stale}>
        <div className="flex gap-2 border-b border-base-300 p-2">
          <button type="button" className="btn btn-sm" disabled={stale} onClick={() => leave('deferInbox')}><Clock size={16} /> Defer</button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={stale} onClick={() => leave('removeInbox')}><Trash2 size={16} /> Delete</button>
        </div>
        <pre className="min-h-0 flex-1 overflow-y-auto p-3 font-sans whitespace-pre-wrap wrap-break-word">{item.text}</pre>
        {!!item.notes.length && <section aria-label="Notes from this text" className="border-t border-base-300 p-2">
          <h3 className="font-semibold">Notes from this text</h3>
          <ul>{item.notes.map((note) => <li key={note.id}>
            <Link className="link" to={`${itemPath}/${note.id}`} aria-current={note.id === id ? 'page' : undefined}>
              <InlineMarkdown>{note.title || '(empty)'}</InlineMarkdown>
            </Link>
          </li>)}</ul>
        </section>}
      </div>
      <div className="flex min-h-0 flex-col">
        <div className="flex justify-end border-b border-base-300 p-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => {
            navigate(`${itemPath}/${crypto.randomUUID()}`, { state: { draft: true } });
          }}><Plus size={16} /> New note</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <OpenNote key={`${current}/${id ?? newId}`} id={id ?? newId} draft={!id || Boolean(state?.draft)}
            notes={notes ?? []} changed={changed} inboxId={current} returnTo={itemPath} />
        </div>
      </div>
    </div>}
  </main>;
}
