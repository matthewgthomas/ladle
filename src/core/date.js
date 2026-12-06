const DAY = 86_400_000;

export function utcDate(value = new Date()) {
  return new Date(value).toISOString().slice(0, 10);
}

export function nextReset(now = new Date()) {
  return new Date(Date.parse(utcDate(now)) + DAY);
}

function entries(schedule) {
  return Array.isArray(schedule) ? schedule : schedule.entries ?? [];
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
