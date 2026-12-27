import fs from 'node:fs';
import os from 'node:os';
import { DATA_DIR } from '../config.js';

/** How busy this computer is. Every task runs here: a full disk or a full memory looks like a broken change. */
const GB = 1024 ** 3;
let before = null;

const ticks = () => os.cpus().reduce((sum, { times }) => {
  const all = Object.values(times).reduce((a, b) => a + b, 0);
  return { idle: sum.idle + times.idle, all: sum.all + all };
}, { idle: 0, all: 0 });

/** The share of the processor in use since the last time this was asked, or null the first time. */
function processor() {
  const now = ticks();
  const was = before;
  before = now;
  return was && now.all > was.all ? Math.round((1 - (now.idle - was.idle) / (now.all - was.all)) * 100) : null;
}

function disk(dir) {
  try {
    const s = fs.statfsSync(dir);
    return { free: s.bavail * s.bsize, size: s.blocks * s.bsize };
  } catch { return null; } // a network folder that does not say
}

export function machineState(dir = DATA_DIR) {
  const d = disk(dir);
  return {
    cpuPct: processor(),
    freeMemoryPct: Math.round((os.freemem() / os.totalmem()) * 100),
    freeMemoryGb: Math.round((os.freemem() / GB) * 10) / 10,
    freeDiskGb: d ? Math.round((d.free / GB) * 10) / 10 : null,
    diskGb: d ? Math.round(d.size / GB) : null,
  };
}
