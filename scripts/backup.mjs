// Usage:  node scripts/backup.mjs https://your-site BACKUP_TOKEN [folder]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [url, token, dir = 'backups'] = process.argv.slice(2);
if (!url || !token) { console.error('Usage: node scripts/backup.mjs <url> <token> [folder]'); process.exit(1); }
const res = await fetch(`${url.replace(/\/$/, '')}/api/backup-export`, { headers: { 'x-backup-token': token } });
if (!res.ok) { console.error('Backup FAILED: HTTP', res.status); process.exit(1); }
const buf = Buffer.from(await res.arrayBuffer());
const snap = JSON.parse(zlib.gunzipSync(buf).toString()); // proves the file is readable
fs.mkdirSync(dir, { recursive: true });
const name = path.join(dir, `lesswork-${snap.exportedAt.replace(/[:.]/g, '-')}.json.gz`);
fs.writeFileSync(name, buf);
const old = fs.readdirSync(dir).filter((f) => /^lesswork-.*\.json\.gz$/.test(f)).sort().slice(0, -30);
old.forEach((f) => fs.unlinkSync(path.join(dir, f)));
console.log(`OK ${name}: ${snap.data.files.length} files, ${Object.keys(snap.blobs).length} attachments, ${snap.missing.length} missing`);
if (snap.missing.length) process.exit(2);
