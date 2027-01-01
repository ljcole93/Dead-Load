# Signage

The approved plan for every sign, label and plate. The owner approved it in full.
Build from this file; `src/data/doors.json` holds the exact door layouts.

## Pull requests
- [x] 1. This plan, the door layouts with their check, and the plates on them:
      receptacles, the doubled doors, the transfer switch's "Town", tags and
      feed lines.
- [x] 2. American terms everywhere (after the gauges and drives are in, since
      both change `src/data/map.json`).
- [x] 3. The sign kit and the electrical room's signs.
- [x] 4. Turbine hall and yards.
- [x] 5. Boiler house, pump room and the four drive cabinets.
- [ ] 6. Pipe markers, doors and exit arrows.

## Rules
- A warning is a signal word (DANGER, WARNING, CAUTION, NOTICE), one picture and
  one to three words. Extinguisher, eye wash and exit are a picture and a name.
- Our own drawings, made from what a sign means. No copied standard artwork, no
  brand or maker's label, no standard's name printed on a sign.
- Colors: muted red, orange and yellow on painted signs, never lit, never within
  10 cm of a real lamp (docs/DESIGN.md, Look). DANGER is always on red. No
  heading is wider than its sign. High voltage gear says HIGH VOLTAGE, not
  "Live parts".
- Nothing may show whether an overload or a breaker stopped a motor, or look
  like a lamp or an alarm.
- Names are the ones on the board and the handheld, and change there and on the
  plates together.
- Wall signs about 0.30 x 0.36 m, centered about 1.6 m up (our own sizes).

## The sign kit
`src/data/safety-signs.json` lists every sign: signal word, picture, words and
cell shape. `src/world/signs-paint.ts` draws them into the room's one picture, so a
sign is two triangles and no draw call. A new one is an entry there and its name
under `plates.signs` in the room's data. On a machine, its art script places it
with `PLATES.sign`, or `PLATES.plate` for one on a plate of its own; straight on
a wall, it goes under `wallSigns` (a nameplate under `wallPlates`) in the room's
data, where `tests/unit/wall-signs.test.ts` checks it; on anything else that
stands still, such as a duct or a rail, under `hung`. Then run the room's art
script again, as the plates move when signs are added.

A nameplate reads name, then tag, then what feeds it. A long name takes three
lines, the tag the biggest, and the feed line is never larger than either. Low
on a skid it is tipped back with `PLATES.leaning`; with `lean=0` it stands upright
on legs, as by a fan. The boiler house draws its plates `slim` (one post, no
edges), as the view from the stair top has few triangles to spare. On a concrete wall a sign
keeps clear of the seams and tie holes.

## Doors
Each kind of door has one layout: the name plate alone at the top, meters with
lamps, then the switch or handle, a warning sign on bare metal and never over a
control, lamp, vent, seam, handle or label. At least 2 cm between two things and
3 cm from a door's edge; hinges and screws belong on the edge. A warning sign
is 10 cm or more from a lamp. The layouts are in `src/data/doors.json`. A unit
test checks the table, and the art scripts check what they built against it.

A feed line that can't be read where the player stands is left off a drawer or
unit door and put on the section's main plate. Too small for something: the
battery disconnect takes no warning sign; drawer doors and motor control
center unit doors take no tag or feed line.

## Supply (invented)

    Generator G1 (13.8 kV) --[52G generator breaker]-- 13.8 kV bus
    13.8 kV bus -- Main transformer T1 -- town line (power only goes out)
    13.8 kV bus -- Station service transformer T2 (13.8 kV to 480 V) --[breaker]-- SG1
    Backup generator DG1 (480 V) --[breaker]-- SG1
    Transfer switch TS1 picks which of SG1's two supply breakers is closed.

    SG1, 480 V switchgear
      +-- Feed pump A P-1A, Feed pump B P-1B, Primary air fan F-1, ID fan F-2,
      |   Secondary air fan F-3, FGR fan F-4
      +-- Motor control center MCC1 (all other motors, crane, doors, room fan)
      |     +-- Battery chargers CH-1, CH-2 (480 V in, 125 V DC out)
      +-- drawers: hall, boiler house, pump room and yard lights, fence, gate,
      |            control room, safe room
      +-- "Lights and receptacles" -- Transformer T3 -- 208Y/120 V
            +-- LP-1 (turbine hall), LP-2 (boiler house), LP-3 (pump room)

    Chargers CH-1, CH-2 and batteries BT1 (through the battery disconnect)
      -- 125 V DC -- DC panel DP-1: emergency lights, board instruments,
                     switchgear control, emergency oil pump, protective relays,
                     turbine trip, generator field flash

