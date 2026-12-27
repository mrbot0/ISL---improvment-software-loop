import { requireAdmin, requireRight } from '../authMiddleware.js';
import { backupSettings, createBackup, deleteBackup, listBackups, requestRestore, setBackupSettings } from '../backups.js';
import { restoreIsPending } from '../restore.js';
import { cleanUp, retentionSettings, setRetentionSettings, storage } from '../retention.js';

/** Copies of the databases, putting one back, and how long things are kept. Who looks after the data makes the copies; what replaces the accounts with the ones of another day is for an administrator. */
export function mountDataRoutes(app, { wrap, controller, restart }) {
  // Set by supervisor.mjs. Without it nobody starts ISL again after a restore, and the page has to say so.
  const startsAgain = process.env.ISL_SUPERVISED === '1';
  const overview = () => ({
    list: listBackups(), settings: backupSettings(), retention: retentionSettings(), storage: storage(), startsAgain, pending: restoreIsPending(),
  });

  app.get('/api/admin/backups', requireRight('data.manage'), wrap((_req, res) => res.json(overview())));
  app.post('/api/admin/backups', requireRight('data.manage'), wrap(async (req, res) => res.json(await createBackup({ kind: 'manual', by: req.user.email }))));
  app.put('/api/admin/backups/settings', requireRight('data.manage'), wrap((req, res) => res.json(setBackupSettings(req.body ?? {}, req.user.email))));
  app.delete('/api/admin/backups/:name', requireRight('data.manage'), wrap((req, res) => {
    deleteBackup(req.params.name, req.user.email);
    res.json({ deleted: true });
  }));

  app.post('/api/admin/backups/:name/restore', requireAdmin, wrap(async (req, res) => {
    if (controller?.state?.().running) return res.status(409).json({ error: 'A run is going on. Stop it before you put a backup back.' });
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : null;
    const asked = await requestRestore(req.params.name, { ids, by: req.user.email });
    res.json({ ...asked, startsAgain });
    restart?.();
    return undefined;
  }));

  app.put('/api/admin/retention', requireRight('data.manage'), wrap((req, res) => res.json(setRetentionSettings(req.body ?? {}, req.user.email))));
  app.post('/api/admin/retention/clean', requireRight('data.manage'), wrap((req, res) => res.json(cleanUp({ by: req.user.email, busy: !!controller?.state?.().running }))));
}
