import * as C from './core.js';
import * as Push from './push.js';
import { mount } from './bind.js';
import { createWatch, GEARS } from './watch.js';

// ---- Storage: one record, on this device only ----
const KEY = 'dailyflow.v1';
const DEFAULTS = { theme: 'dark', layout: 'day', cats: 'simple', prog: 'wave', notices: true, brief: true, briefMinute: 480, triage: true, leadMinutes: 30, untimedMinute: 540, autoSort: true, sound: true };
let tempStore = false;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Push.b64(crypto.getRandomValues(new Uint8Array(16))));
const num = (v, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null);
/** Accepts only what the app understands, so a damaged or foreign backup can't break it. */
function clean(raw) {
  const o = raw && typeof raw === 'object' ? raw : {}, list = (v) => (Array.isArray(v) ? v : []), s = { ...DEFAULTS };
  for (const k in DEFAULTS) if (typeof (o.settings || {})[k] === typeof DEFAULTS[k]) s[k] = o.settings[k];
  const one = (k, ok) => { if (!ok.includes(s[k])) s[k] = DEFAULTS[k]; };
  one('theme', ['dark', 'light']); one('layout', ['day', 'list', 'watch']); one('cats', ['simple', 'sorted']); one('prog', ['wave', 'ring', 'bar', 'number']); one('leadMinutes', [15, 30, 60]);
  for (const k of ['briefMinute', 'untimedMinute']) s[k] = num(s[k], 0, 1439) ?? DEFAULTS[k];
  return {
    tasks: list(o.tasks).filter((t) => t && typeof t.title === 'string' && t.title.trim() && C.isDay(t.day)).map((t, i) => ({
      id: String(t.id || uid()), title: t.title.trim().slice(0, 200), day: t.day, start: num(t.start, 0, 1439), dur: num(t.dur, 1, 1440),
      cat: C.CATS.includes(t.cat) ? t.cat : C.categorise(t.title), urgent: t.urgent === true, doneAt: num(t.doneAt, 1, 8e15), createdAt: num(t.createdAt, 0, 8e15) ?? i, sort: num(t.sort, 0, 1e9) ?? i })),
    custom: list(o.custom).filter((n) => n && typeof n.title === 'string' && n.title.trim() && C.isDay(n.date)).map((n) => ({ id: String(n.id || uid()), title: n.title.trim().slice(0, 80), date: n.date, yearly: n.yearly !== false })),
    off: Object.fromEntries(Object.keys(o.off || {}).filter((k) => o.off[k] === true).map((k) => [k, true])),
    snoozes: Object.fromEntries(Object.entries(o.snoozes || {}).filter(([, v]) => Number.isFinite(v))),
    settings: s,
  };
}
const load = () => { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return clean(null); } };
const pref = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('dailyflow.' + k)); if (v === null) localStorage.removeItem('dailyflow.' + k); else localStorage.setItem('dailyflow.' + k, JSON.stringify(v)); } catch { /* private mode */ } return null; };
let db = load();
let server = pref('push'); // { url, token }: this device only, never in a backup
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); tempStore = false; } catch { tempStore = true; }
  queueSync(); render();
}

// ---- Screen state ----
const blank = () => ({ title: '', cat: null, day: 0, date: '', time: 'none', custom: '', dur: null, urgent: false });
const ui = {
  today: C.today(), head: { mode: 'live' }, preview: 'none', sheet: null, act: null, rem: null, sel: null, pop: null,
  toast: '', toastOn: false, d: blank(), nTitle: '', nDate: '', nYearly: true, url: server ? server.url : '', busy: false,
  hideInstall: !!pref('installHidden'), seen: pref('seen') || {},
};
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const HEX = { uni: '#5B8CFF', health: '#1FC7A6', career: '#FF8A4C', errands: '#F2B33D', home: '#A77BFF', social: '#FF6FA8', other: '#8A94A6' };
const PPM = 110 / 60, SPEED = 66;

const rules = () => C.allNotices(db.custom).filter((r) => !db.off[r.id]);
const onDay = (day) => db.tasks.filter((t) => t.day === day);
const find = (id) => db.tasks.find((t) => t.id === id);
const nextSort = (day) => Math.max(-1, ...onDay(day).map((t) => t.sort)) + 1;
const move = (t, day) => { t.sort = nextSort(day); t.day = day; };

