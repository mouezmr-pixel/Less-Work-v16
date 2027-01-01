// Downloads a full copy of the office data. One GET request: nothing on the server is changed.
// Usage:  node scripts/backup.mjs https://your-site BACKUP_TOKEN [folder]
//    or:  node scripts/backup.mjs https://your-site [folder]     with the token in the BACKUP_TOKEN environment variable,
//         which keeps it out of the command history
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const args = process.argv.slice(2);
const fromEnv = args.length < 3 ? process.env.BACKUP_TOKEN : undefined;
const [url, token, dir = 'backups'] = fromEnv ? [args[0], fromEnv, args[1]] : args;
process.exitCode = await main().catch((e) => {
  console.error('Backup FAILED:', e.cause?.code || e.code || e.message);
  return 1;
});

async function main() {
  if (!url || !token) throw new Error('usage: node scripts/backup.mjs <url> <token> [folder]');
  if (!/^[\x21-\x7e]+$/.test(token)) throw new Error('the token holds a space or another invalid character');
  const site = new URL(url);
  // The token opens everything: never sent in clear, nor passed on to an address the site points to
  if (site.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(site.hostname)) throw new Error('the address must start with https://');
  if (site.username || site.password) throw new Error('the address must not hold a user name or a password');
  const res = await fetch(`${url.replace(/\/$/, '')}/api/backup-export`, { headers: { 'x-backup-token': token }, redirect: 'manual' });
  if (res.status >= 300 && res.status < 400) throw new Error('the site redirects elsewhere: use its final address');
  if (res.status === 404) throw new Error('HTTP 404 (wrong token, or BACKUP_TOKEN is not set on the server)');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  let snap;
  try {
    snap = JSON.parse(zlib.gunzipSync(buf).toString()); // proves the file is readable
  } catch {
    throw new Error('the answer is damaged, nothing was saved'); // the parser's own message quotes the data
  }
  if (!Array.isArray(snap?.data?.files) || !snap.exportedAt) throw new Error('the answer is not a backup, nothing was saved');
  fs.mkdirSync(dir, { recursive: true });
  const name = path.join(dir, `lesswork-${snap.exportedAt.replace(/[:.]/g, '-')}.json.gz`);
  fs.writeFileSync(name, buf, { mode: 0o600 });
  const old = fs.readdirSync(dir).filter((f) => /^lesswork-.*\.json\.gz$/.test(f)).sort().slice(0, -30);
  old.forEach((f) => fs.unlinkSync(path.join(dir, f)));
  console.log(`OK ${name}: ${snap.data.files.length} files, ${Object.keys(snap.blobs).length} attachments, ${snap.missing.length} missing`);
  return snap.missing.length ? 2 : 0;
}
