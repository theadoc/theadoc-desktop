import { useEffect, useRef, useState } from 'react';
import { call } from '../../entities/workspace/storage';

/** One form for the list title (its implied tag) and every member note's title. */
export function ListEditor({ list, onClose, onSaved }) {
  const dialog = useRef(null);
  const [title, setTitle] = useState(list.title);
  const [titles, setTitles] = useState(() => Object.fromEntries(list.notes.map((note) => [note.id, note.title])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current.showModal(); }, []);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await call('saveList', list.tag, title, list.notes.map((note) => ({ id: note.id, title: titles[note.id] })));
      onSaved();
      onClose();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  };

  return <dialog ref={dialog} onClose={onClose} aria-label={`Edit ${list.title}`}
    className="m-auto w-full max-w-lg rounded-lg border border-base-300 bg-base-100 p-0 text-base-content backdrop:bg-black/40">
    <form onSubmit={submit} className="flex max-h-[85dvh] flex-col gap-3 p-4 text-sm">
      <label className="flex flex-col gap-1">
        <span className="font-medium">List title</span>
        <input className="input input-sm" value={title} autoFocus onChange={(event) => setTitle(event.target.value)} />
      </label>
      <fieldset className="flex min-h-0 flex-col gap-1 overflow-y-auto">
        <legend className="mb-1 font-medium">Notes</legend>
        {list.notes.map((note) => <input key={note.id} className="input input-sm" aria-label={`Title of ${note.label || note.id}`}
          placeholder={note.label || 'Title'} value={titles[note.id]}
          onChange={(event) => setTitles((previous) => ({ ...previous, [note.id]: event.target.value }))} />)}
      </fieldset>
      {error && <p role="alert" className="alert alert-error">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => dialog.current.close()}>Cancel</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  </dialog>;
}
