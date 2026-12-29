# Milestone 3 plan: Plant

Sixteen tasks, one session and one pull request each. Tasks 1 to 7 build the
plant with no 3D work. Tasks 8 and 9 build the board. Tasks 10 to 16 put the
work in the player's hands. The three about pipes and valves are extra.

Each task says how it is checked:
- **Tests alone:** nothing changes in the game, so there is nothing to play.
  Merge it when the checks are green and the test sentences read right.
- **Phone:** the owner plays it after the merge.

## Decisions
- One person is bringing an old, dead plant back to life. The town has no power
  until the station is online.
- **What still works:** hand valves, the sight glass, safety valves, the basic
  trips, weak batteries, the backup generator and a rough drum level controller.
  Fuel and air are set by hand. Better controls come later, as upgrades.
- **Session:** an open-ended shift that starts cold and dark. The hidden test
  menu can skip to a running plant, trip it or set off any casualty.
- **Board:** it fills the screen, with the room dimly visible and still moving
  behind it. One tap leaves. The code can also throw the player off it, ready
  for the dead getting into the room in milestone 4.
- **Connecting:** the backup generator keeps the station's own supply alive. The
  player matches the turbine to that supply and throws the breaker by hand on
  the turbine floor. The plant then takes over, and raising load sends power to
  the town.
- **A turbine trip darkens the town at once.** The station falls back on the
  backup generator, or goes dark if that isn't running.
- **No dead ends:** the backup generator can always be started by hand. Nothing
  breaks for good, and the player can't die yet.
- **Wear** builds up and brings casualties sooner. Repairing it waits for
  milestone 5.
- **Power sent to the town** is counted and shown. Milestone 5 turns it into
  resources and upgrades.
- **New equipment:** a matching dial beside the generator breaker, and what the
  three pipes and valves tasks list. The owner has approved them all. Ask before adding
  anything else.
- **Sound:** a few simple sounds made in code, with no sound files. Milestone 8
  replaces them.
- **Night length** goes from 4 to 6 minutes in milestone 4, when it is first
  used.

Starting numbers, to be tuned:

| What | Start with |
| --- | --- |
| Cold start, once you know it | 3 minutes |
| Restart while still hot | 1 minute |
| Time from a casualty's first sign to a trip (a fan trip is instant) | At least 45 seconds |
| Time between casualties | 90 to 150 seconds |

## Locked tests
- Each behavior in docs/BEHAVIORS.md becomes a test named with its sentence.
- Tests check direction, order and "big enough to see", never exact values, so
  tuning can't break them.
- Tests use only the plant's readings and actions, which task 1 settles. Later
  tasks may add to them but not rename or remove any.
- Test with the level controller off where it would hide the effect.
- Each pull request lists its sentences and what each test checks. Merging
  locks them.

## Part 1: the plant model

### 1. Water and steam (done)
- Check: tests alone.
- Drum level, steam pressure, feedwater, steam flow, and swell and shrink.
- Settles the plant's readings and actions, because every later locked test uses
  them. They are in src/sim/plant.ts. The plant's state is plain data, so it can
  be saved later.
- **Done when:** behaviors 1 to 4 pass.

### 2. Fire and air (done)
- Check: tests alone.
- Feeders, fuel bin, fans, furnace heat, smoke, purge and lighting.
- **Done when:** behaviors 5, 11 and 46 pass.

### 3. Turbine and generator (done)
- Check: tests alone.
- Speed, load, matching the station's supply, the breaker, the safety valves and
  a count of the power sent to the town.
- Before the breaker closes, the load control runs the turbine up. It settles
  just above the supply's speed, so the matching dial keeps turning slowly and
  the player times the breaker.
- Opening the breaker under a heavy load races the turbine, and it trips on
  overspeed.
- **Done when:** behaviors 6, 8 and 36 pass.

### 4. Trips and restarts (done)
- Check: tests alone.
- Boiler and turbine trips, stored heat, and hot and cold restarts.
- A step taken too early is refused, and the plant says why.
- **Done when:** behaviors 9, 10, 12 and 37 pass.

### 5. Station power and cold start (done)
- Check: tests alone.
- Batteries, the backup generator, and what each machine needs to run.
- Fans, feed pumps, feeders and the conveyor need the station's supply. The
  backup generator holds it up, or the plant does while it makes more than the
  station uses.
- Losing the supply stops every machine and trips a lit boiler. Machines stay
  stopped until the player starts them again.
