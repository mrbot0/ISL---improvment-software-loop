import { basic, clean, enc, list, speaker } from './trackerTalk.js';

/**
 * The change request of a release, in the register where the company approves what goes out.
 *
 * With a user, the token is their password; alone, it is a key for the REST API. The sign-in tokens of ServiceNow last
 * half an hour, so they are of no use here.
 */
const headers = (t) => ({ ...(t.user ? { authorization: basic(t.user, t.token) } : { 'x-sn-apikey': t.token }) });
const talk = speaker({ api: (site) => `${site}/api/now`, headers });
const FIELDS = 'sysparm_fields=sys_id,number,state,start_date,end_date';
const TABLE = '/table/change_request';

/** The states of a change request. A company can add its own between them. */
export const STATE = { new: -5, assess: -4, authorize: -3, scheduled: -2, implement: -1, review: 0, closed: 3, canceled: 4 };
/** Where a request goes from the first state, which is the only one it can be born in. */
const FIRST = { normal: STATE.assess, emergency: STATE.authorize, standard: STATE.scheduled };

/** The dates are written in UTC, without saying so. */
const when = (s) => { const ms = Date.parse(`${String(s ?? '').replace(' ', 'T')}Z`); return Number.isFinite(ms) ? ms : null; };
const shown = (t, r) => {
  const state = Number.parseInt(r?.state, 10);
  return {
    key: String(r?.sys_id ?? ''), number: String(r?.number ?? ''), url: `${t.site}/change_request.do?sys_id=${enc(r?.sys_id ?? '')}`,
    state, from: when(r?.start_date), until: when(r?.end_date),
    // Approved is what waits for its day, or is at work. A refusal sends a request back to where it began.
    approved: state === STATE.scheduled || state === STATE.implement, refused: state === STATE.new || state === STATE.canceled,
  };
};
const one = async (t, method, path, body) => {
  const made = shown(t, (await talk(t, method, `${path}?${FIELDS}`, body))?.result);
  if (!made.key || Number.isNaN(made.state)) throw new Error('the answer is not the one of this kind of tracker: check the address');
  return made;
};
const groupOf = async (t) => {
  const [group] = list((await talk(t, 'GET', `/table/sys_user_group?sysparm_query=${enc(`name=${t.place}`)}&sysparm_limit=1&sysparm_fields=sys_id`))?.result);
  if (!group?.sys_id) throw new Error('there is no group with this name, or this user may not see it');
  return group.sys_id;
};

export const serviceNow = {
  name: 'ServiceNow',
  site: '',
  changes: true,
  waits: true, // nothing goes out before the approval, unless told otherwise
  labels: Object.keys(FIRST),
  place: (s) => /^[^\n^]{1,80}$/.test(s), // a ^ begins another condition there
  wrongPlace: 'Write the name of the group the change requests are for.',
  /** Whether it may read the change requests, and whether the group is there: one that is not would leave them to nobody. */
  check: async (t) => { await talk(t, 'GET', `${TABLE}?sysparm_limit=1&${FIELDS}`); await groupOf(t); },
  ask: async (t, { title, text, back, tests, type }) => one(t, 'POST', TABLE, {
    short_description: clean(title).slice(0, 160), description: clean(text), backout_plan: clean(back), test_plan: clean(tests), assignment_group: await groupOf(t), type,
  }),
  /** To who approves. */
  send: (t, key, type) => one(t, 'PATCH', `${TABLE}/${enc(key)}`, { state: String(FIRST[type]) }),
  read: (t, key) => one(t, 'GET', `${TABLE}/${enc(key)}`),
  move: (t, key, state, more = {}) => one(t, 'PATCH', `${TABLE}/${enc(key)}`, { state: String(state), ...more }),
  note: (t, key, text) => one(t, 'PATCH', `${TABLE}/${enc(key)}`, { work_notes: clean(text) }),
};
