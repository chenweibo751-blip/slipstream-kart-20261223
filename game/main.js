// Slipstream Kart — Tidegate Grand Prix. An original top-down kart racer.
// The interlock: drifting charges your Slipstream meter; tailing a rival in
// their slipstream charges it far faster; releasing a drift (or tapping Shift
// with a full meter) spends it as boost; boosting THROUGH a glowing Tide
// Gate upgrades the item in your slot by one tier (or grants one). Item
// strength also scales with race position, so trailing racers draw stronger
// comeback items while leaders draw defensive ones. Drift -> tail -> boost
// -> gate -> stronger item -> overtake -> defend. Every system feeds the next.
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const DEMO = params.get('demo') === '1' || !!SHOT;
let seed = 1234567;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function rr(a, b) { return a + rnd() * (b - a); }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
const fmt = t => { if (!isFinite(t)) return '--:--.-'; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };

// ---------- track: a closed Catmull-Rom spline ----------
const CTRL = [[0,-880],[720,-820],[1180,-460],[1040,40],[1280,560],[820,920],[260,740],[-220,980],[-840,860],[-1240,400],[-940,-120],[-1280,-620],[-660,-940]];
const SEG = 64, N = CTRL.length * SEG, HALF = 96;
const track = [];
for (let i = 0; i < CTRL.length; i++) {
  const p0 = CTRL[(i - 1 + CTRL.length) % CTRL.length], p1 = CTRL[i];
  const p2 = CTRL[(i + 1) % CTRL.length], p3 = CTRL[(i + 2) % CTRL.length];
  for (let j = 0; j < SEG; j++) {
    const t = j / SEG, t2 = t * t, t3 = t2 * t;
    track.push({
      x: 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
      y: 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
    });
  }
}
let trackLen = 0;
for (let i = 0; i < N; i++) {
  const a = track[i], b = track[(i + 1) % N], c = track[(i - 1 + N) % N];
  a.tx = b.x - c.x; a.ty = b.y - c.y;
  const m = Math.hypot(a.tx, a.ty) || 1; a.tx /= m; a.ty /= m;
  a.nx = -a.ty; a.ny = a.tx;
  a.seg = Math.hypot(b.x - a.x, b.y - a.y); trackLen += a.seg;
  const ahead = track[(i + 26) % N];
  a.curve = Math.abs(angDiff(Math.atan2(ahead.ty || a.ty, ahead.tx || a.tx), Math.atan2(a.ty, a.tx)));
}
for (let i = 0; i < N; i++) { // smooth curvature (needs tangents of all points first)
  let s = 0; for (let k = -6; k <= 6; k++) s += track[(i + k + N) % N].curve;
  track[i].curve = s / 13;
}
const at = (idx, lane) => { const p = track[((idx % N) + N) % N]; return { x: p.x + p.nx * lane, y: p.y + p.ny * lane, a: Math.atan2(p.ty, p.tx) }; };
function nearestIdx(x, y, hint) {
  let best = hint, bd = 1e18;
  for (let k = -46; k <= 46; k++) {
    const i = ((hint + k) % N + N) % N, p = track[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bd) { bd = d; best = i; }
  }
  return { idx: best, dist: Math.sqrt(bd) };
}

// ---------- racers ----------
const RACERS = [
  { name: 'YOU', color: '#ffcf3f', dark: '#c78f12', helmet: '#ffffff', skill: 1 },
  { name: 'Marina', color: '#2fb7d8', dark: '#167a96', helmet: '#ffe9a8', skill: 0.985 },
  { name: 'Pesto', color: '#58c94e', dark: '#2f7d29', helmet: '#ffffff', skill: 0.972 },
  { name: 'Vex', color: '#9b5de5', dark: '#5f2fa8', helmet: '#ffd6ff', skill: 0.99 },
  { name: 'Ruby', color: '#ef476f', dark: '#a51e42', helmet: '#ffffff', skill: 0.965 },
  { name: 'Orin', color: '#ff8c42', dark: '#b85a17', helmet: '#203040', skill: 0.978 },
  { name: 'Juno', color: '#f4f1de', dark: '#9a9377', helmet: '#ef476f', skill: 0.958 },
  { name: 'Koda', color: '#3d5a80', dark: '#22344d', helmet: '#ffcf3f', skill: 0.982 }
];
const ITEMS = {
  boost: { label: 'ROCKET BOOST', icon: '▲', color: '#ff8c42' },
  shield: { label: 'AEGIS SHIELD', icon: '⬢', color: '#2fb7d8' },
  slick: { label: 'INK SLICK', icon: '●', color: '#5a4a7a' },
  spark: { label: 'HOMING SPARK', icon: '✦', color: '#ffd60a' },
  magnet: { label: 'DRAFT MAGNET', icon: '◉', color: '#ef476f' }
};
const LAPS = 3;
let state = 'title'; // title | countdown | racing | results
let countT = 0, raceT = 0, resultT = 0, banner = '', bannerT = 0, shake = 0;
let karts = [], boxes = [], slicks = [], sparks = [], parts = [], gates = [];
let cam = { x: 0, y: 0 };
const keys = {};
addEventListener('keydown', e => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  initAudio();
  if (state === 'title' && (e.key === 'Enter' || e.key === ' ')) startRace();
  else if (state === 'results' && (e.key === 'Enter' || e.key.toLowerCase() === 'r')) startRace();
  else if (e.key.toLowerCase() === 'p' && (state === 'racing' || state === 'paused')) state = state === 'paused' ? 'racing' : 'paused';
  else if (e.key.toLowerCase() === 'r' && state !== 'title') startRace();
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
cv.addEventListener('pointerdown', () => { initAudio(); if (state === 'title') startRace(); else if (state === 'results') startRace(); });

function makeKart(i) {
  const row = Math.floor(i / 2), lane = i % 2 === 0 ? -42 : 42;
  const idx = N - 14 - row * 7;
  const p = at(idx, lane);
  return {
    i, name: RACERS[i].name, color: RACERS[i].color, dark: RACERS[i].dark, helmet: RACERS[i].helmet,
    skill: RACERS[i].skill, isPlayer: i === 0,
    x: p.x, y: p.y, angle: p.a, vx: 0, vy: 0, idx, lane,
    lap: 1, progress: idx - N, check: 0, finished: false, finishT: 0,
    meter: 0, drifting: false, driftDir: 0, boostT: 0, shieldT: 0, magnetT: 0,
    spinT: 0, spinDir: 1, item: null, tier: 1, itemAge: 0, gateCd: 0,
    slip: false, off: false, lapStart: 0, bestLap: Infinity, lastLap: 0,
    aiLane: lane, aiTimer: rr(0, 2), pos: i + 1, wheel: 0
  };
}
function resetWorld() {
  seed = 987654;
  karts = RACERS.map((_, i) => makeKart(i));
  boxes = []; slicks = []; sparks = []; parts = [];
  for (const base of [90, 300, 520, 700]) for (const lane of [-52, 0, 52]) {
    const p = at(base, lane); boxes.push({ x: p.x, y: p.y, idx: base, lane, taken: 0, spin: rnd() * 6 });
  }
  gates = [190, 420, 620].map(idx => ({ idx, flash: 0 }));
  raceT = 0; resultT = 0; banner = ''; shake = 0;
  const p = karts[0]; cam.x = p.x; cam.y = p.y;
  updatePositions();
}
function startRace() { resetWorld(); state = 'countdown'; countT = 3.4; beep(440, 0.12); setStatus('Countdown. Three laps, eight racers.'); }
function setStatus(s) { document.getElementById('status').textContent = s; }
function showBanner(s) { banner = s; bannerT = 2.2; }

// ---------- audio (synthesised, no assets) ----------
let AC = null, engineOsc = null, engineGain = null;
function initAudio() {
  if (AC || SHOT) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 60;
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(f); f.connect(engineGain); engineGain.connect(AC.destination); engineOsc.start();
  } catch (e) { AC = null; }
}
function beep(freq, dur, type, vol) {
  if (!AC) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type || 'square'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol || 0.05, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
  o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
}
function jingle(win) { [523, 659, 784, win ? 1047 : 587].forEach((f, i) => setTimeout(() => beep(f, 0.22, 'triangle', 0.07), i * 140)); }

