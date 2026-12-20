/* SKYPOST ARCHIPELAGO — shared browser/Node flight logic.
   Pure, deterministic, no DOM: seeded island terrain, parcel-route missions,
   a small fixed-step flight model, ring capture, landing grades, fuel and
   damage, scoring, weather, and an autopilot used to prove every generated
   route is flyable end to end. The browser game renders this state; the
   Node entry point asserts and simulates it. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.Skypost = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const wrapAngle = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
  const headingDeg = h => ((h * 180 / Math.PI) % 360 + 360) % 360;
  const dist2d = (ax, az, bx, bz) => Math.hypot(bx - ax, bz - az);

  /* Deterministic PRNG (mulberry32): same seed, same archipelago, everywhere. */
  function rng(seed) {
    let x = (seed >>> 0) || 1;
    return function () {
      x = (x + 0x6D2B79F5) | 0;
      let t = Math.imul(x ^ (x >>> 15), 1 | x);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(seed, ix, iz) {
    let h = (seed ^ Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  const ROUTES = [
    { id: 'morning', name: 'Morning Mail', rings: 6, wind: 1.5, gust: 0.6, fuel: 100, time: 'morning', rain: 0,
      blurb: 'Six rings over calm water. Learn the little red plane.' },
    { id: 'golden', name: 'Golden Hour Run', rings: 8, wind: 3.5, gust: 1.6, fuel: 92, time: 'golden', rain: 0,
      blurb: 'Eight rings, a crosswind, and the sun in your eyes.' },
    { id: 'dusk', name: 'Dusk Squall Delivery', rings: 10, wind: 6.0, gust: 3.2, fuel: 86, time: 'dusk', rain: 1,
      blurb: 'Ten rings through rain and gusts.' },
  ];

  /* Islands: a seeded set of gaussian hills. Terrain height is a pure
     function of (seed, x, z), so renderer, collision and tests all agree. */
  function makeIslands(seed) {
    const rand = rng(seed * 7919 + 13);
    const islands = [];
    // A loose chain the route roughly follows, plus scattered outriders.
    let x = 0, z = -600;
    for (let i = 0; i < 16; i++) {
      islands.push({ x: x + (rand() - 0.5) * 900, z, r: 520 + rand() * 780,
        peak: 55 + rand() * 125, seed: Math.floor(rand() * 1e9) });
      z += 620 + rand() * 520;
      x += (rand() - 0.5) * 1100;
      x = clamp(x, -2600, 2600);
    }
    for (let i = 0; i < 26; i++) {
      islands.push({ x: (rand() - 0.5) * 9000, z: -1500 + rand() * 13000,
        r: 380 + rand() * 900, peak: 40 + rand() * 140, seed: Math.floor(rand() * 1e9) });
    }
    return islands;
  }
  function rawHeight(islands, x, z) {
    let h = -14; // sea floor
    for (const isle of islands) {
      const dx = x - isle.x, dz = z - isle.z;
      const d2 = (dx * dx + dz * dz) / (isle.r * isle.r);
      if (d2 > 4) continue;
      // Slightly lumpy cone: gaussian falloff with angular noise.
      const ang = Math.atan2(dz, dx);
      const lump = 0.82 + 0.18 * Math.sin(ang * 3 + isle.seed % 17) * Math.cos(ang * 5 - isle.seed % 7);
      const hill = isle.peak * lump * Math.exp(-d2 * 1.65);
      // Ridged detail so coasts and slopes are not billiard-smooth.
      const ridge = hill > 4 ? Math.sin(x * 0.011 + isle.seed % 31) * Math.cos(z * 0.009 - isle.seed % 23) * Math.min(9, hill * 0.12) : 0;
      h = Math.max(h, -14 + hill + ridge);
    }
    return h;
  }

  /* A mission: start airborne south of the first ring, a chain of parcel
     rings, then a destination strip aligned with the final leg. The strip
     and the home field are flattened into the terrain. */
  function makeMission(seed, routeIndex) {
    const route = ROUTES[clamp(routeIndex | 0, 0, ROUTES.length - 1)];
    const rand = rng(seed * 104729 + routeIndex * 31 + 7);
    const islands = makeIslands(seed);
    const rings = [];
    let x = 0, z = 500, heading = (rand() - 0.5) * 0.5;
    for (let i = 0; i < route.rings; i++) {
      const leg = 780 + rand() * 340;
      x += Math.sin(heading) * leg;
      z += Math.cos(heading) * leg;
      const ground = rawHeight(islands, x, z);
      const alt = clamp(Math.max(150 + rand() * 150, ground + 95), 150, 360);
      rings.push({ x, z, alt, heading, r: 34, passed: false, quality: 0 });
      heading += (rand() - 0.5) * 1.05; // gentle turns, always flyable
      heading = clamp(heading, -1.15, 1.15);
    }
    // Destination strip beyond the last ring, snapped to a tidy heading.
    const stripHeading = Math.round(heading / (Math.PI / 12)) * (Math.PI / 12);
    const last = rings[rings.length - 1];
    const strip = {
      x: last.x + Math.sin(stripHeading) * 1500,
      z: last.z + Math.cos(stripHeading) * 1500,
      heading: stripHeading, length: 460, width: 34, alt: 7,
    };
    const home = { x: -Math.sin(rings[0].heading) * 0, z: -350, heading: rings[0].heading, length: 420, width: 34, alt: 7 };
    islands.push({ x: strip.x, z: strip.z, r: 760, peak: 46, seed: Math.floor(rand() * 1e9) });
    islands.push({ x: home.x, z: home.z, r: 700, peak: 42, seed: Math.floor(rand() * 1e9) });
    const windDir = rand() * TAU;
    const mission = {
      seed, routeIndex, route, islands, rings, strip, home,
      wind: { x: Math.sin(windDir) * route.wind, z: Math.cos(windDir) * route.wind, dir: windDir, speed: route.wind, gust: route.gust },
      parTime: 60 + route.rings * 24,
    };
    mission.heightAt = (hx, hz) => heightAt(mission, hx, hz);
    return mission;
  }
  function flatten(h, px, pz, field, approach) {
    const dx = px - field.x, dz = pz - field.z;
    const along = dx * Math.sin(field.heading) + dz * Math.cos(field.heading);
    const across = dx * Math.cos(field.heading) - dz * Math.sin(field.heading);
    // The destination strip also carves a rising glide-path corridor behind
    // it, so the final approach is never blocked by a hillside.
    const back = field.length * 0.72 + (approach || 0);
    const dAlong = along < 0 ? -along - back : along - field.length * 0.72;
    const d = Math.max(dAlong, Math.abs(across) - field.width * 2.6);
    if (d > 260) return h;
    const t = clamp(1 - Math.max(0, d) / 260, 0, 1);
    const s = t * t * (3 - 2 * t);
    const corridorAlt = field.alt + clamp((-along - field.length / 2) * 0.10, 0, 95);
    return lerp(h, Math.min(h, Math.max(field.alt, corridorAlt)), s);
  }
  function heightAt(mission, x, z) {
    let h = rawHeight(mission.islands, x, z);
    h = flatten(h, x, z, mission.strip, 950);
    h = flatten(h, x, z, mission.home);
    return h;
  }
  function onStrip(mission, x, z, pad) {
    const f = mission.strip, p = pad || 0;
    const dx = x - f.x, dz = z - f.z;
    const along = dx * Math.sin(f.heading) + dz * Math.cos(f.heading);
    const across = dx * Math.cos(f.heading) - dz * Math.sin(f.heading);
    return { inside: Math.abs(along) <= f.length / 2 + p && Math.abs(across) <= f.width / 2 + p, along, across };
  }

  function newFlight(mission) {
    const first = mission.rings[0];
    const startX = first.x - Math.sin(first.heading) * 950;
    const startZ = first.z - Math.cos(first.heading) * 950;
    return {
      x: startX, z: startZ, y: first.alt + 25,
      heading: first.heading, pitch: 0, bank: 0,
      speed: 46, throttle: 0.62, vy: 0,
      fuel: mission.route.fuel, damage: 0,
      ringIndex: 0, ringsHit: 0, ringScore: 0, centerHits: 0,
      time: 0, state: 'flying', // flying | rolling | landed | crashed | ditched
      message: '', landing: null, stall: false, gearDown: true, flaps: false,
      prevX: startX, prevZ: startZ, prevY: first.alt + 25,
    };
  }

  /* One fixed flight step. input: {pitch -1..1 (up positive), roll -1..1
     (right positive), throttleDelta, brake, flap}. Mutates and returns
     events that happened this step (ring, touchdown, crash, ...). */
  function stepFlight(mission, f, input, dt) {
    const events = [];
    if (f.state === 'landed' || f.state === 'crashed' || f.state === 'ditched') return events;
    f.prevX = f.x; f.prevZ = f.z; f.prevY = f.y;
    f.time += dt;
    const inp = input || {};
    f.throttle = clamp(f.throttle + (inp.throttleDelta || 0) * dt, 0, 1);
    if (f.fuel <= 0) f.throttle = 0;
    f.fuel = Math.max(0, f.fuel - dt * (0.10 + f.throttle * 0.34));

    if (f.state === 'rolling') {
      const decel = 5.5 + (inp.brake ? 7 : 0) + f.throttle * -6;
      f.speed = Math.max(0, f.speed - decel * dt);
      f.pitch = lerp(f.pitch, 0, dt * 3);
      f.bank = lerp(f.bank, 0, dt * 3);
      f.x += Math.sin(f.heading) * f.speed * dt;
      f.z += Math.cos(f.heading) * f.speed * dt;
      f.y = mission.heightAt(f.x, f.z) + 2.2;
      f.vy = 0;
      const spot = onStrip(mission, f.x, f.z, 6);
      if (!spot.inside && f.speed > 14) {
        f.damage = Math.min(100, f.damage + 22);
        events.push({ type: 'overrun' });
      }
      if (f.speed < 2.5) {
        f.state = 'landed';
        events.push({ type: 'stopped' });
      }
      return events;
    }

    // Attitude: stick moves pitch/bank toward commanded values, bank turns.
    const pitchCmd = clamp(inp.pitch || 0, -1, 1) * 0.42;
    const bankCmd = clamp(inp.roll || 0, -1, 1) * 0.95;
    f.pitch += clamp(pitchCmd - f.pitch, -dt * 1.5, dt * 1.5);
    f.bank += clamp(bankCmd - f.bank, -dt * 2.4, dt * 2.4);
    const turnRate = Math.tan(f.bank) * 9.81 / Math.max(22, f.speed);
    f.heading = wrapAngle(f.heading + turnRate * dt);

    // Energy: engine vs drag vs gravity along the flight path.
    const flapDrag = inp.flap ? 2.6 : 0;
    const drag = 0.0016 * f.speed * f.speed + flapDrag;
    const thrust = f.throttle * 13.5;
    f.speed = clamp(f.speed + (thrust - drag - Math.sin(f.pitch) * 9.81) * dt, 0, 86);
    f.stall = f.speed < (inp.flap ? 17 : 21);
    const liftPitch = f.stall ? f.pitch - 0.38 : f.pitch;
    f.vy = Math.sin(liftPitch) * f.speed - (f.stall ? 5.5 : 0);

    // Wind + deterministic gusts shove the airframe sideways.
    const gust = Math.sin(f.time * 1.7 + mission.seed) * mission.wind.gust
               + Math.sin(f.time * 4.3 + mission.seed * 2) * mission.wind.gust * 0.45;
    const windX = mission.wind.x + Math.cos(mission.wind.dir) * gust;
    const windZ = mission.wind.z - Math.sin(mission.wind.dir) * gust;
    f.x += (Math.sin(f.heading) * Math.cos(f.pitch) * f.speed + windX) * dt;
    f.z += (Math.cos(f.heading) * Math.cos(f.pitch) * f.speed + windZ) * dt;
    f.y += f.vy * dt;
    if (f.speed > 80) f.damage = Math.min(100, f.damage + dt * 2.2); // overspeed shudder

    // Ring capture: crossing the ring's plane within its radius.
    const ring = mission.rings[f.ringIndex];
    if (ring) {
      const nx = Math.sin(ring.heading), nz = Math.cos(ring.heading);
      const before = (f.prevX - ring.x) * nx + (f.prevZ - ring.z) * nz;
      const after = (f.x - ring.x) * nx + (f.z - ring.z) * nz;
      if (before < 0 && after >= 0) {
        const t = before === after ? 0 : -before / (after - before);
        const cx = lerp(f.prevX, f.x, t), cz = lerp(f.prevZ, f.z, t), cy = lerp(f.prevY, f.y, t);
        const off = Math.hypot(cx - ring.x, cz - ring.z, cy - ring.alt);
        if (off <= ring.r) {
          ring.passed = true;
          ring.quality = clamp(1 - off / ring.r, 0, 1);
          f.ringsHit++;
          if (ring.quality > 0.72) f.centerHits++;
          const pts = 300 + Math.round(ring.quality * 300);
          f.ringScore += pts;
          events.push({ type: 'ring', index: f.ringIndex, quality: ring.quality, points: pts });
          f.ringIndex++;
        } else if (off <= ring.r * 1.9) {
          events.push({ type: 'ring-near-miss', index: f.ringIndex, off });
        }
      }
      // Flying well past a ring without threading it still advances the
      // route (no score), so a delivery can always be completed.
      if (after > 420 && f.ringIndex < mission.rings.length) {
        events.push({ type: 'ring-skipped', index: f.ringIndex });
        f.ringIndex++;
      }
    }

    // Ground contact.
    const ground = mission.heightAt(f.x, f.z);
    if (f.y <= ground + 2.2) {
      const spot = onStrip(mission, f.x, f.z, 0);
      const align = Math.abs(wrapAngle(f.heading - mission.strip.heading));
      const sink = -f.vy;
      if (ground < 0.5 && !spot.inside) {
        f.state = 'ditched'; f.y = 1.2;
        f.damage = Math.min(100, f.damage + 55);
        events.push({ type: 'ditched', sink });
      } else if (spot.inside && align < 0.45 && sink < 7.5 && f.speed < 58 && Math.abs(f.bank) < 0.5) {
        f.state = 'rolling';
        f.y = ground + 2.2;
        if (sink > 4.2) f.damage = Math.min(100, f.damage + (sink - 4.2) * 9);
        f.landing = gradeLanding(mission, f, spot, sink);
        events.push({ type: 'touchdown', grade: f.landing.grade, sink });
      } else if (!spot.inside && sink < 3.2 && f.speed < 40 && ground > 0.5 && Math.abs(f.bank) < 0.35) {
        // A gentle arrival on a beach or meadow: rough, but survivable.
        f.state = 'rolling';
        f.y = ground + 2.2;
        f.damage = Math.min(100, f.damage + 30);
        f.landing = gradeLanding(mission, f, spot, sink);
        events.push({ type: 'rough-touchdown', sink });
      } else {
        f.state = 'crashed';
        f.y = ground + 1.4;
        f.damage = 100;
        events.push({ type: 'crashed', sink, speed: f.speed });
      }
    }
    if (f.damage >= 100 && f.state === 'flying') {
      f.state = 'crashed';
      events.push({ type: 'crashed', sink: 0, speed: f.speed });
    }
    return events;
  }

  function gradeLanding(mission, f, spot, sink) {
    const center = clamp(1 - Math.abs(spot.across) / (mission.strip.width / 2), 0, 1);
    const zone = clamp(1 - Math.abs(spot.along + mission.strip.length * 0.18) / (mission.strip.length * 0.55), 0, 1);
    const softness = clamp(1 - sink / 6.5, 0, 1);
    const speedScore = clamp(1 - Math.abs(f.speed - 30) / 30, 0, 1);
    const total = spot.inside
      ? Math.round(100 * (center * 0.3 + zone * 0.25 + softness * 0.3 + speedScore * 0.15))
      : Math.round(28 * softness);
    const grade = total >= 88 ? 'S' : total >= 74 ? 'A' : total >= 58 ? 'B' : total >= 40 ? 'C' : 'D';
    return { grade, total, center, zone, softness, sink, speed: f.speed, onStrip: spot.inside, along: spot.along, across: spot.across };
  }

  function scoreFlight(mission, f) {
    const lines = [];
    const add = (name, points, detail) => lines.push({ name, points: Math.round(points), detail });
    add('Parcel rings', f.ringScore, f.ringsHit + ' of ' + mission.rings.length + ' threaded');
    if (f.centerHits) add('Dead-center rings', f.centerHits * 150, f.centerHits + ' through the middle');
    if (f.state === 'landed' && f.landing) {
      add('Landing (' + f.landing.grade + ')', f.landing.total * 9,
        f.landing.onStrip ? 'on the strip, sink ' + f.landing.sink.toFixed(1) + ' m/s' : 'off-strip arrival');
      add('Parcel intact', Math.max(0, 500 - f.damage * 6), 'damage ' + Math.round(f.damage) + '%');
      add('Fuel remaining', f.fuel * 4, Math.round(f.fuel) + '% in the tank');
      const timeBonus = clamp((mission.parTime - f.time) * 6, 0, 900);
      if (timeBonus > 0) add('Ahead of schedule', timeBonus, Math.round(f.time) + 's vs par ' + mission.parTime + 's');
      if (f.ringsHit === mission.rings.length) add('Perfect route', 600, 'every ring threaded');
    } else if (f.state === 'ditched') {
      add('Parcel fished out', 120, 'the mail is soggy, but delivered-ish');
    }
    const total = lines.reduce((a, l) => a + l.points, 0);
    const stars = f.state !== 'landed' ? 0 : total >= 6200 ? 3 : total >= 4400 ? 2 : 1;
    return { total, lines, stars };
  }

  /* Autopilot: a plain PD pilot good enough to fly every generated route.
     Used by the Node simulations (and offered in-game as a gentle assist). */
  function autopilot(mission, f) {
    if (f.state === 'rolling') return { pitch: 0, roll: 0, throttleDelta: -2, brake: true, flap: false };
    const ring = mission.rings[f.ringIndex];
    const s = mission.strip;
    let tx, tz, tAlt, tSpeed, desired = null;
    if (ring) {
      f._phase = 'rings';
      tx = ring.x; tz = ring.z; tAlt = ring.alt; tSpeed = 47;
    } else {
      const spot = onStrip(mission, f.x, f.z, 0);
      const gateX = s.x - Math.sin(s.heading) * 820, gateZ = s.z - Math.cos(s.heading) * 820;
      if (!f._phase || f._phase === 'rings') f._phase = 'gate';
      if (spot.along > 330 && f._phase !== 'goaround') f._phase = 'goaround';
      if (f._phase === 'final' && Math.abs(spot.across) > 85 && spot.along > -520) f._phase = 'goaround';
      if (f._phase === 'goaround') {
        if (f.y < s.alt + 140) {
          // Climb away wings-level before turning back for another try.
          return { pitch: f.speed > 52 ? 0.85 : 0.45, roll: clamp(wrapAngle(s.heading - f.heading), -0.4, 0.4),
            throttleDelta: 1.2, brake: false, flap: false };
        }
        f._phase = 'gate';
      }
      if (f._phase === 'gate') {
        tx = gateX; tz = gateZ; tAlt = s.alt + 128; tSpeed = 43;
        const nearGate = dist2d(f.x, f.z, gateX, gateZ) < 330;
        const aligned = Math.abs(wrapAngle(f.heading - s.heading)) < 0.55;
        if (nearGate && aligned && spot.along < -380) f._phase = 'final';
        else if (spot.along > -380 && spot.along < 330 && Math.abs(spot.across) < 130 && aligned) f._phase = 'final';
      }
      if (f._phase === 'final') {
        const aimAlong = clamp(spot.along + 340, -s.length * 0.18, s.length * 0.42);
        tx = s.x + Math.sin(s.heading) * aimAlong;
        tz = s.z + Math.cos(s.heading) * aimAlong;
        const remaining = Math.max(0, -s.length * 0.18 - spot.along);
        tAlt = s.alt + clamp(remaining * 0.16, 2.5, 130);
        tSpeed = clamp(26 + remaining * 0.014, 27, 40);
        // Track the centreline hard enough to beat the crosswind.
        desired = s.heading + clamp(Math.atan2(-spot.across, 75), -0.55, 0.55);
      }
    }
    if (desired === null) desired = Math.atan2(tx - f.x, tz - f.z);
    const err = wrapAngle(desired - f.heading);
    const roll = clamp(err * 1.6, -1, 1);
    const groundAhead = mission.heightAt(f.x + Math.sin(f.heading) * 260, f.z + Math.cos(f.heading) * 260);
    const safeAlt = ring ? Math.max(tAlt, groundAhead + 62) : tAlt; // glide corridor is carved clear
    let climbWanted = clamp((safeAlt - f.y) * 0.22, -7, 7);
    if (!ring && f._phase === 'final' && f.y - s.alt < 16) climbWanted = Math.max(climbWanted, -2.1); // flare
    const pitch = clamp((climbWanted / Math.max(24, f.speed)) / 0.42 + (f.speed < 30 ? -0.25 : 0), -1, 1);
    const throttleDelta = clamp((tSpeed - f.speed) * 0.12 + (climbWanted > 2 ? 0.25 : 0), -1.4, 1.4);
    return { pitch, roll, throttleDelta, brake: false, flap: !ring && f._phase === 'final' && f.speed < 40 };
  }

  function simulate(seed, routeIndex, maxSeconds) {
    const mission = makeMission(seed, routeIndex);
    const f = newFlight(mission);
    const dt = 1 / 30;
    const limit = maxSeconds || 420;
    let steps = 0;
    while (f.state === 'flying' || f.state === 'rolling') {
      stepFlight(mission, f, autopilot(mission, f), dt);
      steps++;
      if (f.time > limit) break;
    }
    return { mission, flight: f, steps, score: scoreFlight(mission, f) };
  }

  return {
    TAU, clamp, lerp, wrapAngle, headingDeg, dist2d, rng, hash2,
    ROUTES, makeIslands, rawHeight, makeMission, heightAt, onStrip,
    newFlight, stepFlight, gradeLanding, scoreFlight, autopilot, simulate,
  };
});
