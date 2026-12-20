# SKYPOST ARCHIPELAGO

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200) [![rank](https://make.fun/badge/best-flight-game-20261219-1200/adrin2363-cpu/skypost-archipelago-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200) [![reward](https://make.fun/badge/best-flight-game-20261219-1200/adrin2363-cpu/skypost-archipelago-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

Fly the North Cove postal route in a canvas-drawn, self contained archipelago flight game. Choose a calm sunrise, golden hour crosswind, or rainy dusk squall. Thread five glowing delivery rings, manage the aircraft's speed and fuel, and bring the parcel plane down on the island runway for a graded report.

## Controls

- **Arrow keys / WASD:** bank and pitch
- **Space:** throttle
- **Shift:** brake
- **C:** switch between chase and cockpit view
- **P / Esc:** pause
- **R:** restart the selected route
- **Enter:** select / begin / fly again
- **Mouse:** choose a route or start from the title screen

## Run

Open `game/index.html` in a desktop browser. The game uses only local HTML, CSS and JavaScript. Its WebAudio effects are synthesized in the browser; the game makes no network requests.

Run `node main.ts` from any directory with Node 22 or newer to check the deterministic flight model and build `out/`. Set `MAKEFUN_OUTPUT_DIR` to choose a different package directory.

## Showcase stills

Append `?scene=title`, `?scene=chase`, `?scene=cockpit`, or `?scene=results` to the game page for deterministic screenshots.
