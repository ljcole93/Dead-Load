# Dead Load design

## Concept
A 3D first-person survival game set inside a fictional steam power station. You
walk the plant, run it from the control room, fix it by hand, and keep the dead
out.

The plant is old and starts cold and dark, and you bring it up alone. The town
has no power until you bring the station online. The town turns that power into
resources, and those improve both the town and the plant so that both survive.
That is the goal of the whole game.

There is no final night. The nights keep coming and get harder, and the game
lasts as long as you survive.

The central tradeoffs:
- More megawatts earn more supplies from the town, but the noise draws more dead.
- You can't watch the board, fix equipment and hold a door at the same time.

Platform:
- Android app on Google Play, playtested as a web page first. A PC version for
  Steam follows once that is released (milestone 10).
- Landscape, touch only: left thumb moves, right thumb looks, buttons to use
  and attack. Playable offline.
- Nights last 5 to 8 minutes, with pause.

## Core loop
1. Day: repair equipment, spend scrap, assign survivors, meet the fuel truck.
2. Night: run the plant, answer casualties and defend the station in real time.
3. Dawn: the town pays in ammo, parts and food based on power delivered. What
   it can pay goes up in the steps under "The town".
4. Repeat: wear accumulates and the hordes get bigger.

## The town
All of these numbers are invented.

- **Plant:** 3 MW flat out. Up to 0.5 MW runs its own fans, pumps, fence and
  lights, so 2.5 MW reaches the town.
- **Burn:** about 2 short tons of chipped wood a megawatt-hour, so about 50 tons
  on a typical night at 2 MW and 73 flat out. The diesel tank holds 1,500 gallons.
- **People:** about 2,500 in 1,000 homes before. Now about 300 live behind a wall,
  and it can grow to about 900. About 150 can work, and 40 of them gather and
  chip wood, which is why more power brings more fuel.
- **Guards:** one or two at first, up to about six.

| Power to the town | What it runs | What comes back |
| --- | --- | --- |
| 0.5 MW | Water, clinic, cold storage, radio, wall lights | The town survives, and the least load of wood arrives |
| 1 MW | Sewage, kitchens, rationed power to homes | Food, and more survivors |
| 1.7 MW | Machine shop, ammo reloading, sawmill, chipper | Ammo, parts, more wood |
| 2.5 MW | Greenhouses, heated halls, full workshops | Surplus, upgrades, guards to spare |

## Systems
Every system competes for the same things: attention, time to walk there, and
station power. All plant values are invented. Nothing is taken from a real
station. docs/BEHAVIORS.md says how the plant must react.

| System | What you manage | What goes wrong |
| --- | --- | --- |
| Fuel | Yard stock, conveyor feed rate | Jams, wet fuel, empty yard |
| Boiler | Firing rate, drum level, steam pressure | Trips, tube leaks, shrink and swell |
| Feedwater | Pumps, control valve | Pump failure, loss of level |
| Turbine-generator | Load, breaker, sync | Vibration, trip, slow restart |
| Station power | Priority between plant and defenses | Blackout, black start |
| Perimeter | Electric fence, lights, turrets, doors | Breaches, ammo shortage |
| Crew | Operator, mechanic, guard | Fatigue, injury, loss |
| Threats | Walkers, runners, brutes, swarms | Attacks on fence, cables, intake |

## Fuel
The plant burns chipped waste wood that the town gathers from trees, pallets and
wrecked houses. It gets wet, jams and leaves ash. A typical night takes about 50
tons.

- **Delivery:** by day, a town truck comes in through the gate and drives around
  the building to the fuel yard.
- **How much:** the more power sent to the town the night before, the more fuel
  arrives, as more of the town can gather and chip wood. There is always a
  minimum load, so one bad night can't leave the plant with nothing to burn.
- **Wet or dry:** loads that come in the rain go on the wet pile. The rest go on
  the dry pile.
- **At night:** the conveyor feeds the bin by itself and the pile shrinks, faster
  at high load. The player only goes out to clear a jam or switch piles.

The truck, the deliveries and the shrinking pile come with the day phase in
milestone 5.

## Moving and working
- The control room board shows the whole plant and runs most of it. It can't
  fix anything.
- A handheld shows load, pressure, drum level and the newest alarm anywhere.
- Equipment has hands-on controls: turn a valve, start a pump, throw a breaker,
  clear a jam, read a gauge. Each takes a few seconds and ties up your hands.
- The plant has as many valves as a real one would, but the player can turn only
  a few. A valve gets a Use button only if turning it moves a gauge within
  seconds and leaving it wrong costs something. Those wheels are pale. The rest
  are for show, dark and chained.
