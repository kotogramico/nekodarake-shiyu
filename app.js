'use strict';
/* ネコだらけ（クローズドテスト版） */
const VERSION = 'trial-22';
const P = window.PUZZLES;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const IMG = 'assets/img/';
const STALL_MS = 20000; // これ以上あいたら「手が止まった」として記録

/* ================= 保存 ================= */
const KEY = 'nekodarake_trial_v1';
let S = load();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.v === 1) return s;
  } catch (e) {}
  return { v: 1, settings: { bgm: true, se: true }, cur: 0, rec: {}, play: {}, seen: {}, pt: 0, koban: 3, kobanV: 1, firstOpen: Date.now() };
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
function rec(id) {
  return (S.rec[id] ||= { time: 0, hints: 0, viols: 0, red: 0, blue: 0, undos: 0, restarts: 0, wrongHint: 0,
    cleared: false, nomiss: true, stalls: [], hintKinds: [], firstWait: null, clears: 0, mk: 0 });
}

/* ================= 音 ================= */
const Snd = {
  ctx: null, buf: {}, bgm: null, meowSrc: null,
  init() {
    if (this.ctx) return;
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) {}
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) this.ctx = new AC();
    for (const n of ['angry_soft', 'lonely', 'clear1', 'clear2', 'tap_meow']) {
      fetch('assets/sound/' + n + '.mp3').then(r => r.arrayBuffer())
        .then(a => new Promise((ok, ng) => this.ctx.decodeAudioData(a, ok, ng)))
        .then(b => { this.buf[n] = b; })
        .catch(() => { const a = new Audio('assets/sound/' + n + '.mp3'); a.preload = 'auto'; this.buf[n] = a; });
    }
    this.bgm = new Audio('assets/sound/bgm_puzzle.mp3');
    this.bgm.loop = true; this.bgm.volume = 0.6; this.bgm.preload = 'auto';
    this.updateBgm();
  },
  unlock() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    this.updateBgm();
  },
  updateBgm() {
    if (!this.bgm) return;
    if (S.settings.bgm && !document.hidden && !Ads.busy) { const p = this.bgm.play(); if (p) p.catch(() => {}); }
    else this.bgm.pause();
  },
  play(n, vol = 1) {
    if (!S.settings.se || !this.ctx) return null;
    const b = this.buf[n];
    if (!b) return null;
    if (b instanceof HTMLAudioElement) { try { b.currentTime = 0; b.volume = vol; b.play().catch(() => {}); } catch (e) {} return b; }
    const s = this.ctx.createBufferSource(); const g = this.ctx.createGain();
    g.gain.value = vol; s.buffer = b; s.connect(g).connect(this.ctx.destination); s.start();
    return s;
  },
  meow() {
    if (this.meowSrc) { try { this.meowSrc.stop ? this.meowSrc.stop() : this.meowSrc.pause(); } catch (e) {} }
    this.meowSrc = this.play('tap_meow', 0.7);
  },
  tone(f1, f2, dur, type = 'sine', vol = 0.25) {
    if (!S.settings.se || !this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination); o.start(t); o.stop(t + dur + 0.02);
  },
  ponW() { this.tone(1046, 784, 0.12); },
  ponB() { this.tone(587, 440, 0.13); },
  pu() { this.tone(220, 140, 0.09, 'triangle', 0.18); },
  pocha() { this.tone(900, 260, 0.16, 'sine', 0.22); setTimeout(() => this.tone(520, 300, 0.1, 'sine', 0.1), 70); },
};
document.addEventListener('pointerdown', () => Snd.unlock(), { capture: true });

/* ================= 盤面の形（フェルトとステッチ） ================= */
function outlineLoop(mask) { // mask[r][c] = 盤面のマスか
  const R = mask.length, C = mask[0].length, inn = (r, c) => r >= 0 && c >= 0 && r < R && c < C && mask[r][c];
  const nxt = new Map(); let start = null;
  const add = (x1, y1, x2, y2) => { const k = x1 + ',' + y1; nxt.set(k, [x2, y2]); if (!start) start = [x1, y1]; };
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (!inn(r, c)) continue;
    if (!inn(r - 1, c)) add(c, r, c + 1, r);
    if (!inn(r, c + 1)) add(c + 1, r, c + 1, r + 1);
    if (!inn(r + 1, c)) add(c + 1, r + 1, c, r + 1);
    if (!inn(r, c - 1)) add(c, r + 1, c, r);
  }
  const pts = [start]; let p = start;
  for (let guard = 0; guard < 10000; guard++) {
    const q = nxt.get(p[0] + ',' + p[1]);
    if (!q || (q[0] === start[0] && q[1] === start[1])) break;
    pts.push(q); p = q;
  }
  // 一直線上の点を間引く
  return pts.filter((v, i) => {
    const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
    return !((a[0] === v[0] && v[0] === b[0]) || (a[1] === v[1] && v[1] === b[1]));
  });
}
/* へこんだ角の半マスをフェルトで埋める：外のマスが、となり合う2辺だけで盤面に接していたら、
   その角を斜めに切る（盤面の外のまま。猫は置けない。見た目だけ） */
function cutCorners(pts, mask) {
  const R = mask.length, C = mask[0].length, inn = (r, c) => r >= 0 && c >= 0 && r < R && c < C && mask[r][c];
  const n = pts.length, out = [];
  pts.forEach((v, i) => {
    const [x, y] = v;
    const around = [[y - 1, x - 1], [y - 1, x], [y, x - 1], [y, x]];
    const outs = around.filter(([r, c]) => !inn(r, c));
    if (outs.length === 1) {
      const [r, c] = outs[0];
      const touch = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].filter(([a, b]) => inn(a, b)).length;
      if (touch === 2) {
        const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
        const u = (p) => { const l = Math.hypot(p[0] - x, p[1] - y); return [x + (p[0] - x) / l, y + (p[1] - y) / l]; };
        out.push(u(a), u(b));
        return;
      }
    }
    out.push(v);
  });
  // 重なった点・一直線上の点を間引く
  const q = out.filter((v, i) => { const w = out[(i + 1) % out.length]; return Math.hypot(v[0] - w[0], v[1] - w[1]) > 1e-6; });
  return q.filter((v, i) => {
    const a = q[(i - 1 + q.length) % q.length], b = q[(i + 1) % q.length];
    return Math.abs((v[0] - a[0]) * (b[1] - v[1]) - (v[1] - a[1]) * (b[0] - v[0])) > 1e-6;
  });
}
function offsetPoly(pts, d) {
  const n = pts.length;
  const nrm = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l]; };
  return pts.map((v, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const n1 = nrm(a, v), n2 = nrm(v, b), k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [v[0] + k * (n1[0] + n2[0]), v[1] + k * (n1[1] + n2[1])];
  });
}
function roundedPath(pts, r) {
  const n = pts.length; let s = '';
  const f = (x) => x.toFixed(1);
  pts.forEach((v, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - v[0], a[1] - v[1]), lb = Math.hypot(b[0] - v[0], b[1] - v[1]);
    const ra = Math.min(r, la / 2), rb = Math.min(r, lb / 2);
    const p1 = [v[0] + (a[0] - v[0]) / la * ra, v[1] + (a[1] - v[1]) / la * ra];
    const p2 = [v[0] + (b[0] - v[0]) / lb * rb, v[1] + (b[1] - v[1]) / lb * rb];
    s += (i ? 'L' : 'M') + f(p1[0]) + ' ' + f(p1[1]) + 'Q' + f(v[0]) + ' ' + f(v[1]) + ' ' + f(p2[0]) + ' ' + f(p2[1]);
  });
  return s + 'Z';
}
let feltId = 0;
/* 変形の種類ごとのフェルトの色（草色の写真に色をかける）。青＝池、赤＝違反、薄い緑＝マス と紛れない色 */
const FELT = { くねくね: '#BFA463', でこぼこ: '#A99CC0', かさね: '#C7B492' };
function feltTint(id, hex) {
  const n = [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16) / 255 / 0.69); // 草色フェルトの明るさ ≒ 0.69
  const row = (k) => `${(0.3 * k).toFixed(3)} ${(0.59 * k).toFixed(3)} ${(0.11 * k).toFixed(3)} 0 0`;
  return `<filter id="${id}t" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${row(n[0])} ${row(n[1])} ${row(n[2])} 0 0 0 1 0"/></filter>`;
}
/* rows: ['W.P#', ...]  # = 盤面の外, P = 池 */
function buildBoard(rows, width, stage) {
  const R = rows.length, C = rows[0].length;
  const pad = Math.max(14, Math.min(20, width * 0.055)), g = 2;
  const s = Math.floor(((width - 2 * pad - (C - 1) * g) / C) * 2) / 2;
  const W = 2 * pad + C * s + (C - 1) * g, H = 2 * pad + R * s + (R - 1) * g;
  const el = document.createElement('div'); el.className = 'board';
  el.style.width = W + 'px'; el.style.height = H + 'px';
  const mask = rows.map(row => [...row].map(ch => ch !== '#'));
  const loop = cutCorners(outlineLoop(mask), mask).map(([k, j]) => [pad - g / 2 + k * (s + g), pad - g / 2 + j * (s + g)]);
  const base = pad - g / 2;
  const id = 'felt' + (++feltId);
  const sd = Math.max(6, pad * 0.47);
  const tint = FELT[stage];
  el.innerHTML = `<svg width="${W}" height="${H}" aria-hidden="true"><defs>${tint ? feltTint(id, tint) : ''}<pattern id="${id}" patternUnits="userSpaceOnUse" width="420" height="420"><image href="${IMG}felt_sheet_grass.jpg" width="420" height="420"${tint ? ` filter="url(#${id}t)"` : ''}/></pattern></defs>
    <path d="${roundedPath(offsetPoly(loop, base - 1.5), 18)}" fill="${tint || '#AAB98F'}"/>
    <path d="${roundedPath(offsetPoly(loop, base - 1.5), 18)}" fill="url(#${id})"/>
    <path d="${roundedPath(offsetPoly(loop, base - sd), 11)}" fill="none" stroke="#6B4A30" stroke-width="2" stroke-dasharray="7 4" stroke-linejoin="round"/></svg>`;
  const cells = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const ch = rows[r][c];
    if (ch === '#') { cells.push(null); continue; }
    const d = document.createElement('div');
    d.className = 'cell' + (ch === 'P' ? ' pond' : '');
    Object.assign(d.style, { left: pad + c * (s + g) + 'px', top: pad + r * (s + g) + 'px', width: s + 'px', height: s + 'px',
      borderRadius: Math.max(4, s * 0.09) + 'px' });
    d.dataset.i = r * C + c;
    el.appendChild(d); cells.push(d);
  }
  return { el, cells, s };
}
/* ハートと稲妻の印（マスの境目に置く） */
const MARK_SVG = {
  H: '<svg viewBox="0 0 24 24"><path d="M12 21.3s-7.6-4.7-9.7-9.3C.8 8.4 3 4.4 6.7 4.4c2.2 0 3.6 1.3 4.4 2.6.8-1.3 2.2-2.6 4.4-2.6 3.7 0 5.9 4 4.4 7.6-2.1 4.6-7.9 9.3-7.9 9.3z" fill="#E0627A" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  L: '<svg viewBox="0 0 24 24"><path d="M14.2 1.5 4.6 13.6h6.1L9.2 22.5 19.6 9.6h-6.2l2.3-8.1z" fill="#F2B632" stroke="#7A5A10" stroke-width="1.3" stroke-linejoin="round"/></svg>',
};
function addMarks(board, marks, C) {
  board.marks = (marks || []).map(([r1, c1, r2, c2, t], k) => {
    const a = board.cells[r1 * C + c1], b = board.cells[r2 * C + c2];
    const d = document.createElement('div'); d.className = 'mk ' + t; d.innerHTML = MARK_SVG[t];
    const sz = Math.max(16, board.s * 0.38);
    const x = (parseFloat(a.style.left) + parseFloat(b.style.left)) / 2 + board.s / 2;
    const y = (parseFloat(a.style.top) + parseFloat(b.style.top)) / 2 + board.s / 2;
    Object.assign(d.style, { left: x - sz / 2 + 'px', top: y - sz / 2 + 'px', width: sz + 'px', height: sz + 'px' });
    board.el.appendChild(d);
    return d;
  });
}
function catSrc(v, face) { return IMG + 'cat_' + (v === 1 ? 'w' : 'b') + '_' + face + '.png'; }
function setCat(cell, v, face) {
  let img = cell.firstElementChild;
  if (!v || v === 3) { if (img) img.remove(); return; } // 3 = 見つけた隠れた池（猫なし）
  const src = catSrc(v, face);
  if (!img) { img = document.createElement('img'); img.alt = v === 1 ? '白猫' : '黒猫'; cell.appendChild(img); }
  if (img.getAttribute('src') !== src) img.setAttribute('src', src);
}

