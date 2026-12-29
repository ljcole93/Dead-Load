# Boiler, step 1

**Approved by the owner 2026-12-29**: all 14 items, the board, the layout, the
switchgear doors and the diesel plan, with these three changes. The pictures were
made before them and have not been redone.

1. Bed temperature is in °F and furnace draft in inches of water (a small
   negative figure is good), not percent. Invented numbers, in src/data. O2 stays
   in percent.
2. The oil pipe in the electrical room runs high, clear of the batteries, the
   room fan and louver, and the signs on that wall (merged in #77).
3. On the smallest phone the Controls page's "Feedwater" touches "150%": give it
   room.

The owner also approved new drive cabinets (keypad, disconnect, no round
ammeter) for all drives, to be built by another session later. So items 2 and 5
use whatever cabinet art/parts.py has at the time.

Drawings and a mock-up only. No game code has changed. All numbers are invented.
Sources of the pictures are in source/.

## Layout

![Layout](layout.png)

- Nothing that is there now moves. The two fans there today are only renamed.
- **Secondary air fan:** north-east corner, drive beside it. Its duct runs to the
  north face of the boiler, with a riser up the face for the tertiary ports.
- **FGR fan:** south wall, drive beside it. It takes gas from after the ID fan,
  runs 4.6 m up over the west way, and blows into the primary air duct.
- **Burners A and B:** on the two boiler faces that look at each other across the
  gap, where the boiler already has two round plates.
- **Oil pump:** south-east corner. The pipe leaves the fuel day tank, runs along
  the south wall and then 3 m up to both burners.
- **Walking room:** the gap between the boiler halves goes from 7 m to 6 m. I
  worked out the narrowest point on the way from the fuel yard door to seven
  places, on a 0.1 m grid of the ground floor: none of them gets narrower.
- **Breakers:** the switchgear has no spare breaker door. Its second metre from
  the north has five spare drawers: they become two half-height breaker doors,
  "Secondary air fan F-3" and "FGR fan F-4", with handles like the other four.
  That leaves no spare drawer there. The oil pump takes a spare door in the motor
  control center.

## Equipment, item by item

All approved. "Guides" is what public sources say this kind
of boiler usually has. I could only read search summaries of them: this session's
network settings block the sites themselves.

| # | Item | What shows | Guides | Sources |
|---|------|-----------|--------|---------|
| 1 | Secondary air fan | Fan, duct, tertiary riser | Air above the bed, apart from the air under it | [a], [b] |
| 2 | Its drive | Cabinet with screen, ammeter, lamp | As the other fans in this game | |
| 3 | Its breaker | Half-height switchgear door | As the other fans in this game | |
| 4 | FGR fan | Fan, long duct from the ID outlet | Recirculated gas holds the bed temperature | [c], [d] |
| 5 | Its drive | Cabinet | As above | |
| 6 | Its breaker | Half-height switchgear door | As above | |
| 7 | Burners A and B | Burner body, firing down onto the bed | Oil or gas startup burners, over the bed or in the air duct | [e], [f] |
| 8 | Igniter and flame scanner, one each per burner | Small box and cable on the burner | Scanners, as flame rods don't suit oil | [g] |
| 9 | Sight port beside each burner | Round glass port that glows | Ports to watch the burners | [a], [h] |
| 10 | Burner oil pump | Small pump and motor | An oil train with a strainer and shutoff valves | [h] |
| 11 | Oil valves | Hand valve at the tank and at each burner, shutoff valve at each burner, strainer and pressure gauge at the pump. All dark and chained: none is turned by hand | As above | [h] |
| 12 | Windbox | A plate band low on the boiler where the primary air enters | A plenum under the bed | [b] |
| 13 | Bed temperature probes | A few small heads on the casing at bed level | Fuel is locked out below a minimum bed temperature | [a] |
| 14 | Bed drain | A short chute to the ash hopper | Bed material is drained from below | [i] |

Burner air is taken from the primary air inside the casing, so nothing is drawn
for it and the secondary fan isn't needed to light.

**Left out, and why**
- Burner in the air duct: the other common way, but no flame to see.
- Gas burners: the station has diesel.
- Sand silo and sand feed, bed ash cooler: nothing in the game would use them.
- Second oil pump, oil return line, atomizing air, scanner cooling fan: more
  pipes with nothing to do yet.
- Cyclone and loop seal: those belong to the circulating kind of bed.

Sources:
[a] [FM Global, fluidized bed boilers](https://www.fm.com/FMAApi/data/ApprovalStandardsDownload?itemId=%7B38881401-5334-4C05-967D-967719B9DCB5%7D) ·
[b] [POWER, FBC control strategies](https://www.powermag.com/fbc-control-strategies-for-burning-biomass/) ·
[c] [Riley Power, biomass combustion](https://www.babcockpower.com/wp-content/uploads/2018/02/biomass-combustion-technologies.pdf) ·
[d] [US patent 11,047,568](https://patentimages.storage.googleapis.com/48/8f/b0/f7b18f26cabc63/US11047568.pdf) ·
[e] [Andritz, start-up burners](https://andritz.com/products-en/pulp-and-paper/pulp-production/kraft-pulp/chemical-recovery/burner-solutions/start-up-and-load-burners) ·
[f] [ScienceDirect, fluidized bed boilers](https://www.sciencedirect.com/topics/engineering/fluidized-bed-boiler) ·
[g] [NFPA 85 excerpt](https://docinfofiles.nfpa.org/files/AboutTheCodes/85/85_F2018_BCS_FBB_FD_FRStatements.pdf) and general burner safety summaries ·
[h] [UFGS boiler specification](https://nibs-s3-wbdg3-production.s3.us-east-1.amazonaws.com/FFC/DOD/UFGS/UFGS%2023%2052%2030.01%2010.pdf) (general, not this kind of boiler) ·
[i] [Babcock & Wilcox, bubbling beds](https://www.babcock.com/products/bubbling-fluidized-bed-boilers)

## The board

| | 640 x 360 (smallest) | 844 x 390 |
|---|---|---|
| Boiler (new page) | ![](board-boiler-640x360.png) | ![](board-boiler-844x390.png) |
| Controls | ![](board-controls-640x360.png) | ![](board-controls-844x390.png) |
| Machines | ![](board-machines-640x360.png) | ![](board-machines-844x390.png) |
| Alarms | ![](board-alarms-640x360.png) | ![](board-alarms-844x390.png) |

At 640, 667, 780 and 844 wide, on all four pages, every button is at least 44 px
each way and at least 4 px from the next, and no words are cut off. The trend
lines and readings in the pictures are stand-ins.

**What moved to make room**
- A new **Boiler** page: the four fans, the three air settings, purge and the two
  burners. Each fan's start button is on the same row as its setting.
- **Light fire** is gone: the burners light the fire.
- Controls keeps load, fuel and feedwater. Machines gets the oil pump.
- The page panel now runs the full height, with the small gauges under the
  trends, so the trend charts are smaller.
- "Furnace" is now **Bed temp**, with a mark where wood will light. New: **O2**,
  **Draft**, **Diesel**. "Leave board" is now "Leave".
- Approved change: Bed temp in °F and Draft in inches of water, not the
  percentages in the pictures.

## Startup order

1. Backup generator.
2. ID fan.
3. Primary air fan, feed pump, conveyor.
4. Purge.
5. Oil pump, then burners A and B.
6. Wait for the bed temperature to reach the mark.
7. Feeders. The wood lights and the burners go off.
8. Turbine, breaker and load, as now.

The secondary and FGR fans can be started any time after the ID fan. You want the
secondary fan before high load, or it smokes.

## How long a start takes

| | Now | Would be |
|---|---|---|
| Cold, to the town powered (scripted operator, a press every 2 s) | 1:47 | about 2:20 |
| Cold, to full load | 5:09 | about 5:45 |
| Warming the bed | none | about 40 s with two burners, 80 s with one |
| Hot, to the fire back in | about 10 s of purge, then light | about 10 s of purge, then feeders |

"Now" is measured. "Would be" is an estimate until step 2 is built. The limit is
a minute longer than now for a cold start with both burners.

The bed would stay hot enough for wood for about 2 minutes after a trip. Inside
that, no burner is needed, which is why a hot restart is quicker.

## Diesel

- A full tank is 100%. A cold start uses 25%, whether on one burner or two.
- The backup generator uses 1% each game hour (20 seconds), so 12% a night.
- A normal night, one cold start and the generator on all the way, uses 37%.
- Four cold starts and the generator on all night is more than a tank.

**Refilling (approved):** the tank is full at the start of each night for
now. When the day phase comes (milestone 5), the town's truck brings diesel with
the wood.

## Notes for the builder

Line numbers are at main db29c2c. Test run before any change: 52 files, 543
tests, all passing. `npm run balance` before: town powered 1:47, full load 5:09,
0 trips, drum level 35% to 68%, wear 22%, power sent 387. With casualties (100
shifts): 3.3 casualties, 0.8 trips, power sent 264 (worst 92). The pull request
needs these and the figures after, with why, and the owner's `tests-approved`
label (say so in it; never set it).

### Files and lines

This is pull request 1 of 3: how it behaves, and the board. Burner, pipe, flame
and sound are 2; the two new fans' models, ducts, drives and breakers are 3.
The renames are all in 1.

- `src/sim/plant.ts`: types 10-33; `NOTHING_BROKEN` and `NO_BREAKER_TRIPPED`
  170-185; `runningPlant` 194; `coldPlant` 258; `fansOn` 276; `NEEDS_POWER` 279;
  `boilerTripCause` 297; `whyNot` 316 (`lightFire` 334, feeders 338); `lightFire`
  401; `heatMade` 484; `motorSpeeds` 502; `readPlant` 522; `stepPlant` 618 (air
  625). Numbers go in `src/data/plant.json`.
- `src/sim/casualties.ts` 9-19 and `src/sim/jobs.ts` 121: lists of motors and
  fans. `scripts/operator.ts` 43-44 and its `press` (ID fan first, then burners,
  wait for the bed, then feeders).
- `src/ui/board.ts`: gauges 50-60 ("Furnace" 57), pages and tabs 187-193.
  `boardPages.ts`: `LAYOUT` 54-63, `createControls` 14. `boardActions.ts`:
  `SWITCHES` 127-151. `style.css`: the mock-up's changes are the `<style>` block
  of source/board.html. `testPlant.ts` 40-41.
- Names used as keys (rename together): `src/data/map.json` 139-142 (breakers)
  and 191-196 (fans, controllers), `jobs.json` 25-30, `sounds.json` 20-28,
  `signs.json` 5-6, `boiler-house.json` `conduits`, `electrical-room.json` words
  ("Air fan|F-1", "Exhaust fan|F-2"), `safety-signs.json` 18 (LP-2 card),
  `art/electrical_room.py` `HANDLED`, `BAYS`, `CUBICLES` (44-73), `jobs.ts`,
  `src/world/soundMix.ts` 47-100 (keys only).
- For pull requests 2 and 3: `art/electrical_room.py` bay 2 is `BAYS` line 51;
  motor control center spares are `WEST_SIDE` 447 (the oil pump can take the
  first 3-part "Spare"). `art/boiler_house.py` 50 already draws a round
  "lighting-up burner" plate on the boiler faces at x 5.55: the burners go there.
- Also: `scripts/shot-board.ts` 108-138 presses "Light fire" and reads the
  "Furnace" gauge; `scripts/shot.ts` 167 and 943 press "Leave board".
- Unit tests that use the names or `lightFire`: boiler-house, breakers, board,
  controller, drives, fire, jobs, pipes (137), power, shift, signs (113), trips,
  turbine-floor, alarms.

### Locked tests

Change only the fan names, the fan order, and fires lit without burners.

- `station-power-and-cold-start`: names (`POWERED` 30, 51-53, 78, 87, 99-100,
  164); the "fire" job (103) becomes oil pump and burners, with a wait for the
  bed before "feed the fire"; 138 and 166 use `lightFire`.
- `fire-and-air`: `relight` (71) and 86-92 use `lightFire`.
- `trips-and-restarts`: 54, 122, 126.
- `first-four-casualties`: 134-135 and the fan test 142 (ID before primary).
- `tripped-breakers`: names at 11.

### Traps

- **`terms.test.ts`:** a plain "air fan" in `OLD` also matches "Primary air fan"
  and "Secondary air fan". It needs `(?<!primary |secondary )air fan`, or the
  like. "exhaust fan" is safe to add as it is.
- **Behavior 35's test** leaves out one job at a time and expects nothing after
  it. Burners alone must not make pressure a player can see (0.03), or leaving
  out the feeders fails it.
- **`runningPlant`** is the start of most locked tests. Give it the secondary
  and FGR fans running and set so that its readings stay as they are today,
  and keep `setAir` working the primary air, so behaviors 5 and 46 need no edit.
- The board's fit check (`badFits` in shot-board.ts) finds cut-off words, not
  words that touch. That is how "Feedwater" against "150%" passed. For the fix,
  try 48 px for − , + and Auto on that page (not tried).
- Electrical room pipe: the cable tray is at 2.87, the two diesel pipes at 3.2
  and 3.3, the generator's exhaust pipe at 3.2 along x 18, the ceiling 3.8. The
  drawing had the new pipe at 3.05. About 3.5 at z 29.75 should clear all of it
  (not tried in the game).
- Art: the plates are found by their place in the list, so run the art script
  again after changing words (`bpy==5.3.1`; not tried in this session).
  `breakers.ts` says four handles; there will be six, and the half-height door
  needs its own layout in `src/data/doors.json`.
- The sites behind the sources are blocked by the network settings, and the
  project allows no subagent but the reviewer.

### Numbers

Invented. From step 1, and approved where the text above states them:

- Bed warm-up from cold: about 40 s with both burners, 80 s with one. A cold
  start may be at most about a minute longer than now.
- The bed stays hot enough for wood for about 2 minutes after a trip.
- Diesel: tank 100%; 25% per cold start on one burner or two; backup generator
  1% per game hour (20 s, from `night.json`).
- source/times.ts gave, with instant presses and no burner heat: town at 90 s
  now, 134 s with a 45 s wait, 146 s with 60 s.

Suggestions only, not worked out or shown to the owner:

- Bed: cold 70 °F, wood lights at 900 °F, normal 1550 °F, faster wear above
  1750 °F.
- Draft: normal -0.5 in. of water, 0 with the ID fan stopped.
