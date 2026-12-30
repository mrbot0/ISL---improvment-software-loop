import { ACTIVE_PROJECT_ID } from '../config.js';
import { can } from './rbac.js';
import { called } from './comments.js';

/**
 * WHO ELSE HAS THE SAME THING OPEN, NOW.
 *
 * Two people reading the same change do not know of each other: one approves it while the other is writing why not. Each
 * page says on its live connection which one thing it has open, and the others who have it open are told, by name. It is
 * known only while the connection is there: nothing is written down, and nobody can ask where somebody was.
 */
const THING = /^[a-z]{2,12}:[\w.-]{1,80}$/;
const WINDOW_MS = 10_000;
const MOST_IN_WINDOW = 30;

const open = (ws) => ws.user && ws.readyState === ws.OPEN;

/** Tells everybody who has this open who the others are. The same person in two windows is one, and not somebody else. */
function tellAbout(about, clients) {
  const here = [...clients].filter((ws) => open(ws) && ws.looking === about);
  const people = [...new Map(here.map((ws) => [ws.user.id, { id: ws.user.id, name: called(ws.user) }])).values()];
  for (const ws of here) ws.send(JSON.stringify({ type: 'presence', about, people: people.filter((p) => p.id !== ws.user.id) }));
}

function move(ws, about, clients) {
  const before = ws.looking ?? null;
  if (before === about) return;
  ws.looking = about;
  if (before) tellAbout(before, clients);
  if (about) tellAbout(about, clients);
}

/** @param {() => Iterable<object>} clients  every live connection, asked for each time */
export function followPresence(ws, clients) {
  let since = 0;
  let count = 0;
  ws.on('message', (raw, isBinary) => {
    if (isBinary || !ws.user) return;
    const now = Date.now();
    if (now - since > WINDOW_MS) { since = now; count = 0; }
    if (++count > MOST_IN_WINDOW) return;
    let said;
    try { said = JSON.parse(raw); } catch { return; }
    if (!said || typeof said !== 'object' || !('looking' in said)) return;
    const about = typeof said.looking === 'string' && THING.test(said.looking) && can(ACTIVE_PROJECT_ID, ws.user, 'project.read') ? said.looking : null;
    move(ws, about, clients());
  });
  ws.on('close', () => move(ws, null, clients()));
}
