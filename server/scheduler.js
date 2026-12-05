import { db } from './db.js';
import { runCrawlForSetting } from './crawler.js';
import { crawlQueue } from './queue.js';
import {
  getTodayDateString,
  isDuplicateItem,
  isEventExpired,
  isValidIsoDate
} from './utils.js';

let lastCleanupDateTokyo = '';
let isBatchDispatching = false;

function getTokyoDateFromIso(isoString) {
  if (!isoString) return '';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(dt);
}

function getTokyoHour() {
  return Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Tokyo',
      hour: '2-digit',
      hour12: false
    }).format(new Date())
  );
}

function isCrawledTodayTokyo(setting, today = getTodayDateString()) {
  if (!setting?.lastCrawled) return false;
  return getTokyoDateFromIso(setting.lastCrawled) === today;
}

export async function migrateLegacyPostsFromEvents() {
  const [settings, posts, events] = await Promise.all([
    db.settings.find(),
    db.posts.find(),
    db.events.find()
  ]);

  const settingTypeMap = new Map();
  for (const s of settings) {
    const normalizedType = s.contentType === 'event' ? 'event' : 'post';
    settingTypeMap.set(s.id, normalizedType);
    if (!s.contentType) {
      await db.settings.update({ id: s.id }, { contentType: 'post' });
    }
  }

  const seenPosts = [...posts];
  const eventIdsToRemove = [];
  let movedCount = 0;
  let dedupedCount = 0;

  for (const ev of events) {
    const settingType = settingTypeMap.get(ev.settingId);
    const isLegacyPost =
      !isValidIsoDate(ev.endDate) &&
      (settingType === 'post' || (settingType !== 'event' && Boolean(ev.description)));

    if (!isLegacyPost) continue;

    if (isDuplicateItem(ev, seenPosts)) {
      dedupedCount++;
      eventIdsToRemove.push(ev.id);
      continue;
    }

    const postDoc = {
      id: ev.id,
      settingId: ev.settingId || 'legacy',
      title: ev.title || 'Untitled post',
      description: ev.description || 'No description available.',
      image: ev.image || '',
      href: ev.href || '',
      statusTags: Array.isArray(ev.statusTags) ? ev.statusTags : [],
      createdAt: ev.createdAt || new Date().toISOString()
    };

    const inserted = await db.posts.insert(postDoc);
    seenPosts.push(inserted);
    eventIdsToRemove.push(ev.id);
    movedCount++;
  }

  if (eventIdsToRemove.length > 0) {
    await db.events.deleteByIds(eventIdsToRemove);
    console.log(
      `[Migrate] Moved ${movedCount} post(s) from /events -> /posts (removed ${dedupedCount} duplicate(s)).`
    );
  }

  return { movedCount, dedupedCount, removedFromEvents: eventIdsToRemove.length };
}

export async function cleanupExpiredEvents() {
  const today = getTodayDateString();
  const events = await db.events.find();
  const expiredIds = events.filter((ev) => isEventExpired(ev, today)).map((ev) => ev.id);

  lastCleanupDateTokyo = today;

  if (expiredIds.length === 0) {
    return { deletedCount: 0, remainingEvents: events };
  }

  await db.events.deleteByIds(expiredIds);
  const expiredSet = new Set(expiredIds);
  const remainingEvents = events.filter((ev) => !expiredSet.has(ev.id));
  console.log(`[Cleanup] Removed ${expiredIds.length} expired event(s) (endDate < ${today}).`);

  return { deletedCount: expiredIds.length, remainingEvents };
}

export function enqueueSettingCrawl(setting, type = 'scheduled') {
  return crawlQueue.enqueue(
    ({ signal }) => runCrawlForSetting(setting, false, { signal }),
    {
      key: `crawl:${setting.id}`,
      type,
      settingId: setting.id,
      name: setting.name || setting.url,
      priority: 'normal'
    }
  );
}

/**
 * Pull-next mode (recommended for Google Cloud Scheduler on Cloud Run):
 * Crawls ONLY 1 pending auto-crawl setting per HTTP request, oldest lastCrawled first.
 * Fast (~10-25s/request), zero HTTP timeout risk, zero OOM risk.
 */
export async function runNextActiveCrawl(force = false) {
  const today = getTodayDateString();
  let expiredDeleted = 0;

  if (lastCleanupDateTokyo !== today) {
    const cleanup = await cleanupExpiredEvents();
    expiredDeleted = cleanup.deletedCount;
  }

  const activeSettings = await db.settings.find({ autoCrawlEnabled: true });
  const dueSettings = activeSettings
    .filter((s) => (force || !isCrawledTodayTokyo(s, today)) && !crawlQueue.hasKey(`crawl:${s.id}`))
    .sort((a, b) => String(a.lastCrawled || '').localeCompare(String(b.lastCrawled || '')));

  if (dueSettings.length === 0) {
    return {
      done: true,
      expiredDeleted,
      processed: null,
      remaining: 0,
      queue: crawlQueue.getStatus()
    };
  }

  const nextSetting = dueSettings[0];
  const remainingAfter = Math.max(0, dueSettings.length - 1);

  try {
    const crawlResult = await enqueueSettingCrawl(nextSetting, 'scheduled');
    return {
      done: remainingAfter === 0,
      expiredDeleted,
      processed: {
        id: nextSetting.id,
        name: nextSetting.name,
        contentType: crawlResult.contentType,
        status: 'success',
        count: crawlResult.items.length,
        savedCount: crawlResult.savedCount,
        skippedDuplicates: crawlResult.skippedDuplicates,
        skippedExpired: crawlResult.skippedExpired
      },
      remaining: remainingAfter,
      queue: crawlQueue.getStatus()
    };
  } catch (err) {
    return {
      done: remainingAfter === 0,
      expiredDeleted,
      processed: {
        id: nextSetting.id,
        name: nextSetting.name,
        contentType: nextSetting.contentType || 'post',
        status: 'error',
        error: err.message
      },
      remaining: remainingAfter,
      queue: crawlQueue.getStatus()
    };
  }
}

