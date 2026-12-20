// Deterministic flight rules shared by the browser and Node mission tests.
export const ROUTES = [
  { id: 'morning', name: 'SUNRISE POST', time: 'CALM MORNING', sky: ['#163d68', '#f2a56b', '#ffe0a0'], wind: 0.12, fuel: 100, rain: 0, light: 0.24, hue: 0 },
  { id: 'golden', name: 'GOLDEN CURRENT', time: 'GOLDEN HOUR · CROSSWIND', sky: ['#282a59', '#d96c62', '#ffcf85'], wind: 0.68, fuel: 88, rain: 0, light: 0.1, hue: 1 },
  { id: 'squall', name: 'LAST LIGHT', time: 'DUSK SQUALL · RAIN', sky: ['#101c38', '#485878', '#e88870'], wind: 0.92, fuel: 76, rain: 0.72, light: 0.72, hue: 2 }
];

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const mix = (from, to, amount) => from + (to - from) * amount;

export function rng(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6D2B79F5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeMission(routeId = 'golden', seed = 7319) {
  const route = ROUTES.find(candidate => candidate.id === routeId) || ROUTES[1];
  return {
    route, seed, rng: rng(seed), x: 0, y: 820, z: 0, heading: 0, alt: 820, speed: 94,
    fuel: route.fuel, score: 0, rings: 0, ring: 0, total: 5, misses: 0,
    damage: 0, time: 0, landed: false, grade: null, stars: 0, paused: false,
    bank: 0, pitch: 0, windPhase: seed % 17, breakdown: null
  };
}

export function step(mission, input = {}, elapsed = 1 / 60) {
  if (mission.paused || mission.landed) return mission;
  const dt = clamp(elapsed, 0, 0.05);
  const throttle = Number(Boolean(input.throttle)) - Number(Boolean(input.brake));
  mission.speed = clamp(mission.speed + throttle * 28 * dt - 2 * dt, 38, 156);
  mission.bank = mix(mission.bank, clamp(Number(Boolean(input.right)) - Number(Boolean(input.left)), -1, 1), Math.min(1, dt * 5));
  mission.pitch = mix(mission.pitch, clamp(Number(Boolean(input.up)) - Number(Boolean(input.down)), -1, 1), Math.min(1, dt * 4));

  const crosswind = Math.sin(mission.time * .37 + mission.windPhase) * mission.route.wind * .38;
  mission.heading = (mission.heading + mission.bank * 32 * dt + crosswind * dt * 4 + 360) % 360;
  mission.alt = clamp(mission.alt + mission.pitch * 100 * dt + (input.throttle ? 10 * dt : 0), 80, 2600);
  const radians = mission.heading * Math.PI / 180;
  mission.x += Math.sin(radians) * mission.speed * dt / 3.6;
  mission.z += Math.cos(radians) * mission.speed * dt / 3.6;
  mission.y = mission.alt;
  mission.fuel = Math.max(0, mission.fuel - (.11 + Math.max(0, throttle) * .12) * dt);
  mission.time += dt;

  // A gate is consumed when crossed, including a miss, so a missed ring cannot soft-lock a route.
  const gateZ = 190 + mission.ring * 175;
  if (mission.ring < mission.total && mission.z >= gateZ) {
    const lateral = Math.sin((mission.ring + 1) * 1.3) * 34;
    const miss = Math.abs(mission.x - lateral);
    if (miss < 48 && mission.alt > 150 && mission.alt < 1800) {
      mission.rings++;
      mission.score += Math.round(100 + Math.max(0, 35 - miss));
    } else {
      mission.misses++;
      mission.score = Math.max(0, mission.score - 18);
    }
    mission.ring++;
  }
  return mission;
}

export function landingQuality(mission) {
  return mission.alt < 220 && mission.speed >= 48 && mission.speed < 112;
}

export function land(mission) {
  if (mission.landed) return mission;
  mission.landed = true;
  const safe = landingQuality(mission);
  const ringPoints = mission.score;
  const landingPoints = safe ? 150 : 0;
  const fuelPoints = mission.fuel > 10 ? 40 : 0;
  const timePoints = mission.time < 65 ? 60 : mission.time < 90 ? 30 : 0;
  const completeness = Math.round(mission.rings / mission.total * 180);
  const landingPenalty = safe ? 0 : 100;
  mission.breakdown = { rings: ringPoints + completeness, landing: landingPoints - landingPenalty, fuel: fuelPoints, time: timePoints };
  mission.score = Math.max(0, ringPoints + completeness + landingPoints + fuelPoints + timePoints - landingPenalty);
  mission.grade = !safe ? 'D' : mission.score >= 650 ? 'A+' : mission.score >= 480 ? 'A' : mission.score >= 330 ? 'B' : mission.score >= 180 ? 'C' : 'D';
  mission.stars = mission.grade === 'A+' || mission.grade === 'A' ? 3 : mission.grade === 'B' ? 2 : mission.grade === 'C' ? 1 : 0;
  return mission;
}

// Deterministic high quality delivery fixture for tests. It uses the same landing grader.
export function simulateDelivery(routeId = 'golden', seed = 8811) {
  const mission = makeMission(routeId, seed);
  for (let ring = 0; ring < mission.total; ring++) {
    mission.ring = ring;
    mission.z = 190 + ring * 175;
    mission.x = Math.sin((ring + 1) * 1.3) * 34;
    mission.alt = 700;
    step(mission, {}, 1 / 60);
  }
  mission.alt = 145;
  mission.speed = 78;
  mission.z = 1121;
  mission.time = 48;
  return land(mission);
}
