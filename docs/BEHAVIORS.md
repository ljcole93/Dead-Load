# Plant behaviors and casualties

How the plant must react, in plain sentences. Each one becomes a locked test in
`tests/behavior` when its milestone builds it, with the sentence as the test's
name. This list is open: the owner adds to it at any time. Numbers never change,
so a new entry takes the next free one wherever it sits.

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
6. The generator only connects when its speed and timing match the station's
   live supply, held up by the backup generator. Closing the breaker badly out of
   step trips the turbine.
7. Wear builds faster at high load and after every trip.
48. Shutting the steam isolation valve cuts the turbine off from the boiler.
    Output falls to zero and steam pressure climbs.
53. Wear builds faster while both feed pumps run.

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
37. A step taken too early is refused with a reason and never breaks the plant.
    A trip can't be reset while its cause is still there. The breaker is the one
    exception: closing it out of step isn't refused (6).
46. Too much air carries heat up the stack.
47. Opening the boiler drain lowers drum level quickly, even when the boiler is
    cold. Left open, it trips the boiler on low level.

## The old plant and the town (milestone 3)

33. The old level controller holds drum level through slow changes, but a big
    swing beats it.
34. Left alone at a steady load with nothing broken, the plant runs for at least
    a minute without a trip.
35. From cold and dark, the plant only comes back in order: backup generator,
    fans and feed pump, purge, fire, pressure, turbine, breaker, town.
36. The town has power only while the plant is sending it, and goes dark the
    moment the turbine trips.
38. Water swells as the boiler warms, so drum level climbs on its own during a
    cold start.

## The fluidized bed boiler (milestone 3)

55. The ID fan holds the furnace draft. If it stops, the primary and secondary
    fans stop, the fuel stops and the boiler trips. It has to run before the
    other fans can start.
56. Primary air fluidizes the bed. If its fan stops, the bed slumps and the
    boiler trips.
57. Secondary air burns off the gas above the bed. Without it a big fire smokes
    and loses heat, but nothing trips.
58. Recirculated flue gas takes oxygen from the bed and cools it. Too much
    starves the fire. If it stops, oxygen and bed temperature climb with no trip,
    and a bed that hot wears the boiler faster.
59. The startup burners warm the bed on diesel, and need draft, a purge and oil.
    Wood only lights once the bed is hot enough, and then the burners go off.
60. The bed stays hot for a while after a trip, so wood can go back on with no
    burner.
61. The burners and the backup generator burn diesel from one tank, and both
    stop when it is empty. A normal night leaves plenty, and one with several
    cold starts can run it dry.

## Alarms (milestone 3)

39. The first alarm in a trip is marked and stays marked until the trip is
    reset, so the player can work out the cause.
40. An alarm keeps sounding until it is acknowledged, and stays lit until the
    problem is gone.
52. Either feed pump tripping raises an amber alarm, even if the other carries
    on. It stays lit until the pump is reset, and sounds again if the second
    pump trips too.
54. A feed pump or a fan can also stop because its breaker tripped. Only
    resetting the breaker, at its door in the switchgear, lets it start again.
    Resetting the overload at its controller does nothing then, and the other way
    round, and no alarm or words say which it was.
62. A pump or a fan that has tripped has to be started at its drive after its
    reset, as the board can't start it until then. Starting or stopping at a
    drive leaves its switch in local, and the board can neither start nor stop
    that motor until the switch is turned back to remote there.

Red means act now. Amber means find out why. Each alarm arrives with the system
it watches, so some come after milestone 3.

| Red | Amber |
| --- | --- |
| Boiler trip | Drum level off normal |
| Turbine trip | Steam pressure off normal |
| Station power lost | Fuel not reaching the furnace |
| Drum level critical | Vacuum poor |
| Fire | Turbine vibration or oil |
| Perimeter breached | Water stock low |
| | Feed pump tripped |

## Casualties (first four in milestone 3, the rest in milestone 7)

