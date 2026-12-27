# Dead Load design

## Concept
You run a fictional steam power station through a zombie apocalypse, keeping
the grid alive while holding the fence. Survive 14 nights to win.

The central tradeoff: more megawatts earn more supplies from the town, but the
noise draws more dead.

- Android app on Google Play, playtested as a web page first.
- Portrait, touch only. Nights last 3 to 5 minutes, with pause.

## Core loop
1. Day: repair equipment, spend scrap, assign survivors, scout for fuel.
2. Night: run the plant in real time while defending the perimeter.
3. Dawn: the town pays in ammo, parts and food based on power delivered.
4. Repeat: wear accumulates and the hordes get bigger.

## Systems
Every system competes for the same two things: attention and station power.
All plant values are invented. Nothing is taken from a real station.

| System | What you manage | What goes wrong |
| --- | --- | --- |
| Fuel | Yard stock, conveyor feed rate | Jams, wet fuel, empty yard |
| Boiler | Firing rate, drum level, steam pressure | Trips, tube leaks, shrink and swell |
| Feedwater | Pumps, control valve | Pump failure, loss of level |
| Turbine-generator | Load, breaker, sync | Vibration, trip, slow restart |
| Station power | Priority between plant and defenses | Blackout, black start |
| Perimeter | Electric fence, lights, turrets | Breaches, ammo shortage |
| Crew | Operator, mechanic, guard | Fatigue, injury, loss |
| Threats | Walkers, runners, brutes, swarms | Attacks on fence, cables, intake |

## Progression
Scrap buys repairs, spares, automation (auto level control, for one) and
defenses. Special events include storms, grid demand spikes and instrument
failures that lie to you.

If scope has to shrink, cut in this order: crew, special events, extra enemy
types. The plant and one good siege are the game.

## Ads
The game is free and every ad is optional. A player can watch one at dawn for
extra supplies, or after a loss to retry the night.

- No banners, and nothing interrupts a night.
- All 14 nights must be winnable without watching an ad.
- With no connection, the offer is hidden.

## Architecture
- TypeScript and Vite. Canvas for the map, plain DOM for controls. No engine.
- Capacitor wraps the finished web build for Android. GitHub Actions builds it.
- Everything ships inside the app and works offline, except ads.
- Saves are versioned and go through src/storage: browser storage on the web,
  native storage on Android.
- The simulation runs on a fixed tick with a seeded random generator and no
  screen code, so scripts can play thousands of nights.

| Folder | Contents |
| --- | --- |
| src/sim | Plant physics, trips, wear |
| src/combat | Enemies, defenses, damage |
| src/game | Day/night loop, economy |
| src/storage | Versioned saves |
| src/ui | Rendering, touch controls, alarms |
| src/data | Tunable numbers as JSON |
