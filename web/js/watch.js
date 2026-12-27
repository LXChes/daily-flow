// The skeleton watch: every task is a gear, timed tasks are arcs on the 24-hour bezel. Drag to tilt.
import art from './watch-template.js';
import { mount } from './bind.js';

const D = { caseA: '#F1F4F7', caseB: '#6A717B', caseC: '#16191D', caseD: '#B6BDC6', caseE: '#08090B',
  bzDayA: '#23272E', bzDayB: '#0B0C0F', bzNightA: '#121418', bzNightB: '#040506', bzNumDay: '#E3E8EE', bzNumNight: '#9AA3AE', bzTri: '#A78BFA', bzGloss: 0.07, bzFont: "'Michroma', sans-serif",
  plA: '#30353D', plB: '#0B0D10', prA: 'rgba(255,255,255,0.16)', prB: 'rgba(255,255,255,0.04)', depth: '#030405', grA: '#FAFCFD', grB: '#929BA6', grC: '#2A3037', gdA: '#FFFFFF', gdB: '#B4F0FF', gdC: '#3A5A78', gEdge: 'rgba(0,0,0,0.6)',
  brA: '#7A818B', brM: '#3A4048', brB: '#17191D', stL: 'rgba(255,255,255,0.13)', stD: 'rgba(0,0,0,0.3)', bevel: '#E1E6EC', screw: '#C9D0D8', chaton: '#B8C0C9', hair: '#EEF3F8', spring: '#8C95A0',
  ringA: '#1B1E23', ringB: '#07080A', numCol: '#fff', tickCol: '#fff', resInk: '#C9D0D8',
  hdA: '#FFFFFF', hdB: '#8A94A0', lume: '#A8F0FF', gmtCol: '#A78BFA', secCol: '#E8EDF2', secTip: '#FF4D5E', capA: '#D9DEE4', capB: '#A78BFA',
  leaA: '#000', leaB: '#000', stitch: '#000', trackCol: 'rgba(255,255,255,0.05)', progCol: '#A8F0FF', arTint: 'rgba(150,120,255,0.10)', darkOp: 1, lightOp: 0 };
const L = { caseA: '#FFF6D6', caseB: '#DDB766', caseC: '#7A5719', caseD: '#F5DC96', caseE: '#4A340E',
  bzDayA: '#F7EFDC', bzDayB: '#E6D5AE', bzNightA: '#6B4A2A', bzNightB: '#3F2A16', bzNumDay: '#2B2218', bzNumNight: '#F3E6C8', bzTri: '#8E1B2A', bzGloss: 0.18, bzFont: "'Cinzel', serif",
  plA: '#EDD38E', plB: '#9A7431', prA: 'rgba(255,255,255,0.34)', prB: 'rgba(255,255,255,0.06)', depth: '#24190B', grA: '#FFF7D6', grB: '#D4A64C', grC: '#6A4B15', gdA: '#FFFFFF', gdB: '#F6C6A2', gdC: '#8E4E2B', gEdge: 'rgba(60,40,10,0.65)',
  brA: '#F4E0AA', brM: '#CDA554', brB: '#8E6A28', stL: 'rgba(255,255,255,0.32)', stD: 'rgba(110,70,15,0.2)', bevel: '#FFF8DF', screw: '#2B4E9E', chaton: '#E8D196', hair: '#2B4E9E', spring: '#6A5530',
  ringA: '#F6EEDB', ringB: '#E4D3AC', numCol: '#2B2218', tickCol: '#3B2F22', resInk: '#5A4520',
  hdA: '#3D6AD0', hdB: '#10245A', lume: 'rgba(0,0,0,0)', gmtCol: '#8E1B2A', secCol: '#1E3A7A', secTip: '#1E3A7A', capA: '#E9CF86', capB: '#1E3A7A',
  leaA: '#4A2814', leaB: '#8A5530', stitch: '#E9D5AC', trackCol: 'rgba(60,40,10,0.08)', progCol: '#8E1B2A', arTint: 'rgba(255,200,120,0.08)', darkOp: 0, lightOp: 1 };
const ARC = {
  dark: { uni: '#8FB8FF', health: '#6FF0D2', errands: '#FFD27A', home: '#C4A6FF', career: '#FFAA7A', social: '#FF9EC4', other: '#C9D0D8' },
  light: { uni: '#1F3F86', health: '#1F6B4A', errands: '#A8741A', home: '#6B2F7A', career: '#A8461A', social: '#9A2A55', other: '#5A4A3A' },
};
const SPEED = [0.25, 3, -6, 9, -22, 2, -1.5, 6];
const EXTRA = [4, -7, 7, -5, 9, -6, 8, 12, -14, 10, -18, 15];
export const GEARS = ['Barrel', 'Centre wheel', 'Third wheel', 'Fourth wheel', 'Escape wheel', 'Crown wheel', 'Ratchet', 'Minute wheel'];

const xy = (r, a) => `${(180 + r * Math.cos(a)).toFixed(1)} ${(220 + r * Math.sin(a)).toFixed(1)}`;
const arc = (r, h0, h1) => {
  const a = (h) => ((h / 24) * 360 - 90) * Math.PI / 180;
  return `M${xy(r, a(h0))} A${r} ${r} 0 ${h1 - h0 > 12 ? 1 : 0} 1 ${xy(r, a(h1))}`;
};
const clamp = (v) => Math.max(-24, Math.min(24, v));