- The batteries only run the gauges and emergency lamps. The backup generator
  starts by hand even when they are flat.
- A purge needs a feed pump running, so the boiler always has water before fire.
- **Done when:** behaviors 13, 35 and 38 pass.

### 6. Level controller and wear (done)
- Check: tests alone.
- The rough controller, and wear. The balance command gains a scripted operator
  that starts the plant and runs it.
- Wear goes by how hard the turbine works, and builds twice as fast while both
  feed pumps run (behavior 53).
- Working the feedwater by hand switches the controller off. Switching it back on
  carries on from where the feedwater is set.
- **Done when:** behaviors 7, 33 and 34 pass, and the scripted operator reaches
  full load from cold.

### 7. The first four casualties (done)
- Check: tests alone.
- Feed pump trips, feedwater valve sticks, fuel chute plugs, fan trips. Each has
  its sign, its fix and its price if ignored.
- Random timing from the seed, sooner with more wear. The clock stops while the
  fire is out or the breaker is open, but not for a casualty left unfixed.
- A tripped pump or fan won't start again until it is reset by hand, at the
  machine.
- A sticking feedwater valve slips partly shut, so there is always a sign.
- Losing either fan trips a lit boiler, even if the player stopped it. The boiler
  can't be reset until both fans run.
- **Done when:** behaviors 14 to 17 pass, both fixed and ignored.

## Part 2: the board

### 8. Reading the plant (done)
- Check: phone.
- The plant runs inside the game. The board shows gauges, trends, alarms and the
  power sent to the town. The handheld is a small strip that is always on
  screen.
- Alarms flash until acknowledged, and the first one in a trip is marked. Task 15
  gives them their sound. Build only the ones whose system exists.
- Sessions start running until task 12 makes a cold start possible.
- **Done when:** you can read every gauge at arm's length and see swell and
  shrink happen, and behaviors 39 and 40 pass.

### 9. Running the plant (done)
- Check: phone.
- Fuel, air, feedwater and load, plus pumps, fans, feeders, purge, light and
  trip buttons. A refused step shows its reason.
- The feedwater control runs to 1.5, with 1.0 marked as full load. The rest is
  spare, for when high pressure holds some back.
- **Done when:** you can change load, trip the boiler and relight it from the
  board without pressing the wrong thing.

## Part 3: hands-on equipment

### Pipes and valves (done)
- Check: phone.
- Starts once the pump room has the new look, and comes before the turbine hall
  gets it, so that no art is made twice.
- Pipe runs, as data: feed pumps to the feedwater valve to the boiler, condenser
  to the tank above the pump room, and cooling water to and from the condenser.
  They go around doors, walkways and headroom.
- The feedwater valve moves off its bare wall and onto the pipe it controls.
- A small pump under the turbine sends water back from the condenser. For show.
- Show valves, 26: 8 at the feed pumps, 3 around the feedwater valve, 6 on the
  boiler, 7 on the turbine and condenser and 2 at the cooling water pumps.
- They share two simple models, merged into each room's surfaces. The boiler
  house is at its triangle limit when it is busiest, so make room there first.
- Tests check that every pipe starts and ends at a machine, and that nothing
  blocks a way through or a machine the player has to reach.
- **Done when:** you can follow the water by eye from the feed pumps to the
  boiler, and it still runs at 30 frames a second or better.

### Missing pipes, boiler side (done)
- Check: phone.
- The owner approved 25 missing pipe runs and seven machines, found by comparing
  the plant with public manuals (docs/REFERENCES.md). This task is the first 11.
  Everything is for show. The working valves stay the feedwater valve and the
  ones in tasks 12 and 13.
- Steam: drum, superheater, its safety valve, then the boiler stop valve. Nothing
  can shut a safety valve off, and each blows out over the roof.
- Drum: shutoffs on the gauge pipes, a drain on the sight glass, a steady
  blowdown set by hand, a cooler for taking samples, and water treatment.
- Boiler drains: a second one, both with two valves in a row, into a tank that
  vents to the sky.
- Air and smoke: ducts from the air fan to the boiler, and from the boiler by way
  of a dust collector and the exhaust fan to the stack.
- Tank above the pump room: automatic valves on the feed pumps' return pipes,
  heating steam, a vent, a relief valve and an overflow.
- New machines: dust collector, blowdown tank, sample cooler, and chemical tank
  and pump. New valves: 22, counting two duct dampers.
- **Done when:** you can follow steam, water, air and smoke by eye on the boiler
  side, and it still runs at 30 frames a second or better.

