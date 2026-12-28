import type { Response, NextFunction } from 'express';
import { db } from './db.ts';
import type { AuthenticatedRequest } from './routes/shared.ts';
import type { FileItem, Client, Task } from '../types/index.ts';

/**
 * Data scope. Architects work only on the files assigned to them (file.ownerId = their user id) and on
 * the clients of those files. Every other staff role keeps the office-wide view (their financial visibility
 * is handled separately by redactFileForRole and the per-route role checks).
 */
export function isScopedToOwnFiles(role?: string): boolean {
  return role === 'architect';
}

export function canAccessFile(user: { id: string; role: string } | undefined, file: Pick<FileItem, 'ownerId'>): boolean {
  if (!user) return false;
  return !isScopedToOwnFiles(user.role) || file.ownerId === user.id;
}

export function visibleFiles(files: FileItem[], user: { id: string; role: string } | undefined): FileItem[] {
  if (!user || !isScopedToOwnFiles(user.role)) return files;
  return files.filter((f) => f.ownerId === user.id);
}

/** A scoped user sees the clients of their own files, plus clients that have no file yet (leads / just created). */
export function visibleClients(
  clients: Client[],
  allFiles: FileItem[],
  user: { id: string; role: string } | undefined
): Client[] {
  if (!user || !isScopedToOwnFiles(user.role)) return clients;
  const withAnyFile = new Set(allFiles.map((f) => f.clientId));
  const withOwnFile = new Set(allFiles.filter((f) => f.ownerId === user.id).map((f) => f.clientId));
  return clients.filter((c) => withOwnFile.has(c.id) || !withAnyFile.has(c.id));
}

export function visibleTasks(tasks: Task[], files: FileItem[]): Task[] {
  const ids = new Set(files.map((f) => f.id));
  return tasks.filter((t) => ids.has(t.fileId));
}

const DENIED = { error: 'لا تملك صلاحية الوصول إلى هذا الملف: هو غير مسند إليك' };

/** Router-level guard for /api/files/:id and everything below it. Unknown ids fall through to the route's own 404. */
export function fileScopeGuard(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!isScopedToOwnFiles(req.user?.role)) return next();
  const file = db.get().files.find((f) => f.id === req.params.id);
  if (!file) return next();
  if (!canAccessFile(req.user, file)) return res.status(403).json(DENIED);
  next();
}

export function clientScopeGuard(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!isScopedToOwnFiles(req.user?.role)) return next();
  const data = db.get();
  const client = data.clients.find((c) => c.id === req.params.id);
  if (!client) return next();
  const allowed = visibleClients([client], data.files, req.user).length > 0;
  if (!allowed) return res.status(403).json({ error: 'لا تملك صلاحية الوصول إلى هذا الزبون: لا يملك أي ملف مسند إليك' });
  next();
}

export function documentScopeGuard(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!isScopedToOwnFiles(req.user?.role)) return next();
  const data = db.get();
  const doc = data.documents.find((d) => d.id === req.params.id);
  if (!doc) return next();
  const file = data.files.find((f) => f.id === doc.fileId);
  if (file && !canAccessFile(req.user, file)) return res.status(403).json(DENIED);
  next();
}

export function taskScopeGuard(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!isScopedToOwnFiles(req.user?.role)) return next();
  const data = db.get();
  const task = data.tasks.find((t) => t.id === req.params.id);
  if (!task) return next();
  const file = data.files.find((f) => f.id === task.fileId);
  if (file && !canAccessFile(req.user, file)) return res.status(403).json(DENIED);
  next();
}
