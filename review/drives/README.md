# Drive cabinets, DC panel and chargers

Approved by the owner on 2026-12-29. Drawings only: nothing here is built yet. All
numbers are invented, and the keypad is our own design.

![Drawing, to scale](drive-and-dc-panel.png)

`drawing.cjs` makes the picture, with every size and place on the doors in metres.

- The round ammeter goes: the keypad shows amps.
- The keypad is larger than a real one, so that it can be read on a phone.
- After an overload trip the screen says "Motor overload" and the amber lamp lights.
  With the breaker out, or in a blackout, the screen and all lamps are dark. This
  replaces the rule in docs/DESIGN.md that a drive's screen shows speed in percent
  and never a word. No alarm on the board or the handheld says which it was.
- On the DC panel "Gauges" becomes "Board instruments": the dials on pumps and pipes
  work by pressure and have no wire.
- Both battery chargers get named lamps (AC ON, FLOAT, EQUALIZE, ALARM) and a
  FLOAT/EQUALIZE switch.