| # | Casualty | What the player notices | Where to go and what to do | If ignored |
| --- | --- | --- | --- | --- |
| 14 | Feed pump trips | Feedwater flow drops to zero, level falls steadily. Its outlet gauge drops right down | Start the standby pump from the board, or at its drive. Reset the tripped one, at the drive by it or at its breaker, start it at its drive, then turn the switch back to REMOTE | Boiler trips on low level |
| 15 | Feedwater valve sticks | Valve demand moves but flow doesn't. With little water getting away, the running pump's outlet gauge stands high | Free it or work it by hand at the valve | Level drifts to a trip |
| 16 | Fuel chute plugs | Pressure sags, one feeder turns with no fuel | Stop that feeder at its drive or the board, clear the chute at the boiler | Pressure and output keep falling |
| 17 | Fan trips | The draft noise stops and the boiler trips | Reset the fan, at the drive by it or at its breaker, start it at its drive, turn the switch back to REMOTE, purge, relight | No power until it's fixed |
| 18 | Drum level gauge drifts | One gauge disagrees with the others. Automatic control follows the bad one and drives real level the opposite way | Switch to a good gauge, or read the sight glass at the drum | Trip with the board showing nothing wrong |
| 19 | Wet fuel | Pressure and furnace temperature fall while fuel feed climbs | Lower load, switch to dry stock in the yard | Slow loss of the fire |
| 20 | Fuel conveyor stops | Bin level falls with everything else normal | Clear the belt outside, in the yard | Fire goes out when the bin empties |
| 21 | Tube leak | Feedwater runs above steam flow, water stock drops, a hiss near the boiler | Find it by sound, lower load, repair by day | Leak grows and cuts nearby tubes |
| 22 | Circulating water pump trips | Vacuum worsens, the same output takes more steam | Lower load, restart the pump | Turbine trips on poor vacuum |
| 23 | Air leak at the condenser | Vacuum worsens with the circulating water pumps running normally | Find and seal the leak in the turbine hall | Turbine trips on poor vacuum |
| 24 | Furnace hot spot | One zone climbs away from the others with no fuel change | Cut fuel, clear ash at the boiler | A lump forms and the furnace must shut down |
| 25 | Steam line leak | Loud roar, a room fills with steam | Close the isolation valve upstream of it | Injury, falling pressure |
| 26 | Electrical fire | Smoke, a feeder trips, lights out in one area | Cut power to the panel first, then extinguish | Fire spreads to the next panel |
| 27 | Lube oil pressure low | Turbine alarm, rising vibration | Start the emergency oil pump in the turbine hall | Turbine trips, then damage |
| 63 | Secondary air fan trips | A big fire smokes and loses heat. Nothing else trips | Reset it, at the drive by it or at its breaker, start it at its drive, turn the switch back to REMOTE | Heat goes up the stack |
| 64 | FGR fan trips | Oxygen and bed temperature climb. Nothing else trips | Reset it, at the drive by it or at its breaker, start it at its drive, turn the switch back to REMOTE | A bed that hot wears the boiler faster |
| 65 | Fuel feeder trips | That feeder stops, less fuel reaches the fire and pressure sags | Reset it, at the drive by it or at its breaker in the motor control center, start it at its drive, turn the switch back to REMOTE | Pressure and output keep falling |
| 43 | Fuel gauge falsely reads full | The gauge sits full and never moves, but the feeders under it run empty and pressure sags | Look in the bin, then clear it or feed from the other side | That side of the furnace goes cold |
| 44 | Ash system jams | The ash conveyor goes quiet. Nothing else changes at first, then air struggles through the furnace | Clear the jam under the boiler, on the ground floor | The furnace slowly chokes and must shut down |
| 45 | Boiler tubes foul | Fuel use creeps up for the same output, and the stack runs hotter | Blow the tubes clean from the boiler house, which is loud | Fuel stock runs out early |

42. The board can be wrong or silent. A drifting level gauge, a false full fuel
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
41. The backup generator can't carry everything. Power given to lights and the
    fence slows a restart (milestone 4).
49. A powered fence holds the dead back. Without power, they pull it down
    (milestone 4).
50. A shut door holds the dead for a while, then gives way. It can be put back by
    hand (milestone 4).
51. The dead go to the loudest thing they hear, and chase the player on sight
    (milestone 4).
