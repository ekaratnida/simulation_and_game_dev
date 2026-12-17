'use strict';

/* ============================================================
   THE LAST KEY — 2D platformer chase demo
   3-minute run: climb to the key in the right wing, then race
   back to the exit door while the monsters multiply.
   Pure Canvas 2D + WebAudio. No external assets.
   ============================================================ */

/* ----------------------------- config ----------------------------- */

const WORLD_W = 3600;
const WORLD_H = 900;
const GROUND_Y = 840;
const ROUND_TIME = 180;
const MAX_MONSTERS = 12;
const GRAVITY = 2200;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const levelCanvas = document.createElement('canvas');
const view = { w: 0, h: 0, dpr: 1 };
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');

/* ----------------------------- utils ----------------------------- */

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
function sign(v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRectPath(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}

/* ----------------------------- level layout ----------------------------- */

// solid rectangles: full collision (ground, crates, altar)
const solids = [
  { x: 0,    y: GROUND_Y, w: WORLD_W, h: WORLD_H - GROUND_Y, kind: 'ground' },
  { x: 760,  y: 792,      w: 92,      h: 48,                 kind: 'crate' },
  { x: 1760, y: 780,      w: 92,      h: 60,                 kind: 'crate' },
  { x: 2800, y: 770,      w: 92,      h: 70,                 kind: 'crate' },
  { x: 3020, y: 780,      w: 360,     h: 60,                 kind: 'altar' }
];

// one-way platforms: jump up through them, land on top
const platforms = [
  { x: 470,  y: 710, w: 180 },   // entrance step
  { x: 980,  y: 700, w: 200 },   // library 1
  { x: 1260, y: 570, w: 180 },   // library 2
  { x: 1520, y: 450, w: 200 },   // library 3 (high)
  { x: 1980, y: 700, w: 200 },   // great hall 1
  { x: 2260, y: 580, w: 180 },   // great hall 2
  { x: 2520, y: 460, w: 200 },   // great hall 3 (high)
  { x: 3320, y: 640, w: 170 }    // key chamber loft
];

const KEY = { x: 3200, y: 742 };
const EXIT = { x: 140, y: 812 };
const PLAYER_START_X = 330;

const windows = [
  { cx: 400,  top: 130, w: 130, h: 250, moon: true },
  { cx: 1640, top: 140, w: 130, h: 240, moon: false },
  { cx: 2600, top: 130, w: 130, h: 250, moon: true },
  { cx: 3130, top: 120, w: 140, h: 270, moon: true }
];

const paintings = [
  { x: 760,  y: 300, w: 112, h: 88 },
  { x: 1420, y: 265, w: 110, h: 90 },
  { x: 2030, y: 300, w: 118, h: 86 },
  { x: 2740, y: 290, w: 104, h: 82 }
];

const sconces = [
  { x: 650,  y: 336 },
  { x: 1190, y: 336 },
  { x: 1940, y: 336 },
  { x: 2320, y: 336 },
  { x: 2900, y: 332 },
  { x: 3470, y: 342 }
];

/* ----------------------------- audio ----------------------------- */

const Sound = {
  ctx: null,
  master: null,
  noiseBuf: null,
  ambientGain: null,
  muted: false,

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    const c = new AC();
    this.ctx = c;

    const master = c.createGain();
    master.gain.value = this.muted ? 0 : 0.7;
    master.connect(c.destination);
    this.master = master;

    const len = Math.floor(c.sampleRate * 1.2);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    const ag = c.createGain();
    ag.gain.value = 0;
    ag.connect(master);
    this.ambientGain = ag;

    // soft night drone
    const o1 = c.createOscillator(); o1.type = 'sine'; o1.frequency.value = 55;
    const o2 = c.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 82.5;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 200; lp.Q.value = 1.5;
    const g1 = c.createGain(); g1.gain.value = 0.4;
    const g2 = c.createGain(); g2.gain.value = 0.16;
    o1.connect(g1); g1.connect(lp);
    o2.connect(g2); g2.connect(lp);
    lp.connect(ag);
    o1.start(); o2.start();

    const lfo = c.createOscillator(); lfo.frequency.value = 0.08;
    const lfoGain = c.createGain(); lfoGain.gain.value = 0.006;
    lfo.connect(lfoGain); lfoGain.connect(ag.gain); lfo.start();

    const nsrc = c.createBufferSource();
    nsrc.buffer = buf; nsrc.loop = true;
    const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 380; nf.Q.value = 0.6;
    const ng = c.createGain(); ng.gain.value = 0.03;
    nsrc.connect(nf); nf.connect(ng); ng.connect(ag); nsrc.start();
  },

  resume() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },

  setAmbient(on) {
    if (!this.ctx || !this.ambientGain) return;
    const t = this.ctx.currentTime;
    this.ambientGain.gain.cancelScheduledValues(t);
    this.ambientGain.gain.setValueAtTime(this.ambientGain.gain.value, t);
    this.ambientGain.gain.linearRampToValueAtTime(on ? 0.32 : 0, t + 1.2);
  },

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.7;
    return this.muted;
  },

  _tone(freq, dur, type, vol, delay, slideTo) {
    if (!this.ctx || this.muted) return;
    const c = this.ctx;
    const t = c.currentTime + (delay || 0);
    const o = c.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(Math.max(20, freq), t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.06);
  },

  _noise(dur, vol, filterType, freq, delay, q) {
    if (!this.ctx || !this.noiseBuf || this.muted) return;
    const c = this.ctx;
    const t = c.currentTime + (delay || 0);
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = filterType || 'lowpass';
    f.frequency.value = freq || 500;
    f.Q.value = q || 1;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  },

  footstep(sprint) {
    this._noise(0.085, sprint ? 0.055 : 0.038, 'lowpass', 420 + Math.random() * 240, 0, 0.8);
  },
  jump() {
    this._tone(230, 0.11, 'triangle', 0.035, 0, 430);
  },
  land() {
    this._noise(0.1, 0.05, 'lowpass', 170, 0, 1.2);
  },
  heartbeat(strength) {
    this._tone(62, 0.16, 'sine', 0.22 * strength, 0, 38);
    this._tone(58, 0.14, 'sine', 0.15 * strength, 0.17, 34);
  },
  sting() {
    this._tone(330, 0.35, 'sawtooth', 0.05, 0, 140);
    this._noise(0.28, 0.04, 'highpass', 900, 0, 0.7);
  },
  pickup() {
    [660, 880, 1320].forEach((f, i) => this._tone(f, 0.26, 'triangle', 0.1, i * 0.09));
  },
  roar() {
    this._tone(115, 1.15, 'sawtooth', 0.2, 0, 30);
    this._noise(0.95, 0.16, 'lowpass', 360, 0, 1.2);
    this._tone(46, 1.5, 'sine', 0.24, 0, 24);
  },
  win() {
    [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.42, 'triangle', 0.09, i * 0.12));
  },
  tick() {
    this._tone(880, 0.05, 'square', 0.026);
  },
  spawn() {
    this._tone(72, 0.75, 'sine', 0.09, 0, 36);
    this._noise(0.6, 0.045, 'bandpass', 240, 0, 1.5);
  }
};

/* ----------------------------- state ----------------------------- */

const player = {
  x: PLAYER_START_X, y: GROUND_Y, w: 28, h: 48,
  vx: 0, vy: 0, dir: 1,
  onGround: true, wasGround: true, justLanded: false, hitWall: false,
  coyote: 0, jumpBuf: 0,
  stamina: 100, staminaLock: 0, sprinting: false, exhausted: false, moving: false,
  walkPhase: 0, stepTimer: 0
};

const state = {
  mode: 'menu',              // menu | playing | paused | dying | over
  clock: 0,
  elapsed: 0,
  timeLeft: ROUND_TIME,
  hasKey: false,
  enraged: false,
  monsters: [],
  particles: [],
  spawnTimer: 2.0,
  spawned: 0,
  shake: 0,
  heartbeat: 0,
  tickSecond: -1,
  jumpWasDown: false,
  camera: { x: PLAYER_START_X },
  deathReason: '',
  dyingT: 0,
  killer: null,
  keySpark: 0,
  toast30: false
};

/* ----------------------------- input ----------------------------- */

