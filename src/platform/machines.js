import { TEAM_OF } from '../config.js';
import { audit } from './platformDb.js';

/**
 * WHAT THE SERVER KNOWS OF THE OTHER MACHINES: only what the program that keeps the turn (`keep/keeper.js`) tells it.
 *
 * That program started this one, and the address of PostgreSQL stays with it.
 */
const kept = !TEAM_OF && process.env.ISL_KEPT && process.send ? JSON.parse(process.env.ISL_KEPT) : null;
let told = null;

export const machinesNow = () => {
  if (!kept) return { kept: false, machines: [], copy: null };
  const { me, list = [], copy = null } = told ?? {};
  return { kept: true, name: kept.name, machines: list.map(({ id, ...m }) => ({ ...m, atWork: id === me })), copy };
};

/** @param {() => void} leave  stop, tidily: it is asked for, or whoever keeps the turn is not there any more and another machine may start */
export function reportToKeeper(leave) {
  if (!kept) return;
  if (!process.connected) { leave(); return; }
  process.on('message', (m) => {
    if (m?.leave) leave();
    if (m?.machines) told = m.machines;
  });
  process.on('disconnect', leave);
  audit('machine.at_work', { target: kept.name, detail: { turn: kept.epoch, ...(kept.from ? { after: kept.from } : {}) } });
  process.send({ up: true });
}

/** Another machine goes on from here. Only when there is one that is ready: otherwise ISL would stop and start again for nothing. */
export function handOver(actor) {
  const { kept: on, machines, copy } = machinesNow();
  if (!on) throw Object.assign(new Error('ISL is on this machine only'), { status: 409 });
  const next = machines.filter((m) => !m.atWork && !m.trouble && m.seenMs < 30_000 && m.has !== null && copy && copy.version - m.has < 50);
  if (!next.length) throw Object.assign(new Error('No other machine is ready to go on'), { status: 409 });
  audit('machine.handed_over', { actor, target: kept.name });
  process.send({ handOver: true });
  return { to: next.map((m) => m.name) };
}
