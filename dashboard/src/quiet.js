import { onTheWall } from './dates.js';

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** Is this one of the hours when this person wants silence? The same answer as `src/platform/notices.js`. */
export function isSilent(quiet, ts = Date.now()) {
  if (!quiet?.from || !quiet?.to || quiet.from === quiet.to) return false;
  const wall = onTheWall(ts);
  const now = wall.hour * 60 + wall.minute;
  const [from, to] = [minutes(quiet.from), minutes(quiet.to)];
  return from < to ? now >= from && now < to : now >= from || now < to;
}
