# Milestone 4 plan: Siege

Fourteen tasks, one session and one pull request each. Part 1 gets to a fight as
soon as possible, because the milestone fails if the fight isn't fun. Part 2
turns it into a siege. Part 3 ties it to the plant.

Starts once milestone 3 is finished and the yards have the new look.

Each task says how it is checked, as in docs/MILESTONE-3.md:
- **Tests alone:** nothing to play yet.
- **Pictures:** the owner looks at pictures in the chat.
- **Phone:** the owner plays it after the merge.

## Decisions
The owner approved these, the new equipment and the three new behaviors on
2026-12-28.

- **The weapon is a pump shotgun.** It forgives a thumb's aim, and it is loud, so
  every shot draws more of the dead.
- **A night is lost only when the player dies.** A dark plant doesn't end it, but
  it leaves the fence, lights and locks without power.
- **A night starts when the town first gets power,** so the cold start has no clock
  on it. After a loss, the player tries again at once from that moment, with the
  plant already running.
- **Steam can be blasted across the gate yard door,** where a steam pipe already
  runs overhead. Holding the valve open clears the doorway, costs steam pressure
  and makes a lot of noise.
- **The building has two outside doors:** the fuel yard door in the west and the
  gate yard door in the east. They are 54 m apart on foot. The board is 43 m from
  one and 34 m from the other. Holding both while running the plant is the game.
- **One kind of enemy**, the walker, in the four looks there are already. Runners,
  brutes and swarms wait for milestone 7.
- **What the dead do:** wander, go to the loudest thing they can hear, chase the
  player on sight, and beat on whatever is in their way.
- **Noise** comes from load, the safety valves, shots, sprinting and the steam
  blast. A louder night brings more of them, sooner.
- **The fence** is in sections. With power it holds them back. Without power they
  pull a section down and come through the gap.
- **Shut doors hold for a while**, then give way. The two outside doors have locks
  that hold much longer while they have power.
- **Nothing breaks for good:** a fence section or a door is put back by hand, in
  the middle of the night, by a job like the ones in the pump room.
- **Power for the defenses** has three switches: fence, lights and locks. The plant
  carries them all. The backup generator can't.
- **The dead can break the plant**, but only with casualties that exist already.
- **Shells** are limited. The player starts with some, and a locker in the control
  room has the rest for that night. Earning them waits for milestone 5.
- **Night length** goes from 4 to 6 minutes, as milestone 3 planned.
- **Nothing is saved yet**, apart from the best night. Milestone 5 does that.
- **Little blood.** No limbs come off. It keeps the store's age rating lower.

New equipment, all approved. Ask before adding anything else:

| What | Where | Compared with a real plant |
| --- | --- | --- |
| Shell locker | Control room | Not found in one. It could look like a tool locker |
| Three defense switches | Electrical room, and on the board | Like the switches on any motor cabinet |
| Steam blast valve and nozzle | Gate yard door | Plants have steam hose points for cleaning. One aimed at a door is invented |

Starting numbers, to be tuned:

| What | Start with |
| --- | --- |
| Length of a night | 6 minutes |
| The dead in one night | 25 quiet, 40 loud |
| Most at once | 20 |
| Their speed, wandering and chasing | 0.8 and 1.6 m/s (the player walks at 3) |
| Hits before the player dies | 4, and one heals after 20 seconds without a hit |
| Shots to put one down | 2 close up, more from further off |
| Shells | 5 in the gun, 15 carried, 20 in the locker |
| Fence section without power, against three of them | 30 seconds |
| Shut door, plain and locked with power | 20 and 60 seconds |

## Rules for the code
- The dead, the fence, the doors' strength and the player's health live in
  `src/combat`. It follows the same rules as `src/sim`: no screen code, fixed tick,
  seeded random, and its state is plain data.
- It never changes the plant directly. It asks what has power, and causes
  casualties through the plant's own actions.
- The 3D world shows where the dead are. It never decides where they go.
- Numbers go in `src/data`. Fence sections are on the map.

## Locked tests
Behaviors 28 to 32, 41 and 49 to 51 in docs/BEHAVIORS.md, as written there. The
rules for writing them are the ones in docs/MILESTONE-3.md: direction, order and
"big enough to see", never exact values.

## Who builds what
Three agents can work at once, because each has its own files:

| Agent | Tasks | Files |
| --- | --- | --- |
| Siege | 1, 2, 4, 5, 6, 8, 9, 10, 14 | `src/combat`, and what it needs in `src/main.ts` |
| Plant | 7, 11, 12, 13 | `src/sim`, `src/ui`, `src/data/map.json` |
| Models | 3, and art for 9 and 12 | `art`, `src/assets`, `src/world/zombies.ts` |

Tasks 1, 3 and 7 can start on the same day. Only one open pull request at a time
may change `src/data/map.json`.

## Part 1: a fight

