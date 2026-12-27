// A tiny template binder. {{path}} in text and attributes, @event="path", ?attr="path" (on/off), .prop="path",
// <template data-if="path">, <template data-for="item in path" data-key="id">. Only changed values touch the DOM.
const read = (scope, path) => { let v = scope; for (const p of path) { if (v == null) return ''; v = v[p]; } return v; };
const HOLE = /\{\{\s*([\w.$]+)\s*\}\}/g;
const parse = (text) => { const out = []; let i = 0; for (const m of text.matchAll(HOLE)) { out.push(text.slice(i, m.index), m[1].split('.')); i = m.index + m[0].length; } out.push(text.slice(i)); return out; };
const fill = (bits, scope) => { let s = ''; for (const b of bits) { if (typeof b === 'string') s += b; else { const v = read(scope, b); s += v == null ? '' : v; } } return s; };

function wire(node, ups) {
  if (node.nodeType === 3) {
    if (!node.data.includes('{{')) return;
    const bits = parse(node.data); let last;
    ups.push((s) => { const v = fill(bits, s); if (v !== last) node.data = last = v; });
    return;
  }
  if (node.nodeType !== 1) return;
  if (node.localName === 'template') { (node.dataset.for ? loop : branch)(node, ups); return; }
  for (const { name, value } of [...node.attributes]) {
    if (name[0] === '@') {
      const path = value.split('.'); let scope;
      node.removeAttribute(name);
      node.addEventListener(name.slice(1), (e) => { const f = read(scope, path); if (f) f(e); });
      ups.push((s) => { scope = s; });
    } else if (name[0] === '?') {
      const path = value.split('.'), attr = name.slice(1); let last;
      node.removeAttribute(name);
      ups.push((s) => { const v = !!read(s, path); if (v !== last) node.toggleAttribute(attr, last = v); });
    } else if (name[0] === '.') {
      const path = value.split('.'), prop = name.slice(1);
      node.removeAttribute(name);
      ups.push((s) => { const v = String(read(s, path) ?? ''); if (node[prop] !== v) node[prop] = v; });
    } else if (value.includes('{{')) {
      const bits = parse(value); let last;
      ups.push((s) => { const v = fill(bits, s); if (v !== last) node.setAttribute(name, last = v); });
    }
  }
  for (const c of [...node.childNodes]) wire(c, ups);
}
function make(tpl) {
  const frag = tpl.content.cloneNode(true), ups = [];
  for (const c of [...frag.childNodes]) wire(c, ups);
  const nodes = [...frag.childNodes];
  return { frag, nodes, update: (s) => { for (const u of ups) u(s); } };
}
const drop = (part) => { for (const n of part.nodes) n.remove(); };
// Nested templates leave comment anchors whose siblings move with them, so parts must be single-rooted.
function branch(tpl, ups) {
  const path = tpl.dataset.if.split('.'), mark = tpl.ownerDocument.createComment(''); let part = null;
  tpl.replaceWith(mark);
  ups.push((s) => {
    if (read(s, path)) { if (!part) { part = make(tpl); part.update(s); mark.before(part.frag); } else part.update(s); }
    else if (part) { drop(part); part = null; }
  });
}
function loop(tpl, ups) {
  const [name, , list] = tpl.dataset.for.split(' '), path = list.split('.'), id = tpl.dataset.key;
  const mark = tpl.ownerDocument.createComment(''); let parts = new Map();
  tpl.replaceWith(mark);
  ups.push((s) => {
    const next = new Map(); let i = 0;
    for (const item of read(s, path) || []) {
      const k = id ? item[id] : i; i++;
      const scope = Object.create(s); scope[name] = item;
      const part = parts.get(k) || make(tpl);
      part.update(scope); next.set(k, part); parts.delete(k);
    }
    for (const p of parts.values()) drop(p);
    let ref = mark;
    for (const p of [...next.values()].reverse()) {
      const el = p.nodes[p.nodes.length - 1];
      if (el.nextSibling !== ref || el.parentNode !== mark.parentNode) ref.before(...p.nodes);
      ref = p.nodes[0];
    }
    parts = next;
  });
}
export function mount(tpl, host) { const part = make(tpl); let on = false; return (scope) => { part.update(scope); if (!on) { host.append(part.frag); on = true; } }; }