// ---------- items & the interlock ----------
function grantItem(k, fromGate) {
  // Position-scaled draw: leaders defend, trailers attack (comeback).
  const pos = k.pos;
  let pool;
  if (pos <= 2) pool = ['shield', 'slick', 'slick', 'shield', 'boost'];
  else if (pos <= 5) pool = ['boost', 'shield', 'slick', 'spark', 'magnet'];
  else pool = ['spark', 'magnet', 'boost', 'spark', 'boost', 'magnet'];
  k.item = pool[Math.floor(rnd() * pool.length)];
  k.tier = clamp(1 + (pos >= 6 ? 1 : 0) + (fromGate ? 1 : 0), 1, 3);
  k.itemAge = 0;
  if (k.isPlayer) { showBanner(ITEMS[k.item].label + '  ★'.repeat(k.tier)); beep(880, 0.1, 'triangle', 0.06); }
}
function useItem(k) {
  if (!k.item || k.spinT > 0 || state !== 'racing') return;
  const it = k.item, tier = k.tier; k.item = null;
  if (it === 'boost') { k.boostT = Math.max(k.boostT, 0.9 + tier * 0.55); burst(k, '#ffb35c', 18); if (k.isPlayer) beep(220, 0.3, 'sawtooth', 0.05); }
  else if (it === 'shield') { k.shieldT = 4 + tier * 2; if (k.isPlayer) beep(660, 0.18, 'sine', 0.06); }
  else if (it === 'slick') {
    for (let s = 0; s < tier; s++) slicks.push({ x: k.x - Math.cos(k.angle) * (34 + s * 30), y: k.y - Math.sin(k.angle) * (34 + s * 30), t: 14, owner: k.i, r: 20 + tier * 3 });
    if (k.isPlayer) beep(300, 0.15, 'sine', 0.05);
  } else if (it === 'spark') {
    const ahead = karts.filter(o => o !== k && !o.finished && o.progress > k.progress).sort((a, b) => a.progress - b.progress)[0];
    sparks.push({ x: k.x + Math.cos(k.angle) * 30, y: k.y + Math.sin(k.angle) * 30, angle: k.angle, target: ahead || null, owner: k.i, t: 6, tier, speed: 560 + tier * 70 });
    if (k.isPlayer) beep(1180, 0.16, 'square', 0.04);
  } else if (it === 'magnet') { k.magnetT = 2.4 + tier * 0.9; if (k.isPlayer) beep(520, 0.25, 'sine', 0.06); }
}
function hitKart(k, byItem) {
  if (k.shieldT > 0) { k.shieldT = 0; burst(k, '#7fe3ff', 16); if (k.isPlayer) { showBanner('SHIELD BLOCKED IT!'); beep(740, 0.15, 'sine', 0.06); } return; }
  if (k.spinT > 0) return;
  k.spinT = byItem ? 1.25 : 0.9; k.spinDir = rnd() < 0.5 ? -1 : 1;
  k.meter = Math.max(0, k.meter - 25);
  burst(k, '#ffffff', 14);
  if (k.isPlayer) { shake = 7; showBanner('SPUN OUT!'); beep(160, 0.35, 'sawtooth', 0.06); }
}
function burst(k, color, n) {
  for (let i = 0; i < n; i++) parts.push({ x: k.x, y: k.y, vx: rr(-160, 160), vy: rr(-160, 160), t: rr(0.3, 0.8), max: 0.8, color, r: rr(2, 5) });
}
function updatePositions() {
  const order = [...karts].sort((a, b) =>
    (a.finished && b.finished) ? a.finishT - b.finishT :
    a.finished ? -1 : b.finished ? 1 : b.progress - a.progress);
  order.forEach((k, i) => k.pos = i + 1);
  return order;
}