### Missing pipes, turbine side (done)
- Check: phone.
- The other 14, before the turbine hall gets the new look. Also for show, so the
  new machines there are plain shapes until then.
- Steam: a bleed from the turbine to the tank above the pump room, a main steam
  drain, a small warm-up pipe around the steam isolation valve, a trip valve and a
  speed valve at the turbine, and sealing steam to its ends.
- Condenser: a relief valve, a second pump back to the tank, a return pipe,
  make-up water with its own tank and pump, and an outlet for the air pump.
- The valves that hold the level in the tank above the pump room are by the door
  to it, at hand height.
- Cooling water: one-way valves on the pumps, warm water let out well away from
  where it is taken in, and a branch to the oil cooler and the generator.
- Oil: one-way valves on the pumps, a cooler, and pipes to every bearing and back.
- New machines: make-up water tank and pump, a second condensate pump, and an oil
  cooler, with a basin in the gate yard where the warm water comes out. New
  valves: 24, and a relief valve and a steam trap.
- **Done when:** every pipe on the turbine side starts and ends somewhere that
  makes sense, and it still runs at 30 frames a second or better.

### 10. Pump room (done)
- Check: phone.
- The one working valve now works the plant's feedwater. The board has hold of it
  unless it is stuck, so only then can it be turned by hand.
- Hands-on jobs are data, in `src/data/jobs.json`, so later rooms can reuse them
  to start, reset, free or clear something.
- A tripped pump is reset here too, or there is no standby for the next trip.
- **Done when:** you can start the standby pump and free the stuck valve by
  hand.

### 11. Electrical room and lights out (done)
- Check: phone.
- Starting the backup generator. Station lamps go dark without power, and a few
  emergency lamps run on the batteries.
- Both looks go dark, as the yards have only the old one until milestone 4.
- Emergency lamps are worked out once, as a third part of the stored light. Don't
  add more real-time lamps. They are on the map as `emergencyLamps`, at the doors
  and stairs, and light the way from the control room to the generator.
- They last as long as the batteries, about 5 minutes, and fade at the end. The
  generator can still be found and started after that.
- "Black out" in the test menu does it. So does `?dark` in the address, or
  `?dark=0` for flat batteries.
- **Done when:** you can black out the station, find your way and bring the
  lights back.

### 12. Turbine floor (done)
- Check: phone.
- The matching dial and the breaker. Sessions now start cold and dark.
- The steam isolation valve turns by hand and starts a session shut, so opening
  it is part of a cold start. `runningPlant` and `coldPlant` leave it open,
  because the locked tests start there.
- The breaker closes the moment its button is pressed, as it is all in the
  timing. The dial's green band is where it is safe.
- `?running` in the address starts with the plant lit and running, which the
  screenshot commands use.
- **Done when:** you can go from cold to powering the town, a badly timed breaker
  trips the turbine, and behavior 48 passes.

### 13. Boiler house (done)
- Check: phone.
- Stopping a feeder, clearing a chute, resetting a fan, and reading the sight
  glass and drum gauges.
- The boiler drain, a hand valve on the ground floor. Until then, water put into
  a cold boiler can't be taken out again.
- **Done when:** you can fix the chute and fan casualties by hand and drain an
  overfilled drum, and behavior 47 passes.
- The working drain is the north one, by the blowdown tank: the valve nearer the
  tank in the pair lost its chain and has a wheel that turns.
- A chute is cleared from the feeder under it, which stands between the chute and
  anyone on the walkway. A feeder turning with no fuel says so.
- Fans and feeders can also be started by hand once put right.
- The sight glass and drum gauges move in both looks, and never get too dark to
  read. Standing at one also says the level.
- The drain passes twice a full feedwater flow, so it beats the pumps, and takes
  the drum from normal to the low trip in about half a minute.

### 14. Signs you can see (done)
- Check: phone.
- Safety valve steam (built, in the new look), stack smoke, turning shafts and shaking machines. The
  town's lights come on along the horizon as you send power.
- **Done when:** you can tell what is wrong by looking, and it still runs at 30
  frames a second or better.
- Signs follow readings only, and are only in the new look. Their numbers are in
  src/data/signs.json.
- Shafts go round far slower than a real one would, so the eye can follow them.
  Each has a pale key. The guard over the turbine's coupling is gone, as is the
  one on each feed pump, and each fan has a wheel to see in its inlet.
- Shafts and shaking machines are moved by the graphics chip where they are, so
  they cost no extra draw calls. They cast no moving shadows.