- Every pipe runs from one machine to another, so the player can learn the plant
  by following them.
- The generator is connected by hand, at the breaker on the turbine floor.
- The boiler is a fluidized bed: a bed of hot sand that wood burns in, held up by
  air from below. Four fans serve it. The ID (induced draft) fan draws the gas
  out and holds the furnace draft, and no other fan starts without it. The
  primary air fan fluidizes the bed. The secondary air fan burns off the gas
  above it. The FGR (flue gas recirculation) fan takes some gas back under the
  bed, which keeps it cooler. Losing the ID or primary air fan trips the boiler.
  Losing the other two costs smoke, or a bed hot enough to wear the boiler.
- Two startup burners on diesel warm a cold bed until it will light wood, and
  then go off. The bed stays hot for about two minutes after a trip, so a quick
  restart needs no burner. They share one diesel tank with the backup generator.
  docs/BOILER.md has the layout and what is still to be built.
- The feed pumps and the ID and primary air fans run on variable speed drives. Each has its
  drive close by, in the motor controller cabinet, with an overload inside, and a
  breaker in the electrical room's switchgear. Either can
  trip, and each is reset only where it is. Nothing is started or stopped at a
  machine: a pump or a fan on a drive is started and stopped at its drive or the
  board, and a fuel feeder at the board. A tripped motor is reset, then started
  at its drive: the board can't start it until it has been. One that stopped for
  any other reason starts from the board. Each drive's switch is on REMOTE or
  LOCAL. Start or Stop at the drive turns it to LOCAL, and then the board can
  neither start nor stop that motor, though a trip still stops it and its speed
  still follows the plant. It is turned back to REMOTE at the drive. No alarm or
  words on the board or the handheld say which it was: the player has to look.
  An overload trip lights the controller's amber lamp. A tripped breaker
  cuts the controller's power, so the lamp stays dark, and the breaker's handle
  rests halfway. In a blackout the lamp is dark for both.
- A drive's keypad shows the motor's speed in rpm, with Hz, amps, torque, DC bus
  volts and the demand in percent, and LOCAL or REMOTE at the top. After an
  overload trip it says "Motor overload" with the speed it stopped at. With the breaker out, or in a blackout,
  the screen and the lamps are all dead.
- Speed follows demand: the fans the primary air, the pumps the feedwater. A pump alone at
  the most feedwater is at 100%, and two running share the work and turn slower.
  The screen, the shaft and the pitch of the sound all show it. It
  is a reading only: the feedwater valve still sets the flow.
- Each feed pump has a mechanical gauge on its outlet, ahead of its own check
  valve, so it shows that pump alone and works in a blackout. A running pump holds
  it a little above boiler pressure. Stopped or tripped, it drops right down.
  Running with little water getting away, it stands higher than usual, which
  points at the feedwater valve and not the pump.
- With no power, every lamp goes out and emergency lights light the ways out until
  the batteries run down. Signs can always be read. The backup generator starts by
  hand, in the electrical room.
- Pushing the move stick past its edge sprints, mostly forward only. Stamina
  limits it and comes back when you ease off. You can't sprint while working on
  equipment. From milestone 4, sprinting makes noise that draws the dead.
- Tap to start a hands-on job. You can look around while you work. Walking away
  or tapping Let go stops it partway, and you can pick it up again later.
- Machines give signs you can see and hear: steam, smoke, vibration, a pump
  winding down. An experienced player finds trouble before the alarm does.
- A casualty always has a sign, a place, a fix and a price for ignoring it.

## The station
An invented layout that serves the game. It must not copy any real plant.

| Area | What is there | Why you go |
| --- | --- | --- |
| Control room | Board, alarms, safe room | See everything, set load |
| Turbine hall | Turbine, generator, condenser, oil | Vacuum, vibration, breaker |
| Boiler house | Boiler, drum platform, feeders, fans | Level, fuel jams, leaks |
| Pump room | Feed pumps, valves | Loss of feedwater |
| Electrical room | Switchgear, backup generator | Blackouts, fires, power priority |
| Fuel yard | Dry and wet wood piles, conveyor | Outdoors and exposed |
| Fence line | Gate, lights, fence | Defense |

Every area has at least two ways in, so the player can't be trapped by one door
and the dead can't be stopped by one either.

The station has several levels joined by stairs. The control room is raised and
overlooks the turbine hall. A walkway leads from it to the boiler house, where
two flights and a landing climb to the drum platform, 13.2 m up on top of the
boiler and over the 11 m walls, with a view into the fuel yard. The stack, at
26 m, is taller again. Railings stop falls.

