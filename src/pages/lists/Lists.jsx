import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { Pencil, Shuffle } from 'lucide-react';
import { InlineMarkdown } from '../../dumb/InlineMarkdown';
import { useRead } from '../../entities/workspace/useRead';
import { ListEditor } from './ListEditor';
import { sample } from './sample';

export function Lists() {
  const { revision, changed } = useOutletContext();
  const { value: lists, error } = useRead('listLists', undefined, revision);
  const [shown, setShown] = useState({});
  const [editing, setEditing] = useState(null);

  // Keep each list's drawn notes while they still belong to it; draw for new or shrunken lists.
  useEffect(() => {
    if (!lists) return;
    setShown((previous) => Object.fromEntries(lists.map((list) => {
      const ids = list.notes.map((note) => note.id);
      const kept = (previous[list.tag] ?? []).filter((id) => ids.includes(id));
      return [list.tag, kept.length === Math.min(3, ids.length) ? kept : sample(ids, kept)];
    })));
  }, [lists]);

  const shuffle = (list) => setShown((previous) => ({
    ...previous, [list.tag]: sample(list.notes.map((note) => note.id), [], previous[list.tag]),
  }));

  return <main className="mx-auto w-full max-w-3xl space-y-6 p-5">
    <h1 className="text-xl font-semibold">Lists</h1>
    {error && <p role="alert" className="alert alert-error">{error}</p>}
    {lists?.length === 0 && <p className="text-base-content/65">No lists yet. Tag notes with <code>list-</code> followed by a name, e.g. <code>list-books-to-read</code>.</p>}
    {lists?.map((list) => <section key={list.tag} aria-label={list.title}>
      <div className="flex items-center gap-1 border-b border-base-300 pb-1">
        <h2 className="min-w-0 flex-1 truncate font-semibold">{list.title}</h2>
        <span className="text-sm text-base-content/60">{list.notes.length}</span>
        <button type="button" className="btn btn-ghost btn-square btn-sm" title="Shuffle" aria-label={`Shuffle ${list.title}`}
          disabled={list.notes.length <= 3} onClick={() => shuffle(list)}><Shuffle size={16} /></button>
        <button type="button" className="btn btn-ghost btn-square btn-sm" title="Edit list" aria-label={`Edit ${list.title}`}
          onClick={() => setEditing(list)}><Pencil size={16} /></button>
      </div>
      <ul>
        {(shown[list.tag] ?? []).map((id) => list.notes.find((note) => note.id === id)).filter(Boolean).map((note) =>
          <li key={note.id}><Link to={`/notes/${note.id}`} className="block truncate py-1.5 hover:bg-base-200">
            <InlineMarkdown>{note.title || note.label || '(empty)'}</InlineMarkdown>
          </Link></li>)}
      </ul>
    </section>)}
    {editing && <ListEditor key={editing.tag} list={editing} onClose={() => setEditing(null)} onSaved={changed} />}
  </main>;
}