let toastT = 0;
function say(text) { ui.toast = text; ui.toastOn = true; clearTimeout(toastT); toastT = setTimeout(() => { ui.toastOn = false; render(); }, 2600); render(); }

let audio;
function click() {
  if (!db.settings.sound) return;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    o.frequency.setValueAtTime(1900, t); o.frequency.exponentialRampToValueAtTime(620, t + 0.04);
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.08);
  } catch { /* no sound available */ }
}

// ---- Task actions ----
function tick(id) {
  const t = find(id); if (!t) return;
  t.doneAt = C.isDone(t) ? null : Date.now();
  ui.pop = t.doneAt ? id : null;
  if (t.doneAt) { delete db.snoozes[id]; click(); }
  save();
}
function flag(id) {
  const t = find(id); if (!t) return;
  t.urgent = !t.urgent; if (!t.urgent) delete db.snoozes[id];
  save();
  if (!t.urgent) return say('No longer urgent');
  const fire = C.urgentFire(t, db.settings, new Date());
  const where = server ? '' : ' · set up reminders in Settings to get it when the app is closed';
  say(!fire ? 'Urgent · its reminder time has passed' : t.start != null ? `Urgent · reminder ${db.settings.leadMinutes} minutes before${where}` : `Urgent · reminder at ${C.clock(db.settings.untimedMinute)}${where}`);
}
const remove = (id) => { db.tasks = db.tasks.filter((t) => t.id !== id); delete db.snoozes[id]; };
function triage(id, how) {
  const t = find(id); if (!t) return;
  if (how === 'bin') remove(id); else move(t, how === 'keep' ? ui.today : C.addDays(ui.today, 1));
  save();
}
function addTask(e) {
  e.preventDefault();
  const d = ui.d, title = d.title.trim(); if (!title) return;
  const day = d.day === -1 ? d.date : C.addDays(ui.today, d.day), start = draftStart(), cat = d.cat || C.categorise(title);
  db.tasks.push({ id: uid(), title, day, start, dur: d.dur, cat, urgent: d.urgent, doneAt: null, createdAt: Date.now(), sort: nextSort(day) });
  document.activeElement?.blur();
  ui.sheet = null; ui.d = blank(); save();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  say([`Added to ${C.dayWord(day, ui.today)}`, start != null ? C.span({ start, dur: d.dur }) : d.dur ? C.duration(d.dur) : null, C.CAT_TITLE[cat]].filter(Boolean).join(' · '));
}
const draftStart = () => { const d = ui.d; if (d.time === 'none') return null; if (d.time !== 'custom') return Number(d.time); const [h, m] = d.custom.split(':').map(Number); return h * 60 + m; };

// ---- Playhead: live, held at a minute, or playing the day forward ----
const live = () => C.minuteOf();
function range() { return C.beltRange(onDay(ui.today), live()); }
function minuteNow([lo, hi]) {
  const h = ui.head, raw = h.mode === 'live' ? live() : h.mode === 'held' ? h.at : h.from + ((performance.now() - h.since) / 1000) * SPEED;
  return Math.min(hi, Math.max(lo, raw));
}
const hold = (at) => { const [lo, hi] = range(); ui.head = { mode: 'held', at: Math.min(hi, Math.max(lo, at)) }; render(); };
function playPause() {
  const r = range(), m = minuteNow(r);
  if (ui.head.mode === 'playing') ui.head = { mode: 'held', at: m };
  else { ui.head = { mode: 'playing', from: m >= r[1] - 1 ? r[0] : m, since: performance.now() }; requestAnimationFrame(frame); }
  render();
}
function frame() {
  if (ui.head.mode !== 'playing') return;
  const r = range();
  if (minuteNow(r) >= r[1]) ui.head = { mode: 'held', at: r[1] };
  render(); requestAnimationFrame(frame);
}
let drag = null;
const beltDown = (e) => { if (e.isPrimary && !e.target.closest('button')) drag = { x: e.clientX, m: minuteNow(range()), id: e.pointerId }; };
const beltMove = (e) => { if (!drag || e.pointerId !== drag.id) return; const dx = e.clientX - drag.x; if (!drag.on && Math.abs(dx) < 4) return; if (!drag.on) { drag.on = true; e.currentTarget.setPointerCapture(e.pointerId); } hold(drag.m - dx / PPM); };
const beltUp = () => { drag = null; };

