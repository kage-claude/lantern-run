// Lantern Run: an original platformer whose sky follows the player's real time and weather.
// Physics units: speeds in 1/16 px per tick, 60 ticks per second, 16 px tiles.
(() => {
'use strict';
const $ = id => document.getElementById(id);
const VW = 400, VH = 224, T = 16, DT = 1000 / 60;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- storage ----------
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('lantern2-' + k)); return v ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('lantern2-' + k, JSON.stringify(v)); } catch (e) {} }
};

// ---------- physics settings ----------
const DEF = {walkMax:20,runMax:36,sprintMax:48,accel:1.5,skidWalk:2.5,skidRun:5,friction:1,gravityHeld:3,gravityTap:6,fallCap:64,jumpBase:80};
const SL = [['walkMax','Walk top speed',8,40,1],['runMax','Run top speed',16,60,1],['sprintMax','Sprint top speed',20,80,1],['accel','Acceleration',.25,5,.25],['skidWalk','Skid, walking',.5,8,.5],['skidRun','Skid, running',.5,10,.5],['friction','Friction',.25,4,.25],['gravityHeld','Gravity, jump held',1,10,.5],['gravityTap','Gravity, released',1,14,.5],['fallCap','Fall speed cap',24,112,1],['jumpBase','Jump strength',40,130,1]];
const JUMP_ADD = [0,2,5,7,10,12,15,17];
const COYOTE = 6, BUFFER = 7;
let P = {...DEF, ...store.get('feel', {})};
$('sliders').innerHTML = SL.map(([k,l,a,b,s]) => `<div class="sl"><label for="s-${k}">${l}</label><output id="o-${k}"></output><input type="range" id="s-${k}" min="${a}" max="${b}" step="${s}"></div>`).join('');
const syncSl = () => { for (const [k] of SL) { $('s-'+k).value = P[k]; $('o-'+k).textContent = P[k]; } };
for (const [k] of SL) $('s-'+k).addEventListener('input', e => { P[k] = +e.target.value; $('o-'+k).textContent = P[k]; store.set('feel', P); });
$('resetfeel').addEventListener('click', () => { P = {...DEF}; syncSl(); store.set('feel', P); });
syncSl();

// ---------- levels ----------
const LV = window.LEVELS.map(l => {
  const W = Math.max(...l.map.map(r => r.length)), rows = l.map.map(r => r.padEnd(W, ' '));
  let start = {x: 2*T, y: 9*T}, goal = {x: 0, y: 0}; const embers = [];
  rows.forEach((r, y) => [...r].forEach((c, x) => {
    if (c === 'S') start = {x: x*T + 2, y: y*T - 4};
    if (c === 'B') goal = {x: x*T, y: y*T};
    if (c === '*') embers.push({x: x*T + 8, y: y*T + 8});
  }));
  return {name: l.name, rows, W, H: rows.length, start, goal, embers};
});
let progress = store.get('progress', {open: 1, best: [], embers: []});