T3 and T1 are on paper only: nothing is modeled for them. Voltages: 13.8 kV on
the generator, its breaker, T1 and T2's high side; 480 V on SG1, MCC1, TS1, DG1
and the charger inputs; 208Y/120 V on LP-1 to LP-3; 125 V DC on the batteries,
battery disconnect, DP-1 and charger outputs.

A load that stood on two doors stays on one; the other says "Spare": yard lights
stay on the switchgear; board instruments, switchgear control, emergency lights and
the emergency oil pump stay on the DC panel.

Tags given in the turbine hall and yards (pull request 4):

| Tag | Machine | Fed from |
|-|-|-|
| ST-1 | Turbine | |
| TG-1 | Turning gear | MCC1 |
| E-1 | Condenser | |
| E-2 | Oil cooler | |
| P-2A, P-2B | Condensate pumps A and B | MCC1 |
| P-3A, P-3B | Circulating water pumps A and B | MCC1 |
| P-4 | Makeup water pump | MCC1 |
| P-5 | Vacuum pump | MCC1 |
| P-6 | Main oil pump | MCC1 |
| P-7 | Emergency oil pump | DP-1 |
| TK-1 | Makeup water tank | |
| TK-2 | Lube oil tank | |
| MS-1 | Steam isolation valve | |
| PSV-1 | Relief valve on the condenser | |
| CR-1 | Bridge crane | MCC1 |
| CV-1 | Fuel conveyor | MCC1 |
| SC-1 | Traveling screens | MCC1 |
| GT-1 | Gate | SG1 |
| DR-1 to DR-5 | Doors: gate yard, fuel yard, pump room, electrical room, control room | MCC1 |

The control room's door has its plate on the turbine floor side only, and no
hearing protection sign: one there would need a draw call in the control room.
The pull cord by the conveyor is only seen: nothing can be done with it yet.

Tags given in the boiler house and pump room (pull request 5):

| Tag | Machine | Fed from |
|-|-|-|
| B-1 | Boiler | |
| D-1 | Steam drum | |
| BR-1A, BR-1B | Startup burners | |
| M-5A, M-5B | Fuel feeders | MCC1 |
| BN-1 | Fuel bin | |
| H-1 | Ash hopper | MCC1 |
| CY-1 | Dust collector | MCC1 |
| P-8 | Oil pump | MCC1 |
| P-9 | Chemical feed pump | MCC1 |
| TK-3 | Blowdown tank | |
| TK-4 | Chemical feed tank | |
| E-3 | Sample cooler | |
| BD-1 | Boiler drain | |
| PSV-2, PSV-3, PSV-4 | Safety valves on the boiler and drum | |
| PSV-5 | Relief valve on the deaerator | |
| DA-1 | Deaerator | |
| FV-1 | Feedwater valve | |
| DR-6 to DR-9 | Doors: boiler house to pump room, pump room to electrical room, upper boiler house to pump walkway, walkway to control room | MCC1 |

The level gauges and sight glass are instruments and the fuel chutes are ducts, so
they take no tag. DR-7 and DR-9 have their plate on the pump room side only.

## Terms (pull request 2, receptacles in 1)
| Was | Becomes |
|-|-|
| sockets | receptacles ("Lights and receptacles", "Welding receptacles", "Receptacles west") |
| Motor cabinets | Motor control center |
| Stair lights | Stairway lights |
| Emergency lamps | Emergency lights |
| Main switch | Main breaker |
| Battery switch | Battery disconnect |
| Battery panel | DC panel |
| Station transformer | Station service transformer |
| Backup oil pump | Emergency oil pump |
| Cooling water pump | Circulating water pump |
| Make-up pump, make-up water | Makeup water pump, makeup water |
| Chemical pump | Chemical feed pump |
| Air removal pump | Vacuum pump |
| Water intake screens | Traveling screens |
| Traveling crane | Bridge crane |
| Door motors | Door operators |
| "Furnace draught" (board) | "Furnace draft" |

`tests/unit/terms.test.ts` holds that none of the old names is left.

## Signs (the approved list)
The number is the pull request that does it.