// ---- Hold a row for its menu ----
let press = null;
const openAct = (id) => { ui.act = id; ui.sheet = 'act'; render(); };
const rowDown = (id) => (e) => { if (e.target.closest('button')) return; clearTimeout(press?.t); press = { x: e.clientX, y: e.clientY, t: setTimeout(() => openAct(id), 480) }; };
const rowMove = (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) rowUp(); };
const rowUp = () => { clearTimeout(press?.t); press = null; };

// ---- Reminders ----
let syncT = 0, lastPlan = null;
const planNow = () => C.plan({ tasks: db.tasks, rules: rules(), settings: db.settings, snoozes: db.snoozes, now: new Date() }).map(({ id, at, task, title, body }) => ({ id, at, task, title, body: body.slice(0, 300) }));
function queueSync(wait = 1200) { if (server) { clearTimeout(syncT); syncT = setTimeout(sync, wait); } }
async function sync(extra, keepalive) {
  clearTimeout(syncT); syncT = 0;
  if (!server) return;
  const items = planNow(), stamp = JSON.stringify(items);
  if (!extra && stamp === lastPlan) return;
  try { const r = await Push.send(server, extra ? items.concat(extra) : items, keepalive); lastPlan = stamp; ui.pushBad = r.error || null; }
  catch (e) { ui.pushBad = e.message; if (extra) throw e; }
  render();
}
async function connectPush() {
  const url = Push.cleanUrl(ui.url);
  if (!url) return say('Paste the whole server address first');
  ui.busy = true; render();
  try { server = await Push.connect(url); pref('push', server); ui.url = url; lastPlan = null; await sync(testItem()); say('Reminders are on · a test is on its way'); }
  catch (e) { say(e.message === 'denied' ? 'Notifications are blocked · allow them in iPhone Settings → Notifications' : 'Couldn’t reach that server · check the address and try again'); }
  ui.busy = false; render();
}
const testItem = () => ({ id: 'test', at: Date.now(), task: null, title: 'Reminders are working', body: 'Daily Flow can reach you when it’s closed.' });
async function testPush() { try { await sync(testItem()); say('Test sent · it should arrive in a few seconds'); } catch { say('Couldn’t send the test · check your connection'); } }
async function stopPush() { const old = server; server = null; pref('push', null); lastPlan = null; ui.pushBad = null; render(); await Push.disconnect(old).catch(() => {}); say('Reminders are off'); }

const openReminder = (id) => { const t = find(id); if (t && !C.isDone(t)) { ui.rem = id; ui.sheet = 'rem'; render(); } };
const seenKey = (t) => `${t.id}@${t.day}@${t.start}`;
const markSeen = (t) => { const keep = new Set(db.tasks.map(seenKey)); ui.seen = Object.fromEntries(Object.entries(ui.seen).filter(([k]) => keep.has(k))); ui.seen[seenKey(t)] = true; pref('seen', ui.seen); };
/** While the app is open, a due urgent task brings up the same three choices. */
function checkDue() {
  if (ui.sheet || document.hidden) return;
  const now = Date.now();
  const due = onDay(ui.today).find((t) => {
    if (!t.urgent || C.isDone(t)) return false;
    const until = db.snoozes[t.id];
    if (until) return until <= now && now - until < 30 * 60000;
    const at = t.start == null ? +C.at(t.day, db.settings.untimedMinute) : +C.at(t.day, t.start) - db.settings.leadMinutes * 60000;
    return at <= now && now - at < 30 * 60000 && t.createdAt < at && !ui.seen[seenKey(t)];
  });
  if (due) openReminder(due.id);
}
const remEnd = (work) => () => { const t = find(ui.rem); ui.sheet = null; if (t) { markSeen(t); delete db.snoozes[t.id]; work?.(t); } save(); };