// ---------- environment: time and weather ----------
const env = {place: store.get('place', null), wx: null, override: store.get('override', ''), status: ''};
$('override').value = env.override;
const KIND = c => c == null ? 'clear' : c <= 1 ? 'clear' : c <= 3 ? 'cloudy' : c <= 48 ? 'fog' : c >= 95 ? 'storm' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : 'rain';
const LABEL = c => c == null ? '' : c === 0 ? 'Clear' : c <= 2 ? 'Partly cloudy' : c === 3 ? 'Overcast' : c <= 48 ? 'Fog' : c <= 57 ? 'Drizzle' : c <= 67 ? 'Rain' : c <= 77 ? 'Snow' : c <= 82 ? 'Showers' : c <= 86 ? 'Snow showers' : 'Thunderstorm';
const HEAVY = c => [55,57,65,67,75,82,86,97,99].includes(c) ? 1 : [53,63,73,81,96,95].includes(c) ? .7 : .45;
function weather() {
  if (env.override) return {kind: env.override, amount: .7, cloud: {clear: .05, cloudy: .8, rain: .9, snow: .85, fog: .6, storm: 1}[env.override], wind: env.override === 'storm' ? 30 : 10};
  const w = env.wx; if (!w) return {kind: 'clear', amount: 0, cloud: .15, wind: 6};
  return {kind: KIND(w.code), amount: HEAVY(w.code), cloud: w.cloud / 100, wind: w.wind};
}
const hm = s => { const m = /T(\d\d):(\d\d)/.exec(s || ''); return m ? +m[1]*60 + +m[2] : null; };
function clock() { // minutes since local midnight at the player's place, plus sunrise and sunset
  const w = env.wx; let now, sr = 390, ss = 1110;
  if (w) { now = ((Date.now()/1000 + w.offset) / 60) % 1440; sr = w.sunrise ?? sr; ss = w.sunset ?? ss; }
  else { const d = new Date(); now = d.getHours()*60 + d.getMinutes() + d.getSeconds()/60; }
  return {now, sr, ss};
}
async function fetchWeather() {
  if (!env.place) { updateChip(); return; }
  const {lat, lon} = env.place;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,cloud_cover,is_day,wind_speed_10m&daily=sunrise,sunset&timezone=auto&forecast_days=1`;
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(r.status);
    const j = await r.json(), c = j.current;
    env.wx = {code: c.weather_code, cloud: c.cloud_cover, temp: c.temperature_2m, wind: c.wind_speed_10m, offset: j.utc_offset_seconds, sunrise: hm(j.daily?.sunrise?.[0]), sunset: hm(j.daily?.sunset?.[0])};
    env.status = '';
  } catch (e) { env.status = 'Weather unavailable right now'; }
  updateChip();
}
function updateChip() {
  const c = clock(), h = Math.floor(c.now/60), m = Math.floor(c.now % 60);
  const t = `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
  let s = t;
  if (env.override) s += ` · ${$('override').selectedOptions[0].textContent} (chosen)`;
  else if (env.wx) s += ` · ${LABEL(env.wx.code)}, ${Math.round(env.wx.temp)} °C`;
  else if (env.status) s += ` · ${env.status}`;
  else s += ' · set a place for live weather';
  if (env.place) s += ` · ${env.place.name}`;
  $('skytext').textContent = s;
}
function setPlace(p) { env.place = p; store.set('place', p); fetchWeather(); }
$('geo').addEventListener('click', () => {
  if (!navigator.geolocation) { env.status = 'Location not supported here'; updateChip(); return; }
  env.status = 'Finding you…'; updateChip();
  navigator.geolocation.getCurrentPosition(
    pos => setPlace({lat: +pos.coords.latitude.toFixed(2), lon: +pos.coords.longitude.toFixed(2), name: 'Your location'}),
    () => { env.status = 'Location was not shared. Type a city instead'; updateChip(); },
    {maximumAge: 3600000, timeout: 15000});
});
$('cityform').addEventListener('submit', async e => {
  e.preventDefault(); const q = $('city').value.trim(); if (!q) return;
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=en&format=json`);
    const j = await r.json(), g = j.results?.[0];
    if (!g) { env.status = `No place called “${q}” found`; updateChip(); return; }
    setPlace({lat: +g.latitude.toFixed(2), lon: +g.longitude.toFixed(2), name: g.country_code ? `${g.name}, ${g.country_code}` : g.name});
    $('city').value = ''; cv.focus();
  } catch (err) { env.status = 'City search unavailable right now'; updateChip(); }
});
$('override').addEventListener('change', e => { env.override = e.target.value; store.set('override', env.override); updateChip(); cv.focus(); });
fetchWeather(); setInterval(fetchWeather, 15 * 60000); setInterval(updateChip, 20000);

// ---------- sky palette ----------
const hex = h => [1,3,5].map(i => parseInt(h.slice(i, i+2), 16));
const mix = (a, b, t) => a.map((v, i) => Math.round(lerp(v, b[i], t)));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const PAL = {
  night: {top: hex('#070b24'), bot: hex('#1c2452'), far: hex('#232a57'), mid: hex('#1a2046'), near: hex('#121733'), light: .12},
  dawn:  {top: hex('#3b4a8c'), bot: hex('#f6a27a'), far: hex('#8a6e9e'), mid: hex('#5d4e82'), near: hex('#3b345f'), light: .65},
  day:   {top: hex('#3f8fe0'), bot: hex('#bfe6ff'), far: hex('#8fbbe0'), mid: hex('#5f9a8f'), near: hex('#3f7a5a'), light: 1},
  dusk:  {top: hex('#2e2a6b'), bot: hex('#ff8f6b'), far: hex('#7d5a8e'), mid: hex('#523f73'), near: hex('#32284f'), light: .55}
};
const GREY = {top: hex('#5d6678'), bot: hex('#a9b1bd'), far: hex('#8a92a0'), mid: hex('#6b7380'), near: hex('#4b525e')};
function sky() {
  const {now, sr, ss} = clock(), w = weather();
  const seq = [[sr - 70, 'night'], [sr, 'dawn'], [sr + 60, 'day'], [ss - 60, 'day'], [ss, 'dusk'], [ss + 70, 'night']];
  let a = 'night', b = 'night', t = 0;
  if (now >= sr - 70 && now < ss + 70) for (let i = 0; i < seq.length - 1; i++) if (now >= seq[i][0] && now < seq[i+1][0]) { a = seq[i][1]; b = seq[i+1][1]; t = (now - seq[i][0]) / (seq[i+1][0] - seq[i][0]); }
  const A = PAL[a], B = PAL[b], g = clamp(w.cloud * .7 + (w.kind === 'storm' ? .2 : 0), 0, .85) * (A.light + B.light) / 2;
  const p = {};
  for (const k of ['top','bot','far','mid','near']) p[k] = mix(mix(A[k], B[k], t), GREY[k], g);
  p.light = lerp(A.light, B.light, t) * (1 - w.cloud * .35);
  p.dayFrac = clamp((now - sr) / (ss - sr), -.2, 1.2);
  p.nightFrac = now >= ss ? (now - ss) / (1440 - ss + sr) : now < sr ? (now + 1440 - ss) / (1440 - ss + sr) : -1;
  p.w = w;
  return p;
}

// ---------- canvas ----------
const cv = $('cv'), cx = cv.getContext('2d');
let scale = 1;
function resize() { const r = cv.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); scale = cv.width / VW; }
new ResizeObserver(resize).observe(cv); resize();
const fog = document.createElement('canvas'), fx = fog.getContext('2d');

// ---------- input ----------
const input = {left:false,right:false,run:false,jump:false,pressTick:-1e9,tap:false};
const KEYS = {ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',KeyZ:'jump',Space:'jump',KeyK:'jump',ArrowUp:'jump',KeyW:'jump',KeyX:'run',ShiftLeft:'run',ShiftRight:'run',KeyJ:'run'};
let tick = 0;
function press(k, on) { if (k === 'jump' && on && !input.jump) { input.pressTick = tick; input.tap = true; } if ((k === 'left' || k === 'right') && on && !input[k]) input['tap' + k] = true; input[k] = on; }
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,select,form')) return;
  if (e.code === 'KeyR' && scene === 'level') { startLevel(cur); return; }
  if (e.code === 'Escape' && scene !== 'map') { toMap(); return; }
  if (e.code === 'Enter') { input.enter = true; e.preventDefault(); return; }
  const k = KEYS[e.code]; if (k) { press(k, true); e.preventDefault(); }
});
addEventListener('keyup', e => { const k = KEYS[e.code]; if (k) { press(k, false); e.preventDefault(); } });
addEventListener('blur', () => { for (const k of ['left','right','run','jump']) input[k] = false; });
for (const b of document.querySelectorAll('.touch button')) {
  const k = b.dataset.k;
  b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); press(k, true); });
  for (const ev of ['pointerup','pointercancel','lostpointercapture']) b.addEventListener(ev, () => press(k, false));
}
cv.addEventListener('pointerdown', () => cv.focus());

// ---------- scenes ----------
let scene = 'map', cur = 0, L = null, p = null, cam = 0, time = 0, got = [], clearT = 0, flash = 0;
const parts = [];
const MAPPTS = [[40,168],[110,132],[185,158],[262,120],[345,140]];
let token = {i: Math.min(progress.open - 1, 4), x: 0, y: 0};
token.x = MAPPTS[token.i][0]; token.y = MAPPTS[token.i][1];
function toMap() { scene = 'map'; token.x = MAPPTS[token.i][0]; token.y = MAPPTS[token.i][1]; }
function startLevel(i) {
  cur = i; L = LV[i]; scene = 'level'; time = 0; clearT = 0; got = L.embers.map(() => false);
  p = {x: L.start.x, y: L.start.y, vx: 0, vy: 0, onGround: false, pMeter: 0, sprintJump: false, face: 1, squash: 0, groundTick: -1e9, blink: 0};
  cam = clamp(p.x - VW/3, 0, L.W*T - VW);
}
const solid = (tx, ty) => { if (tx < 0 || tx >= L.W) return true; if (ty < 0 || ty >= L.H) return false; const c = L.rows[ty][tx]; return c === '#' || c === '='; };
const PW = 12, PH = 18;
function collideX() {
  const y0 = Math.floor(p.y/T), y1 = Math.floor((p.y+PH-1)/T);
  if (p.vx > 0) { const tx = Math.floor((p.x+PW)/T); for (let y = y0; y <= y1; y++) if (solid(tx, y)) { p.x = tx*T - PW; p.vx = 0; return; } }
  else if (p.vx < 0) { const tx = Math.floor(p.x/T); for (let y = y0; y <= y1; y++) if (solid(tx, y)) { p.x = (tx+1)*T; p.vx = 0; return; } }
}
function collideY() {
  const x0 = Math.floor(p.x/T), x1 = Math.floor((p.x+PW-1)/T); const was = p.onGround;
  if (p.vy >= 0) { const ty = Math.floor((p.y+PH)/T); for (let x = x0; x <= x1; x++) if (solid(x, ty)) { if (!was && p.vy > 24) { p.squash = 1; dust(p.x+PW/2, ty*T, 8); } p.y = ty*T - PH; p.vy = 0; p.onGround = true; return; } }
  else { const ty = Math.floor(p.y/T); for (let x = x0; x <= x1; x++) if (solid(x, ty)) { p.y = (ty+1)*T; p.vy = 0; break; } }
  p.onGround = false;
}
function dust(x, y, n, col = [255,240,220]) { for (let i = 0; i < n; i++) parts.push({x, y, vx: (Math.random()-.5)*1.6, vy: -Math.random()*1.1, life: 1, decay: .03 + Math.random()*.03, r: 1.5 + Math.random()*2, col}); }

function stepLevel() {
  if (clearT) { clearT++; if (clearT > 40 && (input.tap || input.enter)) { toMap(); } return; }
  time++;
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0); if (dir) p.face = dir;
  const speed = Math.abs(p.vx);
  const charging = input.run && ((p.onGround && speed >= 35) || (!p.onGround && p.sprintJump));
  p.pMeter = clamp(p.pMeter + (charging ? 2 : -1), 0, 112);
  const max = !input.run ? P.walkMax : p.pMeter >= 112 ? P.sprintMax : P.runMax;
  if (dir !== 0 && Math.sign(p.vx) === -dir) { p.vx += dir * (input.run ? P.skidRun : P.skidWalk); if (p.onGround && tick % 4 === 0) dust(p.x+PW/2, p.y+PH, 1); }
  else if (dir !== 0 && speed < max) p.vx = dir * Math.min(max + 1, speed + P.accel);
  else if (p.vx !== 0) p.vx -= Math.sign(p.vx) * Math.min(P.friction, speed);
  if (p.onGround && p.vy >= 0) p.groundTick = tick;
  if (tick - input.pressTick <= BUFFER && tick - p.groundTick <= COYOTE) {
    p.vy = -(P.jumpBase + JUMP_ADD[Math.min(speed >> 3, 7)]); p.onGround = false; p.sprintJump = p.pMeter >= 112;
    input.pressTick = p.groundTick = -1e9; p.squash = -1; dust(p.x+PW/2, p.y+PH, 4);
  }
  if (p.onGround) p.sprintJump = false;
  if (p.vy > P.fallCap) p.vy = P.fallCap;
  p.vy += input.jump ? P.gravityHeld : P.gravityTap;
  p.x += p.vx / 16; collideX();
  p.y += p.vy / 16; collideY();
  p.squash *= .82;
  if (p.y > L.H*T + 30) { startLevel(cur); flash = .5; return; }
  L.embers.forEach((e, i) => { if (!got[i] && Math.abs(p.x+PW/2 - e.x) < 11 && Math.abs(p.y+PH/2 - e.y) < 13) { got[i] = true; dust(e.x, e.y, 10, [255,190,110]); } });
  const g = L.goal;
  if (Math.abs(p.x+PW/2 - (g.x+8)) < 16 && p.y+PH > g.y - 10 && p.y < g.y + 20) {
    clearT = 1; dust(g.x+8, g.y-10, 30, [255,210,120]);
    const n = got.filter(Boolean).length;
    progress.best[cur] = Math.min(progress.best[cur] ?? 1e9, time);
    progress.embers[cur] = Math.max(progress.embers[cur] ?? 0, n);
    progress.open = Math.max(progress.open, Math.min(cur + 2, LV.length));
    store.set('progress', progress);
    token.i = Math.min(cur + 1, LV.length - 1);
  }
}
function stepMap() {
  const dest = MAPPTS[token.i];
  const moving = Math.hypot(dest[0] - token.x, dest[1] - token.y) > 1;
  if (!moving) {
    if (input.tapright && token.i < progress.open - 1 && token.i < 4) token.i++;
    else if (input.tapleft && token.i > 0) token.i--;
    else if (input.tap || input.enter) startLevel(token.i);
  }
  token.x = lerp(token.x, dest[0], .12); token.y = lerp(token.y, dest[1], .12);
}
function step() {
  tick++;
  if (scene === 'level') stepLevel(); else stepMap();
  input.tap = input.enter = input.tapleft = input.tapright = false;
  for (let i = parts.length - 1; i >= 0; i--) { const q = parts[i]; q.x += q.vx; q.y += q.vy; q.vy += .03; q.life -= q.decay; if (q.life <= 0) parts.splice(i, 1); }
  stepWeather();
}

// ---------- weather particles (screen space) ----------
const drops = [];
let bolt = 0;
function stepWeather() {
  const w = weather(), wind = clamp(w.wind / 30, 0, 1.5);
  const want = w.kind === 'rain' || w.kind === 'storm' ? Math.round(120 + 160 * w.amount) : w.kind === 'snow' ? Math.round(90 + 150 * w.amount) : 0;
  while (drops.length < want) drops.push({x: Math.random()*VW*1.3 - VW*.15, y: Math.random()*VH - VH, z: .4 + Math.random()*.6, s: Math.random()*6.28});
  if (drops.length > want) drops.length = want;
  for (const d of drops) {
    if (w.kind === 'snow') { d.s += .03; d.y += .35 * d.z + .1; d.x += Math.sin(d.s) * .3 + wind * .5 * d.z; }
    else { d.y += 5.5 * d.z; d.x += wind * 1.6 * d.z; }
    if (d.y > VH + 4) { d.y = -6; d.x = Math.random()*VW*1.3 - VW*.15; }
    if (d.x > VW + 10) d.x -= VW + 20;
  }
  if (w.kind === 'storm' && Math.random() < .003) bolt = 1;
  bolt *= .9; flash *= .9;
}

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) { cx.beginPath(); cx.roundRect ? cx.roundRect(x, y, w, h, r) : cx.rect(x, y, w, h); }
const stars = Array.from({length: 70}, (_, i) => ({x: (i * 137.5) % VW, y: (i * 61.3) % 130, r: (i % 5 ? .6 : 1.1), tw: i}));
const clouds = Array.from({length: 9}, (_, i) => ({x: i * 61 % 460, y: 18 + (i * 37) % 70, s: .7 + (i % 3) * .3, v: .04 + (i % 4) * .02}));
function ridge(off, base, amp, f, col, seed) {
  cx.fillStyle = col; cx.beginPath(); cx.moveTo(0, VH);
  for (let x = 0; x <= VW + 8; x += 8) { const u = (x + off) * f; cx.lineTo(x, base - amp * (Math.sin(u + seed) * .55 + Math.sin(u * 2.17 + seed * 3) * .3 + Math.sin(u * 4.3) * .15)); }
  cx.lineTo(VW, VH); cx.closePath(); cx.fill();
}
function drawSky(s, camX) {
  const g = cx.createLinearGradient(0, 0, 0, VH); g.addColorStop(0, rgb(s.top)); g.addColorStop(1, rgb(s.bot)); cx.fillStyle = g; cx.fillRect(0, 0, VW, VH);
  const starA = clamp(1 - s.light * 1.6, 0, 1) * (1 - s.w.cloud);
  if (starA > .02) for (const st of stars) { cx.fillStyle = `rgba(255,255,240,${starA * (.6 + .4 * Math.sin(tick * .03 + st.tw))})`; cx.beginPath(); cx.arc((st.x - camX * .02 + VW) % VW, st.y, st.r, 0, 7); cx.fill(); }
  const body = s.dayFrac >= -.1 && s.dayFrac <= 1.1 ? {f: s.dayFrac, sun: true} : s.nightFrac >= 0 ? {f: s.nightFrac, sun: false} : null;
  if (body) {
    const bx = lerp(30, VW - 30, body.f), by = 150 - Math.sin(clamp(body.f, 0, 1) * Math.PI) * 120, vis = 1 - s.w.cloud * .75;
    const gl = cx.createRadialGradient(bx, by, 2, bx, by, body.sun ? 60 : 36);
    gl.addColorStop(0, body.sun ? `rgba(255,236,180,${.55 * vis})` : `rgba(210,220,255,${.35 * vis})`); gl.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = gl; cx.fillRect(bx - 60, by - 60, 120, 120);
    cx.fillStyle = body.sun ? `rgba(255,244,214,${vis})` : `rgba(236,240,255,${vis})`; cx.beginPath(); cx.arc(bx, by, body.sun ? 13 : 10, 0, 7); cx.fill();
    if (!body.sun) { cx.fillStyle = rgb(s.top, vis); cx.beginPath(); cx.arc(bx + 5, by - 3, 9, 0, 7); cx.fill(); }
  }
  const nC = Math.round(s.w.cloud * clouds.length);
  for (let i = 0; i < nC; i++) {
    const c = clouds[i], x = ((c.x + tick * c.v * (1 + s.w.wind / 20) - camX * .08) % 480 + 480) % 480 - 60, y = c.y;
    const shade = mix(mix(s.bot, [255,255,255], .55 * s.light + .15), s.top, .15);
    cx.fillStyle = rgb(shade, .85);
    for (const [dx, dy, r] of [[0,0,14],[14,-6,12],[26,0,13],[12,5,12],[-12,4,9],[38,5,9]]) { cx.beginPath(); cx.arc(x + dx * c.s, y + dy * c.s, r * c.s, 0, 7); cx.fill(); }
  }
  ridge(camX * .12, 150, 26, .011, rgb(s.far), 1);
  ridge(camX * .25, 172, 20, .018, rgb(s.mid), 4);
  // tree line
  cx.fillStyle = rgb(s.near);
  const off = camX * .4;
  for (let i = -1; i < 26; i++) { const x = i * 18 - (off % 18), h = 14 + ((i + Math.floor(off / 18)) * 7919 % 9); cx.beginPath(); cx.moveTo(x - 7, 200); cx.lineTo(x, 200 - h - 10); cx.lineTo(x + 7, 200); cx.fill(); }
  cx.fillRect(0, 196, VW, VH);
}
function drawWeatherFront(s) {
  const w = s.w;
  if (w.kind === 'snow') { cx.fillStyle = 'rgba(255,255,255,.9)'; for (const d of drops) { cx.globalAlpha = .5 + .5 * d.z; cx.beginPath(); cx.arc(d.x, d.y, .8 + d.z * 1.2, 0, 7); cx.fill(); } cx.globalAlpha = 1; }
  else if (w.kind === 'rain' || w.kind === 'storm') { const wind = clamp(w.wind / 30, 0, 1.5); cx.strokeStyle = 'rgba(200,220,255,.45)'; cx.lineWidth = .7; cx.beginPath(); for (const d of drops) { cx.moveTo(d.x, d.y); cx.lineTo(d.x - wind * 2 * d.z, d.y - 6 * d.z); } cx.stroke(); }
  if (w.kind === 'fog') { const g = cx.createLinearGradient(0, 60, 0, VH); g.addColorStop(0, 'rgba(220,225,235,0)'); g.addColorStop(1, `rgba(220,225,235,${.35 + .3 * w.amount})`); cx.fillStyle = g; cx.fillRect(0, 0, VW, VH); }
  if (bolt > .05) { cx.fillStyle = `rgba(235,240,255,${bolt * .6})`; cx.fillRect(0, 0, VW, VH); }
}
function drawLight(s, lights) { // darkness with soft holes around light sources
  const dark = clamp((1 - s.light) * .62, 0, .6); if (dark < .03) return;
  const W = cv.width, H = cv.height; if (fog.width !== W || fog.height !== H) { fog.width = W; fog.height = H; }
  fx.setTransform(1, 0, 0, 1, 0, 0); fx.globalCompositeOperation = 'source-over'; fx.clearRect(0, 0, W, H);
  fx.fillStyle = `rgba(6,8,28,${dark})`; fx.fillRect(0, 0, W, H);
  fx.setTransform(scale, 0, 0, scale, 0, 0); fx.globalCompositeOperation = 'destination-out';
  for (const [x, y, r, a] of lights) { const g = fx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)'); fx.fillStyle = g; fx.fillRect(x - r, y - r, r * 2, r * 2); }
  cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.drawImage(fog, 0, 0); cx.restore();
}
function drawPlayer(x, y, face, vx, sq, glow) {
  const st = clamp(sq, -1, 1), sx = 1 + st * .22, sy = 1 - st * .22;
  const g = cx.createRadialGradient(x, y - 10, 1, x, y - 10, 22 + glow * 8); g.addColorStop(0, `rgba(255,190,110,${.45 + glow * .3})`); g.addColorStop(1, 'rgba(255,170,90,0)'); cx.fillStyle = g; cx.fillRect(x - 32, y - 42, 64, 64);
  cx.save(); cx.translate(x, y); cx.scale(face * sx, sy);
  cx.fillStyle = 'rgba(0,0,0,.18)'; cx.beginPath(); cx.ellipse(0, 0, 8, 2, 0, 0, 7); cx.fill();
  const trail = clamp(Math.abs(vx) / 10, 1, 7), wav = Math.sin(tick * .3) * 1.5;
  cx.fillStyle = '#ff6f7d'; cx.beginPath(); cx.moveTo(-3, -9); cx.quadraticCurveTo(-8 - trail, -10 + wav, -10 - trail * 1.6, -6 + wav); cx.quadraticCurveTo(-8 - trail, -6, -3, -6); cx.fill();
  const b = cx.createLinearGradient(-7, -20, 7, 0); b.addColorStop(0, '#fff7e8'); b.addColorStop(1, '#ffd49a');
  cx.fillStyle = b; cx.beginPath(); cx.ellipse(0, -9.5, 7.5, 9.5, 0, 0, 7); cx.fill();
  cx.fillStyle = 'rgba(255,255,255,.7)'; cx.beginPath(); cx.ellipse(-3, -14, 2, 3, -.4, 0, 7); cx.fill();
  cx.fillStyle = '#ff6f7d'; rr(-7, -9, 14, 3.2, 1.6); cx.fill();
  const bl = (tick % 200) < 6 ? .3 : 1;
  cx.fillStyle = '#2b2350'; cx.beginPath(); cx.ellipse(2, -13, 1.2, 1.8 * bl, 0, 0, 7); cx.ellipse(5.2, -13, 1.2, 1.8 * bl, 0, 0, 7); cx.fill();
  cx.fillStyle = '#7a5040'; rr(-2, -21.5, 4, 3, 1); cx.fill();
  cx.restore();
}
function drawFlame(x, y, lit, k = 1) {
  const f = Math.sin(tick * .25) * .8;
  const g = cx.createRadialGradient(x, y, 0, x, y, 18 * k); g.addColorStop(0, lit ? 'rgba(255,220,140,.7)' : 'rgba(255,200,140,.25)'); g.addColorStop(1, 'rgba(255,160,80,0)'); cx.fillStyle = g; cx.fillRect(x - 20*k, y - 20*k, 40*k, 40*k);
  cx.fillStyle = lit ? '#ffcf6b' : '#ffb36b'; cx.beginPath(); cx.moveTo(x - 4*k, y + 2*k); cx.quadraticCurveTo(x - 4*k, y - 4*k, x + f, y - (lit ? 11 : 6)*k); cx.quadraticCurveTo(x + 4*k, y - 4*k, x + 4*k, y + 2*k); cx.fill();
  cx.fillStyle = '#fff3d0'; cx.beginPath(); cx.arc(x, y, 1.8 * k, 0, 7); cx.fill();
}

function drawLevel(s) {
  const target = p.x + PW/2 - VW * .42 + p.vx * 1.6; cam += (target - cam) * .1; cam = clamp(cam, 0, L.W*T - VW);
  const c = Math.round(cam * scale) / scale;
  drawSky(s, c);
  const snowy = s.w.kind === 'snow', wet = s.w.kind === 'rain' || s.w.kind === 'storm';
  const earthTop = mix(hex('#6b5a7a'), s.near, .35), earthBot = mix(hex('#3a3150'), s.near, .3);
  const cap = snowy ? hex('#f4f8ff') : mix(hex(wet ? '#4f9a5c' : '#71b862'), s.near, .2), capHi = snowy ? hex('#ffffff') : mix(hex('#a8dd7f'), s.near, .15);
  cx.save(); cx.translate(-c, 0);
  const x0 = Math.max(0, Math.floor(c / T) - 1), x1 = Math.min(L.W - 1, x0 + Math.ceil(VW / T) + 2);
  const eg = cx.createLinearGradient(0, 150, 0, VH); eg.addColorStop(0, rgb(earthTop)); eg.addColorStop(1, rgb(earthBot));
  for (let ty = 0; ty < L.H; ty++) {
    let tx = x0;
    while (tx <= x1) {
      if (L.rows[ty][tx] !== '#') { tx++; continue; }
      let e = tx; while (e + 1 <= x1 + 2 && e + 1 < L.W && L.rows[ty][e + 1] === '#') e++;
      const X = tx * T, Y = ty * T, Wd = (e - tx + 1) * T;
      const lo = tx > 0 && L.rows[ty][tx - 1] === '#', ro = e + 1 < L.W && L.rows[ty][e + 1] === '#';
      cx.fillStyle = eg; cx.fillRect(X, Y, Wd, T + .5);
      for (let k = tx; k <= e; k++) if ((k * 7 + ty * 13) % 5 === 0) { cx.fillStyle = 'rgba(255,255,255,.06)'; cx.beginPath(); cx.ellipse(k * T + 6 + (k * 3 % 5), Y + 9, 3, 2, 0, 0, 7); cx.fill(); }
      // top caps on exposed tiles
      let k = tx;
      while (k <= e) {
        if (ty > 0 && L.rows[ty - 1][k] === '#') { k++; continue; }
        let m = k; while (m + 1 <= e && !(ty > 0 && L.rows[ty - 1][m + 1] === '#')) m++;
        const cX = k * T - (k === tx && !lo ? 1.5 : 0), cW = (m - k + 1) * T + (k === tx && !lo ? 1.5 : 0) + (m === e && !ro ? 1.5 : 0);
        cx.fillStyle = rgb(cap); rr(cX, Y - 1.5, cW, snowy ? 7 : 6, 3); cx.fill();
        cx.fillStyle = rgb(capHi); rr(cX + 1, Y - 1.5, cW - 2, 2, 1); cx.fill();
        if (!snowy) for (let q = k; q <= m; q++) { cx.fillStyle = rgb(cap); cx.beginPath(); cx.moveTo(q*T + 3, Y + 4); cx.lineTo(q*T + 4.5, Y + 7.5 + (q % 3)); cx.lineTo(q*T + 6, Y + 4); cx.moveTo(q*T + 10, Y + 4); cx.lineTo(q*T + 11.5, Y + 6.5 + (q % 2)); cx.lineTo(q*T + 13, Y + 4); cx.fill(); }
        if (wet) { cx.fillStyle = 'rgba(200,225,255,.25)'; rr(cX + 3, Y - 1, cW * .4, 1, .5); cx.fill(); }
        k = m + 1;
      }
      tx = e + 1;
    }
    for (let q = x0; q <= x1; q++) if (L.rows[ty][q] === '=') {
      const X = q * T, Y = ty * T, l = L.rows[ty][q - 1] !== '=', r = L.rows[ty][q + 1] !== '=';
      cx.fillStyle = '#8a5a44'; rr(X - (l ? 1 : 0), Y + 1, T + (l ? 1 : 0) + (r ? 1 : 0), 7, l || r ? 3 : 0); cx.fill();
      cx.fillStyle = '#c08a62'; cx.fillRect(X, Y + 1, T, 2);
      cx.fillStyle = '#6a4232'; cx.fillRect(X + 7.5, Y + 3, 1, 4);
      if (snowy) { cx.fillStyle = '#f4f8ff'; rr(X - (l ? 1 : 0), Y - 1, T + (l ? 1 : 0) + (r ? 1 : 0), 3, 1.5); cx.fill(); }
    }
  }
  L.embers.forEach((e, i) => { if (got[i]) return; const y = e.y + Math.sin(tick * .08 + i) * 1.5; const g = cx.createRadialGradient(e.x, y, 0, e.x, y, 9); g.addColorStop(0, 'rgba(255,200,120,.8)'); g.addColorStop(1, 'rgba(255,150,80,0)'); cx.fillStyle = g; cx.fillRect(e.x - 9, y - 9, 18, 18); cx.fillStyle = '#ffe6b0'; cx.beginPath(); cx.arc(e.x, y, 2.6, 0, 7); cx.fill(); });
  const gx = L.goal.x + 8, gy = L.goal.y + 16;
  cx.fillStyle = '#5b4a6e'; rr(gx - 1.5, gy - 22, 3, 22, 1); cx.fill(); cx.fillStyle = '#7a6890'; rr(gx - 7, gy - 26, 14, 5, 2); cx.fill();
  drawFlame(gx, gy - 28, !!clearT, clearT ? 1.4 : .9);
  for (const q of parts) { cx.fillStyle = rgb(q.col, q.life); cx.beginPath(); cx.arc(q.x, q.y, q.r * q.life, 0, 7); cx.fill(); }
  drawPlayer(p.x + PW/2, p.y + PH, p.face, p.vx, p.squash, p.pMeter / 112);
  cx.restore();
  const lights = [[p.x + PW/2 - c, p.y + PH/2, 62, 1], [gx - c, gy - 28, clearT ? 110 : 46, 1]];
  L.embers.forEach((e, i) => { if (!got[i]) lights.push([e.x - c, e.y, 20, .8]); });
  drawLight(s, lights);
  drawWeatherFront(s);
  // HUD
  cx.fillStyle = 'rgba(20,18,42,.55)'; rr(6, 6, 148, 20, 10); cx.fill();
  cx.fillStyle = '#f6ecdf'; cx.font = '600 10px Fredoka, sans-serif'; cx.textBaseline = 'middle';
  cx.fillText(`${L.name}  ·  ${(time / 60).toFixed(1)} s  ·  ✦ ${got.filter(Boolean).length}/${L.embers.length}`, 14, 16.5);
  cx.fillStyle = 'rgba(20,18,42,.55)'; rr(VW - 70, 9, 62, 8, 4); cx.fill();
  cx.fillStyle = p.pMeter >= 112 ? '#ff6f7d' : '#ffb36b'; rr(VW - 69, 10, 60 * p.pMeter / 112, 6, 3); cx.fill();
  if (clearT) {
    const a = clamp(clearT / 20, 0, 1);
    cx.fillStyle = `rgba(20,18,42,${.7 * a})`; rr(VW/2 - 110, VH/2 - 34, 220, 68, 16); cx.fill();
    cx.globalAlpha = a; cx.textAlign = 'center'; cx.fillStyle = '#ffd98a'; cx.font = '700 18px Fredoka, sans-serif'; cx.fillText('Beacon lit!', VW/2, VH/2 - 14);
    cx.fillStyle = '#f6ecdf'; cx.font = '600 11px Nunito, sans-serif'; cx.fillText(`${(time / 60).toFixed(2)} s · ${got.filter(Boolean).length} of ${L.embers.length} embers`, VW/2, VH/2 + 4);
    cx.fillStyle = '#b4acd2'; cx.fillText('Press jump to return to the map', VW/2, VH/2 + 20); cx.textAlign = 'left'; cx.globalAlpha = 1;
  }
  if (flash > .05) { cx.fillStyle = `rgba(255,120,120,${flash * .4})`; cx.fillRect(0, 0, VW, VH); }
}

function drawMap(s) {
  drawSky(s, tick * .2);
  const snowy = s.w.kind === 'snow';
  // island
  const land = mix(snowy ? hex('#e9f0fb') : hex('#6fb562'), s.near, snowy ? .25 : .35);
  cx.fillStyle = rgb(mix(land, hex('#000000'), .25)); cx.beginPath(); cx.moveTo(-10, VH); cx.bezierCurveTo(60, 120, 160, 175, 220, 132); cx.bezierCurveTo(290, 92, 360, 130, 420, 112); cx.lineTo(420, VH); cx.fill();
  cx.fillStyle = rgb(land); cx.beginPath(); cx.moveTo(-10, VH); cx.bezierCurveTo(60, 135, 160, 185, 220, 145); cx.bezierCurveTo(290, 105, 360, 145, 420, 125); cx.lineTo(420, VH); cx.fill();
  // path
  cx.lineCap = 'round'; cx.lineJoin = 'round';
  const path = () => { cx.beginPath(); cx.moveTo(...MAPPTS[0]); for (let i = 1; i < MAPPTS.length; i++) { const a = MAPPTS[i-1], b = MAPPTS[i]; cx.quadraticCurveTo((a[0]+b[0])/2, Math.min(a[1], b[1]) - 14, b[0], b[1]); } };
  cx.strokeStyle = 'rgba(40,30,60,.35)'; cx.lineWidth = 7; path(); cx.stroke();
  cx.strokeStyle = snowy ? '#cfd7e6' : '#e8c98f'; cx.lineWidth = 4; cx.setLineDash([1, 7]); path(); cx.stroke(); cx.setLineDash([]);
  const lights = [];
  MAPPTS.forEach(([x, y], i) => {
    const open = i < progress.open, done = progress.best[i] != null;
    cx.fillStyle = 'rgba(30,24,50,.35)'; cx.beginPath(); cx.ellipse(x, y + 3, 13, 5, 0, 0, 7); cx.fill();
    cx.fillStyle = open ? '#7a6890' : '#4a4560'; rr(x - 11, y - 6, 22, 9, 4); cx.fill();
    cx.fillStyle = open ? '#9a88b0' : '#5a5570'; rr(x - 11, y - 6, 22, 3, 2); cx.fill();
    if (done) { drawFlame(x, y - 10, true, .8); lights.push([x, y - 10, 50, 1]); }
    else if (open) { cx.fillStyle = '#ffb36b'; cx.beginPath(); cx.arc(x, y - 9, 2.5 + Math.sin(tick * .1) * .6, 0, 7); cx.fill(); lights.push([x, y - 9, 24, .7]); }
    else { cx.fillStyle = '#2f2a48'; rr(x - 3, y - 12, 6, 6, 1.5); cx.fill(); }
  });
  const bob = Math.abs(Math.sin(tick * .12)) * 3;
  drawPlayer(token.x, token.y - 6 - bob, 1, 0, 0, .4); lights.push([token.x, token.y - 14, 56, 1]);
  drawLight(s, lights);
  drawWeatherFront(s);
  const i = token.i, lv = LV[i];
  cx.fillStyle = 'rgba(20,18,42,.62)'; rr(VW/2 - 120, 8, 240, 40, 14); cx.fill();
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.fillStyle = '#ffd98a'; cx.font = '700 14px Fredoka, sans-serif'; cx.fillText(`${i + 1}. ${lv.name}`, VW/2, 22);
  cx.fillStyle = '#f6ecdf'; cx.font = '600 10px Nunito, sans-serif';
  const b = progress.best[i];
  cx.fillText(b != null ? `Best ${(b / 60).toFixed(2)} s · ✦ ${progress.embers[i] ?? 0}/${lv.embers.length}  ·  Jump to play` : 'Jump or Enter to play · ← → to walk the path', VW/2, 37);
  cx.textAlign = 'left';
}

// ---------- loop ----------
let last = performance.now(), acc = 0, skyCache = null, skyAt = 0;
function frame(now) {
  acc += Math.min(250, now - last); last = now;
  while (acc >= DT) { step(); acc -= DT; }
  if (!skyCache || now - skyAt > 1000) { skyCache = sky(); skyAt = now; }
  skyCache.w = weather();
  cx.setTransform(scale, 0, 0, scale, 0, 0);
  if (scene === 'level') drawLevel(skyCache); else drawMap(skyCache);
  requestAnimationFrame(frame);
}
updateChip();
requestAnimationFrame(frame);
window.__lantern = {startLevel, toMap, env, get p() { return p; }, get scene() { return scene; }, LV, progress: () => progress};
})();
