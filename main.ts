import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { ROUTES, makeMission, step, land, landingQuality, simulateDelivery } from './game/flight.js';

const root = dirname(fileURLToPath(import.meta.url));
const requestedOutput = process.env.MAKEFUN_OUTPUT_DIR;
const out = requestedOutput
  ? (isAbsolute(requestedOutput) ? resolve(requestedOutput) : resolve(root, requestedOutput))
  : join(root, 'out');
let assertions = 0;
function check(condition: unknown, message: string): asserts condition {
  assertions++;
  if (!condition) throw new Error(`Assertion ${assertions} failed: ${message}`);
}

// Route definitions are content, not just labels: each one changes the flight conditions.
check(ROUTES.length === 3, 'exactly three delivery routes exist');
check(new Set(ROUTES.map(route => route.id)).size === 3, 'route IDs are unique');
check(ROUTES[0].wind < ROUTES[1].wind && ROUTES[1].wind < ROUTES[2].wind, 'wind increases from morning through squall');
check(ROUTES[0].rain === 0 && ROUTES[1].rain === 0 && ROUTES[2].rain > .5, 'only the dusk route has rain');
check(ROUTES[0].fuel > ROUTES[1].fuel && ROUTES[1].fuel > ROUTES[2].fuel, 'route fuel budgets differ');
check(ROUTES.map(route => route.hue).join(',') === '0,1,2', 'route palettes differ');

// Seeded setup and input replay must be bit for bit repeatable.
const first = makeMission('morning', 1001);
const replay = makeMission('morning', 1001);
check(first.route === ROUTES[0] && first.fuel === 100 && first.total === 5, 'mission starts with expected route and five gates');
for (let i = 0; i < 1200; i++) {
  const input = { right: i < 260, up: i > 450 && i < 620, throttle: i < 90, brake: i > 900 };
  step(first, input, 1 / 60);
  step(replay, input, 1 / 60);
}
check(first.x === replay.x && first.z === replay.z && first.heading === replay.heading, 'same seed and controls replay identical position');
check(first.alt === replay.alt && first.speed === replay.speed && first.fuel === replay.fuel, 'same seed and controls replay identical flight state');
check(first.heading > 0 && first.speed < 94 && first.alt > 820 && first.fuel < 100, 'bank, pitch, drag, and throttle affect flight');

// Pause and completed landing states are immutable under physics updates.
const paused = makeMission('golden', 2);
paused.paused = true;
const pausedBefore = JSON.stringify(paused);
step(paused, { throttle: true, right: true, up: true }, .05);
check(JSON.stringify(paused) === pausedBefore, 'pause freezes all flight state');
paused.paused = false;
paused.landed = true;
const landedBefore = JSON.stringify(paused);
step(paused, { throttle: true }, .05);
check(JSON.stringify(paused) === landedBefore, 'landed mission no longer changes');

// Ring capture and miss progression across all five gates.
const gateRun = makeMission('morning', 45);
for (let ring = 0; ring < 5; ring++) {
  gateRun.ring = ring;
  gateRun.z = 190 + ring * 175 - .2;
  gateRun.x = Math.sin((ring + 1) * 1.3) * 34;
  gateRun.alt = 700;
  step(gateRun, {}, .05);
}
check(gateRun.rings === 5 && gateRun.ring === 5 && gateRun.misses === 0, 'aligned crossings capture all five rings');
check(gateRun.score >= 500, 'captured rings award postal points');
const missed = makeMission('golden', 46);
for (let ring = 0; ring < 5; ring++) {
  missed.ring = ring;
  missed.z = 190 + ring * 175 - .2;
  missed.x = 500;
  missed.alt = 700;
  step(missed, {}, .05);
}
check(missed.ring === 5 && missed.misses === 5 && missed.rings === 0, 'misses advance through every gate without soft-locking');

// Fuel use and wind drift are route-dependent and deterministic.
const fuelBurn = makeMission('morning', 72);
for (let i = 0; i < 3600; i++) step(fuelBurn, { throttle: true }, 1 / 60);
check(fuelBurn.fuel < 100 && fuelBurn.fuel > 80, 'one minute of powered flight burns a measurable amount of fuel');
const calm = makeMission('morning', 19);
const crosswind = makeMission('golden', 19);
for (let i = 0; i < 1200; i++) { step(calm, {}, 1 / 60); step(crosswind, {}, 1 / 60); }
check(calm.heading !== crosswind.heading && calm.x !== crosswind.x, 'crosswind produces a different heading and track');
check(Math.abs(crosswind.x - calm.x) > .05, 'crosswind drift accumulates over a mission');