const keys = new Set();
const touchInput = { left: false, right: false, sprint: false, jump: false };

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (state.mode === 'playing' || state.mode === 'paused') togglePause();
  }
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'Enter' && (state.mode === 'menu' || state.mode === 'over')) startGame();
  keys.add(e.code);
  if ([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'
  ].includes(e.code)) e.preventDefault();
});

window.addEventListener('keyup', (e) => keys.delete(e.code));

window.addEventListener('blur', () => {
  keys.clear();
  if (state.mode === 'playing') togglePause();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.mode === 'playing') togglePause();
});

function bindHold(id, setter) {
  const el = document.getElementById(id);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    setter(true);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => {
    el.addEventListener(ev, () => setter(false));
  });
}
bindHold('btn-left', (v) => { touchInput.left = v; });
bindHold('btn-right', (v) => { touchInput.right = v; });
bindHold('btn-sprint', (v) => { touchInput.sprint = v; });
bindHold('btn-jump', (v) => { touchInput.jump = v; });

/* ----------------------------- physics ----------------------------- */

function boxOverlap(cx, feetY, w, h, r) {
  return Math.abs(cx - (r.x + r.w * 0.5)) < (w + r.w) * 0.5 &&
         feetY > r.y && (feetY - h) < r.y + r.h;
}

function overlapsSolid(cx, feetY, w, h) {
  for (const r of solids) {
    if (boxOverlap(cx, feetY, w, h, r)) return true;
  }
  return false;
}

// AABB vs solids (axis separated) + one-way platforms from above.
function stepBody(e, dt) {
  // ---- horizontal ----
  e.x += e.vx * dt;
  e.hitWall = false;
  for (const r of solids) {
    if (boxOverlap(e.x, e.y, e.w, e.h, r)) {
      if (e.vx > 0) e.x = r.x - e.w * 0.5 - 0.01;
      else if (e.vx < 0) e.x = r.x + r.w + e.w * 0.5 + 0.01;
      e.hitWall = true;
    }
  }
  if (e.x < e.w * 0.5 + 16) { e.x = e.w * 0.5 + 16; if (e.vx < 0) e.hitWall = true; }
  if (e.x > WORLD_W - e.w * 0.5 - 16) { e.x = WORLD_W - e.w * 0.5 - 16; if (e.vx > 0) e.hitWall = true; }

  // ---- vertical ----
  const prevFeet = e.y;
  e.vy = Math.min(e.vy + GRAVITY * dt, 1300);
  e.y += e.vy * dt;

  let landed = false;
  for (const r of solids) {
    if (boxOverlap(e.x, e.y, e.w, e.h, r)) {
      if (e.vy >= 0 && prevFeet <= r.y + 2) {
        e.y = r.y; e.vy = 0; landed = true;
      } else if (e.vy < 0) {
        e.y = r.y + r.h + e.h; e.vy = 0;
      } else {
        e.y = r.y; e.vy = 0; landed = true;
      }
    }
  }

  if (e.vy >= 0) {
    for (const p of platforms) {
      if (Math.abs(e.x - (p.x + p.w * 0.5)) < (e.w + p.w) * 0.5 - 4) {
        if (prevFeet <= p.y + 0.5 && e.y >= p.y) {
          e.y = p.y; e.vy = 0; landed = true;
        }
      }
    }
  }

  e.justLanded = landed && !e.wasGround;
  e.wasGround = landed;
  e.onGround = landed;
}

/* ----------------------------- particles ----------------------------- */

function spawnParticle(x, y, opt) {
  opt = opt || {};
  if (state.particles.length > 360) state.particles.shift();
  state.particles.push({
    x, y,
    vx: opt.vx || 0,
    vy: opt.vy || 0,
    life: opt.life || 1,
    maxLife: opt.life || 1,
    size: opt.size || 2,
    color: opt.color || 'rgba(220,200,170,0.5)',
    front: !!opt.front,
    drag: opt.drag === undefined ? 2 : opt.drag
  });
}

function burst(x, y, n, color, speed, front) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.25 + Math.random() * 0.75);
    spawnParticle(x, y, {
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - speed * 0.3,
      life: 0.4 + Math.random() * 0.8,
      size: 1.2 + Math.random() * 2.6,
      color,
      front
    });
  }
}

function updateParticles(dt) {
  const ps = state.particles;
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const k = Math.exp(-p.drag * dt);
    p.vx *= k;
    p.vy *= k;
    p.life -= dt;
    if (p.life <= 0) ps.splice(i, 1);
  }
}

/* ----------------------------- level background ----------------------------- */

