import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { rtdb } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');

async function readJsonFile(fileName) {
  const filePath = path.join(DATA_DIR, fileName);
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(content);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.log(`[Migrate] File ${fileName} not found, skipping.`);
      return [];
    }
    throw err;
  }
}

function stripUndefined(obj) {
  const cleaned = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) cleaned[key] = value;
  }
  return cleaned;
}

async function migrateCollection(collectionName, docs) {
  if (docs.length === 0) {
    console.log(`[Migrate] No documents to migrate for "${collectionName}".`);
    return 0;
  }

  const updates = {};
  for (const doc of docs) {
    const id = doc.id
      ? String(doc.id)
      : Date.now().toString() + Math.random().toString(36).substring(2, 7);
    updates[id] = stripUndefined({ ...doc, id });
  }

  await rtdb.ref(collectionName).update(updates);
  console.log(`[Migrate] Migrated ${docs.length} document(s) into "${collectionName}".`);
  return docs.length;
}

async function main() {
  console.log('[Migrate] Starting JSON -> Firebase Realtime Database migration...');
  const settings = await readJsonFile('settings.json');
  const events = await readJsonFile('events.json');

  await migrateCollection('settings', settings);
  await migrateCollection('events', events);

  const [settingsSnap, eventsSnap] = await Promise.all([
    rtdb.ref('settings').once('value'),
    rtdb.ref('events').once('value')
  ]);

  const settingsCount = settingsSnap.exists() ? Object.keys(settingsSnap.val()).length : 0;
  const eventsCount = eventsSnap.exists() ? Object.keys(eventsSnap.val()).length : 0;

  console.log(
    `[Migrate] Verification complete — Realtime DB now has ${settingsCount} settings and ${eventsCount} events.`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('[Migrate] Migration failed:', err);
  process.exit(1);
});
