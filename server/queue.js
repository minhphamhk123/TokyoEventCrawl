const DEFAULT_TIMEOUT_MS = Number(process.env.CRAWL_JOB_TIMEOUT_MS) || 90_000;
const DEFAULT_COOLDOWN_MS = Number(process.env.CRAWL_COOLDOWN_MS) || 2_500;
const MAX_HISTORY = 20;

class SequentialCrawlQueue {
  constructor() {
    this.queue = [];
    this.running = null;
    this.history = [];
    this.isProcessing = false;
    this.stopped = false;
    this.jobSeq = 0;
  }

  hasKey(key) {
    if (!key) return false;
    if (this.running && this.running.key === key) return true;
    return this.queue.some((job) => job.key === key);
  }

  enqueue(taskFn, options = {}) {
    const {
      key = null,
      type = 'manual', // 'preview' | 'manual' | 'scheduled' | 'startup'
      settingId = null,
      name = 'Unnamed job',
      priority = 'normal', // 'high' | 'normal'
      timeoutMs = DEFAULT_TIMEOUT_MS,
      cooldownMs = type === 'preview' ? 0 : DEFAULT_COOLDOWN_MS
    } = options;

    // Deduplicate: if same key is already running or waiting, reuse its promise
    if (key) {
      if (this.running && this.running.key === key) {
        console.log(`[Queue] Reusing in-flight job "${name}" (key: ${key})`);
        return this.running.promise;
      }
      const existing = this.queue.find((job) => job.key === key);
      if (existing) {
        console.log(`[Queue] Reusing queued job "${name}" (key: ${key})`);
        return existing.promise;
      }
    }

    let resolvePromise;
    let rejectPromise;
    const promise = new Promise((resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    });

    const job = {
      id: `job_${Date.now()}_${++this.jobSeq}`,
      key,
      type,
      settingId,
      name,
      priority,
      timeoutMs,
      cooldownMs,
      enqueuedAt: new Date().toISOString(),
      startedAt: null,
      taskFn,
      resolve: resolvePromise,
      reject: rejectPromise,
      promise
    };

    if (priority === 'high') {
      // Insert ahead of normal-priority jobs (FIFO among high-priority jobs)
      const firstNormalIdx = this.queue.findIndex((j) => j.priority !== 'high');
      if (firstNormalIdx === -1) {
        this.queue.push(job);
      } else {
        this.queue.splice(firstNormalIdx, 0, job);
      }
    } else {
      this.queue.push(job);
    }

    console.log(
      `[Queue] Enqueued ${type} job "${name}" (priority=${priority}, pending=${this.queue.length})`
    );

    this._kick();
    return promise;
  }

  _kick() {
    if (this.isProcessing || this.stopped) return;
    this._processLoop();
  }

  async _processLoop() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (!this.stopped && this.queue.length > 0) {
        const job = this.queue.shift();
        this.running = job;
        job.startedAt = new Date().toISOString();
        const startMs = Date.now();
        const abortController = new AbortController();

        console.log(
          `[Queue] Starting ${job.type} job "${job.name}" (timeout=${job.timeoutMs}ms, remaining=${this.queue.length})`
        );

        let timeoutHandle;
        try {
          const timeoutPromise = new Promise((_, reject) => {
            timeoutHandle = setTimeout(() => {
              abortController.abort();
              reject(
                new Error(
                  `Crawl job "${job.name}" timed out after ${Math.round(job.timeoutMs / 1000)}s.`
                )
              );
            }, job.timeoutMs);
          });

          const result = await Promise.race([
            Promise.resolve().then(() => job.taskFn({ signal: abortController.signal })),
            timeoutPromise
          ]);

          clearTimeout(timeoutHandle);
          const durationMs = Date.now() - startMs;

          this._recordHistory({
            id: job.id,
            type: job.type,
            settingId: job.settingId,
            name: job.name,
            status: 'success',
            durationMs,
            savedCount: result?.savedCount ?? null,
            itemCount: Array.isArray(result?.items) ? result.items.length : null,
            finishedAt: new Date().toISOString()
          });

          job.resolve(result);
        } catch (err) {
          clearTimeout(timeoutHandle);
          abortController.abort();
          const durationMs = Date.now() - startMs;

          console.error(`[Queue] Failed ${job.type} job "${job.name}" (${durationMs}ms):`, err.message);

          this._recordHistory({
            id: job.id,
            type: job.type,
            settingId: job.settingId,
            name: job.name,
            status: 'error',
            durationMs,
            error: err.message,
            finishedAt: new Date().toISOString()
          });

          job.reject(err);
        } finally {
          this.running = null;
        }

        // Cooldown pause before next job so Chromium memory is reclaimed & target sites aren't hammered
        if (!this.stopped && this.queue.length > 0 && job.cooldownMs > 0) {
          await new Promise((r) => setTimeout(r, job.cooldownMs));
        }
      }
    } finally {
      this.isProcessing = false;
      // Handle edge case where a new job arrived right as the loop exited
      if (!this.stopped && this.queue.length > 0) {
        this._kick();
      }
    }
  }

  _recordHistory(entry) {
    this.history.unshift(entry);
    if (this.history.length > MAX_HISTORY) {
      this.history.length = MAX_HISTORY;
    }
  }

  clearPending(reason = 'Server shutting down') {
    this.stopped = true;
    while (this.queue.length > 0) {
      const job = this.queue.shift();
      job.reject(new Error(reason));
    }
  }

  getStatus() {
    return {
      concurrency: 1,
      running: this.running
        ? {
            id: this.running.id,
            type: this.running.type,
            settingId: this.running.settingId,
            name: this.running.name,
            priority: this.running.priority,
            startedAt: this.running.startedAt
          }
        : null,
      pendingCount: this.queue.length,
      pending: this.queue.map((job) => ({
        id: job.id,
        type: job.type,
        settingId: job.settingId,
        name: job.name,
        priority: job.priority,
        enqueuedAt: job.enqueuedAt
      })),
      recentHistory: this.history.slice(0, 10)
    };
  }
}

export const crawlQueue = new SequentialCrawlQueue();
export { SequentialCrawlQueue };