function buildLevelCanvas() {
  levelCanvas.width = WORLD_W;
  levelCanvas.height = WORLD_H;
  const g = levelCanvas.getContext('2d');
  const lrng = mulberry32(4242);

  // ---- back wall ----
  const bg = g.createLinearGradient(0, 0, 0, GROUND_Y);
  bg.addColorStop(0, '#212b4a');
  bg.addColorStop(0.5, '#353552');
  bg.addColorStop(1, '#4e4054');
  g.fillStyle = bg;
  g.fillRect(0, 0, WORLD_W, GROUND_Y);

  // wallpaper stripes + motifs
  for (let x = 0; x < WORLD_W; x += 84) {
    g.fillStyle = 'rgba(255,255,255,0.028)';
    g.fillRect(x, 50, 42, GROUND_Y - 50);
    g.fillStyle = 'rgba(0,0,0,0.05)';
    g.fillRect(x + 62, 50, 4, GROUND_Y - 50);
  }
  for (let row = 0; row < 8; row++) {
    const y = 104 + row * 70;
    for (let x = (row % 2) * 42; x < WORLD_W; x += 84) {
      g.fillStyle = 'rgba(255,255,255,0.035)';
      g.beginPath(); g.arc(x + 20, y, 3, 0, Math.PI * 2); g.fill();
    }
  }

  // ceiling + beams
  g.fillStyle = '#151a30'; g.fillRect(0, 0, WORLD_W, 44);
  g.fillStyle = '#3f4268'; g.fillRect(0, 44, WORLD_W, 6);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 50, WORLD_W, 8);
  for (let x = 150; x < WORLD_W; x += 420) {
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 0, 26, 58);
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x, 0, 5, 58);
  }

  // ---- windows ----
  function drawWindow(win) {
    const { cx, top, w, h, moon } = win;
    const glow = g.createRadialGradient(cx, top + h * 0.45, 10, cx, top + h * 0.45, w * 1.7);
    glow.addColorStop(0, 'rgba(150,180,255,0.20)');
    glow.addColorStop(1, 'rgba(150,180,255,0)');
    g.fillStyle = glow;
    g.fillRect(cx - w * 2, top - h * 0.4, w * 4, h * 1.9);

    // frame
    g.fillStyle = '#221a2d';
    g.beginPath();
    g.moveTo(cx - w / 2 - 10, top + h + 10);
    g.lineTo(cx - w / 2 - 10, top + w / 2);
    g.arc(cx, top + w / 2, w / 2 + 10, Math.PI, 0);
    g.lineTo(cx + w / 2 + 10, top + h + 10);
    g.closePath(); g.fill();

    // glass
    const glass = g.createLinearGradient(0, top, 0, top + h);
    glass.addColorStop(0, '#6285c6');
    glass.addColorStop(0.55, '#375a98');
    glass.addColorStop(1, '#243a66');
    g.fillStyle = glass;
    g.beginPath();
    g.moveTo(cx - w / 2, top + h);
    g.lineTo(cx - w / 2, top + w / 2);
    g.arc(cx, top + w / 2, w / 2, Math.PI, 0);
    g.lineTo(cx + w / 2, top + h);
    g.closePath(); g.fill();

    // sky details
    if (moon) {
      g.fillStyle = 'rgba(244,246,255,0.92)';
      g.beginPath(); g.arc(cx + w * 0.16, top + w * 0.55, 15, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(190,205,240,0.35)';
      g.beginPath(); g.arc(cx + w * 0.16 - 5, top + w * 0.55 - 4, 4, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(cx + w * 0.16 + 6, top + w * 0.55 + 5, 3, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 6; i++) {
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.beginPath();
      g.arc(cx - w * 0.3 + lrng() * w * 0.6, top + 30 + lrng() * h * 0.45, 1.3, 0, Math.PI * 2);
      g.fill();
    }
    // windowsill silhouette (rooftops / hills)
    g.fillStyle = 'rgba(20,28,56,0.6)';
    g.beginPath();
    g.moveTo(cx - w / 2, top + h);
    g.lineTo(cx - w / 2, top + h - 34);
    g.lineTo(cx - w * 0.18, top + h - 34);
    g.lineTo(cx - w * 0.18, top + h - 54);
    g.lineTo(cx + w * 0.06, top + h - 54);
    g.lineTo(cx + w * 0.06, top + h - 30);
    g.lineTo(cx + w * 0.32, top + h - 30);
    g.lineTo(cx + w * 0.32, top + h - 44);
    g.lineTo(cx + w / 2, top + h - 44);
    g.lineTo(cx + w / 2, top + h);
    g.closePath(); g.fill();

    // mullions
    g.strokeStyle = '#221a2d'; g.lineWidth = 6;
    g.beginPath();
    g.moveTo(cx, top);
    g.lineTo(cx, top + h);
    g.moveTo(cx - w / 2, top + h * 0.46);
    g.lineTo(cx + w / 2, top + h * 0.46);
    g.stroke();

    // sill
    g.fillStyle = '#3c2c39';
    roundRectPath(g, cx - w / 2 - 18, top + h, w + 36, 12, 4); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.1)';
    g.fillRect(cx - w / 2 - 14, top + h + 1, w + 28, 2);
  }
  windows.forEach(drawWindow);

  // ---- paintings ----
  for (const pt of paintings) {
    g.fillStyle = '#8d6b3c';
    roundRectPath(g, pt.x - 8, pt.y - 8, pt.w + 16, pt.h + 16, 5); g.fill();
    g.fillStyle = '#2c2438';
    roundRectPath(g, pt.x, pt.y, pt.w, pt.h, 3); g.fill();
    const sky = g.createLinearGradient(0, pt.y, 0, pt.y + pt.h);
    sky.addColorStop(0, '#5b4c74'); sky.addColorStop(1, '#27304f');
    g.fillStyle = sky;
    roundRectPath(g, pt.x + 6, pt.y + 6, pt.w - 12, pt.h - 12, 2); g.fill();
    // tiny landscape
    g.fillStyle = 'rgba(18,22,40,0.75)';
    g.beginPath();
    g.moveTo(pt.x + 6, pt.y + pt.h - 8);
    g.lineTo(pt.x + pt.w * 0.35, pt.y + pt.h * 0.5);
    g.lineTo(pt.x + pt.w * 0.52, pt.y + pt.h * 0.68);
    g.lineTo(pt.x + pt.w * 0.72, pt.y + pt.h * 0.42);
    g.lineTo(pt.x + pt.w - 6, pt.y + pt.h - 8);
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,240,210,0.75)';
    g.beginPath(); g.arc(pt.x + pt.w * 0.74, pt.y + pt.h * 0.28, 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,230,170,0.25)'; g.lineWidth = 2;
    roundRectPath(g, pt.x + 2, pt.y + 2, pt.w - 4, pt.h - 4, 3); g.stroke();
  }

  // ---- wainscot ----
  g.fillStyle = '#523a46'; g.fillRect(0, 662, WORLD_W, GROUND_Y - 662);
  g.fillStyle = '#73505a'; g.fillRect(0, 662, WORLD_W, 7);
  for (let x = 26; x < WORLD_W; x += 132) {
    g.fillStyle = 'rgba(0,0,0,0.16)';
    roundRectPath(g, x + 4, 684, 108, 132, 6); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 2;
    roundRectPath(g, x + 8, 688, 100, 124, 5); g.stroke();
  }

  // ---- bookshelves ----
  function shelf(x, w) {
    const bottom = 828;
    const h = 196;
    const top = bottom - h;
    g.fillStyle = '#2e1f29'; g.fillRect(x - 10, top - 10, w + 20, h + 10);
    g.fillStyle = '#1f151e'; g.fillRect(x, top, w, h);
    const colors = ['#b5654a', '#c9a25a', '#6f88a8', '#8f6fa8', '#5d9a86', '#c47a6a', '#a05a72', '#7fa0b5'];
    const rows = 4, rowH = h / rows;
    for (let r = 0; r < rows; r++) {
      const baseY = top + (r + 1) * rowH - 8;
      let bx = x + 6;
      while (bx < x + w - 14) {
        if (lrng() < 0.08) { bx += 14; continue; }
        const bw = 9 + lrng() * 10;
        const bh = 34 + lrng() * 32;
        g.fillStyle = colors[(lrng() * colors.length) | 0];
        roundRectPath(g, bx, baseY - bh, bw, bh, 2); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.16)';
        g.fillRect(bx + 2, baseY - bh + 4, 2, bh - 10);
        bx += bw + 2;
      }
      g.fillStyle = '#3d2a1c'; g.fillRect(x, top + (r + 1) * rowH - 8, w, 8);
      g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x, top + (r + 1) * rowH - 8, w, 2);
    }
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 3;
    g.strokeRect(x - 10, top - 10, w + 20, h + 10);
  }
  shelf(960, 220);
  shelf(1300, 180);
  shelf(2280, 190);

  // ---- wall sconces (fixtures; the glow is added live) ----
  for (const s of sconces) {
    g.fillStyle = '#2a1d2a';
    roundRectPath(g, s.x - 14, s.y + 8, 28, 8, 3); g.fill();
    g.fillStyle = '#e8dcc2';
    roundRectPath(g, s.x - 4, s.y - 6, 8, 18, 3); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(s.x - 4, s.y + 8, 8, 4);
    g.fillStyle = '#ffd27a';
    g.beginPath(); g.ellipse(s.x, s.y - 12, 5, 9, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff3c8';
    g.beginPath(); g.ellipse(s.x, s.y - 11, 2.4, 5, 0, 0, Math.PI * 2); g.fill();
  }

  // ---- door lantern fixture ----
  g.fillStyle = '#2a2030';
  roundRectPath(g, 124, 646, 32, 8, 3); g.fill();
  g.fillRect(136, 654, 8, 10);
  g.fillStyle = '#ffe2a6';
  roundRectPath(g, 130, 662, 20, 24, 7); g.fill();
  g.strokeStyle = 'rgba(60,40,30,0.6)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(140, 664); g.lineTo(140, 684); g.stroke();

  // ---- floor ----
  g.fillStyle = '#6f4c37'; g.fillRect(0, GROUND_Y, WORLD_W, WORLD_H - GROUND_Y);
  for (let x = 0; x < WORLD_W; x += 96) {
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, GROUND_Y + 5, 2, 60);
    g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(x + 2, GROUND_Y + 5, 2, 60);
  }
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, GROUND_Y + 30, WORLD_W, 2);
  g.fillStyle = '#b08458'; g.fillRect(0, GROUND_Y, WORLD_W, 6);
  g.fillStyle = '#8a6342'; g.fillRect(0, GROUND_Y + 6, WORLD_W, 5);

  // red carpet runners
  for (const [sx, sw] of [[60, 900], [1000, 880], [1960, 980], [3000, 560]]) {
    g.fillStyle = 'rgba(122,42,50,0.6)'; g.fillRect(sx, GROUND_Y + 15, sw, 30);
    g.fillStyle = 'rgba(232,182,112,0.3)';
    g.fillRect(sx, GROUND_Y + 17, sw, 3);
    g.fillRect(sx, GROUND_Y + 40, sw, 3);
    g.fillStyle = 'rgba(0,0,0,0.2)';
    for (let x = sx + 22; x < sx + sw - 12; x += 62) g.fillRect(x, GROUND_Y + 22, 3, 17);
  }

  // baseboard
  g.fillStyle = '#2c1f29'; g.fillRect(0, GROUND_Y - 12, WORLD_W, 12);
  g.fillStyle = '#4a3340'; g.fillRect(0, GROUND_Y - 12, WORLD_W, 3);

  // ---- one-way platforms ----
  for (const p of platforms) {
    g.fillStyle = 'rgba(0,0,0,0.2)';
    roundRectPath(g, p.x + 10, p.y + 26, p.w - 20, 8, 4); g.fill();
    g.fillStyle = '#3f2a20';
    g.fillRect(p.x + 16, p.y + 20, 9, 18);
    g.fillRect(p.x + p.w - 25, p.y + 20, 9, 18);
    g.fillStyle = '#7b543a';
    roundRectPath(g, p.x, p.y + 6, p.w, 18, 5); g.fill();
    g.fillStyle = '#c9965c';
    roundRectPath(g, p.x, p.y, p.w, 9, 4); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(p.x + 6, p.y + 1.5, p.w - 12, 2);
    g.fillStyle = 'rgba(0,0,0,0.22)';
    for (let x = p.x + 40; x < p.x + p.w - 10; x += 46) {
      g.fillRect(x, p.y + 8, 2, 15);
    }
  }

  // ---- crates ----
  for (const r of solids) {
    if (r.kind !== 'crate') continue;
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.beginPath(); g.ellipse(r.x + r.w / 2, GROUND_Y + 2, r.w * 0.58, 7, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#8a5a36';
    roundRectPath(g, r.x, r.y, r.w, r.h, 4); g.fill();
    g.fillStyle = 'rgba(255,220,160,0.25)';
    g.fillRect(r.x + 3, r.y + 2, r.w - 6, 5);
    g.strokeStyle = 'rgba(50,30,18,0.65)'; g.lineWidth = 4;
    roundRectPath(g, r.x + 3, r.y + 3, r.w - 6, r.h - 6, 3); g.stroke();
    g.beginPath();
    g.moveTo(r.x + 8, r.y + 8); g.lineTo(r.x + r.w - 8, r.y + r.h - 8);
    g.moveTo(r.x + r.w - 8, r.y + 8); g.lineTo(r.x + 8, r.y + r.h - 8);
    g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(r.x, r.y + r.h - 3, r.w, 3);
  }

  // ---- key altar ----
  const a = solids[4];
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.beginPath(); g.ellipse(a.x + a.w / 2, GROUND_Y + 2, a.w * 0.54, 9, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#3c3148';
  roundRectPath(g, a.x, a.y + 14, a.w, a.h - 14, 6); g.fill();
  g.fillStyle = '#8b7aa8';
  roundRectPath(g, a.x - 6, a.y, a.w + 12, 16, 5); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.24)';
  g.fillRect(a.x + 2, a.y + 3, a.w - 4, 3);
  g.fillStyle = '#d8b46a';
  g.fillRect(a.x - 6, a.y + 14, a.w + 12, 3);
  g.strokeStyle = 'rgba(240,200,120,0.35)'; g.lineWidth = 3;
  for (let x = a.x + 52; x < a.x + a.w - 30; x += 76) {
    g.beginPath(); g.arc(x, a.y + 38, 12, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(x - 12, a.y + 38); g.lineTo(x + 12, a.y + 38); g.stroke();
  }
}

/* ----------------------------- gameplay ----------------------------- */

function makeMonster(x, y) {
  return {
    x, y, w: 38, h: 60,
    vx: 0, vy: 0, dir: -1,
    onGround: true, wasGround: true, justLanded: false, hitWall: false,
    spawnT: 0, jumpCD: 0.4 + Math.random() * 0.4,
    walkPhase: Math.random() * 10,
    speedMul: 0.94 + Math.random() * 0.12,
    seed: Math.random() * 100
  };
}

function monsterSpeed(m) {
  const prog = clamp(state.elapsed / ROUND_TIME, 0, 1);
  let base = 68 + 112 * prog;        // 68 -> 180 px/s
  if (state.enraged) base *= 1.2;    // enraged after the key is taken
  return base * m.speedMul;
}

function trySpawnMonster(xMin, xMax) {
  for (let i = 0; i < 10; i++) {
    const sx = xMin + Math.random() * (xMax - xMin);
    if (Math.abs(sx - player.x) < 600) continue;
    if (state.monsters.some((m) => Math.abs(m.x - sx) < 55)) continue;

    const m = makeMonster(sx, GROUND_Y);
    m.dir = player.x < sx ? -1 : 1;
    state.monsters.push(m);
    state.spawned++;
    Sound.spawn();
    showToast('มีบางสิ่งคลานออกมาจากเงามืด...');
    for (let i2 = 0; i2 < 10; i2++) {
      spawnParticle(sx + (Math.random() - 0.5) * 40, GROUND_Y - 4, {
        vx: (Math.random() - 0.5) * 40,
        vy: -30 - Math.random() * 60,
        life: 0.5 + Math.random() * 0.6,
        size: 2 + Math.random() * 3,
        color: 'rgba(150,120,190,0.4)'
      });
    }
    return true;
  }
  return false;
}

function spawnMonster() {
  const L = [56, 186], R = [3410, 3520];
  // first monster creeps up from behind; later ones wake on the far side
  const preferRight = state.spawned === 0 ? player.dir < 0 : player.x < WORLD_W * 0.52;
  const first = preferRight ? R : L;
  const second = preferRight ? L : R;
  return trySpawnMonster(first[0], first[1]) || trySpawnMonster(second[0], second[1]);
}

function updateSpawns(dt) {
  state.spawnTimer -= dt;
  if (state.spawnTimer > 0) return;

  if (state.monsters.length < MAX_MONSTERS) {
    const ok = spawnMonster();
    const prog = clamp(state.elapsed / ROUND_TIME, 0, 1);
    state.spawnTimer = ok ? (state.enraged ? 8 : lerp(20, 13, prog)) : 1.5;
  } else {
    state.spawnTimer = 4;
  }
}

function updatePlayer(dt) {
  const p = player;

  const left = keys.has('KeyA') || keys.has('ArrowLeft') || touchInput.left;
  const right = keys.has('KeyD') || keys.has('ArrowRight') || touchInput.right;
  const wantSprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || touchInput.sprint;
  const jumpDown = keys.has('Space') || keys.has('KeyW') || keys.has('ArrowUp') || touchInput.jump;
  const jumpPressed = jumpDown && !state.jumpWasDown;
  state.jumpWasDown = jumpDown;

  const move = (right ? 1 : 0) - (left ? 1 : 0);
  p.moving = move !== 0;

  if (p.stamina <= 0.5) { p.stamina = 0; p.exhausted = true; }
  if (p.exhausted && p.stamina >= 30) p.exhausted = false;

  const sprinting = wantSprint && p.moving && !p.exhausted && p.stamina > 0;
  if (sprinting) {
    p.stamina = Math.max(0, p.stamina - 30 * dt);
    p.staminaLock = 0.8;
  } else {
    p.staminaLock -= dt;
    if (p.staminaLock <= 0) p.stamina = Math.min(100, p.stamina + 24 * dt);
  }
  p.sprinting = sprinting;
  const speed = sprinting ? 330 : 210;

  if (move !== 0) {
    p.dir = move;
    p.walkPhase += dt * (sprinting ? 15 : 10) * (p.onGround ? 1 : 0.35);
  }
  p.vx = move * speed;

  // jump with coyote time + input buffer
  if (p.onGround) p.coyote = 0.1;
  else p.coyote -= dt;

  if (jumpPressed) p.jumpBuf = 0.13;
  else p.jumpBuf -= dt;

  if (p.jumpBuf > 0 && p.coyote > 0) {
    p.vy = -880;
    p.onGround = false;
    p.wasGround = false;
    p.coyote = 0;
    p.jumpBuf = 0;
    Sound.jump();
    for (let i = 0; i < 6; i++) {
      spawnParticle(p.x + (Math.random() - 0.5) * 24, p.y - 2, {
        vx: (Math.random() - 0.5) * 90,
        vy: -10 - Math.random() * 40,
        life: 0.35 + Math.random() * 0.25,
        size: 1.5 + Math.random() * 2,
        color: 'rgba(220,205,180,0.35)'
      });
    }
  }

  // variable jump height: release early for a short hop
  if (!jumpDown && p.vy < -340) p.vy = -340;

  const fallV = p.vy;
  stepBody(p, dt);

  if (p.justLanded && fallV > 520) {
    Sound.land();
    const n = fallV > 900 ? 9 : 5;
    for (let i = 0; i < n; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      spawnParticle(p.x + side * (6 + Math.random() * 10), p.y - 2, {
        vx: side * (30 + Math.random() * 70),
        vy: -10 - Math.random() * 30,
        life: 0.35 + Math.random() * 0.3,
        size: 1.5 + Math.random() * 2.2,
        color: 'rgba(220,205,180,0.35)'
      });
    }
    if (fallV > 950) state.shake = Math.max(state.shake, 2.2);
  }

  // footsteps
  p.stepTimer -= dt;
  if (p.moving && p.onGround && p.stepTimer <= 0) {
    p.stepTimer = sprinting ? 0.24 : 0.34;
    Sound.footstep(sprinting);
    spawnParticle(p.x - p.dir * 8 + (Math.random() - 0.5) * 8, p.y - 2, {
      vx: -p.dir * (14 + Math.random() * 24),
      vy: -6 - Math.random() * 16,
      life: 0.4,
      size: 1.8 + Math.random() * 1.8,
      color: 'rgba(220,205,180,0.22)',
      drag: 3
    });
  }

  // key pickup
  if (!state.hasKey && dist(p.x, p.y - 26, KEY.x, KEY.y) < 58) {
    state.hasKey = true;
    state.enraged = true;
    state.spawnTimer = Math.min(state.spawnTimer, 1.2);
    Sound.pickup();
    showToast('ได้กุญแจแล้ว! วิ่งกลับไปที่ประตู');
    burst(KEY.x, KEY.y, 26, 'rgba(255,215,120,0.9)', 170, true);
    burst(KEY.x, KEY.y, 12, 'rgba(255,255,225,0.9)', 110, true);
    state.shake = Math.max(state.shake, 4);
    updateHUD();
  }

  // reach the exit with the key
  if (state.hasKey && Math.abs(p.x - EXIT.x) < 46 && p.y > GROUND_Y - 40) {
    winGame();
  }
}

function updateMonsters(dt) {
  const p = player;

  for (const m of state.monsters) {
    if (m.spawnT < 1) {
      m.spawnT = Math.min(1, m.spawnT + dt * 1.1);
      if (m.spawnT >= 1) {
        m.onGround = true;
        m.wasGround = true;
        Sound.sting();
      }
      continue;
    }

    const dx = p.x - m.x;
    const speed = monsterSpeed(m);
    if (Math.abs(dx) > 8) m.dir = dx > 0 ? 1 : -1;
    m.vx = m.dir * speed;
    m.jumpCD -= dt;

    // only jump to climb: at walls/obstacles, or to reach a player who is standing up high
    const playerUpHigh = p.onGround && p.y < m.y - 24 && Math.abs(dx) < 380;

    if (m.onGround && m.jumpCD <= 0 && (m.hitWall || playerUpHigh)) {
      m.vy = -850;
      m.onGround = false;
      m.wasGround = false;
      m.jumpCD = 0.5 + Math.random() * 0.25;
    }

    stepBody(m, dt);
    m.walkPhase += dt * (m.onGround ? 9 + speed * 0.035 : 3);

    // caught!
    if (Math.abs(p.x - m.x) < 30 && Math.abs(p.y - m.y) < 52) {
      triggerDeath('monster', m);
      return;
    }
  }

  // gentle separation so they don't stack perfectly
  const ms = state.monsters;
  for (let i = 0; i < ms.length; i++) {
    for (let j = i + 1; j < ms.length; j++) {
      const a = ms[i], b = ms[j];
      if (a.spawnT < 1 || b.spawnT < 1) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      if (Math.abs(dx) < 28 && Math.abs(dy) < 30) {
        const d = dx === 0 ? (i % 2 === 0 ? 1 : -1) : sign(dx);
        const na = a.x - d * 0.9, nb = b.x + d * 0.9;
        if (!overlapsSolid(na, a.y, a.w, a.h)) a.x = na;
        if (!overlapsSolid(nb, b.y, b.w, b.h)) b.x = nb;
      }
    }
  }
}

function nearestMonsterDist() {
  let best = Infinity;
  for (const m of state.monsters) {
    if (m.spawnT < 0.7) continue;
    const d = dist(m.x, m.y - 30, player.x, player.y - 26);
    if (d < best) best = d;
  }
  return best;
}

/* ----------------------------- camera / HUD / flow ----------------------------- */

function getZoom() {
  // keep the hall readable on narrow screens instead of cropping to a tiny slice
  return clamp(Math.min(view.h / WORLD_H, view.w / 700), 0.3, 1.2);
}

function camClampX(x) {
  const half = view.w / (2 * getZoom());
  if (half * 2 >= WORLD_W) return WORLD_W / 2;
  // on touch screens let the view drift a little past the world edge so the
  // hero never ends up underneath the on-screen controls
  const pad = isTouch ? Math.min(230, view.w * 0.28) / getZoom() : 0;
  return clamp(x, half - pad, WORLD_W - half + pad);
}

function clampCamera() {
  state.camera.x = camClampX(state.camera.x);
}

function updateCamera(dt) {
  const tx = camClampX(player.x + player.dir * 90);
  state.camera.x = lerp(state.camera.x, tx, 1 - Math.exp(-6 * dt));
}

function updateMenuCamera() {
  const half = view.w / (2 * getZoom());
  const a = Math.min(half, WORLD_W / 2);
  const b = WORLD_W - half;
  if (b <= a) {
    state.camera.x = WORLD_W / 2;
    return;
  }
  const k = 0.5 - 0.5 * Math.cos(state.clock * 0.16);
  state.camera.x = lerp(a, b, k);
}

const hud = {
  timer: document.getElementById('timer'),
  objective: document.getElementById('objective'),
  monsters: document.getElementById('monster-count'),
  stamina: document.getElementById('stamina-fill'),
  keyState: document.getElementById('key-state'),
  toast: document.getElementById('toast')
};

const hudCache = { timer: '', danger: null, obj: '', mc: -1, stamina: -1, key: null };

function showToast(text) {
  if (!hud.toast) return;
  hud.toast.textContent = text;
  hud.toast.classList.remove('show');
  void hud.toast.offsetWidth;
  hud.toast.classList.add('show');
}

function hideToast() {
  if (!hud.toast) return;
  hud.toast.classList.remove('show');
  hud.toast.textContent = '';
}

function updateHUD() {
  const t = Math.max(0, Math.ceil(state.timeLeft));
  const str = String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  if (hudCache.timer !== str) {
    hud.timer.textContent = str;
    hudCache.timer = str;
  }

  const danger = t <= 30;
  if (hudCache.danger !== danger) {
    hud.timer.classList.toggle('danger', danger);
    hudCache.danger = danger;
  }

  const obj = state.hasKey ? 'วิ่งกลับไปที่ประตูทางออก!' : 'ตามหากุญแจให้เจอ';
  if (hudCache.obj !== obj) {
    hud.objective.textContent = obj;
    hudCache.obj = obj;
  }

  if (hudCache.mc !== state.monsters.length) {
    hud.monsters.textContent = String(state.monsters.length);
    hudCache.mc = state.monsters.length;
  }

  const st = Math.round(player.stamina);
  if (hudCache.stamina !== st) {
    hud.stamina.style.width = st + '%';
    hudCache.stamina = st;
  }

  if (hudCache.key !== state.hasKey) {
    hud.keyState.textContent = state.hasKey ? 'กุญแจ: ได้มาแล้ว' : 'กุญแจ: ยังไม่พบ';
    hud.keyState.classList.toggle('got', state.hasKey);
    hudCache.key = state.hasKey;
  }
}

function resetGame() {
  player.x = PLAYER_START_X;
  player.y = GROUND_Y;
  player.vx = 0;
  player.vy = 0;
  player.dir = 1;
  player.onGround = true;
  player.wasGround = true;
  player.justLanded = false;
  player.coyote = 0;
  player.jumpBuf = 0;
  player.stamina = 100;
  player.staminaLock = 0;
  player.sprinting = false;
  player.exhausted = false;
  player.moving = false;
  player.walkPhase = 0;
  player.stepTimer = 0;

  state.elapsed = 0;
  state.timeLeft = ROUND_TIME;
  state.hasKey = false;
  state.enraged = false;
  state.monsters.length = 0;
  state.particles.length = 0;
  state.spawnTimer = 2.0;
  state.spawned = 0;
  state.shake = 0;
  state.heartbeat = 0;
  state.tickSecond = -1;
  state.jumpWasDown = false;
  state.deathReason = '';
  state.dyingT = 0;
  state.killer = null;
  state.keySpark = 0;
  state.toast30 = false;
  state.camera.x = camClampX(player.x + 60);

  hudCache.timer = '';
  hudCache.danger = null;
  hudCache.obj = '';
  hudCache.mc = -1;
  hudCache.stamina = -1;
  hudCache.key = null;
  keys.clear();
  touchInput.left = false;
  touchInput.right = false;
  touchInput.sprint = false;
  touchInput.jump = false;
  hideToast();
}

function startGame() {
  Sound.init();
  Sound.resume();
  Sound.setAmbient(true);
  resetGame();
  state.mode = 'playing';

  document.getElementById('start-screen').classList.add('hidden');
  document.getElementById('end-screen').classList.add('hidden');
  document.getElementById('end-screen').classList.remove('win');
  document.getElementById('pause-screen').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  document.getElementById('danger-flash').classList.remove('on');
  document.getElementById('win-flash').classList.remove('on');
  if (isTouch) document.getElementById('touch-controls').classList.remove('hidden');

  updateHUD();
  lastFrame = performance.now();
}

function toMenu() {
  state.mode = 'menu';
  resetGame();
  Sound.setAmbient(false);
  document.getElementById('hud').classList.add('hidden');
  document.getElementById('touch-controls').classList.add('hidden');
  document.getElementById('pause-screen').classList.add('hidden');
  document.getElementById('end-screen').classList.add('hidden');
  document.getElementById('end-screen').classList.remove('win');
  document.getElementById('danger-flash').classList.remove('on');
  document.getElementById('win-flash').classList.remove('on');
  document.getElementById('start-screen').classList.remove('hidden');
}

function togglePause() {
  if (state.mode === 'playing') {
    state.mode = 'paused';
    document.getElementById('pause-screen').classList.remove('hidden');
    Sound.setAmbient(false);
  } else if (state.mode === 'paused') {
    state.mode = 'playing';
    document.getElementById('pause-screen').classList.add('hidden');
    Sound.setAmbient(true);
    lastFrame = performance.now();
  }
}

function triggerDeath(reason, monster) {
  if (state.mode !== 'playing') return;
  state.mode = 'dying';
  state.dyingT = 0;
  state.deathReason = reason;
  state.killer = monster || null;
  state.shake = 16;
  player.vx = 0;
  Sound.roar();
  document.getElementById('danger-flash').classList.add('on');
  burst(player.x, player.y - 26, 18, 'rgba(255,90,70,0.7)', 180, true);
}

function winGame() {
  if (state.mode !== 'playing') return;
  Sound.win();
  Sound.setAmbient(false);
  document.getElementById('win-flash').classList.add('on');
  showEnd(true);
}

function showEnd(won) {
  if (state.mode === 'over') return;
  state.mode = 'over';
  Sound.setAmbient(false);

  document.getElementById('hud').classList.add('hidden');
  document.getElementById('touch-controls').classList.add('hidden');
  document.getElementById('danger-flash').classList.remove('on');
  document.getElementById('pause-screen').classList.add('hidden');

  const screen = document.getElementById('end-screen');
  const kicker = document.getElementById('end-kicker');
  const title = document.getElementById('end-title');
  const desc = document.getElementById('end-desc');

  if (won) {
    screen.classList.add('win');
    kicker.textContent = 'ESCAPED';
    title.textContent = 'หนีรอด!';
    desc.textContent = 'คุณพากุญแจกลับมาถึงประตูได้ทันเวลา ประตูเปิดออก... แต่เสียงคำรามในความมืดยังคงตามมาไม่หยุด';
  } else {
    screen.classList.remove('win');
    kicker.textContent = 'GAME OVER';
    if (state.deathReason === 'time') {
      title.textContent = 'หมดเวลา';
      desc.textContent = 'ประตูยังคงปิดสนิท และฝูงมอนสเตอร์ก็รวบล้อมคุณไว้ในความมืด... ไม่มีใครได้ยินเสียงกรีดร้อง';
    } else {
      title.textContent = 'ถูกจับกิน';
      desc.textContent = 'บางสิ่งในความมืดได้กลิ่นของคุณ... เสียงกรีดร้องถูกกลืนหายไป พร้อมกับความหวังสุดท้าย';
    }
  }

  document.getElementById('stat-time').textContent = fmtTime(Math.min(state.elapsed, ROUND_TIME));
  document.getElementById('stat-monsters').textContent = String(state.spawned);
  screen.classList.remove('hidden');
}

function toggleMute() {
  const muted = Sound.toggleMute();
  const btn = document.getElementById('mute-btn');
  if (btn) btn.textContent = muted ? '🔇' : '🔊';
}

/* ----------------------------- update ----------------------------- */

function update(dt) {
  state.elapsed += dt;
  state.timeLeft = Math.max(0, ROUND_TIME - state.elapsed);

  if (state.timeLeft <= 0) {
    triggerDeath('time');
    return;
  }

  if (state.timeLeft <= 20.5) {
    const sec = Math.ceil(state.timeLeft);
    if (sec !== state.tickSecond) {
      state.tickSecond = sec;
      Sound.tick();
    }
  }

  if (state.timeLeft <= 30 && !state.toast30) {
    state.toast30 = true;
    showToast('เหลือเวลา 30 วินาที!');
  }

  updatePlayer(dt);
  if (state.mode !== 'playing') return;

  updateSpawns(dt);
  updateMonsters(dt);
  if (state.mode !== 'playing') return;

  updateParticles(dt);
  updateCamera(dt);

  // key sparkles
  state.keySpark -= dt;
  if (!state.hasKey && state.keySpark <= 0) {
    state.keySpark = 0.3 + Math.random() * 0.45;
    spawnParticle(
      KEY.x + (Math.random() - 0.5) * 46,
      KEY.y + (Math.random() - 0.5) * 30,
      { vx: 0, vy: -12, life: 0.8, size: 1.6, color: 'rgba(255,220,140,0.9)', front: true, drag: 0.5 }
    );
  }

  // heartbeat when a monster is close
  const nd = nearestMonsterDist();
  if (nd < 430) {
    state.heartbeat -= dt;
    if (state.heartbeat <= 0) {
      state.heartbeat = 0.38 + 0.9 * (nd / 430);
      Sound.heartbeat(clamp(1 - nd / 430, 0.25, 1));
    }
  } else {
    state.heartbeat = 0.2;
  }

  if (nd < 150) state.shake = Math.max(state.shake, (1 - nd / 150) * 2.4);
  state.shake = Math.max(0, state.shake - dt * 18);

  updateHUD();
}

function updateDying(dt) {
  state.dyingT += dt;
  state.shake = Math.max(0, state.shake - dt * 10);
  updateParticles(dt);
  updateHUD();

  if (state.killer) {
    const tx = camClampX(player.x + 40);
    state.camera.x = lerp(state.camera.x, tx, 1 - Math.exp(-3 * dt));
  }

  if (state.dyingT > 1.7) showEnd(false);
}

/* ----------------------------- render: entities ----------------------------- */

function drawDoor() {
  const x = EXIT.x;
  const top = GROUND_Y - 156;
  const w = 68, h = 156;
  const pulse = 0.6 + 0.4 * Math.sin(state.clock * 2.6);

  if (state.hasKey) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, top + h * 0.55, 4, x, top + h * 0.55, 150);
    g.addColorStop(0, `rgba(255,190,90,${0.42 * pulse})`);
    g.addColorStop(1, 'rgba(255,160,60,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, top + h * 0.55, 150, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // frame
  ctx.fillStyle = '#2a1b24';
  roundRectPath(ctx, x - w / 2 - 10, top - 12, w + 20, h + 16, 6);
  ctx.fill();
  ctx.fillStyle = state.hasKey ? '#4e3122' : '#7a5228';
  roundRectPath(ctx, x - w / 2, top, w, h, 5);
  ctx.fill();

  // planks
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - w / 6, top + 4); ctx.lineTo(x - w / 6, top + h - 4);
  ctx.moveTo(x + w / 6, top + 4); ctx.lineTo(x + w / 6, top + h - 4);
  ctx.stroke();

  // panels
  ctx.strokeStyle = state.hasKey ? 'rgba(255,210,130,0.35)' : 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 2.5;
  roundRectPath(ctx, x - w / 2 + 7, top + 12, w - 14, 52, 4); ctx.stroke();
  roundRectPath(ctx, x - w / 2 + 7, top + 78, w - 14, 64, 4); ctx.stroke();

  // handle
  ctx.fillStyle = '#e0b25c';
  ctx.beginPath(); ctx.arc(x + 19, top + 86, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath(); ctx.arc(x + 17.5, top + 84.5, 1.5, 0, Math.PI * 2); ctx.fill();

  // keyhole
  ctx.fillStyle = state.hasKey ? `rgba(255,225,150,${0.65 + 0.35 * pulse})` : '#1a1016';
  ctx.beginPath(); ctx.arc(x, top + 62, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(x - 2, top + 62, 4, 10);

  if (state.hasKey) {
    // warm light leaking under the door
    ctx.fillStyle = `rgba(255,210,120,${0.55 + 0.3 * pulse})`;
    ctx.fillRect(x - w / 2 + 4, GROUND_Y - 5, w - 8, 4);
    // little exit arrow
    ctx.fillStyle = `rgba(255,230,160,${0.75 + 0.25 * pulse})`;
    ctx.beginPath();
    ctx.moveTo(x - 8, top - 30);
    ctx.lineTo(x + 10, top - 30);
    ctx.lineTo(x + 10, top - 37);
    ctx.lineTo(x + 22, top - 25);
    ctx.lineTo(x + 10, top - 13);
    ctx.lineTo(x + 10, top - 20);
    ctx.lineTo(x - 8, top - 20);
    ctx.closePath();
    ctx.fill();
  }
}

function drawKey() {
  if (state.hasKey) return;
  const bob = Math.sin(state.clock * 2.2) * 6;
  const x = KEY.x;
  const y = KEY.y + bob;
  const pulse = 0.65 + 0.35 * Math.sin(state.clock * 3.1);

  ctx.save();
  ctx.translate(x, y);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 72);
  g.addColorStop(0, `rgba(255,205,110,${0.55 * pulse})`);
  g.addColorStop(1, 'rgba(255,170,60,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, 72, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  ctx.rotate(-0.55 + Math.sin(state.clock * 1.5) * 0.14);
  ctx.strokeStyle = '#ffe7ab';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(-12, 0, 10, 0, Math.PI * 2); ctx.stroke();

  ctx.strokeStyle = '#eab458';
  ctx.lineWidth = 5.5;
  ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(30, 0); ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(18, 11); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(28, 0); ctx.lineTo(28, 8); ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.arc(-18, -5, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawPlayer() {
  const p = player;
  const airborne = !p.onGround;
  const running = p.moving && p.onGround;
  const stride = running ? Math.sin(p.walkPhase) : 0;
  const bob = running ? Math.abs(Math.sin(p.walkPhase)) * 1.6 : Math.sin(state.clock * 2.2) * 0.7;
  const deadT = state.mode === 'dying' || (state.mode === 'over' && !state.hasKey && state.deathReason !== '');
  const lean = running ? 0.06 : airborne ? 0.03 : 0;

  ctx.save();
  ctx.translate(p.x, p.y);

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(0, 2, 19, 5.5, 0, 0, Math.PI * 2); ctx.fill();

  ctx.scale(p.dir, 1);
  if (deadT) ctx.rotate(-0.06);
  ctx.translate(0, -bob);
  ctx.rotate(lean);

  // legs
  ctx.fillStyle = '#2b2119';
  if (airborne) {
    roundRectPath(ctx, -10, -21, 9, 17, 4); ctx.fill();
    roundRectPath(ctx, 2, -18, 9, 12, 4); ctx.fill();
  } else {
    roundRectPath(ctx, -10 + stride * 7, -19, 9, 19, 4); ctx.fill();
    roundRectPath(ctx, 1 - stride * 7, -19, 9, 19, 4); ctx.fill();
  }

  // raincoat
  ctx.fillStyle = '#ecb347';
  roundRectPath(ctx, -15, -45, 30, 31, 9); ctx.fill();
  ctx.fillStyle = 'rgba(255,235,170,0.35)';
  roundRectPath(ctx, -12, -43, 10, 24, 5); ctx.fill();

  // coat bottom shade
  ctx.fillStyle = 'rgba(105,65,18,0.32)';
  roundRectPath(ctx, -15, -25, 30, 11, 6); ctx.fill();

  // arm
  ctx.fillStyle = '#d59632';
  const armSwing = running ? -stride * 7 : 2;
  roundRectPath(ctx, -8 + armSwing, -39, 10, 19, 5); ctx.fill();

  // belt
  ctx.fillStyle = '#8d5f22';
  ctx.fillRect(-15, -22, 30, 4);

  // hood / head
  ctx.fillStyle = '#f5c962';
  ctx.beginPath(); ctx.arc(2, -48, 12.5, 0, Math.PI * 2); ctx.fill();

  // face shadow
  ctx.fillStyle = '#251a12';
  ctx.beginPath(); ctx.ellipse(8, -48, 6.5, 7.5, 0.12, 0, Math.PI * 2); ctx.fill();
  // eye glint
  ctx.fillStyle = 'rgba(255,250,232,0.95)';
  ctx.beginPath(); ctx.arc(10.5, -50, 1.5, 0, Math.PI * 2); ctx.fill();

  // hood rim highlight
  ctx.strokeStyle = 'rgba(255,232,165,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(2, -48, 12.5, Math.PI * 1.02, Math.PI * 1.72);
  ctx.stroke();

  // sprint lines
  if (p.sprinting && running) {
    ctx.strokeStyle = 'rgba(255,235,180,0.38)';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 3; i++) {
      const ly = -16 - i * 11;
      ctx.beginPath();
      ctx.moveTo(-24 - i * 7, ly);
      ctx.lineTo(-40 - i * 9, ly);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawMonsters() {
  for (const m of state.monsters) {
    const appear = clamp(m.spawnT, 0, 1);
    const emerged = m.spawnT >= 1;

    ctx.save();
    ctx.translate(m.x, m.y + (1 - appear) * 56);
    ctx.globalAlpha = clamp(appear * 1.5, 0, 1);

    if (appear > 0.4) {
      ctx.fillStyle = `rgba(0,0,0,${0.28 * appear})`;
      ctx.beginPath(); ctx.ellipse(0, 2, 24, 6.5, 0, 0, Math.PI * 2); ctx.fill();
    }

    ctx.scale(m.dir, 1);

    const stride = emerged && m.onGround ? Math.sin(m.walkPhase * 1.6) : 0;
    const bob = emerged
      ? (m.onGround ? Math.abs(Math.sin(m.walkPhase * 1.6)) * 2.6 : 0)
      : Math.sin(state.clock * 4 + m.seed) * 1.5;
    const reach = emerged ? Math.sin(m.walkPhase * 1.6 + 1) * 5 : 0;

    ctx.translate(0, -bob);

    // legs
    ctx.fillStyle = '#140e1e';
    roundRectPath(ctx, -15 + stride * 8, -21, 11, 21, 5); ctx.fill();
    roundRectPath(ctx, 4 - stride * 8, -21, 11, 21, 5); ctx.fill();

    // long arm reaching forward
    ctx.strokeStyle = '#140e1e';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(6, -50);
    ctx.quadraticCurveTo(26, -44 + reach, 38, -32 + reach);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(160,130,205,0.28)';
    ctx.beginPath();
    ctx.moveTo(7, -53);
    ctx.quadraticCurveTo(27, -47 + reach, 38, -35 + reach);
    ctx.stroke();

    // hunched torso
    ctx.fillStyle = '#1c1529';
    ctx.beginPath();
    ctx.moveTo(-20, -16);
    ctx.quadraticCurveTo(-27, -46, -12, -63);
    ctx.quadraticCurveTo(4, -76, 18, -62);
    ctx.quadraticCurveTo(27, -46, 19, -16);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(155,125,205,0.38)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // belly shading
    ctx.fillStyle = 'rgba(90,70,130,0.25)';
    ctx.beginPath(); ctx.ellipse(2, -36, 12, 17, -0.15, 0, Math.PI * 2); ctx.fill();

    // head
    ctx.fillStyle = '#241a36';
    ctx.beginPath(); ctx.arc(10, -63, 15.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(155,125,205,0.34)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // little horns / ears
    ctx.fillStyle = '#140e1e';
    ctx.beginPath(); ctx.moveTo(-3, -72); ctx.lineTo(-7, -90); ctx.lineTo(5, -77); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(14, -76); ctx.lineTo(20, -92); ctx.lineTo(24, -72); ctx.closePath(); ctx.fill();

    // glowing eyes
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [ex, ey, er] of [[9, -67, 8], [21, -65, 7]]) {
      const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, er);
      g.addColorStop(0, 'rgba(255,90,65,0.95)');
      g.addColorStop(1, 'rgba(255,40,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#ffe3d2';
    ctx.beginPath(); ctx.arc(10, -67, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(22, -65, 2.2, 0, Math.PI * 2); ctx.fill();

    // teeth
    ctx.fillStyle = '#f1e4da';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(8 + i * 4.4, -54);
      ctx.lineTo(10.2 + i * 4.4, -48);
      ctx.lineTo(12.4 + i * 4.4, -54);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }
}

function drawParticles(front) {
  for (const p of state.particles) {
    if (p.front !== front) continue;
    const a = clamp(p.life / p.maxLife, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawGlows() {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const t = state.clock;
  for (const s of sconces) {
    const fl = 0.85 + 0.15 * Math.sin(t * 6.2 + s.x * 0.13);
    const g = ctx.createRadialGradient(s.x, s.y - 12, 0, s.x, s.y - 12, 88 * fl);
    g.addColorStop(0, `rgba(255,185,95,${0.3 * fl})`);
    g.addColorStop(1, 'rgba(255,160,70,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(s.x, s.y - 12, 88 * fl, 0, Math.PI * 2); ctx.fill();
  }

  // door lantern
  const dl = 0.85 + 0.15 * Math.sin(t * 3.1);
  const dg = ctx.createRadialGradient(140, 672, 0, 140, 672, 86 * dl);
  dg.addColorStop(0, `rgba(255,195,110,${0.34 * dl})`);
  dg.addColorStop(1, 'rgba(255,170,80,0)');
  ctx.fillStyle = dg;
  ctx.beginPath(); ctx.arc(140, 672, 86 * dl, 0, Math.PI * 2); ctx.fill();

  // drifting dust motes
  for (let i = 0; i < 30; i++) {
    const mx = ((i * 467 + t * 11 * (1 + (i % 5) * 0.22)) % (WORLD_W + 200)) - 100;
    const my = 130 + ((i * 191) % 560) + Math.sin(t * 0.6 + i) * 26;
    const ma = 0.1 + 0.1 * Math.sin(t * 1.4 + i * 1.7);
    if (ma <= 0) continue;
    ctx.fillStyle = `rgba(255,232,190,${ma})`;
    ctx.beginPath(); ctx.arc(mx, my, 1.5, 0, Math.PI * 2); ctx.fill();
  }

  ctx.restore();
}

function drawVignette() {
  const w = view.w, h = view.h;
  const g = ctx.createRadialGradient(w / 2, h * 0.5, Math.min(w, h) * 0.34, w / 2, h * 0.5, Math.max(w, h) * 0.78);
  g.addColorStop(0, 'rgba(5,7,18,0)');
  g.addColorStop(1, 'rgba(5,7,18,0.4)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function drawObjectiveArrow() {
  const tx = state.hasKey ? EXIT.x : KEY.x;
  const ty = state.hasKey ? 770 : KEY.y;
  const cx = player.x;
  const cy = player.y - 34;
  const dx = tx - cx, dy = ty - cy;
  const d = Math.hypot(dx, dy);
  if (d < 90) return;

  const ang = Math.atan2(dy, dx);
  const r = 62;

  ctx.save();
  ctx.translate(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
  ctx.rotate(ang);
  ctx.globalAlpha = 0.52 + 0.2 * Math.sin(state.clock * 3.2);
  ctx.fillStyle = state.hasKey ? '#9fe8ff' : '#ffd27a';
  ctx.strokeStyle = 'rgba(20,14,10,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(-7, -8.5);
  ctx.lineTo(-2, 0);
  ctx.lineTo(-7, 8.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
}

/* ----------------------------- render ----------------------------- */

function render() {
  const dpr = view.dpr;
  const zoom = getZoom();
  const sx = (Math.random() * 2 - 1) * state.shake;
  const sy = (Math.random() * 2 - 1) * state.shake * 0.6;
  const ox = view.w / 2 - state.camera.x * zoom + sx;
  const oy = (view.h - WORLD_H * zoom) / 2 + sy;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#0a0c16';
  ctx.fillRect(0, 0, view.w, view.h);

  // world
  ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * ox, dpr * oy);
  // hallway continues as plain colours beyond the level edges (visible on touch when the camera looks past them)
  const ext = 2400;
  const wallGrad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
  wallGrad.addColorStop(0, '#212b4a');
  wallGrad.addColorStop(0.5, '#353552');
  wallGrad.addColorStop(1, '#4e4054');
  ctx.fillStyle = '#0d1226';
  ctx.fillRect(-ext, -ext, WORLD_W + ext * 2, GROUND_Y + ext);
  ctx.fillStyle = wallGrad;
  ctx.fillRect(-ext, 0, WORLD_W + ext * 2, GROUND_Y);
  ctx.fillStyle = '#151a30';
  ctx.fillRect(-ext, -ext, WORLD_W + ext * 2, ext + 44);
  ctx.fillStyle = '#523a46';
  ctx.fillRect(-ext, 662, WORLD_W + ext * 2, GROUND_Y - 674);
  ctx.fillStyle = '#73505a';
  ctx.fillRect(-ext, 662, WORLD_W + ext * 2, 7);
  ctx.fillStyle = '#6f4c37';
  ctx.fillRect(-ext, GROUND_Y, WORLD_W + ext * 2, 92);
  ctx.fillStyle = '#b08458';
  ctx.fillRect(-ext, GROUND_Y, WORLD_W + ext * 2, 6);
  ctx.fillStyle = '#2c1f29';
  ctx.fillRect(-ext, GROUND_Y - 12, WORLD_W + ext * 2, 12);
  ctx.drawImage(levelCanvas, 0, 0);

  drawGlows();
  drawDoor();
  drawKey();
  drawParticles(false);
  drawMonsters();
  drawPlayer();
  drawParticles(true);

  // subtle screen vignette (kept light so the room stays readable)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawVignette();

  // objective arrow
  ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * ox, dpr * oy);
  drawObjectiveArrow();

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/* ----------------------------- resize / init ----------------------------- */

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  view.w = w;
  view.h = h;
  view.dpr = dpr;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  clampCamera();
}

window.addEventListener('resize', resize);

document.getElementById('start-btn').addEventListener('click', startGame);
document.getElementById('restart-btn').addEventListener('click', startGame);
document.getElementById('resume-btn').addEventListener('click', () => togglePause());
document.getElementById('restart-pause-btn').addEventListener('click', startGame);
document.getElementById('menu-pause-btn').addEventListener('click', toMenu);
document.getElementById('menu-btn').addEventListener('click', toMenu);
document.getElementById('mute-btn').addEventListener('click', toggleMute);

/* ----------------------------- main loop ----------------------------- */

let lastFrame = performance.now();

function loop(now) {
  let dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (!isFinite(dt) || dt < 0) dt = 0;
  dt = Math.min(0.03, dt);

  state.clock += dt;

  if (state.mode === 'playing') update(dt);
  else if (state.mode === 'dying') updateDying(dt);
  else if (state.mode === 'menu') updateMenuCamera();

  render();
  requestAnimationFrame(loop);
}

resize();
buildLevelCanvas();
resetGame();
state.mode = 'menu';
document.getElementById('start-screen').classList.remove('hidden');
requestAnimationFrame(loop);
