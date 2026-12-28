import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { components } from '../core/licences.js';
import { compareWith, foundIn, lookingFor, searchPackages } from './copiedSearch.js';

/** Reads the libraries of a project in a thread apart: thousands of files, and the server keeps answering. */
const { pieces, before = [], root, home, mostMs } = workerData;

/** A package of the project itself, linked where the others are installed, is not somebody else's code. */
function ofTheProject(folder) {
  try {
    const at = path.relative(fs.realpathSync(root), fs.realpathSync(folder));
    return !at.startsWith('..') && !path.isAbsolute(at) && !/(^|[\\/])(node_modules|vendor|deps|site-packages)([\\/]|$)/.test(at);
  } catch { return true; }
}

const looking = lookingFor(pieces);
const packages = looking.mine.length ? components({ root, home, withCode: true }).map(({ code, ...p }) => ({ ...p, folder: code.folder, files: code.files })).filter((p) => p.folder && !ofTheProject(p.folder)) : [];
const { found, ...read } = searchPackages(looking, packages, { mostMs });

// Code that was in the project already, and that this change only moved, was not copied now.
let news = found;
if (found.length && before.length) {
  const old = lookingFor(pieces);
  for (const b of before) compareWith(old, b.file, b.text, {});
  const moved = foundIn(old);
  news = found.filter((f) => !moved.some((m) => m.file === f.file && m.line <= f.line && f.lastLine <= m.lastLine));
}
parentPort.postMessage({ ...read, found: news });