/* ================= ルール（判定・推理） ================= */
const ALL_KINDS = new Set(['orth', 'diag', 'bocchi', 'mark']);
const isCat = (x) => x === 1 || x === 2;
// これまでに案内したルール（ヒントや？の絵は、まだ習っていないルールを使わない）
function learned() {
  const k = new Set(['orth']);
  if (S.seen.diag) k.add('diag');
  if (S.seen.bocchi) k.add('bocchi');
  if (S.seen.marks) k.add('mark');
  return k;
}
class Geo {
  constructor(q) {
    this.q = q; this.n = q.n; const n = q.n;
    this.R = q.rows.length; this.C = q.rows[0].length;
    this.isCell = []; this.cells = [];
    for (let i = 0; i < this.R * this.C; i++) {
      const ch = q.rows[Math.floor(i / this.C)][i % this.C];
      const ok = ch !== 'P' && ch !== '#'; this.isCell.push(ok); if (ok) this.cells.push(i);
    }
    this.triples = []; this.triOf = this.isCell.map(() => []); this.nb = this.isCell.map(() => []);
    const inb = (r, c) => r >= 0 && c >= 0 && r < this.R && c < this.C && this.isCell[r * this.C + c];
    for (const i of this.cells) {
      const r = Math.floor(i / this.C), c = i % this.C;
      for (const [dr, dc, dg] of [[0, 1, 0], [1, 0, 0], [1, 1, 1], [1, -1, 1]]) {
        if (inb(r + dr, c + dc) && inb(r + 2 * dr, c + 2 * dc)) {
          const t = [i, (r + dr) * this.C + c + dc, (r + 2 * dr) * this.C + c + 2 * dc, dg];
          t.k = this.triples.length; this.triples.push(t); for (let k = 0; k < 3; k++) this.triOf[t[k]].push(t);
        }
      }
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++)
        if ((dr || dc) && inb(r + dr, c + dc)) this.nb[i].push((r + dr) * this.C + c + dc);
    }
    // 答えの P は、問題では空き（.）なら隠れた池（値 3）
    this.sol = []; const ch = { W: 1, B: 2, P: 3 };
    q.sol.forEach((row, r) => [...row].forEach((x, c) => this.sol[r * this.C + c] = ch[x] || 0));
    this.given = []; q.rows.forEach((row, r) => [...row].forEach((x, c) => this.given[r * this.C + c] = x === 'W' ? 1 : x === 'B' ? 2 : 0));
    this.hidden = q.hidden || 0;
    // ハート（同じ色）と稲妻（違う色）
    this.marks = (q.marks || []).map(([r1, c1, r2, c2, t], k) => ({ k, a: r1 * this.C + c1, b: r2 * this.C + c2, same: t === 'H' }));
    this.mk = this.isCell.map(() => []);
    for (const m of this.marks) { this.mk[m.a].push({ j: m.b, same: m.same, k: m.k }); this.mk[m.b].push({ j: m.a, same: m.same, k: m.k }); }
  }
  pondsLeft(v) { return this.hidden - this.cells.filter(i => v[i] === 3).length; }
  flipSol() { this.sol = this.sol.map(x => isCat(x) ? 3 - x : x); }
  violations(v) {
    const red = new Set(), blue = new Set(), redKeys = [], blueKeys = [];
    let tri = false;
    for (const t of this.triples) if (isCat(v[t[0]]) && v[t[0]] === v[t[1]] && v[t[1]] === v[t[2]]) {
      red.add(t[0]); red.add(t[1]); red.add(t[2]); redKeys.push('t' + t.k); tri = true;
    }
    const markBad = new Set();
    for (const m of this.marks) if (isCat(v[m.a]) && isCat(v[m.b]) && (v[m.a] === v[m.b]) !== m.same) {
      markBad.add(m.k); red.add(m.a); red.add(m.b); redKeys.push('m' + m.k);
    }
    for (const i of this.cells) {
      if (!isCat(v[i])) continue;
      const nb = this.nb[i];
      if (nb.every(k => v[k]) && !nb.some(k => v[k] === v[i])) { blue.add(i); blueKeys.push('b' + i); }
    }
    return { red, blue, redKeys, blueKeys, tri, markBad };
  }
  // i に col を置くと即違反になる理由
  whyBad(v, i, col, allow = ALL_KINDS) {
    if (allow.has('mark')) for (const m of this.mk[i]) {
      if (isCat(v[m.j]) && (v[m.j] === col) !== m.same) return { kind: 'mark', sub: m.same ? 'heart' : 'bolt', src: [m.j], mark: m.k };
    }
    let best = null;
    for (const t of this.triOf[i]) {
      const o = [t[0], t[1], t[2]].filter(x => x !== i);
      if (v[o[0]] === col && v[o[1]] === col) {
        const cand = { kind: t[3] ? 'diag' : 'orth', sub: t[1] === i ? 'sandwich' : 'pair', src: o };
        if (!allow.has(cand.kind)) continue;
        if (!best || (best.kind === 'diag' && cand.kind === 'orth')) best = cand;
      }
    }
    if (best) return best;
    if (!allow.has('bocchi')) return null;
    for (const x of this.nb[i]) {
      if (isCat(v[x]) && v[x] !== col && !this.nb[x].some(k => v[k] === v[x]) && this.nb[x].every(k => k === i || v[k]))
        return { kind: 'bocchi', sub: 'other', src: [x] };
    }
    if (this.nb[i].every(k => v[k]) && !this.nb[i].some(k => v[k] === col))
      return { kind: 'bocchi', sub: 'self', src: this.nb[i].slice() };
    return null;
  }
  // i を池にすると、となりの猫がひとりぼっちになる
  pondBad(v, i) {
    for (const x of this.nb[i])
      if (isCat(v[x]) && !this.nb[x].some(k => v[k] === v[x]) && this.nb[x].every(k => k === i || v[k])) return [x];
    return null;
  }
  deductions(v, allow = ALL_KINDS) {
    const out = [], H = this.hidden ? this.pondsLeft(v) : 0;
    let cand = [];
    for (const i of this.cells) {
      if (v[i]) continue;
      const bw = this.whyBad(v, i, 1, allow), bb = this.whyBad(v, i, 2, allow);
      const pb = H > 0 ? this.pondBad(v, i) : true; // 池にできない理由（隠れた池が残っていなければ true）
      if (H > 0 && !pb) cand.push(i);
      if (bw && bb) { if (H > 0 && !pb) out.push({ i, col: 3, why: { kind: 'pond', sub: 'both', src: [...bw.src, ...bb.src], bw, bb } }); }
      else if (bw && pb) out.push({ i, col: 2, why: bw, nopond: H > 0 ? pb : null });
      else if (bb && pb) out.push({ i, col: 1, why: bb, nopond: H > 0 ? pb : null });
    }
    if (H > 0 && cand.length === H) // 池になれるマスの数 ＝ 残りの隠れた池の数
      for (const i of cand) if (!out.some(d => d.i === i)) out.push({ i, col: 3, why: { kind: 'pondcount', sub: 'count', src: [] } });
    return out;
  }
}

