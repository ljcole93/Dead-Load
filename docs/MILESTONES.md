# Milestones

The game stays playable after every milestone. The owner playtests each one before
the next starts.

1. Skeleton: repo, checks, hooks, web deploy. Done.
2. Walkaround: a plain gray version of the station in 3D, with touch controls,
   walls, doors and one valve that turns. Done when you can walk from the
   control room to every area on a phone, it runs at 30 frames a second or
   better, and moving around feels good. If it doesn't, change the camera or
   controls here, before anything is built on top. Done.
3. Plant: boiler, drum level, turbine, trips, the board, the handheld and the
   first four casualties. Done when you can bring it up from cold, run it, trip
   it, and fix it by hand out in the plant. Done.
4. Siege: one enemy type, fence, doors, one weapon. Done when one night can be
   won or lost, and you want to replay it. If it isn't fun, fix that before
   adding anything. Planned in docs/MILESTONE-4.md.
5. Loop: day phase, economy, fuel deliveries, town and plant upgrades, saves.
   The town's steps in docs/DESIGN.md are the dawn payout, and the fuel piles
   grow to about four times as big, as they hold about 15 tons as drawn.
   Done when three nights play through.
6. Android shell: the same game installed on a phone as an app. Done when saves
   survive closing it and it runs in airplane mode.
7. Depth: the rest of the casualties, more enemies, armed guards and other crew,
   events. Done when 14 nights in a row play well, with no final night. Ask the
   owner when planning it: a steam stop valve at the boiler, so a steam leak has
   two valves to choose from, and a hand valve for the steam that cleans tubes.
8. Polish: tutorial, art, sound, balance, reward ads in test mode. Done when
   someone who has never seen a control room survives night 1 without help.
   Early slice, ahead of milestone 8: new art, first tried in the boiler house
   and the control room. The owner tried it on a phone and chose to keep it. The
   other rooms follow in an order the owner approved, each one ahead of the task
   that needs it:
   1. Pump room and its walkway (done).
   2. Electrical room, before lights out (done).
   3. Turbine hall and turbine floor (done). The new look is now on from the
      start, behind a loading screen.
   4. The yards, the fence and the outside walls, before milestone 4. The night
      gets darker and 20 zombies are tried at once. Then the old look goes.
      (Done. Twenty zombies out of doors at once have not been tried: the zombie
      test is in the boiler house only.)
9. Release: closed test, fixes, store listing, production access, then live
   ads.
10. PC version for Steam. Starts only when milestone 9 is done and the owner says
    so. Begin by moving the `steam` branch up to `main`, which it only marks until
    then. Keyboard, mouse and gamepad controls, a layout for big screens, a
    desktop app, no ads, and a store page. Plan it in its own file first.
