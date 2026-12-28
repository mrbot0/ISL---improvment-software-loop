import { extractBuffer } from '../context/extract.js';
import { download, request } from '../core/outbound.js';
import { pageText, without } from '../core/pageText.js';
import { basic, enc, list, speaker } from './trackerTalk.js';

/**
 * Where a company writes what it knows: Confluence in the cloud, Notion, SharePoint. Each gives the list of its pages, with
 * something that changes when a page does, and the text of one. Nothing is ever written there.
 */
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const cut = (items, most, more) => ({ items: items.slice(0, most), whole: !more && items.length <= most });

/* --------------------------------- Confluence --------------------------------- */

const wiki = speaker({ api: (site) => `${site.replace(/\/wiki$/, '')}/wiki/api/v2`, headers: (t) => ({ authorization: basic(t.user, t.token) }) });

/** Its own markup, as text: the code of a block is kept, the settings of a macro are not. */
export const confluenceText = (body) => {
  const [first, ...rest] = String(body || '').split('<![CDATA[');
  const code = (s) => `<pre>${s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</pre>`;
  const plain = rest.map((s) => { const end = s.indexOf(']]>'); return end < 0 ? code(s) : code(s.slice(0, end)) + s.slice(end + 3); });
  return pageText(without([first, ...plain].join(''), ['ac:parameter']), { lines: true });
};

const spaceOf = async (t) => {
  const [space] = list((await wiki(t, 'GET', `/spaces?keys=${enc(t.place)}&limit=1`))?.results);
  if (!space?.id) throw new Error('there is no space with this key, or this account may not see it');
  return space.id;
};

export const confluence = {
  name: 'Confluence',
  site: '',
  pages: async (t, most) => {
    const space = await spaceOf(t);
    const items = [];
    let next = null;
    do {
      const got = await wiki(t, 'GET', `/spaces/${enc(space)}/pages?status=current&limit=250${next ? `&cursor=${enc(next)}` : ''}`);
      for (const p of list(got?.results)) {
        items.push({ key: String(p.id), version: String(p.version?.number ?? ''), title: p.title, url: `${t.site.replace(/\/wiki$/, '')}/wiki${p._links?.webui ?? `/spaces/${t.place}/pages/${p.id}`}` });
      }
      // Only the place in the list is taken from the address of the next part: it is asked where the first one was.
      next = got?._links?.next ? new URL(got._links.next, 'https://x').searchParams.get('cursor') : null;
    } while (next && items.length < most);
    return { ...cut(items, most, next), text: async (it) => confluenceText((await wiki(t, 'GET', `/pages/${enc(it.key)}?body-format=storage`))?.body?.storage?.value) };
  },
  check: spaceOf,
  person: (s) => /^\S+@\S+$/.test(s),
  wrongPerson: 'Write the email of who made the token.',
  place: (s) => /^~?[\w.-]{1,255}$/.test(s),
  wrongPlace: 'Write the key of the space, as in its address: SHOP.',
};

/* ----------------------------------- Notion ----------------------------------- */

const PACE = 350; // it takes three questions a second
const notionTalk = speaker({ api: (site) => `${site}/v1`, headers: (t) => ({ authorization: `Bearer ${t.token}`, 'notion-version': '2026-12-01' }) });
const titleOf = (p) => list(Object.values(p.properties ?? {}).find((x) => x?.type === 'title')?.title).map((x) => x.plain_text ?? '').join('');
const seek = (t, more = {}) => notionTalk(t, 'POST', '/search', { filter: { property: 'object', value: 'page' }, sort: { direction: 'descending', timestamp: 'last_edited_time' }, page_size: 100, ...more }, { reads: true });

export const notion = {
  name: 'Notion',
  site: 'https://api.notion.com',
  pages: async (t, most) => {
    const items = [];
    let next = null;
    do {
      const got = await seek(t, next ? { start_cursor: next } : {});
      for (const p of list(got?.results)) if (p.object === 'page' && !p.in_trash && !p.is_archived) items.push({ key: String(p.id), version: String(p.last_edited_time ?? ''), title: titleOf(p), url: p.url });
      next = got?.has_more ? got.next_cursor : null;
      if (next) await pause(PACE);
    } while (next && items.length < most);
    return { ...cut(items, most, next), text: async (it) => { await pause(PACE); return (await notionTalk(t, 'GET', `/pages/${enc(it.key)}/markdown`))?.markdown; } };
  },
  check: (t) => seek(t, { page_size: 1 }),
  place: (s) => s === '', // it is the token that says which pages: those its owner shared with it
  wrongPlace: 'Notion needs no name: share the pages with the integration, there.',
};

/* --------------------------------- SharePoint --------------------------------- */

