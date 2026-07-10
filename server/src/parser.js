// Rule-based extractor: turns a free-form WhatsApp placement message into
// structured drive fields. Heuristic by nature — tuned for typical campus
// placement-group phrasing. Every field is best-effort and may be null.

const DRIVE_KEYWORDS = [
  'hiring', 'placement', 'drive', 'off campus', 'off-campus', 'on campus',
  'internship', 'intern', 'full time', 'full-time', 'fte', 'recruit',
  'opportunity', 'opening', 'role', 'position', 'apply', 'ctc', 'stipend',
  'package', 'lpa', 'eligibility', 'eligible', 'deadline', 'last date',
  'registration', 'register', 'walk-in', 'walkin', 'job', 'vacancy',
];

const INDIAN_CITIES = [
  'bangalore', 'bengaluru', 'hyderabad', 'pune', 'mumbai', 'delhi', 'noida',
  'gurgaon', 'gurugram', 'chennai', 'kolkata', 'ahmedabad', 'jaipur', 'indore',
  'kochi', 'coimbatore', 'chandigarh', 'bhubaneswar', 'nagpur', 'trivandrum',
  'thiruvananthapuram', 'mysore', 'mysuru', 'vizag', 'visakhapatnam', 'gandhinagar',
];

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8,
  september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
};

/** Does this message look like a placement/job posting at all? */
export function looksLikeDrive(text) {
  if (!text || text.length < 25) return false;
  const lower = text.toLowerCase();
  let score = 0;
  for (const kw of DRIVE_KEYWORDS) {
    if (lower.includes(kw)) score += 1;
    if (score >= 2) return true;
  }
  return false;
}

/** Extract structured fields. Returns null if it doesn't look like a drive. */
export function parseDrive(text) {
  if (!looksLikeDrive(text)) return null;
  const lower = text.toLowerCase();
  return {
    company: extractCompany(text),
    role: extractRole(text),
    stipend: extractStipend(text, lower),
    ctc: extractCtc(text, lower),
    ...extractLocation(text, lower),
    ...extractDeadline(text, lower),
    cgpa: extractCgpa(lower),
    batch: extractBatch(text),
    eligibility: extractEligibility(text),
    applyLink: extractLink(text),
    rawExcerpt: text.slice(0, 1500),
  };
}

// ---- individual field extractors --------------------------------------

function labeledValue(text, labels) {
  // Matches "Label : value" / "Label - value" up to end of line.
  for (const label of labels) {
    const re = new RegExp(`(?:^|\\n)\\s*${label}\\s*[:\\-–]\\s*(.+)`, 'i');
    const m = text.match(re);
    if (m && m[1].trim()) return m[1].trim();
  }
  return null;
}

// Words that are never a company name even if they land in a matched slot.
const COMPANY_STOP = /^(freshers?|students?|candidates?|applicants?|all|everyone|guys|team|the|this|our|off|on|campus|placement|drive|job|jobs|hiring|urgent)$/i;

