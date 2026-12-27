// Pure rules, ported from the native app's Core/. No DOM, no storage: everything here is unit-tested.
// A day is a string key "YYYY-MM-DD"; a time is minutes after midnight.

const pad = (n, w = 2) => String(n).padStart(w, '0');
const DAY_MS = 86400000;

export const key = (y, m, d) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
export const parts = (k) => k.split('-').map(Number);
const utc = (k) => { const [y, m, d] = parts(k); return Date.UTC(y, m - 1, d); };
const fromUtc = (ms) => { const t = new Date(ms); return key(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };

export const isDay = (k) => typeof k === 'string' && /^\d{4}-\d\d-\d\d$/.test(k) && fromUtc(utc(k)) === k;
export const today = (now = new Date()) => key(now.getFullYear(), now.getMonth() + 1, now.getDate());
export const addDays = (k, n) => fromUtc(utc(k) + n * DAY_MS);
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / DAY_MS);
export const weekday = (k) => new Date(utc(k)).getUTCDay(); // 0 = Sunday
export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** Local wall-clock moment, so reminders survive the clocks changing. */
export const at = (k, minute) => { const [y, m, d] = parts(k); return new Date(y, m - 1, d, Math.floor(minute / 60), minute % 60); };
export const minuteOf = (now = new Date()) => now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;

// ---- Wording ----
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDate = (k) => `${WD[weekday(k)]} ${parts(k)[2]} ${MO[parts(k)[1] - 1]}`;
export const mediumDate = (k) => `${WD[weekday(k)].slice(0, 3)} ${parts(k)[2]} ${MO[parts(k)[1] - 1].slice(0, 3)}`;
export const chipDate = (k) => `${WD[weekday(k)].slice(0, 3)} ${parts(k)[2]}`;
export const dayWord = (k, now) => { const n = daysBetween(now, k); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : mediumDate(k); };
export const fromLabel = (k, now) => { const n = daysBetween(k, now); return n === 1 ? 'From yesterday' : n < 7 ? `From ${WD[weekday(k)]}` : `From ${mediumDate(k)}`; };

export const clock = (minute) => { const v = Math.min(1439, Math.max(0, Math.floor(minute))); return `${pad(Math.floor(v / 60))}:${pad(v % 60)}`; };
const clockEnd = (m) => (m >= 1440 ? '24:00' : clock(m));
export const duration = (m) => { const h = Math.floor(m / 60), r = m % 60; return h === 0 ? `${r}m` : r === 0 ? `${h}h` : `${h}h ${r}m`; };
export const span = (t) => (t.start == null ? (t.dur ? `Anytime · ${duration(t.dur)}` : 'Anytime') : t.dur == null ? clock(t.start) : `${clock(t.start)}–${clockEnd(t.start + t.dur)}`);

// ---- Categories ----
export const CATS = ['uni', 'health', 'career', 'errands', 'home', 'social', 'other'];
export const CAT_TITLE = { uni: 'Uni', health: 'Health', career: 'Career', errands: 'Errands', home: 'Home', social: 'Social', other: 'Other' };
const WORDS = {
  uni: 'uni|university|campus|lecture|lecturer|seminar|tutorial|essay|assignment|coursework|dissertation|thesis|revision|revise|exam|module|lab|homework|study|studying|library|reading|reading list|quiz|timetable|professor|office hours',
  health: 'gym|creatine|protein|workout|run|running|jog|jogging|swim|swimming|yoga|pilates|stretch|walk|doctor|gp|dentist|physio|optician|pharmacy|prescription|meds|medication|vitamin|vitamins|therapy|hospital|check up|checkup|blood test|sleep|meditate|meditation',
  career: 'cv|resume|cover letter|interview|job|application|apply|internship|placement|linkedin|portfolio|networking|recruiter|career|shift|work|meeting|client|timesheet|onboarding',
  errands: 'errand|shop|shopping|groceries|supermarket|ticket|milk|post office|post|parcel|collect|pick up|drop off|return|buy|order|pay|bank|renew|petrol|fuel|car wash|mot|haircut|barber|dry cleaning|top up',
  home: 'clean|tidy|hoover|vacuum|laundry|washing|ironing|dishes|bins|recycling|cook|cook dinner|meal prep|garden|plants|water plants|repair|fix|sheets|change bed|rent|bills|bathroom|kitchen|fridge|declutter',
  social: 'party|birthday|drinks|pub|brunch|coffee with|lunch with|dinner with|meet|meet up|catch up|call|facetime|text|friends|family|visit|wedding|gig|concert|cinema|film night|game night|date night|hang out',
};
const tokens = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export function categorise(title) {
  const words = tokens(title);
  let best = 'other', top = 0;
  for (const cat of CATS.slice(0, 6)) {
    let score = 0;
    for (const phrase of WORDS[cat].split('|')) {
      const p = phrase.split(' ');
      const hit = p.length === 1
        ? words.some((w) => w === p[0] || w === p[0] + 's' || w === p[0] + 'es')
        : words.some((_, i) => p.every((x, j) => words[i + j] === x));
      if (hit) score += p.length;
    }
    if (score > top) { best = cat; top = score; }
  }
  return best;
}

