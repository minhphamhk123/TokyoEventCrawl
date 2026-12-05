import puppeteer from 'puppeteer';
import * as cheerio from 'cheerio';
import { db } from './db.js';
import {
  isDuplicateItem,
  isEventExpired,
  parseDateRange,
  parseSingleDate
} from './utils.js';

function buildSelector(value, type) {
  if (!value || value.trim() === '') return '';
  const trimmed = value.trim();
  switch (type) {
    case 'class': {
      const classes = trimmed.split(/\s+/).filter(Boolean);
      return classes.map((c) => (c.startsWith('.') ? c : '.' + c)).join('');
    }
    case 'id':
      return trimmed.startsWith('#') ? trimmed : '#' + trimmed;
    case 'tag':
      return trimmed;
    case 'css':
    default:
      return trimmed;
  }
}

function getImageUrl(imgEl) {
  if (!imgEl || imgEl.length === 0) return '';
  const candidateAttrs = [
    'data-src',
    'data-lazy-src',
    'data-lazyload',
    'data-original',
    'data-fallback',
    'src',
    'srcset',
    'data-srcset'
  ];
  for (const attr of candidateAttrs) {
    let val = imgEl.attr(attr);
    if (val) {
      val = val.trim();
      if (val.startsWith('data:image')) {
        continue;
      }
      if (attr === 'srcset' || attr === 'data-srcset') {
        const parts = val.split(',');
        if (parts.length > 0) {
          const firstPart = parts[0].trim().split(/\s+/)[0];
          if (firstPart && !firstPart.startsWith('data:image')) {
            return firstPart;
          }
        }
        continue;
      }
      return val;
    }
  }
  return imgEl.attr('src') || '';
}

function extractDateText(el) {
  if (!el || el.length === 0) return '';
  const text = el.text().trim();
  if (text) return text;
  const dtAttr = el.attr('datetime') || el.find('time').first().attr('datetime') || '';
  return dtAttr.trim();
}

function extractEventDates(item, resolvedStartDateSelector, resolvedEndDateSelector) {
  let startRaw = '';
  let endRaw = '';

  if (resolvedStartDateSelector) {
    const startEl = item.find(resolvedStartDateSelector).first();
    startRaw = extractDateText(startEl);
  }

  if (resolvedEndDateSelector) {
    const endEl = item.find(resolvedEndDateSelector).first();
    endRaw = extractDateText(endEl);
  }

  // Fallback date detection if neither selector yielded anything
  if (!startRaw && !endRaw) {
    const dateSelectors = [
      'time',
      '.date',
      '.event-date',
      '.period',
      '.schedule',
      '[class*="date"]',
      '[class*="period"]',
      '[class*="schedule"]'
    ];
    for (const sel of dateSelectors) {
      try {
        const el = item.find(sel).first();
        if (el.length) {
          const candidate = extractDateText(el);
          if (candidate) {
            endRaw = candidate;
            break;
          }
        }
      } catch {}
    }
  }

  // If separate start & end selectors were both provided and found
  if (startRaw && endRaw) {
    const startDate = parseSingleDate(startRaw);
    const endParsed = parseDateRange(endRaw);
    const endDate = endParsed.endDate || parseSingleDate(endRaw);
    return {
      startDate: startDate && startDate !== endDate ? startDate : '',
      endDate,
      rawDate: `${startRaw} - ${endRaw}`
    };
  }

  // Single selector (often contains either a single date or a full date range like "Dec 5 - Dec 20, 2026")
  const combinedRaw = endRaw || startRaw;
  const parsed = parseDateRange(combinedRaw);
  return {
    startDate: parsed.startDate,
    endDate: parsed.endDate,
    rawDate: combinedRaw
  };
}

const BLOCKED_RESOURCE_TYPES = new Set(['image', 'media', 'font']);
const BLOCKED_TRACKER_PATTERNS = [
  'googletagmanager.com',
  'google-analytics.com',
  'doubleclick.net',
  'googlesyndication.com',
  'facebook.net',
  'hotjar.com',
  'clarity.ms'
];

async function forceCloseBrowser(browser) {
  if (!browser) return;
  try {
    await Promise.race([
      browser.close(),
      new Promise((resolve) => setTimeout(resolve, 4000))
    ]);
  } catch {}
  try {
    const proc = browser.process?.();
    if (proc && !proc.killed) {
      proc.kill('SIGKILL');
    }
  } catch {}
}

