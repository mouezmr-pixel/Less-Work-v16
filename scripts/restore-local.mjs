// Opens a backup on your own computer:  node scripts/restore-local.mjs <backup.json.gz> [folder]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [file, dir = 'data/restored'] = process.argv.slice(2);
const snap = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString());
fs.mkdirSync(path.join(dir, 'blobs'), { recursive: true });
fs.writeFileSync(path.join(dir, 'app_db.json'), JSON.stringify(snap.data));
const root = path.resolve(dir, 'blobs');
for (const [key, b64] of Object.entries(snap.blobs)) {
  const target = path.resolve(root, key);
  if (!target.startsWith(root + path.sep)) throw new Error('Unsafe key in backup: ' + key);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(b64, 'base64'));
}
console.log(`Restored to ${dir}. Start the app with DATA_FILE=${path.join(dir, 'app_db.json')}`);