/** props() -> { dark, hour, tasks:[{t,h,dur,done,urgent,cat}], done, total, pick(i) } */
export function createWatch(host, props) {
  const tpl = document.createElement('template');
  tpl.innerHTML = art;
  const update = mount(tpl, host);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let raf = 0, last = 0, origin = null, drag = null, idle = { rx: 0, ry: 0 };
  const t0 = performance.now();
  const base = {
    u: 'w1', touch: 'pan-y', btnPe: 'auto',
    tDown: (e) => { origin = { x: e.clientX, y: e.clientY }; },
    tMove: (e) => {
      if (!origin) return;
      const dx = e.clientX - origin.x, dy = e.clientY - origin.y;
      if (!drag && Math.abs(dx) + Math.abs(dy) < 6) return;
      drag = { ry: clamp(dx / 5), rx: clamp(-dy / 5) };
      if (still.matches) draw();
    },
    tUp: () => { origin = drag = null; if (still.matches) draw(); },
  };
  for (let i = 0; i < 8; i++) base['pick' + i] = () => props().pick(i);

  function draw() {
    const p = props(), C = p.dark ? D : L, col = ARC[p.dark ? 'dark' : 'light'], hour = p.hour;
    const T = still.matches ? 0 : (performance.now() - t0) / 1000;
    const fr = p.total ? p.done / p.total : 0;
    const goal = drag || (still.matches ? { rx: 0, ry: 0 } : { rx: 7 * Math.sin(T * 0.45), ry: 9 * Math.sin(T * 0.31 + 1) });
    const ease = still.matches ? 1 : drag ? 0.35 : 0.12; // springs back rather than snapping when let go
    idle = { rx: idle.rx + (goal.rx - idle.rx) * ease, ry: idle.ry + (goal.ry - idle.ry) * ease };
    const { rx, ry } = idle, a0 = 220 * Math.PI / 180, a1 = (220 + 100 * fr) * Math.PI / 180;
    const now = new Date(), sec = now.getSeconds() + (still.matches ? 0 : now.getMilliseconds() / 1000);
    const o = {
      ...base, ...C, rx: rx.toFixed(2), ry: ry.toFixed(2),
      shx: (ry * 1.4 + 6).toFixed(1), shy: (-rx * 1.4 + 16).toFixed(1), glx: (-ry * 2.2).toFixed(1), gly: (rx * 2.2).toFixed(1),
      hh: ((hour % 12) / 12 * 360).toFixed(2), mm: ((hour % 1) * 360).toFixed(2), gmt: (hour / 24 * 360).toFixed(2),
      sec: (sec * 6).toFixed(1), bal: (210 * Math.sin(T * Math.PI * 2.5)).toFixed(1), fork: (9 * Math.sin(T * Math.PI * 2.5 + 0.6)).toFixed(1),
      prog: fr > 0.001 ? `M${xy(107.5, a0)} A107.5 107.5 0 0 1 ${xy(107.5, a1)}` : '', progLabel: `${p.done} / ${p.total} DONE`,
    };
    EXTRA.forEach((v, j) => { o['e' + j] = ((hour * v * 30 + T * v * 3) % 360).toFixed(1); });
    const pulse = 0.55 + 0.45 * Math.sin(T * 5);
    for (let i = 0; i < 8; i++) {
      const x = p.tasks[i], on = x && x.h != null && hour >= x.h && hour < x.h + x.dur, hot = x && x.urgent && !x.done;
      o['g' + i] = ((hour * SPEED[i] * 30 + T * SPEED[i] * (on ? 14 : 2)) % 360).toFixed(1);
      o['gf' + i] = `url(#w1${x && x.done ? 'gd' : 'gr'})`;
      o['jo' + i] = x ? (hot ? pulse.toFixed(2) : 1) : 0.4;
      o['jGlow' + i] = x && x.done ? (p.dark ? '#A8F0FF' : '#FFE08A') : hot ? '#FF4D6A' : 'rgba(0,0,0,0)';
      o['jgo' + i] = x && x.done ? 0.85 : hot ? (pulse * 0.7).toFixed(2) : 0;
      o['lab' + i] = x ? x.t + (x.done ? ', done' : '') : 'Empty gear';
      const timed = x && x.h != null;
      o['a' + i] = timed ? arc(128, x.h + 0.08, Math.min(24, x.h + Math.max(0.35, x.dur)) - 0.08) : '';
      o['ac' + i] = !timed ? 'none' : x.done ? (p.dark ? '#FFFFFF' : '#2B2218') : x.urgent ? '#FF4D6A' : col[x.cat];
      o['aw' + i] = timed ? (on ? 6.5 : 4.5) : 0;
      o['ag' + i] = on ? (0.3 + 0.2 * Math.sin(T * 4)).toFixed(2) : 0;
    }
    update(o);
  }
  const loop = (t) => { raf = requestAnimationFrame(loop); if (t - last > 32) { last = t; draw(); } };
  return {
    draw,
    run(on) {
      const go = on && !still.matches && !document.hidden;
      if (go && !raf) raf = requestAnimationFrame(loop);
      if (!go && raf) { cancelAnimationFrame(raf); raf = 0; }
      if (on && !go) draw();
    },
  };
}
