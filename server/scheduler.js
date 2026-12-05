import { db } from './db.js';
import { runCrawlForSetting } from './crawler.js';
import { getTodayDateString, isEventExpired } from './utils.js';

export async function cleanupExpiredEvents() {
  const today = getTodayDateString();
  const events = await db.events.find();
  const expiredIds = events.filter((ev) => isEventExpired(ev, today)).map((ev) => ev.id);

  if (expiredIds.length === 0) {
    return { deletedCount: 0, remainingEvents: events };
  }

  await db.events.deleteByIds(expiredIds);
  const expiredSet = new Set(expiredIds);
  const remainingEvents = events.filter((ev) => !expiredSet.has(ev.id));
  console.log(`[Cleanup] Removed ${expiredIds.length} expired event(s) (endDate < ${today}).`);

  return { deletedCount: expiredIds.length, remainingEvents };
}

export async function runAllActiveCrawls(force = false) {
  console.log(`[Scheduler] Batch crawl requested (force: ${force})...`);

  // Always clean up expired events during scheduled runs
  const { deletedCount: expiredDeleted } = await cleanupExpiredEvents();

  const now = new Date();
  const activeSettings = await db.settings.find({ autoCrawlEnabled: true });
  const results = [];

  for (const setting of activeSettings) {
    const lastCrawled = setting.lastCrawled ? new Date(setting.lastCrawled) : null;
    const isCrawledToday =
      lastCrawled &&
      lastCrawled.getDate() === now.getDate() &&
      lastCrawled.getMonth() === now.getMonth() &&
      lastCrawled.getFullYear() === now.getFullYear();

    if (force || !isCrawledToday) {
      try {
        console.log(`[Scheduler] Running crawl for: "${setting.name}" (${setting.contentType || 'post'})...`);
        const crawlResult = await runCrawlForSetting(setting);
        results.push({
          id: setting.id,
          name: setting.name,
          contentType: crawlResult.contentType,
          status: 'success',
          count: crawlResult.items.length,
          savedCount: crawlResult.savedCount,
          skippedDuplicates: crawlResult.skippedDuplicates,
          skippedExpired: crawlResult.skippedExpired
        });
      } catch (err) {
        console.error(`[Scheduler] Error crawling "${setting.name}":`, err.message);
        results.push({ id: setting.id, name: setting.name, status: 'error', error: err.message });
      }
    } else {
      results.push({
        id: setting.id,
        name: setting.name,
        contentType: setting.contentType || 'post',
        status: 'skipped',
        reason: 'already_crawled_today'
      });
    }
  }

  return { expiredDeleted, results };
}

export function startScheduler() {
  console.log('[Scheduler] Background auto-crawl scheduler initialized.');

  // Run check every 15 minutes
  setInterval(async () => {
    try {
      const now = new Date();
      // Check if it is morning (7 AM)
      if (now.getHours() === 7) {
        await runAllActiveCrawls(false);
      }
    } catch (err) {
      console.error('[Scheduler Loop Error]', err);
    }
  }, 15 * 60 * 1000);
}

export async function runStartupCheck() {
  console.log('[Scheduler] Running startup check for scheduled auto-crawls...');
  try {
    await cleanupExpiredEvents();

    const now = new Date();
    const activeSettings = await db.settings.find({ autoCrawlEnabled: true });

    for (const setting of activeSettings) {
      const lastCrawled = setting.lastCrawled ? new Date(setting.lastCrawled) : null;
      const hoursSinceLastCrawl = lastCrawled ? (now - lastCrawled) / (1000 * 60 * 60) : Infinity;

      if (hoursSinceLastCrawl > 20) {
        console.log(
          `[Scheduler] Startup check: Running auto-crawl for "${setting.name}" (Last crawl: ${
            lastCrawled ? lastCrawled.toLocaleString() : 'Never'
          })`
        );
        await runCrawlForSetting(setting).catch((err) => {
          console.error(`[Scheduler] Startup crawl failed for "${setting.name}":`, err.message);
        });
      }
    }
  } catch (err) {
    console.error('[Scheduler Startup Error]', err);
  }
}
