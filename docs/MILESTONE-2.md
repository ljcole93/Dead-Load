# Milestone 2 plan: Walkaround

Eight tasks and one addition, 1b, one session and one pull request each. Tasks 1 to 4 settle how the
game feels in small test rooms. Tasks 5 to 8 build the station. If a task feels
wrong on the owner's phone, the next session fixes it before moving on.

## Decisions
- Playtest phone: a recent Android phone, in Chrome.
- The station has several levels, joined by stairs.
- Tap to start hands-on work, and look around while doing it. Walking away stops
  it partway.
- The fence line is about 20 seconds' walk from the control room. Neighboring
  areas are 5 to 8 seconds apart.
- One walking speed and a sprint limited by stamina. No crouch or jump.
- No sprinting while working on equipment. From milestone 4, sprinting makes
  noise that draws the dead.
- Doors stay as the player leaves them.
- Three.js is approved, with `@types/three` for the type checker only.
- Left for later milestones: sound, the board, the handheld and the night clock.

## Tasks

### 1. One room (done)
- A gray room with a few boxes and a pillar, in landscape. The left thumb moves
  and the right thumb looks.
- On screen: a frame counter, a full screen button, and sliders for walk speed,
  look speed and field of view.
- **Done when:** you can walk the room, slide along walls without sticking or
  passing through, and report the slider numbers you like.
- **Passed** on the owner's phone at 120 frames a second. Keep 3 m/s walk, 1x
  look and a 65 degree view.

### 1b. Sprint and stamina (done)
- Pushing the left stick past its edge sprints at 5 m/s, mostly forward only.
  Easing back returns to a walk.
- A stamina bar appears when it isn't full. Sprint lasts 6 seconds and refills
  in 10. If emptied, there is no sprint until it is full again.
- Test sliders for sprint speed and stamina length.
- **Done when:** you can sprint and ease back to a walk without doing either by
  accident, and report the slider numbers you like.
- **Passed** on the owner's phone at 120 frames a second.

### 2. Levels and stairs (done)
- The layout becomes grid data. A two-room test map has a raised landing,
  railings and two stairways.
- **Done when:** you can go up one stairway, along the landing and down the
  other without falling, sticking or jolting.
- **Passed** on the owner's phone at 120 frames a second.

### 3. Doors and the Use button (done)
- Use appears when the player is close to something and facing it, and says what
  it does.
- **Done when:** you can open a door, walk through and shut it behind you. A
  shut door blocks you and never traps you inside it.
- **Passed** on the owner's phone at 120 frames a second.

### 4. The valve (done)
- Tap to start, look around while working, and walk away to stop partway. The
  simulation holds the valve's position, and the 3D wheel only shows it.
- Sprint is off while working on it.
- **Done when:** you can half-turn it, leave, come back and finish from where
  you stopped.

### 5. The station, indoors (done)
- Read docs/REFERENCES.md first and start from its suggested arrangement.
- Turbine hall, pump room and electrical room at ground level. The control room
  is one level up, overlooking the turbine hall. A walkway leads from it to the
  boiler house and its higher drum platform.
- Tests check that every area is reachable and has two ways in. An overhead
  picture shows each level.
- **Done when:** you can walk from the control room to all four other indoor
  areas and back by a different route.

### 6. The station, outdoors (done)
- Read docs/REFERENCES.md first and start from its suggested arrangement.
- Fuel yard, fence line, gate and night sky.
- **Done when:** the fence line is about 20 seconds from the control room, and
  neighboring areas are 5 to 8 seconds apart.

### 7. Equipment and signs (done)
- Read docs/REFERENCES.md first and start from its suggested arrangement.
- Before building, list the equipment, compared with how other plants are
  specified, and wait for the owner's go or no go.
- Plain gray shapes for everything in the design's station table, plus area
  signs. The working valve moves to the pump room.
- Tests check that every piece can be reached on foot.
- **Done when:** you can find any area by its signs, without a map, and turn the
  pump room valve.

### 8. Speed and final walk (done)
- Lamps, darkness and fog, shared repeated parts, and resolution that drops
  before the frame rate does. The sliders move behind a hidden test menu.
- **Done when:** a full lap of every area stays at 30 frames a second or better
  on your phone, and moving around feels good.

## Testing
- The web link updates only after a merge, so each task is merged, then played.
- Draw calls and triangles can be counted in a session. Only the owner's phone
  can show the real frame rate.
