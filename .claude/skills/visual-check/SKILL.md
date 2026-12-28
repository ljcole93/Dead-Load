---
name: visual-check
description: Check a visible change and its drawing cost. Use after any change to what the player sees, before showing it to the owner or opening its pull request.
---
1. Run the typecheck and the tests, both at once. Fix any failure first.
2. In `SPOTS` in scripts/look.ts, find the spots that show the change. If none
   does, add one. A name that ends in `-open` opens the door there first. Pick
   only the looks it affects: `old`, `new`, `zombies`, `crowd`, `dark` or
   `flat`. `new` is used if you name none.
3. Count them: `npm run look -- <spots> <looks>`, for example
   `npm run look -- pump-room pump-valve new`. It loads the station once, so
   six spots take about 15 seconds. The counts are the most a view can cost,
   with shadows being worked out again. Fix any page error it reports.
4. When the change is finished, not after each edit, add the word `pictures` for
   the spots that show it best, at most 3, and view them:
   shots/look-<spot>-<look>.png. Judge the other spots by their numbers. The
   same view gives the same picture every time, so before and after can be
   compared.
5. Report every spot and look you ran in a table: draw calls out of 100 and
   triangles out of 100,000. Point out anything marked OVER, and name the
   heaviest.
