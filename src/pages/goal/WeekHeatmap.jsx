import { weekBuckets } from './time';

const LEVELS = ['bg-base-300', 'bg-primary/25', 'bg-primary/50', 'bg-primary/75', 'bg-primary'];
const month = new Intl.DateTimeFormat(undefined, { month: 'short' });
const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** Last 52 weeks, one cell each, the current week on the right. */
export function WeekHeatmap({ progress }) {
  const weeks = weekBuckets(progress, 52);
  const most = Math.max(1, ...weeks.map((week) => week.count));
  const level = (count) => count === 0 ? 0 : Math.ceil(count / most * (LEVELS.length - 1));
  return <figure className="space-y-1" aria-label="Progress per week">
    <div className="flex gap-[3px]">
      {weeks.map((week) => <div key={week.key} title={`Week of ${date.format(week.start)}: ${week.count}`}
        className={`aspect-square min-w-0 flex-1 rounded-[2px] ${LEVELS[level(week.count)]}`} />)}
    </div>
    <div className="flex gap-[3px] text-[10px] leading-none text-base-content/50" aria-hidden>
      {weeks.map((week, index) => <div key={week.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap">
        {index > 0 && week.start.getMonth() !== weeks[index - 1].start.getMonth() && index < weeks.length - 2
          ? month.format(week.start) : ''}
      </div>)}
    </div>
    <figcaption className="text-xs text-base-content/60">{weeks.at(-1).count} this week</figcaption>
  </figure>;
}
