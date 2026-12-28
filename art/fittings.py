# Builds the valves that are only for show, as one glTF file.
#
#   python art/fittings.py
#
# Needs Blender's own Python package (pip install bpy==5.3.1). The game never
# runs this. Every design is invented. Each valve is made round an upright pipe
# with its wheel to the east, to the sizes in src/data/pipes.json, and the game
# turns and grows it to suit the pipe. There are many, so each has few faces.
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from parts import DARK, PIPE, ROOT, STEEL, WORN, save
from shapes import Model, triangles

with open(os.path.join(ROOT, 'src/data/pipes.json')) as f:
    SIZE = json.load(f)['valve']


def body(m, fat):
    """The part the pipe runs through, with a flange at each end."""
    half = SIZE['half']
    m.tube([(0, -half + 0.03, 0), (0, -0.07, 0), (0, 0.07, 0), (0, half - 0.03, 0)], [0.08, fat, fat, 0.08], PIPE, sides=8, caps=False)
    for s in (-1, 1):
        low, high = sorted((s * half, s * (half - 0.03)))
        m.tube([(0, low, 0), (0, high, 0)], SIZE['wide'], STEEL, sides=8)


def gate_valve(name):
    """A valve with its wheel chained, so nobody turns it by mistake."""
    m = Model(name)
    body(m, 0.1)
    m.tube([(0.07, 0, 0), (0.2, 0, 0)], [0.066, 0.045], PIPE, sides=6, caps=False)
    m.tube([(0.125, 0, 0), (0.15, 0, 0)], 0.088, STEEL, sides=6)
    m.tube([(0.2, 0, 0), (SIZE['out'], 0, 0)], 0.014, WORN, sides=3)
    x, r = 0.265, SIZE['rim'] - 0.015
    ring = [(x, math.cos(a) * r, math.sin(a) * r) for a in (2 * math.pi * i / 12 for i in range(13))]
    m.tube(ring, 0.015, DARK, 'trim', sides=3, caps=False)
    for i in range(0, 12, 4):
        m.tube([(x, 0, 0), ring[i]], 0.011, DARK, 'trim', sides=3, caps=False)
    # The chain hangs from the rim to the neck of the valve, with a padlock on it.
    chain = [ring[5], (0.24, -0.135, 0.045), (0.19, -0.135, 0.02), (0.165, -0.088, 0.0)]
    m.tube(chain, 0.012, WORN, 'trim', sides=3, caps=False)
    m.box((0.225, -0.175, 0.03), (0.25, -0.13, 0.065), WORN, 'trim')
    return m


def check_valve(name):
    """Lets water through one way only. It works by itself, so it has a cover and no wheel."""
    m = Model(name)
    body(m, 0.12)
    m.tube([(0.07, 0.02, 0), (0.135, 0.02, 0)], 0.085, PIPE, sides=8, caps=False)
    m.tube([(0.135, 0.02, 0), (SIZE['cover'], 0.02, 0)], 0.1, STEEL, sides=8)
    return m


if __name__ == '__main__':
    models = {name: (make(name), None, False) for name, make in {'Gate valve': gate_valve, 'Check valve': check_valve}.items()}
    for name, (m, *_) in models.items():
        print(f'{name:28} {triangles(m):6} triangles')
    save(models, 'fittings.glb')
