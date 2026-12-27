// Daily Flow reminder server. Holds, per device: a push address, times, and text the phone already encrypted.
// It cannot read the text. VAPID keys are made on first use and kept in storage, so there is nothing to configure.
import { DurableObject } from 'cloudflare:workers';

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const MAX_LATE = 6 * 3600e3;

export class Keys extends DurableObject {
  async pair() {
    let k = await this.ctx.storage.get('vapid');
    if (!k) {
      const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      k = { pub: b64(await crypto.subtle.exportKey('raw', p.publicKey)), jwk: await crypto.subtle.exportKey('jwk', p.privateKey) };
      await this.ctx.storage.put('vapid', k);
    }
    return k;
  }
}

export class Device extends DurableObject {
  async plan({ endpoint, items }) {
    await this.ctx.storage.put({ endpoint, items: items.sort((a, b) => a.at - b.at), tries: 0 });
    await this.next(items);
    return { ok: true, waiting: items.length, error: (await this.ctx.storage.get('error')) || null };
  }
  async forget() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); return { ok: true }; }
  next(items, earliest = 0) { return items.length ? this.ctx.storage.setAlarm(Math.max(items[0].at, earliest, Date.now())) : this.ctx.storage.deleteAlarm(); }

  async alarm() {
    const items = (await this.ctx.storage.get('items')) || [], endpoint = await this.ctx.storage.get('endpoint');
    const now = Date.now(), sent = new Set(); let retry = false;
    for (const it of items) {
      if (it.at > now + 500) break;
      if (now - it.at > MAX_LATE) { sent.add(it.body); continue; }
      const status = await this.push(endpoint, it.body);
      if (status === 404 || status === 410) { await this.forget(); return; } // the phone removed the app
      if (status === 429 || status >= 500) { retry = true; break; }
      sent.add(it.body);
      if (status >= 400) await this.ctx.storage.put('error', status); else await this.ctx.storage.delete('error');
    }
    // The phone may have sent a new plan while we were pushing: work from what is stored now.
    const left = ((await this.ctx.storage.get('items')) || []).filter((it) => !sent.has(it.body));
    await this.ctx.storage.put('items', left);
    await this.next(left, retry ? now + 60e3 : 0);
  }
  async push(endpoint, body) {
    const k = await this.env.KEYS.get(this.env.KEYS.idFromName('vapid')).pair();
    const part = (o) => b64(enc.encode(JSON.stringify(o)));
    const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: this.env.SITE })}`;
    const key = await crypto.subtle.importKey('jwk', k.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head)));
    try {
      const r = await fetch(endpoint, { method: 'POST', body: unb64(body), headers: { 'content-type': 'application/octet-stream', 'content-encoding': 'aes128gcm', ttl: '21600', urgency: 'high', authorization: `vapid t=${head}.${sig}, k=${k.pub}` } });
      if (r.status >= 400) console.log('push refused', r.status, (await r.text()).slice(0, 200));
      return r.status;
    } catch { return 503; }
  }
}

function check(p, extraHost) {
  let host;
  try { const u = new URL(p.endpoint); host = u.protocol === 'https:' || extraHost ? u.hostname : ''; } catch { return 'endpoint'; }
  if (!PUSH_HOSTS.some((h) => h.test(host)) && host !== extraHost) return 'endpoint';
  if (!Array.isArray(p.items) || p.items.length > 70) return 'items';
  const max = Date.now() + 40 * 86400e3;
  return p.items.every((i) => Number.isFinite(i.at) && i.at < max && typeof i.body === 'string' && /^[\w-]{100,4000}$/.test(i.body)) ? null : 'items';
}

const PAGE = (origin) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Daily Flow reminder server</title><style>body{font:17px/1.5 system-ui;background:#050608;color:#F2F4F7;max-width:28em;margin:12vh auto;padding:0 20px}code{display:block;background:#16191E;padding:14px;border-radius:12px;word-break:break-all;-webkit-user-select:all;user-select:all}button{width:100%;margin-top:12px;height:50px;border:0;border-radius:14px;background:#A78BFA;color:#140A2E;font:700 16px system-ui}</style><h1>It’s running</h1><p>Copy this address, then paste it in Daily Flow under Settings, Reminders.</p><code>${origin}</code><button onclick="navigator.clipboard.writeText('${origin}').then(()=>this.textContent='Copied')">Copy address</button></html>`;

export default {
  async fetch(req, env) {
    const url = new URL(req.url), site = new URL(env.SITE).origin;
    const cors = { 'access-control-allow-origin': site, 'access-control-allow-methods': 'GET,PUT,DELETE', 'access-control-allow-headers': 'authorization,content-type', 'access-control-max-age': '86400', vary: 'origin' };
    const json = (body, status = 200) => Response.json(body, { status, headers: { ...cors, 'cache-control': 'no-store' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method === 'GET' && url.pathname === '/') return new Response(PAGE(url.origin), { headers: { 'content-type': 'text/html;charset=utf-8' } });
    if (req.method === 'GET' && url.pathname === '/key') return json({ key: (await env.KEYS.get(env.KEYS.idFromName('vapid')).pair()).pub });
    if (url.pathname !== '/plan') return json({ error: 'not found' }, 404);
    // The token is 256 random bits made on the phone. It names the record, so only that phone can reach it.
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    if (!/^[\w-]{43}$/.test(token)) return json({ error: 'token' }, 401);
    const device = env.DEVICES.get(env.DEVICES.idFromName(token));
    if (req.method === 'DELETE') return json(await device.forget());
    if (req.method !== 'PUT') return json({ error: 'method' }, 405);
    const text = await req.text();
    if (text.length > 300000) return json({ error: 'size' }, 413);
    let body; try { body = JSON.parse(text); } catch { return json({ error: 'json' }, 400); }
    const bad = body && typeof body === 'object' ? check(body, env.TEST_PUSH_HOST) : 'json';
    if (bad) return json({ error: bad }, 400);
    return json(await device.plan({ endpoint: body.endpoint, items: body.items.map(({ at, body: b }) => ({ at, body: b })) }));
  },
};
