// Reminders while the app is closed. The wording is encrypted here, on the phone (RFC 8291), so the reminder
// server only ever holds a push address, times and ciphertext. It cannot read task names.
const enc = new TextEncoder();
export const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...list) => { const out = new Uint8Array(list.reduce((n, a) => n + a.length, 0)); let i = 0; for (const a of list) { out.set(a, i); i += a.length; } return out; };
const hkdf = async (salt, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));

export async function seal(p256dh, auth, text) {
  const theirs = unb64(p256dh), pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const mine = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const pub = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, pair.privateKey, 256));
  const ikm = await hkdf(unb64(auth), shared, join(enc.encode('WebPush: info\0'), theirs, mine), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']), join(enc.encode(text), new Uint8Array([2]))));
  return b64(join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, body)); // record size 4096
}

export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export function cleanUrl(text) {
  const t = text.trim(); if (!t) return null;
  try {
    const u = new URL(/^https?:\/\//.test(t) ? t : `https://${t}`);
    return (u.protocol === 'https:' && u.hostname.includes('.')) || u.hostname === 'localhost' ? u.origin : null;
  } catch { return null; }
}
const call = async (cfg, method, path, body, keepalive) => {
  const r = await fetch(cfg.url + path, { method, keepalive, headers: { 'content-type': 'application/json', ...(cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}) }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`server ${r.status}`);
  return r.json();
};

/** Must run from a tap: iOS only shows its permission prompt then. */
export async function connect(url) {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('denied');
  const cfg = { url, token: b64(crypto.getRandomValues(new Uint8Array(32))) };
  const { key } = await call(cfg, 'GET', '/key');
  const reg = await navigator.serviceWorker.ready;
  const old = await reg.pushManager.getSubscription();
  if (old) await old.unsubscribe();
  await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64(key) });
  return cfg;
}
export async function send(cfg, items, keepalive = false) {
  const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
  if (!sub) throw new Error('gone');
  const { endpoint, keys } = sub.toJSON(), out = [];
  for (const { at, ...rest } of items) out.push({ at, body: await seal(keys.p256dh, keys.auth, JSON.stringify(rest)) });
  return call(cfg, 'PUT', '/plan', { endpoint, items: out }, keepalive);
}
export async function disconnect(cfg) {
  const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
  if (sub) await sub.unsubscribe();
  await call(cfg, 'DELETE', '/plan').catch(() => {}); // the server also drops dead subscriptions by itself
}
