import compression from 'compression';
import { registerBackupExport } from './src/server/backupExport.ts';
import { registerMcp } from './src/server/mcp.ts';
import express, { Request, Response, NextFunction } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db } from './src/server/db.ts';
import { getBlobStore, migrateBinariesToBlobStore } from './src/server/blobstore/index.ts';
import { sendDurabilityError } from './src/server/routes/shared.ts';
import { runMaintenance } from './src/server/maintenance.ts';
import { registerAuthRoutes } from './src/server/routes/auth.routes.ts';
import { registerUsersRoutes } from './src/server/routes/users.routes.ts';
import { registerAdminRoutes } from './src/server/routes/admin.routes.ts';
import { registerClientsRoutes } from './src/server/routes/clients.routes.ts';
import { registerFilesRoutes } from './src/server/routes/files.routes.ts';
import { registerTasksRoutes } from './src/server/routes/tasks.routes.ts';
import { registerDocumentsRoutes } from './src/server/routes/documents.routes.ts';
import { registerFinanceRoutes } from './src/server/routes/finance.routes.ts';
import { registerServicesRoutes } from './src/server/routes/services.routes.ts';
import { registerFundRoutes } from './src/server/routes/fund.routes.ts';
import { registerReportsRoutes } from './src/server/routes/reports.routes.ts';
import { registerTreasuryRoutes } from './src/server/routes/treasury.routes.ts';
import { registerPortalRoutes } from './src/server/routes/portal.routes.ts';
import { registerMeRoutes } from './src/server/routes/me.routes.ts';
import { purgeDeletedBlobs } from './src/server/blobTrash.ts';
import { bodyGuard } from './src/server/bodyGuard.ts';

const __filename = fileURLToPath(import.meta.url);

const __dirname = path.dirname(__filename);

const app = express();
app.use(compression());

const args = process.argv.slice(2);

const portArgIndex = args.indexOf('--port');

const cliPort = portArgIndex !== -1 && args[portArgIndex + 1] ? parseInt(args[portArgIndex + 1], 10) : undefined;

const PORT = cliPort || Number(process.env.PORT) || (process.env.DEFAULT_APP_PORT ? parseInt(process.env.DEFAULT_APP_PORT, 10) : 3000);

// Behind a reverse proxy (Cloud Run, Nginx...) req.ip is the proxy address unless we trust it.
// Without this, IP-based rate limiters become global and any visitor can lock the manager out.
const TRUST_PROXY_HOPS = Number(
  process.env.TRUST_PROXY_HOPS ?? (process.env.NODE_ENV === 'production' ? 1 : 0)
);

if (Number.isFinite(TRUST_PROXY_HOPS) && TRUST_PROXY_HOPS > 0) {
  app.set('trust proxy', TRUST_PROXY_HOPS);
}

// Small default body limit; large limit only on routes that really carry images/documents.
const smallJsonParser = express.json({ limit: '100kb' });

const largeJsonParser = express.json({ limit: '25mb' });

const LARGE_BODY_ROUTES: RegExp[] = [
  /^\/api\/files\/[^/]+\/documents\/?$/,
  /^\/api\/documents\/[^/]+\/?$/,
  /^\/api\/documents\/[^/]+\/file\/?$/,
  /^\/api\/files\/[^/]+\/fund\/(expenses|deposits)\/?$/,
  /^\/api\/files\/[^/]+\/fund\/entries\/[^/]+\/correct\/?$/,
];

app.use((req: Request, res: Response, next: NextFunction) => {
  const parser = LARGE_BODY_ROUTES.some((r) => r.test(req.path)) ? largeJsonParser : smallJsonParser;
  return parser(req, res, next);
});

// -------------------------------------------------------------
// Security headers
// -------------------------------------------------------------
type CspMode = 'enforce' | 'report-only' | 'off';

const CSP_MODE: CspMode = (['enforce', 'report-only', 'off'].includes(process.env.CSP_MODE || '')
  ? process.env.CSP_MODE
  : 'report-only') as CspMode;

