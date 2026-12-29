import { emit } from '../../bus.js';
import { pagesOfProject, searchHandbook } from '../../handbook/forWork.js';
import { SECURITY_GROUPS, SHELVES, allPages, pageOf } from '../../handbook/pages.js';
import { AMOUNTS, inFront, setInFront, usedPages } from '../../handbook/use.js';
import { audit } from '../platformDb.js';

const listed = (o) => Object.entries(o).map(([id, title]) => ({ id, title }));

/** The handbook as the agents read it, how much of it they really read here, and how much is put in front of them. */
export function mountHandbookRoutes(app, { wrap }) {
  app.get('/api/handbook', wrap((_req, res) => {
    const used = usedPages();
    const here = pagesOfProject();
    res.json({
      inFront: inFront(), amounts: Object.keys(AMOUNTS), shelves: listed(SHELVES), groups: listed(SECURITY_GROUPS),
      pages: allPages().map((p) => ({ id: p.id, shelf: p.shelf, group: p.group || null, title: p.title, about: p.about, sections: p.sections.length, here: here.has(p.id), used: used.get(p.id) ?? null })),
    });
  }));
  app.get('/api/handbook/page', wrap((req, res) => {
    const p = pageOf(String(req.query.name ?? ''));
    if (!p) throw Object.assign(new Error('There is no such page in the handbook'), { status: 404 });
    res.json({ id: p.id, shelf: p.shelf, title: p.title, about: p.about, versions: p.versions || null, checked: p.checked || null, cwe: p.cwe, owasp: p.owasp, intro: p.intro, sections: p.sections.map(({ id, title, text }) => ({ id, title, text })) });
  }));
  app.get('/api/handbook/search', wrap((req, res) => {
    res.json({ found: searchHandbook(String(req.query.q ?? '').slice(0, 200), { most: 30 }).map(({ page, section }) => ({ page: page.id, pageTitle: page.title, section: section.id, title: section.title })) });
  }));
  app.put('/api/handbook', wrap((req, res) => {
    const before = inFront();
    setInFront(req.body?.inFront);
    audit('handbook.changed', { actor: req.user?.email || 'operator', target: 'inFront', detail: { from: before, to: inFront() } });
    emit('config.changed', { what: 'handbook' });
    res.json({ inFront: inFront() });
  }));
}