// ---- A day's order ----
export const isTimed = (t) => t.start != null;
export const isDone = (t) => t.doneAt != null;
export const effDur = (t) => Math.max(t.dur ?? 15, 1);
export const endOf = (t) => Math.min(t.start + effDur(t), 1440);
export const timed = (list) => list.filter(isTimed).sort((a, b) => a.start - b.start || a.createdAt - b.createdAt);
export function ordered(list, autoSort) {
  const all = autoSort
    ? timed(list).concat(list.filter((t) => !isTimed(t)).sort((a, b) => (b.urgent - a.urgent) || a.createdAt - b.createdAt))
    : list.slice().sort((a, b) => a.sort - b.sort || a.createdAt - b.createdAt);
  return all.filter((t) => !isDone(t)).concat(all.filter(isDone)); // finished ones sink
}
export const running = (list, minute) => {
  const on = timed(list).filter((t) => t.start <= minute && minute < endOf(t));
  return on.filter((t) => !isDone(t)).pop() || on.pop() || null;
};
export const nextTimed = (list, minute) => timed(list).find((t) => !isDone(t) && t.start > minute) || null;
export const leftovers = (tasks, now) => tasks.filter((t) => !isDone(t) && t.day < now).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.createdAt - b.createdAt));
export function beltRange(list, live) {
  const t = timed(list);
  const first = t.length ? t[0].start : 420, last = t.length ? Math.max(...t.map(endOf)) : 1380;
  const low = Math.max(0, Math.min(420, Math.floor(first / 60) * 60, Math.floor(live / 60) * 60));
  const high = Math.min(1440, Math.max(1380, Math.ceil(last / 60) * 60, Math.ceil(live / 60) * 60));
  return [low, high];
}
export function waveBars(list, [lo, hi], count = 48) {
  const step = (hi - lo) / count;
  return Array.from({ length: count }, (_, i) => {
    const mid = lo + (i + 0.5) * step;
    let h = 7 + 5 * Math.abs(Math.sin(i * 1.7)) + 3 * Math.abs(Math.sin(i * 0.41));
    let inside = null;
    for (const t of list) {
      if (!isTimed(t)) continue;
      const a = t.start, b = endOf(t);
      if (mid >= a && mid < b) { inside = t; h += 24 + 8 * Math.sin(((mid - a) / (b - a)) * Math.PI); }
      else { const d = Math.min(Math.abs(mid - a), Math.abs(mid - b)); if (d < 36) h += ((36 - d) / 60) * 16; }
    }
    return { h: Math.round(Math.min(44, h)), mid, done: !!inside && isDone(inside), cat: inside ? inside.cat : null };
  });
}
export function stepDuration(m, steps) {
  const next = (m ?? (steps > 0 ? 0 : 15)) + steps * 15;
  return next < 15 ? null : Math.min(next, 720);
}