let cachedFullCsp: string | null = null;

/** Full Content-Security-Policy. Inline scripts of the built index.html are allowed by hash (no 'unsafe-inline'). */
function getFullCsp(): string {
  if (cachedFullCsp) return cachedFullCsp;
  const scriptSrc = ["'self'"];
  try {
    const html = fs.readFileSync(path.resolve(__dirname, 'dist', 'index.html'), 'utf-8');
    for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
      scriptSrc.push(`'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
    }
  } catch {
    // dist not built (dev) - the policy is only sent in production anyway
  }
  cachedFullCsp = [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "frame-src 'self' blob: data:",
    "media-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "object-src 'self' blob:",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
  return cachedFullCsp;
}

// object-src must allow blob: because the built-in PDF viewer (document preview in an iframe) runs as an embedded object
// and inherits this policy; 'none' would show a blank preview in Chrome.
const MINIMAL_CSP = "frame-ancestors 'self'; object-src 'self' blob:; base-uri 'self'; form-action 'self'";

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=()');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    if (CSP_MODE === 'enforce') {
      res.setHeader('Content-Security-Policy', getFullCsp());
    } else if (CSP_MODE === 'report-only') {
      // Always-safe directives are enforced; the strict script/style policy is only reported until it is
      // verified in a real browser, then switch with CSP_MODE=enforce.
      res.setHeader('Content-Security-Policy', MINIMAL_CSP);
      res.setHeader('Content-Security-Policy-Report-Only', getFullCsp());
    }
  }
  next();
});

// Liveness probe for the hosting platform (no data, no auth).
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// Global Staff Scoping Guard: All staff routes (/api/* except /api/auth/*, /api/portal/*, /api/me/*)
// strictly reject client accounts with 403 Forbidden!
app.use((req: Request, res: Response, next: NextFunction) => {
  const p = req.path;
  if (
    p.startsWith('/api/') &&
    !p.startsWith('/api/auth/') &&
    !p.startsWith('/api/portal/') &&
    !p.startsWith('/api/me')
  ) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const rawToken = authHeader.substring(7).trim();
      const user = db.validateSession(rawToken);
      if (user && user.role === 'client') {
        return res.status(403).json({ error: 'مرفوض: غير مصرح للزبائن بالوصول إلى لوحة طاقم المكتب' });
      }
    }
  }
  next();
});

// Malformed values are refused here, before any route can crash on them or store them
app.use('/api', bodyGuard);

// -------------------------------------------------------------
// Multi-instance safety
// -------------------------------------------------------------
// (1) Before handling an API request, pick up data written by another instance/script (cheap, throttled).
app.use('/api', async (_req: Request, _res: Response, next: NextFunction) => {
  try {
    await db.refreshIfStale();
  } catch {
    // never block a request because the freshness check failed
  }
  next();
});

// (2) Every successful mutating request is only answered after the write is confirmed as persisted.
//     If it cannot be (storage outage / write conflict) the client gets 503/409 instead of a false success.
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  res.locals.dbGeneration = db.getGeneration();
  const originalSend = res.send.bind(res);
  let settled = false;
  res.send = ((body?: any) => {
    if (settled || res.headersSent || res.statusCode >= 400) return originalSend(body);
    settled = true;
    db.flushOrThrow(res.locals.dbGeneration)
      .then(() => originalSend(body))
      .catch((err) => {
        console.error('[Durability] Write could not be confirmed:', err);
        res.removeHeader('Content-Length');
        sendDurabilityError(res, err);
      });
    return res;
  }) as typeof res.send;
  next();
});

registerAuthRoutes(app);

registerUsersRoutes(app);

registerAdminRoutes(app);

registerClientsRoutes(app);

registerFilesRoutes(app);

registerTasksRoutes(app);

registerDocumentsRoutes(app);

registerFinanceRoutes(app);

registerServicesRoutes(app);

registerFundRoutes(app);

registerReportsRoutes(app);

registerTreasuryRoutes(app);

registerPortalRoutes(app);

registerMeRoutes(app);

registerMcp(app);
registerBackupExport(app);

// -------------------------------------------------------------
// Vite Dev Middleware & Static Server
// -------------------------------------------------------------
// JSON error handler: body-parser errors (413 too large, 400 malformed JSON) and unexpected errors
// return clean JSON instead of HTML stack traces.
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'حجم الطلب كبير جداً' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'صيغة JSON غير صالحة' });
  }
  console.error('[Unhandled error]', err);
  return res.status(500).json({ error: 'خطأ داخلي في الخادم' });
});

async function startServer() {
  const isDev = process.env.NODE_ENV !== 'production';

  // Wait for database initialization
  try {
    await db.ready();
  } catch (err) {
    console.error('🚨 [FATAL] The database could not be loaded; the server will not start (this protects your data).');
    console.error(err);
    process.exit(1);
  }
  db.applyEnvironmentRecovery();

  // File storage (documents, receipt photos) lives outside the database document.
  const blobs = getBlobStore();
  try {
    await blobs.healthCheck();
    console.log(`✅ [Blobs] File storage ready (${blobs.kind}).`);
    if (process.env.MIGRATE_BINARIES !== 'false') {
      const report = await migrateBinariesToBlobStore(db, blobs);
      if (report.documents || report.receipts || report.failed) {
        console.log(`[Blobs] Migration: ${report.documents} documents and ${report.receipts} receipts moved, ${report.failed} left inline.`);
      }
    }
  } catch (err) {
    console.error('🚨 [Blobs] File storage is NOT usable: uploads will fail until fixed. Existing inline files still work.', err);
  }

  // Keep the database document small: archive old audit entries (never deleted) and prune reviewed requests.
  const runDbMaintenance = async () => {
    try {
      const m = await runMaintenance(db, blobs);
      if (m.archivedAuditLogs || m.prunedAccessRequests) {
        console.log(`[Maintenance] archived ${m.archivedAuditLogs} audit entries (${m.archiveKey || '-'}), pruned ${m.prunedAccessRequests} access requests.`);
      }
      const purged = await purgeDeletedBlobs(db, blobs);
      if (purged) console.log(`[Maintenance] removed ${purged} files of deleted documents.`);
    } catch (err) {
      console.error('[Maintenance] failed (data untouched):', err);
    }
  };
  await runDbMaintenance();
  const maintenanceTimer = setInterval(runDbMaintenance, 24 * 60 * 60 * 1000);
  if (typeof (maintenanceTimer as any).unref === 'function') (maintenanceTimer as any).unref();

  const storageStatus = db.getStorageStatus();

  console.log(`[Storage] Active store: ${storageStatus.type === 'postgres' ? 'PostgresStore (Supabase Postgres)' : `FileStore (${process.env.DATA_FILE || 'data/app_db.json'})`}`);
  if (storageStatus.isPersistent) {
    console.log('✅ [Storage] Connected to persistent PostgreSQL storage (Supabase).');
  } else {
    console.warn('\n======================================================');
    console.warn('⚠️  تنبيه هام حول تخزين البيانات (DATA STORAGE WARNING):');
    console.warn('⚠️  يتم تخزين بيانات التطبيق محلياً في ملف JSON (data/app_db.json).');
    if (!isDev) {
      console.warn('🚨 [LOUD WARNING] التخزين مؤقت: البيانات معرّضة للضياع! يرجى تهيئة Supabase Postgres للتخزين الدائم.');
      console.warn('🚨 [LOUD WARNING] No persistent store configured in production mode! Data is ephemeral.');
    }
    console.warn('======================================================\n');
  }

  // Unknown API paths must answer 404 JSON, never the SPA's index.html
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    // Hashed file names never change content, so browsers may keep them for a year.
    app.use('/assets', express.static(path.join(distPath, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  return app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server ready in http://localhost:${PORT}`);
    console.log(`  ➜  Local:   http://localhost:${PORT}/`);
    console.log(`  ➜  Network: http://0.0.0.0:${PORT}/`);
  });
}

if (process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
  });
}

export { app, startServer };