### 1. Finding the way (done)
- Siege. Check: tests alone.
- The dead find their way over the station's floors, stairs and doorways, from
  anywhere outside to anywhere the player can stand. A shut door or a standing
  fence section is something to break, not a wall.
- The way is worked out once for all of them and shared, so that 20 cost little
  more than one.
- **Done when:** a test walks one of the dead from every fence section to the
  control room, and 20 of them take well under a millisecond a tick.

### 2. What the dead do (done)
- Siege. Check: tests alone.
- Wander, hear, chase, beat on things, get hit, fall. They keep apart from each
  other and never stand in a wall.
- **Done when:** behaviors 28 and 51 pass, and the same seed gives the same night.
- What the later tasks call, all in `src/combat`: `createSiege`, `createDead`,
  `addWalker` and `stepDead`, which is told the player's place, what is shut or
  standing and what is sounding, and returns the blows on doors and sections.
  `walkers` is what to draw (task 4), `hitWalker` is a shot landing (task 5) and
  `reaching` is who can hurt the player (task 6). `plantNoise` and `noiseAt` make
  the noises.
- A noise is heard as its loudness less the distance to it, through walls.
  Sight reaches 20 m all round, and the dark makes no difference yet.

### 3. New movements and the weapon (done)
- Models. Check: pictures.
- Reaching for the player, being hit, falling and lying still. The shotgun with
  the hands that hold it: raising, firing and loading.
- **Done when:** every movement blends into walking without a jump, and a crowd of
  20 still fits the drawing limits.

### 4. The dead in the game (done)
- Siege. Check: phone.
- They come in from outside and move as `src/combat` says. The ones that only stood
  about are gone. They can't hurt the player yet, and the test menu sets how many.
- **Done when:** 20 of them can follow you through the station at 30 frames a second
  or better, and none gets stuck.

### 5. The weapon
- Siege. Check: phone.
- An attack button by the right thumb, a little help with aiming, loading one shell
  at a time, and a count of shells.
- **Done when:** you can put down one of them walking at you from 6 m, without
  thinking about the buttons.
- Arms through doors is done: the dead keep arm's length off a shut door, a standing section and the gate.

### 6. Hurt, dead, and try again
- Siege. Check: phone.
- They hit the player when close. The screen shows how badly the player is hurt and
  from which side. Dying ends the night, and one tap starts it again.
- They can pull the player off the board and off a job.
- **Done when:** you can die, and be playing again within 3 seconds.

**Stop here and play.** If a fight with ten of them isn't fun, fix that before
part 2.

## Part 2: the siege

### 7. Power for the defenses
- Plant. Check: phone. Can be built alongside part 1.
- Fence, lights and locks each draw station power, and each has a switch, in the
  electrical room and on the board.
- **Done when:** behaviors 29 and 41 pass, and you can choose what stays on while
  you restart from a blackout.

### 8. The fence and the doors
- Siege. Check: tests alone.
- How strong each one is, what wears it down, and what putting it back takes.
- Take out the two sections that task 4 leaves down while the test menu has the
  dead on, so that they could get in before the fence could be broken: `gaps` in
  src/data/combat.json, and what reads it (src/combat/horde.ts, and the lying
  flat in src/world/station-scene.ts).
- **Done when:** behaviors 49 and 50 pass.

### 9. The fence and the doors in the game
- Siege, with art from models. Check: phone.
- Sparks when the fence bites, sections that lean and then fall, doors that shake
  and dent. Putting one back is a hands-on job.
- **Done when:** you can tell from the gate yard which section is about to go, and
  put a fallen one back up.

### 10. The night
- Siege. Check: phone.
- The clock runs from dusk to dawn, and the dead arrive by how loud the plant is. At
  dawn they leave, and a short page shows the power sent, the dead put down and what
  broke.
- The balance command plays whole nights with a scripted defender, one that is
  careful and one that ignores the doors.
- **Done when:** a night can be won and lost on the phone. In the balance command
  the careful defender wins 60 to 80 nights in 100, and the other fewer than 20.

## Part 3: the dead and the plant

### 11. The dead reach the machines
- Plant. Check: phone.
- One that gets into a room with nobody to chase beats on a machine there until it
  trips: a feed pump, a fan or a feeder.
- **Done when:** behaviors 30, 31 and 32 pass, and you can work out from the board
  which room they are in.

### 12. Steam across the doorway
- Plant, with art from models. Check: phone.
- A hand valve by the gate yard door. While the player holds it open, steam blasts
  across the doorway and drives the dead back. Pressure falls, and everything
  nearby hears it.
- **Done when:** it can save you at that door, and using it too long costs you the
  turbine.

### 13. Sounds
- Plant. Check: phone.
- The dead, the fence, a door being beaten on, shots and the steam blast. Made in
  code, as in milestone 3, and louder as you get closer.
- **Done when:** you can hear which outside door is under attack from the control
  room.

### 14. The whole night
- Siege. Check: phone.
- Tuned numbers and the reviewer's check.
- **Done when:** one night can be won or lost, and you want to replay it.
