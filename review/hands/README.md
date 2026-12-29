# What is wrong with the hands (main db29c2c, shotgun branch aaeaada)

The owner, 2026-12-29: the fingers bend backwards on the dead and on the hands
while reloading, and the movement is still not smooth or lifelike. Measured:

1. **The dead** (dead-hands.jpg: left hand above, right hand below, seen from
   outside, inside and ahead). All four fingers of both hands curl over the back
   of the hand; the thumb is on the palm side. `curl` in art/zombies/shape.py
   turns them about the right line with the wrong sign, for both sides.
2. **The gun's left hand** (gun-hand.jpg: gripping above, open for the reload
   below, seen from the muzzle, above and below). The knuckle row lies 35 degrees
   off the line of the palm; a real one is about 80. So the fingers leave the
   palm sideways. Round the pump it passes, let go it looks broken
   (reload-from-the-eyes.jpg). The cause is the method: art/hands.py lays each
   finger along points round the wood and stretches the palm to reach them, and
   nothing holds the hand to a hand's own shape.
3. **The reload's movement**, over 126 frames of three shells: the fingers never
   move, the hand comes to a dead stop 6 times, the gun is all but frozen (1.7
   degrees and 8 mm a second), and every shell goes the same way.

bend.py measures the bends, and the two clay scripts draw a hand without paint
from three sides. They need `bpy`.
