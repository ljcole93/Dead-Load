# Assets

Every image, sound and font gets a row before it merges.

| File | Made by | License or source |
| --- | --- | --- |
| Area and exit signs (drawn by the game, no file) | This project, `src/world/between-rooms.ts` | Original. Uses the device's own sans-serif font |
| Tag plates, keypads and their screens, small plates, warning signs, lamps and turning selector bars of the drive cabinets (drawn by the game, no file) | This project, `src/world/controllers.ts` and `src/world/textures.ts` | Original. Uses the device's own sans-serif font |
| Feed pumps' outlet pressure gauges, face, needle and case (drawn by the game, no file) | This project, `src/world/discharge.ts` and `src/world/textures.ts` | Original. Uses the device's own sans-serif font |
| Handles of the motor breakers in the switchgear (drawn by the game, no file) | This project, `src/world/breakers.ts` | Original |
| `src/assets/textures/Concrete049_1K-JPG_*.jpg` (Color, NormalGL) | ambientCG | CC0 1.0. Unchanged files from [Concrete049](https://ambientcg.com/view?id=Concrete049), 1K JPG |
| `src/assets/textures/MetalPlates001_1K-JPG_*.jpg` (Color, NormalGL, Roughness) | ambientCG | CC0 1.0. Unchanged files from [MetalPlates001](https://ambientcg.com/view?id=MetalPlates001), 1K JPG |
| Control room textures, gauge faces and labels (drawn by the game, no file) | This project, `src/world/textures.ts` | Original. Uses the device's own sans-serif font |
| Boiler house, pump room, electrical room and turbine hall wall panels and gauge faces (drawn by the game, no file) | This project, `src/world/textures.ts` | Original. Uses the device's own sans-serif font |
| Names, signs, gauge faces and worn paint on the electrical room's, the turbine hall's, the boiler house's and the pump room's machines, and the signs and plates in the yards, on their walls, fence and gate (drawn by the game, no file) | This project, `src/world/textures.ts` | Original. Uses the device's own sans-serif font |
| Painted safety signs and their pictures, and the lighting panels' circuit cards (drawn by the game, no file) | This project, `src/world/signs-paint.ts` and `src/data/safety-signs.json` | Original drawings, made from what each sign means. No standard artwork. Uses the device's own sans-serif font |
| Drum gauge faces and needles, and the water in the sight glass (drawn by the game, no file) | This project, `src/world/textures.ts` and `src/world/gauges.ts` | Original. Uses the device's own sans-serif font |
| Steam and smoke puffs (drawn by the game, no file) | This project, `src/world/textures.ts` | Original |
| The town's lights on the horizon (drawn by the game, no file) | This project, `src/world/town.ts` and `src/data/signs.json` | Original. An invented town, and no real skyline |
| Fan hum, pump whine, safety valve roar, alarm tone, and the burner oil pump, burners' roar, lighting thump and stop (made by the game, no file) | This project, `src/world/sound.ts` and `src/data/sounds.json` | Original. Nothing recorded or copied |
| The flame in the burners' sight ports and its light on the casing (drawn by the game, no file) | This project, `src/world/flame.ts` and `src/data/signs.json` | Original |
| `src/assets/models/boiler-house.glb` (27 models) | This project, `art/boiler_house.py` and the motor controller in `art/parts.py` | Original. Made in Blender from the script |
| `src/assets/models/fittings.glb` (10 valves and other fittings) | This project, `art/fittings.py` | Original. Made in Blender from the script |
| `src/assets/models/electrical-room.glb` (21 models) | This project, `art/electrical_room.py` | Original. Made in Blender from the script |
| `src/assets/models/pump-room.glb` (8 models) | This project, `art/pump_room.py` and the motor controller in `art/parts.py` | Original. Made in Blender from the script |
| `src/assets/models/turbine-hall.glb` (27 models) | This project, `art/turbine_hall.py` | Original. Made in Blender from the script |
| `src/assets/models/yards.glb` (the yards' machines and lamps, the gate, windows, louvres and downpipes) | This project, `art/yards.py` | Original. Made in Blender from the script |
| Outside wall sheeting, wood chips, chain link and the yards' labels (drawn by the game, no file) | This project, `src/world/textures.ts` | Original. Labels use the device's own sans-serif font |
| `src/assets/models/zombie.glb` (the body the dead share, with its sixteen movements inside) | This project, `art/zombies` | Original clothes and movements. The body starts from the base mesh, shapes and bone weights of [MakeHuman](https://github.com/makehumancommunity/makehuman) (makehumancommunity, commit `a8bc2d5`), which are CC0 1.0. Their hands are that mesh's, with the fingers curled towards the palm by `art/zombies/shape.py`. MakeHuman's sample walks are not CC0 and are not used. The falls are simulated by the project's own `art/zombies/ragdoll.py` (no motion capture). `art/zombies/animate.py` rewrites the movements alone, without MakeHuman's data. Shown in the boiler house visual test only |
| `src/assets/textures/zombie-*.webp` (stoker, fitter, ashman, yardman, each with its bumps) | This project, `art/zombies` | Original. Painted by the script |
| `src/assets/models/zombie-far.glb` (the lighter body for the dead further off) | This project, `art/zombies/far.py` | Made by the script from `zombie.glb` above, so it is under the same terms |
| `src/assets/models/weapon.glb` (an invented pump shotgun, gloved hands, and jacket forearms and upper arms) | This project, `art/weapon.py` | Original gun, gloves and sleeves, with no real maker's shape, name or marks. The hands are MakeHuman's base mesh, male shapes, hand and finger joints and bone weights, cut out by `art/hands.py`, posed by joint angles (`src/data/hands.json`): first placed on the gun by `art/hand_fit.py`, then seated against the model the game loads (`art/hand_seat.ts`, and for the right hand by measured adjustments). The stock's wrist is shaped to fit that hand: [MakeHuman](https://github.com/makehumancommunity/makehuman) (makehumancommunity, commit `a8bc2d5`, taken 29 December 2026), CC0 1.0. The download is not kept here. [Lightning Pump Action Rifle](https://opengameart.org/content/lightning-pump-action-rifle) (CC0) was looked at as a standard for wear and timing; nothing from it is in these files |
| `src/assets/textures/weapon.webp`, `weapon-bumps.webp`, `weapon-surface.webp` | This project, `art/weapon.py` | Original. Painted by the script |
| The muzzle flash and smoke (no file) | This project, `src/world/weapon-shot.ts` | Original. Drawn by the game as it runs |