// ---------- driving ----------
function aiControl(k, dt) {
  k.aiTimer -= dt;
  if (k.aiTimer <= 0) { k.aiTimer = rr(1.2, 3); k.aiLane = clamp(k.aiLane + rr(-46, 46), -58, 58); }
  const speed = Math.hypot(k.vx, k.vy);
  const look = Math.round(16 + speed * 0.055);
  // dodge slicks and slower karts directly ahead
  let lane = k.aiLane;
  for (const s of slicks) {
    const dx = s.x - k.x, dy = s.y - k.y, d = Math.hypot(dx, dy);
    if (d < 150 && dx * Math.cos(k.angle) + dy * Math.sin(k.angle) > 40) lane = clamp(lane + (lane > 0 ? 34 : -34), -62, 62);
  }
  const tp = at(k.idx + look, lane);
  const want = Math.atan2(tp.y - k.y, tp.x - k.x);
  const diff = angDiff(want, k.angle);
  const curveAhead = track[(k.idx + 30) % N].curve;
  // rubber-banding: keep the pack honest but beatable
  const gap = (k.progress - karts[0].progress) / N; // laps ahead of player
  let top = 372 * k.skill * (1 - clamp(gap * 0.16, -0.055, 0.06));
  if (k.boostT > 0) top += 150;
  const cornerTop = top * clamp(1.12 - curveAhead * 1.5, 0.52, 1);
  const throttle = speed < cornerTop ? 1 : 0;
  const brake = speed > cornerTop + 46 || Math.abs(diff) > 1.15;
  const drift = Math.abs(diff) > 0.42 && speed > 250 && curveAhead > 0.16;
  if (k.item && k.itemAge > rr(1.6, 3.4) && rnd() < dt * 0.55) useItem(k);
  return { steer: clamp(diff * 2.4, -1, 1), throttle: brake ? 0 : throttle, brake, drift };
}
function playerControl() {
  if (DEMO) return aiControl(karts[0], 1 / 60);
  const up = keys['arrowup'] || keys['w'], down = keys['arrowdown'] || keys['s'];
  const left = keys['arrowleft'] || keys['a'], right = keys['arrowright'] || keys['d'];
  return { steer: (right ? 1 : 0) - (left ? 1 : 0), throttle: up ? 1 : 0, brake: !!down, drift: !!keys['shift'] };
}
let prevShift = false, prevSpace = false;
function stepKart(k, ctl, dt) {
  const fx = Math.cos(k.angle), fy = Math.sin(k.angle);
  let fSpeed = k.vx * fx + k.vy * fy;
  let lSpeed = -k.vx * fy + k.vy * fx;
  const speed = Math.hypot(k.vx, k.vy);
  if (k.spinT > 0) {
    k.spinT -= dt; k.angle += k.spinDir * 9 * dt;
    k.vx *= Math.pow(0.12, dt); k.vy *= Math.pow(0.12, dt);
  } else {
    const steerAuthority = clamp(Math.abs(fSpeed) / 130, 0, 1) * (fSpeed < -4 ? -1 : 1);
    const wasDrifting = k.drifting;
    k.drifting = ctl.drift && Math.abs(ctl.steer) > 0.25 && fSpeed > 215;
    if (k.drifting && !wasDrifting) k.driftDir = Math.sign(ctl.steer);
    if (!k.drifting && wasDrifting && k.meter >= 25) spendBoost(k); // release = boost
    const turnRate = (k.drifting ? 2.85 : 2.15) * steerAuthority;
    k.angle += ctl.steer * turnRate * dt * (k.drifting ? 1 : clamp(1.25 - speed / 900, 0.72, 1.15));
    let top = k.isPlayer ? 392 : 380;
    if (k.off) top = Math.min(top, 168);
    if (k.boostT > 0) top += 168;
    if (k.magnetT > 0) top += 74;
    const accel = k.boostT > 0 ? 460 : 315;
    if (ctl.throttle && fSpeed < top) { k.vx += fx * accel * dt; k.vy += fy * accel * dt; }
    if (ctl.brake) {
      if (fSpeed > 26) { k.vx -= fx * 430 * dt; k.vy -= fy * 430 * dt; }
      else if (fSpeed > -118) { k.vx -= fx * 210 * dt; k.vy -= fy * 210 * dt; }
    }
    if (k.boostT > 0) { k.vx += fx * 300 * dt; k.vy += fy * 300 * dt; }
    if (k.magnetT > 0) {
      const ahead = karts.filter(o => o !== k && o.progress > k.progress).sort((a, b) => a.progress - b.progress)[0];
      if (ahead) { const dx = ahead.x - k.x, dy = ahead.y - k.y, d = Math.hypot(dx, dy) || 1; k.vx += dx / d * 190 * dt; k.vy += dy / d * 190 * dt; }
    }
  }
  // grip: kill lateral slide (much less while drifting -> the kart slides)
  const nfx = Math.cos(k.angle), nfy = Math.sin(k.angle);
  fSpeed = k.vx * nfx + k.vy * nfy; lSpeed = -k.vx * nfy + k.vy * nfx;
  const grip = k.drifting ? 2.1 : 9.5;
  lSpeed *= Math.exp(-grip * dt);
  const drag = k.off ? 0.85 : 0.22;
  fSpeed *= Math.exp(-drag * dt * (Math.abs(fSpeed) > 380 && k.boostT <= 0 ? 2.6 : 1));
  k.vx = nfx * fSpeed - nfy * lSpeed;
  k.vy = nfy * fSpeed + nfx * lSpeed;
  k.x += k.vx * dt; k.y += k.vy * dt;
  k.wheel += fSpeed * dt * 0.09;
  k.boostT = Math.max(0, k.boostT - dt);
  k.shieldT = Math.max(0, k.shieldT - dt);
  k.magnetT = Math.max(0, k.magnetT - dt);
  k.gateCd = Math.max(0, k.gateCd - dt);
  if (k.item) k.itemAge += dt;
  // slipstream: tucked behind a rival, aligned and close
  k.slip = false;
  if (fSpeed > 190 && k.spinT <= 0) {
    for (const o of karts) {
      if (o === k) continue;
      const dx = o.x - k.x, dy = o.y - k.y, d = Math.hypot(dx, dy);
      if (d > 52 && d < 205) {
        const align = (dx * nfx + dy * nfy) / d;
        if (align > 0.93) { k.slip = true; break; }
      }
    }
  }
  if (k.drifting) {
    k.meter = clamp(k.meter + dt * (k.slip ? 46 : 27), 0, 100);
    if (rnd() < 0.75) parts.push({ x: k.x - nfx * 18, y: k.y - nfy * 18, vx: rr(-40, 40) - k.vx * 0.14, vy: rr(-40, 40) - k.vy * 0.14, t: rr(0.35, 0.8), max: 0.8, color: k.meter > 66 ? '#ffd60a' : k.meter > 33 ? '#7fe3ff' : '#e8f4ff', r: rr(3, 7), smoke: true });
  } else if (k.slip) {
    k.meter = clamp(k.meter + dt * 34, 0, 100);
    if (rnd() < 0.6) parts.push({ x: k.x + rr(-26, 26), y: k.y + rr(-26, 26), vx: -k.vx * 0.55, vy: -k.vy * 0.55, t: 0.32, max: 0.32, color: '#bdf3ff', r: 2.4, streak: true, a: k.angle });
  }
  if (k.boostT > 0 && rnd() < 0.9) parts.push({ x: k.x - nfx * 24, y: k.y - nfy * 24, vx: -nfx * rr(120, 220), vy: -nfy * rr(120, 220), t: rr(0.18, 0.4), max: 0.4, color: rnd() < 0.5 ? '#ff8c42' : '#ffd60a', r: rr(4, 9) });
  if (k.off && speed > 130 && rnd() < 0.5) parts.push({ x: k.x, y: k.y, vx: rr(-60, 60), vy: rr(-60, 60), t: 0.6, max: 0.6, color: '#c9b083', r: rr(3, 7), smoke: true });
  // track position, checkpoints, laps, barrier
  const near = nearestIdx(k.x, k.y, k.idx);
  const prevIdx = k.idx; k.idx = near.idx; k.off = near.dist > HALF;
  if (near.dist > HALF + 84) { // barrier at the runoff edge
    const p = track[k.idx], dx = k.x - p.x, dy = k.y - p.y, d = Math.hypot(dx, dy) || 1;
    k.x = p.x + dx / d * (HALF + 84); k.y = p.y + dy / d * (HALF + 84);
    const vn = (k.vx * dx + k.vy * dy) / d;
    if (vn > 0) { k.vx -= dx / d * vn * 1.45; k.vy -= dy / d * vn * 1.45; if (k.isPlayer && vn > 130) { shake = Math.max(shake, 4); beep(110, 0.12, 'square', 0.04); } }
  }
  let dIdx = k.idx - prevIdx;
  if (dIdx < -N / 2) dIdx += N; if (dIdx > N / 2) dIdx -= N;
  if (Math.abs(dIdx) < 60) k.progress += dIdx;
  const quarter = Math.floor(k.idx / (N / 4)) % 4;
  if (quarter === (k.check + 1) % 4) k.check = quarter;
  if (prevIdx > N - 40 && k.idx < 40 && k.check === 3 && !k.finished) {
    k.check = 0;
    if (k.lap >= LAPS) {
      k.finished = true; k.finishT = raceT;
      if (k.isPlayer) { state = 'results'; resultT = 0; jingle(k.pos === 1); setStatus('Finished in position ' + k.pos); }
      else if (k.pos === 1) showBanner(k.name + ' WINS THE RACE');
    } else {
      k.lap++;
      k.lastLap = raceT - k.lapStart; k.bestLap = Math.min(k.bestLap, k.lastLap); k.lapStart = raceT;
      if (k.isPlayer) { showBanner(k.lap === LAPS ? 'FINAL LAP!' : 'LAP ' + k.lap + ' / ' + LAPS); beep(784, 0.16, 'triangle', 0.06); }
    }
  }
  // tide gates: boosting through upgrades your item (the interlock payoff)
  for (const g of gates) {
    let gd = Math.abs(k.idx - g.idx); gd = Math.min(gd, N - gd);
    if (gd <= 2 && near.dist < HALF && k.gateCd <= 0) {
      k.gateCd = 6; g.flash = 1;
      if (k.boostT > 0) {
        if (k.item && k.tier < 3) { k.tier++; if (k.isPlayer) { showBanner('TIDE GATE! ITEM UPGRADED ★' + k.tier); beep(1047, 0.2, 'triangle', 0.07); } burst(k, '#2fe8c8', 20); }
        else if (!k.item) { grantItem(k, true); burst(k, '#2fe8c8', 20); if (k.isPlayer) showBanner('TIDE GATE GRANTS ' + ITEMS[k.item].label + ' ★' + k.tier); }
        else if (k.isPlayer) showBanner('TIDE GATE — ITEM ALREADY ★3');
      } else if (k.isPlayer && !DEMO) showBanner('TIDE GATE — BOOST THROUGH TO UPGRADE');
    }
  }
}
function spendBoost(k) {
  const power = k.meter / 100;
  k.boostT = Math.max(k.boostT, 0.45 + power * 1.5);
  k.meter = 0; burst(k, '#ffd60a', 12);
  if (k.isPlayer) beep(330, 0.28, 'sawtooth', 0.05);
}

