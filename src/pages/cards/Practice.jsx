import { useCallback, useEffect, useState } from 'react';
import { call } from '../../entities/workspace/storage';
import { CardSide } from './CardText';
import { practiceQueue } from './schedule';

/** The four answers and the learning event score each records. */
const ANSWERS = [['Again', -2], ['Hard', -1], ['Good', 1], ['Easy', 2]];

/** One card at a time: due cards first, then new ones; Space reveals, 1–4 answer. */
export function Practice({ data, deck, onReviewed, onDone }) {
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { due, fresh } = practiceQueue(data, deck);
  const card = due[0] ?? fresh[0];

  const answer = useCallback(async (score) => {
    if (!card || !revealed || busy) return;
    setBusy(true);
    setError('');
    try {
      await call('reviewCard', card.id, score, Date.now());
      setRevealed(false);
      onReviewed();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }, [card, revealed, busy, onReviewed]);

  useEffect(() => {
    const key = (event) => {
      if (event.target.closest?.('input, textarea, select') || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === ' ' && !revealed) { event.preventDefault(); setRevealed(true); }
      else if (['1', '2', '3', '4'].includes(event.key)) answer(ANSWERS[Number(event.key) - 1][1]);
      else if (event.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [revealed, answer, onDone]);

  if (!card) return <div className="flex flex-col items-start gap-3 p-6">
    <p>All done for now.</p>
    <button type="button" className="btn btn-sm" onClick={onDone}>Back to cards</button>
  </div>;

  return <section className="flex max-w-2xl flex-col gap-4 p-6" aria-live="polite" aria-label="Practice">
    <p className="text-xs text-base-content/65">{due.length} due · {fresh.length} new</p>
    <CardSide card={card} side="front" className="text-xl" />
    {revealed && <CardSide card={card} side="back" className="border-t border-base-300 pt-4" />}
    {error && <p role="alert" className="alert alert-error">{error}</p>}
    <div className="flex flex-wrap gap-2">
      {revealed
        ? ANSWERS.map(([label, score], index) => <button key={label} type="button" className="btn btn-sm" disabled={busy}
          autoFocus={score === 1} onClick={() => answer(score)}>{label} <kbd className="kbd kbd-xs">{index + 1}</kbd></button>)
        : <button type="button" className="btn btn-primary btn-sm" autoFocus onClick={() => setRevealed(true)}>
          Show answer <kbd className="kbd kbd-xs">Space</kbd></button>}
      <button type="button" className="btn btn-ghost btn-sm ms-auto" onClick={onDone}>Stop</button>
    </div>
  </section>;
}