/* ================= 画面切り替え ================= */
let screen = 'home';
function show(name) {
  $$('.screen').forEach(e => e.classList.toggle('on', e.id === name));
  const prev = screen; screen = name;
  if (prev === 'game' && name !== 'game') Game.leave();
  closePop();
  if (typeof Ads !== 'undefined') Ads.update();
  fitScreens();
}
function fitScreens() {
  const h = $('#app').clientHeight, w = $('#app').clientWidth;
  for (const id of ['homeFit', 'clearFit']) {
    const el = document.getElementById(id); if (!el || !el.offsetParent) continue;
    el.style.transform = 'none';
    const top = parseFloat(getComputedStyle(el.parentElement).paddingTop) || 0;
    const bottom = parseFloat(getComputedStyle(el.parentElement).paddingBottom) || 0;
    const sc = Math.min(1, (h - top - bottom) / el.scrollHeight, w / 390);
    el.style.transform = `scale(${sc})`;
  }
  if (screen === 'game') Game.layout();
}
addEventListener('resize', fitScreens);

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.remove('on'), 1800);
}

/* ================= アイリスの場面転換 ================= */
const Iris = {
  busy: false,
  wait: (ms) => new Promise(r => setTimeout(r, ms)),
  frame: () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))),
  // 幕はタブレットでも画面いっぱい（position:fixed）なので、画面全体を基準にする
  area: () => ({ left: 0, top: 0, width: innerWidth, height: innerHeight }),
  center(el) {
    const a = this.area();
    if (!el || !el.getBoundingClientRect) return [a.width / 2, a.height / 2];
    const r = el.getBoundingClientRect();
    if (!r.width) return [a.width / 2, a.height / 2];
    return [r.left + r.width / 2 - a.left, r.top + r.height / 2 - a.top];
  },
  radius([x, y]) { // 画面の四隅まで届く大きさ
    const a = this.area();
    return Math.ceil(Math.max(Math.hypot(x, y), Math.hypot(a.width - x, y), Math.hypot(x, a.height - y), Math.hypot(a.width - x, a.height - y))) + 12;
  },
  place(hole, [x, y], r, ms, ease) {
    hole.style.transition = ms ? `width ${ms}ms ${ease}, height ${ms}ms ${ease}` : 'none';
    hole.style.left = x + 'px'; hole.style.top = y + 'px';
    hole.style.width = hole.style.height = 2 * r + 'px';
  },
  // fromEl に向かって閉じる → swap() で画面を切り替える → toEl() から開く
  async run(fromEl, swap, toEl) {
    if (this.busy) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { swap(); return; }
    this.busy = true;
    const wrap = $('#iris'), hole = wrap.firstElementChild;
    const c1 = this.center(fromEl);
    wrap.classList.add('on');
    this.place(hole, c1, this.radius(c1), 0);
    void hole.offsetWidth;
    this.place(hole, c1, 0, 420, 'cubic-bezier(.55,0,.75,.4)');
    await this.wait(470);
    swap();
    await this.frame();
    const c2 = this.center(toEl && toEl());
    this.place(hole, c2, 0, 0);
    void hole.offsetWidth;
    await this.wait(80);
    this.place(hole, c2, this.radius(c2), 480, 'cubic-bezier(.25,.6,.45,1)');
    await this.wait(500);
    wrap.classList.remove('on');
    this.busy = false;
  },
};

/* ================= モーダル ================= */
function modal(html, buttons, onOpen) {
  const card = $('#modalCard');
  card.innerHTML = html + '<div class="m-btns"></div>';
  const box = card.querySelector('.m-btns');
  buttons.forEach(b => {
    const e = document.createElement('button'); e.className = 'm-btn' + (b.main ? ' main' : ''); e.textContent = b.label;
    e.onclick = () => {
      $('#modal').classList.remove('on');
      if (screen === 'game') Game.clockRun(!document.hidden);
      b.fn && b.fn();
    };
    box.appendChild(e);
  });
  if (screen === 'game') Game.clockRun(false);
  $('#modal').classList.add('on');
  onOpen && onOpen(card);
}
const mc = (v, face = 'normal') => v ? `<img src="${catSrc(v, face)}">` : '';
function mini(cols, cells, px = 34) { // cells: [[cls, v, face], ...]
  const sz = px === 34 ? '' : ` style="width:${px}px;height:${px}px"`;
  return `<div class="mini" style="grid-template-columns:repeat(${cols},${px}px)">` +
    cells.map(([cls, v, face]) => `<i class="${cls || ''}"${sz}>${mc(v, face)}</i>`).join('') + '</div>';
}
const DEMO = {
  line: () => {
    const ng = (m) => `<div class="demo-row">${m}<span class="mark ng">✕</span></div>`;
    const ok = (m) => `<div class="demo-row">${m}<span class="mark ok">○</span></div>`;
    return `<div class="demo-grid">
      <span class="demo-h">タテ</span><span class="demo-h">ヨコ</span>
      ${ng(mini(1, [['r', 1, 'angry'], ['r', 1, 'angry'], ['r', 1, 'angry']]))}${ng(mini(3, [['r', 2, 'angry'], ['r', 2, 'angry'], ['r', 2, 'angry']]))}
      ${ok(mini(1, [['', 1], ['', 1], ['', 2]]))}${ok(mini(3, [['', 2], ['', 2], ['', 1]]))}</div>`;
  },
  diag1: () => `<div class="demo-row">${mini(2, [['g', 1], ['', 2], ['', 2], ['g', 1]])}<span class="mark ok">○</span></div>`,
  diag: () => `<div class="demo-row">${mini(3, [['r', 2, 'angry'], [], [], [], ['r', 2, 'angry'], [], [], [], ['r', 2, 'angry']], 28)}<span class="mark ng">✕</span>
    <span style="width:6px"></span>${mini(3, [['', 2], [], [], [], ['', 2], [], [], [], ['', 1]], 28)}<span class="mark ok">○</span></div>`,
  bocchi: () => `<div class="demo-row">${mini(3, [['', 2], ['', 2], ['', 2], ['', 2], ['b', 1, 'sad'], ['', 2], ['', 2], ['', 2], ['', 2]])}<span class="mark ng">✕</span></div>`,
  intro: () => `<div class="demo-row">${mini(3, [['', 1], ['g'], ['', 2], ['g'], ['', 2], ['g'], ['', 1], ['g'], ['', 2]])}<span class="mark">→</span>${mini(3, [['', 1], ['', 1], ['', 2], ['', 2], ['', 2], ['', 1], ['', 1], ['', 1], ['', 2]])}</div>`,
  pond: () => `<div class="demo-row">${mini(5, [['', 1], ['', 1], ['p'], ['', 1], ['', 1]])}<span class="mark ok">○</span></div>`,
  // 2マスとそのあいだの印
  marks: () => {
    const pair = (a, t, b) => `<div class="mk-pair">${mini(1, [['', a]])}<span class="mk-demo">${MARK_SVG[t]}</span>${mini(1, [['', b]])}</div>`;
    return `<div class="demo-grid">${pair(1, 'H', 1)}${pair(2, 'L', 1)}
      <span class="demo-h" style="margin-right:0">同じ色</span><span class="demo-h" style="margin-right:0">ちがう色</span></div>`;
  },
  shape: () => `<div class="demo-row">${mini(4, [['', 1], ['', 1], ['o'], ['o'], ['', 2], ['g'], ['', 1], ['o'], ['o'], ['', 1], ['', 2], ['', 2]], 30)}</div>`,
  hidden1: () => `<div class="demo-row">${mini(5, [['', 1], ['', 1], ['p'], ['', 2], ['', 2]], 30)}</div>`,
  hidden: () => `<div class="demo-row">${mini(5, [['', 1], ['', 1], ['g'], ['', 2], ['', 2]], 30)}<span class="mark">→</span>${mini(1, [['p']], 30)}</div>`,
};
const TUT = {
  intro: { title: 'マスを猫でうめよう', hachi: 'hachi_point', lines: ['空いているマスぜんぶに、', '白猫か黒猫を置いていくパズルだよ。', '下のボタンで猫をえらんで、マスをタッチ。', 'ルールを守ってうめたらクリア！'] },
  line: { title: '3匹並ぶとケンカ！', lines: ['同じ色の猫がタテに3匹並ぶとケンカ。', 'ヨコに3匹並んでもケンカだよ。', '2匹までならなかよし！'] },
  diag1: { title: 'ナナメもなかよし', lines: ['同じ色の猫がナナメにとなり合うのも、', 'なかよしのペアだよ。'] },
  diag: { title: 'ナナメ3匹もケンカ！', lines: ['でも、ナナメに3匹並ぶとケンカ。', 'ナナメの並びも見てね。'] },
  bocchi: { title: 'ぼっちはさみしい', lines: ['まわり8マスに同じ色の猫がいないと、', 'ひとりぼっちでさみしくなっちゃう。', '角の猫に気をつけて！'] },
  pond: { title: '池があるよ', lines: ['池には猫を置けないよ。', '池をはさむと並びは切れる。', '池は仲間にも数えないよ。'] },
  marks: { title: 'ハートと稲妻', lines: ['ハートでつながったマスは同じ色。', '稲妻でつながったマスはちがう色。', 'ほかのルールはいつもどおりだよ。'] },
  shape: { title: 'いろんな形の盤面', lines: ['盤面の形がかわっても、ルールは同じ。', '盤面の外は池と同じで、並びを区切るよ。', '曲がり角のナナメも見てね。'] },
  hidden1: { title: '池が隠れているよ', lines: ['この問題には、見えない池があるよ。', '下の「池」ボタンで池を置いて、', '隠れた池をぜんぶ見つけよう。'] },
  hidden: { title: '白も黒もダメなら池', lines: ['白猫でも黒猫でもケンカになるマスは、', '隠れた池！', '残りの数は「池」ボタンに出るよ。'] },
};
function showTutorial(kind, then) {
  const t = TUT[kind], t0 = Date.now();
  const done = then;
  then = () => { if (Game.q) { const r = rec(Game.q.id); r.tutSec = (r.tutSec || 0) + Math.round((Date.now() - t0) / 1000); save(); } done && done(); };
  modal(`<img class="m-hachi" src="${IMG}${t.hachi || 'hachi_idea'}.png" alt=""><p class="m-title">${t.title}</p>
    <div class="demo">${DEMO[kind]()}</div>${t.lines.map(l => `<div class="m-line">${l}</div>`).join('')}`,
    [{ label: 'わかった', main: true, fn: then }]);
}
function showRules() {
  const k = learned(), pond = S.seen.pond || (Game.q && Game.q.rows.some(r => r.includes('P')));
  const sm = (h) => h.replace(/34px/g, '22px').replace('class="mini"', 'class="mini sm"');
  let items = `<div class="rule-item">${mini(3, [['r', 1, 'angry'], ['r', 1, 'angry'], ['r', 1, 'angry']])}<div class="txt"><span class="t1">3匹並ぶとケンカ</span><span class="t2">${k.has('diag') ? 'タテ・ヨコ・ナナメ' : 'タテ・ヨコ'}</span></div></div>`;
  if (k.has('bocchi')) items += `<div class="rule-item">${sm(mini(3, [['', 2], ['', 2], ['', 2], ['', 2], ['b', 1, 'sad'], ['', 2], ['', 2], ['', 2], ['', 2]]))}<div class="txt"><span class="t1">ぼっちはさみしい</span><span class="t2">まわり8マスに仲間を</span></div></div>`;
  if (pond) items += `<div class="rule-item">${mini(3, [['', 1], ['p'], ['', 1]])}<div class="txt"><span class="t1">池には置けない</span><span class="t2">並びを切る・仲間じゃない</span></div></div>`;
  if (S.seen.marks || (Game.q && Game.q.marks)) items += `<div class="rule-item"><div class="mk-pair">${mini(1, [['', 1]], 26)}<span class="mk-demo">${MARK_SVG.H}</span>${mini(1, [['', 1]], 26)}<span class="mk-demo">${MARK_SVG.L}</span>${mini(1, [['', 2]], 26)}</div><div class="txt"><span class="t1">ハートと稲妻</span><span class="t2">ハート同じ色・稲妻ちがう色</span></div></div>`;
  if (S.seen.hidden || (Game.q && Game.q.hidden)) items += `<div class="rule-item">${mini(3, [['', 1], ['p'], ['', 2]])}<div class="txt"><span class="t1">隠れた池</span><span class="t2">白も黒もダメなマスは池</span></div></div>`;
  modal(`<p class="m-title">ルール</p>
    <div class="m-line" style="margin-bottom:6px">空いているマスに白猫か黒猫を置こう</div>${items}`,
    [{ label: 'とじる', main: true }], (card) => card.querySelectorAll('.mini.sm i').forEach(i => { i.style.width = i.style.height = '22px'; }));
}
function confirmBox(title, line, okLabel, fn) {
  modal(`<p class="m-title">${title}</p><div class="m-line">${line}</div>`,
    [{ label: 'やめる' }, { label: okLabel, main: true, fn }]);
}