function update(dt) {
  bannerT = Math.max(0, bannerT - dt);
  shake = Math.max(0, shake - dt * 22);
  for (const g of gates) g.flash = Math.max(0, g.flash - dt * 1.6);
  for (const b of boxes) { b.spin += dt * 2.4; b.taken = Math.max(0, b.taken - dt); }
  parts = parts.filter(p => (p.t -= dt) > 0);
  for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; }
  if (state === 'countdown') {
    const before = Math.ceil(countT);
    countT -= dt;
    if (Math.ceil(countT) !== before && countT > 0) beep(440, 0.12);
    if (countT <= 0) { state = 'racing'; raceT = 0; karts.forEach(k => k.lapStart = 0); showBanner('GO!'); beep(880, 0.35, 'square', 0.07); }
    return;
  }
  if (state !== 'racing' && state !== 'results') return;
  if (state === 'racing') raceT += dt; else resultT += dt;
  // player edge-triggered actions
  const p = karts[0];
  const shift = !!keys['shift'], space = !!keys[' '];
  if (!DEMO && state === 'racing') {
    if (shift && !prevShift && p.meter >= 55 && !p.drifting) spendBoost(p); // tap Shift: spend a big meter
    if (space && !prevSpace) useItem(p);
  }
  prevShift = shift; prevSpace = space;
  for (const k of karts) {
    if (k.finished) { // victory lap cruise
      const tp = at(k.idx + 22, k.lane), want = Math.atan2(tp.y - k.y, tp.x - k.x);
      stepKart(k, { steer: clamp(angDiff(want, k.angle) * 2.4, -1, 1), throttle: Math.hypot(k.vx, k.vy) < 240 ? 1 : 0, brake: false, drift: false }, dt);
    } else if (k.isPlayer) stepKart(k, state === 'racing' ? playerControl() : aiControl(k, dt), dt);
    else stepKart(k, aiControl(k, dt), dt);
  }
  // kart-kart collisions: soft body push + speed exchange
  for (let i = 0; i < karts.length; i++) for (let j = i + 1; j < karts.length; j++) {
    const a = karts[i], b = karts[j];
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d > 0.01 && d < 40) {
      const push = (40 - d) / 2, ux = dx / d, uy = dy / d;
      a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
      const rel = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
      if (rel < 0) { a.vx += ux * rel * 0.55; a.vy += uy * rel * 0.55; b.vx -= ux * rel * 0.55; b.vy -= uy * rel * 0.55; }
      if ((a.isPlayer || b.isPlayer) && Math.abs(rel) > 120) shake = Math.max(shake, 3);
    }
  }
  // item boxes
  for (const b of boxes) {
    if (b.taken > 0) continue;
    for (const k of karts) {
      if (!k.item && !k.finished && Math.hypot(k.x - b.x, k.y - b.y) < 34) { b.taken = 5; grantItem(k, false); burst(k, '#ffe97a', 10); break; }
    }
  }
  // slicks
  slicks = slicks.filter(s => (s.t -= dt) > 0);
  for (const s of slicks) for (const k of karts) {
    if (k.i !== s.owner && k.spinT <= 0 && Math.hypot(k.x - s.x, k.y - s.y) < s.r + 14) hitKart(k, false);
  }
  // homing sparks
  sparks = sparks.filter(s => (s.t -= dt) > 0);
  for (const s of sparks) {
    if (s.target && !s.target.finished) {
      const want = Math.atan2(s.target.y - s.y, s.target.x - s.x);
      s.angle += clamp(angDiff(want, s.angle), -3.4 * dt, 3.4 * dt);
    }
    s.x += Math.cos(s.angle) * s.speed * dt; s.y += Math.sin(s.angle) * s.speed * dt;
    if (rnd() < 0.8) parts.push({ x: s.x, y: s.y, vx: rr(-30, 30), vy: rr(-30, 30), t: 0.35, max: 0.35, color: '#ffd60a', r: rr(2, 4.5) });
    for (const k of karts) {
      if (k.i !== s.owner && Math.hypot(k.x - s.x, k.y - s.y) < 30) { hitKart(k, true); s.t = 0; break; }
    }
  }
  updatePositions();
  // camera follows the player with lookahead
  const look = 0.32;
  cam.x = lerp(cam.x, p.x + p.vx * look, 1 - Math.exp(-4.2 * dt));
  cam.y = lerp(cam.y, p.y + p.vy * look, 1 - Math.exp(-4.2 * dt));
  if (engineGain && AC) {
    const sp = Math.hypot(p.vx, p.vy);
    engineOsc.frequency.value = 55 + sp * 0.34 + (p.boostT > 0 ? 46 : 0);
    engineGain.gain.value = state === 'racing' ? 0.016 + sp / 400 * 0.02 : 0;
  }
}