| # | Where | Sign or plate | PR |
|-|-|-|-|
|1|tanks, batteries, fill box|lit match, NO SMOKING OR OPEN FLAME (the old flame read as a water drop)|3, 4|
|2|13.8 kV gear; 480 V cabinets|DANGER HIGH VOLTAGE; WARNING ARC FLASH 480 V|3, 4|
|3|by the doors, by the batteries|FIRE EXTINGUISHER in red; EYE WASH|3|
|4|every door and machine|tag, name, feed line|1, 4, 5|
|5|each switchgear and motor control center|arc flash warning|3|
|6|the three lighting panels|LP-1/2/3, 208Y/120 V (1); a ten-line circuit card beside each (3)|1, 3|
|7|station service transformer, DC gear|ratings and source|1|
|8|batteries|DANGER BATTERY ACID; NOTICE WEAR EYE PROTECTION|3|
|9|backup generator|CAUTION HOT SURFACE; NOTICE WEAR HEARING PROTECTION. It starts by hand, so no auto start sign|3|
|10|electrical room doors|DANGER HIGH VOLTAGE / AUTHORIZED PERSONNEL ONLY|3|
|11|turbine hall machines; its doors|tag and name on every one; hearing protection|4|
|12|generator breaker, generator|DANGER HIGH VOLTAGE 13.8 kV|4|
|13|turbine, steam valve, coupling|CAUTION HOT SURFACE; WARNING PINCH POINT|4|
|14|crane|RATED LOAD 10 t, both sides|4|
|15|DC oil pump|125 V DC, FED FROM DP-1|4|
|16|boiler casings, ash hopper, exhaust|CAUTION HOT SURFACE|5|
|17|drum platform|DANGER HIGH PRESSURE STEAM|5|
|18|fans, feeders|WARNING REMOTE START, plates|5|
|19|chemical dosing|DANGER CHEMICALS; WEAR EYE PROTECTION|5|
|20|pump room|P-1A/P-1B plates; WARNING REMOTE START; CAUTION HOT SURFACE on the deaerator|5|
|21|yard transformer|DANGER, 13.8 kV, KEEP OUT, T1 plate|4|
|22|fence, by the gate and along it|DANGER ELECTRIC FENCE|4|
|23|conveyor|WARNING MAY START AT ANY TIME; DANGER PINCH POINT; EMERGENCY STOP|4|
|24|cooling pumps, fill box|P-3A/B plates; DIESEL|4|
|25|pipes, at bends and doors|name and flow arrow: STEAM, FEEDWATER, COOLING WATER, LUBE OIL, DIESEL, CHEMICAL, AIR|6|
|26|routes to the two yard doors|EXIT arrows|6|
|27|drive cabinets|tag, source; DANGER STORED ENERGY, WAIT 5 MINUTES. No orange or yellow near the amber lamp|5|

## Sources
Read as search summaries only: the pages could not be opened. Check the wording
before relying on any of it. Mounting heights are unconfirmed.

- Signal words, colors: law.cornell.edu/cfr/text/29/1910.145
- High voltage: ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-S
- Panel circuits: ecmweb.com/national-electrical-code/article/20903390/circuit-directory-or-identification-requirements
- Fed-from labels: facilities.med.wustl.edu/app/uploads/2019/10/05_Identification-for-Electrical-Systems.pdf
- Arc flash: ohsonline.com/Articles/2010/09/14/Arc-Flash-Label-Best-Practices.aspx
- Drive stored energy: manualslib.com/manual/1233528/Yaskawa-U1000.html?page=12
- Batteries: osha.gov/laws-regs/regulations/standardnumber/1926/1926.441
- Generator: ecmag.com/magazine/articles/article-detail/codes-standards-heres-your-warning-sign-signage-requirements-standby-systems
- Auto and remote start: compliancesigns.com/products/industrial-notices/automatic-start-signs
- Conveyor: ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1926/subpart-N/section-1926.555
- Hot surface: mysafetysign.com/hot-surface-signs
- Pipes: blog.ansi.org/identification-piping-systems-asme-a13-1-2023
- Noise: safetysign.com/hearing-protection-signs
- Eye wash: blog.ansi.org/ansi/emergency-eyewash-safety-shower-requirements/
- Extinguisher: osha.gov/etools/evacuation-plans-procedures/emergency-standards/portable-extinguishers/placement
- Exit: osha.gov/laws-regs/regulations/standardnumber/1910/1910.37
- Crane: osha.gov/laws-regs/regulations/standardnumber/1910/1910.179
- Shapes: en.wikipedia.org/wiki/ISO_7010
- Letter sizes: safetysign.com/determine-correct-viewing-distances

The American terms are from general usage and were not looked up.
