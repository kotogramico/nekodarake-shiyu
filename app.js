'use strict';
/* ネコだらけ 試遊版 */
const VERSION = 'trial-11';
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
  return { v: 1, settings: { bgm: true, se: true }, cur: 0, rec: {}, play: {}, seen: {}, pt: 0, koban: 0, firstOpen: Date.now() };
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
function rec(id) {
  return (S.rec[id] ||= { time: 0, hints: 0, viols: 0, red: 0, blue: 0, undos: 0, restarts: 0, wrongHint: 0,
    cleared: false, nomiss: true, stalls: [], hintKinds: [], firstWait: null, clears: 0 });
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
    if (S.settings.bgm && !document.hidden) { const p = this.bgm.play(); if (p) p.catch(() => {}); }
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
function offsetPoly(pts, d) {
  const n = pts.length;
  return pts.map((v, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const e1 = [Math.sign(v[0] - a[0]), Math.sign(v[1] - a[1])], e2 = [Math.sign(b[0] - v[0]), Math.sign(b[1] - v[1])];
    const n1 = [e1[1], -e1[0]], n2 = [e2[1], -e2[0]];
    return [v[0] + d * (n1[0] + n2[0]), v[1] + d * (n1[1] + n2[1])];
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
/* rows: ['W.P#', ...]  # = 盤面の外, P = 池 */
function buildBoard(rows, width) {
  const R = rows.length, C = rows[0].length;
  const pad = Math.max(14, Math.min(20, width * 0.055)), g = 2;
  const s = Math.floor(((width - 2 * pad - (C - 1) * g) / C) * 2) / 2;
  const W = 2 * pad + C * s + (C - 1) * g, H = 2 * pad + R * s + (R - 1) * g;
  const el = document.createElement('div'); el.className = 'board';
  el.style.width = W + 'px'; el.style.height = H + 'px';
  const mask = rows.map(row => [...row].map(ch => ch !== '#'));
  const loop = outlineLoop(mask).map(([k, j]) => [pad - g / 2 + k * (s + g), pad - g / 2 + j * (s + g)]);
  const base = pad - g / 2;
  const id = 'felt' + (++feltId);
  const sd = Math.max(6, pad * 0.47);
  el.innerHTML = `<svg width="${W}" height="${H}" aria-hidden="true"><defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="420" height="420"><image href="${IMG}felt_sheet_grass.jpg" width="420" height="420"/></pattern></defs>
    <path d="${roundedPath(offsetPoly(loop, base - 1.5), 18)}" fill="#AAB98F"/>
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
function catSrc(v, face) { return IMG + 'cat_' + (v === 1 ? 'w' : 'b') + '_' + face + '.png'; }
function setCat(cell, v, face) {
  let img = cell.firstElementChild;
  if (!v) { if (img) img.remove(); return; }
  const src = catSrc(v, face);
  if (!img) { img = document.createElement('img'); img.alt = v === 1 ? '白猫' : '黒猫'; cell.appendChild(img); }
  if (img.getAttribute('src') !== src) img.setAttribute('src', src);
}

/* ================= ルール（判定・推理） ================= */
const ALL_KINDS = new Set(['orth', 'diag', 'bocchi']);
// これまでに案内したルール（ヒントや？の絵は、まだ習っていないルールを使わない）
function learned() {
  const k = new Set(['orth']);
  if (S.seen.diag) k.add('diag');
  if (S.seen.bocchi) k.add('bocchi');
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
    this.sol = []; const ch = { W: 1, B: 2 };
    q.sol.forEach((row, r) => [...row].forEach((x, c) => this.sol[r * this.C + c] = ch[x] || 0));
    this.given = []; q.rows.forEach((row, r) => [...row].forEach((x, c) => this.given[r * this.C + c] = ch[x] || 0));
  }
  violations(v) {
    const red = new Set(), blue = new Set(), redKeys = [], blueKeys = [];
    for (const t of this.triples) if (v[t[0]] && v[t[0]] === v[t[1]] && v[t[1]] === v[t[2]]) {
      red.add(t[0]); red.add(t[1]); red.add(t[2]); redKeys.push('t' + t.k);
    }
    for (const i of this.cells) {
      if (!v[i]) continue;
      const nb = this.nb[i];
      if (nb.every(k => v[k]) && !nb.some(k => v[k] === v[i])) { blue.add(i); blueKeys.push('b' + i); }
    }
    return { red, blue, redKeys, blueKeys };
  }
  // i に col を置くと即違反になる理由
  whyBad(v, i, col, allow = ALL_KINDS) {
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
      if (v[x] && v[x] !== col && !this.nb[x].some(k => v[k] === v[x]) && this.nb[x].every(k => k === i || v[k]))
        return { kind: 'bocchi', sub: 'other', src: [x] };
    }
    if (this.nb[i].every(k => v[k]) && !this.nb[i].some(k => v[k] === col))
      return { kind: 'bocchi', sub: 'self', src: this.nb[i].slice() };
    return null;
  }
  deductions(v, allow = ALL_KINDS) {
    const out = [];
    for (const i of this.cells) {
      if (v[i]) continue;
      const bw = this.whyBad(v, i, 1, allow), bb = this.whyBad(v, i, 2, allow);
      if (bw && !bb) out.push({ i, col: 2, why: bw });
      else if (bb && !bw) out.push({ i, col: 1, why: bb });
    }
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
  center(el) {
    const a = $('#app').getBoundingClientRect();
    if (!el || !el.getBoundingClientRect) return [a.width / 2, a.height / 2];
    const r = el.getBoundingClientRect();
    if (!r.width) return [a.width / 2, a.height / 2];
    return [r.left + r.width / 2 - a.left, r.top + r.height / 2 - a.top];
  },
  radius([x, y]) { // 画面の四隅まで届く大きさ
    const a = $('#app').getBoundingClientRect();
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
};
const TUT = {
  intro: { title: 'マスを猫でうめよう', hachi: 'hachi_point', lines: ['空いているマスぜんぶに、', '白猫か黒猫を置いていくパズルだよ。', '下のボタンで猫をえらんで、マスをタッチ。', 'ルールを守ってうめたらクリア！'] },
  line: { title: '3匹並ぶとケンカ！', lines: ['同じ色の猫がタテに3匹並ぶとケンカ。', 'ヨコに3匹並んでもケンカだよ。', '2匹までならなかよし！'] },
  diag1: { title: 'ナナメもなかよし', lines: ['同じ色の猫がナナメにとなり合うのも、', 'なかよしのペアだよ。'] },
  diag: { title: 'ナナメ3匹もケンカ！', lines: ['でも、ナナメに3匹並ぶとケンカ。', 'ナナメの並びも見てね。'] },
  bocchi: { title: 'ぼっちはさみしい', lines: ['まわり8マスに同じ色の猫がいないと、', 'ひとりぼっちでさみしくなっちゃう。', '角の猫に気をつけて！'] },
  pond: { title: '池があるよ', lines: ['池には猫を置けないよ。', '池をはさむと並びは切れる。', '池は仲間にも数えないよ。'] },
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
    const id = this.q.id;
    if (!S.play[id]) S.play[id] = { v: this.geo.given.slice(), fixed: [], hist: [], tc: 0, start: null, last: 0, chain: 0, hint: null };
    this.st = S.play[id]; rec(id);
    S.cur = idx; save();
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
      const pre = { line: S.seen.intro ? [] : ['intro'], diag: ['diag1'] }[tut] || [];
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
    this.board = buildBoard(this.q.rows, size); this.board.w = size;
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
    const ch = ['.', 'W', 'B'];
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
    else { const t = this.tool === 'W' ? 1 : 2; nv = cur === t ? 0 : t; }
    this.act((nv === 1 ? '白' : nv === 2 ? '黒' : 'けす') + ' ' + this.cellName(i));
    this.st.hist.push([i, cur, nv]);
    this.set(i, nv, true);
  },
  set(i, nv, byUser) {
    const r = rec(this.q.id);
    this.st.v[i] = nv;
    if (nv && nv !== this.geo.sol[i]) r.nomiss = false;
    this.glow = null; this.msg = null;
    if (this.st.hint && this.st.hint.i === i) this.st.hint = null;
    // 違反
    const vio = this.geo.violations(this.st.v);
    const keys = new Set([...vio.redKeys, ...vio.blueKeys]);
    const newRed = vio.redKeys.some(k => !this.prevV.has(k)), newBlue = vio.blueKeys.some(k => !this.prevV.has(k));
    this.prevV = keys;
    if (byUser) {
      if (newRed || newBlue) {
        r.viols++; if (newRed) r.red++; if (newBlue) r.blue++;
        this.st.chain = 0;
        if (newRed) Snd.play('angry_soft', 0.8); else Snd.play('lonely', 0.8);
      } else if (nv) {
        this.st.chain++;
        this.wink(i);
      }
      if (nv === 1) Snd.ponW(); else if (nv === 2) Snd.ponB(); else Snd.pu();
    }
    if (nv && this.board.cells[i]) { const c = this.board.cells[i]; c.classList.remove('justput'); void c.offsetWidth; c.classList.add('justput'); }
    save();
    this.render();
    this.checkClear();
  },
  wink(i) {
    const col = this.st.v[i];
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
  hint() {
    if (this.cleared) return;
    const r = rec(this.q.id), v = this.st.v, g = this.geo;
    this.act('ヒント');
    r.hints++;
    // 1. 間違いがあれば先に教える
    const wrong = g.cells.filter(i => v[i] && v[i] !== g.sol[i]);
    if (wrong.length) {
      r.wrongHint++; r.hintKinds.push('ちがう');
      this.glow = { wrong };
      this.msg = { hachi: 'hachi_point', lines: ['オレンジのマスの猫、ちがうみたい。'] };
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
      (h.col === 1 ? Snd.ponW() : Snd.ponB());
      this.msg = { hachi: 'hachi_arms', lines: [`ここは<b>${h.col === 1 ? '白' : '黒'}猫</b>！ 座らせたよ。`] };
      this.glow = { tgt: [h.i] };
      this.render(); return;
    }
    // 3. 1回目：手がかりを光らせる
    const known = learned();
    let ds = g.deductions(v, known);
    if (!ds.length) ds = g.deductions(v);
    let pick = null;
    if (ds.length) {
      const rank = { orth: 0, bocchi: 1, diag: 2 };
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
    r.hintKinds.push(pick.why ? (pick.why.kind === 'bocchi' ? 'ぼっち' : pick.why.kind === 'diag' ? 'ナナメ' : pick.why.sub === 'pair' ? '2匹並び' : 'はさみ') : 'その他');
    // まずは「どこが決まるか」だけ。理由は「どうして？」を押した人にだけ見せる
    this.glow = { tgt: [pick.i] };
    this.msg = { hachi: 'hachi_point', lines: ['光っているマスは、もう決まるよ。'],
      why: { lines: hintLines(pick), src: pick.why ? pick.why.src : [] } };
    save(); this.render();
  },
  demoGlow(kind) {
    const g = this.geo, v = this.st.v;
    if (kind === 'pond') {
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
      const face = this.cleared ? 'happy' : red ? 'angry' : blue ? 'sad' : (this.winkTm[i] > now ? 'wink' : 'normal');
      setCat(cell, v[i], face);
    });
    if (gl.pond) this.board.cells.forEach((cell, i) => cell && cell.classList.toggle('gpond', gl.pond.includes(i)));
    else this.board.cells.forEach(cell => cell && cell.classList.remove('gpond'));
    // メッセージ
    const box = $('#gMsg');
    if (this.cleared) box.innerHTML = '<span class="line red" style="font-size:24px">できた！</span>';
    else if (this.msg) {
      box.innerHTML = `<div class="hachi"><img src="${IMG}${this.msg.hachi}.png" alt=""><div class="bubble">${this.msg.lines.map(l => `<div>${l}</div>`).join('')}` +
        (this.msg.why ? '<button class="why-btn">どうして？</button>' : '') + '</div></div>';
    } else if (vio.red.size) box.innerHTML = '<span class="line red">シャーッ！ 赤いマスで3匹並んでるよ</span>';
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
    this.cleared = true;
    const t = this.elapsed();
    this.st.final = t;
    this.clockRun(false);
    const r = rec(this.q.id);
    const firstClear = !r.cleared;
    r.cleared = true; r.clears++; r.time = Math.round(t / 1000); r.clearedAt = new Date().toISOString();
    const pt = 10 + (r.viols === 0 ? 10 : 0) + (r.hints === 0 ? 5 : 0) + Math.max(0, g.R - 4) * 2;
    const koban = r.nomiss ? 1 : 0;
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
  if (!d.why) return [`ここは<b>${c}猫</b>だよ。`];
  const w = d.why;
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
  Game.glow = { tgt: (Game.glow && Game.glow.tgt) || [], src: w.src };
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
  const b = buildBoard(q.sol, 264);
  const vals = { W: 1, B: 2 };
  q.sol.forEach((row, r) => [...row].forEach((ch, c) => {
    const cell = b.cells[r * row.length + c];
    if (cell && vals[ch]) setCat(cell, vals[ch], Math.random() < 0.12 ? 'wink' : 'happy');
  }));
  $('#cBoard').innerHTML = ''; $('#cBoard').appendChild(b.el);
  $('#cNext').textContent = G.idx + 1 < P.length ? 'つぎへ' : 'おわり';
  show('clear');
}
$('#cNext').onclick = () => {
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
  if (b.dataset.act === 'settings') { syncSwitches(); show('settings'); }
  else toast('試遊版ではまだ使えないよ');
});

/* ================= せってい・ログ ================= */
$('#sHome').onclick = () => goHome();
$('#sLog').onclick = () => { $('#logText').value = buildLog(); show('log'); };
$('#lBack').onclick = () => { syncSwitches(); show('settings'); };
$('#sReset').onclick = () => confirmBox('記録を消す？', '進み具合とログがぜんぶ消えるよ', '消す', () => {
  const keep = S.settings; localStorage.removeItem(KEY); S = load(); S.settings = keep;
  save(); toast('消したよ');
});
$('#lCopy').onclick = async () => {
  const txt = $('#logText').value;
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
  const out = [`ネコだらけ 試遊ログ ${VERSION}`, `書き出し ${ds(d)}　端末 ${ua ? ua[0] : 'PC'}${matchMedia('(display-mode: standalone)').matches ? '（ホーム画面）' : ''}`,
    `クリア ${P.filter(q => S.rec[q.id] && S.rec[q.id].cleared).length}/${P.length}問　ポイント ${S.pt}　小判 ${S.koban}`, ''];
  P.forEach((q, k) => {
    const r = S.rec[q.id]; const pl = S.play[q.id];
    if (!r || (!r.cleared && (!pl || pl.start == null) && !r.hints)) return;
    const size = `${q.rows.length}×${q.rows[0].length}`;
    let t;
    if (r.cleared) t = `クリア ${sec(r.time)}`;
    else t = `とちゅう ${sec(Math.round((pl && pl.start != null ? pl.tc - pl.start : 0) / 1000))}`;
    out.push(`■第${k + 1}問 ${size} ${t}${r.cleared && r.nomiss ? ' ノーミス' : ''}`);
    out.push(`  ヒント${r.hints} 違反${r.viols}(並び${r.red}/ぼっち${r.blue}) 戻す${r.undos} 最初から${r.restarts}` +
      (r.firstWait != null && r.firstWait >= 10 ? ` 最初の一手まで${r.firstWait}秒` : '') +
      (r.tutSec ? ` 案内${r.tutSec}秒` : '') + (r.rules ? ` ？${r.rules}回` : ''));
    if (r.hintKinds.length) out.push(`  ヒント内容: ${r.hintKinds.join('、')}`);
    r.stalls.forEach(s => out.push(`  止まった: ${sec(s.at)}から${s.gap}秒 (${s.filled}/${s.total}マス) → ${s.next}  盤面 ${s.board}`));
  });
  out.push('', '盤面の見方: W=白 B=黒 P=池 .=空き（行を/で区切り）');
  return out.join('\n');
}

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
  goHome();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