// ---- Backup ----
async function backup() {
  const name = `Daily Flow backup ${ui.today}.json`, file = new File([JSON.stringify({ app: 'daily-flow', version: 1, ...db }, null, 1)], name, { type: 'application/json' });
  if (iPhone && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* cancelled */ } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function restore(e) {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const raw = JSON.parse(await f.text());
    if (raw.app !== 'daily-flow' || !Array.isArray(raw.tasks)) throw 0;
    const next = clean(raw);
    if (!confirm(`Replace everything here with this copy (${next.tasks.length} tasks, ${next.custom.length} of your own notice days)?`)) return;
    db = next; save(); say('Restored');
  } catch { say('That file isn’t a Daily Flow backup'); }
}

// ---- What the page shows ----
const set = (k, v) => () => { db.settings[k] = v; if (k === 'theme') paintTheme(); save(); };
const opt = (label, on, pick, extra = {}) => ({ v: label, label, on, pick, cls: on ? 'sel1' : '', ...extra });
const close = () => { document.activeElement?.blur(); ui.sheet = null; render(); };
const open = (name) => () => { ui.sheet = name; render(); };
const flip = (k, title, sub) => ({ title, sub, sw: true, on: db.settings[k], flip: set(k, !db.settings[k]) });
const TK = (t) => (C.isDone(t) ? 'on' : '') + (ui.pop === t.id && C.isDone(t) ? ' pop' : '');
function greeting() { const h = new Date().getHours(); return h < 12 ? 'Good morning.' : h < 18 ? 'Good afternoon.' : 'Good evening.'; }

function pushView() {
  const base = { url: ui.url, onUrl: (e) => { ui.url = e.target.value; render(); }, go: connectPush, test: testPush, off: stopPush, busy: ui.busy, label: ui.busy ? 'Connecting…' : 'Turn on reminders' };
  if (server && Push.supported() && Notification.permission === 'denied') return { ...base, on: true, title: 'Notifications are blocked', text: 'Allow them in iPhone Settings → Notifications → Daily Flow.' };
  if (server) return { ...base, on: true, title: ui.pushBad ? 'Reminders need attention' : 'Reminders are on', text: ui.pushBad ? 'The last update didn’t reach the server. It tries again whenever you open the app or change a task. If this stays, turn reminders off and on.' : 'Your morning brief and urgent tasks arrive even when the app is closed. Open the app at least once a week to keep them topped up.' };
  if (iPhone && !standalone) return { ...base, title: 'Reminders when the app is closed', text: 'Add Daily Flow to your Home Screen first, then open it from there and come back here.' };
  if (!Push.supported()) return { ...base, title: 'Reminders when the app is closed', text: 'This browser can’t show notifications. On iPhone you need iOS 16.4 or later.' };
  return { ...base, form: true, can: true, title: 'Reminders when the app is closed', text: 'Paste your reminder server’s address. It only receives times and scrambled text, never your task names.' };
}

