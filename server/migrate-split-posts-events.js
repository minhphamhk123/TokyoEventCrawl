import { rtdb } from './db.js';
import { isDuplicateItem, isValidIsoDate } from './utils.js';

/**
 * One-time migration on Firebase Realtime Database:
 * 1. Ensures every setting in /settings has `contentType` ('post' by default).
 * 2. Moves legacy article items (without valid `endDate`) from /events -> /posts,
 *    deduplicating by normalized title / href and removing migrated post items from /events.
 */
async function main() {
  console.log('[Migrate Split] Reading current /settings, /posts, /events from Firebase RTDB...');
  const [settingsSnap, postsSnap, eventsSnap] = await Promise.all([
    rtdb.ref('settings').once('value'),
    rtdb.ref('posts').once('value'),
    rtdb.ref('events').once('value')
  ]);

  const settingsVal = settingsSnap.val() || {};
  const postsVal = postsSnap.val() || {};
  const eventsVal = eventsSnap.val() || {};

  // 1. Ensure all existing settings have contentType
  const settingUpdates = {};
  let updatedSettings = 0;
  for (const [id, s] of Object.entries(settingsVal)) {
    if (!s.contentType) {
      settingUpdates[`${id}/contentType`] = 'post';
      updatedSettings++;
    }
  }
  if (updatedSettings > 0) {
    await rtdb.ref('settings').update(settingUpdates);
    console.log(`[Migrate Split] Set contentType="post" on ${updatedSettings} existing setting(s).`);
  } else {
    console.log('[Migrate Split] All settings already have contentType.');
  }

  // 2. Move legacy items without endDate from /events to /posts (with dedup)
  const existingPosts = Object.entries(postsVal).map(([id, item]) => ({ id, ...item }));
  const seenPosts = [...existingPosts];

  const postInserts = {};
  const eventDeletes = {};
  let movedCount = 0;
  let skippedDupCount = 0;
  let keptEventsCount = 0;

  for (const [id, ev] of Object.entries(eventsVal)) {
    if (isValidIsoDate(ev.endDate)) {
      keptEventsCount++;
      continue;
    }

    const candidate = { ...ev, id };
    if (isDuplicateItem(candidate, seenPosts)) {
      skippedDupCount++;
      eventDeletes[id] = null;
      continue;
    }

    postInserts[id] = candidate;
    seenPosts.push(candidate);
    eventDeletes[id] = null;
    movedCount++;
  }

  if (Object.keys(postInserts).length > 0) {
    await rtdb.ref('posts').update(postInserts);
  }
  if (Object.keys(eventDeletes).length > 0) {
    await rtdb.ref('events').update(eventDeletes);
  }

  console.log(
    `[Migrate Split] Done! Moved ${movedCount} legacy post(s) from /events -> /posts (deduped: ${skippedDupCount}, kept dated events: ${keptEventsCount}).`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('[Migrate Split] Failed:', err);
  process.exit(1);
});
