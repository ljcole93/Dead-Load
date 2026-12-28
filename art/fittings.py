# Builds the valves that are only for show, as one glTF file.
#
#   python art/fittings.py
#
# Needs Blender's own Python package (pip install bpy==5.3.1). The game never
# runs this. Every design is invented. Each fitting is made round an upright pipe
# with its wheel to the east, to the sizes in src/data/pipes.json, and the game
# turns and grows it to suit the pipe. There are many, so each has few faces.
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from parts import DARK, MOTOR, PIPE, ROOT, STEEL, WORN, save
from shapes import Model, triangles

with open(os.path.join(ROOT, 'src/data/pipes.json')) as f:
    KINDS = json.load(f)['fittings']['kinds']


def body(m, size, fat):
    """The part the pipe runs through, with a flange at each end."""
    half = size['half']
    m.tube([(0, -half + 0.03, 0), (0, 0, 0), (0, half - 0.03, 0)], [0.08, fat, 0.08], PIPE, sides=8, caps=False)
    for s in (-1, 1):
        low, high = sorted((s * half, s * (half - 0.03)))
        m.tube([(0, low, 0), (0, high, 0)], size['wide'], STEEL, sides=8)


def ring(m, x, r, thick, parts=10):
    """A handwheel on its spokes. Gives back the middle of its rim."""
    rim = [(x, math.cos(a) * r, math.sin(a) * r) for a in (2 * math.pi * i / parts for i in range(parts + 1))]
    m.tube(rim, thick, DARK, 'trim', sides=3, caps=False)
    m.tube([rim[0], rim[parts // 2]], 0.011, DARK, 'trim', sides=3, caps=False)
    m.tube([(x, 0, -r), (x, 0, r)], 0.011, DARK, 'trim', sides=3, caps=False)
    return rim


def gate_valve(name, size):
    """A valve with its wheel chained, so nobody turns it by mistake."""
    m = Model(name)
    body(m, size, 0.108)
    m.tube([(0.07, 0, 0), (0.2, 0, 0)], [0.07, 0.045], PIPE, sides=6, caps=False)
    m.tube([(0.125, 0, 0), (0.15, 0, 0)], 0.088, STEEL, sides=6)
    m.tube([(0.2, 0, 0), (size['out'], 0, 0)], 0.014, WORN, sides=3)
    rim = ring(m, 0.265, size['rim'] - 0.015, 0.015)
    # The chain hangs from the rim to the neck of the valve, with a padlock on it.
    m.tube([rim[4], (0.215, -0.135, 0.03), (0.165, -0.088, 0.0)], 0.012, WORN, 'trim', sides=3, caps=False)
    m.box((0.205, -0.175, 0.015), (0.23, -0.13, 0.05), WORN, 'trim', skip='top')
    return m


def check_valve(name, size):
    """Lets water through one way only. It works by itself, so it has a cover and no wheel."""
    m = Model(name)
    body(m, size, 0.12)
    m.tube([(0.07, 0, 0), (0.135, 0, 0)], 0.085, PIPE, sides=8, caps=False)
    m.tube([(0.135, 0, 0), (size['out'], 0, 0)], size['rim'], STEEL, sides=8)
    return m


def automatic_valve(name, size):
    """Worked by air pushing on a disc in the pan on top, so nobody has to turn it."""
    m = Model(name)
    body(m, size, 0.112)
    out, r = size['out'], size['rim']
    m.tube([(0.07, 0, 0), (0.16, 0, 0)], [0.068, 0.05], PIPE, sides=6, caps=False)
    m.tube([(0.16, 0, 0), (0.33, 0, 0)], 0.016, WORN, sides=4, caps=False)
    for s in (-1, 1):
        m.box((0.15, s * 0.055 - 0.011, -0.022), (0.33, s * 0.055 + 0.011, 0.022), STEEL, skip='east west')
    m.tube([(0.32, 0, 0), (0.365, 0, 0), (0.385, 0, 0), (0.41, 0, 0), (out, 0, 0)], [0.06, r - 0.012, r - 0.012, 0.09, 0.03], MOTOR, sides=12)
    m.tube([(0.367, 0, 0), (0.383, 0, 0)], r, STEEL, sides=12)
    return m


def metering_valve(name, size):
    """Lets a set trickle through. Its little wheel turns over a dial that shows how much."""
    m = Model(name)
    body(m, size, 0.09)
    m.tube([(0.06, 0, 0), (0.17, 0, 0)], [0.06, 0.04], PIPE, sides=6, caps=False)
    m.tube([(0.17, 0, 0), (0.182, 0, 0)], size['rim'] - 0.004, WORN, sides=12)
    for i in range(6):
        a = math.pi * i / 3
        c, s = math.cos(a), math.sin(a)
        m.tube([(0.185, c * 0.062, s * 0.062), (0.185, c * 0.09, s * 0.09)], 0.004, DARK, 'trim', sides=3, caps=False)
    m.tube([(0.18, 0, 0), (size['out'], 0, 0)], 0.013, WORN, sides=4)
    ring(m, 0.245, 0.07, 0.012, parts=8)
    return m


def cock(name, size):
    """A little valve that a quarter turn of its lever shuts. The lever lies along the pipe while it is open."""
    m = Model(name)
    half = size['half']
    m.tube([(0, -half, 0), (0, half, 0)], size['wide'] - 0.012, STEEL, sides=6)
    m.box((-0.055, -0.05, -0.055), (0.072, 0.05, 0.055), PIPE, skip='bottom top')
    m.tube([(0.07, 0, 0), (0.13, 0, 0)], 0.02, WORN, sides=4, caps=False)
    m.box((0.122, -0.02, -0.02), (size['out'], size['rim'], 0.02), DARK, 'trim')
    return m


def flow_limiter(name, size):
    """A plate with a small hole in it, bolted between two flanges, with a tab that says so."""
    m = Model(name)
    half = size['half']
    for s in (-1, 1):
        low, high = sorted((s * half, s * 0.008))
        m.tube([(0, low, 0), (0, high, 0)], size['wide'], STEEL, sides=10)
    m.tube([(0, -0.008, 0), (0, 0.008, 0)], size['wide'] - 0.012, WORN, sides=10, caps=False)
    m.box((0.12, -0.007, -0.028), (size['out'], 0.007, 0.028), WORN)
    for i in range(5):
        a = 2 * math.pi * (i + 0.5) / 5
        m.tube([(math.cos(a) * 0.108, -half, math.sin(a) * 0.108), (math.cos(a) * 0.108, half, math.sin(a) * 0.108)], 0.012, DARK, 'trim', sides=3)
    return m


def steam_trap(name, size):
    """Lets out water but holds back steam. A float inside its pot works it, so there is nothing to turn."""
    m = Model(name)
    body(m, size, 0.07)
    out, r = size['out'], size['rim']
    m.tube([(0.03, -r + 0.01, 0), (0.03, -r + 0.04, 0), (0.03, 0.05, 0)], [0.05, 0.095, 0.095], PIPE, sides=8)
    m.tube([(0.03, 0.05, 0), (0.03, 0.075, 0)], 0.115, STEEL, sides=8)
    m.tube([(0.03, 0.075, 0), (0.03, r - 0.01, 0)], [0.085, 0.045], PIPE, sides=8)
    m.box((0.115, -0.05, -0.03), (out, 0.02, 0.03), WORN)
    return m


def damper(name, size):
    """The lever outside a duct that turns the flap inside it. It is pinned to a plate with holes."""
    m = Model(name)
    half, wide, out = size['half'], size['wide'], size['out']
    m.box((0, -half, -wide), (0.012, half, wide), STEEL, skip='west')
    m.tube([(0.012, 0, 0), (0.06, 0, 0)], 0.05, WORN, sides=8)
    m.tube([(0.06, 0, 0), (out, 0, 0)], 0.02, DARK, sides=6)
    # The curved plate, and the lever lying across it.
    reach = size['rim'] - 0.03
    arc = [(0.045, math.cos(a) * 0.16, math.sin(a) * 0.16) for a in (math.radians(d) for d in (-50, -25, 0, 25, 50))]
    m.tube(arc, 0.014, WORN, sides=4)
    a = math.radians(28)
    tip = (0.085, math.cos(a) * reach, math.sin(a) * reach)
    m.tube([(0.085, 0, 0), tip], 0.014, DARK, 'trim', sides=4)
    m.tube([(0.03, math.cos(a) * 0.16, math.sin(a) * 0.16), (0.11, math.cos(a) * 0.16, math.sin(a) * 0.16)], 0.012, WORN, sides=4)
    return m


MAKERS = {'gate': gate_valve, 'check': check_valve, 'automatic': automatic_valve, 'metering': metering_valve, 'cock': cock, 'limiter': flow_limiter, 'trap': steam_trap, 'damper': damper}

if __name__ == '__main__':
    models = {}
    for kind, size in KINDS.items():
        m = MAKERS[kind](size['model'], size)
        models[size['model']] = (m, None, False)
        print(f'{size["model"]:28} {triangles(m):6} triangles')
    save(models, 'fittings.glb')