## Progression
Power sent to the town becomes resources at dawn, in the four steps under "The
town": survival, then food and people, then ammo and parts, then surplus. With
scrap, they buy more reliable electronics and automation (a better level
controller, then automatic firing), armed guards (one or two at first, up to
about six), better equipment, a steadier grid, repairs, spares and defenses.
Special events include storms, grid demand spikes and instrument failures that
lie to you.

If scope has to shrink, cut in this order: the operator and mechanic, special
events, extra enemy types. Keep the armed guards. A small plant that works and
one good siege are the game.

## Ads
The game is free and every ad is optional. A player can watch one at dawn for
extra supplies, or after a loss to retry the night.

- No banners, and nothing interrupts a night.
- No night ever needs an ad to survive it, however far you get.
- With no connection, the offer is hidden.

## Look
Grounded and semi-realistic: it should look like a real power station, though a
fictional one. Believable materials with wear, light that falls and casts
shadows, and equipment with the detail of the real thing. Not photorealism, which
a phone can't run well. Dark nights and strong light from lamps and fires. Fog
and darkness set the mood and hide distance, which also keeps it fast. Lit alarm
red and warning amber are used only for alarms and warnings. Painted signs may
use muted red, orange and yellow, never lit, and never within a hand's width
(10 cm) of a real lamp.

Art is original or CC0, with no real brands. Textures are muted, so that lamps,
alarms and warnings stand out. Names and sound stay original.

Every room, both yards, the fence and the outside walls have this look, and it is
the only one. If it can't be loaded, the loading screen says so and offers to try
again. The night never starts in an empty world.

Out of doors the walls are ribbed sheet on a concrete plinth, the fuel is waste
wood in a dry pile and a darker, shining wet one, and the fence is one section
between each two posts, so that one can be knocked down by itself. The only light
at night is the yard lamps, the fence lights and a faint moon.

A room has up to three real-time lamps with shadows, which move to
wherever the player is. All other light is worked out once and kept in the
surfaces, in three parts: the sky's, the lamps' and the emergency lights'. So the
lamps can go out, and the emergency lights shine only in a blackout. Soft dark
edges where things meet are worked out once too. The limit is about 100 draw calls
and 100,000 triangles, shadows included.

Every room and character is made ready behind a loading screen, and the night
waits for it. Doing it when something first comes into view stops the game for a
moment. A room behind shut doors is not drawn at all, and nor is most of what is
off the screen. The control room and the turbine hall see each other through the
windows, but only while a window is in view. Of a room seen from outside it, only
what could show through an open doorway or a window is drawn.

A pipe or duct is painted by what it carries, the same in every room: steam,
water, cooling water, oil, air, smoke or chemicals. All are muted.

Steam blows out of the safety valves' pipes, over the roof, for as long as the
valves are lifted. Its settings are in src/data/steam.json.

The plant shows what it is doing. Shafts turn and machines tremble while they
run, more when worn. The stack's smoke is a faint wisp from a good fire and dark
and thick with too little air. The town's lights come on along the horizon as
power reaches it. Their settings are in src/data/signs.json.

## Architecture
- TypeScript, Vite and Three.js. No physics engine: the player and enemies are
  simple shapes that collide with walls and boxes.
- three.quarks draws the steam and the smoke.
- Plain DOM for menus, the handheld and touch buttons, over the 3D view.
- Capacitor wraps the finished web build for Android. GitHub Actions builds it.
- Everything ships inside the app and works offline, except ads.
- Saves are versioned and go through src/storage: browser storage on the web,
  native storage on Android.
- The simulation runs on a fixed tick with a seeded random generator and no
  screen code, so scripts can play thousands of nights. The 3D world reads it
  and sends it actions. It never decides how the plant behaves.
- The layout is data: areas, walls, doors and equipment on a grid, checked by
  tests. Every piece of equipment must be reachable on foot.

| Folder | Contents |
| --- | --- |
| src/sim | Plant physics, casualties, trips, wear |
| src/combat | The dead and the way they find, the defenses, damage. No screen code, as in src/sim |
| src/game | Day/night loop, economy |
| src/world | 3D scene, player movement, collision, interaction |
| src/storage | Versioned saves |
| src/ui | Board, handheld, touch controls, alarms |
| src/data | Tunable numbers and the station layout as JSON |

## Speed on a phone
Starting limits, to be adjusted after testing on a real phone:
- At least 30 frames a second on the owner's phone.
- Around 100 draw calls and 100,000 triangles in view.
- Repeated parts are instanced. Only a few lights are live at once.
- Lower the resolution before dropping frames.
