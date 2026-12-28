---
name: visual-check
description: Check a visible change and its drawing cost. Use after any change to what the player sees, before showing it to the owner or opening its pull request.
---
1. Run the typecheck and the tests, both at once. Fix any failure first.
2. In `SPOTS` in scripts/look.ts, find the spots that show the change. If none
   does, add one. Pick only the looks it affects: `old`, `new` or `zombies`.
3. Run `npm run look -- <spots> <looks>`, for example
   `npm run look -- pump-room pump-valve new`. Check the spelling: if no spot
   matches it runs them all, and the same goes for looks. It skips a look that a
   spot doesn't have without saying so. Fix any page error it reports.
4. View at most 3 of the pictures, shots/look-<spot>-<look>.png: the ones that
   show the change best. Judge the other spots by their numbers.
5. Report every spot and look you ran in a table: draw calls out of 100 and
   triangles out of 100,000. Point out anything over, and name the heaviest.
