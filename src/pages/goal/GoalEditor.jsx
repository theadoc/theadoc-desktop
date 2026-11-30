import { useEffect, useRef, useState } from 'react';
import { call } from '../../entities/workspace/storage';
import { HoldButton } from './HoldButton';

/** Starting a new goal retires the current one, so confirming takes a deliberate two-second hold. */
export function GoalEditor({ goal, onClose, onSaved }) {
  const dialog = useRef(null);
  const [content, setContent] = useState(goal?.content ?? '');
  const [target, setTarget] = useState(String(goal?.target || ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current.showModal(); }, []);
  const amount = Number(target);
  const valid = content.trim() && Number.isInteger(amount) && amount >= 1;

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await call('startGoal', crypto.randomUUID(), content, amount);
      onSaved();
      dialog.current.close();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  };

  return <dialog ref={dialog} onClose={onClose} aria-label={goal ? 'Change goal' : 'Set a goal'}
    className="m-auto w-full max-w-lg rounded-lg border border-base-300 bg-base-100 p-0 text-base-content backdrop:bg-black/40">
    <form onSubmit={(event) => event.preventDefault()} className="flex flex-col gap-3 p-4 text-sm">
      <label className="flex flex-col gap-1">
        <span className="font-medium">Goal</span>
        <textarea className="textarea" rows={3} value={content} autoFocus placeholder="Read 100 papers"
          onChange={(event) => setContent(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-medium">Target</span>
        <input className="input input-sm w-32" type="number" min={1} step={1} value={target} placeholder="100"
          onChange={(event) => setTarget(event.target.value)} />
      </label>
      {goal && <p className="text-base-content/65">
        A new goal starts at zero. The current goal and its {goal.progress.length} progress notes stay in your notes.
      </p>}
      {error && <p role="alert" className="alert alert-error">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => dialog.current.close()}>Cancel</button>
        <HoldButton disabled={!valid || busy} onConfirm={save}>{busy ? 'Saving…' : 'Hold to set goal'}</HoldButton>
      </div>
    </form>
  </dialog>;
}