- The town is to the east, past the gate. It only shows from the yards.
- The fog hides only a little of the smoke, or a dark plume would be lost.

### 15. Signs you can hear (done)
- Check: phone.
- Fan hum, pump whine, safety valve roar and an alarm tone, louder as you get
  closer.
- **Done when:** you can hear a fan stop from the control room.
- The two fans hum at different pitches and the pumps whine far above them, so
  losing one fan takes its note away.
- A wall makes a sound quieter and duller, by one rule: the player is in another
  room. Shut doors make no difference.
- The safety valves and the alarm carry further than the rest, the alarm to every
  room and both yards. Barely open, the safety valves can still be heard.
- Each fan has most of its sound above 450 Hz, as a phone speaker plays little
  below that.
- Sound starts on the first touch. The test menu has its volume.

### 16. The whole shift (done)
- Check: phone.
- Random casualties, tuned numbers and the reviewer's check.
- **Done when:** you can bring the plant up from cold, run it, trip it, and fix
  all four casualties by hand.
- Random breakdowns are on from the start. The test menu has a switch for them,
  and so does `?calm` in the address, which starts with them off. `?seed=7` gives
  the same ones every time. The screenshot commands start with them off.
- The wait between casualties is now 75 to 135 seconds. A fresh plant gets the
  longer end of it, about 105 to 135. The scripted operator meets 3 or 4 in its
  first 10 minutes from cold, and fewer the longer a cold start takes. It runs
  one feed pump at a time. Running both wears the plant faster, so breakdowns
  come sooner.
- Either feed pump tripping raises an amber alarm, even with the other running
  (behavior 52).
- tests/unit/shift.test.ts plays a whole shift with the board's buttons and the
  jobs by hand.

### Motor controllers (done)
- Check: phone.
- The owner asked for this after task 16. A tripped feed pump or fan is no longer
  reset at the machine but at a motor controller cabinet close by. Start stays at
  the machine and on the board.
- The cabinets are on the map as equipment, and `faces` turns the way one looks.
  One model, made by `art/parts.py`. The game draws the name plate, the ammeter
  and the lamp (`src/world/controllers.ts`).
- The lamp, named Overload, is lit while the overload is tripped and there is
  power. The board, the handheld and the messages say nothing about the cause.
  The plant reads it as `overloadTripped`, which today is any tripped motor, as
  nothing else trips one.
- The air fan has a breaker door in the switchgear, like the other three, and
  its door in the motor cabinets is a spare.
- **Done when:** you can walk to a tripped pump's or fan's controller, reset it
  there, and start it at the machine.

### Tripped breakers (done)
- Check: phone.
- A pump or a fan can also stop because its breaker tripped (behavior 54). One
  time in three that one is struck it is the breaker, set in
  `src/data/casualties.json`. It takes no roll of its own, so a seed's
  breakdowns come at the same times as before.
- Each of the four breaker doors in the switchgear is a place on the map
  (`breakers`), with a handle the game draws (`src/world/breakers.ts`). Up is
  on, and tripped is halfway, out to the side.
- Reset is offered at the controller and the breaker after either kind of trip,
  and Start at the machine. The words are the same for both. A controller's
  ammeter now stands partway up while its motor runs.
- The test menu has a button for each kind.
- **Done when:** you can find out which of the two it was from the lamp and the
  handle, reset it there and start the motor.

### Drives and discharge gauges (done)
- Check: phone.
- The owner asked for this: local pressure gauges to see that a pump works, and
  the fans and pumps on variable speed drives.
- The plant reads `motorSpeed` and `dischargePressure`. Both are worked out from
  its state and change no flow. Their numbers are in `src/data/plant.json`.
- The four controller cabinets are the drives: a screen, the ammeter, the Overload
  lamp and the reset. The game draws all but the lamp as one shape for each
  cabinet (`src/world/controllers.ts`).
- Each feed pump's two painted dials are gone, and a live outlet gauge stands by
  it, clear from the aisle (`src/world/discharge.ts`, placed by
  `src/data/signs.json`). From pump B's motor end a pipe crosses its gauge.
- What is on a drive's door is laid out in `src/data/drive-door.json`, which the
  model and the game both read. A patch is left bare for a warning sign.
- The panel naming what is in reach moved from the bottom of the screen to under
  the top row, where it hides no lamp or breaker handle.
- **Done when:** you can tell at the pump whether it is pumping, and at its drive
  how hard.

