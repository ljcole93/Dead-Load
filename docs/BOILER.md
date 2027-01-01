# The fluidized bed boiler

Approved by the owner 2026-12-29: the layout, the equipment, the board, the
startup order and the diesel plan. All numbers are invented and in
`src/data/plant.json`. How it behaves is rows 55 to 61 of BEHAVIORS.md.

It is built in four pull requests:

1. How it behaves, and the board (done).
2. A taller furnace, with room for overfire air (done).
3. Burners, oil pump and pipe, flame and sound.
4. The secondary and FGR fans: models, ducts, drives and breakers.

Until 3 and 4, the board alone runs the oil pump, both burners and the
secondary and FGR fans. They have no jobs, drives or breakers and can't break
down, so nothing sends the player to a machine that isn't there. When 4 gives
the two fans drives, add them to `Motor` and `Equipment` in `src/sim/plant.ts`,
and to `CASUALTIES` in `casualties.ts`.

## Heights

Approved by the owner 2026-12-29, in metres from the boiler house floor. The
floor plan of the boiler stays as it was.

| What | Height |
|---|---|
| Boiler, both halves and the middle | 13 |
| Underside of the boiler's middle, over the aisle | 4.6 |
| Drum platform, with the drum, sight glass, gauges and safety valves | 13.2 |
| Landing on each of the two ways up to the platform | 8.4 |
| Stack | 26 |

Inside, from the bottom: windbox 0.4 to 1.6, bed 1.6 to 2.6, oil burners at
about 3.4 on the two faces over the aisle, angled down onto the bed, secondary
overfire air ports in a row at 4.5, tertiary ports in a row at 6.6, and the rest
is room for the gas to finish burning, about 2 seconds of it. The ports are on
the east and west faces and stay shut until the fans have models.

Each way up is two flights and a landing: beside the walkway to 8.4 m, then
back along the boiler's face to the platform. The fuel belt goes round the south
end of the boiler to reach the bin.

## Layout

- Nothing below moves the machines on the floor.
- **Secondary air fan:** north-east corner, drive beside it. Its duct runs to
  the north face of the boiler, with a riser up the face for the tertiary ports.
- **FGR fan:** south wall, drive beside it. It takes gas from after the ID fan,
  runs 4.6 m up over the west way, and blows into the primary air duct.
- **Burners A and B:** on the two boiler faces that look at each other across
  the gap. `art/boiler_house.py` already draws a round lighting-up burner plate
  there, at x 5.55 and 3.4 m up. The south half is the north half's model turned
  round, so that each looks at the aisle.
- **Oil pump:** south-east corner. The pipe leaves the fuel day tank, runs along
  the south wall and then up to both burners.
- **Walking room:** at 3.4 m the burners are over head height, so the gap
  between the boiler halves stays as it is.
- **Breakers:** the switchgear's second metre from the north has five spare
  drawers. They become two half-height breaker doors, "Secondary air fan F-3"
  and "FGR fan F-4", with handles like the other four. The oil pump takes a
  spare door in the motor control center.

## Equipment

| # | Item | What shows | Pull request |
|---|------|-----------|--------------|
| 1 | Secondary air fan | Fan, duct, tertiary riser | 4 |
| 2 | Its drive | As the other fans | 4 |
| 3 | Its breaker | Half-height switchgear door | 4 |
| 4 | FGR fan | Fan, long duct from the ID outlet | 4 |
| 5 | Its drive | As the other fans | 4 |
| 6 | Its breaker | Half-height switchgear door | 4 |
| 7 | Burners A and B | Burner body, firing down onto the bed | 3 |
| 8 | Igniter and flame scanner, one each per burner | Small box and cable on the burner | 3 |
| 9 | Sight port beside each burner | Round glass port that glows | 3 |
| 10 | Burner oil pump | Small pump and motor | 3 |
| 11 | Oil valves | Hand valve at the tank and each burner, shutoff valve at each burner, strainer and pressure gauge at the pump. All dark and chained | 3 |
| 12 | Windbox | A plate band low on the boiler where the primary air enters | 2 (done) |
| 13 | Bed temperature probes | Small heads on the casing at bed level | 3 |
| 14 | Bed drain | A short chute to the ash hopper | 4 |

Burner air is taken from the primary air inside the casing, so nothing is drawn
for it. Left out: a burner in the air duct, gas burners, sand silo and feed, ash
cooler, second oil pump and return line, atomizing air, and the cyclone and loop
seal of a circulating bed.

## Notes for 3 and 4

- **Oil pipe in the electrical room:** high, clear of the batteries, the room
  fan and louver, and the signs on that wall. The cable tray is at 2.87 m, the
  diesel pipes at 3.2 and 3.3, the generator's exhaust at 3.2 along x 18 and the
  ceiling at 3.8, so about 3.5 at z 29.75 should clear them all (not tried).
- **Drives:** use whatever cabinet `art/parts.py` has at the time.
- **Switchgear:** `art/electrical_room.py` bay 2 is the second entry of `BAYS`.
  `src/world/breakers.ts` says four handles, there will be six, and the
  half-height door needs its own layout in `src/data/doors.json`.
- **Motor control center:** its spares are in `WEST_SIDE`. The oil pump can take
  the first three-part "Spare".
- **Art:** plates are found by their place in the list, so run the art script
  again after changing words (`bpy==5.3.1`).

## Startup order

1. Backup generator.
2. ID fan.
3. Primary air fan, feed pump, conveyor.
4. Purge.
5. Oil pump, then burners A and B.
6. Wait for the bed temperature to reach the mark.
7. Feeders. The wood lights and the burners go off.
8. Turbine, breaker and load.

The secondary and FGR fans can be started any time after the ID fan. The
secondary fan is wanted before high load, or the fire smokes.

## Diesel

A full tank is 100%. A cold start uses 25%, on one burner or two. The backup
generator uses 1% each game hour, so 12% a night, and none after dawn. The tank
is full at the start of each night. Until there is a day (milestone 5) a session
is one night, and the town's truck brings diesel with the wood after that.
