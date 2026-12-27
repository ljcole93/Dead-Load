# Plant behaviors and casualties

How the plant must react, in plain sentences. Each one becomes a locked test in
`tests/behavior` when its milestone builds it, with the sentence as the test's
name. This list is open: the owner adds to it at any time. Numbers never change,
so new entries take the next free one wherever they sit.

- Cause and effect only. All numbers, equipment and layout are invented.
- Test the plant with automatic control off where control would hide the effect.
- Swell, shrink and trends must be big enough to notice on a phone.
- Every casualty needs a sign the player can see or hear before the damage, a
  place to go, and enough time to act.

## Normal response (milestone 3)

1. Raising load quickly drops steam pressure and makes drum level swell
   briefly. If feedwater doesn't increase, level then falls.
2. Cutting load quickly raises steam pressure and makes drum level shrink
   briefly. If feedwater isn't cut, level then climbs.
3. Adding fuel barely moves steam pressure at first, then raises it.
4. More feedwater than steam raises drum level over time. Less lowers it.
5. Too little air for the fuel makes smoke and wastes heat. Air goes up before
   fuel, and fuel comes down before air.
6. The generator only connects when speed and timing match the grid. Closing the
   breaker badly out of step trips the turbine.
7. Wear builds faster at high load and after every trip.

## Trips and recovery (milestone 3)

8. A turbine trip takes output to zero at once. Pressure jumps, the safety
   valves open, and drum level shrinks, then keeps falling unless the player
   adds feedwater.
9. A boiler trip stops the fuel at once, but output fades gradually on stored
   heat.
10. Drum level too low trips the boiler. Drum level too high trips the turbine.
11. The boiler can't be relit until the furnace has been purged with air.
12. A hot restart is quicker than a cold one, so a fast fix is rewarded.
13. With the plant off and no backup power, the station goes dark and needs a
    black start.

## Casualties (first four in milestone 3, the rest in milestone 7)

| # | Casualty | What the player notices | Where to go and what to do | If ignored |
| --- | --- | --- | --- | --- |
| 14 | Feed pump trips | Feedwater flow drops to zero, level falls steadily | Start the standby pump from the board, or by hand at the pump | Boiler trips on low level |
| 15 | Feedwater valve sticks | Valve demand moves but flow doesn't | Free it or work it by hand at the valve | Level drifts to a trip |
| 16 | Fuel chute plugs | Pressure sags, one feeder turns with no fuel | Stop that feeder, clear the chute at the boiler | Pressure and output keep falling |
| 17 | Fan trips | The draft noise stops and the boiler trips | Reset the fan, purge, relight | No power until it's fixed |
| 18 | Drum level gauge drifts | One gauge disagrees with the others. Automatic control follows the bad one and drives real level the opposite way | Switch to a good gauge, or read the sight glass at the drum | Trip with the board showing nothing wrong |
| 19 | Wet fuel | Pressure and furnace temperature fall while fuel feed climbs | Lower load, switch to dry stock in the yard | Slow loss of the fire |
| 20 | Fuel conveyor stops | Bin level falls with everything else normal | Clear the belt outside, in the yard | Fire goes out when the bin empties |
| 21 | Tube leak | Feedwater runs above steam flow, water stock drops, a hiss near the boiler | Find it by sound, lower load, repair by day | Leak grows and cuts nearby tubes |
| 22 | Cooling water pump trips | Vacuum worsens, the same output takes more steam | Lower load, restart the pump | Turbine trips on poor vacuum |
| 23 | Air leak at the condenser | Vacuum worsens with the cooling pumps running normally | Find and seal the leak in the turbine hall | Turbine trips on poor vacuum |
| 24 | Furnace hot spot | One zone climbs away from the others with no fuel change | Cut fuel, clear ash at the boiler | A lump forms and the furnace must shut down |
| 25 | Steam line leak | Loud roar, a room fills with steam | Close the isolation valve upstream of it | Injury, falling pressure |
| 26 | Electrical fire | Smoke, a feeder trips, lights out in one area | Cut power to the panel first, then extinguish | Fire spreads to the next panel |
| 27 | Lube oil pressure low | Turbine alarm, rising vibration | Start the backup oil pump in the turbine hall | Turbine trips, then damage |
| 33 | Fuel gauge falsely reads full | The gauge sits full and never moves, but the feeders under it run empty and pressure sags | Go and look in the bin, then clear it or feed from the other side | That side of the furnace goes cold |
| 34 | Ash system jams | The ash conveyor goes quiet. Nothing else changes at first, then air struggles through the furnace | Clear the jam under the boiler, on the ground floor | The furnace slowly chokes and must shut down |
| 35 | Boiler tubes foul | Fuel use creeps up for the same output, and the stack runs hotter | Blow the tubes clean from the boiler house, which is loud | Fuel stock runs out early |

## Bringing it back (milestone 3)

36. Recovering from a boiler trip always follows the same order: hold drum
    level, find and fix the cause, restart the fans and purge, reset and
    relight, bring the turbine to speed and connect, then raise load.
37. A step taken too early is refused with a reason. It never breaks the plant.
    The trip can't be reset while its cause is still there.
38. The furnace, boiler and turbine cool while the plant is down, and purging
    cools the furnace further. The longer the outage, the longer the recovery.
39. Raising load faster than steam pressure allows drags pressure down and can
    cause another trip.
40. A black start is six steps: start the backup generator in the electrical
    room, power the pumps and controls, start cooling water and set drum level,
    start the fans and purge, light the fire and warm up, then roll the turbine
    and connect.
41. The backup generator can't carry everything. Power given to lights and the
    fence slows the restart.
42. Water swells as the boiler warms, so drum level climbs on its own during a
    cold start. Warming too fast adds wear.

## Alarms (each arrives with the system it watches)

Red means act now. Amber means find out why.

| Red | Amber |
| --- | --- |
| Boiler trip | Drum level off normal |
| Turbine trip | Steam pressure off normal |
| Station power lost | Fuel not reaching the furnace |
| Drum level critical | Vacuum poor |
| Fire | Turbine vibration or oil |
| Perimeter breached | Water stock low |

43. The first alarm in a trip is marked and stays marked until the trip is
    reset, so the player can work out the cause.
44. An alarm keeps sounding until it is acknowledged, and stays lit until the
    problem is gone.
45. The board can be wrong or silent. A drifting level gauge, a false full fuel
    gauge and the start of an ash jam raise no alarm of their own.

## Where the zombies come in (milestones 4 and 7)

28. Noise draws the dead. High load, safety valves and gunfire are all loud.
29. Lights, the fence and powered doors draw station power. Losing the plant
    weakens every defense.
30. The dead can cause casualties: jam a conveyor, pull down a cable, block an
    intake, get into a room.
31. Working on equipment ties up the player's hands. A repair can be stopped
    and picked up again.
32. The board can run most of the plant but can't fix anything. The handheld
    shows a few key readings anywhere, so the player always has to choose where
    to be.
