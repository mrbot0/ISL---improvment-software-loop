import { requireAuth } from '../authMiddleware.js';
import { createBoard, deleteBoard, listBoards, updateBoard } from '../boards.js';
import { mayShareWith } from '../sharing.js';

/** The dashboards people put together. What is in the panels is asked by each page, with the rights of who looks. */
export function mountBoardRoutes(app, { wrap, projectShown }) {
  app.get('/api/boards', requireAuth, wrap((req, res) => res.json({ boards: listBoards(req.user, projectShown(req)), mayShareWith: mayShareWith(req.user) })));
  app.post('/api/boards', requireAuth, wrap((req, res) => res.json(createBoard(req.user, req.body ?? {}, projectShown(req)))));
  app.put('/api/boards/:id', requireAuth, wrap((req, res) => res.json(updateBoard(req.user, req.params.id, req.body ?? {}, projectShown(req)))));
  app.delete('/api/boards/:id', requireAuth, wrap((req, res) => res.json(deleteBoard(req.user, req.params.id, projectShown(req)))));
}