/**
 * Sequential batch crawl through the global queue (concurrency = 1).
 * Supports `asyncMode = true` to enqueue all due settings immediately and return queue status.
 */
export async function runAllActiveCrawls(force = false, { asyncMode = false } = {}) {
  if (isBatchDispatching) {
    console.log('[Scheduler] Batch dispatch already in progress, skipping overlapping trigger.');
    return {
      skippedOverlap: true,
      expiredDeleted: 0,
      results: [],
      queue: crawlQueue.getStatus()
    };
  }

  isBatchDispatching = true;
  try {
    console.log(`[Scheduler] Sequential batch crawl requested (force=${force}, async=${asyncMode})...`);
    const today = getTodayDateString();
    const { deletedCount: expiredDeleted } = await cleanupExpiredEvents();

    const activeSettings = await db.settings.find({ autoCrawlEnabled: true });
    // Sort oldest crawled first for fair sequential order
    const orderedSettings = [...activeSettings].sort((a, b) =>
      String(a.lastCrawled || '').localeCompare(String(b.lastCrawled || ''))
    );

    const results = [];
    const queuedPromises = [];

    for (const setting of orderedSettings) {
      if (!force && isCrawledTodayTokyo(setting, today)) {
        results.push({
          id: setting.id,
          name: setting.name,
          contentType: setting.contentType || 'post',
          status: 'skipped',
          reason: 'already_crawled_today'
        });
        continue;
      }

      const jobPromise = enqueueSettingCrawl(setting, 'scheduled')
        .then((crawlResult) => ({
          id: setting.id,
          name: setting.name,
          contentType: crawlResult.contentType,
          status: 'success',
          count: crawlResult.items.length,
          savedCount: crawlResult.savedCount,
          skippedDuplicates: crawlResult.skippedDuplicates,
          skippedExpired: crawlResult.skippedExpired
        }))
        .catch((err) => ({
          id: setting.id,
          name: setting.name,
          contentType: setting.contentType || 'post',
          status: 'error',
          error: err.message
        }));

      if (asyncMode) {
        // Prevent unhandled rejection when caller doesn't await
        jobPromise.catch(() => {});
        results.push({
          id: setting.id,
          name: setting.name,
          contentType: setting.contentType || 'post',
          status: 'queued'
        });
      } else {
        queuedPromises.push(jobPromise);
      }
    }

    if (!asyncMode && queuedPromises.length > 0) {
      const settled = await Promise.all(queuedPromises);
      results.push(...settled);
    }

    return {
      expiredDeleted,
      results,
      queue: crawlQueue.getStatus()
    };
  } finally {
    isBatchDispatching = false;
  }
}

export function startScheduler() {
  const isCloudRun = Boolean(process.env.K_SERVICE);
  const enableLocalScheduler =
    process.env.ENABLE_LOCAL_SCHEDULER !== undefined
      ? process.env.ENABLE_LOCAL_SCHEDULER === 'true'
      : !isCloudRun;

  if (!enableLocalScheduler) {
    console.log(
      '[Scheduler] In-process setInterval scheduler disabled (Cloud Run detected — use Cloud Scheduler -> POST /api/scheduler/next).'
    );
    return;
  }

  console.log('[Scheduler] Background sequential auto-crawl scheduler initialized (7:00 Asia/Tokyo).');

  // Check every 15 minutes in Tokyo time
  setInterval(async () => {
    try {
      if (getTokyoHour() === 7) {
        await runAllActiveCrawls(false, { asyncMode: true });
      }
    } catch (err) {
      console.error('[Scheduler Loop Error]', err);
    }
  }, 15 * 60 * 1000);
}

export async function runStartupCheck() {
  console.log('[Scheduler] Running startup check...');
  try {
    await migrateLegacyPostsFromEvents();
    await cleanupExpiredEvents();

    const isCloudRun = Boolean(process.env.K_SERVICE);
    const enableStartupCrawl =
      process.env.ENABLE_STARTUP_CRAWL !== undefined
        ? process.env.ENABLE_STARTUP_CRAWL === 'true'
        : !isCloudRun;

    if (!enableStartupCrawl) {
      console.log('[Scheduler] Startup auto-crawl skipped on Cloud Run cold start.');
      return;
    }

    const now = new Date();
    const activeSettings = await db.settings.find({ autoCrawlEnabled: true });

    for (const setting of activeSettings) {
      const lastCrawled = setting.lastCrawled ? new Date(setting.lastCrawled) : null;
      const hoursSinceLastCrawl = lastCrawled ? (now - lastCrawled) / (1000 * 60 * 60) : Infinity;

      if (hoursSinceLastCrawl > 20) {
        console.log(
          `[Scheduler] Startup check: Queueing sequential crawl for "${setting.name}" (Last crawl: ${
            lastCrawled ? lastCrawled.toLocaleString() : 'Never'
          })`
        );
        enqueueSettingCrawl(setting, 'startup').catch((err) => {
          console.error(`[Scheduler] Startup crawl failed for "${setting.name}":`, err.message);
        });
      }
    }
  } catch (err) {
    console.error('[Scheduler Startup Error]', err);
  }
}
