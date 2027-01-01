import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions } from 'playwright';

export interface E2EServer {
  baseUrl: string;
  passwords: Record<string, string>;
  portalToken: string;
  /** What is on disk right now. */
  stored: () => any;
  /** Kills the server and starts it again on the same data; `edit` changes that data in between (old records). */
  restart: (edit?: (data: any) => void) => Promise<void>;
  stop: () => Promise<void>;
}

/** Starts the real server with a throw-away database seeded with demo data (random passwords printed once). */
export async function startServer(port: number): Promise<E2EServer> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lesswork-e2e-'));
  const dataFile = path.join(dir, 'db.json');
  const baseUrl = `http://localhost:${port}`;
  const first = await launch(port, dir);
  let child = first.child;
  const kill = (signal: NodeJS.Signals) => {
    try {
      process.kill(-child.pid!, signal);
    } catch {
      child.kill(signal);
    }
  };

  const passwords: Record<string, string> = {};
  for (const role of ['manager', 'architect', 'workshop', 'finance', 'viewer']) {
    const m = first.output.match(new RegExp(`\\n\\s+${role}:\\s+(\\S+)`));
    if (m) passwords[role] = m[1];
  }
  const portalToken = first.output.match(/portal \(Brahimi\):\s+(\S+)/)?.[1] ?? '';

  return {
    baseUrl,
    passwords,
    portalToken,
    stored: () => JSON.parse(fs.readFileSync(dataFile, 'utf-8')),
    restart: async (edit) => {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      kill('SIGKILL');
      await gone;
      if (edit) {
        const data = JSON.parse(fs.readFileSync(dataFile, 'utf-8'));
        edit(data);
        fs.writeFileSync(dataFile, JSON.stringify(data));
      }
      child = (await launch(port, dir)).child;
    },
    stop: async () => {
      kill('SIGTERM');
      // the server may still be flushing its last write: wait a moment and retry, never fail the run for a temp folder
      await new Promise((r) => setTimeout(r, 400));
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        /* leftover temp files are harmless */
      }
    },
  };
}

async function launch(port: number, dir: string): Promise<{ child: ChildProcess; output: string }> {
  let output = '';
  const child: ChildProcess = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server.ts', '--port', String(port)], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      ALLOW_DEMO_SEED: 'true',
      DATA_FILE: path.join(dir, 'db.json'),
      BLOB_DIR: path.join(dir, 'blobs'),
      BLOB_STORE: 'local',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  child.stdout?.on('data', (d) => (output += String(d)));
  child.stderr?.on('data', (d) => (output += String(d)));

  const baseUrl = `http://localhost:${port}`;
  const started = Date.now();
  for (;;) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() - started > 60_000) throw new Error('E2E server did not start:\n' + output.slice(-800));
    await new Promise((r) => setTimeout(r, 500));
  }

  return { child, output };
}

export async function launchBrowser(): Promise<Browser> {
  // PW_CHROMIUM_PATH lets CI/sandboxes reuse an already-installed Chromium; otherwise run `npx playwright install chromium`.
  return chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined });
}

export async function apiLogin(baseUrl: string, username: string, password: string) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error(`login failed for ${username}: ${res.status}`);
  return (await res.json()) as { token: string; user: unknown };
}

/**
 * A browser context cut off from Vite's reload client. Every dev server uses the same socket port, so when several e2e
 * servers run side by side, stopping one made the pages of the others reload. The app itself opens no WebSocket.
 */
export async function plainContext(browser: Browser, options: BrowserContextOptions): Promise<BrowserContext> {
  const ctx = await browser.newContext(options);
  await ctx.routeWebSocket(/.*/, () => {});
  return ctx;
}

/** Opens a context that is already signed in (skips the login screen). */
export async function signedInContext(
  browser: Browser,
  session: { token: string; user: unknown },
  opts: { width: number; height: number; locale?: string }
): Promise<BrowserContext> {
  const ctx = await plainContext(browser, {
    viewport: { width: opts.width, height: opts.height },
    locale: opts.locale ?? 'ar-DZ',
  });
  await ctx.addInitScript(
    ([t, u]) => {
      localStorage.setItem('arch_office_session_token', t);
      localStorage.setItem('arch_office_active_user', u);
    },
    [session.token, JSON.stringify(session.user)]
  );
  return ctx;
}
