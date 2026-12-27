# Dead Load
Zombie survival plus power plant operation. Ships on Android; the web
build is for playtests.

## Commands
- npm ci (fresh checkout)
- npm run typecheck
- npm test (prints failures only)
- npm run balance (scripted nights, short summary)
- npm run shot (phone-size screenshot, saved to shots/)

## Rules
- Read only the section of docs/DESIGN.md your task needs.
- src/sim has no DOM code and is deterministic: fixed tick, seeded random.
- Tunable numbers live in src/data. Saves go through the storage module.
- All plant values are fictional. Never ask for or add real plant data.
- Original names, art and sound only. Log every asset in docs/ASSETS.md.
- No network calls, accounts or analytics. One exception: the ad module in
  milestone 7. Test ads only until I say otherwise.
- This repo is public. Never commit a key, password or signing file.
- Tests in tests/behavior are locked once committed. If one looks wrong,
  stop and ask.
- Done means you show the command output, plus a screenshot for UI changes.
- Work on a branch and open a pull request. Never push to main, never force
  push, and never merge. I merge every pull request.
- Ask before adding a dependency or changing the design.
- Use no subagents except the reviewer.
