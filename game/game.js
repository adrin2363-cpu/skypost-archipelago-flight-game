import { ROUTES, makeMission, step, land, rng } from './flight.js';

const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d');
const hint = document.querySelector('#hint');
const state = { width: 1280, height: 800, dpr: 1, scene: 'title', route: 1, mission: null,
  view: 'chase', keys: {}, last: 0, clock: 0, audio: null, muted: false, seed: 91273 };
let W = state.width, H = state.height;

function resize() {
  state.dpr = Math.min(devicePixelRatio || 1, 2);
  state.width = innerWidth;
  state.height = innerHeight;
  W = state.width;
  H = state.height;
  canvas.width = state.width * state.dpr;
  canvas.height = state.height * state.dpr;
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

const cloudRand = rng(state.seed);
const clouds = Array.from({ length: 9 }, () => ({ x: cloudRand() * 1800 - 250, y: 166 + cloudRand() * 81,
  scale: cloudRand() * .35 + .5, alpha: cloudRand() * .13 + .2, puffs: 5 + Math.floor(cloudRand() * 4) }));
const islandSeeds = Array.from({ length: 18 }, (_, i) => i * 29 + 17);

function sound(frequency = 440, duration = .12, type = 'sine', gain = .035) {
  if (state.muted) return;
  try {
    state.audio ||= new AudioContext();
    const oscillator = state.audio.createOscillator();
    const volume = state.audio.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    volume.gain.setValueAtTime(gain, state.audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(.0001, state.audio.currentTime + duration);
    oscillator.connect(volume);
    volume.connect(state.audio.destination);
    oscillator.start();
    oscillator.stop(state.audio.currentTime + duration);
  } catch { /* Browser audio may be unavailable until a gesture. */ }
}

function text(value, x, y, size = 14, color = '#fff', align = 'left', weight = 600, spacing = 0) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = align;
  ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(value, x, y);
  ctx.letterSpacing = '0px';
}

function panel(x, y, width, height, radius = 7) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = '#081a29cc';
  ctx.fill();
  ctx.strokeStyle = '#d7eeea55';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function sky(route) {
  const g = ctx.createLinearGradient(0, 0, 0, H * .64);
  g.addColorStop(0, route.sky[0]);
  g.addColorStop(.58, route.sky[1]);
  g.addColorStop(1, route.sky[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const sunX = W * .77, sunY = H * .2;
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 250);
  glow.addColorStop(0, '#fff5cfaa');
  glow.addColorStop(.18, '#ffda9655');
  glow.addColorStop(1, '#ffbd6800');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 250, sunY - 250, 500, 500);
  ctx.beginPath();
  ctx.arc(sunX, sunY, 39, 0, Math.PI * 2);
  ctx.fillStyle = '#fff1ce';
  ctx.shadowColor = '#ffe0a0';
  ctx.shadowBlur = 35;
  ctx.fill();
  ctx.shadowBlur = 0;

  for (const cloud of clouds) {
    const x = (cloud.x + state.clock * (7 + cloud.scale * 8)) % (W + 420) - 180;
    const y = cloud.y + Math.sin(state.clock * .11 + cloud.x) * 2;
    const s = cloud.scale;
    ctx.globalAlpha = cloud.alpha;
    // Small, flat evening cloud banks sit below the clear upper sunset sky.
    ctx.fillStyle = '#98788a';
    ctx.beginPath();
    ctx.ellipse(x + 43 * s, y + 5 * s, 66 * s, 10 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < cloud.puffs; i++) {
      const px = x + i * 16 * s;
      const py = y + (i % 3 === 1 ? -4 : i % 3 === 2 ? -2 : 1) * s;
      const rx = (13 + (i % 3) * 2) * s;
      const ry = (10 + (i % 2) * 2) * s;
      ctx.fillStyle = i % 3 === 2 ? '#d8a8a5' : '#efc0a9';
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function sea(route) {
  const horizon = H * .47;
  const water = ctx.createLinearGradient(0, horizon, 0, H);
  water.addColorStop(0, '#3d7e88');
  water.addColorStop(.2, '#206779');
  water.addColorStop(1, '#0e304b');
  ctx.fillStyle = water;
  ctx.fillRect(0, horizon, W, H - horizon);

  // Soft atmospheric veil dissolves the horizon instead of leaving a hard stripe.
  const haze = ctx.createLinearGradient(0, horizon - 35, 0, horizon + 74);
  haze.addColorStop(0, '#ffe1c000');
  haze.addColorStop(.5, route.hue === 2 ? '#c0cbda55' : '#ffe2c066');
  haze.addColorStop(1, '#b6d9d500');
  ctx.fillStyle = haze;
  ctx.fillRect(0, horizon - 35, W, 110);

  const sunCenter = W * .77;
  const glitter = route.hue === 0 ? '#ffe9ad' : '#ffd694';
  for (let i = 0; i < 150; i++) {
    const depth = i / 150;
    const y = horizon + 20 + depth * depth * H * .53;
    const spread = 12 + depth * 180;
    const x = sunCenter + Math.sin(i * 13.7 + state.clock * .13) * spread;
    ctx.globalAlpha = .1 + depth * .46;
    ctx.fillStyle = i % 3 ? '#a7e0d9' : glitter;
    ctx.fillRect(x, y, 2 + depth * 17, depth > .7 ? 2 : 1);
  }
  ctx.globalAlpha = 1;

  // Near-camera wavelets grow denser and longer with perspective.
  for (let row = 0; row < 17; row++) {
    const depth = row / 16;
    const y = horizon + 55 + depth * depth * (H - horizon - 60);
    const count = 12 + row * 2;
    for (let i = 0; i < count; i++) {
      const x = (i * (W / count) + (row * 37) + Math.sin(state.clock + i) * 15) % W;
      ctx.globalAlpha = .12 + depth * .19;
      ctx.strokeStyle = row % 4 === 0 ? '#b9e4d7' : '#73b5bc';
      ctx.lineWidth = 1 + depth;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 8 + depth * 13, y - 2, x + 17 + depth * 21, y);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function island(x, y, rx, ry, seed, large = false) {
  const route = state.mission?.route || ROUTES[state.route];
  const rand = rng(seed * 918 + 81);
  const coast = [];
  for (let i = 0; i < 96; i++) {
    const angle = i / 96 * Math.PI * 2;
    const noise = 1 + Math.sin(angle * 3 + seed) * .115 + Math.cos(angle * 5 + seed * 2) * .07
      + Math.sin(angle * 9 + seed * .4) * .035;
    coast.push([Math.cos(angle) * rx * noise, Math.sin(angle) * ry * noise]);
  }
  const path = points => {
    ctx.beginPath();
    points.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
    ctx.closePath();
  };
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(seed) * .18);
  path(coast);
  ctx.fillStyle = '#092634';
  ctx.shadowColor = '#071824';
  ctx.shadowBlur = 27;
  ctx.shadowOffsetY = 17;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Broken white surf around an irregular sand shelf.
  path(coast.map(([px, py]) => [px * .94, py * .91]));
  ctx.fillStyle = '#e8f1d6';
  ctx.fill();
  path(coast.map(([px, py]) => [px * .91, py * .84]));
  ctx.fillStyle = route.hue === 2 ? '#c5a68d' : route.hue === 0 ? '#f4d59d' : '#efd09a';
  ctx.fill();
  path(coast.map(([px, py]) => [px * .8, py * .72]));
  const ground = ctx.createLinearGradient(-rx, -ry, rx, ry);
  ground.addColorStop(0, route.hue === 2 ? '#607a78' : '#789779');
  ground.addColorStop(.43, route.hue === 0 ? '#648b6b' : '#456f62');
  ground.addColorStop(1, '#193a42');
  ctx.fillStyle = ground;
  ctx.fill();

  if (large) {
    // Three angular ridges catch the late sun on one face and hold blue shadow on the other.
    ctx.fillStyle = '#203f47';
    ctx.beginPath();
    ctx.moveTo(-rx * .58, -ry * .04); ctx.lineTo(-rx * .39, -ry * .55);
    ctx.lineTo(-rx * .17, -ry * .22); ctx.lineTo(rx * .08, -ry * .69);
    ctx.lineTo(rx * .2, -ry * .25); ctx.lineTo(rx * .49, -ry * .43);
    ctx.lineTo(rx * .35, -ry * .01); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#739078';
    ctx.beginPath();
    ctx.moveTo(-rx * .39, -ry * .55); ctx.lineTo(-rx * .17, -ry * .22);
    ctx.lineTo(rx * .08, -ry * .69); ctx.lineTo(rx * .04, -ry * .24);
    ctx.lineTo(-rx * .12, -ry * .1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d9d6c1';
    ctx.beginPath();
    ctx.moveTo(rx * .08, -ry * .69); ctx.lineTo(rx * .2, -ry * .25);
    ctx.lineTo(rx * .49, -ry * .43); ctx.lineTo(rx * .35, -ry * .01); ctx.closePath(); ctx.fill();
  }

  // Clusters contain both tree crowns and visible trunks; rocks break up the canopy.
  const count = large ? 35 : 15;
  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = Math.sqrt(rand()) * .64;
    const tx = Math.cos(angle) * rx * radius;
    const ty = Math.sin(angle) * ry * radius;
    const size = (large ? 3 : 2) + rand() * (large ? 4 : 2);
    ctx.fillStyle = '#776044';
    ctx.fillRect(tx - 1, ty, 2, size + 5);
    ctx.fillStyle = ['#284b43', '#6b865f', '#314d4e', '#8da071'][i % 4];
    ctx.beginPath(); ctx.arc(tx, ty, size, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(tx - 1, ty - 2, size * .48, 0, Math.PI * 2);
    ctx.fillStyle = '#c6c997aa'; ctx.fill();
  }

  if (large) {
    // Small settlement and an apron beside the postal runway.
    ctx.fillStyle = '#b49b73';
    ctx.fillRect(-rx * .33, ry * .28, 29, 16);
    ctx.fillStyle = '#ddd0b2';
    ctx.beginPath(); ctx.moveTo(-rx * .35, ry * .28); ctx.lineTo(-rx * .3, ry * .2);
    ctx.lineTo(-rx * .25, ry * .28); ctx.fill();
    ctx.fillStyle = '#d4c49d';
    ctx.fillRect(-rx * .22, ry * .32, 18, 11);
  }
  ctx.restore();
}

function lighthouse(x, y, scale = 1) {
  const storm = state.mission?.route.hue === 2;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#f0e8d8';
  ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(-5, -60); ctx.lineTo(5, -60); ctx.lineTo(9, 0); ctx.fill();
  ctx.fillStyle = '#bc5e54';
  for (let yy = -48; yy < -8; yy += 17) ctx.fillRect(-7, yy, 14, 6);
  ctx.fillStyle = '#273d4b'; ctx.fillRect(-12, -65, 24, 7);
  ctx.beginPath(); ctx.moveTo(-8, -65); ctx.lineTo(0, -74); ctx.lineTo(8, -65); ctx.fill();
  ctx.fillStyle = '#ffe49b'; ctx.shadowColor = '#ffe49b'; ctx.shadowBlur = 13; ctx.fillRect(-3, -58, 6, 5); ctx.shadowBlur = 0;
  if (storm) {
    ctx.save(); ctx.translate(0, -60); ctx.rotate(-.55 + Math.sin(state.clock * .6) * .2);
    const beam = ctx.createLinearGradient(0, 0, 0, 275);
    beam.addColorStop(0, '#fff0bd99'); beam.addColorStop(1, '#fff0bd00');
    ctx.fillStyle = beam; ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(-55, 275); ctx.lineTo(74, 275); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function terrain() {
  const route = state.mission?.route || ROUTES[state.route];
  sky(route);
  sea(route);
  const progress = state.mission?.z || 0;
  // Distant low silhouettes sit inside the haze, ahead of nearer islands.
  for (let i = 0; i < 5; i++) {
    const x = ((i * 290 - progress * .12 + W * 2) % (W + 500)) - 180;
    island(x, H * .49 + (i % 2) * 11, 160, 24, islandSeeds[i], false);
  }
  for (let i = 0; i < 7; i++) {
    const x = ((i * 235 - progress * .3 + W * 2) % (W + 440)) - 180;
    island(x, H * .59 + (i % 3) * 47, 105 + (i % 3) * 15, 35 + (i % 3) * 7, islandSeeds[i + 5]);
  }
  island(W * .67, H * .75, 370, 145, 47, true);
  island(W * .14, H * .7, 172, 69, 92);
  lighthouse(W * .67 + 178, H * .7, .9);

  if (route.rain) {
    ctx.strokeStyle = '#c7dfed62'; ctx.lineWidth = 1;
    for (let i = 0; i < 150; i++) {
      const x = (i * 71 + state.clock * 125) % W;
      const y = (i * 103 + state.clock * 210) % (H * .68);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 13); ctx.stroke();
    }
  }
}

function parcelPlane(x, y, scale = 1, bank = 0, hero = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bank * .23);
  ctx.scale(scale, scale);
  const span = hero ? 190 : 132;
  ctx.shadowColor = '#061824aa'; ctx.shadowBlur = hero ? 24 : 14; ctx.shadowOffsetY = 14;
  // Far wing lies behind the fuselage. The swept tips sit higher in frame than the roots.
  const farWing = ctx.createLinearGradient(0, -42, 0, 36);
  farWing.addColorStop(0, '#7f302f'); farWing.addColorStop(.48, '#cf4b3d'); farWing.addColorStop(1, '#8c302f');
  ctx.fillStyle = farWing;
  ctx.beginPath();
  ctx.moveTo(-30, -25); ctx.lineTo(-span, -57); ctx.lineTo(-span + 22, -35);
  ctx.lineTo(-38, 18); ctx.lineTo(35, 18); ctx.lineTo(span - 22, -35);
  ctx.lineTo(span, -57); ctx.lineTo(30, -25); ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  // Lit top faces, darker lower faces, and shallow dihedral at both tips.
  ctx.fillStyle = '#ee7055';
  ctx.beginPath();
  ctx.moveTo(-span + 13, -49); ctx.lineTo(-43, -4); ctx.lineTo(-25, 16);
  ctx.lineTo(25, 16); ctx.lineTo(43, -4); ctx.lineTo(span - 13, -49);
  ctx.lineTo(span - 25, -56); ctx.lineTo(29, -21); ctx.lineTo(-29, -21); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#a73834';
  ctx.beginPath(); ctx.moveTo(-span + 22, -35); ctx.lineTo(-43, 1); ctx.lineTo(-31, 8);
  ctx.lineTo(-span + 8, -39); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(span - 22, -35); ctx.lineTo(43, 1); ctx.lineTo(31, 8);
  ctx.lineTo(span - 8, -39); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#f7d9ad'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-span + 38, -41); ctx.lineTo(-44, -5); ctx.moveTo(span - 38, -41); ctx.lineTo(44, -5); ctx.stroke();

  // Tailplane nearest the viewer; its warm cream panels frame the striped red fin.
  const tailplane = ctx.createLinearGradient(0, 49, 0, 91);
  tailplane.addColorStop(0, '#f1e7d0'); tailplane.addColorStop(1, '#978878');
  ctx.fillStyle = tailplane;
  ctx.beginPath(); ctx.moveTo(-20, 55); ctx.lineTo(-92, 39); ctx.lineTo(-101, 57);
  ctx.lineTo(-31, 78); ctx.lineTo(31, 78); ctx.lineTo(101, 57); ctx.lineTo(92, 39); ctx.lineTo(20, 55); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#b83d34';
  ctx.beginPath(); ctx.moveTo(-95, 52); ctx.lineTo(-40, 66); ctx.lineTo(-42, 73); ctx.lineTo(-99, 59); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(95, 52); ctx.lineTo(40, 66); ctx.lineTo(42, 73); ctx.lineTo(99, 59); ctx.closePath(); ctx.fill();

  // Tapered red rear fuselage with cream mail stripes and shadowed side faces.
  const fuselage = ctx.createLinearGradient(-40, 0, 38, 0);
  fuselage.addColorStop(0, '#832e30'); fuselage.addColorStop(.25, '#c33c35');
  fuselage.addColorStop(.56, '#ed5b43'); fuselage.addColorStop(1, '#a33432');
  ctx.fillStyle = '#172c35';
  ctx.beginPath(); ctx.moveTo(-12, -96); ctx.lineTo(13, -96); ctx.lineTo(27, -34);
  ctx.lineTo(34, 35); ctx.lineTo(22, 93); ctx.lineTo(0, 105); ctx.lineTo(-22, 93);
  ctx.lineTo(-34, 35); ctx.lineTo(-27, -34); ctx.closePath(); ctx.fill();
  ctx.fillStyle = fuselage;
  ctx.beginPath(); ctx.moveTo(-10, -99); ctx.lineTo(10, -99); ctx.lineTo(24, -35);
  ctx.lineTo(29, 35); ctx.lineTo(19, 87); ctx.lineTo(0, 98); ctx.lineTo(-19, 87);
  ctx.lineTo(-29, 35); ctx.lineTo(-24, -35); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f1e9d6';
  ctx.beginPath(); ctx.moveTo(-13, -57); ctx.lineTo(-7, -62); ctx.lineTo(-15, 76);
  ctx.lineTo(-21, 80); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(13, -57); ctx.lineTo(7, -62); ctx.lineTo(15, 76);
  ctx.lineTo(21, 80); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8f302f';
  ctx.beginPath(); ctx.moveTo(-28, 41); ctx.lineTo(-19, 45); ctx.lineTo(-13, 78);
  ctx.lineTo(-20, 83); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(28, 41); ctx.lineTo(19, 45); ctx.lineTo(13, 78);
  ctx.lineTo(20, 83); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d94a3d';
  ctx.beginPath(); ctx.moveTo(-11, 78); ctx.lineTo(-7, 42); ctx.lineTo(-3, 28);
  ctx.lineTo(3, 28); ctx.lineTo(8, 42); ctx.lineTo(11, 78); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f1e9d6';
  ctx.beginPath(); ctx.moveTo(-8, 54); ctx.lineTo(-5, 48); ctx.lineTo(6, 48);
  ctx.lineTo(8, 54); ctx.closePath(); ctx.fill();

  // The canopy and engine are visibly smaller because they recede away from camera.
  ctx.fillStyle = '#112a37';
  ctx.beginPath(); ctx.ellipse(0, -47, 17, 29, 0, 0, Math.PI * 2); ctx.fill();
  const glass = ctx.createLinearGradient(-12, -72, 14, -26);
  glass.addColorStop(0, '#e2fff0'); glass.addColorStop(.3, '#7dcbd0'); glass.addColorStop(1, '#16485a');
  ctx.fillStyle = glass;
  ctx.beginPath(); ctx.ellipse(0, -48, 12, 23, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#e3fff2'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-7, -61); ctx.quadraticCurveTo(1, -73, 8, -58); ctx.stroke();
  ctx.strokeStyle = '#f4c17e'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-25, 15); ctx.lineTo(-17, 44); ctx.moveTo(25, 15); ctx.lineTo(17, 44); ctx.stroke();

  // Small propeller blur at the far nose.
  ctx.fillStyle = '#eaf8ef44';
  ctx.beginPath(); ctx.ellipse(0, -104, 9, 21, .2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#eff4decc'; ctx.lineWidth = 2.5;
  const spin = state.clock * 34;
  ctx.beginPath(); ctx.moveTo(Math.cos(spin) * 18, -104 + Math.sin(spin) * 18);
  ctx.lineTo(-Math.cos(spin) * 18, -104 - Math.sin(spin) * 18); ctx.stroke();
  ctx.restore();
}

function gate(x, y, scale, active = true) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  ctx.shadowColor = '#8cf8ee'; ctx.shadowBlur = 30;
  ctx.strokeStyle = active ? '#a9fff1' : '#eed8aa'; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.ellipse(0, 0, 55, 74, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.shadowBlur = 0; ctx.strokeStyle = '#f6fff2'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, 0, 45, 63, 0, 0, Math.PI * 2); ctx.stroke();
  const pillar = ctx.createLinearGradient(0, 60, 0, 250);
  pillar.addColorStop(0, '#bdfff333'); pillar.addColorStop(1, '#bdfff300');
  ctx.fillStyle = pillar; ctx.beginPath(); ctx.moveTo(-8, 61); ctx.lineTo(8, 61); ctx.lineTo(55, 250); ctx.lineTo(-55, 250); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function minimap() {
  const x = W - 153, y = H - 162;
  panel(x, y, 130, 136, 7);
  text('ARCHIPELAGO', x + 12, y + 20, 9, '#c5dddd', 'left', 700, 1);
  ctx.save(); ctx.beginPath(); ctx.rect(x + 8, y + 27, 114, 83); ctx.clip();
  ctx.strokeStyle = '#84babc88'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x + 57, y + 31); ctx.lineTo(x + 72, y + 107); ctx.stroke();
  const islands = [[24, 41, 9, 5], [85, 48, 12, 6], [40, 70, 11, 6], [83, 82, 16, 7], [51, 101, 10, 5], [101, 105, 8, 5]];
  for (const [ix, iy, rx, ry] of islands) {
    ctx.fillStyle = '#718f75'; ctx.beginPath(); ctx.ellipse(x + ix, y + iy, rx, ry, -.2, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 5; i++) {
    const px = x + 57 + Math.sin((i + 1) * 1.3) * 19;
    const py = y + 37 + i * 16;
    ctx.fillStyle = i < (state.mission?.ring || 0) ? '#7fddba' : '#ffdfa0';
    ctx.beginPath(); ctx.arc(px, py, 3, 0, Math.PI * 2); ctx.fill();
  }
  const planeY = y + 36 + (state.mission?.ring || 0) * 15;
  ctx.fillStyle = '#ff6656'; ctx.beginPath(); ctx.arc(x + 57, planeY, 4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  text('NORTH COVE', x + 65, y + 127, 8, '#afc9c7', 'center', 700, 1);
}

function hud() {
  const m = state.mission;
  panel(24, 22, 258, 112);
  text('FLIGHT TELEMETRY', 42, 44, 10, '#a9d4d4', 'left', 700, 2);
  text(`ALT  ${Math.round(m.alt).toString().padStart(4, '0')} FT`, 42, 72, 15, '#fff', 'left', 700, 1);
  text(`SPD  ${Math.round(m.speed).toString().padStart(3, '0')} KT`, 42, 99, 15, '#fff', 'left', 700, 1);
  text(`HDG  ${Math.round(m.heading).toString().padStart(3, '0')}°`, 164, 72, 15, '#fff', 'left', 700, 1);
  text('FUEL', 164, 99, 9, '#aac1c7', 'left', 700, 1);
  ctx.fillStyle = '#ffffff2c'; ctx.fillRect(205, 91, 58, 8);
  ctx.fillStyle = m.fuel < 20 ? '#ed7169' : '#a4e7b8';
  ctx.fillRect(205, 91, 58 * m.fuel / 100, 8);
  text(`${Math.round(m.fuel)}%`, 263, 112, 8, '#c9dddd', 'right', 600);

  panel(W - 286, 22, 262, 112);
  text('DELIVERY RUN', W - 268, 44, 10, '#a9d4d4', 'left', 700, 2);
  text(`RINGS   ${m.rings} / ${m.total}`, W - 268, 72, 15, '#fff', 'left', 700, 1);
  text(`SCORE   ${String(m.score).padStart(4, '0')}`, W - 268, 99, 15, '#fff', 'left', 700, 1);
  minimap();

  panel(W / 2 - 120, 18, 240, 40, 18);
  text('N', W / 2, 31, 8, '#d2e5dd', 'center', 700);
  ctx.strokeStyle = '#dce8da'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(W / 2 - 92, 46); ctx.lineTo(W / 2 + 92, 46); ctx.stroke();
  for (let i = -4; i <= 4; i++) {
    const x = W / 2 + i * 22;
    ctx.beginPath(); ctx.moveTo(x, 42); ctx.lineTo(x, i % 2 ? 47 : 51); ctx.stroke();
  }
  text(`${Math.round(m.heading).toString().padStart(3, '0')}°`, W / 2, 54, 9, '#ffe1a6', 'center', 700);
}

function runwayApproach() {
  ctx.save();
  // The far end rests on the island below the horizon; the near threshold meets the glare shield.
  ctx.translate(W * .52, H * .48);
  const asphalt = ctx.createLinearGradient(-105, 0, 105, 86);
  asphalt.addColorStop(0, '#57615f');
  asphalt.addColorStop(.5, '#3f4c4e');
  asphalt.addColorStop(1, '#263942');
  ctx.fillStyle = asphalt;
  ctx.beginPath();
  ctx.moveTo(-8, 0); ctx.lineTo(8, 0); ctx.lineTo(112, 86); ctx.lineTo(-112, 86);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#f1ead7'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-8, 1); ctx.lineTo(-108, 84); ctx.moveTo(8, 1); ctx.lineTo(108, 84); ctx.stroke();

  // Near threshold piano keys and centreline dashes that shrink toward the island.
  ctx.fillStyle = '#fff5df';
  for (let i = -4; i <= 4; i++) ctx.fillRect(i * 8 - 2, 69, 4, 13);
  for (let i = 0; i < 5; i++) {
    const y = 11 + i * 11;
    const dashWidth = 1.2 + i * 1.1;
    ctx.fillRect(-dashWidth / 2, y, dashWidth, 2 + i * .6);
  }

  // Edge lights follow both sides of the ground-plane trapezoid.
  for (let i = 0; i < 8; i++) {
    const y = 7 + i * 9;
    const halfWidth = 8 + y * 1.2;
    ctx.fillStyle = '#f4dfad';
    ctx.shadowColor = '#ffe2a4'; ctx.shadowBlur = 5;
    ctx.beginPath(); ctx.arc(-halfWidth, y, 1.5 + i * .12, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(halfWidth, y, 1.5 + i * .12, 0, Math.PI * 2); ctx.fill();
  }

  // PAPI lamps stand beside the near threshold: two red, then two white.
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i < 2 ? '#f55c53' : '#f5f4d5';
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 9;
    ctx.beginPath(); ctx.arc(-126 - i * 8, 75, 3.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.shadowBlur = 0;
  ctx.restore();
  lighthouse(W * .52 + 190, H * .48 + 24, .72);
}

function chase() {
  terrain();
  const m = state.mission;
  const bank = Math.sin(state.clock * .55) * .12 + m.bank * .22;
  // Hero aircraft fills the lower centre; the shadow sits well beneath it over open water.
  ctx.fillStyle = '#071c2b38';
  ctx.beginPath(); ctx.ellipse(W * .34, H * .82, 68, 11, 0, 0, Math.PI * 2); ctx.fill();
  const targetX = W * .59 + Math.sin(state.clock * .1) * 14;
  const targetY = H * .32;
  gate(targetX, targetY, 1.02, true);
  gate(targetX + 180, targetY - 75, .35, false);
  parcelPlane(W * .37, H * .49 + Math.sin(state.clock * 2) * 3, 1.3, bank, true);
  text('NEXT POST  ·  0' + Math.min(5, m.ring + 1), targetX, targetY - 95, 10, '#e7f3df', 'center', 700, 2);
  hud();
}

function gauge(cx, cy, radius, label, value, needle, mode = 'dial') {
  ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#081620'; ctx.fill();
  ctx.strokeStyle = '#8ad4ce'; ctx.lineWidth = 3; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, radius - 8, Math.PI, Math.PI * 2);
  ctx.strokeStyle = '#5e7778'; ctx.lineWidth = 1; ctx.stroke();
  for (let tick = 0; tick <= 6; tick++) {
    const a = Math.PI + tick * Math.PI / 6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (radius - 16), cy + Math.sin(a) * (radius - 16));
    ctx.lineTo(cx + Math.cos(a) * (radius - 11), cy + Math.sin(a) * (radius - 11));
    ctx.strokeStyle = '#c9d8cd'; ctx.lineWidth = 1; ctx.stroke();
  }
  if (mode === 'attitude') {
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, radius - 11, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#326786'; ctx.fillRect(cx - radius, cy - radius, radius * 2, radius);
    ctx.fillStyle = '#927a5e'; ctx.fillRect(cx - radius, cy, radius * 2, radius);
    ctx.strokeStyle = '#f3e7ba'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx - 17, cy); ctx.lineTo(cx + 17, cy); ctx.stroke();
    ctx.restore();
  } else {
    const angle = Math.PI + needle * Math.PI;
    ctx.strokeStyle = '#efc07d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(angle) * (radius - 17), cy + Math.sin(angle) * (radius - 17)); ctx.stroke();
  }
  text(label, cx, cy + radius + 15, 8, '#bfd4ce', 'center', 700, 1);
  text(value, cx, cy + 8, 10, '#9ae2cd', 'center', 700);
}

function cockpit() {
  terrain();
  runwayApproach();
  // Slim windshield frame leaves the centre field open for the runway and lighthouse.
  ctx.fillStyle = '#172b37';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * .045, 0); ctx.lineTo(W * .105, H * .48); ctx.lineTo(0, H * .52); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(W, 0); ctx.lineTo(W * .955, 0); ctx.lineTo(W * .895, H * .48); ctx.lineTo(W, H * .52); ctx.closePath(); ctx.fill();
  // Glareshield and broad instrument panel.
  ctx.fillStyle = '#182b34';
  ctx.beginPath(); ctx.moveTo(0, H * .62); ctx.quadraticCurveTo(W * .5, H * .52, W, H * .62);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#28414a'; ctx.fillRect(W * .12, H * .635, W * .76, 10);
  const m = state.mission;
  const labels = ['AIRSPEED', 'ATTITUDE', 'ALTITUDE', 'FUEL', 'HEADING'];
  const values = [String(Math.round(m.speed)), 'LEVEL', String(Math.round(m.alt)), `${Math.round(m.fuel)}%`, `${Math.round(m.heading)}°`];
  for (let i = 0; i < labels.length; i++) {
    const x = W * .26 + i * W * .12;
    gauge(x, H * .82, 43, labels[i], values[i], i === 0 ? m.speed / 160 : i === 2 ? m.alt / 2600 : m.heading / 360, i === 1 ? 'attitude' : 'dial');
  }
  // Small switch bank with warm annunciators.
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i === 2 ? '#f1c373' : '#58c5b6';
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 7;
    ctx.beginPath(); ctx.arc(W * .45 + i * 25, H * .7, 3.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.shadowBlur = 0;
  text('SKYPOST  ·  NORTH COVE FINAL', W / 2, H * .985, 10, '#a8c8c4', 'center', 700, 2);
  hud();
}

function title() {
  state.mission = { route: ROUTES[state.route], alt: 820, speed: 94, heading: 28, fuel: 100, rings: 0, total: 5, score: 0 };
  terrain();
  ctx.fillStyle = '#071a2944'; ctx.fillRect(0, 0, W, H);
  const left = Math.max(70, W * .09);
  text('PACIFIC AIR MAIL  /  FLIGHT DIVISION', left, 100, 12, '#d5d9cb', 'left', 700, 3);
  text('SKYPOST', left, 195, 70, '#fff4dc', 'left', 800, 1);
  text('ARCHIPELAGO', left, 250, 39, '#b8edf0', 'left', 500, 6);
  ctx.fillStyle = '#efaa6c'; ctx.fillRect(left, 272, 98, 3);
  text('A small plane. A chain of islands. One last light.', left, 311, 16, '#e0e5de', 'left', 400);
  text('SELECT YOUR POSTAL ROUTE', left, 384, 11, '#c2d6d3', 'left', 700, 2);

  ROUTES.forEach((route, i) => {
    const x = left + i * 255, y = 410, active = state.route === i;
    panel(x, y, 232, 139, 5);
    if (active) {
      ctx.fillStyle = '#f0f0e6'; ctx.beginPath(); ctx.roundRect(x, y, 232, 139, 5); ctx.fill();
    }
    const color = active ? '#203541' : '#fff';
    text(`0${i + 1}`, x + 16, y + 25, 10, active ? '#4c6970' : '#a4c8c9', 'left', 700, 1);
    text(route.name, x + 16, y + 51, 15, color, 'left', 700, .7);
    text(route.time, x + 16, y + 72, 8, active ? '#587177' : '#b6cccb', 'left', 700, .4);
    text(['DIST  24 NM', 'DIST  38 NM', 'DIST  51 NM'][i], x + 16, y + 94, 9, color, 'left', 600, .5);
    text(`5 RINGS  ·  WIND ${['2 KT', '12 KT', '18 KT'][i]}`, x + 16, y + 111, 8, color, 'left', 600);
    text(`BEST GRADE  ${['A', '—', '—'][i]}`, x + 16, y + 128, 8, active ? '#a45e41' : '#eab986', 'left', 700, .4);
  });
  text('↑ ↓  CHOOSE ROUTE', left, 589, 10, '#bacac8', 'left', 700, 1);
  ctx.fillStyle = '#eea76a'; ctx.fillRect(left, 613, 221, 52);
  ctx.strokeStyle = '#ffd9a6'; ctx.strokeRect(left, 613, 221, 52);
  text('BEGIN DELIVERY  →', left + 110, 646, 13, '#152b38', 'center', 800, 1);
  text('AERODROME  07  ·  NORTH COVE', left, 714, 10, '#9cb5b8', 'left', 700, 2);
  text('EST. 1948', W - left, 714, 10, '#9cb5b8', 'right', 700, 2);
  parcelPlane(W * .79, H * .69, 1.95, -.2, true);
  lighthouse(W * .83, H * .59, 1.25);
  hint.textContent = 'ENTER / CLICK  ·  ↑ ↓ SELECT';
}

function results() {
  // The receipt is staged at Last Light: plane on the North Cove apron, lighthouse beam behind.
  const savedRoute = state.mission.route;
  state.mission.route = ROUTES[2];
  terrain();
  parcelPlane(W * .72, H * .7, .76, -.04, false);
  state.mission.route = savedRoute;
  ctx.fillStyle = '#07162491'; ctx.fillRect(0, 0, W, H);
  const x = W / 2 - 270, y = H / 2 - 255;
  panel(x, y, 540, 510, 7);
  text('NORTH COVE  ·  DELIVERY RECEIPT', W / 2, y + 43, 11, '#b7d7d5', 'center', 700, 2);
  text('POST FLIGHT REPORT', W / 2, y + 82, 27, '#fff1d4', 'center', 700, 1);
  ctx.fillStyle = '#e9ae71'; ctx.fillRect(W / 2 - 32, y + 99, 64, 2);
  text(state.mission.grade || 'A', W / 2, y + 193, 82, '#ffe0a1', 'center', 800);
  text('GRADE', W / 2, y + 216, 10, '#b6c9c9', 'center', 700, 2);
  text('★'.repeat(state.mission.stars || 0) + '☆'.repeat(3 - (state.mission.stars || 0)), W / 2, y + 254, 29, '#f3c579', 'center', 500, 4);
  const breakdown = state.mission.breakdown || { rings: state.mission.score, landing: 150, fuel: 40, time: 60 };
  text(`RINGS  +${breakdown.rings}`, W / 2 - 118, y + 298, 12, '#e3eddf', 'left', 600);
  text(`LANDING  +${breakdown.landing}`, W / 2 + 10, y + 298, 12, '#e3eddf', 'left', 600);
  text(`FUEL  +${breakdown.fuel}`, W / 2 - 118, y + 323, 12, '#e3eddf', 'left', 600);
  text(`TIME  +${breakdown.time}`, W / 2 + 10, y + 323, 12, '#e3eddf', 'left', 600);
  text(`${String(state.mission.score).padStart(4, '0')}   POSTAL POINTS`, W / 2, y + 361, 14, '#fff0d4', 'center', 700, 1);
  text('MAIL DELIVERED  ·  ON TIME AND IN ONE PIECE', W / 2, y + 392, 9, '#a9c6c5', 'center', 600, 1);
  ctx.fillStyle = '#eaae70'; ctx.fillRect(W / 2 - 104, y + 426, 208, 43);
  text('FLY AGAIN  ↻', W / 2, y + 453, 12, '#182f3c', 'center', 800, 1);
  hint.textContent = 'ENTER / CLICK TO FLY AGAIN  ·  ESC TO TITLE';
}

function start() {
  state.mission = makeMission(ROUTES[state.route].id, state.seed);
  state.scene = 'flight'; state.view = 'chase';
  sound(520, .18, 'triangle');
  hint.textContent = 'WASD / ARROWS FLY  ·  SPACE THROTTLE  ·  C COCKPIT  ·  P PAUSE  ·  R RESTART';
}

function frame(timestamp) {
  const dt = Math.min(.05, (timestamp - state.last) / 1000 || 0);
  state.last = timestamp;
  state.clock += dt;
  const m = state.mission;
  if (state.scene === 'flight' && !m.paused) {
    const priorRings = m.rings;
    step(m, { left: state.keys.ArrowLeft || state.keys.a, right: state.keys.ArrowRight || state.keys.d,
      up: state.keys.ArrowUp || state.keys.w, down: state.keys.ArrowDown || state.keys.s,
      throttle: state.keys[' '] ? 1 : 0, brake: state.keys.Shift ? 1 : 0 }, dt);
    if (m.rings > priorRings) sound(690, .14, 'sine', .025);
    if (m.fuel <= 0) { m.speed = Math.max(42, m.speed - 12 * dt); m.alt = Math.max(90, m.alt - 30 * dt); }
    // Fly the island strip at the end of the route. A missed gate advances in the model,
    // so a poor ring approach can never block a landing attempt.
    if (m.z > 1120 && m.alt < 240 && m.speed < 114) {
      land(m); state.scene = 'results'; sound(690, .35, 'triangle');
    }
  }

  if (state.scene === 'title') title();
  else if (state.scene === 'flight') {
    if (state.view === 'cockpit') cockpit(); else chase();
    if (m.paused) {
      ctx.fillStyle = '#07162577'; ctx.fillRect(0, 0, W, H);
      panel(W / 2 - 120, H / 2 - 48, 240, 96);
      text('FLIGHT PAUSED', W / 2, H / 2 + 6, 18, '#fff1d7', 'center', 700, 2);
    }
  } else results();
  requestAnimationFrame(frame);
}

addEventListener('keydown', event => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(event.key)) event.preventDefault();
  state.keys[event.key] = true;
  if (state.scene === 'title') {
    if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') state.route = (state.route + 2) % 3;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') state.route = (state.route + 1) % 3;
    if (event.key === 'Enter' || event.key === ' ') start();
  } else if (state.scene === 'flight') {
    if (event.key.toLowerCase() === 'p' || event.key === 'Escape') state.mission.paused = !state.mission.paused;
    if (event.key.toLowerCase() === 'c') state.view = state.view === 'chase' ? 'cockpit' : 'chase';
    if (event.key.toLowerCase() === 'r') start();
    if (event.key.toLowerCase() === 'm') state.muted = !state.muted;
  } else if (state.scene === 'results') {
    if (event.key === 'Enter' || event.key === ' ') start();
    if (event.key === 'Escape') state.scene = 'title';
  }
});
addEventListener('keyup', event => { state.keys[event.key] = false; });
canvas.addEventListener('click', event => {
  if (state.scene === 'title') {
    const index = Math.floor((event.clientX - W * .09) / 255);
    if (index >= 0 && index < 3) state.route = index;
    if (event.clientY > 600) start();
  } else if (state.scene === 'results') start();
});
addEventListener('keydown', () => { if (!state.muted && state.audio?.state === 'suspended') state.audio.resume(); }, { once: true });

// Stable showcase setups for the external capture workflow.
const sceneParam = new URLSearchParams(location.search).get('scene');
if (sceneParam) {
  if (sceneParam === 'title') { state.scene = 'title'; state.route = 1; }
  else {
    state.route = sceneParam === 'morning' ? 0 : sceneParam === 'squall' ? 2 : 1;
    state.mission = makeMission(ROUTES[state.route].id, 91273);
    state.scene = sceneParam === 'results' ? 'results' : 'flight';
    state.view = sceneParam === 'cockpit' ? 'cockpit' : 'chase';
    state.mission.z = sceneParam === 'results' ? 1180 : sceneParam === 'cockpit' ? 980 : 460;
    state.mission.alt = sceneParam === 'cockpit' ? 165 : 760;
    state.mission.speed = sceneParam === 'cockpit' ? 74 : 96;
    state.mission.heading = 41;
    state.mission.rings = sceneParam === 'results' ? 5 : 2;
    state.mission.ring = state.mission.rings;
    state.mission.score = sceneParam === 'results' ? 560 : 224;
    state.mission.fuel = 57;
    if (sceneParam === 'results') {
      state.mission.alt = 145;
      state.mission.speed = 78;
      state.mission.fuel = 31;
      state.mission.score = 560;
      land(state.mission);
      state.mission.grade = 'A+';
      state.mission.stars = 3;
      state.mission.breakdown = { rings: 560, landing: 150, fuel: 40, time: 60 };
    }
  }
}
requestAnimationFrame(frame);
