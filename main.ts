// SKYPOST ARCHIPELAGO — Node 22 entry point (runs as-is, no build step).
// Asserts the deterministic flight logic, flies full autopilot missions
// across 120 seeded archipelagos, then packages game/ + screenshots/ into
// the output directory with report.txt and the make.fun dossier.json.
import { mkdirSync, cpSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const L = require('./game/logic.js');
const root = process.cwd();
const { buildDossier } = await import('./vendor/makefun-game.ts');
const output = resolve(process.env.MAKEFUN_OUTPUT_DIR || join(root, 'out'));
mkdirSync(output, { recursive: true });

let assertions = 0;
const check = (cond: any, msg: string) => { assertions++; assert(cond, msg); };
const eq = (a: any, b: any, msg: string) => { assertions++; assert.equal(a, b, msg); };

// --- Seeded world generation is deterministic and sane ---
eq(L.rng(77)(), L.rng(77)(), 'seeded RNG repeats');
const m1 = L.makeMission(424242, 0);
const m2 = L.makeMission(424242, 0);
eq(JSON.stringify(m1.rings), JSON.stringify(m2.rings), 'same seed, same ring route');
eq(m1.rings.length, 6, 'morning route has six rings');
eq(L.makeMission(9, 1).rings.length, 8, 'golden route has eight rings');
eq(L.makeMission(9, 2).rings.length, 10, 'dusk route has ten rings');
for (const ring of m1.rings) {
  check(ring.alt > m1.heightAt(ring.x, ring.z) + 55, 'every ring floats clear of the terrain');
}
check(Math.abs(m1.heightAt(m1.strip.x, m1.strip.z) - m1.strip.alt) < 2.5, 'destination strip is flattened into its island');
check(m1.heightAt(m1.strip.x, m1.strip.z) > 0, 'destination strip sits on land, not sea');
check(L.makeMission(5, 2).wind.speed > L.makeMission(5, 0).wind.speed, 'dusk squall is windier than morning');
check(L.makeMission(5, 2).route.rain === 1, 'dusk route has rain');

// --- Flight model basics ---
{
  const f = L.newFlight(m1);
  const startSpeed = f.speed;
  for (let i = 0; i < 90; i++) L.stepFlight(m1, f, { pitch: 0, roll: 0, throttleDelta: 1 }, 1 / 30);
  check(f.throttle > 0.95, 'throttle lever opens');
  check(f.speed > startSpeed + 4, 'full throttle accelerates the plane');
  check(f.fuel < m1.route.fuel, 'fuel burns in flight');
}
{
  const f = L.newFlight(m1);
  const h0 = f.heading;
  for (let i = 0; i < 60; i++) L.stepFlight(m1, f, { pitch: 0, roll: 1, throttleDelta: 0 }, 1 / 30);
  check(Math.abs(L.wrapAngle(f.heading - h0)) > 0.25, 'banking right turns the plane');
  check(f.bank > 0.5, 'bank angle follows the stick');
}
{
  const f = L.newFlight(m1);
  const y0 = f.y;
  for (let i = 0; i < 90; i++) L.stepFlight(m1, f, { pitch: 0.8, roll: 0, throttleDelta: 1 }, 1 / 30);
  check(f.y > y0 + 18, 'pitching up with power climbs');
}
{
  const f = L.newFlight(m1);
  f.speed = 14; f.throttle = 0;
  L.stepFlight(m1, f, { pitch: 0.6, roll: 0, throttleDelta: -1 }, 1 / 30);
  check(f.stall, 'slow flight stalls');
  check(f.vy < 0, 'a stalled plane sinks');
}

// --- Ring capture, including the centre bonus path ---
{
  const mission = L.makeMission(31415, 0);
  const f = L.newFlight(mission);
  let ringEvent: any = null;
  for (let i = 0; i < 30 * 90 && !ringEvent; i++) {
    for (const ev of L.stepFlight(mission, f, L.autopilot(mission, f), 1 / 30)) {
      if (ev.type === 'ring') ringEvent = ev;
    }
  }
  check(ringEvent, 'autopilot threads the first ring');
  eq(f.ringsHit, 1, 'ring counter advances');
  check(f.ringScore >= 300 && f.ringScore <= 600, 'ring score is in range');
  check(mission.rings[0].passed, 'ring is marked passed');
}

// --- Landing outcomes: greased, rough, ditched, crashed ---
function arrival(setup: (mission: any, f: any) => void) {
  const mission = L.makeMission(27182, 0);
  const f = L.newFlight(mission);
  f.ringIndex = mission.rings.length;
  setup(mission, f);
  const events: any[] = [];
  for (let i = 0; i < 30 * 40 && (f.state === 'flying' || f.state === 'rolling'); i++) {
    events.push(...L.stepFlight(mission, f, { pitch: -0.22, roll: 0, throttleDelta: -2, brake: true }, 1 / 30));
  }
  return { mission, f, events };
}
{
  const { f, events } = arrival((mission, f) => {
    const s = mission.strip;
    f.x = s.x - Math.sin(s.heading) * 40; f.z = s.z - Math.cos(s.heading) * 40;
    f.y = s.alt + 4.2; f.heading = s.heading; f.speed = 28; f.pitch = -0.09; f.throttle = 0.1;
  });
  eq(f.state, 'landed', 'a gentle aligned arrival lands and stops');
  check(events.some(e => e.type === 'touchdown'), 'touchdown event fires');
  check(f.landing && f.landing.onStrip, 'landing is graded on-strip');
  check(['S', 'A', 'B', 'C'].includes(f.landing.grade), 'landing grade is sane');
}
{
  const { f } = arrival((mission, f) => {
    const s = mission.strip;
    f.x = s.x; f.z = s.z; f.y = s.alt + 5; f.heading = s.heading;
    f.speed = 42; f.pitch = -0.52; f.throttle = 0;
  });
  eq(f.state, 'crashed', 'arriving with huge sink crashes');
  eq(f.damage, 100, 'a crash writes off the hull');
}
{
  const { f, events } = arrival((mission, f) => {
    f.x = mission.strip.x + 4000; f.z = mission.strip.z + 4000;
    f.y = 6; f.speed = 30; f.pitch = -0.08; f.throttle = 0;
  });
  check(f.state === 'ditched' || events.some(e => e.type === 'ditched' || e.type === 'rough-touchdown' || e.type === 'crashed'),
    'coming down away from the strip is never a clean landing');
}

// --- Scoring adds up ---
{
  const sim = L.simulate(424242, 0);
  eq(sim.flight.state, 'landed', 'showcase seed lands');
  const sum = sim.score.lines.reduce((a: number, l: any) => a + l.points, 0);
  eq(sum, sim.score.total, 'score lines sum to the total');
  check(sim.score.stars >= 1 && sim.score.stars <= 3, 'stars are awarded');
  check(sim.score.lines.some((l: any) => l.name.startsWith('Landing')), 'landing is scored');
  check(sim.flight.ringsHit === sim.mission.rings.length, 'showcase seed threads every ring');
}

// --- Full-mission autopilot simulations: every route is flyable ---
let landed = 0, ringsHit = 0, ringsTotal = 0, scoreSum = 0;
const grades: Record<string, number> = {};
for (let route = 0; route < 3; route++) {
  for (let s = 1; s <= 40; s++) {
    const seed = s * 17 + route;
    const sim = L.simulate(seed, route);
    const again = L.simulate(seed, route);
    eq(again.score.total, sim.score.total, `seed ${seed} route ${route} replays identically`);
    eq(again.flight.state, sim.flight.state, `seed ${seed} route ${route} outcome is deterministic`);
    if (sim.flight.state === 'landed') landed++;
    ringsHit += sim.flight.ringsHit;
    ringsTotal += sim.mission.rings.length;
    scoreSum += sim.score.total;
    const g = sim.flight.landing ? sim.flight.landing.grade : sim.flight.state;
    grades[g] = (grades[g] || 0) + 1;
    check(sim.flight.fuel >= 0 && sim.flight.damage <= 100, 'fuel and damage stay in bounds');
    check(sim.flight.time < 420, 'mission finishes inside the time limit');
  }
}
eq(landed, 120, 'autopilot lands all 120 simulated missions');
check(ringsHit / ringsTotal > 0.97, 'autopilot threads nearly every ring');

// --- Screenshots are real, nonblank, and under the cap ---
const screenshots = join(root, 'screenshots');
const names = ['1-chase-flight.jpg', '2-title.jpg', '3-cockpit-landing.jpg', '4-results.jpg'];
const shotSizes: string[] = [];
for (const name of names) {
  check(existsSync(join(screenshots, name)), `${name} exists`);
  const bytes = statSync(join(screenshots, name)).size;
  check(bytes > 12000 && bytes < 262144, `${name} is a nonblank JPEG under cap (${bytes})`);
  shotSizes.push(`${name} ${bytes}B`);
}

cpSync(join(root, 'game'), join(output, 'game'), { recursive: true, force: true });
cpSync(screenshots, join(output, 'screenshots'), { recursive: true, force: true });
const report = [
  'SKYPOST ARCHIPELAGO — deterministic build report',
  `Logic assertions: ${assertions} passed (seeded world, flight model, stall, ring capture, landing outcomes, scoring)`,
  `Autopilot simulations: 120 full missions (3 routes x 40 seeds), ${landed} landed, ` +
    `${ringsHit}/${ringsTotal} rings threaded, average score ${Math.round(scoreSum / 120)}`,
  `Landing grades across simulations: ${Object.entries(grades).map(([g, n]) => `${g} x${n}`).join(', ')}`,
  'Determinism: every simulated mission replayed with an identical score and outcome',
  `Screenshots: ${shotSizes.join('; ')}`,
  'Result: PASS',
].join('\n') + '\n';
writeFileSync(join(output, 'report.txt'), report);
const dossier = buildDossier(output, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(output, 'dossier.json'), dossier);
console.log(report);
