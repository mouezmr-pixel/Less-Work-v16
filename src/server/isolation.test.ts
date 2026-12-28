import { testDir, cleanupTestEnv } from './test_env.ts';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import child_process from 'node:child_process';
import { FileStore } from './storage/FileStore.ts';
import { DatabaseStore } from './db.ts';

after(() => {
  cleanupTestEnv();
});

function computeDbChecksum(filePath: string): string {
  if (!fs.existsSync(filePath)) {
    return 'ABSENT';
  }
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

describe('Test Database Isolation & Safety Guard Tests', () => {
  const realDataFile = path.resolve(process.cwd(), 'data/app_db.json');

  test('1. Safety guard: FileStore throws immediately when NODE_ENV === test and resolved file equals real data file', () => {
    assert.throws(
      () => {
        new FileStore(realDataFile);
      },
      /Safety guard/i,
      'FileStore must throw when instantiated with real data file path in test mode'
    );

    const prevDataFile = process.env.DATA_FILE;
    try {
      process.env.DATA_FILE = 'data/app_db.json';
      assert.throws(
        () => {
          new FileStore();
        },
        /Safety guard/i,
        'FileStore must throw when DATA_FILE points to data/app_db.json in test mode'
      );
    } finally {
      process.env.DATA_FILE = prevDataFile;
    }
  });

  test('2. Safety guard: DatabaseStore throws immediately if FileStore resolves to real data file in test mode', () => {
    const prevDataFile = process.env.DATA_FILE;
    try {
      process.env.DATA_FILE = realDataFile;
      assert.throws(
        () => {
          new DatabaseStore();
        },
        /Safety guard/i,
        'DatabaseStore must throw if resolving to real data file in test mode'
      );
    } finally {
      process.env.DATA_FILE = prevDataFile;
    }
  });

  test('3. Seed data restrictions: never runs on non-empty store and never in production unless ALLOW_DEMO_SEED=true', () => {
    const tempDir = fs.mkdtempSync(path.join(testDir, 'seed-check-'));
    const tempDb = path.join(tempDir, 'seed_test_db.json');
    const store = new FileStore(tempDb);
    const isolatedDb = new DatabaseStore(store);

    // Populate with a dummy user
    const dbData = isolatedDb.get();
    dbData.users.push({
      id: 'usr-dummy-1',
      username: 'dummy',
      displayName: 'مستخدم وهمي',
      role: 'architect',
      createdAt: new Date().toISOString(),
    });
    isolatedDb.save();

    // Store is non-empty -> resetToSeed must throw
    assert.throws(
      () => {
        isolatedDb.resetToSeed();
      },
      /Seed data cannot be applied to an existing non-empty store/i,
      'resetToSeed must throw on a non-empty store'
    );

    // Empty store in production without ALLOW_DEMO_SEED must throw or not seed
    isolatedDb.clearAllData();
    assert.strictEqual(isolatedDb.isNonEmpty(), false);

    const prevNodeEnv = process.env.NODE_ENV;
    const prevDemoSeed = process.env.ALLOW_DEMO_SEED;
    try {
      (process.env as any).NODE_ENV = 'production';
      delete process.env.ALLOW_DEMO_SEED;

      assert.throws(
        () => {
          isolatedDb.resetToSeed();
        },
        /Demo seed data is disabled in production unless ALLOW_DEMO_SEED=true/i
      );
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      process.env.ALLOW_DEMO_SEED = prevDemoSeed;
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {}
    }
  });

  test('4. Full Suite Isolation Proof: real data/app_db.json checksum is 100% byte-identical before and after all tests run', () => {
    const initialChecksum = computeDbChecksum(realDataFile);

    // Run all test files except isolation test itself to prevent recursive execution
    const testFiles = [
      'src/utils/money.test.ts',
      'src/utils/rules.test.ts',
      'src/server/auth.test.ts',
      'src/server/client_auth.test.ts',
      'src/utils/format.test.ts',
      'src/utils/fund.test.ts',
      'src/server/fund_api.test.ts',
      'src/utils/services.test.ts',
      'src/server/services_catalog.test.ts',
      'src/utils/workshopEstimate.test.ts',
      'src/server/storage/storage.test.ts',
      'src/server/auth_recovery.test.ts',
      'src/server/documents.test.ts',
      'src/server/remediation.test.ts',
    ];

    const runResult = child_process.spawnSync(
      'npx',
      ['tsx', '--test', ...testFiles],
      {
        env: { ...process.env, NODE_ENV: 'test' },
        encoding: 'utf-8',
        stdio: 'pipe',
        shell: process.platform === 'win32',
      }
    );

    assert.strictEqual(
      runResult.status,
      0,
      `All test files must pass without error. Stderr: ${runResult.stderr}`
    );

    const finalChecksum = computeDbChecksum(realDataFile);
    assert.strictEqual(
      finalChecksum,
      initialChecksum,
      `Real data file (${realDataFile}) was modified during test suite execution! Initial: ${initialChecksum}, Final: ${finalChecksum}`
    );
  });
});
