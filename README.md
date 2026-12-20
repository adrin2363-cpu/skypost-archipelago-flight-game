# SKYPOST ARCHIPELAGO

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200) [![rank](https://make.fun/badge/best-flight-game-20261219-1200/adrin2363-cpu/skypost-archipelago-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200) [![reward](https://make.fun/badge/best-flight-game-20261219-1200/adrin2363-cpu/skypost-archipelago-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)



A parcel-plane flight game. You fly the little red mail plane over a seeded
island archipelago: thread every glowing delivery ring, mind the crosswind,
gusts and fuel gauge, then grease the landing on the destination island
strip — past the lighthouse, the hangar and the windsock — for a graded,
starred delivery report.

Three routes, three times of day:

- **Morning Mail** — 6 rings over calm water. Learn the plane.
- **Golden Hour Run** — 8 rings, a crosswind, and the sun in your eyes.
- **Dusk Squall Delivery** — 10 rings through rain and gusts, early stars
  and a sweeping lighthouse beam.

## How to play

Open `game/index.html` in a desktop browser — fully offline, no assets, no
network. You start airborne, already pointed at the first ring. The gold
ring with the light pillar is next; the compass marker, objective arrow and
route map all point the way. Centre hits pay a bonus. When the rings are
done, fly the approach: two white and two red PAPI lights means you are on
the glide slope. Touch down gently near the white marks, brake to a stop,
and collect your landing grade (S/A/B/C/D), stars and score breakdown.
Miss a ring and the route still continues — the mail must get through.

## Controls

| Input | Action |
|---|---|
| ↑ / W, ↓ / S | Pitch up / down |
| ← → | Bank and turn |
| Shift / Ctrl (or + / −) | Throttle up / down |
| Mouse move | Steer (gentle stick) |
| Mouse wheel | Throttle |
| F (hold) | Flaps — slower, safer approaches |
| Space (hold) | Wheel brake on the ground |
| C | Chase view ⇄ cockpit view (full instrument panel) |
| A | Autopilot assist on/off |
| P / Esc | Pause |
| M | Sound on/off |
| R | Restart route |
| 1 · 2 · 3 / Enter | Pick a route on the title screen |

The HUD always shows **ALT / SPD / HDG**, a compass strip, score, rings,
clock versus par, fuel, hull and throttle bars, and a route minimap. The
cockpit adds airspeed, attitude, altimeter, heading and fuel gauges, a
vertical-speed tape, warning lamps, a turning yoke and your parcel
manifest. Engine, wind, ring chimes and landing thuds are synthesized with
WebAudio — no sound files.

Under the hood: `game/logic.js` is the pure, deterministic core (seeded
terrain, missions, flight model, ring capture, landing grades, weather,
scoring, autopilot) shared by the browser and the tests; `game/game.js`
renders it with a projected low-poly terrain mesh, billboard clouds and
pines, a detailed chase-view aircraft and the cockpit. Run
`node main.ts` (Node 22, no dependencies) to execute the logic assertions
and 120 full autopilot missions, then package `out/` with the game,
screenshots, `report.txt` and `dossier.json`. Set `MAKEFUN_OUTPUT_DIR` to
choose a different output directory.

## Screenshots

- [Chase flight — golden hour ring run](screenshots/1-chase-flight.jpg)
- [Title screen and route cards](screenshots/2-title.jpg)
- [Cockpit final approach](screenshots/3-cockpit-landing.jpg)
- [Delivery results](screenshots/4-results.jpg)

Built for the make.fun bounty
[“Make the best flight game”](https://make.fun/bounty/best-flight-game-20261219-1200).
Original art and code; MIT licensed.
