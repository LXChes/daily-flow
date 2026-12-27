import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as C from '../web/js/core.js';
import { seal, unb64, cleanUrl } from '../web/js/push.js';

const T = (o) => ({ id: 'a', title: 'x', day: '2026-12-27', start: null, dur: null, cat: 'other', urgent: false, doneAt: null, createdAt: 1, sort: 0, ...o });
const S = { brief: true, briefMinute: 480, triage: true, notices: true, leadMinutes: 30, untimedMinute: 540 };

test('days cross months, leap years and clock changes', () => {
  assert.equal(C.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(C.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(C.addDays('2027-03-27', 1), '2027-03-28');
  assert.equal(C.daysBetween('2027-03-27', '2027-03-29'), 2);
  assert.equal(C.longDate('2026-12-27'), 'Sunday 27 December');
  assert.ok(!C.isDay('2027-02-30') && !C.isDay(null) && C.isDay('2028-02-29'));
});
test('notice days', () => {
  assert.equal(C.easter(2027), '2027-03-28'); assert.equal(C.easter(2026), '2026-04-05'); assert.equal(C.easter(2038), '2038-04-25');
  const on = (id, y) => C.BUILT_IN.find((b) => b.id === id).on(y);
  assert.equal(on('mothers-day-uk', 2027), '2027-03-07'); assert.equal(on('fathers-day-uk', 2027), '2027-06-20'); assert.equal(on('fathers-day-uk', 2025), '2025-06-15');
  const rules = C.allNotices([{ id: 'c', title: 'Leap', date: '2028-02-29', yearly: true }, { id: 'o', title: 'Once', date: '2027-01-05', yearly: false }]);
  assert.equal(rules.find((r) => r.id === 'c').on(2027), '2027-02-28');
  assert.deepEqual(C.upcoming(rules, '2026-12-27').slice(0, 3).map((n) => n.title), ['New Year’s Eve', 'New Year’s Day', 'Once']);
  assert.equal(C.noticeDetail(rules.find((r) => r.id === 'o'), '2027-01-06'), 'once · passed');
});
test('categories', () => {
  for (const [t, c] of [['Essay plan', 'uni'], ['Gym, push day', 'health'], ['Take creatine', 'health'], ['Buy bus tickets', 'errands'], ['Cover letter for interview', 'career'], ['Do the laundry', 'home'], ['Call a friend', 'social'], ['zzz', 'other'], ['', 'other']]) assert.equal(C.categorise(t), c, t);
});
test('order, running task and belt range', () => {
  const l = [T({ id: 'late', start: 1200, dur: 60 }), T({ id: 'any', createdAt: 2 }), T({ id: 'hot', urgent: true, createdAt: 3 }), T({ id: 'early', start: 330, dur: 45 }), T({ id: 'fin', start: 400, doneAt: 5 })];
  assert.deepEqual(C.ordered(l, true).map((t) => t.id), ['early', 'late', 'hot', 'any', 'fin']);
  assert.equal(C.running(l, 340).id, 'early'); assert.equal(C.nextTimed(l, 380).id, 'late'); assert.equal(C.running(l, 375), null);
  assert.deepEqual(C.beltRange(l, 700), [300, 1380]); assert.deepEqual(C.beltRange([], 1439), [420, 1440]); assert.deepEqual(C.beltRange([], 0), [0, 1380]);
  assert.ok(C.waveBars(l, [300, 1380]).every((w) => w.h > 0 && w.h <= 44));
  assert.equal(C.stepDuration(null, 1), 15); assert.equal(C.stepDuration(15, -1), null); assert.equal(C.stepDuration(720, 1), 720);
});
test('reminder plan', () => {
  const now = new Date(2026, 11, 27, 9, 45), t = '2026-12-27';
  const tasks = [T({ id: 'a', title: 'Seminar', start: 660, urgent: true }), T({ id: 'b', title: 'Soon', start: 600, urgent: true }), T({ id: 'c', title: 'Form', day: '2026-12-28', urgent: true }), T({ id: 'd', urgent: true, doneAt: 1, start: 900 }), T({ id: 'e', start: 900 }), T({ id: 'f', title: 'Zed', urgent: true, start: 720 })];
  const p = C.plan({ tasks, rules: C.allNotices([]), settings: S, snoozes: { f: +now + 60000 }, now }), by = (id) => p.find((x) => x.id === id);
  assert.equal(by('urgent.a').at, +C.at(t, 630)); assert.match(by('urgent.a').body, /in 30 min/);
  assert.equal(by('urgent.b').at, +C.at(t, 600)); assert.match(by('urgent.b').body, /starting now/);
  assert.equal(by('urgent.c').at, +C.at('2026-12-28', 540)); assert.equal(by('snooze.f').at, +now + 60000);
  assert.ok(!by('urgent.d') && !by('urgent.e') && !by('brief.2026-12-27'));
  assert.equal(by('brief.2026-12-31').title, 'It’s New Year’s Eve'); assert.match(by('brief.2026-12-28').body, /1 task today · 1 urgent/);
  assert.equal(p.filter((x) => x.id.startsWith('brief')).length, 6);
  assert.ok(p.every((x, i) => !i || p[i - 1].at <= x.at));
});
test('phone-side encryption opens with the standard decoder', async () => {
  const require = createRequire(process.env.TOOLS + '/'), ece = require('http_ece'), crypto = require('node:crypto');
  const phone = crypto.createECDH('prime256v1'); phone.generateKeys(); const auth = crypto.randomBytes(16);
  const text = JSON.stringify({ title: 'Essay — 500 words', body: 'Urgent · due today' });
  const box = await seal(phone.getPublicKey('base64url'), auth.toString('base64url'), text);
  assert.equal(ece.decrypt(Buffer.from(unb64(box)), { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') }).toString(), text);
});
test('server address tidy-up', () => {
  assert.equal(cleanUrl(' my.workers.dev/ '), 'https://my.workers.dev'); assert.equal(cleanUrl('http://evil.com'), null); assert.equal(cleanUrl('hello'), null);
});
