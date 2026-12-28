"""Who the dead were. They share one body, and differ in the pictures painted over it."""

from dataclasses import dataclass

CHEEK, BROW, NECK = ((0.050, -0.118, 0.742), 0.0145, 0.0032), ((0.031, -0.128, 0.845), 0.0085, 0.0014), ((0.052, -0.035, 0.640), 0.024, 0.0048)


def other(wound):
    """The same wound on the other side of him."""
    (x, y, z), size, deep = wound
    return (-x, y, z), size, deep


@dataclass(frozen=True)
class Look:
    # Moves every blotch, stain and crease of dirt somewhere else.
    shift: float = 0
    # How dark his skin was, for red, green and blue.
    tone: tuple = (1, 1, 1)
    hair: tuple = (0.165, 0.145, 0.125)
    # From bald at 0 to thin at 1.
    haired: float = 1
    beard: float = 0
    # Where each wound is, how wide and how deep.
    wounds: tuple = (other(CHEEK), BROW, NECK)
    # How much of what it last ate is still on its face and its shirt.
    fed: float = 1
    # The hand it eats with, 1 for the left and -1 for the right.
    hand: int = -1
    # An eye it has lost, the same way round.
    blind: int = 0
    # Burned down its left side.
    burned: bool = False
    shirt: tuple = (0.445, 0.440, 0.385)
    checked: bool = False
    trousers: tuple = (0.205, 0.190, 0.178)
    # Pale ash, lying on whatever faces up.
    ash: float = 0
    # Where its shirt is torn and its trousers are, seen from the front.
    rips: tuple = (((0.085, 0.235), (1, 0.40)), ((-0.150, -0.285), (1, -0.25)))


LOOKS = {
    'stoker': Look(),
    'fitter': Look(
        shift=5.37,
        tone=(1.04, 0.97, 0.95),
        hair=(0.30, 0.285, 0.265),
        beard=1,
        wounds=(other(BROW), other(NECK), ((-0.020, -0.075, 0.600), 0.017, 0.0036)),
        fed=0.55,
        hand=1,
        shirt=(0.310, 0.222, 0.198),
        checked=True,
        trousers=(0.165, 0.185, 0.220),
        rips=(((-0.095, 0.180), (1, -0.55)), ((0.155, -0.300), (1, 0.15))),
    ),
    'ashman': Look(
        shift=11.83,
        tone=(0.93, 0.94, 0.98),
        haired=0,
        wounds=(other(CHEEK), other(NECK)),
        fed=0.35,
        burned=True,
        shirt=(0.215, 0.245, 0.280),
        trousers=(0.320, 0.295, 0.245),
        ash=1,
        rips=(((0.070, 0.165), (1, 0.20)), ((0.150, -0.240), (1, -0.35))),
    ),
    'yardman': Look(
        shift=23.19,
        tone=(0.56, 0.48, 0.44),
        hair=(0.050, 0.046, 0.044),
        haired=1.25,
        wounds=(CHEEK, ((-0.052, -0.095, 0.850), 0.0120, 0.0020)),
        fed=0.8,
        blind=1,
        shirt=(0.285, 0.282, 0.232),
        trousers=(0.215, 0.182, 0.152),
        rips=(((-0.080, 0.260), (1, 0.70)), ((-0.150, -0.330), (1, 0.30))),
    ),
}
