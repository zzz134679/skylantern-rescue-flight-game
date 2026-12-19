# SKYLANTERN RESCUE 云灯救援 — Ride the Wind Currents: 12 Missions × 5 Airspaces, 4 Aircraft, Ring Runs, Rescues, Storm Gates, Lit Landings, 24 Trophies

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/zzz134679/skylantern-rescue-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/zzz134679/skylantern-rescue-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

An original flight game for the make.fun bounty
[Make the best flight game](https://make.fun/bounty/best-flight-game-20261219-1200).

## The idea: the fast line is the wind's line

Glowing **wind currents** stream across every airspace like rivers of air.
Fly inside one and it **boosts your speed, lifts you over the ridges and
sips fuel back into the tank** — chain currents through the golden rings to
keep the boost alive. You open already flying, on autopilot, straight into
the first current and the first ring; any key or drag hands you the controls.

- **12 campaign missions** across **5 airspaces** (Dawn Coast, Ember Canyon,
  Snow Peaks, Night City, Storm Islands): ring courses, balloon/climber/
  shipwreck **rescues** with slow-pass pickups and lit-runway deliveries,
  lantern-crate drops, storm gates in gusting wind, and a dusk finale landing
- **4 aircraft** to unlock with campaign stars (Sparrow trainer, Kestrel
  racer, Albatross rescue, Comet jet), each with its own speed, turn, tank,
  hull and stall behaviour
- **4 modes**: Campaign, Ring Rush (90-second ring chase), Rescue Ops
  (endless callouts), Free Flight (sightseeing, no timer)
- **24 trophies**, star ratings with par times, score, saved progress
- A real flight model: throttle discipline, bank-to-turn, stall with nose
  drop and warning, fuel burn, hull damage, storm gusts, gentle-vs-hard
  landing judgement on a lantern-lit runway with approach lights
- Chase **and cockpit** cameras; lit instrument panel (airspeed, attitude
  ball, altimeter, fuel/hull, throttle quadrant), compass tape with target
  bug, speed/altitude tapes, minimap with current threads, flight-path marker
- Procedural terrain and scenery (coast, gorge, snow range, lit city towers,
  storm islands, lighthouses, turbines, boats, clouds), synthesized WebAudio
  engine/wind/effects, keyboard + mouse + touch — **zero network requests**,
  plays offline from static files

## Controls

`←` `→` roll · `↑` climb · `↓` descend · `Shift`/`Ctrl` throttle ·
`Space` brake · `C` camera · `M` mute · `R` restart · `Esc` hangar.
Drag to steer, wheel for throttle; touch drag plus on-screen throttle.

## Play

Serve `game/` with any static server and open it in a desktop browser:

```sh
python3 -m http.server -d game 8127
# open http://localhost:8127/
```

## Layout

- `game/` — the playable game (`index.html` + `src/style.css` + ES modules:
  `data.js` the 5 airspaces, 4 aircraft, 12 missions, 24 trophies;
  `world.js` deterministic terrain, runway and scenery; `render.js` the
  software-3D chase/cockpit view, currents, rings and instrument HUD;
  `audio.js` synthesized engine, wind and effects; `game.js` flight model,
  missions, modes, achievements and the hangar)
- `screenshots/` — 4 real browser renders: riding a current through the
  golden ring, a night-city balloon rescue, a cockpit final approach, and
  the hangar/mission board (cover first)
- `main.ts` — Node 22 entry program: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` via `vendor/makefun-game.ts`
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged
- `LICENSE` — MIT