function extractCompany(text) {
  const labeled = labeledValue(text, ['company\\s*name', 'company', 'organization', 'organisation', 'firm']);
  if (labeled) return cleanCompany(labeled);

  // Prefer "<Company> is hiring / hiring / off-campus" — the name comes first.
  const before = [
    /([A-Z][A-Za-z0-9&.'\- ]{1,40}?)\s+is\s+(?:hiring|looking for|recruiting)/,
    /([A-Z][A-Za-z0-9&.'\- ]{1,40}?)\s+hiring\b/,
    /([A-Z][A-Za-z0-9&.'\- ]{1,40}?)\s+(?:off[- ]campus|placement drive)/i,
  ];
  for (const re of before) {
    const m = text.match(re);
    if (m && m[1] && !COMPANY_STOP.test(m[1].trim())) return cleanCompany(m[1]);
  }

  // Then "hiring at X", "opportunity with X".
  const after = text.match(
    /(?:hiring|opportunity|opening|recruiting)\s+(?:at|@|with|for|by)\s+([A-Z][A-Za-z0-9&.'\- ]{1,40})/
  );
  if (after && after[1] && !COMPANY_STOP.test(after[1].trim())) return cleanCompany(after[1]);

  // Fallback: first non-empty line, if it's short and title-ish.
  const first = text.split('\n').map((l) => l.trim()).find(Boolean);
  if (first && first.length <= 45 && !/https?:\/\//.test(first)) {
    return cleanCompany(first);
  }
  return null;
}

function cleanCompany(s) {
  return s
    .replace(/[*_~`]/g, '')
    .replace(/\b(is hiring|hiring|off[- ]campus|placement drive|drive|recruitment).*$/i, '')
    .replace(/[|:•\-–—]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim() || null;
}

function extractRole(text) {
  const labeled = labeledValue(text, ['role', 'position', 'profile', 'designation', 'job\\s*title', 'title']);
  if (labeled) return stripMd(labeled).slice(0, 80);

  const m = text.match(
    /\b(?:for|as|hiring)\s+((?:senior |junior |sr\.? |jr\.? |software |backend |frontend |full[- ]?stack |data |ml |ai |qa |devops |cloud |systems? )?(?:engineer|developer|analyst|intern|scientist|designer|manager|associate|consultant|architect)s?[A-Za-z0-9/ ]{0,30})/i
  );
  if (m && m[1]) return stripMd(m[1]).trim().slice(0, 80);
  return null;
}

function extractStipend(text, lower) {
  const labeled = labeledValue(text, ['stipend']);
  if (labeled) return stripMd(labeled).slice(0, 60);
  // e.g. "stipend of 40,000/month", "stipend: 25k"
  const m = lower.match(/stipend[^\n]*?((?:₹|rs\.?|inr)?\s?[\d,]+\s?k?\s?(?:\/\s?month|per month|pm|monthly)?)/i);
  if (m && /\d/.test(m[1])) return m[1].trim();
  return null;
}

function extractCtc(text, lower) {
  const labeled = labeledValue(text, ['ctc', 'package', 'salary', 'compensation']);
  if (labeled && /\d/.test(labeled)) return stripMd(labeled).slice(0, 60);
  // e.g. "12 LPA", "CTC 8-10 LPA", "package: 6.5 lpa"
  const m = lower.match(/((?:₹|rs\.?|inr)?\s?[\d.]+\s?(?:-|to)?\s?[\d.]*\s?(?:lpa|lakhs?|lac|cr|crore))/i);
  if (m) return m[1].replace(/\s+/g, ' ').trim();
  return null;
}

function extractLocation(text, lower) {
  const out = { location: null, workMode: null };

  if (/\bremote\b/i.test(text)) out.workMode = 'Remote';
  else if (/\bhybrid\b/i.test(text)) out.workMode = 'Hybrid';
  else if (/\b(on[- ]?site|in[- ]?office|wfo|work from office)\b/i.test(text)) out.workMode = 'Onsite';

  const labeled = labeledValue(text, ['location', 'work location', 'job location', 'base location', 'place']);
  if (labeled) {
    out.location = stripMd(labeled).slice(0, 80);
    return out;
  }

  const found = [];
  for (const city of INDIAN_CITIES) {
    if (new RegExp(`\\b${city}\\b`, 'i').test(lower)) {
      found.push(city[0].toUpperCase() + city.slice(1));
    }
  }
  if (found.length) out.location = [...new Set(found)].slice(0, 4).join(', ');
  else if (out.workMode === 'Remote') out.location = 'Remote';
  return out;
}

function extractDeadline(text, lower) {
  const out = { deadline: null, deadlineTs: null };
  // Grab the chunk of text near a deadline cue, then find a date in it.
  const cue = lower.match(
    /(?:deadline|last date|apply by|apply before|closes on|registration closes|register by|last day)[^\n]*/i
  );
  const scope = cue ? cue[0] : text;

  const parsed = findDate(cue ? cue[0] : text) || (cue ? null : findDate(text));
  if (parsed) {
    out.deadline = parsed.label;
    out.deadlineTs = parsed.ts;
  } else if (cue) {
    // Cue present but no parseable date — still surface the raw phrase.
    out.deadline = stripMd(scope).replace(/^[^:]*:/, '').trim().slice(0, 60) || null;
  }
  return out;
}

function findDate(s) {
  if (!s) return null;
  const now = new Date();
  const yearNow = now.getFullYear();

  // 12/08/2025 or 12-08-25 (assume DD/MM)
  let m = s.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/);
  if (m) {
    let [, d, mo, y] = m.map(Number);
    if (y < 100) y += 2000;
    const dt = new Date(y, mo - 1, d);
    if (valid(dt, d, mo - 1)) return { label: fmt(dt), ts: dt.getTime() };
  }

  // 12th Aug 2025 / 12 August / Aug 12
  m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?\s*(\d{4})?\b/i);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) {
    const d = Number(m[1]);
    const mo = MONTHS[m[2].toLowerCase()];
    const y = m[3] ? Number(m[3]) : yearForMonth(mo, now);
    const dt = new Date(y, mo, d);
    if (valid(dt, d, mo)) return { label: fmt(dt), ts: dt.getTime() };
  }
  m = s.match(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b/i);
  if (m && MONTHS[m[1].toLowerCase()] !== undefined) {
    const mo = MONTHS[m[1].toLowerCase()];
    const d = Number(m[2]);
    const y = m[3] ? Number(m[3]) : yearForMonth(mo, now);
    const dt = new Date(y, mo, d);
    if (valid(dt, d, mo)) return { label: fmt(dt), ts: dt.getTime() };
  }
  return null;
}

function yearForMonth(mo, now) {
  // If the month already passed this year, assume next year.
  return mo < now.getMonth() ? now.getFullYear() + 1 : now.getFullYear();
}
function valid(dt, d, mo) {
  return dt.getDate() === d && dt.getMonth() === mo && !isNaN(dt.getTime());
}
function fmt(dt) {
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function extractCgpa(lower) {
  // Allow a few words between the label and the number (e.g. "CGPA cutoff: 6.5").
  const m = lower.match(/(?:cgpa|gpa|cpi)[^\d\n]{0,15}?(\d(?:\.\d{1,2})?)/i);
  return m ? m[1] : null;
}

function extractBatch(text) {
  const labeled = labeledValue(text, ['batch', 'graduation year', 'passing year', 'year of passing']);
  if (labeled) {
    const m = labeled.match(/20\d{2}(?:\s*[,&/and-]+\s*20\d{2})*/);
    if (m) return m[0].replace(/\s+/g, ' ').trim();
  }
  // "2026 batch" / "batch 2026" / "batch of 2026"
  let m = text.match(/\b(20(?:2[3-9]|3\d))\s*batch\b/i);
  if (m) return m[1];
  m = text.match(/\bbatch\b\D{0,6}(20(?:2[3-9]|3\d))\b/i);
  return m ? m[1] : null;
}

function extractEligibility(text) {
  const labeled = labeledValue(text, ['eligibility', 'eligible', 'who can apply', 'criteria', 'branches', 'branch']);
  return labeled ? stripMd(labeled).slice(0, 160) : null;
}

function extractLink(text) {
  const m = text.match(/https?:\/\/[^\s<>()]+/i);
  return m ? m[0].replace(/[).,]+$/, '') : null;
}

function stripMd(s) {
  return s.replace(/[*_~`]/g, '').replace(/\s{2,}/g, ' ').trim();
}