// Exact grade thresholds: all rings make the score baseline 430 before ring points.
function scoreAt(points: number, rings = 5, fuel = 40, time = 40) {
  const mission = makeMission('morning', points + rings);
  mission.rings = rings;
  mission.score = points;
  mission.alt = 150;
  mission.speed = 75;
  mission.fuel = fuel;
  mission.time = time;
  return land(mission);
}
check(scoreAt(0).grade === 'B', 'safe five-ring delivery baseline falls in grade B');
check(scoreAt(7, 2).grade === 'C', '329 point boundary remains grade C');
check(scoreAt(8, 2).grade === 'B', '330 point boundary is grade B');
check(scoreAt(50).grade === 'A', '480 point boundary is grade A');
check(scoreAt(219).grade === 'A', '649 point boundary remains grade A');
check(scoreAt(220).grade === 'A+', '650 point boundary is grade A+');
const rough = makeMission('squall', 7);
rough.alt = 600;
rough.speed = 140;
check(!landingQuality(rough) && land(rough).grade === 'D', 'unsafe landing receives grade D');
check(rough.breakdown?.landing === -100, 'unsafe approach penalty appears in the score breakdown');
const fuelBonus = scoreAt(0, 5, 10, 100);
check(fuelBonus.breakdown?.fuel === 0 && fuelBonus.breakdown?.time === 0, 'low fuel and late delivery remove their bonuses');

// Many seeded route missions use controlled approaches, capture all gates, and reach a grade.
let deliveries = 0;
for (const route of ROUTES) {
  for (let seed = 1; seed <= 24; seed++) {
    const delivery = simulateDelivery(route.id, seed * 7919);
    check(delivery.landed, `${route.id} seed ${seed} reaches a landing report`);
    check(delivery.rings === 5 && delivery.misses === 0, `${route.id} seed ${seed} threads all gates`);
    check(delivery.grade === 'A+' && delivery.stars === 3, `${route.id} seed ${seed} receives three stars`);
    check(delivery.breakdown !== null, `${route.id} seed ${seed} reports score components`);
    deliveries++;
  }
}

// Package local browser files and report. The script never depends on the caller's cwd.
mkdirSync(out, { recursive: true });
for (const name of ['game', 'screenshots']) {
  const source = join(root, name);
  const destination = join(out, name);
  if (!existsSync(source)) continue;
  if (resolve(source) === resolve(destination)) continue;
  rmSync(destination, { recursive: true, force: true });
  cpSync(source, destination, { recursive: true });
}
writeFileSync(join(out, 'README.md'), readFileSync(join(root, 'README.md')));

const sourceShots = existsSync(join(root, 'screenshots'))
  ? readdirSync(join(root, 'screenshots')).filter(name => /\.jpe?g$/i.test(name))
  : [];
let dossierStatus = 'Screenshots were not available; dossier generation is deferred until four JPEG renders are present.';
if (sourceShots.length > 0) {
  check(sourceShots.length === 4, 'when screenshot JPEGs exist, exactly four are required');
  for (const name of sourceShots) {
    const path = join(root, 'screenshots', name);
    const bytes = readFileSync(path);
    check(bytes.length < 262144, `${name} is under the 256 KB cap`);
    check(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9,
      `${name} is a complete JPEG`);
  }
  const dossier = buildDossier(out, {
    text_max_bytes: 12000,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 20,
    game_max_bytes: 2_000_000,
    game_path_max_bytes: 2000
  });
  writeFileSync(join(out, 'dossier.json'), dossier);
  dossierStatus = 'Dossier generated from four JPEG screenshots.';
} else {
  rmSync(join(out, 'dossier.json'), { force: true });
}

const report = [
  '# SKYPOST ARCHIPELAGO — build report', '',
  `Generated ${new Date().toISOString()} by main.ts.`, '',
  `- ${ROUTES.length} seeded routes; ${deliveries} delivery simulations passed.`,
  `- ${assertions} deterministic flight assertions passed.`,
  '- Ring capture and miss progression, wind drift, fuel burn, pause, landing grades, and breakdowns checked.',
  '- Static browser game; no network assets or runtime dependencies.',
  `- ${dossierStatus}`
].join('\n') + '\n';
writeFileSync(join(out, 'report.md'), report);
console.log(`SKYPOST build complete: ${out}`);
console.log(`PASS: ${assertions} deterministic assertions; ${deliveries} seeded deliveries across all routes.`);
console.log(dossierStatus);
