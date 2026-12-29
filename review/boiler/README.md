# Boiler, step 1: for the owner's go or no go

Drawings and a mock-up only. No game code has changed. All numbers are invented.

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

Please answer go or no go for each. "Guides" is what public sources say this kind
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
- Bed temp is a percentage like the other gauges. Degrees are possible if you
  would rather.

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

**Refilling, my suggestion:** the tank is full at the start of each night for
now. When the day phase comes (milestone 5), the town's truck brings diesel with
the wood.
