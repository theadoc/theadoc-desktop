import { useState } from 'react';
import { call } from '../../entities/workspace/storage';
import { ImageMarker } from './CardText';

const tagsOf = (text) => text.split(',').map((tag) => tag.trim()).filter(Boolean);

/** Writes a new card or edits one; fields the editor doesn't show stay as they are. */
export function CardEditor({ card, deck, onSaved, onDeleted, onCancel }) {
  const [front, setFront] = useState(card?.front ?? '');
  const [back, setBack] = useState(card?.back ?? '');
  const [tags, setTags] = useState((card?.tags ?? (deck ? [deck] : [])).join(', '));
  const [suspended, setSuspended] = useState(Boolean(card?.suspended));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (work) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  };
  const save = (event) => {
    event.preventDefault();
    run(async () => onSaved(await call('saveCard', { front, back, tags: tagsOf(tags), suspended }, card?.id)));
  };
  const remove = () => {
    if (!confirm('Delete this card? Its review history is kept but no longer used.')) return;
    run(async () => { await call('deleteCard', card.id); onDeleted(); });
  };

  return <form onSubmit={save} className="flex max-w-2xl flex-col gap-3 p-4 text-sm" aria-label={card ? 'Edit card' : 'New card'}>
    <label className="flex flex-col gap-1"><span className="font-medium">Front</span>
      {card?.frontImage && <ImageMarker />}
      <textarea className="textarea min-h-24 w-full" value={front} required={!card?.frontImage} autoFocus onChange={(event) => setFront(event.target.value)} /></label>
    <label className="flex flex-col gap-1"><span className="font-medium">Back</span>
      {card?.backImage && <ImageMarker />}
      <textarea className="textarea min-h-24 w-full" value={back} required={!card?.backImage} onChange={(event) => setBack(event.target.value)} /></label>
    <label className="flex flex-col gap-1"><span className="font-medium">Tags <span className="font-normal text-base-content/65">(comma-separated; a deck is a tag)</span></span>
      <input className="input input-sm w-full" value={tags} onChange={(event) => setTags(event.target.value)} /></label>
    <label className="flex items-center gap-2"><input type="checkbox" className="checkbox checkbox-sm" checked={suspended}
      onChange={(event) => setSuspended(event.target.checked)} /> Suspended (left out of practice)</label>
    {error && <p role="alert" className="alert alert-error">{error}</p>}
    <div className="flex gap-2">
      <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onCancel}>Cancel</button>
      {card && <button type="button" className="btn btn-ghost btn-sm ms-auto text-error" disabled={busy} onClick={remove}>Delete</button>}
    </div>
  </form>;
}
