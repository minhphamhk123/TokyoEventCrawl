const MONTH_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function getTodayDateString() {
  // Always compute "today" in Tokyo time (JST, UTC+9) as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function toIsoDate(year, month, day) {
  const iso = `${year}-${pad2(month)}-${pad2(day)}`;
  return isValidIsoDate(iso) ? iso : '';
}

export function isEventExpired(event, today = getTodayDateString()) {
  if (!event || !isValidIsoDate(event.endDate)) return false;
  return event.endDate < today;
}

export function isEventToday(event, today = getTodayDateString()) {
  if (!event || !isValidIsoDate(event.endDate)) return false;
  if (event.endDate < today) return false;
  if (isValidIsoDate(event.startDate)) {
    return event.startDate <= today && today <= event.endDate;
  }
  return event.endDate === today;
}

export function sortEventsByDate(events = [], today = getTodayDateString()) {
  return [...events].sort((a, b) => {
    const aHasEnd = isValidIsoDate(a.endDate);
    const bHasEnd = isValidIsoDate(b.endDate);
    if (aHasEnd !== bHasEnd) return aHasEnd ? -1 : 1;

    const aToday = isEventToday(a, today);
    const bToday = isEventToday(b, today);
    if (aToday !== bToday) return aToday ? -1 : 1;

    const aEnd = aHasEnd ? a.endDate : '9999-12-31';
    const bEnd = bHasEnd ? b.endDate : '9999-12-31';

    if (aToday && bToday) {
      if (aEnd !== bEnd) return aEnd.localeCompare(bEnd);
      return String(a.title || '').localeCompare(String(b.title || ''));
    }

    // For upcoming events, sort by nearest relevant date (startDate if in future, else endDate)
    const aNearest = isValidIsoDate(a.startDate) && a.startDate > today ? a.startDate : aEnd;
    const bNearest = isValidIsoDate(b.startDate) && b.startDate > today ? b.startDate : bEnd;
    if (aNearest !== bNearest) return aNearest.localeCompare(bNearest);

    if (aEnd !== bEnd) return aEnd.localeCompare(bEnd);
    return String(a.title || '').localeCompare(String(b.title || ''));
  });
}