const CLOUD = 'https://graph.microsoft.com';
const FILES = /\.(docx|pdf|md|markdown|txt)$/i;
const BIGGEST = 10_000_000;
const MOST_FOLDERS = 200;
const graphTalk = speaker({ api: (site) => `${site}/v1.0`, headers: (t) => ({ authorization: `Bearer ${t.pass}` }) });

/** The key of the application becomes a pass that lasts an hour. */
async function signedIn(t) {
  const [tenant, client] = t.user.split('/');
  const res = await request('POST', `${t.site === CLOUD ? 'https://login.microsoftonline.com' : t.site}/${enc(tenant)}/oauth2/v2.0/token`, {
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ client_id: client, client_secret: t.token, scope: `${t.site}/.default`, grant_type: 'client_credentials' }).toString(),
  });
  let pass = null;
  try { pass = JSON.parse(res.text).access_token; } catch { /* not the answer of a sign-in */ }
  if (res.status !== 200 || !pass) throw new Error('the application was refused: check its tenant, its identifier and its secret');
  return { ...t, pass };
}

const siteOf = async (t) => {
  const [host, ...path] = t.place.split('/');
  const site = await graphTalk(t, 'GET', `/sites/${enc(host)}${path.length ? `:/${path.map(enc).join('/')}` : ''}`);
  if (!site?.id) throw new Error('it is not there: check the name, and what the token may see');
  return enc(site.id);
};
/** Every part of a list. The next one is asked to the same service, wherever its address says. */
async function* parts(t, path) {
  let next = path;
  while (next) {
    const got = await graphTalk(t, 'GET', next);
    yield list(got?.value);
    const more = got?.['@odata.nextLink'] && new URL(got['@odata.nextLink']);
    next = more ? `${more.pathname.replace(/^\/v1\.0/, '')}${more.search}` : null;
  }
}
/** What was written on a page of a site: the text of its boxes, in order. */
const boxes = (p) => [...list(p?.canvasLayout?.horizontalSections).flatMap((s) => list(s.columns).flatMap((c) => list(c.webparts))), ...list(p?.canvasLayout?.verticalSection?.webparts)]
  .map((w) => w.innerHtml && pageText(w.innerHtml, { lines: true })).filter(Boolean).join('\n\n');

export const sharepoint = {
  name: 'SharePoint',
  site: CLOUD,
  pages: async (connection, most) => {
    const t = await signedIn(connection);
    const site = await siteOf(t);
    const items = [];
    let more = false;
    for await (const some of parts(t, `/sites/${site}/pages/microsoft.graph.sitePage?$select=id,title,webUrl,lastModifiedDateTime&$top=100`)) {
      for (const p of some) items.push({ key: `page:${p.id}`, version: String(p.lastModifiedDateTime ?? ''), title: p.title, url: p.webUrl });
      if (items.length >= most) { more = true; break; }
    }
    const folders = ['root'];
    for (let n = 0; n < folders.length && !more; n++) {
      if (n >= MOST_FOLDERS) { more = true; break; }
      const at = folders[n] === 'root' ? 'root' : `items/${enc(folders[n])}`;
      for await (const some of parts(t, `/sites/${site}/drive/${at}/children?$select=id,name,webUrl,lastModifiedDateTime,size,folder,file&$top=200`)) {
        for (const f of some) {
          if (f.folder) folders.push(f.id);
          else if (f.file && FILES.test(f.name) && f.size <= BIGGEST) items.push({ key: `file:${f.id}`, version: String(f.lastModifiedDateTime ?? ''), title: f.name, url: f.webUrl, name: f.name });
        }
        if (items.length >= most) { more = true; break; }
      }
    }
    return {
      ...cut(items, most, more),
      text: async (it) => {
        const id = enc(it.key.slice(5));
        if (!it.name) return boxes(await graphTalk(t, 'GET', `/sites/${site}/pages/${id}/microsoft.graph.sitePage?$expand=canvasLayout`));
        const file = await download(`${t.site}/v1.0/sites/${site}/drive/items/${id}/content`, { headers: { authorization: `Bearer ${t.pass}` }, maxBytes: BIGGEST });
        if (file.status !== 200) throw new Error(`HTTP ${file.status}`);
        const { text, error } = await extractBuffer(file.body, it.name);
        return error ? { unreadable: error } : text; // it will not get better by asking again
      },
    };
  },
  check: async (t) => siteOf(await signedIn(t)),
  person: (s) => /^[\w.-]+\/[\da-f-]{36}$/i.test(s),
  wrongPerson: 'Write the tenant and the identifier of the application, as in contoso.onmicrosoft.com/00000000-0000-0000-0000-000000000000.',
  place: (s) => /^[\w-]+(\.[\w-]+)+(\/[\w.~ -]+)*$/.test(s) && !/(^|\/)\.+(\/|$)/.test(s),
  wrongPlace: 'Write the site as in its address: contoso.sharepoint.com/sites/Shop.',
};