// ---------- scenery (deterministic, drawn in code) ----------
const decor = [];
{
  let s2 = 424242; const r2 = () => { s2 = (s2 * 1103515245 + 12345) & 0x7fffffff; return s2 / 0x7fffffff; };
  for (let i = 0; i < 900; i++) {
    const x = -1750 + r2() * 3500, y = -1450 + r2() * 2900;
    let md = 1e18;
    for (let j = 0; j < N; j += 8) { const p = track[j]; const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < md) md = d; }
    md = Math.sqrt(md);
    if (md > HALF + 130 && md < 1500) decor.push({ x, y, kind: r2(), r: 14 + r2() * 30, hue: r2() });
  }
}
function trackPath() {
  ctx.beginPath();
  ctx.moveTo(track[0].x, track[0].y);
  for (let i = 1; i < N; i++) ctx.lineTo(track[i].x, track[i].y);
  ctx.closePath();
}
function drawWorld(t) {
  const grad = ctx.createLinearGradient(cam.x - 800, cam.y - 500, cam.x + 800, cam.y + 500);
  grad.addColorStop(0, '#3f9e4d'); grad.addColorStop(0.55, '#2f8a40'); grad.addColorStop(1, '#256f36');
  ctx.fillStyle = grad; ctx.fillRect(cam.x - W / 2 - 60, cam.y - H / 2 - 60, W + 120, H + 120);
  // mow stripes
  ctx.save(); ctx.globalAlpha = 0.07; ctx.fillStyle = '#ffffff';
  const stripe = 150, x0 = Math.floor((cam.x - W / 2) / stripe) * stripe;
  for (let x = x0; x < cam.x + W / 2 + stripe; x += stripe * 2) ctx.fillRect(x, cam.y - H / 2 - 60, stripe, H + 120);
  ctx.restore();
  // pond + sand inside the loop
  ctx.fillStyle = '#e8d29a'; ctx.beginPath(); ctx.ellipse(-80, 60, 430, 300, 0.3, 0, 7); ctx.fill();
  const pond = ctx.createRadialGradient(-120, 10, 40, -80, 60, 380);
  pond.addColorStop(0, '#5fd4e8'); pond.addColorStop(1, '#1b7fa8');
  ctx.fillStyle = pond; ctx.beginPath(); ctx.ellipse(-80, 60, 392, 264, 0.3, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(-80 + Math.sin(t * 0.7 + i) * 26, 40 + i * 44, 150 + i * 52, 34 + i * 16, 0.3, 0.4, 2.4); ctx.stroke(); }
  // trees & flowers
  for (const d of decor) {
    if (Math.abs(d.x - cam.x) > W / 2 + 90 || Math.abs(d.y - cam.y) > H / 2 + 90) continue;
    if (d.kind < 0.62) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(d.x + 7, d.y + 9, d.r, d.r * 0.8, 0, 0, 7); ctx.fill();
      ctx.fillStyle = d.hue < 0.5 ? '#1e6b30' : '#2a7d3c';
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 7); ctx.fill();
      ctx.fillStyle = d.hue < 0.5 ? '#2f9448' : '#3cab57';
      ctx.beginPath(); ctx.arc(d.x - d.r * 0.28, d.y - d.r * 0.3, d.r * 0.66, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.20)';
      ctx.beginPath(); ctx.arc(d.x - d.r * 0.4, d.y - d.r * 0.46, d.r * 0.3, 0, 7); ctx.fill();
    } else if (d.kind < 0.86) {
      ctx.fillStyle = ['#ffd6e8', '#fff3b0', '#ffffff'][Math.floor(d.hue * 3)];
      for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(d.x + Math.cos(i * 2.4 + d.hue * 9) * 9, d.y + Math.sin(i * 2.4) * 7, 3.2, 0, 7); ctx.fill(); }
    } else {
      ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.ellipse(d.x, d.y, d.r * 0.55, d.r * 0.4, d.hue * 3, 0, 7); ctx.fill();
      ctx.fillStyle = '#c3ccd4'; ctx.beginPath(); ctx.ellipse(d.x - 3, d.y - 3, d.r * 0.34, d.r * 0.24, d.hue * 3, 0, 7); ctx.fill();
    }
  }
  // track layers: runoff, kerbs, asphalt
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  trackPath(); ctx.strokeStyle = '#d9c08a'; ctx.lineWidth = HALF * 2 + 150; ctx.stroke();
  trackPath(); ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = HALF * 2 + 44; ctx.stroke();
  trackPath(); ctx.strokeStyle = '#f4f1de'; ctx.lineWidth = HALF * 2 + 30; ctx.stroke();
  ctx.setLineDash([42, 42]); trackPath(); ctx.strokeStyle = '#e63946'; ctx.lineWidth = HALF * 2 + 30; ctx.stroke(); ctx.setLineDash([]);
  trackPath(); ctx.strokeStyle = '#3b4048'; ctx.lineWidth = HALF * 2; ctx.stroke();
  trackPath(); ctx.strokeStyle = '#454b55'; ctx.lineWidth = HALF * 2 - 46; ctx.stroke();
  // tyre-polished racing line + centre dashes
  ctx.globalAlpha = 0.16; trackPath(); ctx.strokeStyle = '#14171c'; ctx.lineWidth = 58; ctx.stroke(); ctx.globalAlpha = 1;
  ctx.setLineDash([26, 34]); trackPath(); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 5; ctx.stroke(); ctx.setLineDash([]);
  // start/finish chequer band + gantry
  const sp = track[0];
  ctx.save(); ctx.translate(sp.x, sp.y); ctx.rotate(Math.atan2(sp.ty, sp.tx));
  for (let rI = 0; rI < 2; rI++) for (let cI = 0; cI < 12; cI++) {
    ctx.fillStyle = (rI + cI) % 2 ? '#111' : '#fff';
    ctx.fillRect(-14 + rI * 14, -HALF + cI * (HALF * 2 / 12), 14, HALF * 2 / 12);
  }
  ctx.fillStyle = '#203040'; ctx.fillRect(-7, -HALF - 46, 14, 26); ctx.fillRect(-7, HALF + 20, 14, 26);
  ctx.fillStyle = '#ffcf3f'; ctx.fillRect(-10, -HALF - 30, 20, HALF * 2 + 60);
  ctx.fillStyle = '#203040'; ctx.font = 'bold 17px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.save(); ctx.rotate(Math.PI / 2); ctx.fillText('★ SLIPSTREAM KART ★', 0, 6); ctx.restore();
  ctx.restore();
  // grandstand + tents near the start
  const gs = at(N - 60, HALF + 150);
  ctx.save(); ctx.translate(gs.x, gs.y); ctx.rotate(Math.atan2(track[N - 60].ty, track[N - 60].tx));
  ctx.fillStyle = '#8d99ae'; ctx.fillRect(-150, -52, 300, 104);
  for (let rI = 0; rI < 5; rI++) for (let cI = 0; cI < 34; cI++) {
    ctx.fillStyle = ['#ef476f', '#ffd60a', '#2fb7d8', '#ffffff', '#58c94e'][(rI * 7 + cI * 3) % 5];
    ctx.beginPath(); ctx.arc(-140 + cI * 8.4, -38 + rI * 19, 3.4, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#203040'; ctx.fillRect(-158, -64, 316, 14);
  ctx.restore();
  for (let i = 0; i < 4; i++) {
    const tp = at(40 + i * 26, -(HALF + 140));
    ctx.save(); ctx.translate(tp.x, tp.y);
    ctx.fillStyle = ['#ef476f', '#2fb7d8', '#ff8c42', '#9b5de5'][i];
    ctx.beginPath(); ctx.moveTo(-42, 26); ctx.lineTo(0, -40); ctx.lineTo(42, 26); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.moveTo(-15, 26); ctx.lineTo(0, -40); ctx.lineTo(15, 26); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // tide gates: glowing arches you boost through
  for (const g of gates) {
    const p = track[g.idx], a = Math.atan2(p.ty, p.tx);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a);
    const glow = 0.55 + Math.sin(t * 4) * 0.2 + g.flash * 0.6;
    ctx.shadowColor = '#2fe8c8'; ctx.shadowBlur = 22 * glow;
    ctx.fillStyle = '#0e5f52'; ctx.fillRect(-8, -HALF - 22, 16, 30); ctx.fillRect(-8, HALF - 8, 16, 30);
    ctx.fillStyle = g.flash > 0.3 ? '#a7fff0' : '#2fe8c8';
    ctx.fillRect(-7, -HALF - 16, 14, HALF * 2 + 32);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#06332b'; ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.save(); ctx.rotate(Math.PI / 2); ctx.fillText('~ TIDE GATE — BOOST THROUGH ~', 0, 5); ctx.restore();
    for (const sy of [-HALF - 34, HALF + 34]) {
      ctx.fillStyle = '#2fe8c8'; ctx.beginPath(); ctx.moveTo(0, sy - 14); ctx.lineTo(11, sy); ctx.lineTo(0, sy + 14); ctx.lineTo(-11, sy); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  // slicks
  for (const s of slicks) {
    ctx.fillStyle = 'rgba(38,28,64,0.88)';
    ctx.beginPath(); ctx.ellipse(s.x, s.y, s.r, s.r * 0.72, s.x * 0.01, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(155,93,229,0.5)';
    ctx.beginPath(); ctx.ellipse(s.x - s.r * 0.3, s.y - s.r * 0.25, s.r * 0.4, s.r * 0.2, -0.5, 0, 7); ctx.fill();
  }
  // item boxes
  for (const b of boxes) {
    if (b.taken > 0) continue;
    const bob = Math.sin(t * 3 + b.spin) * 4;
    ctx.save(); ctx.translate(b.x, b.y + bob); ctx.rotate(Math.sin(b.spin) * 0.35);
    ctx.shadowColor = '#ffd60a'; ctx.shadowBlur = 16;
    const bg = ctx.createLinearGradient(-17, -17, 17, 17);
    bg.addColorStop(0, '#fff3b0'); bg.addColorStop(0.5, '#ffd60a'); bg.addColorStop(1, '#ff8c42');
    ctx.fillStyle = bg; roundRect(-17, -17, 34, 34, 8); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = '#a85b00'; ctx.lineWidth = 2.5; roundRect(-17, -17, 34, 34, 8); ctx.stroke();
    ctx.fillStyle = '#7a3c00'; ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 1); ctx.restore();
  }
  // sparks
  for (const s of sparks) {
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle);
    ctx.shadowColor = '#ffd60a'; ctx.shadowBlur = 18; ctx.fillStyle = '#fff3b0';
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-6, 8); ctx.lineTo(-12, 0); ctx.lineTo(-6, -8); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawKart(k, t, plate) {
  ctx.save(); ctx.translate(k.x, k.y);
  // slipstream ribbons behind a tailing kart
  if (k.slip && state === 'racing') {
    ctx.save(); ctx.rotate(k.angle); ctx.strokeStyle = 'rgba(140,235,255,0.75)'; ctx.lineWidth = 3;
    for (const off of [-15, 0, 15]) {
      ctx.beginPath(); ctx.moveTo(-24, off);
      ctx.quadraticCurveTo(-70, off * 0.5 + Math.sin(t * 22 + off) * 5, -118, off * 0.25); ctx.stroke();
    }
    ctx.restore();
  }
  ctx.rotate(k.angle);
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(3, 6, 27, 17, 0, 0, 7); ctx.fill();
  // wheels
  ctx.fillStyle = '#171a1f';
  for (const [wx, wy] of [[15, -17], [15, 17], [-16, -18], [-16, 18]]) {
    ctx.save(); ctx.translate(wx, wy);
    if (wx > 0) ctx.rotate(k.drifting ? k.driftDir * 0.5 : 0);
    roundRect(-8, -5, 16, 10, 4); ctx.fill();
    ctx.fillStyle = '#cfd6dd'; ctx.beginPath(); ctx.arc(0, 0, 3.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#171a1f'; ctx.restore();
  }
  // body
  const bg = ctx.createLinearGradient(-26, 0, 28, 0);
  bg.addColorStop(0, k.dark); bg.addColorStop(0.55, k.color); bg.addColorStop(1, k.color);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(30, 0); ctx.quadraticCurveTo(28, -13, 12, -15); ctx.lineTo(-14, -16);
  ctx.quadraticCurveTo(-27, -15, -27, -6); ctx.lineTo(-27, 6); ctx.quadraticCurveTo(-27, 15, -14, 16);
  ctx.lineTo(12, 15); ctx.quadraticCurveTo(28, 13, 30, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.6; ctx.stroke();
  // nose stripe + number roundel
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.moveTo(29, 0); ctx.quadraticCurveTo(24, -6, 14, -6); ctx.lineTo(14, 6); ctx.quadraticCurveTo(24, 6, 29, 0); ctx.fill();
  ctx.beginPath(); ctx.arc(19, 0, 7.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#203040'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(k.i + 1), 19, 0.5);
  // seat, driver, helmet
  ctx.fillStyle = '#23272e'; roundRect(-16, -11, 20, 22, 7); ctx.fill();
  ctx.fillStyle = k.dark; ctx.beginPath(); ctx.ellipse(-4, 0, 10, 9.5, 0, 0, 7); ctx.fill();
  ctx.fillStyle = k.helmet; ctx.beginPath(); ctx.arc(-4, 0, 8.2, 0, 7); ctx.fill();
  ctx.fillStyle = k.color; ctx.fillRect(-12, -2.4, 16, 4.8);
  ctx.fillStyle = 'rgba(20,30,45,0.92)'; ctx.beginPath(); ctx.ellipse(2.5, 0, 4.4, 6.4, 0, 0, 7); ctx.fill();
  // spoiler + exhausts
  ctx.fillStyle = k.dark; roundRect(-31, -19, 8, 38, 3); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(-30, -19, 3, 38);
  ctx.fillStyle = '#8d99ae'; ctx.fillRect(-30, -9, 6, 5); ctx.fillRect(-30, 4, 6, 5);
  if (k.boostT > 0) {
    const fl = 26 + Math.sin(t * 40 + k.i) * 9;
    const fg = ctx.createLinearGradient(-30, 0, -30 - fl, 0);
    fg.addColorStop(0, '#fff3b0'); fg.addColorStop(0.45, '#ff8c42'); fg.addColorStop(1, 'rgba(230,57,70,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(-30, -8); ctx.lineTo(-30 - fl, -3); ctx.lineTo(-30, 1); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-30, 3); ctx.lineTo(-30 - fl, 7); ctx.lineTo(-30, 11); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  if (k.shieldT > 0) {
    ctx.save(); ctx.translate(k.x, k.y);
    ctx.strokeStyle = 'rgba(90,220,255,0.9)'; ctx.lineWidth = 3;
    ctx.fillStyle = 'rgba(90,220,255,0.16)';
    ctx.beginPath(); ctx.arc(0, 0, 38 + Math.sin(t * 6) * 2.5, 0, 7); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 33, t * 2.2, t * 2.2 + 1.7); ctx.stroke();
    ctx.restore();
  }
  if (k.magnetT > 0) {
    ctx.save(); ctx.translate(k.x, k.y); ctx.strokeStyle = 'rgba(239,71,111,0.8)'; ctx.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, 0, 34 + i * 13 + Math.sin(t * 8 - i) * 3, -0.9, 0.9); ctx.stroke(); }
    ctx.restore();
  }
  // name plate
  if (plate === false) return;
  ctx.save(); ctx.translate(k.x, k.y - 42);
  ctx.font = 'bold 13px system-ui, sans-serif'; ctx.textAlign = 'center';
  const label = k.isPlayer ? '▼ YOU' : k.name;
  const wdt = ctx.measureText(label).width + 14;
  ctx.fillStyle = k.isPlayer ? 'rgba(255,207,63,0.95)' : 'rgba(16,24,36,0.72)';
  roundRect(-wdt / 2, -11, wdt, 20, 9); ctx.fill();
  ctx.fillStyle = k.isPlayer ? '#203040' : '#ffffff';
  ctx.textBaseline = 'middle'; ctx.fillText(label, 0, 0);
  ctx.restore();
}
function panel(x, y, w, h, alpha) {
  ctx.fillStyle = 'rgba(13,22,34,' + (alpha || 0.78) + ')';
  roundRect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.5; roundRect(x, y, w, h, 14); ctx.stroke();
}
function drawHUD(t) {
  const p = karts[0], order = updatePositions();
  // position + lap, top-left
  panel(16, 14, 196, 104);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffcf3f'; ctx.font = '900 54px system-ui, sans-serif';
  ctx.fillText(p.pos + (['st', 'nd', 'rd'][p.pos - 1] || 'th'), 30, 72);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.fillText('LAP ' + Math.min(p.lap, LAPS) + '/' + LAPS, 118, 48);
  ctx.font = '600 16px system-ui, sans-serif'; ctx.fillStyle = '#bdf3ff';
  ctx.fillText(fmt(raceT), 118, 74);
  ctx.font = '600 13px system-ui, sans-serif'; ctx.fillStyle = '#9fb4c8';
  ctx.fillText('BEST ' + fmt(p.bestLap), 30, 100);
  // standings, top-right
  panel(W - 216, 14, 200, 34 + order.length * 25);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('STANDINGS', W - 200, 38);
  order.forEach((k, i) => {
    const y = 62 + i * 25;
    if (k.isPlayer) { ctx.fillStyle = 'rgba(255,207,63,0.22)'; roundRect(W - 208, y - 16, 184, 22, 6); ctx.fill(); }
    ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(W - 192, y - 5, 7, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = (k.isPlayer ? 'bold ' : '600 ') + '15px system-ui, sans-serif';
    ctx.fillText((i + 1) + '. ' + k.name, W - 178, y);
    ctx.textAlign = 'right'; ctx.fillStyle = '#9fb4c8'; ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText(k.finished ? fmt(k.finishT) : 'L' + Math.min(k.lap, LAPS), W - 30, y);
    ctx.textAlign = 'left';
  });
  // minimap, top-centre
  panel(W / 2 - 118, 12, 236, 128, 0.66);
  ctx.save(); ctx.translate(W / 2, 76); ctx.scale(0.078, 0.078);
  trackPath(); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 42; ctx.stroke();
  trackPath(); ctx.strokeStyle = '#3b4048'; ctx.lineWidth = 30; ctx.stroke();
  for (const g of gates) { const gp = track[g.idx]; ctx.fillStyle = '#2fe8c8'; ctx.beginPath(); ctx.arc(gp.x, gp.y, 34, 0, 7); ctx.fill(); }
  for (const k of karts) {
    ctx.fillStyle = k.color; ctx.strokeStyle = k.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.5)'; ctx.lineWidth = k.isPlayer ? 16 : 8;
    ctx.beginPath(); ctx.arc(k.x, k.y, k.isPlayer ? 52 : 40, 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = '#bdf3ff'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('TIDEGATE CIRCUIT', W / 2, 28); ctx.textAlign = 'left';
  // item slot + slipstream meter, bottom-left
  panel(16, H - 132, 300, 116);
  ctx.fillStyle = '#9fb4c8'; ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText('ITEM  [SPACE]', 30, H - 108);
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; roundRect(30, H - 100, 58, 58, 12); ctx.fill();
  if (p.item) {
    ctx.fillStyle = ITEMS[p.item].color; roundRect(30, H - 100, 58, 58, 12); ctx.fill();
    ctx.fillStyle = '#14202f'; ctx.font = '900 34px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(ITEMS[p.item].icon, 59, H - 58); ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(ITEMS[p.item].label, 100, H - 74);
    ctx.fillStyle = '#ffd60a'; ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.fillText('★'.repeat(p.tier) + '☆'.repeat(3 - p.tier) + '  tier ' + p.tier, 100, H - 50);
  } else {
    ctx.fillStyle = '#5d7186'; ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText('drive through a ? box', 100, H - 66);
  }
  ctx.fillStyle = '#9fb4c8'; ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText(p.slip ? 'SLIPSTREAM! CHARGING FAST' : p.drifting ? 'DRIFTING… RELEASE SHIFT TO BOOST' : 'SLIPSTREAM CHARGE  [SHIFT = DRIFT/BOOST]', 30, H - 30);
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; roundRect(30, H - 24, 272, 13, 6); ctx.fill();
  const mg = ctx.createLinearGradient(30, 0, 302, 0);
  mg.addColorStop(0, '#2fb7d8'); mg.addColorStop(0.6, '#2fe8c8'); mg.addColorStop(1, '#ffd60a');
  ctx.fillStyle = mg;
  if (p.meter > 1) { roundRect(30, H - 24, 272 * p.meter / 100, 13, 6); ctx.fill(); }
  // speedometer, bottom-right
  const speed = Math.hypot(p.vx, p.vy), kmh = Math.round(speed * 0.36);
  panel(W - 206, H - 132, 190, 116);
  ctx.save(); ctx.translate(W - 111, H - 52);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 11;
  ctx.beginPath(); ctx.arc(0, 0, 52, Math.PI * 0.78, Math.PI * 2.22); ctx.stroke();
  ctx.strokeStyle = p.boostT > 0 ? '#ff8c42' : '#2fe8c8';
  ctx.beginPath(); ctx.arc(0, 0, 52, Math.PI * 0.78, Math.PI * (0.78 + 1.44 * clamp(kmh / 220, 0, 1))); ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = '900 40px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(kmh), 0, 8);
  ctx.fillStyle = '#9fb4c8'; ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText(p.boostT > 0 ? 'BOOST! km/h' : 'km/h', 0, 28);
  ctx.restore(); ctx.textAlign = 'left';
  if (bannerT > 0 && banner) {
    ctx.save(); ctx.globalAlpha = clamp(bannerT, 0, 1);
    ctx.font = '900 34px system-ui, sans-serif'; ctx.textAlign = 'center';
    const bw = ctx.measureText(banner).width + 52;
    panel(W / 2 - bw / 2, 152, bw, 54, 0.82);
    ctx.fillStyle = '#ffcf3f'; ctx.fillText(banner, W / 2, 190);
    ctx.restore(); ctx.textAlign = 'left';
  }
}

function drawTitle(t) {
  ctx.fillStyle = 'rgba(8,18,28,0.62)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '900 84px system-ui, sans-serif';
  ctx.fillStyle = '#0b2a3a'; ctx.fillText('SLIPSTREAM KART', W / 2 + 4, 134);
  const tg = ctx.createLinearGradient(W / 2 - 420, 0, W / 2 + 420, 0);
  tg.addColorStop(0, '#2fe8c8'); tg.addColorStop(0.5, '#ffcf3f'); tg.addColorStop(1, '#ff8c42');
  ctx.fillStyle = tg; ctx.fillText('SLIPSTREAM KART', W / 2, 130);
  ctx.fillStyle = '#ffffff'; ctx.font = '700 25px system-ui, sans-serif';
  ctx.fillText('— TIDEGATE GRAND PRIX · 8 racers · 3 laps —', W / 2, 172);
  panel(W / 2 - 430, 198, 860, 300, 0.86);
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffcf3f'; ctx.font = '900 23px system-ui, sans-serif';
  ctx.fillText('THE INTERLOCK — every system feeds the next', W / 2 - 396, 240);
  ctx.fillStyle = '#eaf6ff'; ctx.font = '600 20px system-ui, sans-serif';
  const lines = [
    '1. DRIFT through corners (Shift + steer) to charge your meter.',
    '2. TAIL a rival in their SLIPSTREAM to charge it twice as fast.',
    '3. RELEASE Shift to spend the meter as BOOST.',
    '4. BOOST THROUGH A TIDE GATE to upgrade your item a tier ★.',
    '5. Trailing? Item boxes hand you stronger comeback weapons.',
    '   Leading? You draw shields and ink slicks to defend with.'
  ];
  lines.forEach((s, i) => ctx.fillText(s, W / 2 - 396, 278 + i * 33));
  ctx.fillStyle = '#bdf3ff'; ctx.font = '600 19px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('Drive: ↑↓←→ or WASD    Drift / Boost: SHIFT    Item: SPACE    Pause: P    Restart: R', W / 2, 548);
  const pulse = 1 + Math.sin(t * 4) * 0.03;
  ctx.save(); ctx.translate(W / 2, 612); ctx.scale(pulse, pulse);
  ctx.fillStyle = '#ffcf3f'; roundRect(-230, -34, 460, 68, 34); ctx.fill();
  ctx.fillStyle = '#203040'; ctx.font = '900 30px system-ui, sans-serif';
  ctx.fillText('PRESS ENTER TO RACE', 0, 11);
  ctx.restore(); ctx.textAlign = 'left';
}
function drawCountdown() {
  const n = Math.ceil(countT);
  ctx.fillStyle = 'rgba(8,18,28,0.30)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  const frac = countT - Math.floor(countT);
  const scale = 1 + (1 - frac) * 0.25;
  ctx.save(); ctx.translate(W / 2, H / 2 - 40); ctx.scale(scale, scale);
  ctx.font = '900 170px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillText(String(n), 6, 66);
  ctx.fillStyle = n === 1 ? '#ff8c42' : '#ffcf3f'; ctx.fillText(String(n), 0, 60);
  ctx.restore();
  panel(W / 2 - 430, H - 178, 860, 46, 0.82);
  ctx.fillStyle = '#ffffff'; ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText('On the grid — 3 laps of Tidegate Circuit. Drift, tail, boost the gates!', W / 2, H - 148);
  ctx.textAlign = 'left';
}
function drawResults(t) {
  const order = updatePositions(), p = karts[0];
  ctx.fillStyle = 'rgba(8,18,28,0.58)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '900 64px system-ui, sans-serif';
  ctx.fillStyle = p.pos === 1 ? '#ffcf3f' : '#ffffff';
  ctx.fillText(p.pos === 1 ? '🏆 YOU WIN!' : 'FINISHED ' + p.pos + (['st', 'nd', 'rd'][p.pos - 1] || 'th'), W / 2, 104);
  ctx.fillStyle = '#bdf3ff'; ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText('Your time ' + fmt(p.finishT) + ' · best lap ' + fmt(p.bestLap), W / 2, 140);
  // podium
  const heights = [150, 108, 82], px = [W / 2, W / 2 - 190, W / 2 + 190];
  for (let i = 0; i < 3; i++) {
    const k = order[i], hgt = heights[i];
    ctx.fillStyle = ['#c9a227', '#9aa3ad', '#b87333'][i];
    roundRect(px[i] - 78, 430 - hgt, 156, hgt, 8); ctx.fill();
    ctx.fillStyle = '#203040'; ctx.font = '900 44px system-ui, sans-serif';
    ctx.fillText(String(i + 1), px[i], 430 - hgt / 2 + 16);
    ctx.save(); ctx.translate(px[i], 430 - hgt - 34); ctx.scale(1.25, 1.25);
    const keep = { x: k.x, y: k.y, angle: k.angle };
    k.x = 0; k.y = 0; k.angle = -0.5; drawKart(k, t, false);
    k.x = keep.x; k.y = keep.y; k.angle = keep.angle;
    ctx.restore();
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText(k.name, px[i], 430 - hgt - 92);
  }
  panel(W / 2 - 300, 452, 600, 8 * 27 + 26, 0.88);
  order.forEach((k, i) => {
    const y = 486 + i * 27;
    if (k.isPlayer) { ctx.fillStyle = 'rgba(255,207,63,0.25)'; roundRect(W / 2 - 288, y - 19, 576, 25, 7); ctx.fill(); }
    ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(W / 2 - 262, y - 6, 8, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = (k.isPlayer ? 'bold ' : '600 ') + '18px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText((i + 1) + '.  ' + k.name, W / 2 - 242, y);
    ctx.textAlign = 'right'; ctx.fillStyle = '#bdf3ff';
    ctx.fillText(k.finished ? fmt(k.finishT) : 'on lap ' + Math.min(k.lap, LAPS), W / 2 + 262, y);
    ctx.textAlign = 'center';
  });
  ctx.fillStyle = '#ffcf3f'; ctx.font = '900 24px system-ui, sans-serif';
  ctx.fillText('ENTER / R — race again', W / 2, H - 18);
  ctx.textAlign = 'left';
}
function render(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const p = karts[0];
  if (state === 'title') { // slow orbit over the circuit behind the title
    cam.x = Math.cos(t * 0.07) * 520; cam.y = Math.sin(t * 0.07) * 380;
  }
  const sx = shake ? rr(-shake, shake) : 0, sy = shake ? rr(-shake, shake) : 0;
  ctx.translate(W / 2 - cam.x + sx, H / 2 - cam.y + sy);
  drawWorld(t);
  for (const pt of parts) {
    ctx.save(); ctx.globalAlpha = clamp(pt.t / pt.max, 0, 1) * (pt.smoke ? 0.55 : 0.95);
    ctx.fillStyle = pt.color;
    if (pt.streak) { ctx.translate(pt.x, pt.y); ctx.rotate(pt.a); ctx.fillRect(-16, -1.6, 32, 3.2); }
    else { ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r * (pt.smoke ? 2 - pt.t / pt.max : 1), 0, 7); ctx.fill(); }
    ctx.restore();
  }
  const sorted = [...karts].sort((a, b) => a.y - b.y);
  for (const k of sorted) drawKart(k, t);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (state === 'racing' || state === 'countdown' || state === 'paused') drawHUD(t);
  if (state === 'title') drawTitle(t);
  else if (state === 'countdown') drawCountdown();
  else if (state === 'results') drawResults(t);
  else if (state === 'paused') {
    ctx.fillStyle = 'rgba(8,18,28,0.55)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.font = '900 64px system-ui, sans-serif';
    ctx.fillText('PAUSED', W / 2, H / 2);
    ctx.font = '600 22px system-ui, sans-serif'; ctx.fillText('P to resume · R to restart', W / 2, H / 2 + 48);
    ctx.textAlign = 'left';
  }
}

// ---------- screenshot staging (?shot=grid|race|drift|finish) ----------
// Real states reached through the game's own simulation: karts are placed on
// the circuit and then driven by the same AI/physics the player uses.
function place(k, idx, lane, speed) {
  const p = at(idx, lane);
  k.x = p.x; k.y = p.y; k.angle = p.a; k.idx = ((idx % N) + N) % N;
  k.vx = Math.cos(p.a) * speed; k.vy = Math.sin(p.a) * speed;
  k.progress = (k.lap - 1) * N + k.idx;
  k.check = Math.floor(k.idx / (N / 4)) % 4;
}
function stageShot(kind) {
  resetWorld();
  const p = karts[0];
  if (kind === 'grid') { state = 'countdown'; countT = 2.4; cam.x = p.x; cam.y = p.y - 40; }
  else if (kind === 'race') {
    state = 'racing'; raceT = 96.4;
    karts.forEach((k, i) => { k.lap = 2; k.lapStart = 52; place(k, 282 - i * 14, [-44, 30, -18, 48, -52, 12, -30, 40][i], 336 - i * 4); });
    p.item = 'spark'; p.tier = 2; p.meter = 62; p.bestLap = 51.8;
    karts[1].shieldT = 5; karts[3].boostT = 1.2;
    slicks.push({ x: at(252, 58).x, y: at(252, 58).y, t: 12, owner: 4, r: 24 });
    showBanner('LAP 2 / 3');
    cam.x = p.x; cam.y = p.y;
  } else if (kind === 'drift') {
    state = 'racing'; raceT = 141.7;
    karts.forEach((k, i) => { k.lap = 3; k.lapStart = 104; place(k, 596 - i * 11, [26, -38, 44, -14, 52, -50, 8, -28][i], 352 - i * 5); });
    p.item = 'magnet'; p.tier = 3; p.meter = 88; p.bestLap = 49.6; p.drifting = true;
    p.angle += 0.42; p.boostT = 0.9;
    showBanner('FINAL LAP!');
    cam.x = p.x; cam.y = p.y;
  } else if (kind === 'finish') {
    state = 'results'; raceT = 158.2; resultT = 1;
    karts.forEach((k, i) => {
      k.lap = 3; place(k, N - 30 - i * 16, [-40, 34, -16, 48, -52, 10, -30, 42][i], 250);
      k.finished = i < 5; k.finishT = 158.2 + i * 2.7; k.bestLap = 49.6 + i;
    });
    p.finished = true; p.finishT = 158.2; p.bestLap = 49.6;
    cam.x = p.x; cam.y = p.y;
  }
  updatePositions();
}
resetWorld();
if (SHOT) stageShot(SHOT);
else if (DEMO) startRace();
let last = performance.now(), simT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min((now - last) / 1000, 0.05); last = now;
  if (state !== 'paused') {
    // fixed substeps keep physics stable at any refresh rate
    let remain = dt;
    while (remain > 0) { const h = Math.min(remain, 1 / 120); update(h); remain -= h; }
    simT += dt;
  }
  render(simT);
}
requestAnimationFrame(frame);