/* ================= 音パネル ================= */
function syncSwitches() { $$('.sw').forEach(e => { e.checked = !!S.settings[e.dataset.set]; }); }
$$('.sw').forEach(e => e.addEventListener('change', () => {
  S.settings[e.dataset.set] = e.checked; save(); syncSwitches(); Snd.unlock(); Snd.updateBgm();
}));
function closePop() { $('#soundPanel').classList.remove('on'); }
$('#gSound').onclick = (ev) => { ev.stopPropagation(); syncSwitches(); $('#soundPanel').classList.toggle('on'); };
document.addEventListener('pointerdown', (ev) => { if (!ev.target.closest('#soundPanel, #gSound')) closePop(); });

/* ================= ゲーム ================= */
const Game = {
  idx: 0, q: null, geo: null, st: null, board: null, tool: 'W', prevV: new Set(), msg: null, glow: null,
  tc0: 0, tcSince: null, timerTm: null, cleared: false, winkTm: {},

  // 「考えている時間」の時計（ゲーム画面が見えている間だけ進む）
  tc() { return this.st.tc + (this.tcSince != null ? performance.now() - this.tcSince : 0); },
  clockRun(on) {
    if (!this.st) return;
    if (on && this.tcSince == null && !this.cleared) this.tcSince = performance.now();
    if (!on && this.tcSince != null) { this.st.tc = this.tc(); this.tcSince = null; save(); }
  },
  elapsed() { return this.st.start == null ? 0 : this.tc() - this.st.start; },

  open(idx) {
    this.idx = idx; this.q = P[idx]; this.geo = new Geo(this.q); this.cleared = false;
    updateHintBadge();
    const id = this.q.id;
    // 問題を作り直したとき、前の問題のとちゅうの盤面を持ち込まない
    const sig = this.q.rows.join('/'), old = S.play[id];
    if (old && old.sig !== sig) {
      const same = !old.sig && old.v.length === this.geo.given.length && this.geo.given.every((x, i) => !x || old.v[i] === x);
      if (same) old.sig = sig; else delete S.play[id];
    }
    if (!S.play[id]) S.play[id] = { v: this.geo.given.slice(), fixed: [], hist: [], tc: 0, start: null, last: 0, chain: 0, hint: null, sig };
    this.st = S.play[id]; rec(id);
    if (this.st.flip) this.geo.flipSol(); // 猫0匹の問題で、白黒入れ替えた答えを選んでいる
    S.cur = idx; save();
    // 隠れた池の問題だけ「池」ボタンを出す
    $('#palP').hidden = !this.geo.hidden;
    if (this.tool === 'P' && !this.geo.hidden) this.tool = 'W';
    $('#gNo').textContent = `第${idx + 1}問`;
    $('#gSize').textContent = `${this.geo.R}×${this.geo.C}`;
    this.msg = null; this.glow = null; this.board = null;
    show('game');
    this.layout();
    this.prevV = new Set([...this.geo.violations(this.st.v).redKeys, ...this.geo.violations(this.st.v).blueKeys]);
    this.render();
    this.setTool(this.tool);
    this.clockRun(!document.hidden);
    clearInterval(this.timerTm); this.timerTm = setInterval(() => this.tick(), 250); this.tick();
    const tut = this.q.tut;
    if (tut && !S.seen[tut]) {
      // 何枚かの案内を順に出す（第1問は「何をするゲームか」から、第2問は「ナナメのペア」→「ナナメ3匹」）
      const pre = { line: S.seen.intro ? [] : ['intro'], diag: ['diag1'], hidden: ['hidden1'] }[tut] || [];
      const cards = [...pre, tut];
      const next = (k) => showTutorial(cards[k], () => {
        if (cards[k] === 'intro') S.seen.intro = 1;
        if (k + 1 < cards.length) { save(); setTimeout(() => next(k + 1), 150); }
        else { S.seen[tut] = 1; save(); this.demoGlow(tut); }
      });
      setTimeout(() => next(0), 700); // アイリスが開ききってから
    }
  },
  leave() {
    clearInterval(this.timerTm);
    this.clockRun(false);
    save();
  },
  layout() {
    if (!this.q) return;
    const wrap = $('.g-boardwrap');
    const w = Math.min(wrap.clientWidth, 400), h = wrap.clientHeight;
    const R = this.geo.R, C = this.geo.C;
    const size = Math.max(200, Math.min(w, h * C / R));
    if (this.board && this.board.w === size) return;
    this.board = buildBoard(this.q.rows, size, this.q.stage); this.board.w = size;
    addMarks(this.board, this.q.marks, C);
    const host = $('#gBoard'); host.innerHTML = ''; host.appendChild(this.board.el);
    this.board.cells.forEach((c, i) => c && c.addEventListener('pointerdown', (e) => { e.preventDefault(); this.tap(i); }));
    this.render();
  },
  tick() {
    if (screen !== 'game' || !this.st) return;
    const t = this.cleared ? this.st.final : this.elapsed();
    $('#gTime').textContent = fmt(t);
    if (!this.cleared && Math.random() < 0.05) { this.st.tc = this.tc(); if (this.tcSince != null) this.tcSince = performance.now(); save(); }
  },
  setTool(t) {
    this.tool = t;
    $$('.pal').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  },

  // 操作のたびに呼ぶ（タイマー開始・止まった記録）
  act(desc) {
    const r = rec(this.q.id), now = this.tc();
    if (this.st.start == null) {
      this.st.start = now;
      if (r.firstWait == null) r.firstWait = Math.round(now / 1000);
    } else {
      const gap = now - this.st.last;
      if (gap >= STALL_MS) {
        r.stalls.push({ at: Math.round((this.st.last - this.st.start) / 1000), gap: Math.round(gap / 1000),
          filled: this.filled(), total: this.geo.cells.length, next: desc, board: this.snap() });
        if (r.stalls.length > 60) r.stalls.shift();
      }
    }
    this.st.last = now;
  },
  filled() { return this.geo.cells.filter(i => this.st.v[i]).length; },
  snap() {
    const ch = ['.', 'W', 'B', 'p']; // p = 見つけた隠れた池
    return this.q.rows.map((row, r) => [...row].map((x, c) => x === 'P' ? 'P' : ch[this.st.v[r * this.geo.C + c]]).join('')).join('/');
  },
  isFixed(i) { return this.geo.given[i] || this.st.fixed.includes(i); },
  cellName(i) { return `${Math.floor(i / this.geo.C) + 1}行${i % this.geo.C + 1}列`; },

  tap(i) {
    if (this.cleared || !this.geo.isCell[i] || !document.querySelector('#game.on')) return;
    closePop();
    if (this.isFixed(i)) return;
    const cur = this.st.v[i];
    let nv;
    if (this.tool === 'E') { if (!cur) return; nv = 0; }
    else { const t = { W: 1, B: 2, P: 3 }[this.tool]; nv = cur === t ? 0 : t; }
    this.act((['けす', '白', '黒', '池'][nv]) + ' ' + this.cellName(i));
    this.st.hist.push([i, cur, nv]);
    this.set(i, nv, true);
  },
  set(i, nv, byUser) {
    const r = rec(this.q.id);
    this.st.v[i] = nv;
    this.syncSwap();
    if (nv && nv !== this.geo.sol[i]) r.nomiss = false;
    this.glow = null; this.msg = null;
    if (this.st.hint && this.st.hint.i === i) this.st.hint = null;
    // 違反
    const vio = this.geo.violations(this.st.v);
    const keys = new Set([...vio.redKeys, ...vio.blueKeys]);
    const newRed = vio.redKeys.some(k => !this.prevV.has(k)), newBlue = vio.blueKeys.some(k => !this.prevV.has(k));
    const newMark = vio.redKeys.some(k => k[0] === 'm' && !this.prevV.has(k));
    this.prevV = keys;
    if (byUser) {
      if (newRed || newBlue) {
        r.viols++; if (newMark) r.mk++; else if (newRed) r.red++; if (newBlue) r.blue++;
        this.st.chain = 0;
        if (newRed) Snd.play('angry_soft', 0.8); else Snd.play('lonely', 0.8);
      } else if (isCat(nv)) {
        this.st.chain++;
        this.wink(i);
      }
      if (nv === 1) Snd.ponW(); else if (nv === 2) Snd.ponB(); else if (nv === 3) Snd.pocha(); else Snd.pu();
    }
    if (isCat(nv) && this.board.cells[i]) { const c = this.board.cells[i]; c.classList.remove('justput'); void c.offsetWidth; c.classList.add('justput'); }
    save();
    this.render();
    this.checkClear();
  },
  // 猫0匹の問題：最初に置いた猫の色で、どちらの答え（そのまま／白黒入れ替え）かを決める
  syncSwap() {
    if (!this.q.swap) return;
    const g = this.geo, v = this.st.v;
    const cats = g.cells.filter(i => isCat(v[i]));
    if (cats.length !== 1) return;
    const want = v[cats[0]] !== g.sol[cats[0]];
    if (want) { g.flipSol(); this.st.flip = !this.st.flip; }
  },
  wink(i) {
    const col = this.st.v[i];
    if (!isCat(col)) return;
    for (const k of this.geo.nb[i]) if (this.st.v[k] === col) {
      this.winkTm[k] = Date.now() + 700;
    }
    setTimeout(() => this.render(), 720);
  },
  undo() {
    if (this.cleared) return;
    const h = this.st.hist.pop();
    if (!h) { toast('もどせる手がないよ'); return; }
    this.act('もどす');
    rec(this.q.id).undos++;
    const [i, prev] = h;
    this.st.v[i] = prev; this.glow = null; this.msg = null;
    this.syncSwap();
    const vio = this.geo.violations(this.st.v);
    this.prevV = new Set([...vio.redKeys, ...vio.blueKeys]);
    Snd.pu(); save(); this.render();
  },
  restart() {
    if (this.cleared) return;
    confirmBox('さいしょから？', '置いた猫をぜんぶ消すよ', 'けす', () => {
      this.act('さいしょから');
      rec(this.q.id).restarts++;
      this.st.v = this.geo.given.slice(); this.st.fixed = []; this.st.hist = []; this.st.chain = 0; this.st.hint = null;
      this.prevV = new Set(); this.glow = null; this.msg = null;
      Snd.pu(); save(); this.render();
    });
  },

  /* ---------- ヒント ---------- */
  hint(paid) {
    if (this.cleared) return;
    const r = rec(this.q.id), v = this.st.v, g = this.geo;
    // 小判を使うのは「新しいヒント」と「まちがい探し」のとき。光ったマスに猫を座らせる2回目は無料
    const h0 = this.st.hint;
    const isNew = g.cells.some(i => v[i] && v[i] !== g.sol[i]) || !(h0 && !v[h0.i]);
    if (isNew && !paid && !payHint(r, () => this.hint(true))) return;
    this.act('ヒント');
    r.hints++;
    // 1. 間違いがあれば先に教える
    const wrong = g.cells.filter(i => v[i] && v[i] !== g.sol[i]);
    if (wrong.length) {
      r.wrongHint++; r.hintKinds.push('ちがう');
      this.glow = { wrong };
      this.msg = { hachi: 'hachi_point', lines: [wrong.some(i => v[i] === 3) ? 'オレンジのマス、ちがうみたい。' : 'オレンジのマスの猫、ちがうみたい。'] };
      save(); this.render(); return;
    }
    // 2. 2回目：猫を座らせる
    const h = this.st.hint;
    if (h && !v[h.i]) {
      this.st.fixed.push(h.i);
      this.st.hist = this.st.hist.filter(x => x[0] !== h.i);
      this.st.hint = null;
      r.hintKinds.push('置く');
      this.set(h.i, h.col, false);
      (h.col === 1 ? Snd.ponW() : h.col === 2 ? Snd.ponB() : Snd.pocha());
      this.msg = { hachi: 'hachi_arms', lines: [h.col === 3 ? 'ここは<b>隠れた池</b>！ 見つけたよ。' : `ここは<b>${h.col === 1 ? '白' : '黒'}猫</b>！ 座らせたよ。`] };
      this.glow = { tgt: [h.i] };
      this.render(); return;
    }
    // 3. 1回目：手がかりを光らせる
    const known = learned();
    let ds = g.deductions(v, known);
    if (!ds.length) ds = g.deductions(v);
    let pick = null;
    if (ds.length) {
      const rank = { mark: 0, orth: 0, bocchi: 1, diag: 2, pond: 1, pondcount: 2 };
      let best = -Infinity; // 残りがナナメ・ぼっちだけで決まる場面でも必ず1つ選ぶ
      for (const d of ds) {
        const v2 = v.slice(); v2[d.i] = d.col;
        const score = g.deductions(v2, known).length * 10 - rank[d.why.kind];
        if (score > best) { best = score; pick = d; }
      }
    } else {
      const i = g.cells.find(k => !v[k]);
      if (i == null) return;
      pick = { i, col: g.sol[i], why: null };
    }
    this.st.hint = { i: pick.i, col: pick.col };
    const KN = { bocchi: 'ぼっち', diag: 'ナナメ', pond: '両方ダメ', pondcount: '池の数' };
    r.hintKinds.push(!pick.why ? 'その他' : KN[pick.why.kind] || (pick.why.kind === 'mark' ? (pick.why.sub === 'heart' ? 'ハート' : '稲妻')
      : pick.why.sub === 'pair' ? '2匹並び' : 'はさみ'));
    // まずは「どこが決まるか」だけ。理由は「どうして？」を押した人にだけ見せる
    this.glow = { tgt: [pick.i] };
    this.msg = { hachi: 'hachi_point', lines: ['光っているマスは、もう決まるよ。'],
      why: { lines: hintLines(pick), src: pick.why ? pick.why.src.concat(pick.nopond || []) : [], mark: pick.why && pick.why.mark } };
    save(); this.render();
  },
  demoGlow(kind) {
    const g = this.geo, v = this.st.v;
    if (kind === 'marks') {
      this.glow = { marks: g.marks.map(m => m.k) };
    } else if (kind === 'hidden') {
      const d = g.deductions(v).find(d => d.why.kind === 'pond');
      if (!d) return;
      this.glow = { tgt: [d.i], src: d.why.src };
    } else if (kind === 'shape') {
      const d = g.deductions(v).find(d => d.why.kind === 'diag') || g.deductions(v)[0];
      if (!d) return;
      this.glow = { tgt: [d.i], src: d.why.src };
    } else if (kind === 'pond') {
      this.glow = { pond: g.q.rows.flatMap((row, r) => [...row].map((x, c) => x === 'P' ? r * g.C + c : -1)).filter(x => x >= 0) };
    } else {
      const want = { line: 'orth', diag: 'diag', bocchi: 'bocchi' }[kind];
      const d = g.deductions(v).find(d => d.why.kind === want);
      if (!d) return;
      this.glow = { tgt: [d.i], src: d.why.src };
    }
    this.render();
    setTimeout(() => { if (this.glow && !this.msg) { this.glow = null; this.render(); } }, 3500);
  },

  /* ---------- 表示 ---------- */
  render() {
    if (!this.board) return;
    const v = this.st.v, g = this.geo;
    const vio = g.violations(v);
    const now = Date.now();
    const gl = this.glow || {};
    this.board.cells.forEach((cell, i) => {
      if (!cell || !g.isCell[i]) return;
      const red = vio.red.has(i), blue = vio.blue.has(i);
      cell.classList.toggle('red', red);
      cell.classList.toggle('blue', blue && !red);
      cell.classList.toggle('fixed', !!this.isFixed(i));
      cell.classList.toggle('wrong', !!(gl.wrong && gl.wrong.includes(i)));
      cell.classList.toggle('gsrc', !!(gl.src && gl.src.includes(i)) && !red && !blue);
      cell.classList.toggle('gtgt', !!(gl.tgt && gl.tgt.includes(i)));
      cell.classList.toggle('pond', v[i] === 3);   // 見つけた隠れた池
      cell.classList.toggle('found', v[i] === 3);
      const face = this.cleared ? 'happy' : red ? 'angry' : blue ? 'sad' : (this.winkTm[i] > now ? 'wink' : 'normal');
      setCat(cell, v[i], face);
    });
    if (gl.pond) this.board.cells.forEach((cell, i) => cell && cell.classList.toggle('gpond', gl.pond.includes(i)));
    else this.board.cells.forEach(cell => cell && cell.classList.remove('gpond'));
    (this.board.marks || []).forEach((m, k) => {
      m.classList.toggle('bad', vio.markBad.has(k));
      m.classList.toggle('glow', !!(gl.marks && gl.marks.includes(k)) || gl.mark === k);
    });
    // 隠れた池：あと何こ
    if (g.hidden) {
      const left = g.pondsLeft(v);
      $('#palPn').textContent = left >= 0 ? `あと${left}` : '多すぎ';
      $('#palP').classList.toggle('over', left < 0);
    }
    // メッセージ
    const box = $('#gMsg');
    if (this.cleared) box.innerHTML = '<span class="line red" style="font-size:24px">できた！</span>';
    else if (this.msg) {
      box.innerHTML = `<div class="hachi"><img src="${IMG}${this.msg.hachi}.png" alt=""><div class="bubble">${this.msg.lines.map(l => `<div>${l}</div>`).join('')}` +
        (this.msg.why ? '<button class="why-btn">どうして？</button>' : '') + '</div></div>';
    } else if (vio.markBad.size && !vio.tri) box.innerHTML = '<span class="line red">シャーッ！ ハートは同じ色、稲妻はちがう色</span>';
    else if (vio.red.size) box.innerHTML = '<span class="line red">シャーッ！ 赤いマスで3匹並んでるよ</span>';
    else if (vio.blue.size) {
      const cols = new Set([...vio.blue].map(i => v[i]));
      const who = cols.size === 1 ? ([...cols][0] === 1 ? '白猫' : '黒猫') : '同じ色の猫';
      box.innerHTML = `<span class="line blue">さみしい… まわり8マスに${who}がいないよ</span>`;
    }
    else if (this.st.chain >= 3) box.innerHTML = `<span class="chain">連鎖 ${this.st.chain}</span>`;
    else box.innerHTML = '';
  },

  /* ---------- クリア ---------- */
  checkClear() {
    const g = this.geo, v = this.st.v;
    if (!g.cells.every(i => v[i])) return;
    const vio = g.violations(v);
    if (vio.red.size || vio.blue.size) return;
    if (g.hidden && g.pondsLeft(v) !== 0) return; // 隠れた池をぜんぶ見つけたら
    this.cleared = true;
    const t = this.elapsed();
    this.st.final = t;
    this.clockRun(false);
    const r = rec(this.q.id);
    const firstClear = !r.cleared;
    r.cleared = true; r.clears++; r.time = Math.round(t / 1000); r.clearedAt = new Date().toISOString();
    const pt = 10 + (r.viols === 0 ? 10 : 0) + (r.hints === 0 ? 5 : 0) + Math.max(0, g.R - 4) * 2;
    const koban = firstClear && r.nomiss && S.koban < KOBAN_MAX ? 1 : 0;
    if (firstClear) { S.pt += pt; S.koban += koban; }
    this.result = { t, pt, koban, viols: r.viols, hints: r.hints, nomiss: r.nomiss };
    delete S.play[this.q.id];
    S.cur = Math.min(this.idx + 1, P.length);
    save();
    this.glow = null; this.msg = null;
    this.board.el.classList.add('cleared');
    this.board.cells.forEach((c, i) => { if (c) { const im = c.firstElementChild; if (im) im.style.animationDelay = (-(i * 0.137) % 0.6) + 's'; } });
    this.render();
    $('#gTime').textContent = fmt(t);
    Snd.play(Math.random() < 0.5 ? 'clear1' : 'clear2', 0.9);
    setTimeout(() => Iris.run(this.board.el, () => showClear(this), () => $('#cBoard')), 1400);
  },
};
function hintLines(d) {
  const c = d.col === 1 ? '白' : '黒', o = d.col === 1 ? '黒' : '白';
  if (!d.why) return [d.col === 3 ? 'ここは<b>隠れた池</b>だよ。' : `ここは<b>${c}猫</b>だよ。`];
  const w = d.why;
  if (w.kind === 'pond') return ['白猫を置いても黒猫を置いてもダメ。', 'だからここは<b>隠れた池</b>！'];
  if (w.kind === 'pondcount') return ['池にできるマスは、もうここだけ。', '残りの隠れた池と同じ数だから<b>池</b>！'];
  const lines = hintLines2(d, c, o);
  if (d.nopond) lines.push('池にすると、となりの猫がひとりぼっち。');
  return lines;
}
function hintLines2(d, c, o) {
  const w = d.why;
  if (w.kind === 'mark' && w.sub === 'heart') return ['ハートでつながったマスは同じ色。', `となりが${c}猫だから<b>${c}猫</b>！`];
  if (w.kind === 'mark') return ['稲妻でつながったマスはちがう色。', `となりが${o}猫だから<b>${c}猫</b>！`];
  if (w.kind === 'orth' && w.sub === 'pair') return [`${o}猫が2匹並んでるよ。`, `${o}猫だとケンカだから<b>${c}猫</b>！`];
  if (w.kind === 'orth') return [`${o}猫と${o}猫のあいだ。`, `${o}猫だと3匹並ぶから<b>${c}猫</b>！`];
  if (w.kind === 'diag') return ['ナナメも見て。', `${o}猫がナナメに並んでるから<b>${c}猫</b>！`];
  if (w.sub === 'other') return [`この${c}猫のまわりの空きはここだけ。`, `<b>${c}猫</b>を置かないとひとりぼっち！`];
  return [`まわりは全部${c}猫。`, `${o}猫だとひとりぼっちだから<b>${c}猫</b>！`];
}
function fmt(ms) { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

$$('.pal').forEach(b => b.addEventListener('click', () => Game.setTool(b.dataset.tool)));
$('#gUndo').onclick = () => Game.undo();
$('#gMsg').addEventListener('click', (e) => {
  if (!e.target.closest('.why-btn') || !Game.msg || !Game.msg.why) return;
  const r = rec(Game.q.id), w = Game.msg.why;
  r.whys = (r.whys || 0) + 1;
  if (r.hintKinds.length) r.hintKinds[r.hintKinds.length - 1] += '(理由)';
  Game.glow = { tgt: (Game.glow && Game.glow.tgt) || [], src: w.src, mark: w.mark };
  Game.msg = { hachi: Game.msg.hachi, lines: w.lines };
  save(); Game.render();
});
$('#gHint').onclick = () => Game.hint();
$('#gRestart').onclick = () => Game.restart();
$('#gRule').onclick = () => { if (Game.q) { const r = rec(Game.q.id); r.rules = (r.rules || 0) + 1; save(); } showRules(); };
$('#gHome').onclick = () => goHome();

/* ================= クリア画面 ================= */
function showClear(G) {
  const res = G.result, q = G.q;
  $('#cNo').textContent = `${G.geo.R}×${G.geo.C}　第${G.idx + 1}問`;
  const badge = [];
  if (res.viols === 0) badge.push('お手付きなし');
  if (res.hints === 0) badge.push('ヒントなし');
  $('#cBadge').textContent = badge.join('・');
  $('#cTime').textContent = fmt(res.t);
  $('#cViol').textContent = res.viols;
  $('#cHints').textContent = res.hints;
  $('#cPt').textContent = `+${res.pt} pt`;
  $('#cPtSub').textContent = `ごうけい ${S.pt} pt`;
  $('#cKoban').classList.toggle('off', !res.koban);
  const b = buildBoard(q.sol, 264, q.stage);
  const vals = { W: 1, B: 2 };
  q.sol.forEach((row, r) => [...row].forEach((ch, c) => {
    const cell = b.cells[r * row.length + c];
    if (cell && vals[ch]) setCat(cell, vals[ch], Math.random() < 0.12 ? 'wink' : 'happy');
  }));
  addMarks(b, q.marks, q.sol[0].length);
  $('#cBoard').innerHTML = ''; $('#cBoard').appendChild(b.el);
  $('#cNext').textContent = G.idx + 1 < P.length ? 'つぎへ' : 'おわり';
  show('clear');
  Ads.preInter();
}
$('#cNext').onclick = async () => {
  if (Ads.busy) return;
  await Ads.inter(); // クリアのあと、前の広告から3分以上たっていれば
  if (S.cur < P.length) Iris.run($('#cBoard'), () => Game.open(S.cur), () => $('#gBoard'));
  else goHome();
};
$('#cHome').onclick = () => goHome();

/* ================= ホーム ================= */
function goHome() {
  show('home');
  const n = S.cur;
  $('#playSub').textContent = n >= P.length ? 'ぜんぶクリア！ありがとう' : (n === 0 && !S.play[P[0].id]) ? '第1問から' : `つづきから 第${n + 1}問`;
  fitScreens();
}
function buildHomeBoard() {
  const rows = ['WWBB', 'BBWW', 'WWBB'];
  const b = buildBoard(rows, 334);
  rows.forEach((row, r) => [...row].forEach((ch, c) => setCat(b.cells[r * 4 + c], ch === 'W' ? 1 : 2, 'normal')));
  $('#homeBoard').appendChild(b.el);
}
$('#btnPlay').onclick = () => {
  Snd.unlock(); Snd.meow();
  if (S.cur >= P.length) { toast('全問クリア！ ログを送ってね'); return; }
  Iris.run($('#btnPlay img'), () => Game.open(S.cur), () => $('#gBoard'));
};
$$('.h-nav button').forEach(b => b.onclick = () => {
  Snd.unlock(); Snd.meow();
  if (b.dataset.act === 'settings') { syncSwitches(); Shop.render(); show('settings'); }
  else toast('テスト版ではまだ使えないよ');
});

/* ================= せってい・ログ ================= */
$('#sHome').onclick = () => goHome();
$('#sLog').onclick = () => { $('#logText').value = buildLog(); show('log'); };
$('#lBack').onclick = () => { syncSwitches(); show('settings'); };
$('#sReset').onclick = () => confirmBox('記録を消す？', '進み具合とログがぜんぶ消えるよ', '消す', () => {
  const keep = S.settings, noads = S.noads; localStorage.removeItem(KEY); S = load(); S.settings = keep; S.noads = noads;
  save(); toast('消したよ');
});
function logWithMemo() {
  const memo = $('#logMemo').value.trim();
  return (memo ? `【感想】\n${memo}\n\n` : '') + $('#logText').value;
}
$('#lSend').onclick = async () => {
  const txt = logWithMemo();
  // スマホアプリ（Capacitor）ではアプリの共有機能を使う（AndroidのアプリではWebの共有が動かないため）
  const capShare = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins.Share;
  if (capShare) {
    try { await capShare.share({ title: 'ネコだらけ 感想とログ', text: txt, dialogTitle: '感想とログを送る' }); return; }
    catch (e) { if (/cancel/i.test(String(e && (e.message || e)))) return; }
  }
  if (navigator.share) {
    try { await navigator.share({ title: 'ネコだらけ 感想とログ', text: txt }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  $('#lCopy').onclick();
};
$('#lCopy').onclick = async () => {
  const txt = logWithMemo();
  let ok = false;
  try { await navigator.clipboard.writeText(txt); ok = true; } catch (e) {}
  if (!ok) {
    const ta = $('#logText'); ta.focus(); ta.select(); ta.setSelectionRange(0, txt.length);
    try { ok = document.execCommand('copy'); } catch (e) {}
  }
  toast(ok ? 'コピーしたよ' : 'うまくコピーできませんでした');
};
function buildLog() {
  const d = new Date(), pad = (x) => String(x).padStart(2, '0');
  const ds = (t) => `${t.getMonth() + 1}/${t.getDate()} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  const sec = (s) => Math.floor(s / 60) + ':' + pad(s % 60);
  const ua = navigator.userAgent.match(/(iPhone|iPad|Android)[^;)]*/);
  const app = window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() ? `・アプリ(${Capacitor.getPlatform()})` : '';
  const out = [`ネコだらけ テストログ ${VERSION}${app}`, `書き出し ${ds(d)}　端末 ${ua ? ua[0] : 'PC'}${matchMedia('(display-mode: standalone)').matches ? '（ホーム画面）' : ''}`,
    `クリア ${clearedCount()}/${P.length}問　ポイント ${S.pt}　小判 ${S.koban}　動画ヒント ${S.adHints || 0}回${S.noads ? '　広告なし購入済み' : ''}`, ''];
  P.forEach((q, k) => {
    const r = S.rec[q.id]; const pl = S.play[q.id];
    if (!r || (!r.cleared && (!pl || pl.start == null) && !r.hints)) return;
    const size = `${q.rows.length}×${q.rows[0].length}`;
    let t;
    if (r.cleared) t = `クリア ${sec(r.time)}`;
    else t = `とちゅう ${sec(Math.round((pl && pl.start != null ? pl.tc - pl.start : 0) / 1000))}`;
    out.push(`■第${k + 1}問 ${size} ${t}${r.cleared && r.nomiss ? ' ノーミス' : ''}`);
    out.push(`  ヒント${r.hints} 違反${r.viols}(並び${r.red}/ぼっち${r.blue}${r.mk ? '/印' + r.mk : ''}) 戻す${r.undos} 最初から${r.restarts}` +
      (r.firstWait != null && r.firstWait >= 10 ? ` 最初の一手まで${r.firstWait}秒` : '') +
      (r.tutSec ? ` 案内${r.tutSec}秒` : '') + (r.rules ? ` ？${r.rules}回` : ''));
    if (r.hintKinds.length) out.push(`  ヒント内容: ${r.hintKinds.join('、')}`);
    r.stalls.forEach(s => out.push(`  止まった: ${sec(s.at)}から${s.gap}秒 (${s.filled}/${s.total}マス) → ${s.next}  盤面 ${s.board}`));
  });
  out.push('', '盤面の見方: W=白 B=黒 P=池 p=見つけた隠れた池 .=空き（行を/で区切り）');
  return out.join('\n');
}

/* ================= 小判・広告・課金 ================= */
// 設計書：ヒントは小判1枚。小判がなければ動画広告1本で1回。「広告なし」を買った人は小判なしで使い放題。
// 練習（第1〜5問）のヒントは無料。バナーと全画面広告は10問クリアするまで出さない。
const NATIVE = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
const PLAT = NATIVE ? Capacitor.getPlatform() : 'web';
const KOBAN_MAX = 10, FREE_HINT_UPTO = 5, AD_FREE_UPTO = 10, INTER_GAP = 3 * 60 * 1000;
const NOADS_ID = 'com.kotogramico.nekodarake.remove_ads';
const AD_TESTING = true; // 本番に出すときは false にして、下の広告IDを自分のものに差しかえる
const AD_IDS = { // いまは Google のテスト広告ID
  ios: { banner: 'ca-app-pub-3940256099942544/2435281174', inter: 'ca-app-pub-3940256099942544/4411468910', reward: 'ca-app-pub-3940256099942544/1712485313' },
  android: { banner: 'ca-app-pub-3940256099942544/9214589741', inter: 'ca-app-pub-3940256099942544/1033173712', reward: 'ca-app-pub-3940256099942544/5224354917' },
};
function clearedCount() { return P.filter(q => S.rec[q.id] && S.rec[q.id].cleared).length; }
function today() { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }
function loginBonus() {
  if (S.kobanV !== 1) { S.kobanV = 1; S.koban = Math.max(S.koban || 0, 3); } // 前からの人にも最初の3枚
  const t = today();
  if (S.lastLogin === t) return;
  const first = !S.lastLogin; S.lastLogin = t;
  if (!first && S.koban < KOBAN_MAX) { S.koban++; setTimeout(() => toast('ログインボーナス　小判を1枚もらったよ'), 700); }
  save();
}
function hintFree() { return S.noads || Game.idx < FREE_HINT_UPTO; }
function updateHintBadge() {
  const e = $('#gKoban'); if (!e) return;
  e.classList.toggle('free', hintFree());
  e.querySelector('span').textContent = hintFree() ? (S.noads ? '∞' : '無料') : S.koban;
}
// ヒントを使ってよければ true。小判がないときは動画の案内を出して false（見終わったら go を呼ぶ）
function payHint(r, go) {
  if (hintFree()) return true;
  if (S.koban > 0) { S.koban--; r.kobanUsed = (r.kobanUsed || 0) + 1; save(); updateHintBadge(); return true; }
  const extra = NATIVE ? '<br><small>「せってい」で広告を消すと<br>ヒントは使い放題になるよ。</small>' : '';
  modal(`<p class="m-title"><img src="${IMG}koban.png" alt="" style="width:28px;vertical-align:-6px"> 小判がないよ</p>
    <div class="m-line">動画を1本見ると、ヒントを1回使えるよ。<br><small>小判は、毎日のログインと<br>お手付きなしのクリアでもらえるよ。</small>${extra}</div>`,
    [{ label: 'やめる' }, { label: '動画を見る', main: true, fn: async () => {
      if (await Ads.reward()) { r.adHints = (r.adHints || 0) + 1; S.adHints = (S.adHints || 0) + 1; save(); go(); }
    } }]);
  return false;
}

const Ads = {
  ready: false, bannerOn: false, shown: false, h: 0, busy: false, lastInter: Date.now(), interP: null,
  get P() { return NATIVE && Capacitor.Plugins.AdMob; },
  ids() { return AD_IDS[PLAT]; },
  async init() {
    if (!this.P) return;
    try {
      await this.P.initialize({ initializeForTesting: AD_TESTING, maxAdContentRating: 'General', tagForChildDirectedTreatment: false, tagForUnderAgeOfConsent: false });
      try { // ヨーロッパなどで必要な同意画面
        const c = await this.P.requestConsentInfo();
        if (c.isConsentFormAvailable && c.status === 'REQUIRED') await this.P.showConsentForm();
      } catch (e) {}
      this.P.addListener('bannerAdSizeChanged', (s) => { this.h = (s && s.height) || 0; this.pad(); });
      this.ready = true;
      this.update();
    } catch (e) { console.log('AdMob init', e); }
  },
  want() { return this.ready && !S.noads && (screen === 'home' || screen === 'game') && clearedCount() >= AD_FREE_UPTO; },
  pad() {
    const v = this.bannerOn && this.h ? this.h + 'px' : '0px';
    if (document.documentElement.style.getPropertyValue('--ad') === v) return;
    document.documentElement.style.setProperty('--ad', v);
    fitScreens();
  },
  async update() {
    if (!this.P || !this.ready) return;
    const want = this.want();
    if (want === this.bannerOn) return;
    this.bannerOn = want;
    this.pad();
    try {
      if (!want) await this.P.hideBanner();
      else if (this.shown) await this.P.resumeBanner();
      else { this.shown = true; await this.P.showBanner({ adId: this.ids().banner, adSize: 'ADAPTIVE_BANNER', position: 'BOTTOM_CENTER', margin: 0, isTesting: AD_TESTING }); }
    } catch (e) { console.log('banner', e); }
  },
  wantInter() { return this.ready && !S.noads && clearedCount() > AD_FREE_UPTO && Date.now() - this.lastInter >= INTER_GAP; },
  preInter() { // クリア画面を見ている間に読みこんでおく
    if (!this.wantInter() || this.interP) return;
    this.interP = this.P.prepareInterstitial({ adId: this.ids().inter, isTesting: AD_TESTING }).then(() => true, () => false);
  },
  async inter() {
    if (!this.wantInter() || !this.interP) return;
    const ok = await this.interP; this.interP = null;
    if (!ok) return;
    await this.full(() => this.P.showInterstitial(), ['interstitialAdDismissed', 'interstitialAdFailedToShow']);
    this.lastInter = Date.now();
  },
  // 全画面の広告を出して、閉じられるまで待つ（その間はBGMを止める）
  async full(showFn, endEvents, extra) {
    this.busy = true; Snd.updateBgm(); if (screen === 'game') Game.clockRun(false);
    const hs = [];
    try {
      await new Promise(async (done) => {
        for (const ev of endEvents) hs.push(await this.P.addListener(ev, () => done()));
        for (const [ev, fn] of extra || []) hs.push(await this.P.addListener(ev, fn));
        try { await showFn(); } catch (e) { done(); }
      });
    } finally {
      hs.forEach(h => h.remove());
      this.busy = false; Snd.updateBgm(); if (screen === 'game') Game.clockRun(!document.hidden);
    }
  },
  async reward() {
    if (!this.P) { // Web版（試遊）は動画のかわりにお知らせだけ
      return new Promise(ok => modal('<p class="m-title">動画広告</p><div class="m-line">アプリ版では、ここで<br>動画広告が流れるよ。<br><small>テスト版なので、このままヒントを使えるよ。</small></div>',
        [{ label: 'ヒントを使う', main: true, fn: () => ok(true) }]));
    }
    if (!this.ready) { toast('動画を読みこめなかったよ。通信を確かめてね'); return false; }
    toast('動画を読みこみ中…');
    try { await this.P.prepareRewardVideoAd({ adId: this.ids().reward, isTesting: AD_TESTING }); }
    catch (e) { toast('動画を読みこめなかったよ。少したってからためしてね'); return false; }
    let got = false;
    await this.full(async () => { const r = await this.P.showRewardVideoAd(); if (r) got = true; },
      ['onRewardedVideoAdDismissed', 'onRewardedVideoAdFailedToShow'], [['onRewardedVideoAdReward', () => { got = true; }]]);
    if (!got) toast('最後まで見るとヒントが使えるよ');
    return got;
  },
};

const Shop = {
  price: '', ok: false,
  get P() { return NATIVE && Capacitor.Plugins.NativePurchases; },
  async init() {
    if (!this.P) return;
    $('#sShop').hidden = false;
    try {
      const r = await this.P.getProducts({ productIdentifiers: [NOADS_ID], productType: 'inapp' });
      const p = r && r.products && r.products[0];
      if (p) { this.price = p.priceString; this.ok = true; }
    } catch (e) { console.log('products', e); }
    try { this.P.addListener('transactionUpdated', (t) => { if (this.owns([t])) this.grant(true); }); } catch (e) {}
    await this.check();
    this.render();
  },
  owns(list) {
    return (list || []).some(t => t && t.productIdentifier === NOADS_ID &&
      (PLAT !== 'android' || t.purchaseState == null || String(t.purchaseState) === '1') && !t.revocationDate);
  },
  async check() {
    try { const r = await this.P.getPurchases({ productType: 'inapp' }); if (this.owns(r && r.purchases)) this.grant(false); } catch (e) {}
  },
  grant(say) {
    const was = S.noads; S.noads = true; save();
    Ads.update(); updateHintBadge(); this.render();
    if (say && !was) toast('ありがとう！ 広告を消したよ');
  },
  render() {
    const e = $('#sNoAds'); if (!e) return;
    e.querySelector('span').innerHTML = S.noads ? '広告なし <small>（ありがとう！）</small>' : `広告を消す <small>${this.price || ''}</small>`;
  },
  ask() {
    if (S.noads) { toast('もう広告は消えているよ。ありがとう！'); return; }
    if (!this.ok) { toast('いまは買えないよ。少したってからためしてね'); return; }
    modal(`<p class="m-title">広告を消す</p><div class="m-line">バナーとクリア後の広告が出なくなるよ。<br>ヒントも、小判なしで使い放題に。<br><small>1回買えば、ずっとそのまま（買い切り）。</small></div>`,
      [{ label: 'やめる' }, { label: `${this.price}で買う`, main: true, fn: () => this.buy() }]);
  },
  async buy() {
    try {
      const t = await this.P.purchaseProduct({ productIdentifier: NOADS_ID, productType: 'inapp', quantity: 1 });
      if (this.owns([t])) this.grant(true); else toast('お支払いの確認を待っているよ');
    } catch (e) { if (!/cancel/i.test(String(e && (e.message || e)))) toast('買えなかったよ。少したってからためしてね'); }
  },
  async restore() {
    try { await this.P.restorePurchases(); } catch (e) {}
    await this.check();
    toast(S.noads ? '購入を復元したよ' : '復元できる購入が見つからなかったよ');
  },
};
// 広告のテスト用（AD_TESTING のときだけ）：「テスト版」の文字を5回たたくと、10問クリアした状態にして小判を0枚にする
let devTaps = [];
$('.h-trial').onclick = () => {
  if (!AD_TESTING) return;
  devTaps = devTaps.filter(t => Date.now() - t < 10000).concat(Date.now());
  if (devTaps.length < 5) return;
  devTaps = [];
  P.slice(0, AD_FREE_UPTO).forEach(q => { rec(q.id).cleared = true; });
  S.cur = Math.max(S.cur, AD_FREE_UPTO); S.koban = 0; Ads.lastInter = 0; save();
  goHome(); toast('広告テスト：10問クリア・小判0枚にしたよ');
};
$('#sNoAds').onclick = () => Shop.ask();
$('#sRestore').onclick = () => Shop.restore();

/* ================= アプリの裏表 ================= */
document.addEventListener('visibilitychange', () => {
  if (screen === 'game') Game.clockRun(!document.hidden && !$('#modal.on'));
  Snd.updateBgm();
  if (document.hidden) save();
});
addEventListener('pagehide', () => { if (screen === 'game') Game.clockRun(false); save(); });

/* ================= 起動 ================= */
(function boot() {
  buildHomeBoard();
  syncSwitches();
  if (/[?&]reset/.test(location.search)) { // 作者の確認用: ?reset で記録を消して第1問から（案内も最初から）
    const keep = S.settings; localStorage.removeItem(KEY); S = load(); S.settings = keep; save();
    history.replaceState(null, '', location.pathname); setTimeout(() => toast('記録を消して第1問からにしたよ'), 300);
  }
  const m = location.search.match(/[?&]q=(\d+)/); // 作者の確認用: ?q=5 で第5問へ
  if (m) { const k = Math.max(1, Math.min(P.length, +m[1])) - 1; S.cur = k; save(); history.replaceState(null, '', location.pathname); }
  loginBonus();
  goHome();
  Ads.init(); Shop.init();
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.Capacitor) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
