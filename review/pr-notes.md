Draft of the pull request's text. Remove the review/ folder before opening it.

## Numbers used, and where from
Pages could not be opened from the build machine, so these come from search result summaries.

| What | Found | Used |
| --- | --- | --- |
| Free recoil energy, 00 buck, 7.5 lb pump | about 26 ft-lb ([Shooting Illustrated](https://www.shootingillustrated.com/articles/2016/9/7/reduced-recoil-shotgun-loads); [Chuck Hawks' table](https://chuckhawks.com/shotgun_recoil_table.htm) gives 23 to 32 for near loads) | by calculation, 4.5 m/s and 15 N·s; raised to 19 N·s, plus a first-picture snap, for weight |
| Length of the recoil event | about 10 ms ([test rig study](https://www.researchgate.net/publication/276247289_Effects_of_breech_bolt_movement_on_felt_recoil_of_a_gas-operated_semi-automatic_sporting_gun)) | the blow is delivered at once |
| Pump shot-to-shot time | 0.5 to 0.8 s ([Action Gunner](https://actiongunner.com/guides/competition-shotgun-setup-guide/)) | shot, stroke and recovery in 0.92 s |
| Loading, one shell at a time | about 1 s ([Shooting Illustrated](https://www.shootingillustrated.com/articles/2018/1/29/shotgun-magazines-box-fed-vs-tube-fed)), 1.5 to 2 s ([Action Gunner](https://actiongunner.com/guides/competition-shotgun-setup-guide/)) | 0.72 s, quicker than life, as the owner asked for forceful |

Not found, and so tuned by eye: how far the muzzle rises and the shoulder gives, the
time of each half of the pump stroke, and anything on how the named game animates its
shotgun. The feel follows the owner's words; nothing of that game is copied.

After the owner asked for more impact: a slight shake of the view on top of the kick
(camera.shake in src/data/weapon.json, its `strength` being the one number to turn),
a jump of about 3.4 degrees, the gun 15 cm back, and a firmer jolt at the pump.