function view() {
  const s = db.settings, day = ui.today, dark = s.theme === 'dark', sorted = s.cats === 'sorted';
  const list = C.ordered(onDay(day), s.autoSort), done = list.filter(C.isDone).length, total = list.length;
  const r = C.beltRange(list, live()), m = minuteNow(r), run = C.running(list, m), next = run ? null : C.nextTimed(list, m);
  const left = s.triage ? C.leftovers(db.tasks, day) : [];
  const active = rules(), coming = C.upcoming(active, C.addDays(day, 1));
  const pv = ui.preview === 'next' ? coming[0] : ui.preview === 'after' ? coming[1] : null;
  const notes = pv ? [pv] : C.upcoming(active, day, 0);
  const mid = dark ? '#4A4F5E' : '#A9B0BB', dim = dark ? '#1E2229' : '#D5DAE0', acc = 'var(--accent)';
  const openT = list.filter((t) => !C.isDone(t)), first = C.timed(openT)[0] || openT[0], pct = total ? Math.round((done / total) * 100) : 0;
  const later = db.tasks.filter((t) => t.day > day && !C.isDone(t)).length;
  const cog = list.slice(0, 8), sel = cog.find((t) => t.id === ui.sel) || cog[0], si = cog.indexOf(sel);
  const act = find(ui.act), rem = find(ui.rem), d = ui.d, cat = d.cat || C.categorise(d.title), ds = draftStart();
  const tick1 = (t) => ({ id: t.id, title: t.title, done: C.isDone(t), tk: TK(t), tick: () => tick(t.id) });
  const dDay = d.day === -1 ? d.date : C.addDays(day, d.day);
  const cls = (k) => (ui.sheet === k ? 'open' : '');
  const seg = (k, label, items) => ({ k, label, items });
  const pick = (k, pairs) => pairs.map(([v, l]) => opt(l, s[k] === v, set(k, v)));
  const times = (k, base) => [...new Set(base.concat(s[k]))].sort((a, b) => a - b).map((v) => opt(C.clock(v), s[k] === v, set(k, v)));
  return {
    sheetOpen: !!ui.sheet, dateLine: C.longDate(pv ? pv.day : day), tempStore,
    showInstall: iPhone && !standalone && !ui.hideInstall, hideInstall: () => { ui.hideInstall = true; pref('installHidden', true); render(); },
    showNotice: s.notices && notes.length > 0, noticeTitle: notes.length ? C.itIs(notes) : '',
    showLeft: left.length > 0 && !pv, leftN: left.length, leftTitle: left.every((t) => C.daysBetween(t.day, day) === 1) ? 'Left over from yesterday' : 'Left over from before',
    openTriage: open('tri'), openView: open('view'), openSettings: open('set'), openAdd: () => { ui.sheet = 'add'; render(); document.getElementById('at-name').focus({ preventScroll: true }); }, close,
    progWave: s.prog === 'wave', progBar: s.prog === 'bar', progRing: s.prog === 'ring', progNum: s.prog === 'number',
    done, total, left: total - done, pct, ringOff: (263.9 * (1 - (total ? done / total : 0))).toFixed(1), ringOn: done ? 1 : 0,
    nextLine: !total ? 'Nothing planned' : !first ? 'All done' : first.title + (first.start != null ? ` · ${C.clock(first.start)}` : ''),
    wave: s.prog !== 'wave' ? [] : C.waveBars(list, r).map((w) => ({ h: w.h, c: w.done ? (sorted ? HEX[w.cat] : acc) : w.mid <= m ? mid : dim })),
    isDay: s.layout === 'day', isWatch: s.layout === 'watch',
    clock: C.clock(m), minute: Math.round(m), lo: r[0], hi: r[1],
    run: run && { ...tick1(run) },
    nowT: run ? run.title : next ? `Free until ${C.clock(next.start)}` : C.timed(list).length ? 'Free for the evening' : 'A free day',
    nowSub: run ? `Now · ${C.span(run)}${C.isDone(run) ? ' · done' : ''}` : next ? `Next: ${next.title} · ${C.span(next)}` : 'Nothing else timed today',
    notLive: ui.head.mode !== 'live', goLive: () => { ui.head = { mode: 'live' }; render(); },
    playLabel: ui.head.mode === 'playing' ? 'Pause' : 'Play the day', playIcon: ui.head.mode === 'playing' ? 'M8 6V18M16 6V18' : 'M8 5L19 12L8 19Z',
    play: playPause, scrub: (e) => hold(Number(e.target.value)), beltDown, beltMove, beltUp,
    trackX: (beltW / 2 - (m - r[0]) * PPM).toFixed(1), trackW: Math.round((r[1] - r[0]) * PPM), trackO: ((m - r[0]) * PPM).toFixed(1),
    ticks: Array.from({ length: (r[1] - r[0]) / 60 + 1 }, (_, i) => ({ x: i * 110, l: C.clock(r[0] + i * 60) })),
    blocks: C.timed(list).map((t) => { const on = run && run.id === t.id, fin = C.isDone(t);
      return { ...tick1(t), span: C.span(t), x: Math.round((t.start - r[0]) * PPM) + 3, w: Math.max(96, Math.round(C.effDur(t) * PPM) - 6), cls: (on ? 'now ' : '') + (fin ? 'done' : ''), bd: t.urgent && !fin ? 'var(--urg)' : on ? 'transparent' : sorted ? HEX[t.cat] : 'var(--blockbd)' }; }),
    hasAny: list.some((t) => t.start == null),
    anytime: list.filter((t) => t.start == null).map((t) => ({ ...tick1(t), cls: (C.isDone(t) ? 'done' : '') + (t.urgent && !C.isDone(t) ? ' hot' : '') })),
    selHead: sel ? `GEAR ${si + 1} · ${GEARS[si].toUpperCase()}` : 'NO GEARS YET', selTitle: sel ? sel.title : 'Add a task to fill the movement',
    selSub: sel ? C.span(sel) + (C.isDone(sel) ? ' · done' : sel.urgent ? ' · urgent' : '') + (sorted ? ` · ${C.CAT_TITLE[sel.cat]}` : '') : '',
    gearNote: total > 8 ? ', up to eight at a time' : '',
    legend: cog.map((t, i) => ({ id: t.id, n: i + 1, title: t.title, on: t === sel, cls: (t === sel ? 'on ' : '') + (C.isDone(t) ? 'done' : t.urgent ? 'hot' : ''), pick: () => { ui.sel = t.id; render(); } })),
    empty: !total, laterLine: later ? `+ ${later} waiting for later days · ${later === 1 ? 'it’ll' : 'they’ll'} appear on the day` : 'Tap + to add for today or any future day',
    rows: list.map((t) => ({ ...tick1(t), hot: t.urgent && !C.isDone(t), urgent: t.urgent, cat: sorted ? C.CAT_TITLE[t.cat] : '', catCol: HEX[t.cat], span: C.span(t),
      cls: (C.isDone(t) ? 'done' : '') + (t.urgent && !C.isDone(t) ? ' hot' : ''), flag: () => flag(t.id), down: rowDown(t.id), move: rowMove, up: rowUp, menu: (e) => { e.preventDefault(); rowUp(); openAct(t.id); } })),
    triCls: cls('tri'), actCls: cls('act'), remCls: cls('rem'), viewCls: cls('view'), addCls: cls('add'), setCls: cls('set'),
    greeting: greeting(), triDone: !left.length,
    triSub: left.length ? `${left.length === 1 ? '1 thing' : `${left.length} things`} didn’t get done. What should happen to ${left.length === 1 ? 'it' : 'them'}?` : 'Your leftovers are sorted.',
    leftovers: left.map((t) => ({ id: t.id, title: t.title, from: C.fromLabel(t.day, day) + (sorted ? ` · ${C.CAT_TITLE[t.cat]}` : ''), keep: () => triage(t.id, 'keep'), tmr: () => triage(t.id, 'tmr'), bin: () => triage(t.id, 'bin') })),
    actTitle: act ? act.title : '', actSub: act ? C.span(act) : '',
    actTomorrow: () => { if (act) { move(act, C.addDays(day, 1)); delete db.snoozes[act.id]; ui.sheet = null; save(); say('Moved to tomorrow'); } },
    actDelete: () => { if (act) { remove(act.id); ui.sheet = null; save(); say('Deleted'); } },
    remTitle: rem ? rem.title : '', remSub: rem ? (rem.start == null ? 'Due today' : `${C.span(rem)}`) : '',
    remClose: remEnd(), remDone: remEnd((t) => { t.doneAt = Date.now(); ui.pop = t.id; click(); }),
    remSnooze: remEnd((t) => { db.snoozes[t.id] = Date.now() + 30 * 60000; say('Snoozed for 30 minutes'); }), remTomorrow: remEnd((t) => { move(t, C.addDays(day, 1)); say('Moved to tomorrow'); }),
    groups: [
      seg('l', 'Layout', pick('layout', [['day', 'Play the day'], ['list', 'List'], ['watch', 'Watch']])),
      seg('c', 'Categories', pick('cats', [['simple', 'Simple'], ['sorted', 'Sorted']])),
      seg('t', 'Theme', pick('theme', [['dark', 'Dark'], ['light', 'Light']])),
      seg('p', 'Progress', pick('prog', [['wave', 'Wave'], ['ring', 'Ring'], ['bar', 'Bar'], ['number', 'Number']])),
      seg('n', 'Notices', pick('notices', [[true, 'On'], [false, 'Off']])),
      seg('v', 'Preview a notice day', [['none', 'Normal'], ['next', `Next: ${coming[0]?.title || 'none'}`], ['after', `After: ${coming[1]?.title || 'none'}`]].map(([v, l]) => opt(l, ui.preview === v, () => { ui.preview = v; render(); }, { v }))),
    ],
    addGo: addTask,
    d: {
      title: d.title, onTitle: (e) => { d.title = e.target.value; render(); }, cat: C.CAT_TITLE[cat], catCol: HEX[cat], catNote: d.cat ? 'set by you' : d.title.trim() ? 'auto · tap to change' : 'type to see',
      cycle: () => { d.cat = C.CATS[(C.CATS.indexOf(cat) + 1) % C.CATS.length]; render(); },
      days: Array.from({ length: 7 }, (_, i) => opt(i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : C.chipDate(C.addDays(day, i)), d.day === i, () => { d.day = i; d.date = ''; render(); })),
      min: day, date: d.date, otherCls: d.day === -1 ? 'sel1' : '', onDate: (e) => { const v = e.target.value; d.date = v >= day ? v : ''; d.day = d.date ? -1 : 0; render(); },
      times: [['none', 'Any time'], ['540', '09:00'], ['780', '13:00'], ['1080', '18:00']].map(([v, l]) => opt(l, d.time === v, () => { d.time = v; d.custom = ''; render(); })),
      time: d.custom, customCls: d.time === 'custom' ? 'sel1' : '', onTime: (e) => { d.custom = e.target.value; d.time = d.custom ? 'custom' : 'none'; render(); },
      durs: [null, 15, 30, 45, 60, 90, 120, 180].map((v) => opt(v ? C.duration(v) : 'None', d.dur === v, () => { d.dur = v; render(); })),
      durLabel: d.dur ? C.duration(d.dur) : '—', less: () => { d.dur = C.stepDuration(d.dur, -1); render(); }, more: () => { d.dur = C.stepDuration(d.dur, 1); render(); },
      ends: !d.dur ? 'optional' : ds == null ? 'pick a time to block it out' : `ends ${C.clock((ds + d.dur) % 1440)}`,
      urgent: d.urgent, urgCls: d.urgent ? 'hot' : '', flip: () => { d.urgent = !d.urgent; render(); },
      bad: !d.title.trim(), go: d.title.trim() ? `Add to ${C.dayWord(dDay, day)}` : 'Type a task first',
    },
    p: pushView(),
    setGroups: [
      { title: 'MORNINGS', items: [{ ...flip('brief', 'Morning brief', 'A gentle notification with your day ahead'), choices: s.brief && times('briefMinute', [420, 450, 480, 510]) }, flip('triage', 'Sort leftovers', 'Each morning: keep, push back or bin unfinished tasks. Off moves them to today.')] },
      { title: 'URGENT TASKS', items: [{ title: 'Before a timed urgent task', sub: 'How early to notify you', plain: true, choices: [[15, '15m'], [30, '30m'], [60, '1h']].map(([v, l]) => opt(l, s.leadMinutes === v, set('leadMinutes', v))) }, { title: 'Urgent tasks with no time', sub: 'When to nudge you', plain: true, choices: times('untimedMinute', [540, 720, 900, 1080]) }] },
      { title: 'SORTING AND SOUND', items: [flip('autoSort', 'Auto-sort my day', 'Orders tasks by time, urgent first. Off keeps the order you added them.'), flip('sound', 'Tick sound', 'A soft click when you tick something off')] },
    ],
    nAll: s.notices, nFlip: set('notices', !s.notices),
    notices: C.allNotices(db.custom).map((n) => ({ id: n.id, title: n.title, detail: C.noticeDetail(n, day), custom: !!n.custom, on: !db.off[n.id], cls: s.notices ? '' : 'dim',
      flip: () => { if (db.off[n.id]) delete db.off[n.id]; else db.off[n.id] = true; save(); }, remove: () => { db.custom = db.custom.filter((c) => c.id !== n.id); delete db.off[n.id]; save(); say('Notice removed'); } })),
    nTitle: ui.nTitle, nDate: ui.nDate, nYearly: ui.nYearly, nYCls: ui.nYearly ? 'sel1' : '', nBad: !ui.nTitle.trim() || !C.isDay(ui.nDate),
    nOnTitle: (e) => { ui.nTitle = e.target.value; render(); }, nOnDate: (e) => { ui.nDate = e.target.value; render(); }, nFlipYear: () => { ui.nYearly = !ui.nYearly; render(); },
    nAdd: (e) => { e.preventDefault(); const title = ui.nTitle.trim(); if (!title || !C.isDay(ui.nDate)) return; db.custom.push({ id: uid(), title, date: ui.nDate, yearly: ui.nYearly }); ui.nTitle = ''; ui.nDate = ''; document.activeElement?.blur(); save(); say(`Notice added · ${title}`); },
    backup, restore, privacy: server ? 'Your tasks stay on this phone. The reminder server only gets times and scrambled text.' : 'Everything stays on your phone. Nothing is uploaded.',
    toast: ui.toast, toastCls: ui.toastOn ? 'show' : '',
    watch: { dark, hour: m / 60, tasks: cog.map((t) => ({ t: t.title, h: t.start == null ? null : t.start / 60, dur: C.effDur(t) / 60, done: C.isDone(t), urgent: t.urgent, cat: t.cat })), done, total },
  };
}

