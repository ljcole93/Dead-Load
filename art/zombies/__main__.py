# Makes the dead: one semi-realistic body light enough for a phone, with a much
# lighter copy for those further off, the ways it moves, and pictures that turn
# it into different people. looks.py says who they were, and moves.py how they
# move.
#
#   python art/zombies <MakeHuman's data folder> <an empty folder to work in>
#
# Needs bpy, numpy and pillow. It takes about four minutes.
#
# The body starts from MakeHuman's base mesh, shapes and bone weights, which are
# CC0. They are not kept here. docs/ASSETS.md says where they come from. The
# clothes, paint and movements are this project's own. MakeHuman's sample walks
# are not free to use, so nothing here reads them.
import importlib
import os
import sys

if len(sys.argv) < 3:
    sys.exit('Usage: python art/zombies <MakeHuman data folder> <work folder>')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.makedirs(sys.argv[2], exist_ok=True)
for step in ('shape', 'cloth', 'detail', 'light', 'unfold', 'bake', 'export', 'far'):
    print(step, flush=True)
    importlib.import_module(step).main()
