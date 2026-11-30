const pad = (value) => String(value).padStart(2, '0');
const day = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** 2026-11-30T14:05:12+01:00 — the wall-clock time where the progress happened. */
export function localTimestamp(date = new Date()) {
  const offset = -date.getTimezoneOffset();
  const sign = offset < 0 ? '-' : '+';
  const zone = `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  return `${day(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${zone}`;
}

/** The Monday starting the week of a YYYY-MM-DD... string, read as a local date. */
export function weekStart(text) {
  const [year, month, date] = text.slice(0, 10).split('-').map(Number);
  const start = new Date(year, month - 1, date);
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  return start;
}

/** The last `count` weeks, oldest first, each with how many progress entries fall into it. */
export function weekBuckets(progress, count, now = new Date()) {
  const current = weekStart(day(now));
  const weeks = Array.from({ length: count }, (_, index) => {
    const start = new Date(current);
    start.setDate(start.getDate() - 7 * (count - 1 - index));
    return { start, key: day(start), count: 0 };
  });
  const byKey = new Map(weeks.map((week) => [week.key, week]));
  for (const entry of progress) {
    const week = byKey.get(day(weekStart(entry.at)));
    if (week) week.count += 1;
  }
  return weeks;
}
