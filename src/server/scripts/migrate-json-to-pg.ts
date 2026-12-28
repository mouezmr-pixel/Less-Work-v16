import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { PostgresStore } from '../storage/PostgresStore.ts';
import { AppDatabase } from '../db.ts';

// Load environment variables if .env file exists
dotenv.config();

async function runMigration() {
  console.log('--- Less Work: JSON to Supabase PostgreSQL Migration ---');

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error('❌ Error: Both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in process.env.');
    console.error('Please configure your Supabase secrets before running migration.');
    process.exit(1);
  }

  const jsonFilePath = path.resolve(process.cwd(), 'data', 'app_db.json');
  if (!fs.existsSync(jsonFilePath)) {
    console.error(`❌ Error: Source file not found at ${jsonFilePath}`);
    process.exit(1);
  }

  let rawContent: string;
  let snapshot: AppDatabase;
  try {
    rawContent = fs.readFileSync(jsonFilePath, 'utf-8');
    const parsed = JSON.parse(rawContent);
    delete parsed._version;
    delete parsed._updatedAt;
    snapshot = parsed as AppDatabase;
  } catch (err: any) {
    console.error('❌ Error: Failed to parse data/app_db.json:', err.message);
    process.exit(1);
  }

  const isForce = process.argv.includes('--force') || process.argv.includes('-f');
  const store = new PostgresStore({ supabaseUrl, supabaseServiceRoleKey: serviceRoleKey });

  console.log('Connecting to Supabase PostgreSQL and checking existing state...');
  let existingState: any = null;
  try {
    existingState = await store.load();
  } catch (err: any) {
    console.error('❌ Error connecting to database table app_state:', err.message);
    console.error('Make sure you have executed /supabase/migrations/001_app_state.sql in the Supabase SQL Editor.');
    process.exit(1);
  }

  if (existingState && existingState.data) {
    if (!isForce) {
      console.warn('⚠️ Warning: Target Postgres database is not empty!');
      console.warn(`An existing app_state document already exists (version: ${existingState.version}, updated: ${existingState.updatedAt}).`);
      console.warn('Refusing to overwrite without explicit confirmation.');
      console.warn('\nTo overwrite the existing Postgres state with data/app_db.json, run:');
      console.warn('  npm run migrate:json-to-pg -- --force\n');
      process.exit(1);
    } else {
      console.log('⚠️ --force flag detected. Overwriting existing database state...');
      const res = await store.save(snapshot, existingState.version);
      console.log(`✅ State updated to version ${res.version}.`);
      await store.backup(snapshot, res.version);
      console.log('✅ Created point-in-time backup in app_state_backups.');
      console.log('🎉 Migration completed successfully!');
      process.exit(0);
    }
  }

  // Database is empty, initial insert
  console.log('Database is empty. Inserting initial snapshot from data/app_db.json...');
  const res = await store.save(snapshot, 0);
  console.log(`✅ State initialized at version ${res.version}.`);

  await store.backup(snapshot, res.version);
  console.log('✅ Created initial backup in app_state_backups.');

  console.log('\n🎉 Migration completed successfully! Your data is now persistently stored in Supabase Postgres.');
}

runMigration().catch((err) => {
  console.error('❌ Unexpected migration failure:', err);
  process.exit(1);
});
