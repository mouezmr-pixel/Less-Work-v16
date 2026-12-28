import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// Create a unique temporary directory immediately on module evaluation
export const testDir = fs.mkdtempSync(
  path.join(os.tmpdir(), `dar-test-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-`)
);
export const testDbFile = path.join(testDir, 'isolated_test_db.json');

// Set DATA_FILE and NODE_ENV BEFORE any other imports evaluate
process.env.DATA_FILE = testDbFile;
process.env.NODE_ENV = 'test';

export function cleanupTestEnv() {
  try {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  } catch {}
}
