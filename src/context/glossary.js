import { db, getSetting, setSetting } from '../db.js';
import { getProfile } from './contextDb.js';
import { emit } from '../bus.js';

/**
 * WHAT THE WORDS OF THIS PROJECT MEAN.
 *
 * "Booking", "tenant", "shift": the same word is another thing in another program, and a model that does not know fills
 * in what is usual. The documents give the first list; a person corrects it, and what a person wrote always wins and
 * survives when the documents are read again. The agents that plan, write and review read the result.
 */
const KEY = 'glossary.own';
const MOST = 200;
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const own = () => { try { return getSetting(KEY, []) || []; } catch { return []; } };
const bad = (message) => Object.assign(new Error(message), { status: 400 });

/** @returns {Array<{term, definition, by: 'you'|'documents'}>} */
export function glossary() {
  const mine = own();
  const fromDocuments = (getProfile()?.glossary || [])
    .map((g) => ({ term: clean(g?.term, 60), definition: clean(g?.definition, 300) }))
    .filter((g) => g.term && g.definition && !mine.some((m) => same(m.term, g.term)));
  return [...mine.filter((m) => !m.hidden).map((m) => ({ term: m.term, definition: m.definition, by: 'you' })), ...fromDocuments.map((g) => ({ ...g, by: 'documents' }))]
    .sort((a, b) => a.term.localeCompare(b.term));
}

export function defineTerm(term, definition) {
  const t = clean(term, 60);
  const d = clean(definition, 300);
  if (!t || !d) throw bad('a word and what it means are both needed');
  const rest = own().filter((m) => !same(m.term, t));
  if (rest.length >= MOST) throw bad(`the glossary holds ${MOST} words at most`);
  setSetting(KEY, [...rest, { term: t, definition: d }]);
  emit('context.glossary', { term: t });
  return glossary();
}

/** A word from the documents is hidden, not deleted: it would come back the next time they are read. */
export function forgetTerm(term) {
  const t = clean(term, 60);
  const fromDocuments = (getProfile()?.glossary || []).some((g) => same(clean(g?.term, 60), t));
  setSetting(KEY, [...own().filter((m) => !same(m.term, t)), ...(fromDocuments ? [{ term: t, hidden: true }] : [])]);
  emit('context.glossary', { term: t });
  return glossary();
}

const lines = (list) => list.map((g) => `- ${g.term}: ${g.definition}`).join('\n');
/** For the agents, apart by who wrote it: what comes from the documents is information, what a person wrote is a fact. */
export function glossaryForAgents(limit = 24) {
  const all = glossary();
  const mine = all.filter((g) => g.by === 'you').slice(0, limit);
  return { operator: lines(mine), documents: lines(all.filter((g) => g.by === 'documents').slice(0, Math.max(6, limit - mine.length))) };
}

/* ----------------------------- words to explain ---------------------------- */

// Words of every program: they say nothing about this one.
const COMMON = new Set(`
about accept access action active adapter added after align alert alpha apply array async attach auth avatar await back badge banner base batch
before begin block body bool border boolean bottom build button byte cache call callback card case cell chain change char chart check child class
clean clear click client clone close code color column command commit common compare component compute config confirm connect console const
constant content context control controller convert cookie copy core count create cross current cursor custom dark data database date debug decode default
define delete deploy desc detail dialog diff dir disable disabled dispatch display div document done down draft drag draw drop dropdown dump each edit
editor element email empty enable encode engine entity entry enum environment equal error event exec execute exists exit expand export extract factory fail
failed fallback false feature fetch field file fill filter final find first fixed flag flat float flush focus font footer force form format found from func
function generate generic get given global grid group guard handle handler hash head header health height helper hidden hide history home hook host hover html
icon image import index info init initial inner input insert inside instance interface internal interval invalid item items iterator join json keep keys kind
label language last layout lazy leading left length level library light limit line link list listen listener load loader local locale lock log logger login logout
logs loop main make manager mapper mark mask match matrix max memory menu merge message meta method metric metrics middleware migrate migration min mobile mock
modal mode model module mount mouse move multi name navigate network next node none normalize note notification null number object offset open option options order
other outer output overlay owner pack package padding page pagination panel param params parent parse parser part partial password patch path pattern payload
pending percent permission pick placeholder plugin point popup port position post prefix prepare preset press prev preview print private process profile progress
promise prop props provider proxy public push query queue quick random range rate read reader ready recent record redirect reduce ref refresh register registry
relation reload remove rename render replace report repository request require reset resolve resource response rest restore result retry return right role root round
route router routes rule rules run runner safe sample save scale scan schema scope score screen script scroll search section seed select selected selector send serialize
server service session set setting settings setup shape share shared show shown sidebar sign signal simple single size skip sleep slice slot small snapshot socket sort
source space spec split stack start state static stats status step stop storage store stream string strip style submit subscribe success suffix sum summary support
switch sync system table tag target task temp template test text theme time timeout timer timestamp title toast toggle token tool tooltip top total trace
transform transition tree trigger trim true type types undefined unique unit unknown update upload upsert url usage user users util utils valid validate validator value values
variable variant vector verify version view visible wait warn warning watch weight width window with wrap wrapper write writer zone zoom
`.split(/\s+/).filter(Boolean));

const words = (name) => String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z]+/).map((w) => w.toLowerCase()).filter((w) => w.length > 3);
const singular = (w) => (w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

/** Words this project uses all over and nobody has explained: in the names of at least four files. */
export function wordsToExplain(limit = 8) {
  const known = glossary().flatMap((g) => words(g.term).map(singular)).concat(own().map((m) => m.term.toLowerCase()));
  const where = new Map();
  for (const r of db.prepare('SELECT path, name FROM functions').all()) {
    for (const w of new Set([...words(r.name), ...words(r.path.split('/').slice(-1)[0].replace(/\.\w+$/, ''))].map(singular))) {
      if (COMMON.has(w) || COMMON.has(`${w}s`) || known.includes(w)) continue;
      if (!where.has(w)) where.set(w, new Set());
      where.get(w).add(r.path);
    }
  }
  return [...where].filter(([, files]) => files.size >= 4).map(([word, files]) => ({ word, files: files.size })).sort((a, b) => b.files - a.files).slice(0, limit);
}
