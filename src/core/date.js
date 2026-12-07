const DAY = 86_400_000;

export function utcDate(value = new Date()) {
  return new Date(value).toISOString().slice(0, 10);
}

export function nextReset(now = new Date()) {
  return new Date(Date.parse(utcDate(now)) + DAY);
}

export function isUtcDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date)) && utcDate(date) === date;
}

export function scheduleForLaunch(schedule, launchDate) {
  if (launchDate === undefined) return schedule;
  const first = schedule.entries[0];
  if (!isUtcDate(launchDate) || first?.number !== 1) {
    throw new Error('launch_date requires a valid UTC date and an opening puzzle numbered 1.');
  }
  if (first.date === launchDate) return schedule;
  const offset = Date.parse(launchDate) - Date.parse(first.date);
  const shift = entry => ({...entry, date: utcDate(Date.parse(entry.date) + offset)});
  return {
    ...schedule,
    entries: schedule.entries.map(shift),
    ...(schedule.retained_versions && {retained_versions: schedule.retained_versions.map(shift)}),
  };
}

function entries(schedule) {
  return Array.isArray(schedule) ? schedule : schedule.entries ?? [];
}

export function openingPuzzle(schedule) {
  const first = schedule?.entries?.[0];
  return schedule?.mode === 'release' && first?.number === 1 ? first : null;
}

export function dailyPuzzle(schedule, date = utcDate()) {
  const day = utcDate(date);
  return entries(schedule).find(entry => entry.date === day) ?? null;
}

export function archivePuzzles(schedule, date = utcDate()) {
  const day = utcDate(date);
  return entries(schedule).filter(entry => entry.date < day)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function previousDate(date) {
  return utcDate(Date.parse(date) - DAY);
}
