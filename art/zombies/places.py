"""Where things are kept."""

import os
import sys

DATA = os.path.abspath(sys.argv[1])
WORK = os.path.abspath(sys.argv[2])
ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/assets')
MODEL = os.path.join(ASSETS, 'models/zombie.glb')
PICTURES = os.path.join(ASSETS, 'textures')
