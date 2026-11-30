import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { InlineMarkdown } from '../../dumb/InlineMarkdown';
import { useToast } from '../../dumb/Toasts';
import { call } from '../../entities/workspace/storage';
import { useRead } from '../../entities/workspace/useRead';
import { GoalEditor } from './GoalEditor';
import { WeekHeatmap } from './WeekHeatmap';
import { localTimestamp } from './time';

const when = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function Goal() {
  const { revision, changed } = useOutletContext();
  const { toast } = useToast();
  const { value: goal, error } = useRead('getGoal', undefined, revision);
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState('');
  const [failure, setFailure] = useState('');

  const add = async (event) => {
    event.preventDefault();
    if (!description.trim()) return;
    setFailure('');
    try {
      await call('addProgress', crypto.randomUUID(), goal.id, description, localTimestamp());
      setDescription('');
      changed();
    } catch (problem) {
      setFailure(problem.message);
    }
  };

  const remove = async (entry) => {
    try {
      const removed = await call('deleteNote', entry.id);
      changed();
      toast('Progress removed.', { action: { label: 'Undo', run: async () => {
        await call('restoreRecord', removed.record, removed.images);
        changed();
      } } });
    } catch (problem) {
      toast(problem.message, { error: true });
    }
  };

  const done = goal?.progress.length ?? 0;
  const share = goal?.target ? done / goal.target : 0;

  return <main className="mx-auto w-full max-w-3xl space-y-6 p-5">
    {error && <p role="alert" className="alert alert-error">{error}</p>}
    {goal === null && <section className="flex flex-col items-center gap-3 py-16 text-center">
      <Target size={28} className="text-base-content/40" />
      <p className="text-base-content/65">No goal yet. Pick one thing worth counting.</p>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing(true)}>Set a goal</button>
    </section>}
    {goal && <>
      <header className="space-y-3">
        <div className="flex items-start gap-2">
          <h1 className="min-w-0 flex-1 text-xl font-semibold wrap-break-word"><InlineMarkdown>{goal.content}</InlineMarkdown></h1>
          <button type="button" className="btn btn-ghost btn-square btn-sm" title="Change goal" aria-label="Change goal"
            onClick={() => setEditing(true)}><Pencil size={16} /></button>
        </div>
        <div className="flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-base-300" role="progressbar"
            aria-valuemin={0} aria-valuemax={goal.target} aria-valuenow={done}>
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.min(100, share * 100)}%` }} />
          </div>
          <span className="text-sm tabular-nums text-base-content/70">
            <span className="font-semibold text-base-content">{done}</span> / {goal.target} · {Math.round(share * 100)}%
          </span>
        </div>
      </header>
      <WeekHeatmap progress={goal.progress} />
      <section className="space-y-2" aria-label="Progress">
        <form onSubmit={add} className="flex gap-2">
          <input className="input input-sm flex-1" value={description} placeholder="What did you get done?"
            aria-label="Progress description" onChange={(event) => setDescription(event.target.value)} />
          <button type="submit" className="btn btn-primary btn-sm" disabled={!description.trim()}><Plus size={16} /> Add</button>
        </form>
        {failure && <p role="alert" className="alert alert-error">{failure}</p>}
        <ul className="divide-y divide-base-300">
          {goal.progress.map((entry) => <li key={entry.id} className="group flex items-center gap-3 py-1.5 text-sm">
            <span className="min-w-0 flex-1 truncate"><InlineMarkdown>{entry.description}</InlineMarkdown></span>
            <time dateTime={entry.at} className="shrink-0 text-xs text-base-content/55">{when.format(new Date(entry.at))}</time>
            <button type="button" className="btn btn-ghost btn-square btn-sm opacity-0 group-hover:opacity-100 focus:opacity-100"
              title="Remove" aria-label={`Remove ${entry.description}`} onClick={() => remove(entry)}><Trash2 size={14} /></button>
          </li>)}
        </ul>
      </section>
    </>}
    {editing && <GoalEditor goal={goal} onClose={() => setEditing(false)} onSaved={changed} />}
  </main>;
}