export async function runCrawlForSetting(setting, isPreview = false, options = {}) {
  const { signal } = options;
  const {
    url,
    contentType: rawContentType,
    itemSelector,
    itemSelectorType,
    titleSelector,
    titleSelectorType,
    imageSelector,
    imageSelectorType,
    descriptionSelector,
    descriptionSelectorType,
    startDateSelector,
    startDateSelectorType,
    endDateSelector,
    endDateSelectorType,
    autoScroll = true,
    maxScrollHeight = 5000,
    waitAfterScroll = 2000
  } = setting;

  const contentType = rawContentType === 'event' ? 'event' : 'post';

  if (!url) {
    throw new Error('URL is required for crawling.');
  }

  const resolvedItemSelector = buildSelector(itemSelector, itemSelectorType);
  const resolvedTitleSelector = buildSelector(titleSelector, titleSelectorType);
  const resolvedImageSelector = buildSelector(imageSelector, imageSelectorType);
  const resolvedDescriptionSelector = buildSelector(descriptionSelector, descriptionSelectorType);
  const resolvedStartDateSelector = buildSelector(startDateSelector, startDateSelectorType);
  const resolvedEndDateSelector = buildSelector(endDateSelector, endDateSelectorType);

  console.log(`\n=================== [Puppeteer Crawl] ===================`);
  console.log(`URL: ${url} (Type: ${contentType}, Preview: ${isPreview})`);

  const blockHeavyResources = process.env.CRAWL_BLOCK_RESOURCES !== 'false';
  let html = '';
  let browser;
  const onAbort = () => {
    console.warn(`[Crawl Abort] Force-closing Chromium for: ${url}`);
    forceCloseBrowser(browser);
  };
  if (signal) {
    if (signal.aborted) {
      throw new Error('Crawl aborted before launch.');
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    browser = await puppeteer.launch({
      headless: true,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-gpu',
        '--disable-software-rasterizer',
        '--disable-dev-shm-usage',
        '--disable-extensions',
        '--disable-background-networking',
        '--no-first-run',
        '--no-zygote',
        '--single-process'
      ]
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    );

    if (blockHeavyResources) {
      await page.setRequestInterception(true);
      page.on('request', (req) => {
        const resType = req.resourceType();
        const reqUrl = req.url().toLowerCase();
        if (
          BLOCKED_RESOURCE_TYPES.has(resType) ||
          BLOCKED_TRACKER_PATTERNS.some((pattern) => reqUrl.includes(pattern))
        ) {
          req.abort().catch(() => {});
        } else {
          req.continue().catch(() => {});
        }
      });
    }

    console.log(`[Crawl Log] Navigating to: ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await new Promise((resolve) => setTimeout(resolve, 1000));

    if (autoScroll && !isPreview) {
      console.log(`[Crawl Log] Auto-scrolling up to ${maxScrollHeight}px...`);
      await page.evaluate(async (maxHt) => {
        await new Promise((resolve) => {
          let totalHeight = 0;
          const distance = 150;
          const timer = setInterval(() => {
            const scrollHeight = document.body.scrollHeight;
            window.scrollBy(0, distance);
            totalHeight += distance;

            if (totalHeight >= scrollHeight || totalHeight >= maxHt) {
              clearInterval(timer);
              resolve();
            }
          }, 100);
        });
      }, maxScrollHeight);
      console.log(`[Crawl Log] Auto-scroll finished.`);
    }

    if (waitAfterScroll > 0) {
      console.log(`[Crawl Log] Waiting ${waitAfterScroll}ms for lazy items...`);
      await new Promise((resolve) => setTimeout(resolve, waitAfterScroll));
    }

    html = await page.content();
  } catch (err) {
    console.error(`[Crawl Puppeteer Core Error] ${err.message}`);
    throw err;
  } finally {
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
    await forceCloseBrowser(browser);
  }

  const $ = cheerio.load(html);
  const items = [];

  let finalItemSelector = resolvedItemSelector;
  if (!finalItemSelector || finalItemSelector.trim() === '') {
    const candidateSelectors = [
      '.card',
      'article',
      '.item',
      '.event-card',
      '.event',
      '.event-item',
      'li',
      '.post',
      '.entry'
    ];
    for (const sel of candidateSelectors) {
      if ($(sel).length > 0) {
        finalItemSelector = sel;
        break;
      }
    }
    if (!finalItemSelector) finalItemSelector = '.card';
  }

  const matches = $(finalItemSelector);
  const elementsToParse = isPreview ? matches.slice(0, 1) : matches;

  elementsToParse.each((_, element) => {
    const item = $(element);

    // Title
    let title = '';
    if (resolvedTitleSelector) {
      title = item.find(resolvedTitleSelector).first().text().trim();
    }
    if (!title) {
      for (const h of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
        const text = item.find(h).first().text().trim();
        if (text) {
          title = text;
          break;
        }
      }
    }
    if (!title) {
      const titleSelectors = [
        '.title',
        '.heading',
        '.name',
        '[class*="title"]',
        '[class*="heading"]',
        '[class*="name"]'
      ];
      for (const sel of titleSelectors) {
        try {
          const text = item.find(sel).first().text().trim();
          if (text) {
            title = text;
            break;
          }
        } catch {}
      }
    }
    if (!title) {
      const linkText = item.find('a').first().text().trim();
      if (linkText) title = linkText;
    }

    // Image
    let image = '';
    if (resolvedImageSelector) {
      const imgEl = item.find(resolvedImageSelector).first();
      if (imgEl.is('img')) {
        image = getImageUrl(imgEl);
      } else {
        image = imgEl.attr('src') || imgEl.attr('data-src') || imgEl.attr('data-original') || '';
        if (!image) {
          const nestedImg = imgEl.find('img').first();
          if (nestedImg.length) image = getImageUrl(nestedImg);
        }
      }
    }
    if (!image) {
      const imgEl = item.find('img').first();
      if (imgEl.length) {
        image = getImageUrl(imgEl);
      }
    }
    if (!image) {
      const imgSelectors = [
        '.image',
        '.img',
        '.thumb',
        '.photo',
        '.picture',
        '[class*="image"]',
        '[class*="img"]',
        '[class*="thumb"]'
      ];
      for (const sel of imgSelectors) {
        try {
          const el = item.find(sel).first();
          if (el.length) {
            if (el.is('img')) {
              image = getImageUrl(el);
            } else {
              image = el.attr('src') || el.attr('data-src') || el.attr('data-original') || '';
            }
            const style = el.attr('style') || '';
            if (!image && style.includes('background-image')) {
              const match = style.match(/url\(['"]?([^'"]+)['"]?\)/);
              if (match && match[1]) {
                image = match[1];
                break;
              }
            }
            if (image) break;
          }
        } catch {}
      }
    }

    // Link
    let href = '';
    if (item.is('a')) {
      href = item.attr('href') || '';
    }
    if (!href) {
      const firstLink = item.find('a').first();
      if (firstLink.length) {
        href = firstLink.attr('href') || '';
      }
    }
    if (!href) {
      item.find('[href], [data-href]').each((_, el) => {
        href = $(el).attr('href') || $(el).attr('data-href') || '';
        if (href) return false;
      });
    }

    let resolvedImage = '';
    if (image) {
      try {
        resolvedImage =
          image.startsWith('http') || image.startsWith('data:')
            ? image
            : new URL(image, url).toString();
      } catch {
        resolvedImage = image;
      }
    }

    let resolvedHref = url;
    if (href) {
      try {
        resolvedHref = href.startsWith('http') ? href : new URL(href, url).toString();
      } catch {
        resolvedHref = url;
      }
    }

    if (contentType === 'event') {
      const { startDate, endDate, rawDate } = extractEventDates(
        item,
        resolvedStartDateSelector,
        resolvedEndDateSelector
      );
      items.push({
        title: title || 'Untitled event',
        image: resolvedImage,
        href: resolvedHref,
        startDate,
        endDate,
        rawDate
      });
    } else {
      // Description (for posts)
      let description = '';
      if (resolvedDescriptionSelector) {
        description = item.find(resolvedDescriptionSelector).first().text().trim();
      }
      if (!description) {
        const pText = item.find('p').first().text().trim();
        if (pText) description = pText;
      }
      if (!description) {
        const descSelectors = [
          '.description',
          '.desc',
          '.summary',
          '.text',
          '.excerpt',
          '.body',
          '[class*="desc"]',
          '[class*="summary"]',
          '[class*="text"]'
        ];
        for (const sel of descSelectors) {
          try {
            const text = item.find(sel).first().text().trim();
            if (text && text !== title) {
              description = text;
              break;
            }
          } catch {}
        }
      }

      items.push({
        title: title || 'Untitled post',
        description: description || 'No description available.',
        image: resolvedImage,
        href: resolvedHref
      });
    }
  });

  let savedCount = 0;
  let skippedDuplicates = 0;
  let skippedExpired = 0;

  if (!isPreview && setting.id) {
    const targetCollection = contentType === 'event' ? db.events : db.posts;
    const existingItems = await targetCollection.find();
    const seenItems = [...existingItems];

    for (const item of items) {
      // For events, skip any event whose endDate has already passed today (Tokyo time)
      if (contentType === 'event' && isEventExpired(item)) {
        skippedExpired++;
        continue;
      }

      // Deduplicate by normalized title or href across existing DB + current batch
      if (isDuplicateItem(item, seenItems, { sourceUrl: url })) {
        skippedDuplicates++;
        continue;
      }

      let inserted;
      if (contentType === 'event') {
        inserted = await db.events.insert({
          settingId: setting.id,
          title: item.title,
          image: item.image,
          href: item.href,
          startDate: item.startDate || '',
          endDate: item.endDate || '',
          statusTags: []
        });
      } else {
        inserted = await db.posts.insert({
          settingId: setting.id,
          title: item.title,
          description: item.description,
          image: item.image,
          href: item.href,
          statusTags: []
        });
      }

      seenItems.push(inserted);
      savedCount++;
    }

    await db.settings.update({ id: setting.id }, { lastCrawled: new Date().toISOString() });
    console.log(
      `[Crawl Done] Type=${contentType} | Saved: ${savedCount} | Duplicates skipped: ${skippedDuplicates} | Expired skipped: ${skippedExpired} | Setting: ${setting.name}`
    );
  }

  console.log(`=================== [Crawl Finished] ===================\n`);
  return {
    items,
    contentType,
    savedCount,
    skippedDuplicates,
    skippedExpired
  };
}