// ---- Drawing ----
const root = document.getElementById('app'), update = mount(document.getElementById('ui'), root);
let beltW = Math.min(innerWidth, 480), queued = false, now = null, watch = null;
function render() { if (!queued) { queued = true; queueMicrotask(paint); } }
function paint() {
  queued = false; now = view(); update(now);
  const host = document.getElementById('watch');
  if (host && !host.firstChild) {
    host.parentNode.style.setProperty('--ws', host.parentNode.clientWidth / 360);
    watch?.run(false);
    watch = createWatch(host, () => ({ ...now.watch, hour: minuteNow(range()) / 60, pick: (i) => { const l = now.legend[i]; if (l) l.pick(); } }));
  }
  if (watch) { watch.run(!!host && !ui.sheet); if (!host) watch = null; }
}
function paintTheme() {
  const t = db.settings.theme; document.documentElement.dataset.theme = t;
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#050608' : '#EEF0F3';
}
function measure() {
  beltW = document.getElementById('belt')?.clientWidth || Math.min(innerWidth, 480);
  const w = document.querySelector('.watch'); if (w) w.style.setProperty('--ws', w.clientWidth / 360);
  const v = visualViewport, gap = v ? innerHeight - v.height - v.offsetTop : 0;
  root.firstElementChild?.classList.toggle('kb', gap > 80);
  root.style.setProperty('--kb', `${Math.round(gap)}px`); root.style.setProperty('--vh', `${Math.round(v ? v.height : innerHeight)}px`);
  render();
}
/** New day, or back from the background: roll over, refresh the clock, top up reminders. */
function wake() {
  const t = C.today();
  if (t !== ui.today) { ui.today = t; ui.head = { mode: 'live' }; ui.preview = 'none'; if (ui.sheet !== 'add' && ui.sheet !== 'set') ui.sheet = null; }
  if (!db.settings.triage) { const l = C.leftovers(db.tasks, t); if (l.length) { l.forEach((x) => move(x, t)); save(); } }
  checkDue(); queueSync(300); render();
}
const fromLink = (task, act) => { if (!task || !find(task)) return; openReminder(task); if (act && ui.sheet === 'rem') { const v = view(); ({ done: v.remDone, snooze: v.remSnooze, tomorrow: v.remTomorrow })[act]?.(); } };

paintTheme(); paint(); measure(); wake();
setInterval(() => { if (!document.hidden) wake(); }, 15000);
document.addEventListener('visibilitychange', () => { if (document.hidden) { watch?.run(false); if (syncT) sync(null, true); } else { wake(); } });
addEventListener('online', () => queueSync(300));
addEventListener('resize', measure); visualViewport?.addEventListener('resize', measure); visualViewport?.addEventListener('scroll', measure);
addEventListener('storage', (e) => { if (e.key === KEY) { db = load(); paintTheme(); render(); } });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.sheet) close(); });
const q = new URLSearchParams(location.search);
if (q.has('task')) { fromLink(q.get('task'), q.get('do')); history.replaceState(null, '', './'); }
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'open') fromLink(e.data.task, e.data.act); });
}
