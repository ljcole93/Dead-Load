# Dead Load
3D first-person zombie survival inside a working power plant. Ships on
Android; the web build is for playtests.

## Commands
- npm ci (fresh checkout)
- npm run typecheck
- npm test (prints failures only)
- npm run balance (scripted nights, short summary)
- npm run shot (plays the whole game on a phone-size screen, about 2 minutes; add
  `-- <parts>` to do some of it; pictures in shots/)
- npm run look -- <spots> (draw calls and triangles; add `pictures` to save them)

## Rules
- Read only the section of docs/DESIGN.md your task needs.
- src/sim has no DOM or Three.js code and is deterministic: fixed tick,
  seeded random. The 3D world never decides how the plant behaves.
- docs/BEHAVIORS.md says how the plant must react. Read the rows you need.
- The station layout is data in src/data, on a grid. No hand-placed positions
  in code, and never a copy of a real plant.
- Tunable numbers live in src/data. Saves go through the storage module.
- All plant values are fictional. Never ask for or add real plant data.
- Original names and sound only. Art is original or CC0, with no real brands and
  muted textures. Log every asset and its license in docs/ASSETS.md.
- No network calls, accounts or analytics. One exception: the ad module in
  milestone 8. Test ads only until I say otherwise.
- This repo is public. Never commit a key, password or signing file.
- Tests in tests/behavior are locked once committed. If one looks wrong,
  stop and ask.
- Done means you show the command output. For anything visible, add phone-size
  screenshots, plus an overhead view when the layout changes.
- Work on a branch and open a pull request. Never push to main, never force
  push, and never merge. I merge every pull request.
- Android comes first. The PC version is milestone 10: until milestone 9 is done,
  build nothing for PC and leave the `steam` branch alone.
- Ask before adding a dependency or changing the design.
- Use no subagents except the reviewer.
