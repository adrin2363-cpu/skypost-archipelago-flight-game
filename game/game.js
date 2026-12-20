/* SKYPOST ARCHIPELAGO — browser game.
   A parcel plane, a seeded island archipelago, glowing delivery rings and
   one grass strip to land on. Canvas 2D pseudo-3D: a projected terrain
   mesh, billboard clouds and trees, chase and cockpit cameras, a full
   instrument panel, minimap, weather, particles and WebAudio sound.
   All flight rules live in logic.js (shared with the Node test entry). */
(function () {
  'use strict';
  const L = window.Skypost;
  const clamp = L.clamp, lerp = L.lerp, wrap = L.wrapAngle;
  const canvas = document.getElementById('sky');
  const ctx = canvas.getContext('2d');
  document.body.classList.add('playing');
  let W = 1280, H = 800, DPR = 1;
  function resize() {
    DPR = Math.min(1.5, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize); resize();

  /* ---------- palettes: one per route time of day ---------- */
  const PALETTES = {
    morning: { skyTop: '#2e6fb7', skyMid: '#79b5e0', horizon: '#dceef5', sun: '#fff3c4', sunGlow: 'rgba(255,240,180,0.55)',
      sunAz: 0.7, sunEl: 0.62, sea: '#1d6f96', seaDeep: '#155a7d', sand: '#ecd9a0', grass: '#58a34c', grassHi: '#7cb75a',
      forest: '#2f7038', rock: '#8a7f72', snow: '#f4f8fa', fog: '#cfe6ef', cloud: 'rgba(255,255,255,0.92)', cloudShade: 'rgba(190,215,235,0.85)' },
    golden: { skyTop: '#3a5f9e', skyMid: '#e08a4e', horizon: '#ffd9a3', sun: '#ffe9b0', sunGlow: 'rgba(255,190,90,0.65)',
      sunAz: -0.9, sunEl: 0.20, sea: '#2a6d8f', seaDeep: '#1d5573', sand: '#f2cf92', grass: '#6d9c46', grassHi: '#93b455',
      forest: '#38683a', rock: '#96755e', snow: '#fff1dd', fog: '#f6cf9e', cloud: 'rgba(255,226,190,0.94)', cloudShade: 'rgba(230,170,140,0.85)' },
    dusk: { skyTop: '#232c52', skyMid: '#5b4a7a', horizon: '#e88a63', sun: '#ffb37a', sunGlow: 'rgba(255,150,90,0.55)',
      sunAz: 2.4, sunEl: 0.10, sea: '#274b6e', seaDeep: '#1b3a57', sand: '#c9a87e', grass: '#3f7a44', grassHi: '#57914f',
      forest: '#26502f', rock: '#6e6258', snow: '#e8d9e8', fog: '#8d7290', cloud: 'rgba(120,105,150,0.92)', cloudShade: 'rgba(80,70,115,0.9)' },
  };

  /* ---------- game state ---------- */
  const params = new URLSearchParams(window.location.search);
  const G = {
    screen: 'title',           // title | flying | paused | results | crashed
    routeIndex: 0, seed: 20261220,
    mission: null, flight: null, pal: PALETTES.morning,
    camera: 'chase',           // chase | cockpit
    time: 0, toast: '', toastUntil: 0, shake: 0, assist: false,
    particles: [], clouds: [], birds: [], buttons: [], result: null,
    crashReason: '', demo: true, mouse: { x: 0, y: 0, active: false, down: false },
    keys: {}, camPitch: 0, camHeading: 0, scene: params.get('scene') || '',
  };
  function toast(text, seconds) { G.toast = text; G.toastUntil = G.time + (seconds || 2.6); }

  function startRoute(routeIndex, seed) {
    G.routeIndex = routeIndex;
    G.seed = seed;
    G.mission = L.makeMission(seed, routeIndex);
    G.flight = L.newFlight(G.mission);
    G.pal = PALETTES[G.mission.route.time];
    G.particles = []; G.result = null; G.assist = false; G.shake = 0;
    G.camHeading = G.flight.heading; G.camPitch = 0;
    seedSky();
    G.screen = 'flying'; G.demo = false;
    toast(G.mission.route.name + ' — thread ring 1 of ' + G.mission.rings.length, 3.4);
  }
  function startDemo() {
    // Title-screen attract mode: the autopilot flies the morning route.
    G.mission = L.makeMission(G.seed, 0);
    G.flight = L.newFlight(G.mission);
    G.pal = PALETTES.morning;
    G.camHeading = G.flight.heading;
    seedSky();
    G.screen = 'title'; G.demo = true;
  }
  function seedSky() {
    const rand = L.rng(G.seed * 31 + 5);
    G.clouds = [];
    for (let i = 0; i < 90; i++) {
      G.clouds.push({ x: (rand() - 0.5) * 7000, z: (rand() - 0.5) * 7000,
        y: 360 + rand() * 280, s: 65 + rand() * 140, puffs: 4 + Math.floor(rand() * 4), seed: rand() * 100 });
    }
    G.birds = [];
    for (let i = 0; i < 3; i++) {
      G.birds.push({ x: (rand() - 0.5) * 1600, z: rand() * 2000, y: 190 + rand() * 90,
        heading: rand() * Math.PI * 2, phase: rand() * 10 });
    }
  }

  /* ---------- sound: engine, wind and chimes, all synthesized ---------- */
  const AudioBox = {
    ctx: null, muted: false, engine: null, engineGain: null, windGain: null,
    start() {
      if (this.ctx || G.scene) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const c = this.ctx;
        this.engine = c.createOscillator(); this.engine.type = 'sawtooth';
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
        this.engineGain = c.createGain(); this.engineGain.gain.value = 0;
        this.engine.connect(lp); lp.connect(this.engineGain); this.engineGain.connect(c.destination);
        this.engine.start();
        const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        const noise = c.createBufferSource(); noise.buffer = buf; noise.loop = true;
        const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.6;
        this.windGain = c.createGain(); this.windGain.gain.value = 0;
        noise.connect(bp); bp.connect(this.windGain); this.windGain.connect(c.destination);
        noise.start();
      } catch (e) { this.ctx = null; }
    },
    update(f) {
      if (!this.ctx) return;
      const on = !this.muted && (G.screen === 'flying' || G.screen === 'paused');
      const t = this.ctx.currentTime;
      this.engine.frequency.setTargetAtTime(52 + f.throttle * 68 + f.speed * 0.35, t, 0.08);
      this.engineGain.gain.setTargetAtTime(on ? 0.015 + f.throttle * 0.05 : 0, t, 0.1);
      this.windGain.gain.setTargetAtTime(on ? clamp(f.speed / 900, 0, 0.085) : 0, t, 0.15);
    },
    tone(freq, dur, type, gain, when) {
      if (!this.ctx || this.muted) return;
      const c = this.ctx, t = c.currentTime + (when || 0);
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(gain || 0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
    },
    ring(quality) { this.tone(880, 0.28, 'sine', 0.14); this.tone(quality > 0.72 ? 1568 : 1318, 0.4, 'sine', 0.12, 0.09); },
    thud() { this.tone(64, 0.32, 'triangle', 0.3); },
    crash() { this.tone(48, 0.8, 'sawtooth', 0.25); this.tone(90, 0.6, 'triangle', 0.2, 0.05); },
    fanfare() { [523, 659, 784, 1046].forEach((n, i) => this.tone(n, 0.42, 'triangle', 0.14, i * 0.13)); },
    click() { this.tone(660, 0.07, 'square', 0.05); },
  };

  /* ---------- input: keyboard + mouse stick + wheel throttle ---------- */
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    G.keys[k] = true; G.keys[e.key] = true;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    AudioBox.start();
    if (G.screen === 'title') {
      if (k === '1' || k === '2' || k === '3') startRoute(Number(k) - 1, G.seed + Number(k) * 101);
      else if (k === 'enter' || k === ' ') startRoute(G.routeIndex, G.seed + G.routeIndex * 101);
      else if (k === 'arrowleft' || k === 'a') G.routeIndex = (G.routeIndex + 2) % 3;
      else if (k === 'arrowright' || k === 'd') G.routeIndex = (G.routeIndex + 1) % 3;
    } else if (G.screen === 'flying') {
      if (k === 'p' || k === 'escape') G.screen = 'paused';
      else if (k === 'c') { G.camera = G.camera === 'chase' ? 'cockpit' : 'chase'; toast(G.camera === 'cockpit' ? 'Cockpit view' : 'Chase view', 1.4); }
      else if (k === 'a') { G.assist = !G.assist; toast(G.assist ? 'Autopilot assist ON — press A to take back control' : 'Autopilot assist off', 2.2); }
      else if (k === 'm') { AudioBox.muted = !AudioBox.muted; toast(AudioBox.muted ? 'Sound off' : 'Sound on', 1.2); }
      else if (k === 'r') startRoute(G.routeIndex, G.seed);
    } else if (G.screen === 'paused') {
      if (k === 'p' || k === 'escape' || k === 'enter') G.screen = 'flying';
      else if (k === 'r') startRoute(G.routeIndex, G.seed);
      else if (k === 'q') startDemo();
    } else if (G.screen === 'results' || G.screen === 'crashed') {
      if (k === 'enter' || k === 'r') startRoute(G.routeIndex, G.seed + 777);
      else if (k === 'n' && G.screen === 'results') startRoute((G.routeIndex + 1) % 3, G.seed + 313);
      else if (k === 'q' || k === 'escape') startDemo();
    }
  });
  window.addEventListener('keyup', e => { G.keys[e.key.toLowerCase()] = false; G.keys[e.key] = false; });
  canvas.addEventListener('pointermove', e => {
    G.mouse.x = (e.clientX / W) * 2 - 1;
    G.mouse.y = (e.clientY / H) * 2 - 1;
    G.mouse.active = true;
  });
  canvas.addEventListener('pointerdown', e => {
    AudioBox.start(); G.mouse.down = true;
    const x = e.clientX, y = e.clientY;
    for (const b of G.buttons) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { AudioBox.click(); b.action(); return; }
    }
  });
  window.addEventListener('pointerup', () => { G.mouse.down = false; });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (G.flight && G.screen === 'flying') G.flight.throttle = clamp(G.flight.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
  }, { passive: false });

  function readInput() {
    const k = G.keys;
    let pitch = 0, roll = 0, throttleDelta = 0;
    if (k['arrowup'] || k['w']) pitch += 1;
    if (k['arrowdown'] || k['s']) pitch -= 1;
    if (k['arrowleft']) roll -= 1;
    if (k['arrowright']) roll += 1;
    if (k['shift']) throttleDelta += 0.85;
    if (k['control']) throttleDelta -= 0.85;
    if (k['+'] || k['=']) throttleDelta += 0.85;
    if (k['-'] || k['_']) throttleDelta -= 0.85;
    // Mouse stick: gentle, and only while no arrow key is steering.
    if (pitch === 0 && roll === 0 && G.mouse.active && !G.demo) {
      roll = clamp(G.mouse.x * 1.15, -1, 1);
      pitch = clamp(-G.mouse.y * 1.15, -1, 1);
      if (Math.abs(roll) < 0.07) roll = 0;
      if (Math.abs(pitch) < 0.07) pitch = 0;
    }
    return { pitch, roll, throttleDelta, brake: !!k[' '], flap: !!k['f'] };
  }

  /* ---------- camera + projection ---------- */
  const cam = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, focal: 800 };
  function updateCamera(dt) {
    const f = G.flight;
    // Camera heading/pitch lag the plane a little, like a chase drone.
    G.camHeading += wrap(f.heading - G.camHeading) * Math.min(1, dt * 3.2);
    G.camPitch += (f.pitch * 0.55 - G.camPitch) * Math.min(1, dt * 2.6);
    const h = G.camera === 'cockpit' && !G.demo ? f.heading : G.camHeading;
    const p = G.camera === 'cockpit' && !G.demo ? f.pitch * 0.8 : G.camPitch - 0.06;
    cam.fx = Math.sin(h) * Math.cos(p); cam.fy = Math.sin(p); cam.fz = Math.cos(h) * Math.cos(p);
    cam.rx = Math.cos(h); cam.ry = 0; cam.rz = -Math.sin(h);
    cam.ux = cam.fy * cam.rz - cam.fz * cam.ry;
    cam.uy = cam.fz * cam.rx - cam.fx * cam.rz;
    cam.uz = cam.fx * cam.ry - cam.fy * cam.rx;
    if (G.camera === 'cockpit' && !G.demo) {
      cam.x = f.x; cam.y = f.y + 2.4; cam.z = f.z;
    } else {
      const back = G.demo ? 34 : 27, up = G.demo ? 11 : 8.5;
      cam.x = f.x - Math.sin(G.camHeading) * back;
      cam.z = f.z - Math.cos(G.camHeading) * back;
      cam.y = f.y + up;
      const groundY = G.mission.heightAt(cam.x, cam.z) + 4;
      if (cam.y < groundY) cam.y = groundY;
    }
    if (G.shake > 0.01) {
      cam.x += (Math.random() - 0.5) * G.shake;
      cam.y += (Math.random() - 0.5) * G.shake;
      G.shake *= Math.pow(0.02, dt);
    }
    cam.focal = H * 1.02;
  }
  function project(x, y, z) {
    const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    const cz = dx * cam.fx + dy * cam.fy + dz * cam.fz;
    if (cz < 2.5) return null;
    const cx = dx * cam.rx + dy * cam.ry + dz * cam.rz;
    const cy = dx * cam.ux + dy * cam.uy + dz * cam.uz;
    return { x: W / 2 + (cx / cz) * cam.focal, y: H / 2 - (cy / cz) * cam.focal, z: cz, s: cam.focal / cz };
  }
  function hexRgb(hex) {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  }
  const rgbCache = {};
  function shade(hex, amt, fogAmt) {
    let base = rgbCache[hex];
    if (!base) base = rgbCache[hex] = hexRgb(hex);
    let r = base[0] * amt, g = base[1] * amt, b = base[2] * amt;
    if (fogAmt > 0) {
      let fog = rgbCache[G.pal.fog];
      if (!fog) fog = rgbCache[G.pal.fog] = hexRgb(G.pal.fog);
      r = lerp(r, fog[0], fogAmt); g = lerp(g, fog[1], fogAmt); b = lerp(b, fog[2], fogAmt);
    }
    return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
  }

  /* ---------- sky, sun, sea horizon ---------- */
  function drawSky() {
    const pal = G.pal;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, pal.skyTop);
    grad.addColorStop(0.42, pal.skyMid);
    grad.addColorStop(0.62, pal.horizon);
    grad.addColorStop(0.66, pal.sea);
    grad.addColorStop(1, pal.seaDeep);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    // Sun disc + glow, projected from its fixed direction.
    const sx = Math.sin(pal.sunAz) * Math.cos(pal.sunEl), sy = Math.sin(pal.sunEl), sz = Math.cos(pal.sunAz) * Math.cos(pal.sunEl);
    const p = project(cam.x + sx * 6000, cam.y + sy * 6000, cam.z + sz * 6000);
    if (p) {
      const glow = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, H * 0.42);
      glow.addColorStop(0, pal.sunGlow); glow.addColorStop(1, 'rgba(255,220,150,0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
      ctx.beginPath(); ctx.arc(p.x, p.y, H * 0.035, 0, Math.PI * 2);
      ctx.fillStyle = pal.sun; ctx.fill();
    }
    if (G.mission.route.time === 'dusk') {
      // Early stars in the upper sky.
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (let i = 0; i < 90; i++) {
        const a = L.hash2(G.seed, i, 7), b = L.hash2(G.seed, i, 13);
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(G.time * 1.4 + i));
        ctx.globalAlpha = tw * (1 - b);
        ctx.fillRect(a * W, b * H * 0.34, 1.8, 1.8);
      }
      ctx.globalAlpha = 1;
    }
  }

  /* ---------- terrain mesh ---------- */
  function terrainColor(h, slope, ix, iz) {
    const pal = G.pal;
    const n = L.hash2(G.seed, ix, iz) * 0.14 - 0.07;
    if (h < 0.6) return shade(pal.sea, 0.96 + n, 0);
    if (h < 3.2) return shade(pal.sand, 1 + n, 0);
    if (h > 118 && slope < 0.85) return shade(pal.snow, 0.98 + n, 0);
    if (slope > 0.88 || h > 108) return shade(pal.rock, 0.92 + n, 0);
    if (h > 46) return shade(pal.forest, 0.95 + n, 0);
    return shade(h > 20 ? pal.grassHi : pal.grass, 0.96 + n, 0);
  }
  function drawTerrain() {
    const f = G.flight, m = G.mission;
    const STEP = 52, N = 56;                       // ~2.9 km mesh around the plane
    const cx = f.x + Math.sin(f.heading) * 650, cz = f.z + Math.cos(f.heading) * 650;
    const ox = Math.round((cx - N * STEP / 2) / STEP) * STEP;
    const oz = Math.round((cz - N * STEP / 2) / STEP) * STEP;
    const heights = new Float32Array((N + 1) * (N + 1));
    for (let iz = 0; iz <= N; iz++) {
      for (let ix = 0; ix <= N; ix++) {
        heights[iz * (N + 1) + ix] = m.heightAt(ox + ix * STEP, oz + iz * STEP);
      }
    }
    const quads = [];
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const x0 = ox + ix * STEP, z0 = oz + iz * STEP;
        const h00 = heights[iz * (N + 1) + ix], h10 = heights[iz * (N + 1) + ix + 1];
        const h01 = heights[(iz + 1) * (N + 1) + ix], h11 = heights[(iz + 1) * (N + 1) + ix + 1];
        const mx = x0 + STEP / 2, mz = z0 + STEP / 2;
        const mh = (h00 + h10 + h01 + h11) / 4;
        const p = project(mx, Math.max(mh, 0), mz);
        if (!p || p.x < -W * 0.6 || p.x > W * 1.6 || p.y < -H * 0.6 || p.y > H * 1.6) continue;
        quads.push({ ix, iz, x0, z0, h00, h10, h01, h11, mh, depth: p.z });
      }
    }
    quads.sort((a, b) => b.depth - a.depth);
    const sunX = Math.sin(G.pal.sunAz), sunZ = Math.cos(G.pal.sunAz);
    for (const q of quads) {
      const pts = [
        project(q.x0, Math.max(q.h00, 0), q.z0),
        project(q.x0 + STEP, Math.max(q.h10, 0), q.z0),
        project(q.x0 + STEP, Math.max(q.h11, 0), q.z0 + STEP),
        project(q.x0, Math.max(q.h01, 0), q.z0 + STEP),
      ];
      if (pts.some(p => !p)) continue;
      const slope = Math.max(Math.abs(q.h10 - q.h00), Math.abs(q.h01 - q.h00)) / STEP;
      // Simple lambert-ish shading from the height gradient.
      const gx = (q.h10 + q.h11 - q.h00 - q.h01) / (2 * STEP);
      const gz = (q.h01 + q.h11 - q.h00 - q.h10) / (2 * STEP);
      const light = clamp(0.86 - (gx * sunX + gz * sunZ) * 0.55, 0.55, 1.18);
      const fogAmt = clamp((q.depth - 900) / 2400, 0, 0.82);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      if (q.mh < 0.6) {
        // Water: base colour plus a moving sun-glint speckle.
        const glint = L.hash2(G.seed + Math.floor(G.time * 2), q.ix + Math.round(ox / STEP), q.iz + Math.round(oz / STEP));
        ctx.fillStyle = shade(G.pal.sea, (0.92 + glint * 0.22) * light, fogAmt);
      } else {
        const base = terrainColor(q.mh, slope, q.ix + Math.round(ox / STEP), q.iz + Math.round(oz / STEP));
        ctx.fillStyle = base;
        ctx.globalAlpha = 1;
        ctx.fill();
        if (light !== 1 || fogAmt > 0) {
          ctx.fillStyle = light < 1
            ? 'rgba(10,20,40,' + ((1 - light) * 0.55).toFixed(3) + ')'
            : 'rgba(255,244,214,' + ((light - 1) * 0.5).toFixed(3) + ')';
          ctx.fill();
          if (fogAmt > 0) { ctx.fillStyle = G.pal.fog; ctx.globalAlpha = fogAmt * 0.8; ctx.fill(); ctx.globalAlpha = 1; }
        }
        continue;
      }
      ctx.fill();
    }
    drawTrees(ox, oz, N, STEP);
  }
  function drawTrees(ox, oz, N, STEP) {
    // Deterministic cone pines scattered on green slopes near the plane.
    const m = G.mission, f = G.flight;
    const trees = [];
    const cell = 95;
    const gx0 = Math.floor((f.x - 1500) / cell), gx1 = Math.floor((f.x + 1500) / cell);
    const gz0 = Math.floor((f.z - 1500) / cell), gz1 = Math.floor((f.z + 1500) / cell);
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const r = L.hash2(G.seed ^ 0x7ee5, gx, gz);
        if (r > 0.42) continue;
        const x = (gx + L.hash2(G.seed, gx, gz + 99)) * cell;
        const z = (gz + L.hash2(G.seed, gx + 77, gz)) * cell;
        const h = m.heightAt(x, z);
        if (h < 3.5 || h > 78) continue;
        const p = project(x, h, z);
        if (!p || p.z > 1750 || p.x < -60 || p.x > W + 60 || p.y < -80 || p.y > H + 40) continue;
        trees.push({ p, h, size: 9 + r * 16 });
      }
    }
    trees.sort((a, b) => b.p.z - a.p.z);
    for (const t of trees) {
      const w = t.size * t.p.s, hh = t.size * 2.1 * t.p.s;
      if (hh < 2.5) continue;
      ctx.fillStyle = shade(G.pal.forest, 0.72, clamp((t.p.z - 900) / 2400, 0, 0.8));
      ctx.beginPath();
      ctx.moveTo(t.p.x, t.p.y - hh);
      ctx.lineTo(t.p.x - w * 0.5, t.p.y);
      ctx.lineTo(t.p.x + w * 0.5, t.p.y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(90,60,35,0.9)';
      ctx.fillRect(t.p.x - w * 0.06, t.p.y - hh * 0.12, w * 0.12, hh * 0.12);
    }
  }

  /* ---------- strip, buildings, lighthouse ---------- */
  function stripPoint(field, along, across, up) {
    return {
      x: field.x + Math.sin(field.heading) * along + Math.cos(field.heading) * across,
      z: field.z + Math.cos(field.heading) * along - Math.sin(field.heading) * across,
      y: field.alt + (up || 0),
    };
  }
  function drawQuad3(a, b, c, d, fill) {
    const pa = project(a.x, a.y, a.z), pb = project(b.x, b.y, b.z);
    const pc = project(c.x, c.y, c.z), pd = project(d.x, d.y, d.z);
    if (!pa || !pb || !pc || !pd) return;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.lineTo(pc.x, pc.y); ctx.lineTo(pd.x, pd.y);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  }
  function drawBox(cx, cz, baseY, w, d, h, heading, wall, roof) {
    const cos = Math.cos(heading), sin = Math.sin(heading);
    const corner = (lx, lz, ly) => ({ x: cx + lx * cos + lz * sin, z: cz - lx * sin + lz * cos, y: baseY + ly });
    drawQuad3(corner(-w / 2, -d / 2, 0), corner(w / 2, -d / 2, 0), corner(w / 2, -d / 2, h), corner(-w / 2, -d / 2, h), shade(wall, 0.82, 0));
    drawQuad3(corner(w / 2, -d / 2, 0), corner(w / 2, d / 2, 0), corner(w / 2, d / 2, h), corner(w / 2, -d / 2, h), shade(wall, 0.68, 0));
    drawQuad3(corner(-w / 2, d / 2, 0), corner(-w / 2, -d / 2, 0), corner(-w / 2, -d / 2, h), corner(-w / 2, d / 2, h), shade(wall, 0.95, 0));
    // Pitched roof.
    drawQuad3(corner(-w / 2 - 1, -d / 2 - 1, h), corner(0, -d / 2 - 1, h + w * 0.32), corner(0, d / 2 + 1, h + w * 0.32), corner(-w / 2 - 1, d / 2 + 1, h), shade(roof, 1.0, 0));
    drawQuad3(corner(w / 2 + 1, -d / 2 - 1, h), corner(w / 2 + 1, d / 2 + 1, h), corner(0, d / 2 + 1, h + w * 0.32), corner(0, -d / 2 - 1, h + w * 0.32), shade(roof, 0.78, 0));
  }
  function drawStrip() {
    const m = G.mission, s = m.strip, f = G.flight;
    const dist = L.dist2d(f.x, f.z, s.x, s.z);
    // Apron + asphalt.
    drawQuad3(stripPoint(s, -s.length / 2 - 26, -s.width), stripPoint(s, s.length / 2 + 26, -s.width),
      stripPoint(s, s.length / 2 + 26, s.width), stripPoint(s, -s.length / 2 - 26, s.width), 'rgba(120,125,118,0.55)');
    drawQuad3(stripPoint(s, -s.length / 2, -s.width / 2, 0.15), stripPoint(s, s.length / 2, -s.width / 2, 0.15),
      stripPoint(s, s.length / 2, s.width / 2, 0.15), stripPoint(s, -s.length / 2, s.width / 2, 0.15), '#3c4148');
    // Threshold piano keys + centreline dashes + touchdown marks.
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      drawQuad3(stripPoint(s, -s.length / 2 + 4, i * 4.4 - 1.1, 0.3), stripPoint(s, -s.length / 2 + 26, i * 4.4 - 1.1, 0.3),
        stripPoint(s, -s.length / 2 + 26, i * 4.4 + 1.1, 0.3), stripPoint(s, -s.length / 2 + 4, i * 4.4 + 1.1, 0.3), '#f5f2e8');
    }
    for (let a = -s.length / 2 + 44; a < s.length / 2 - 20; a += 42) {
      drawQuad3(stripPoint(s, a, -0.9, 0.3), stripPoint(s, a + 20, -0.9, 0.3),
        stripPoint(s, a + 20, 0.9, 0.3), stripPoint(s, a, 0.9, 0.3), '#f5f2e8');
    }
    for (const side of [-1, 1]) {
      drawQuad3(stripPoint(s, -s.length * 0.30, side * 7 - 1.6, 0.3), stripPoint(s, -s.length * 0.30 + 30, side * 7 - 1.6, 0.3),
        stripPoint(s, -s.length * 0.30 + 30, side * 7 + 1.6, 0.3), stripPoint(s, -s.length * 0.30, side * 7 + 1.6, 0.3), '#f5f2e8');
    }
    if (dist < 3200) {
      // Edge lights, approach lights, PAPI.
      const blink = (G.time * 1.6) % 1 < 0.72;
      for (let a = -s.length / 2; a <= s.length / 2; a += 46) {
        for (const side of [-1, 1]) {
          const pt = stripPoint(s, a, side * (s.width / 2 + 2.5), 1.1);
          const p = project(pt.x, pt.y, pt.z);
          if (!p) continue;
          ctx.beginPath(); ctx.arc(p.x, p.y, clamp(2.6 * p.s, 1.2, 5), 0, Math.PI * 2);
          ctx.fillStyle = blink ? '#ffe9a8' : '#c9a959'; ctx.fill();
        }
      }
      for (let i = 1; i <= 6; i++) {
        const pt = stripPoint(s, -s.length / 2 - i * 52, 0, 1.2);
        const p = project(pt.x, pt.y, pt.z);
        if (!p) continue;
        const on = ((G.time * 2.2 - i * 0.16) % 1 + 1) % 1 < 0.4;
        ctx.beginPath(); ctx.arc(p.x, p.y, clamp(3 * p.s, 1.2, 6), 0, Math.PI * 2);
        ctx.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,0.35)'; ctx.fill();
      }
      // PAPI: white = above glide, red = below; two of each is perfect.
      const spot = L.onStrip(m, f.x, f.z, 0);
      const glideErr = (f.y - s.alt) - Math.max(0, -s.length * 0.18 - spot.along) * 0.16;
      const whites = clamp(Math.round(2 + glideErr / 14), 0, 4);
      for (let i = 0; i < 4; i++) {
        const pt = stripPoint(s, -s.length * 0.18, -s.width / 2 - 9 - i * 4.5, 1.6);
        const p = project(pt.x, pt.y, pt.z);
        if (!p) continue;
        ctx.beginPath(); ctx.arc(p.x, p.y, clamp(3.2 * p.s, 1.4, 7), 0, Math.PI * 2);
        ctx.fillStyle = i < whites ? '#ffffff' : '#ff4b3e'; ctx.fill();
      }
      // Hangar, tower hut, houses, windsock.
      const hangar = stripPoint(s, s.length * 0.22, s.width * 1.9, 0);
      drawBox(hangar.x, hangar.z, s.alt, 34, 44, 13, s.heading, '#b8c4c9', '#a03c30');
      const hut = stripPoint(s, -s.length * 0.05, s.width * 1.7, 0);
      drawBox(hut.x, hut.z, s.alt, 13, 13, 17, s.heading, '#f2e3c2', '#37506b');
      for (let i = 0; i < 5; i++) {
        const hp = stripPoint(s, -140 + i * 74, -s.width * (2.1 + (i % 2) * 0.8), 0);
        drawBox(hp.x, hp.z, Math.max(s.alt, m.heightAt(hp.x, hp.z)), 15, 17, 8.5, s.heading + 0.2 * (i % 3 - 1),
          ['#f6ead2', '#f3d9c8', '#dcead8', '#f6ead2', '#e8ddf2'][i], ['#b04a38', '#7a4a63', '#37506b', '#b04a38', '#5d7a4a'][i]);
      }
      const sockBase = stripPoint(s, -s.length * 0.34, s.width * 1.25, 0);
      const poleTop = project(sockBase.x, s.alt + 11, sockBase.z);
      const poleBot = project(sockBase.x, s.alt, sockBase.z);
      if (poleTop && poleBot) {
        ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = clamp(0.5 * poleTop.s, 1, 3);
        ctx.beginPath(); ctx.moveTo(poleBot.x, poleBot.y); ctx.lineTo(poleTop.x, poleTop.y); ctx.stroke();
        const wd = m.wind.dir + Math.PI + Math.sin(G.time * 2.1) * 0.14;
        const tip = project(sockBase.x + Math.sin(wd) * 7.5, s.alt + 10.2, sockBase.z + Math.cos(wd) * 7.5);
        if (tip) {
          ctx.strokeStyle = '#ff7a2f'; ctx.lineWidth = clamp(1.5 * poleTop.s, 2, 7); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(poleTop.x, poleTop.y); ctx.lineTo(tip.x, tip.y); ctx.stroke(); ctx.lineCap = 'butt';
        }
      }
    }
    // Lighthouse on the destination island, sweeping at dusk.
    const lh = stripPoint(s, s.length * 0.85, -s.width * 6.5, 0);
    const lhBase = Math.max(2, m.heightAt(lh.x, lh.z));
    const lhDist = L.dist2d(f.x, f.z, lh.x, lh.z);
    if (lhDist < 4200) {
      for (let i = 0; i < 5; i++) {
        const y0 = lhBase + i * 7, r0 = 6.5 - i * 0.55, r1 = 6.5 - (i + 1) * 0.55;
        drawQuad3({ x: lh.x - r0, z: lh.z, y: y0 }, { x: lh.x + r0, z: lh.z, y: y0 },
          { x: lh.x + r1, z: lh.z, y: y0 + 7 }, { x: lh.x - r1, z: lh.z, y: y0 + 7 },
          i % 2 ? '#f4efe4' : '#c23b2e');
      }
      const lamp = project(lh.x, lhBase + 38, lh.z);
      if (lamp) {
        const pulse = 0.55 + 0.45 * Math.sin(G.time * 2.4);
        const glow = ctx.createRadialGradient(lamp.x, lamp.y, 1, lamp.x, lamp.y, 46 * lamp.s * pulse + 12);
        glow.addColorStop(0, 'rgba(255,240,190,0.95)'); glow.addColorStop(1, 'rgba(255,240,190,0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(lamp.x, lamp.y, 46 * lamp.s * pulse + 12, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  /* ---------- parcel rings ---------- */
  function drawRings() {
    const m = G.mission, f = G.flight;
    // Far rings first so the next ring draws on top.
    const order = m.rings.map((r, i) => ({ r, i, d: L.dist2d(f.x, f.z, r.x, r.z) }))
      .sort((a, b) => b.d - a.d);
    for (const { r, i } of order) {
      const isNext = i === f.ringIndex;
      const done = r.passed;
      const nx = Math.sin(r.heading), nz = Math.cos(r.heading);
      const rx = Math.cos(r.heading), rz = -Math.sin(r.heading);
      const pts = [];
      for (let k = 0; k <= 42; k++) {
        const a = (k / 42) * Math.PI * 2;
        const px = r.x + rx * Math.cos(a) * r.r;
        const pz = r.z + rz * Math.cos(a) * r.r;
        const py = r.alt + Math.sin(a) * r.r;
        pts.push(project(px, py, pz));
      }
      if (pts.some(p => !p)) continue;
      const center = project(r.x, r.alt, r.z);
      const pulse = isNext ? 1 + Math.sin(G.time * 4.2) * 0.045 : 1;
      if (isNext && center) {
        // Light pillar so the target reads from kilometres away.
        const top = project(r.x, r.alt + 260, r.z);
        const bot = project(r.x, Math.max(0, m.heightAt(r.x, r.z)), r.z);
        if (top && bot) {
          const beam = ctx.createLinearGradient(0, top.y, 0, bot.y);
          beam.addColorStop(0, 'rgba(255,205,80,0)');
          beam.addColorStop(0.55, 'rgba(255,205,80,0.20)');
          beam.addColorStop(1, 'rgba(255,205,80,0.05)');
          ctx.fillStyle = beam;
          const bw = clamp(16 * center.s, 3, 42);
          ctx.fillRect(center.x - bw / 2, top.y, bw, bot.y - top.y);
        }
        ctx.beginPath();
        pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,205,80,0.13)'; ctx.fill();
      }
      ctx.beginPath();
      pts.forEach((p, k) => {
        const qx = center ? center.x + (p.x - center.x) * pulse : p.x;
        const qy = center ? center.y + (p.y - center.y) * pulse : p.y;
        k ? ctx.lineTo(qx, qy) : ctx.moveTo(qx, qy);
      });
      ctx.closePath();
      const wdt = clamp((isNext ? 3.4 : 2.2) * (center ? center.s : 1), 1.6, 15);
      ctx.lineWidth = wdt + 3.5;
      ctx.strokeStyle = 'rgba(20,30,50,0.45)'; ctx.stroke();
      ctx.lineWidth = wdt;
      ctx.strokeStyle = done ? 'rgba(110,230,160,0.75)' : isNext ? '#ffc94d' : 'rgba(90,220,225,0.85)';
      if (isNext) { ctx.shadowColor = 'rgba(255,190,60,0.9)'; ctx.shadowBlur = 18; }
      ctx.stroke();
      ctx.shadowBlur = 0;
      // Little parcel glyph at the top of the next ring.
      if (isNext && center && center.z < 2600) {
        const topY = center.y - r.r * center.s * pulse;
        const bs = clamp(9 * center.s, 5, 26);
        ctx.fillStyle = '#c98d4e';
        ctx.fillRect(center.x - bs / 2, topY - bs * 0.72, bs, bs * 0.72);
        ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 1.6;
        ctx.strokeRect(center.x - bs / 2, topY - bs * 0.72, bs, bs * 0.72);
        ctx.beginPath();
        ctx.moveTo(center.x, topY - bs * 0.72); ctx.lineTo(center.x, topY);
        ctx.moveTo(center.x - bs / 2, topY - bs * 0.36); ctx.lineTo(center.x + bs / 2, topY - bs * 0.36);
        ctx.stroke();
      }
    }
  }

  /* ---------- clouds, birds, particles, rain ---------- */
  function drawClouds() {
    const f = G.flight;
    const list = [];
    for (const c of G.clouds) {
      // Wrap clouds around the plane so the sky never empties.
      let dx = c.x - f.x, dz = c.z - f.z;
      dx = ((dx + 3500) % 7000 + 7000) % 7000 - 3500;
      dz = ((dz + 3500) % 7000 + 7000) % 7000 - 3500;
      const p = project(f.x + dx, c.y, f.z + dz);
      if (!p || p.z > 5200) continue;
      list.push({ c, p });
    }
    list.sort((a, b) => b.p.z - a.p.z);
    for (const { c, p } of list) {
      const w = c.s * p.s;
      if (w < 8) continue;
      const alpha = clamp(1.15 - p.z / 5200, 0.25, 0.95);
      ctx.globalAlpha = alpha;
      for (let i = 0; i < c.puffs; i++) {
        const off = (L.hash2(9, Math.floor(c.seed), i) - 0.5) * w * 1.5;
        const oy = (L.hash2(11, Math.floor(c.seed), i) - 0.5) * w * 0.34;
        const r = w * (0.22 + L.hash2(13, Math.floor(c.seed), i) * 0.22);
        ctx.beginPath(); ctx.ellipse(p.x + off, p.y + oy + r * 0.10, r, r * 0.5, 0, 0, Math.PI * 2);
        ctx.fillStyle = G.pal.cloudShade; ctx.fill();
        ctx.beginPath(); ctx.ellipse(p.x + off, p.y + oy, r, r * 0.52, 0, 0, Math.PI * 2);
        ctx.fillStyle = G.pal.cloud; ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
  function drawBirds(dt) {
    for (const b of G.birds) {
      b.x += Math.sin(b.heading) * 13 * dt;
      b.z += Math.cos(b.heading) * 13 * dt;
      b.heading += Math.sin(G.time * 0.4 + b.phase) * 0.12 * dt;
      const f = G.flight;
      if (L.dist2d(b.x, b.z, f.x, f.z) > 2400) { b.x = f.x + (Math.random() - 0.5) * 1800; b.z = f.z + 1200; }
      for (let i = 0; i < 7; i++) {
        const side = i % 2 ? 1 : -1, rank = Math.ceil(i / 2);
        const bx = b.x + Math.cos(b.heading) * side * rank * 7 - Math.sin(b.heading) * rank * 6;
        const bz = b.z - Math.sin(b.heading) * side * rank * 7 - Math.cos(b.heading) * rank * 6;
        const p = project(bx, b.y + Math.sin(G.time * 3 + i) * 1.2, bz);
        if (!p || p.z > 1600) continue;
        const s = clamp(2.6 * p.s, 1.5, 11);
        const flap = Math.sin(G.time * 9 + b.phase + i * 0.7) * 0.55;
        ctx.strokeStyle = 'rgba(30,40,60,0.85)';
        ctx.lineWidth = clamp(0.35 * p.s, 1, 2.6);
        ctx.beginPath();
        ctx.moveTo(p.x - s, p.y - flap * s * 0.5);
        ctx.quadraticCurveTo(p.x, p.y + s * 0.22, p.x + s, p.y - flap * s * 0.5);
        ctx.stroke();
      }
    }
  }
  function spawnParticles(x, y, z, n, color, speed, life, size, up) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * speed;
      G.particles.push({
        x, y, z, vx: Math.cos(a) * r, vz: Math.sin(a) * r,
        vy: (Math.random() - 0.3) * speed * 0.7 + (up || 0),
        life: life * (0.6 + Math.random() * 0.7), age: 0, color, size: size * (0.6 + Math.random() * 0.8),
      });
    }
    if (G.particles.length > 700) G.particles.splice(0, G.particles.length - 700);
  }
  function drawParticles(dt) {
    const wind = G.mission.wind;
    G.particles = G.particles.filter(p => (p.age += dt) < p.life);
    for (const p of G.particles) {
      p.x += (p.vx + wind.x * 0.5) * dt;
      p.z += (p.vz + wind.z * 0.5) * dt;
      p.y += p.vy * dt;
      p.vy -= 2.2 * dt;
      const pr = project(p.x, p.y, p.z);
      if (!pr) continue;
      ctx.globalAlpha = clamp(1 - p.age / p.life, 0, 1) * 0.9;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, clamp(p.size * pr.s, 0.8, 7), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (G.mission.route.rain && G.screen !== 'title') {
      ctx.strokeStyle = 'rgba(200,225,255,0.5)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      const slant = G.flight.speed * 0.35;
      for (let i = 0; i < 130; i++) {
        const rx = L.hash2(21, i, Math.floor(G.time * 9)) * (W + 200) - 100;
        const ry = ((L.hash2(23, i, 4) + G.time * 1.9) % 1) * H;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - slant * 0.16, ry + 17);
      }
      ctx.stroke();
    }
  }

  /* ---------- the little red mail plane (chase view) ---------- */
  function drawPlaneShadow() {
    const f = G.flight, m = G.mission;
    const ground = Math.max(0, m.heightAt(f.x, f.z));
    const p = project(f.x, ground + 0.4, f.z);
    if (!p) return;
    const altAbove = clamp(f.y - ground, 0, 400);
    ctx.globalAlpha = clamp(0.42 - altAbove / 900, 0.05, 0.42);
    ctx.fillStyle = '#0a2030';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, clamp(9 * p.s, 3, 90), clamp(2.6 * p.s, 1.2, 26), -f.bank * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  function drawAircraft() {
    const f = G.flight;
    const p = project(f.x, f.y, f.z);
    if (!p) return;
    const u = Math.min(W, H) / 780;                 // plane scale unit
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-f.bank * 0.92);
    const pitchSquash = 1 - clamp(f.pitch, -0.4, 0.4) * 0.35;
    ctx.scale(u, u * pitchSquash);
    const red = '#c23b2e', redDark = '#99291f', cream = '#f7ecd2', ink = '#26303c';
    // Tailplane + fin (closest to camera, drawn first).
    ctx.fillStyle = redDark;
    ctx.beginPath();
    ctx.moveTo(-58, 34); ctx.lineTo(-14, 26); ctx.lineTo(14, 26); ctx.lineTo(58, 34);
    ctx.lineTo(52, 44); ctx.lineTo(-52, 44); ctx.closePath(); ctx.fill();
    ctx.fillStyle = cream;
    ctx.fillRect(-58, 34, 12, 9); ctx.fillRect(46, 34, 12, 9);
    ctx.fillStyle = red;
    ctx.beginPath();
    ctx.moveTo(-5, 40); ctx.lineTo(-3, -2); ctx.quadraticCurveTo(0, -12, 5, -4);
    ctx.lineTo(7, 40); ctx.closePath(); ctx.fill();
    ctx.fillStyle = cream;
    ctx.beginPath();
    ctx.moveTo(-3.4, 12); ctx.lineTo(6.2, 12); ctx.lineTo(6.6, 22); ctx.lineTo(-3, 22); ctx.closePath(); ctx.fill();
    // Main wing with dihedral, cream tips, aileron lines.
    const wing = (side) => {
      ctx.beginPath();
      ctx.moveTo(side * 10, -16);
      ctx.lineTo(side * 118, -34);
      ctx.quadraticCurveTo(side * 130, -36, side * 128, -24);
      ctx.lineTo(side * 112, -2);
      ctx.lineTo(side * 12, 6);
      ctx.closePath();
    };
    ctx.fillStyle = red; wing(-1); ctx.fill(); wing(1); ctx.fill();
    ctx.fillStyle = cream;
    ctx.beginPath(); ctx.moveTo(-118, -34); ctx.quadraticCurveTo(-130, -36, -128, -24); ctx.lineTo(-112, -2); ctx.lineTo(-98, -6); ctx.lineTo(-104, -30); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(118, -34); ctx.quadraticCurveTo(130, -36, 128, -24); ctx.lineTo(112, -2); ctx.lineTo(98, -6); ctx.lineTo(104, -30); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(60,20,16,0.55)'; ctx.lineWidth = 2;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 40, -20); ctx.lineTo(side * 42, 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(side * 78, -27); ctx.lineTo(side * 76, -4); ctx.stroke();
      // Wing struts down to the fuselage.
      ctx.strokeStyle = ink; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(side * 62, -14); ctx.lineTo(side * 12, 26); ctx.stroke();
      ctx.strokeStyle = 'rgba(60,20,16,0.55)'; ctx.lineWidth = 2;
    }
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = 'bold 15px Trebuchet MS, sans-serif';
    ctx.textAlign = 'center';
    ctx.save(); ctx.translate(-66, -13); ctx.rotate(0.10); ctx.fillText('SKYPOST', 0, 0); ctx.restore();
    ctx.save(); ctx.translate(66, -13); ctx.rotate(-0.10); ctx.fillText('SKYPOST', 0, 0); ctx.restore();
    // Fuselage, spine stripe, canopy, parcel crate.
    const body = ctx.createLinearGradient(-20, 0, 20, 0);
    body.addColorStop(0, redDark); body.addColorStop(0.5, '#e05240'); body.addColorStop(1, redDark);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(-17, 44);
    ctx.quadraticCurveTo(-21, 2, -15, -34);
    ctx.quadraticCurveTo(-9, -62, 0, -66);
    ctx.quadraticCurveTo(9, -62, 15, -34);
    ctx.quadraticCurveTo(21, 2, 17, 44);
    ctx.quadraticCurveTo(0, 52, -17, 44);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = cream;
    ctx.beginPath();
    ctx.moveTo(-4, 46); ctx.lineTo(-3, -40); ctx.lineTo(3, -40); ctx.lineTo(4, 46);
    ctx.quadraticCurveTo(0, 49, -4, 46); ctx.closePath(); ctx.fill();
    const glass = ctx.createLinearGradient(0, -52, 0, -14);
    glass.addColorStop(0, '#bfe6f5'); glass.addColorStop(0.55, '#5d93b5'); glass.addColorStop(1, '#2e5a78');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(-11, -12);
    ctx.quadraticCurveTo(-13, -42, 0, -50);
    ctx.quadraticCurveTo(13, -42, 11, -12);
    ctx.quadraticCurveTo(0, -6, -11, -12);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.ellipse(-5, -38, 3.4, 9, 0.35, 0, Math.PI * 2); ctx.fill();
    // Pilot's helmet dot inside the glass.
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath(); ctx.arc(0, -24, 5.2, 0, Math.PI * 2); ctx.fill();
    // Parcel crate strapped behind the canopy.
    ctx.fillStyle = '#c98d4e';
    ctx.fillRect(-12, 8, 24, 17);
    ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 2; ctx.strokeRect(-12, 8, 24, 17);
    ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(0, 25); ctx.moveTo(-12, 16.5); ctx.lineTo(12, 16.5); ctx.stroke();
    ctx.fillStyle = '#fff7e0'; ctx.fillRect(-8, 11, 7, 5);
    // Fixed gear + wheel spats.
    ctx.strokeStyle = ink; ctx.lineWidth = 4;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 12, 30); ctx.lineTo(side * 26, 52); ctx.stroke();
      ctx.fillStyle = redDark;
      ctx.beginPath(); ctx.ellipse(side * 27, 56, 7, 11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1c222b';
      ctx.beginPath(); ctx.ellipse(side * 27, 62, 5, 6, 0, 0, Math.PI * 2); ctx.fill();
    }
    // Propeller blur at the nose (top of the drawing, far end).
    const spin = G.time * (14 + f.throttle * 46);
    ctx.save();
    ctx.translate(0, -68);
    ctx.globalAlpha = 0.16 + f.throttle * 0.12;
    ctx.fillStyle = '#20262f';
    ctx.beginPath(); ctx.ellipse(0, 0, 44, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.rotate(Math.sin(spin) * 0.22);
    ctx.fillStyle = '#33302a';
    ctx.beginPath(); ctx.ellipse(-30, 0, 30, 4.4, 0.06, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(30, 0, 30, 4.4, -0.06, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath(); ctx.arc(0, 0, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // Navigation lights: red left, green right, white tail strobe.
    const strobe = (G.time * 1.4) % 1 < 0.08;
    const light = (x, y, color, r) => {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    };
    light(-126, -26, '#ff4b3e', 4.2);
    light(126, -26, '#3ee06f', 4.2);
    if (strobe) light(0, 48, '#ffffff', 5);
    ctx.restore();
    // Exhaust puffs + damage smoke, emitted in world space.
    if ((G.screen === 'flying' || G.demo) && f.state === 'flying') {
      const back = 9;
      const ex = f.x - Math.sin(f.heading) * back, ez = f.z - Math.cos(f.heading) * back;
      if (Math.random() < 0.55) spawnParticles(ex, f.y - 1.2, ez, 1, 'rgba(240,244,248,0.8)', 1.6, 0.9, 1.5, 1.2);
      if (f.damage > 42 && Math.random() < 0.8) spawnParticles(ex, f.y, ez, 1, 'rgba(52,52,58,0.85)', 2.2, 1.6, 2.4, 2.4);
    }
  }

  /* ---------- cockpit: panel, gauges, yoke ---------- */
  function gauge(cx, cy, r, label, valueText, frac, redFrom) {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#141a22'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#8d99a6'; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
    ctx.fillStyle = '#f4efdd'; ctx.fill();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      const inner = i % 5 === 0 ? 0.68 : 0.76;
      ctx.strokeStyle = redFrom !== undefined && i / 10 >= redFrom ? '#c23b2e' : '#26303c';
      ctx.lineWidth = i % 5 === 0 ? 2.6 : 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * inner, cy + Math.sin(a) * r * inner);
      ctx.lineTo(cx + Math.cos(a) * r * 0.84, cy + Math.sin(a) * r * 0.84);
      ctx.stroke();
    }
    const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = '#c23b2e'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(na) * r * 0.74, cy + Math.sin(na) * r * 0.74); ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = '#26303c'; ctx.fill();
    ctx.fillStyle = '#26303c'; ctx.textAlign = 'center';
    ctx.font = 'bold ' + Math.round(r * 0.30) + 'px Trebuchet MS, sans-serif';
    ctx.fillText(valueText, cx, cy + r * 0.52);
    ctx.font = 'bold ' + Math.round(r * 0.21) + 'px Trebuchet MS, sans-serif';
    ctx.fillStyle = '#5a6672';
    ctx.fillText(label, cx, cy - r * 0.34);
  }
  function drawCockpit() {
    const f = G.flight;
    // Engine cowl + prop blur over the nose.
    const cowlY = H * 0.80;
    ctx.fillStyle = '#99291f';
    ctx.beginPath();
    ctx.moveTo(W * 0.36, H); ctx.quadraticCurveTo(W * 0.40, cowlY, W * 0.5, cowlY - H * 0.015);
    ctx.quadraticCurveTo(W * 0.60, cowlY, W * 0.64, H); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(W * 0.44, H); ctx.quadraticCurveTo(W * 0.46, cowlY + 8, W * 0.5, cowlY);
    ctx.quadraticCurveTo(W * 0.52, cowlY + 10, W * 0.52, H); ctx.closePath(); ctx.fill();
    const spin = G.time * (14 + f.throttle * 46);
    ctx.save();
    ctx.translate(W / 2, cowlY - H * 0.03);
    ctx.globalAlpha = 0.13 + f.throttle * 0.10;
    ctx.fillStyle = '#20262f';
    ctx.beginPath(); ctx.ellipse(0, 0, W * 0.16, H * 0.16, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.8;
    ctx.rotate(spin % (Math.PI * 2));
    ctx.fillStyle = '#33302a';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(side * W * 0.052, 0, W * 0.052, H * 0.009, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    // Windshield pillars.
    ctx.fillStyle = '#26303c';
    ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(W * 0.030, H * 0.30); ctx.lineTo(W * 0.068, H * 0.30); ctx.lineTo(W * 0.085, H); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W, H); ctx.lineTo(W * 0.970, H * 0.30); ctx.lineTo(W * 0.932, H * 0.30); ctx.lineTo(W * 0.915, H); ctx.closePath(); ctx.fill();
    ctx.fillRect(0, 0, W, H * 0.035);
    // Instrument panel.
    const panelY = H * 0.715;
    const panelGrad = ctx.createLinearGradient(0, panelY, 0, H);
    panelGrad.addColorStop(0, '#39434f'); panelGrad.addColorStop(0.12, '#2b333e'); panelGrad.addColorStop(1, '#1d242e');
    ctx.fillStyle = panelGrad;
    ctx.beginPath();
    ctx.moveTo(0, H); ctx.lineTo(0, panelY + 26);
    ctx.quadraticCurveTo(W * 0.5, panelY - 30, W, panelY + 26);
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#f2b544'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, panelY + 26);
    ctx.quadraticCurveTo(W * 0.5, panelY - 30, W, panelY + 26); ctx.stroke();
    // Rivets.
    ctx.fillStyle = '#97a3af';
    for (let i = 0; i <= 16; i++) {
      const x = (i / 16) * W;
      const y = panelY + 26 - Math.sin((i / 16) * Math.PI) * 40 + 14;
      ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    const r = Math.min(W, H) * 0.072;
    const gy = H * 0.845;
    const kt = f.speed * 1.944, ft = Math.max(0, f.y * 3.281);
    gauge(W * 0.155, gy, r, 'KNOTS', String(Math.round(kt)), kt / 175, 0.82);
    // Attitude indicator (artificial horizon).
    const ax = W * 0.315, ay = gy;
    ctx.save();
    ctx.beginPath(); ctx.arc(ax, ay, r, 0, Math.PI * 2); ctx.clip();
    ctx.translate(ax, ay); ctx.rotate(f.bank);
    const horizonOff = f.pitch * r * 1.5;
    ctx.fillStyle = '#4a90c4'; ctx.fillRect(-r * 1.4, -r * 1.4 + horizonOff, r * 2.8, r * 1.4);
    ctx.fillStyle = '#8a6238'; ctx.fillRect(-r * 1.4, horizonOff, r * 2.8, r * 1.4);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-r * 1.4, horizonOff - 1.5, r * 2.8, 3);
    ctx.restore();
    ctx.beginPath(); ctx.arc(ax, ay, r, 0, Math.PI * 2);
    ctx.lineWidth = 3; ctx.strokeStyle = '#8d99a6'; ctx.stroke();
    ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ax - r * 0.62, ay); ctx.lineTo(ax - r * 0.18, ay);
    ctx.moveTo(ax + r * 0.18, ay); ctx.lineTo(ax + r * 0.62, ay);
    ctx.stroke(); ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(ax, ay, 4, 0, Math.PI * 2); ctx.fillStyle = '#f2c14e'; ctx.fill();
    gauge(W * 0.475, gy, r, 'ALT FT', String(Math.round(ft)), (ft % 1000) / 1000);
    gauge(W * 0.635, gy, r, 'HEADING', String(Math.round(L.headingDeg(f.heading))).padStart(3, '0') + '°', L.headingDeg(f.heading) / 360);
    gauge(W * 0.795, gy, r, 'FUEL', Math.round(f.fuel) + '%', f.fuel / 100, undefined);
    // Vertical speed as a slim tape at the right.
    const vx = W * 0.915, vy0 = gy - r, vh = r * 2;
    ctx.fillStyle = '#141a22'; ctx.fillRect(vx - 17, vy0, 34, vh);
    ctx.strokeStyle = '#8d99a6'; ctx.lineWidth = 2; ctx.strokeRect(vx - 17, vy0, 34, vh);
    ctx.fillStyle = '#f4efdd'; ctx.fillRect(vx - 14, vy0 + 3, 28, vh - 6);
    const vFrac = clamp(0.5 - f.vy / 24, 0.03, 0.97);
    ctx.fillStyle = f.vy < -5 ? '#c23b2e' : '#2f7038';
    ctx.fillRect(vx - 14, vy0 + 3 + vFrac * (vh - 6) - 3, 28, 6);
    ctx.fillStyle = '#26303c'; ctx.font = 'bold 11px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('V/S', vx, vy0 + vh + 16);
    // Warning lamps.
    const lamp = (x, label, on, color) => {
      ctx.beginPath(); ctx.arc(x, H * 0.745, 9, 0, Math.PI * 2);
      ctx.fillStyle = on ? color : '#3a434e'; ctx.fill();
      ctx.strokeStyle = '#141a22'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#d7dee6'; ctx.font = 'bold 10px Trebuchet MS, sans-serif';
      ctx.fillText(label, x, H * 0.745 + 24);
    };
    lamp(W * 0.40, 'STALL', f.stall && (G.time * 3) % 1 < 0.7, '#ff4b3e');
    lamp(W * 0.475, 'FUEL', f.fuel < 18, '#ffb02e');
    lamp(W * 0.55, 'DAMAGE', f.damage > 40, '#ff4b3e');
    // Yoke, turning with the stick.
    ctx.save();
    ctx.translate(W * 0.5, H * 1.01);
    ctx.rotate(f.bank * 0.85);
    ctx.strokeStyle = '#141a22'; ctx.lineWidth = 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -H * 0.085); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-W * 0.062, -H * 0.125);
    ctx.quadraticCurveTo(-W * 0.062, -H * 0.082, -W * 0.02, -H * 0.082);
    ctx.lineTo(W * 0.02, -H * 0.082);
    ctx.quadraticCurveTo(W * 0.062, -H * 0.082, W * 0.062, -H * 0.125);
    ctx.stroke(); ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(0, -H * 0.082, 15, 0, Math.PI * 2);
    ctx.fillStyle = '#c23b2e'; ctx.fill();
    ctx.fillStyle = '#f7ecd2'; ctx.font = 'bold 10px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('MAIL', 0, -H * 0.082 + 3.5);
    ctx.restore();
    // Throttle lever.
    const tx = W * 0.955, ty1 = H * 0.97, ty0 = H * 0.80;
    ctx.strokeStyle = '#141a22'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(tx, ty1); ctx.lineTo(tx, ty0); ctx.stroke(); ctx.lineCap = 'butt';
    const knobY = lerp(ty1, ty0, f.throttle);
    ctx.beginPath(); ctx.arc(tx, knobY, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#c23b2e'; ctx.fill();
    ctx.strokeStyle = '#f7ecd2'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#d7dee6'; ctx.font = 'bold 10px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('THR', tx, ty0 - 14);
    // Parcel manifest card clipped to the panel.
    ctx.save();
    ctx.translate(W * 0.118, H * 0.745); ctx.rotate(-0.05);
    ctx.fillStyle = '#fdf6e3'; ctx.fillRect(-52, -34, 104, 68);
    ctx.strokeStyle = '#c9b98a'; ctx.strokeRect(-52, -34, 104, 68);
    ctx.fillStyle = '#8a5a2b'; ctx.font = 'bold 11px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('PARCEL MANIFEST', 0, -18);
    ctx.fillStyle = '#26303c'; ctx.font = '11px Trebuchet MS, sans-serif';
    ctx.fillText(G.mission.route.name, 0, -2);
    ctx.fillText('Rings ' + f.ringsHit + ' / ' + G.mission.rings.length, 0, 14);
    ctx.fillText(f.ringIndex < G.mission.rings.length ? 'Next: ring ' + (f.ringIndex + 1) : 'Land on the strip!', 0, 29);
    ctx.restore();
  }

  /* ---------- HUD ---------- */
  function panel(x, y, w, h, alpha) {
    ctx.fillStyle = 'rgba(9,26,42,' + (alpha === undefined ? 0.66 : alpha) + ')';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, 12); else ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,122,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
  }
  function objective() {
    const m = G.mission, f = G.flight;
    const ring = m.rings[f.ringIndex];
    if (ring) {
      return { label: 'RING ' + (f.ringIndex + 1) + ' / ' + m.rings.length,
        dist: Math.hypot(ring.x - f.x, ring.z - f.z, ring.alt - f.y),
        bearing: Math.atan2(ring.x - f.x, ring.z - f.z), x: ring.x, z: ring.z, y: ring.alt };
    }
    return { label: 'LAND ON THE STRIP',
      dist: L.dist2d(f.x, f.z, m.strip.x, m.strip.z),
      bearing: Math.atan2(m.strip.x - f.x, m.strip.z - f.z), x: m.strip.x, z: m.strip.z, y: m.strip.alt };
  }
  function drawHUD() {
    const f = G.flight, m = G.mission;
    const obj = objective();
    // Primary flight data, top left: ALT / SPD / HDG.
    panel(16, 16, 252, 96);
    ctx.textAlign = 'left';
    const rows = [
      ['ALT', Math.round(Math.max(0, f.y * 3.281)) + ' ft'],
      ['SPD', Math.round(f.speed * 1.944) + ' kt'],
      ['HDG', String(Math.round(L.headingDeg(f.heading))).padStart(3, '0') + '°'],
    ];
    rows.forEach(([label, value], i) => {
      const y = 46 + i * 28;
      ctx.fillStyle = '#ffd97a'; ctx.font = 'bold 15px Trebuchet MS, sans-serif';
      ctx.fillText(label, 32, y);
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 23px "Courier New", monospace';
      ctx.fillText(value, 92, y + 1);
    });
    // Compass strip, top centre, with the objective marker.
    const cw = Math.min(430, W * 0.36), cx0 = W / 2 - cw / 2;
    panel(cx0, 16, cw, 44);
    ctx.save();
    ctx.beginPath(); ctx.rect(cx0 + 6, 18, cw - 12, 40); ctx.clip();
    const hdg = L.headingDeg(f.heading);
    ctx.textAlign = 'center';
    for (let d = -70; d <= 70; d += 5) {
      const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
      const x = W / 2 + (d - (hdg - Math.round(hdg / 5) * 5)) * (cw / 130);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = deg % 30 === 0 ? 2.4 : 1.2;
      ctx.beginPath(); ctx.moveTo(x, 48); ctx.lineTo(x, deg % 30 === 0 ? 36 : 42); ctx.stroke();
      if (deg % 30 === 0) {
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 14px Trebuchet MS, sans-serif';
        ctx.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[deg] || String(deg / 10).padStart(2, '0'), x, 33);
      }
    }
    const objRel = wrap(obj.bearing - f.heading) * 180 / Math.PI;
    if (Math.abs(objRel) < 68) {
      const x = W / 2 + objRel * (cw / 130);
      ctx.fillStyle = '#ffc94d';
      ctx.beginPath();
      ctx.moveTo(x, 54); ctx.lineTo(x - 7, 44); ctx.lineTo(x + 7, 44); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#ffd97a';
    ctx.beginPath();
    ctx.moveTo(W / 2, 64); ctx.lineTo(W / 2 - 8, 52); ctx.lineTo(W / 2 + 8, 52); ctx.closePath(); ctx.fill();
    // Objective banner under the compass.
    const label = obj.label + '  ·  ' + (obj.dist >= 1000 ? (obj.dist / 1000).toFixed(2) + ' km' : Math.round(obj.dist) + ' m');
    ctx.font = 'bold 19px Trebuchet MS, sans-serif';
    const tw = ctx.measureText(label).width + 64;
    panel(W / 2 - tw / 2, 72, tw, 38, 0.72);
    ctx.save();
    ctx.translate(W / 2 - tw / 2 + 24, 91);
    ctx.rotate(wrap(obj.bearing - f.heading));
    ctx.fillStyle = '#ffc94d';
    ctx.beginPath();
    ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 3); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    ctx.fillText(label, W / 2 + 14, 98);
    // Score / rings / clock, top right.
    panel(W - 268, 16, 252, 96);
    const liveScore = f.ringScore + f.centerHits * 150;
    ctx.textAlign = 'left';
    const mins = Math.floor(f.time / 60), secs = Math.floor(f.time % 60);
    const right = [
      ['SCORE', String(liveScore)],
      ['RINGS', f.ringsHit + ' / ' + m.rings.length],
      ['TIME', mins + ':' + String(secs).padStart(2, '0') + ' / ' + Math.floor(m.parTime / 60) + ':' + String(m.parTime % 60).padStart(2, '0')],
    ];
    right.forEach(([label2, value], i) => {
      const y = 46 + i * 28;
      ctx.fillStyle = '#ffd97a'; ctx.font = 'bold 15px Trebuchet MS, sans-serif';
      ctx.fillText(label2, W - 252, y);
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 21px "Courier New", monospace';
      ctx.fillText(value, W - 172, y + 1);
    });
    // Fuel / damage / throttle, bottom left (cockpit gauges cover this).
    const by = H - 118;
    if (G.camera !== 'cockpit') {
    panel(16, by, 252, 102);
    const bar = (y, label2, frac, color) => {
      ctx.fillStyle = '#ffd97a'; ctx.font = 'bold 13px Trebuchet MS, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(label2, 32, y + 4);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(96, y - 8, 132, 13);
      ctx.fillStyle = color;
      ctx.fillRect(96, y - 8, 132 * clamp(frac, 0, 1), 13);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
      ctx.strokeRect(96, y - 8, 132, 13);
    };
    bar(by + 30, 'FUEL', f.fuel / 100, f.fuel < 18 ? '#ff4b3e' : '#ffb02e');
    bar(by + 58, 'HULL', 1 - f.damage / 100, f.damage > 55 ? '#ff4b3e' : '#3ee06f');
    bar(by + 86, 'THR', f.throttle, '#5ac8e0');
    }
    // Centre reticle + pitch ladder (chase view; cockpit has gauges).
    if (G.camera === 'chase') {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(W / 2, H * 0.46, 15, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(W / 2 - 34, H * 0.46); ctx.lineTo(W / 2 - 19, H * 0.46);
      ctx.moveTo(W / 2 + 19, H * 0.46); ctx.lineTo(W / 2 + 34, H * 0.46);
      ctx.stroke();
      ctx.save();
      ctx.translate(W / 2, H * 0.46);
      ctx.rotate(-f.bank * 0.85);
      ctx.strokeStyle = 'rgba(255,217,122,0.65)';
      for (const rung of [-10, 10]) {
        const y = (rung - f.pitch * 57.3) * 3.4;
        ctx.beginPath();
        ctx.moveTo(-58, y); ctx.lineTo(-24, y); ctx.lineTo(-24, y + (rung > 0 ? 7 : -7));
        ctx.moveTo(58, y); ctx.lineTo(24, y); ctx.lineTo(24, y + (rung > 0 ? 7 : -7));
        ctx.stroke();
      }
      ctx.restore();
    }
    if (f.stall && f.state === 'flying' && (G.time * 3) % 1 < 0.72) {
      ctx.fillStyle = 'rgba(194,59,46,0.92)';
      const sw = 230;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(W / 2 - sw / 2, H * 0.30, sw, 44, 10); else ctx.rect(W / 2 - sw / 2, H * 0.30, sw, 44);
      ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 26px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('⚠ STALL — NOSE DOWN', W / 2, H * 0.30 + 31);
    }
    if (G.assist) {
      ctx.fillStyle = '#3ee06f'; ctx.font = 'bold 15px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('AUTOPILOT ASSIST ON (A)', W / 2, H - 18);
    }
    if (G.camera !== 'cockpit') drawMinimap(obj);
    drawToast();
  }
  function drawMinimap(obj) {
    const m = G.mission, f = G.flight;
    const size = Math.min(196, W * 0.17), x0 = W - size - 16, y0 = H - size - 16;
    panel(x0, y0, size, size, 0.78);
    ctx.save();
    ctx.beginPath(); ctx.rect(x0 + 5, y0 + 5, size - 10, size - 10); ctx.clip();
    ctx.fillStyle = '#17557c'; ctx.fillRect(x0, y0, size, size);
    // Fit the whole route into the map.
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    const grow = (x, z) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); };
    m.rings.forEach(r => grow(r.x, r.z));
    grow(m.strip.x, m.strip.z); grow(f.x, f.z);
    const pad = 700;
    const scale = (size - 26) / Math.max(maxX - minX + pad * 2, maxZ - minZ + pad * 2);
    const mx = x => x0 + size / 2 + (x - (minX + maxX) / 2) * scale;
    const mz = z => y0 + size / 2 - (z - (minZ + maxZ) / 2) * scale;
    for (const isle of m.islands) {
      ctx.beginPath();
      ctx.ellipse(mx(isle.x), mz(isle.z), Math.max(2.5, isle.r * 0.62 * scale), Math.max(2.5, isle.r * 0.62 * scale), 0, 0, Math.PI * 2);
      ctx.fillStyle = isle.peak > 95 ? '#7d9b62' : '#4d8a52'; ctx.fill();
      ctx.strokeStyle = 'rgba(236,217,160,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,217,122,0.85)'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(mx(f.x), mz(f.z));
    for (let i = f.ringIndex; i < m.rings.length; i++) ctx.lineTo(mx(m.rings[i].x), mz(m.rings[i].z));
    ctx.lineTo(mx(m.strip.x), mz(m.strip.z));
    ctx.stroke(); ctx.setLineDash([]);
    m.rings.forEach((r, i) => {
      ctx.beginPath(); ctx.arc(mx(r.x), mz(r.z), i === f.ringIndex ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = r.passed ? '#3ee06f' : i === f.ringIndex ? '#ffc94d' : '#5adce0';
      ctx.fill();
      ctx.strokeStyle = '#0b2239'; ctx.lineWidth = 1.4; ctx.stroke();
    });
    // Strip as a little runway bar.
    ctx.save();
    ctx.translate(mx(m.strip.x), mz(m.strip.z));
    ctx.rotate(-m.strip.heading);
    ctx.fillStyle = '#f5f2e8'; ctx.fillRect(-3, -13, 6, 26);
    ctx.fillStyle = '#c23b2e'; ctx.fillRect(-3, -13, 6, 5);
    ctx.restore();
    // Plane arrow.
    ctx.save();
    ctx.translate(mx(f.x), mz(f.z));
    ctx.rotate(f.heading);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#c23b2e'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.restore();
    ctx.fillStyle = '#ffd97a'; ctx.font = 'bold 12px Trebuchet MS, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('N ↑  ROUTE MAP', x0 + 12, y0 + 20);
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '11px Trebuchet MS, sans-serif';
    ctx.fillText('wind ' + Math.round(m.wind.speed * 1.944) + ' kt', x0 + 12, y0 + size - 10);
  }
  function drawToast() {
    if (!G.toast || G.time > G.toastUntil) return;
    ctx.font = 'bold 21px Trebuchet MS, sans-serif';
    const tw = ctx.measureText(G.toast).width + 48;
    panel(W / 2 - tw / 2, 122, tw, 46, 0.8);
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    ctx.fillText(G.toast, W / 2, 153);
  }

  /* ---------- screens ---------- */
  function button(x, y, w, h, label, action, primary) {
    G.buttons.push({ x, y, w, h, action });
    const hover = G.mouse.x * W / 2 + W / 2 >= x && G.mouse.x * W / 2 + W / 2 <= x + w &&
      G.mouse.y * H / 2 + H / 2 >= y && G.mouse.y * H / 2 + H / 2 <= y + h;
    ctx.fillStyle = primary ? (hover ? '#e05240' : '#c23b2e') : (hover ? 'rgba(30,70,105,0.95)' : 'rgba(13,42,66,0.92)');
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, 12); else ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.strokeStyle = '#ffd97a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    ctx.font = 'bold ' + Math.min(19, (w - 18) / Math.max(8, label.length * 0.62)) + 'px Trebuchet MS, sans-serif';
    ctx.fillText(label, x + w / 2, y + h / 2 + 7);
  }
  function drawTitle() {
    G.buttons = [];
    const shadeGrad = ctx.createLinearGradient(0, 0, W * 0.62, 0);
    shadeGrad.addColorStop(0, 'rgba(7,24,40,0.82)');
    shadeGrad.addColorStop(1, 'rgba(7,24,40,0)');
    ctx.fillStyle = shadeGrad; ctx.fillRect(0, 0, W * 0.66, H);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffc94d'; ctx.font = 'bold 21px Trebuchet MS, sans-serif';
    ctx.fillText('✉  THE ISLAND MAIL MUST GET THROUGH', 54, 78);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 ' + Math.min(96, W * 0.075) + 'px Trebuchet MS, sans-serif';
    ctx.fillText('SKYPOST', 50, 158);
    ctx.fillStyle = '#ffd97a';
    ctx.fillText('ARCHIPELAGO', 50, 158 + Math.min(96, W * 0.075));
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.font = '20px Trebuchet MS, sans-serif';
    const lines = [
      'Thread every glowing parcel ring over the islands,',
      'mind the crosswind and the fuel gauge, then grease',
      'the landing on the destination strip.',
    ];
    lines.forEach((line, i) => ctx.fillText(line, 54, 300 + i * 29));
    ctx.font = '16.5px Trebuchet MS, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const controls = [
      '↑ ↓  pitch      ← →  bank & turn      Shift / Ctrl  throttle',
      'Mouse steers · wheel = throttle · F flaps · Space brake',
      'C cockpit view · A autopilot assist · P pause · M sound',
    ];
    controls.forEach((line, i) => ctx.fillText(line, 54, 412 + i * 26));
    // Route cards.
    const cardW = Math.min(300, (W - 140) / 3), cardY = H - 196;
    L.ROUTES.forEach((route, i) => {
      const x = 54 + i * (cardW + 18);
      const selected = i === G.routeIndex;
      ctx.fillStyle = selected ? 'rgba(255,201,77,0.96)' : 'rgba(10,34,54,0.88)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, cardY, cardW, 128, 14); else ctx.rect(x, cardY, cardW, 128);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffffff' : 'rgba(255,217,122,0.6)';
      ctx.lineWidth = selected ? 3.5 : 1.6; ctx.stroke();
      ctx.fillStyle = selected ? '#7a2c14' : '#ffd97a';
      ctx.font = 'bold 14px Trebuchet MS, sans-serif';
      ctx.fillText('ROUTE ' + (i + 1) + '  ·  ' + route.rings + ' RINGS' + (route.rain ? '  ·  RAIN' : ''), x + 18, cardY + 30);
      ctx.fillStyle = selected ? '#26303c' : '#ffffff';
      ctx.font = 'bold 23px Trebuchet MS, sans-serif';
      ctx.fillText(route.name, x + 18, cardY + 62);
      ctx.font = '15px Trebuchet MS, sans-serif';
      ctx.fillStyle = selected ? '#4a3a20' : 'rgba(255,255,255,0.85)';
      wrapText(route.blurb, x + 18, cardY + 88, cardW - 34, 20);
      G.buttons.push({ x, y: cardY, w: cardW, h: 128,
        action: () => { G.routeIndex = i; startRoute(i, G.seed + i * 101); } });
    });
    button(54, H - 56, 348, 44, '▶  FLY — ' + L.ROUTES[G.routeIndex].name.toUpperCase(),
      () => startRoute(G.routeIndex, G.seed + G.routeIndex * 101), true);
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = '15px Trebuchet MS, sans-serif';
    ctx.fillText('or press 1 · 2 · 3', 436, H - 28);
  }
  function wrapText(text, x, y, maxWidth, lineHeight) {
    const words = text.split(' ');
    let line = '', yy = y;
    for (const word of words) {
      const test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, yy); line = word; yy += lineHeight;
      } else line = test;
    }
    if (line) ctx.fillText(line, x, yy);
  }
  function drawPause() {
    G.buttons = [];
    ctx.fillStyle = 'rgba(7,24,40,0.62)'; ctx.fillRect(0, 0, W, H);
    const w = 460, h = 380, x = W / 2 - w / 2, y = H / 2 - h / 2;
    panel(x, y, w, h, 0.94);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd97a'; ctx.font = '900 44px Trebuchet MS, sans-serif';
    ctx.fillText('PAUSED', W / 2, y + 70);
    ctx.fillStyle = '#ffffff'; ctx.font = '17px Trebuchet MS, sans-serif';
    ['↑ ↓ pitch · ← → bank · Shift/Ctrl throttle',
     'Mouse steers · wheel throttle · F flaps · Space brake',
     'C cockpit · A autopilot assist · M sound'].forEach((line, i) =>
      ctx.fillText(line, W / 2, y + 116 + i * 28));
    button(x + 70, y + 216, w - 140, 48, '▶  KEEP FLYING', () => { G.screen = 'flying'; }, true);
    button(x + 70, y + 276, (w - 156) / 2, 44, '↻ RESTART', () => startRoute(G.routeIndex, G.seed), false);
    button(x + 86 + (w - 156) / 2, y + 276, (w - 156) / 2, 44, 'TITLE', () => startDemo(), false);
  }
  function drawResults() {
    G.buttons = [];
    const f = G.flight, m = G.mission, result = G.result;
    ctx.fillStyle = 'rgba(7,24,40,0.45)'; ctx.fillRect(0, 0, W, H);
    const w = 560, h = 206 + result.lines.length * 40 + 92;
    const x = W / 2 - w / 2, y = Math.max(28, H / 2 - h / 2);
    panel(x, y, w, h, 0.95);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffc94d'; ctx.font = 'bold 17px Trebuchet MS, sans-serif';
    ctx.fillText('✉  PARCEL DELIVERED — ' + m.route.name.toUpperCase(), W / 2, y + 42);
    ctx.fillStyle = '#ffffff'; ctx.font = '900 40px Trebuchet MS, sans-serif';
    ctx.fillText(f.landing && f.landing.grade === 'S' ? 'GREASED IT!' :
      f.landing && f.landing.onStrip ? 'SAFE LANDING' : 'DOWN IN ONE PIECE', W / 2, y + 92);
    // Stars.
    for (let i = 0; i < 3; i++) {
      const sx = W / 2 + (i - 1) * 74, sy = y + 138;
      ctx.save(); ctx.translate(sx, sy);
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + k * Math.PI / 5;
        const r = k % 2 ? 13 : 30;
        k ? ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r) : ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fillStyle = i < result.stars ? '#ffc94d' : 'rgba(255,255,255,0.22)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,217,122,0.8)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }
    if (f.landing) {
      ctx.beginPath(); ctx.arc(x + w - 56, y + 66, 35, 0, Math.PI * 2);
      ctx.fillStyle = f.landing.grade === 'S' ? '#ffc94d' : '#2f7038'; ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = '900 38px Trebuchet MS, sans-serif';
      ctx.fillText(f.landing.grade, x + w - 56, y + 81);
      ctx.font = 'bold 12px Trebuchet MS, sans-serif';
      ctx.fillText('LANDING', x + w - 56, y + 118);
    }
    let ly = y + 196;
    ctx.font = '18px Trebuchet MS, sans-serif';
    for (const line of result.lines) {
      ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff';
      ctx.fillText(line.name, x + 48, ly);
      ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.font = '14.5px Trebuchet MS, sans-serif';
      ctx.fillText(line.detail, x + 48, ly + 19);
      ctx.font = '18px Trebuchet MS, sans-serif';
      ctx.textAlign = 'right'; ctx.fillStyle = '#ffd97a';
      ctx.font = 'bold 20px "Courier New", monospace';
      ctx.fillText(String(line.points), x + w - 48, ly + 6);
      ctx.font = '18px Trebuchet MS, sans-serif';
      ly += 40;
    }
    ctx.strokeStyle = 'rgba(255,217,122,0.6)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x + 48, ly - 12); ctx.lineTo(x + w - 48, ly - 12); ctx.stroke();
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff';
    ctx.font = '900 27px Trebuchet MS, sans-serif';
    ctx.fillText('TOTAL', x + 48, ly + 24);
    ctx.textAlign = 'right'; ctx.fillStyle = '#ffc94d';
    ctx.font = '900 34px "Courier New", monospace';
    ctx.fillText(String(result.total), x + w - 48, ly + 26);
    const bw = (w - 128) / 3;
    button(x + 40, y + h - 68, bw, 46, '↻ FLY AGAIN', () => startRoute(G.routeIndex, G.seed + 777), true);
    button(x + 56 + bw, y + h - 68, bw, 46, 'NEXT ROUTE →', () => startRoute((G.routeIndex + 1) % 3, G.seed + 313), false);
    button(x + 72 + bw * 2, y + h - 68, bw, 46, 'TITLE', () => startDemo(), false);
  }
  function drawCrashed() {
    G.buttons = [];
    ctx.fillStyle = 'rgba(40,10,8,0.5)'; ctx.fillRect(0, 0, W, H);
    const w = 540, h = 340, x = W / 2 - w / 2, y = H / 2 - h / 2;
    panel(x, y, w, h, 0.95);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff8a7a'; ctx.font = 'bold 17px Trebuchet MS, sans-serif';
    ctx.fillText(G.flight.state === 'ditched' ? '✉  PARCEL OVERBOARD' : '✉  DELIVERY INTERRUPTED', W / 2, y + 48);
    ctx.fillStyle = '#ffffff'; ctx.font = '900 48px Trebuchet MS, sans-serif';
    ctx.fillText(G.flight.state === 'ditched' ? 'DITCHED!' : 'CRASHED', W / 2, y + 104);
    ctx.font = '19px Trebuchet MS, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.textAlign = 'left';
    wrapText(G.crashReason, W / 2 - 220, y + 148, 440, 27);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd97a'; ctx.font = 'bold 20px Trebuchet MS, sans-serif';
    ctx.fillText('Rings threaded: ' + G.flight.ringsHit + ' / ' + G.mission.rings.length +
      '   ·   Score so far: ' + (G.result ? G.result.total : 0), W / 2, y + 226);
    button(x + 60, y + h - 76, 196, 48, '↻ TRY AGAIN', () => startRoute(G.routeIndex, G.seed + 777), true);
    button(x + w - 256, y + h - 76, 196, 48, 'TITLE', () => startDemo(), false);
  }

  /* ---------- simulation step + events ---------- */
  function handleEvents(events) {
    const f = G.flight, m = G.mission;
    for (const ev of events) {
      if (ev.type === 'ring') {
        const ring = m.rings[ev.index];
        spawnParticles(ring.x, ring.alt, ring.z, 42, '#ffc94d', 13, 1.15, 2.2, 3);
        spawnParticles(ring.x, ring.alt, ring.z, 22, '#ffffff', 9, 0.9, 1.7, 2);
        AudioBox.ring(ev.quality);
        toast(ev.quality > 0.72 ? '★ Dead centre! +' + (ev.points + 150) :
          'Ring ' + (ev.index + 1) + ' threaded  +' + ev.points, 2.0);
        if (f.ringIndex >= m.rings.length) {
          setTimeout(() => toast('All rings done — land on the island strip ahead', 3.2), 2100);
        }
      } else if (ev.type === 'ring-near-miss') {
        toast('So close — clip the ring to score it', 1.8);
      } else if (ev.type === 'ring-skipped') {
        toast('Ring ' + (ev.index + 1) + ' missed — the mail still goes on', 2.2);
      } else if (ev.type === 'touchdown') {
        G.shake = 1.6; AudioBox.thud();
        spawnParticles(f.x, f.y - 1, f.z, 26, 'rgba(220,215,200,0.9)', 7, 1.1, 2.4, 2.5);
        toast('Touchdown! Grade ' + ev.grade + ' — brake with Space', 2.6);
      } else if (ev.type === 'rough-touchdown') {
        G.shake = 3; AudioBox.thud();
        spawnParticles(f.x, f.y - 1, f.z, 34, 'rgba(190,170,130,0.95)', 9, 1.3, 2.8, 3);
        toast('Rough off-strip landing — hull damaged', 2.8);
      } else if (ev.type === 'overrun') {
        toast('Off the strip! Hull damaged', 2.0);
      } else if (ev.type === 'stopped') {
        G.result = L.scoreFlight(m, f);
        G.screen = 'results';
        AudioBox.fanfare();
        spawnParticles(f.x, f.y + 6, f.z, 70, '#ffc94d', 11, 1.7, 2.2, 7);
        spawnParticles(f.x, f.y + 6, f.z, 40, '#3ee06f', 9, 1.5, 2.0, 6);
      } else if (ev.type === 'crashed' || ev.type === 'ditched') {
        G.shake = 6;
        AudioBox.crash();
        spawnParticles(f.x, f.y + 2, f.z, 60, ev.type === 'ditched' ? '#bfe6f5' : '#ff8a5a', 12, 1.6, 2.8, 6);
        spawnParticles(f.x, f.y + 2, f.z, 34, 'rgba(52,52,58,0.9)', 7, 2.2, 3.4, 5);
        G.crashReason = ev.type === 'ditched'
          ? 'The little plane settled into the sea. Approach higher, slower, and flare over the threshold.'
          : ev.sink > 7.5 ? 'You arrived at ' + ev.sink.toFixed(1) + ' m/s of sink — flare gently and touch down near 55 knots.'
          : ev.speed > 58 ? 'Too fast at touchdown. Throttle back, use flaps (F), and aim for the white marks.'
          : 'The airframe gave up. Watch the hull gauge and keep the wings level near the ground.';
        G.result = L.scoreFlight(m, f);
        setTimeout(() => { if (G.screen === 'flying') G.screen = 'crashed'; }, 900);
      }
    }
  }
  function update(dt) {
    G.time += dt;
    const f = G.flight;
    if (G.screen === 'flying' || G.demo) {
      const input = (G.demo || G.assist) ? L.autopilot(G.mission, f) : readInput();
      const steps = Math.max(1, Math.round(dt / (1 / 60)));
      const sub = dt / steps;
      for (let i = 0; i < steps; i++) {
        handleEvents(L.stepFlight(G.mission, f, input, sub));
      }
      if (G.demo && (f.state === 'landed' || f.state === 'crashed' || f.time > 150)) {
        G.seed += 17;
        startDemo();
      }
      AudioBox.update(f);
    }
  }
  function render(dt) {
    updateCamera(dt);
    drawSky();
    drawClouds();
    drawTerrain();
    drawStrip();
    drawRings();
    drawBirds(dt);
    drawPlaneShadow();
    drawParticles(dt);
    if (G.camera === 'cockpit' && !G.demo && G.screen !== 'title') {
      drawCockpit();
    } else {
      drawAircraft();
    }
    if (G.screen === 'title') drawTitle();
    else if (G.screen === 'flying' || G.screen === 'paused') {
      drawHUD();
      if (G.screen === 'paused') drawPause();
    } else if (G.screen === 'results') { drawResults(); }
    else if (G.screen === 'crashed') drawCrashed();
  }
  let last = performance.now();
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0.001, 0.05);
    last = now;
    if (G.screen !== 'paused') update(dt);
    else G.time += dt * 0.15;
    render(dt);
    if (!G.scene) requestAnimationFrame(frame);
  }

  /* ---------- deterministic screenshot scenes (?scene=...) ----------
     The same renderer, staged at photogenic moments: used to produce the
     entry screenshots from the real game. No effect in normal play. */
  function stageScene() {
    const seed = Number(params.get('seed') || 424242);
    const route = Number(params.get('route') || 0);
    G.seed = seed;
    if (G.scene === 'title') {
      startDemo();
      // Fly the demo forward so the title sits over islands and a ring.
      for (let i = 0; i < 60 * 14; i++) L.stepFlight(G.mission, G.flight, L.autopilot(G.mission, G.flight), 1 / 60);
      G.time = 14;
      return;
    }
    startRoute(route, seed);
    const m = G.mission, f = G.flight;
    if (G.scene === 'flight') {
      // Mid-route: two rings done, banking toward the next over the coast.
      let guard = 0;
      while (f.ringIndex < 2 && guard++ < 60 * 240) {
        L.stepFlight(m, f, L.autopilot(m, f), 1 / 60);
      }
      let guard2 = 0;
      while (L.dist2d(f.x, f.z, m.rings[f.ringIndex].x, m.rings[f.ringIndex].z) > 430 && guard2++ < 60 * 60) {
        L.stepFlight(m, f, L.autopilot(m, f), 1 / 60);
      }
      G.time = f.time;
      toast('★ Dead centre! +732', 99);
    } else if (G.scene === 'cockpit') {
      // Final approach in the cockpit: all rings done, strip ahead.
      let guard = 0;
      while (f.ringIndex < m.rings.length && guard++ < 60 * 400) {
        L.stepFlight(m, f, L.autopilot(m, f), 1 / 60);
      }
      guard = 0;
      while (L.dist2d(f.x, f.z, m.strip.x, m.strip.z) > 620 && guard++ < 60 * 200) {
        L.stepFlight(m, f, L.autopilot(m, f), 1 / 60);
      }
      G.camera = 'cockpit';
      G.time = f.time;
      toast('Final approach — two whites, two reds', 99);
    } else if (G.scene === 'results') {
      let guard = 0;
      while (f.state === 'flying' || f.state === 'rolling') {
        handleEvents(L.stepFlight(m, f, L.autopilot(m, f), 1 / 60));
        if (guard++ > 60 * 500) break;
      }
      G.time = f.time;
      if (G.screen !== 'results') { G.result = L.scoreFlight(m, f); G.screen = 'results'; }
      G.camera = 'chase';
      // Park the camera view on the strip with the plane in frame.
      G.camHeading = f.heading;
    }
    G.camHeading = f.heading;
    G.camPitch = f.pitch * 0.55;
  }

  /* ---------- boot ---------- */
  if (G.scene) {
    stageScene();
    // A few warm-up frames so particles, clouds and camera settle.
    for (let i = 0; i < 4; i++) render(1 / 60);
    document.title = 'Skypost Archipelago — ' + G.scene;
  } else {
    startDemo();
    requestAnimationFrame(frame);
  }
})();
