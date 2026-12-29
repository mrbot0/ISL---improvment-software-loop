import { requireAuth } from '../authMiddleware.js';
import { changedFile, changedFiles } from '../changeFiles.js';
import { vscodeExtension } from '../vscodeExtension.js';

/** For who works from an editor. Connecting it is with the other ways in, in `authRoutes.js`. */
export function mountEditorRoutes(app, { wrap }) {
  // The extension for Visual Studio Code, to install from a file.
  app.get('/api/editor/vscode.vsix', requireAuth, wrap((_req, res) => {
    const { name, bytes } = vscodeExtension();
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.end(bytes);
  }));
  // The files of a change that waits, and one of them before or after it.
  app.get('/api/editor/changes/:id', wrap(async (req, res) => res.json(await changedFiles(Number(req.params.id)))));
  app.get('/api/editor/changes/:id/file', wrap(async (req, res) => res.json(await changedFile(Number(req.params.id), String(req.query.path ?? ''), req.query.side === 'before' ? 'before' : 'after'))));
}