export function normalizeTitle(title) {
  return String(title || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    u.hash = '';
    // Remove common tracking query parameters
    for (const key of [...u.searchParams.keys()]) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || lower === 'fbclid' || lower === 'gclid') {
        u.searchParams.delete(key);
      }
    }
    const cleanPath = u.pathname.replace(/\/+$/, '') || '/';
    const search = u.searchParams.toString();
    return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${cleanPath}${search ? `?${search}` : ''}`;
  } catch {
    return trimmed.replace(/\/+$/, '').toLowerCase();
  }
}

const GENERIC_TITLES = new Set(['untitled event', 'untitled post', '']);

export function isDuplicateItem(candidate, existingItems = [], { excludeId = null, sourceUrl = '' } = {}) {
  const candTitle = normalizeTitle(candidate.title);
  const candUrl = normalizeUrl(candidate.href);
  const normalizedSource = normalizeUrl(sourceUrl);

  // Only compare href if it is meaningful and not merely the listing page URL itself
  const checkUrl = Boolean(candUrl && candUrl !== normalizedSource);
  const checkTitle = Boolean(candTitle && !GENERIC_TITLES.has(candTitle));

  for (const item of existingItems) {
    if (excludeId && String(item.id) === String(excludeId)) continue;

    if (checkUrl) {
      const itemUrl = normalizeUrl(item.href);
      if (itemUrl && itemUrl === candUrl) return true;
    }
    if (checkTitle) {
      const itemTitle = normalizeTitle(item.title);
      if (itemTitle && itemTitle === candTitle) return true;
    }
  }
  return false;
}

function getCurrentTokyoYear() {
  return Number(getTodayDateString().slice(0, 4));
}

function extractDateTokens(text, defaultYear = getCurrentTokyoYear()) {
  if (!text) return [];
  const cleaned = String(text)
    .replace(/\u3000/g, ' ')
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  const tokens = [];

  // Helper to collect matches with their index so we preserve chronological text order
  const usedSpans = [];
  const overlaps = (start, end) =>
    usedSpans.some(([s, e]) => start < e && end > s);
  const addToken = (start, end, year, month, day, hasExplicitYear) => {
    if (overlaps(start, end)) return;
    const iso = toIsoDate(year, month, day);
    if (!iso) return;
    usedSpans.push([start, end]);
    tokens.push({ index: start, year, month, day, hasExplicitYear, iso });
  };

  // 1. YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
  for (const m of cleaned.matchAll(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) {
    addToken(m.index, m.index + m[0].length, Number(m[1]), Number(m[2]), Number(m[3]), true);
  }

  // 2. Japanese full date: YYYY年M月D日
  for (const m of cleaned.matchAll(/(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g)) {
    addToken(m.index, m.index + m[0].length, Number(m[1]), Number(m[2]), Number(m[3]), true);
  }

  // 3. English Month Day - Day, Year (e.g. "Dec 5 - 20, 2026" or "December 5–20")
  const monthPat = 'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?';
  const sameMonthRangeRe = new RegExp(
    `\\b(${monthPat})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|—|~|〜|～|to)\\s*(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?\\b`,
    'gi'
  );
  for (const m of cleaned.matchAll(sameMonthRangeRe)) {
    const month = MONTH_MAP[m[1].toLowerCase()];
    const year = m[4] ? Number(m[4]) : defaultYear;
    const hasYear = Boolean(m[4]);
    addToken(m.index, m.index + m[0].length, year, month, Number(m[2]), hasYear);
    // Add second day slightly offset in index
    const iso2 = toIsoDate(year, month, Number(m[3]));
    if (iso2) {
      tokens.push({
        index: m.index + 1,
        year,
        month,
        day: Number(m[3]),
        hasExplicitYear: hasYear,
        iso: iso2
      });
    }
  }

  // 4. English Month Day(, Year)? (e.g. "Dec 5, 2026" or "Dec 5")
  const engMdRe = new RegExp(
    `\\b(${monthPat})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?\\b`,
    'gi'
  );
  for (const m of cleaned.matchAll(engMdRe)) {
    const month = MONTH_MAP[m[1].toLowerCase()];
    const year = m[3] ? Number(m[3]) : defaultYear;
    addToken(m.index, m.index + m[0].length, year, month, Number(m[2]), Boolean(m[3]));
  }

  // 5. English Day Month (Year)? (e.g. "5 Dec 2026" or "20 December")
  const engDmRe = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthPat})\\.?(?:,?\\s*(20\\d{2}))?\\b`,
    'gi'
  );
  for (const m of cleaned.matchAll(engDmRe)) {
    const month = MONTH_MAP[m[2].toLowerCase()];
    const year = m[3] ? Number(m[3]) : defaultYear;
    addToken(m.index, m.index + m[0].length, year, month, Number(m[1]), Boolean(m[3]));
  }

  // 6. Japanese M月D日 (without year)
  for (const m of cleaned.matchAll(/(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g)) {
    addToken(m.index, m.index + m[0].length, defaultYear, Number(m[1]), Number(m[2]), false);
  }

  // 7. Numeric M/D (without year, e.g. "12/5 - 12/20")
  for (const m of cleaned.matchAll(/(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/g)) {
    const month = Number(m[1]);
    const day = Number(m[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      addToken(m.index, m.index + m[0].length, defaultYear, month, day, false);
    }
  }

  tokens.sort((a, b) => a.index - b.index);

  // Propagate explicit year across tokens in the same string (e.g. "Nov 28 - Dec 10, 2026")
  const explicitYearToken = tokens.find((t) => t.hasExplicitYear);
  if (explicitYearToken) {
    for (const t of tokens) {
      if (!t.hasExplicitYear) {
        t.year = explicitYearToken.year;
        t.iso = toIsoDate(t.year, t.month, t.day) || t.iso;
      }
    }
  }

  // If a 2-date range crosses New Year (e.g. "Dec 20 - Jan 10"), adjust year appropriately
  if (tokens.length >= 2) {
    const first = tokens[0];
    const last = tokens[tokens.length - 1];
    if (first.iso > last.iso) {
      if (!last.hasExplicitYear) {
        last.year = first.year + 1;
        last.iso = toIsoDate(last.year, last.month, last.day) || last.iso;
      } else if (!first.hasExplicitYear) {
        first.year = last.year - 1;
        first.iso = toIsoDate(first.year, first.month, first.day) || first.iso;
      }
    }
  }

  return tokens;
}

export function parseSingleDate(text, defaultYear = getCurrentTokyoYear()) {
  if (!text) return '';
  if (isValidIsoDate(String(text).trim())) return String(text).trim();
  const tokens = extractDateTokens(text, defaultYear);
  return tokens.length > 0 ? tokens[0].iso : '';
}

export function parseDateRange(text, defaultYear = getCurrentTokyoYear()) {
  if (!text) return { startDate: '', endDate: '' };
  const str = String(text).trim();
  if (isValidIsoDate(str)) {
    return { startDate: '', endDate: str };
  }

  const tokens = extractDateTokens(str, defaultYear);
  if (tokens.length === 0) {
    return { startDate: '', endDate: '' };
  }
  if (tokens.length === 1) {
    // Single date -> always treat as endDate (startDate optional)
    return { startDate: '', endDate: tokens[0].iso };
  }

  const startDate = tokens[0].iso;
  const endDate = tokens[tokens.length - 1].iso;
  if (startDate === endDate) {
    return { startDate: '', endDate };
  }
  return { startDate, endDate };
}
