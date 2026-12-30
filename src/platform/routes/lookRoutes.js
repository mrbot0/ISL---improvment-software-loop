import { requireAuth, requireRight } from '../authMiddleware.js';
import { allNotices, noticesNow, removeNotice, saveNotice } from '../companyNotices.js';
import { companyLook, companyPicture, setCompanyLook } from '../look.js';

/** The look of the company. Reading it needs no account: the page to sign in wears it. */
export function mountLookRoutes(app, { wrap }) {
  app.get('/api/look', wrap((_req, res) => res.json(companyLook())));
  const show = (which, missing) => wrap((_req, res) => {
    const picture = companyPicture(which);
    if (!picture) return res.status(404).json({ error: missing });
    res.setHeader('Content-Type', picture.type);
    // Opened by itself a drawing is a page, and it could have a script in it: here it is only a picture.
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
    res.setHeader('Cache-Control', 'public, max-age=86400'); // another picture has another address
    return res.end(picture.bytes);
  });
  app.get('/api/look/logo', show('logo', 'There is no logo'));
  app.get('/api/look/logo-dark', show('logoDark', 'There is no logo'));
  app.get('/api/look/sign-in', show('picture', 'There is no picture'));
  app.put('/api/look', requireRight('platform.settings'), wrap((req, res) => res.json(setCompanyLook(req.body ?? {}, { by: req.user.email }))));

  // What the company has to say to everybody, at the top of every page.
  app.get('/api/company-notices', requireAuth, wrap((_req, res) => res.json(noticesNow())));
  app.get('/api/company-notices/all', requireRight('platform.settings'), wrap((_req, res) => res.json(allNotices())));
  app.post('/api/company-notices', requireRight('platform.settings'), wrap((req, res) => res.status(201).json(saveNotice(null, req.body ?? {}, { by: req.user.email }))));
  app.put('/api/company-notices/:id', requireRight('platform.settings'), wrap((req, res) => res.json(saveNotice(req.params.id, req.body ?? {}, { by: req.user.email }))));
  app.delete('/api/company-notices/:id', requireRight('platform.settings'), wrap((req, res) => res.json(removeNotice(req.params.id, { by: req.user.email }))));
}