// ---- Notice days ----
export function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return key(y, Math.floor(n / 31), (n % 31) + 1);
}
export const BUILT_IN = [
  { id: 'new-years-day', title: 'New Year’s Day', rule: 'every year', on: (y) => key(y, 1, 1) },
  { id: 'mothers-day-uk', title: 'Mother’s Day', rule: 'UK · 3 weeks before Easter', on: (y) => addDays(easter(y), -21) },
  { id: 'easter-sunday', title: 'Easter Sunday', rule: 'moves each year', on: easter },
  { id: 'fathers-day-uk', title: 'Father’s Day', rule: 'UK · 3rd Sunday of June', on: (y) => { const f = key(y, 6, 1); return addDays(f, ((7 - weekday(f)) % 7) + 14); } },
  { id: 'halloween', title: 'Halloween', rule: 'every year', on: (y) => key(y, 10, 31) },
  { id: 'christmas-day', title: 'Christmas Day', rule: 'every year', on: (y) => key(y, 12, 25) },
  { id: 'new-years-eve', title: 'New Year’s Eve', rule: 'every year', on: (y) => key(y, 12, 31) },
];
/** `custom` = [{id,title,date,yearly}], `off` = {id:true}. */
export const allNotices = (custom) => BUILT_IN.concat(custom.map((c) => ({
  id: c.id, title: c.title, custom: true, rule: c.yearly ? 'every year' : 'once',
  on: (y) => { const [cy, m, d] = parts(c.date); return c.yearly ? key(y, m, Math.min(d, daysInMonth(y, m))) : cy === y ? c.date : null; },
})));
export function upcoming(rules, from, days = 366) {
  const end = addDays(from, days), out = [];
  for (let y = parts(from)[0]; y <= parts(end)[0]; y++) for (const r of rules) {
    const d = r.on(y);
    if (d && d >= from && d <= end) out.push({ id: r.id, title: r.title, day: d });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.title.localeCompare(b.title)));
}
export function noticeDetail(rule, now) {
  const next = upcoming([rule], now)[0];
  if (!next) return `${rule.rule} · passed`;
  const n = daysBetween(now, next.day);
  return `${mediumDate(next.day)} · ${rule.rule} · ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}`;
}
export const itIs = (list) => `It’s ${list.map((n) => n.title).join(' · ')}`;

// ---- Reminders ----
export function urgentFire(t, s, now) {
  if (!t.urgent || isDone(t)) return null;
  if (t.start == null) { const f = at(t.day, s.untimedMinute); return f > now ? f : null; }
  const start = at(t.day, t.start), lead = new Date(start - s.leadMinutes * 60000);
  return lead > now ? lead : start > now ? start : null;
}
export function briefText(list, notices) {
  const title = notices.length ? itIs(notices) : 'Good morning';
  const open = list.filter((t) => !isDone(t));
  if (!open.length) return { title, body: 'Nothing planned yet. Open Daily Flow to shape the day.' };
  const bits = [open.length === 1 ? '1 task today' : `${open.length} tasks today`];
  const first = timed(open)[0], urgent = open.filter((t) => t.urgent).length;
  if (first) bits.push(`first up ${first.title} at ${clock(first.start)}`);
  if (urgent) bits.push(`${urgent} urgent`);
  return { title, body: bits.join(' · ') };
}
/** Everything that should buzz in the next week, soonest first. */
export function plan({ tasks, rules, settings: s, snoozes, now }) {
  const out = [], t0 = today(now);
  if (s.brief) for (let i = 0; i < 7; i++) {
    const day = addDays(t0, i), fire = at(day, s.briefMinute);
    if (fire <= now) continue;
    const carried = i === 0 && !s.triage ? leftovers(tasks, t0) : [];
    out.push({ id: `brief.${day}`, at: +fire, task: null, ...briefText(tasks.filter((t) => t.day === day).concat(carried), s.notices ? upcoming(rules, day, 0) : []) });
  }
  for (const t of tasks) {
    if (!t.urgent || isDone(t) || t.day < t0) continue;
    const until = snoozes[t.id];
    const due = t.start == null ? 'due today' : `starts at ${clock(t.start)}`;
    if (until > now) { out.push({ id: `snooze.${t.id}`, at: until, task: t.id, title: t.title, body: `Snoozed · ${due}` }); continue; }
    const fire = urgentFire(t, s, now);
    if (!fire) continue;
    const away = t.start == null ? null : Math.round((at(t.day, t.start) - fire) / 60000);
    out.push({ id: `urgent.${t.id}`, at: +fire, task: t.id, title: t.title,
      body: away == null ? 'Urgent · due today' : away <= 0 ? `Urgent · starting now, ${clock(t.start)}` : `Urgent · starts at ${clock(t.start)}, in ${away} min` });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 60);
}
