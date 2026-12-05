import express from 'express';
import cors from 'cors';
import { db } from './db.js';
import { runCrawlForSetting } from './crawler.js';
import { crawlQueue } from './queue.js';
import {
  startScheduler,
  runStartupCheck,
  runAllActiveCrawls,
  runNextActiveCrawl,
  enqueueSettingCrawl,
  cleanupExpiredEvents,
  migrateLegacyPostsFromEvents
} from './scheduler.js';
import {
  isDuplicateItem,
  isEventExpired,
  isValidIsoDate,
  sortEventsByDate
} from './utils.js';

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  const q = crawlQueue.getStatus();
  res.json({
    ok: true,
    version: '2.1-crawl-queue',
    queue: {
      running: Boolean(q.running),
      pendingCount: q.pendingCount
    }
  });
});

app.get('/api/queue/status', (_req, res) => {
  res.json(crawlQueue.getStatus());
});

app.post('/api/admin/migrate-split', async (_req, res) => {
  try {
    const result = await migrateLegacyPostsFromEvents();
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ======================== Settings CRUD ========================
app.get('/api/settings', async (_req, res) => {
  try {
    const list = await db.settings.find();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings', async (req, res) => {
  try {
    const settingData = {
      ...req.body,
      contentType: req.body?.contentType === 'event' ? 'event' : 'post'
    };

    if (!settingData.url) {
      return res.status(400).json({ error: 'URL is required.' });
    }

    let result;
    if (settingData.id) {
      const existing = await db.settings.findOne({ id: settingData.id });
      if (existing) {
        const { id, ...dataToUpdate } = settingData;
        await db.settings.update({ id }, dataToUpdate);
        result = { ...existing, ...dataToUpdate, id };
      } else {
        result = await db.settings.insert(settingData);
      }
    } else {
      result = await db.settings.insert(settingData);
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/settings/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await db.settings.delete({ id });
    // Delete crawled items belonging to this setting in both posts and events
    await Promise.all([
      db.posts.delete({ settingId: id }),
      db.events.delete({ settingId: id })
    ]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ======================== Crawl APIs ========================
app.post('/api/crawl/preview', async (req, res) => {
  try {
    const config = req.body;
    if (!config.url) {
      return res.status(400).json({ error: 'URL is required for preview.' });
    }
    // High priority so interactive preview runs ahead of queued background crawls
    const result = await crawlQueue.enqueue(
      ({ signal }) => runCrawlForSetting(config, true, { signal }),
      {
        type: 'preview',
        name: config.name || config.url,
        priority: 'high',
        timeoutMs: 45_000,
        cooldownMs: 0
      }
    );
    res.json({ items: result.items, contentType: result.contentType });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings/:id/crawl', async (req, res) => {
  try {
    const { id } = req.params;
    const setting = await db.settings.findOne({ id });
    if (!setting) {
      return res.status(404).json({ error: 'Setting configuration not found.' });
    }

    const crawlResult = await enqueueSettingCrawl(setting, 'manual');
    const [{ remainingEvents }, allPosts] = await Promise.all([
      cleanupExpiredEvents(),
      db.posts.find()
    ]);

    allPosts.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    res.json({
      ...crawlResult,
      posts: allPosts,
      events: sortEventsByDate(remainingEvents),
      queue: crawlQueue.getStatus()
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ======================== Posts CRUD ========================
app.get('/api/posts', async (_req, res) => {
  try {
    const list = await db.posts.find();
    // Sort newest first by createdAt
    list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/posts', async (req, res) => {
  try {
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const image = String(req.body?.image || '').trim();
    const href = String(req.body?.href || '').trim();

    if (!title) {
      return res.status(400).json({ error: 'Tiêu đề bài viết không được để trống.' });
    }

    const existingPosts = await db.posts.find();
    if (isDuplicateItem({ title, href }, existingPosts)) {
      return res.status(409).json({ error: 'Bài viết đã tồn tại (trùng tiêu đề hoặc đường dẫn).' });
    }

    const created = await db.posts.insert({
      settingId: req.body?.settingId || 'manual',
      title,
      description: description || 'No description available.',
      image,
      href,
      statusTags: Array.isArray(req.body?.statusTags) ? req.body.statusTags : []
    });

    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/posts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await db.posts.findOne({ id });
    if (!existing) {
      return res.status(404).json({ error: 'Không tìm thấy bài viết.' });
    }

    const title = req.body?.title !== undefined ? String(req.body.title).trim() : existing.title;
    const description =
      req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;
    const image = req.body?.image !== undefined ? String(req.body.image).trim() : existing.image;
    const href = req.body?.href !== undefined ? String(req.body.href).trim() : existing.href;
    const statusTags = Array.isArray(req.body?.statusTags)
      ? req.body.statusTags
      : existing.statusTags || [];

    if (!title) {
      return res.status(400).json({ error: 'Tiêu đề bài viết không được để trống.' });
    }

    const allPosts = await db.posts.find();
    if (isDuplicateItem({ title, href }, allPosts, { excludeId: id })) {
      return res.status(409).json({ error: 'Tiêu đề hoặc đường dẫn bị trùng với bài viết khác.' });
    }

    const updateData = { title, description, image, href, statusTags };
    await db.posts.update({ id }, updateData);
    res.json({ ...existing, ...updateData, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/posts/:id/tags', async (req, res) => {
  try {
    const { id } = req.params;
    const { statusTags } = req.body;

    if (!Array.isArray(statusTags)) {
      return res.status(400).json({ error: 'statusTags must be an array.' });
    }

    const updated = await db.posts.update({ id }, { statusTags });
    if (!updated) {
      return res.status(404).json({ error: 'Không tìm thấy bài viết.' });
    }
    res.json({ success: true, id, statusTags });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/posts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await db.posts.delete({ id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/posts/bulk-tags', async (req, res) => {
  try {
    const { ids, action } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids must be a non-empty array.' });
    }
    const validActions = ['mark_read', 'mark_unread', 'mark_ignored', 'unmark_ignored'];
    if (!validActions.includes(action)) {
      return res.status(400).json({ error: 'Invalid bulk tag action.' });
    }
    const result = await db.posts.bulkUpdateTags(ids, action);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/posts/bulk-delete', async (req, res) => {
  try {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids must be a non-empty array.' });
    }
    const deletedCount = await db.posts.deleteByIds(ids);
    res.json({ success: true, deletedCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ======================== Events CRUD ========================
app.get('/api/events', async (_req, res) => {
  try {
    const { remainingEvents } = await cleanupExpiredEvents();
    res.json(sortEventsByDate(remainingEvents));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/events', async (req, res) => {
  try {
    const title = String(req.body?.title || '').trim();
    const image = String(req.body?.image || '').trim();
    const href = String(req.body?.href || '').trim();
    const startDate = String(req.body?.startDate || '').trim();
    const endDate = String(req.body?.endDate || '').trim();

    if (!title) {
      return res.status(400).json({ error: 'Tên sự kiện không được để trống.' });
    }
    if (!isValidIsoDate(endDate)) {
      return res.status(400).json({ error: 'Ngày kết thúc (endDate) là bắt buộc theo định dạng YYYY-MM-DD.' });
    }
    if (startDate && !isValidIsoDate(startDate)) {
      return res.status(400).json({ error: 'Ngày bắt đầu (startDate) không hợp lệ (YYYY-MM-DD).' });
    }
    if (startDate && startDate > endDate) {
      return res.status(400).json({ error: 'Ngày bắt đầu không thể sau ngày kết thúc.' });
    }
    if (isEventExpired({ endDate })) {
      return res.status(400).json({ error: 'Không thể tạo sự kiện đã quá ngày kết thúc.' });
    }

    const existingEvents = await db.events.find();
    if (isDuplicateItem({ title, href }, existingEvents)) {
      return res.status(409).json({ error: 'Sự kiện đã tồn tại (trùng tên hoặc đường dẫn).' });
    }

    const created = await db.events.insert({
      settingId: req.body?.settingId || 'manual',
      title,
      image,
      href,
      startDate: startDate && startDate !== endDate ? startDate : '',
      endDate,
      statusTags: Array.isArray(req.body?.statusTags) ? req.body.statusTags : []
    });

    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/events/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await db.events.findOne({ id });
    if (!existing) {
      return res.status(404).json({ error: 'Không tìm thấy sự kiện.' });
    }

    const title = req.body?.title !== undefined ? String(req.body.title).trim() : existing.title;
    const image = req.body?.image !== undefined ? String(req.body.image).trim() : existing.image;
    const href = req.body?.href !== undefined ? String(req.body.href).trim() : existing.href;
    const startDate =
      req.body?.startDate !== undefined ? String(req.body.startDate).trim() : existing.startDate || '';
    const endDate =
      req.body?.endDate !== undefined ? String(req.body.endDate).trim() : existing.endDate || '';
    const statusTags = Array.isArray(req.body?.statusTags)
      ? req.body.statusTags
      : existing.statusTags || [];

    if (!title) {
      return res.status(400).json({ error: 'Tên sự kiện không được để trống.' });
    }
    if (!isValidIsoDate(endDate)) {
      return res.status(400).json({ error: 'Ngày kết thúc (endDate) là bắt buộc theo định dạng YYYY-MM-DD.' });
    }
    if (startDate && !isValidIsoDate(startDate)) {
      return res.status(400).json({ error: 'Ngày bắt đầu (startDate) không hợp lệ (YYYY-MM-DD).' });
    }
    if (startDate && startDate > endDate) {
      return res.status(400).json({ error: 'Ngày bắt đầu không thể sau ngày kết thúc.' });
    }

    const allEvents = await db.events.find();
    if (isDuplicateItem({ title, href }, allEvents, { excludeId: id })) {
      return res.status(409).json({ error: 'Tên hoặc đường dẫn bị trùng với sự kiện khác.' });
    }

    const updateData = {
      title,
      image,
      href,
      startDate: startDate && startDate !== endDate ? startDate : '',
      endDate,
      statusTags
    };

    await db.events.update({ id }, updateData);
    res.json({ ...existing, ...updateData, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/events/:id/tags', async (req, res) => {
  try {
    const { id } = req.params;
    const { statusTags } = req.body;

    if (!Array.isArray(statusTags)) {
      return res.status(400).json({ error: 'statusTags must be an array.' });
    }

    const updated = await db.events.update({ id }, { statusTags });
    if (!updated) {
      return res.status(404).json({ error: 'Không tìm thấy sự kiện.' });
    }
    res.json({ success: true, id, statusTags });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/events/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await db.events.delete({ id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/events/bulk-tags', async (req, res) => {
  try {
    const { ids, action } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids must be a non-empty array.' });
    }
    const validActions = ['mark_read', 'mark_unread', 'mark_ignored', 'unmark_ignored'];
    if (!validActions.includes(action)) {
      return res.status(400).json({ error: 'Invalid bulk tag action.' });
    }
    const result = await db.events.bulkUpdateTags(ids, action);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/events/bulk-delete', async (req, res) => {
  try {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids must be a non-empty array.' });
    }
    const deletedCount = await db.events.deleteByIds(ids);
    res.json({ success: true, deletedCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ======================== Scheduler Trigger ========================
// Recommended for Cloud Scheduler: syncs ONLY 1 due setting per request (no timeout / no OOM)
app.post('/api/scheduler/next', async (req, res) => {
  try {
    const force = req.query.force === 'true' || req.body?.force === true;
    const result = await runNextActiveCrawl(force);
    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      ...result
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Enqueues all due active settings sequentially (supports ?mode=async for immediate 202 response)
app.post('/api/scheduler/trigger', async (req, res) => {
  try {
    const force = req.query.force === 'true' || req.body?.force === true;
    const asyncMode = req.query.mode === 'async' || req.body?.async === true;
    const outcome = await runAllActiveCrawls(force, { asyncMode });
    res.status(asyncMode ? 202 : 200).json({
      success: true,
      timestamp: new Date().toISOString(),
      ...outcome
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const port = process.env.PORT || 8080;
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`Server running on port ${port} (0.0.0.0)`);
  startScheduler();
  runStartupCheck();
});

// Graceful shutdown for Cloud Run SIGTERM
process.on('SIGTERM', () => {
  console.log('SIGTERM received: Clearing pending crawl queue and closing HTTP server...');
  crawlQueue.clearPending('Server received SIGTERM');
  server.close(() => {
    console.log('HTTP server closed.');
    process.exit(0);
  });
});
