"""Where things are kept."""

import os
import sys

DATA = os.path.abspath(sys.argv[1])
WORK = os.path.abspath(sys.argv[2])
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/assets/models/zombie-stoker.glb')
