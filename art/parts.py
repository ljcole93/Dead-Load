# What the machine scripts share: the paints, the fittings found on most machines,
# and the step that turns a room's machines into one glTF file.
import json
import math
import os

import bpy

from shapes import Model, build, contact_shade, export, triangles

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Muted paint, as light in linear terms. No reds or ambers: those are alarms.
CASING = (0.50, 0.54, 0.50)
STEEL = (0.17, 0.185, 0.19)
DARK = (0.055, 0.06, 0.065)
PIPE = (0.20, 0.235, 0.21)
LAGGING = (0.40, 0.40, 0.375)
MOTOR = (0.10, 0.155, 0.165)
WORN = (0.30, 0.30, 0.29)
KERB = (0.23, 0.225, 0.21)
CHIPS = (0.17, 0.115, 0.07)
SOOT = (0.10, 0.095, 0.09)
# A little brighter than the machines, so that a wheel to turn is easy to find.
GRIP = (0.50, 0.50, 0.46)
# What is behind an opening, and a dark window.
GLASS = (0.028, 0.035, 0.04)
# A motor controller's cabinet and its door.
NEWER = (0.35, 0.385, 0.385)

EAST, WEST, SOUTH, NORTH, UP = (1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1), (0, 1, 0)


def hatch(m, at, way, wide, tall, tint=WORN, dogs=2, backed=True, plain=False):
    """
    A bolted access door on a wall, with hinges and clamps. backed False leaves
    out the faces against the wall, and plain the hinges and clamps, for one too
    high to make them out.
    """
    x, y, z = at
    facing_x = abs(way[0]) > 0
    s = way[0] + way[2]

    def slab(a0, a1, b0, b1, c0, c1, paint, bevel=0.0):
        lo, hi = sorted((s * c0, s * c1))
        against = '' if backed else ('west' if s > 0 else 'east') if facing_x else ('north' if s > 0 else 'south')
        if facing_x:
            m.box((x + lo, y + b0, z + a0), (x + hi, y + b1, z + a1), paint, bevel=bevel, skip=against)
        else:
            m.box((x + a0, y + b0, z + lo), (x + a1, y + b1, z + hi), paint, bevel=bevel, skip=against)

    w, h = wide / 2, tall / 2
    slab(-w - 0.05, w + 0.05, -h - 0.05, h + 0.05, 0, 0.03, STEEL)
    slab(-w, w, -h, h, 0.03, 0.07, tint)
    if plain:
        return
    for b in (-h * 0.6, h * 0.6):
        slab(-w - 0.045, -w + 0.09, b - 0.02, b + 0.02, 0.07, 0.085, DARK)
    for i in range(dogs):
        b = -h * 0.6 + i * (h * 1.2 / max(1, dogs - 1))
        slab(w - 0.05, w + 0.04, b - 0.015, b + 0.015, 0.07, 0.1, DARK)
    slab(w * 0.35, w * 0.35 + 0.025, -0.07, 0.07, 0.07, 0.11, DARK)


def flange(m, at, way, radius, tint=STEEL, bolts=8, thick=0.03, sides=14):
    m.disc(at, way, radius, thick, tint, sides=sides)
    if bolts:
        face = [a + w * thick for a, w in zip(at, way)]
        m.bolts(face, way, radius * 0.82, bolts, DARK, size=min(0.018, radius * 0.12))


def wheel(m, at, way, radius, tint=WORN):
    """A small handwheel on its spindle."""
    x, y, z = at
    ring = []
    for i in range(11):
        a = 2 * math.pi * i / 10
        u, v = math.cos(a) * radius, math.sin(a) * radius
        ring.append((x, y + u, z + v) if way[0] else ((x + u, y + v, z) if way[2] else (x + u, y, z + v)))
    m.tube(ring, 0.011, tint, sides=5, caps=False)
    for i in (0, 5):
        m.tube([ring[i], ring[i + 2 if i else 3]], 0.007, tint, sides=4, caps=False)
    m.tube([[p - w * 0.06 for p, w in zip(at, way)], at], 0.014, DARK, sides=6)


def dial(m, at, way, radius, on=lambda u, v: (u, v)):
    """A round gauge face in a dark case, level with its front. on is where the face is in the room's picture of them."""
    m.tube([[p - w * 0.03 for p, w in zip(at, way)], at], radius * 1.12, DARK, sides=18)
    # Which way is right for somebody looking at it.
    right = (way[2], 0, -way[0])
    points, uvs = [], []
    for i in range(18):
        a = 2 * math.pi * i / 18
        u, v = math.cos(a), math.sin(a)
        points.append((at[0] + way[0] * 0.002 + right[0] * u * radius, at[1] + v * radius, at[2] + way[2] * 0.002 + right[2] * u * radius))
        uvs.append(on(0.5 + u / 2, 0.5 + v / 2))
    m.face(points, (1, 1, 1), 'dial', uvs=uvs)


def sign_cells(names, dials):
    """
    Where each of a room's signs is in its picture, and where the nameplates start
    under them. The game lays them out the same way, in src/world/signs-paint.ts.
    """
    with open(os.path.join(ROOT, 'src/data/safety-signs.json')) as f:
        kit = json.load(f)
    # The signs start under the gauges, which take a row for every four.
    cells, top = {}, 256 * max(1, math.ceil(dials / 4))
    for shape, (w, h) in kit['shapes'].items():
        some = [name for name in names if kit['signs'][name]['shape'] == shape]
        across = 1024 // w
        for i, name in enumerate(some):
            cells[name] = (i % across * w, top + i // across * h, w, h)
        top += math.ceil(len(some) / across) * h
    return cells, max(512, top)


class Plates:
    """
    Where to find each gauge face, sign and name in the one picture a room keeps
    them in. The game draws it from the same list, in src/world/textures.ts.
    """

    def __init__(self, file, slim=False):
        """slim saves triangles in a room that has few to spare: a leaning plate has no edges and one post."""
        self.slim = slim
        with open(os.path.join(ROOT, 'src/data', file)) as f:
            self.list = json.load(f)['plates']
        # A name is its words, with "|" between lines, and how many times wider
        # than tall its plate is: 4, unless it says otherwise.
        self.words = [(word, 4) if isinstance(word, str) else tuple(word[:2]) for word in self.list['words']]
        self.wide = 1024
        self.signs, self.below = sign_cells(self.list['signs'], len(self.list['dials']))
        self.tall = self.below + 64 * math.ceil(len(self.list['words']) / 4)

    def cell(self, x, y, w, h):
        """Turns a place in one cell, measured in pixels from the top, into a place in the picture."""
        return lambda u, v: ((x + u * w) / self.wide, 1 - (y + (1 - v) * h) / self.tall)

    def dial(self, m, at, way, radius, unit):
        i = [face.get('key', face['unit']) for face in self.list['dials']].index(unit)
        dial(m, at, way, radius, self.cell(i % 4 * 256, i // 4 * 256, 256, 256))

    def _flat(self, m, at, way, wide, tall, on):
        # Just inside the cell, so that its neighbors never show at the edge.
        m.flat(at, way, wide, tall, (1, 1, 1), 'dial', uvs=[on(u, v) for u, v in ((0.01, 0.02), (0.99, 0.02), (0.99, 0.98), (0.01, 0.98))])

    def sign(self, m, at, way, wide, name):
        """A painted sign this wide, as tall as its shape in src/data/safety-signs.json makes it."""
        x, y, w, h = self.signs[name]
        self._flat(m, at, way, wide, wide * h / w, self.cell(x, y, w, h))

    def plate(self, m, at, way, wide, name, back=0.012, pins=0.0, flat=False, board=0.0):
        """
        A nameplate or a sign on a flat steel plate of its own, its face at at.
        pins is how far two pins hold the plate off what is behind, such as a
        round shell. A name is as many times wider than tall as the list says.
        flat makes the plate one face of the sign's own picture, which is not
        drawn from up on the boiler, as the yard's painted steel is. board makes
        it this wide, to reach what carries it.
        """
        sign = name in self.signs
        tall = wide * self.signs[name][3] / self.signs[name][2] if sign else wide / dict(self.words)[name]
        right = (way[2], 0, -way[0])
        corner = lambda u, v, out: tuple(at[i] + right[i] * u + (v if i == 1 else 0) - way[i] * out for i in range(3))
        if flat:
            x, y, w, h = self.signs[name] if sign else self._cell_of(name, wide / tall)
            # All of it shows one point of the pale margin, which the tint greys.
            spot = self.cell(x, y, w, h)(0.025, 0.8)
            m.flat(tuple(at[i] - way[i] * 0.003 for i in range(3)), way, max(board, wide + 0.016), tall + 0.016, STEEL, 'dial', uvs=[spot] * 4)
        else:
            a, b = corner(-wide / 2, -tall / 2, back), corner(wide / 2, tall / 2, 0.002)
            m.box(tuple(map(min, a, b)), tuple(map(max, a, b)), STEEL)
        if pins:
            for u in (-wide * 0.35, wide * 0.35):
                m.tube([corner(u, 0, back + pins), corner(u, 0, back)], 0.008, DARK, sides=3 if flat else 5, caps=False)
        if sign:
            self.sign(m, at, way, wide, name)
        else:
            self.word(m, at, way, wide, name, tall)

    def leaning(self, m, at, way, wide, name, foot, lean=50):
        """
        A nameplate or a sign tipped back, to be read by someone standing over it, on two
        legs down to foot. at is the middle of its face.
        """
        sign = name in self.signs
        tall = wide * self.signs[name][3] / self.signs[name][2] if sign else wide / dict(self.words)[name]
        s, c = math.sin(math.radians(lean)), math.cos(math.radians(lean))
        right = (way[2], 0, -way[0])
        out = (way[0] * c, s, way[2] * c)
        up = (-way[0] * s, c, -way[2] * s)
        spot = lambda u, v, back: tuple(at[i] + right[i] * u + up[i] * v - out[i] * back for i in range(3))
        ring = lambda w, h, back: [spot(a * w / 2, b * h / 2, back) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        front, rear = ring(wide + 0.016, tall + 0.016, 0.002), ring(wide + 0.016, tall + 0.016, 0.012)
        m.face(front, STEEL)
        m.face([rear[1], rear[0], rear[3], rear[2]], STEEL)
        for i in range(0 if self.slim else 4):
            j = (i + 1) % 4
            m.face([rear[i], rear[j], front[j], front[i]], STEEL)
        on = self.cell(*(self.signs[name] if sign else self._cell_of(name, wide / tall)))
        m.face(ring(wide, tall, 0), (1, 1, 1), 'dial', uvs=[on(u, v) for u, v in ((0.01, 0.02), (0.99, 0.02), (0.99, 0.98), (0.01, 0.98))])
        for u in (0,) if self.slim else (-wide * 0.35, wide * 0.35):
            top = spot(u, 0, 0.012)
            m.tube([(top[0], foot, top[2]), top], 0.012 if self.slim else 0.007, DARK, sides=3 if self.slim else 4, caps=False)

    def word(self, m, at, way, wide, name, tall=None):
        """A nameplate, a quarter as tall as it is wide unless tall says how tall."""
        tall = tall or wide / 4
        self._flat(m, at, way, wide, tall, self.cell(*self._cell_of(name, wide / tall)))

    def _cell_of(self, name, shape):
        """Where a nameplate's words are: left, top, width and height."""
        i = self.words.index((name, round(shape, 1)))
        return i % 4 * 256, self.below + i // 4 * 64, 256, 64


def slats(m, at, way, wide, tall, count, tint, out=0.014):
    """Openings for air, each under a pressed lip that keeps drips out."""
    pitch = tall / count
    right = (way[2] * wide / 2, 0, -way[0] * wide / 2)
    for k in range(count):
        y = at[1] - tall / 2 + k * pitch
        low, high = y + pitch * 0.3, y + pitch * 0.95
        m.flat((at[0] + way[0] * 0.001, y + pitch * 0.2, at[2] + way[2] * 0.001), way, wide, pitch * 0.4, GLASS)
        spot = lambda s, up, off: (at[0] + s * right[0] + way[0] * off, up, at[2] + s * right[2] + way[2] * off)
        m.face([spot(-1, low, out), spot(1, low, out), spot(1, high, 0.001), spot(-1, high, 0.001)], tint)


def controller(name, w, h, d, bottom):
    """
    A motor's variable speed drive, with its overload inside: one tall door with
    a disconnect, a keypad in a sunken frame, lamps, a selector and a reset
    button, a filtered inlet low down, a fan outlet on the roof and conduit. The
    game draws what is painted on it, where src/world/controllers.ts says. Made
    facing south.
    """
    m = Model(name)
    back, front = -d / 2 + 0.005, d / 2 - 0.09
    door = tuple(c * 1.13 for c in NEWER)
    top = 1.9
    m.box((-w / 2 + 0.05, 0, back), (w / 2 - 0.05, 0.08, front - 0.03), DARK, step=0.5, skip='bottom north')
    m.box((-w / 2 + 0.02, 0.08, back), (w / 2 - 0.02, top, front), NEWER, step=0.6, skip='bottom north')
    m.panel((0, 0.99, front), SOUTH, w - 0.1, 1.76, 0.022, door)
    face = front + 0.022
    # Where everything on the door goes, which the game draws by too.
    with open(os.path.join(ROOT, 'src/data/drive-door.json')) as f:
        items = json.load(f)['items']
    middle = lambda name: (items[name][0] + items[name][2] / 2, items[name][1] + items[name][3] / 2)
    corners = lambda name, out: ((items[name][0], items[name][1], face), (items[name][0] + items[name][2], items[name][1] + items[name][3], face + out))
    # Hinges on the left, and the latch that holds it shut on the right.
    for y in (0.3, 1.0, 1.71):
        m.tube([(-w / 2 + 0.04, y - 0.05, face), (-w / 2 + 0.04, y + 0.05, face)], 0.012, DARK, sides=6)
    m.box(*corners('latch', 0.02), DARK, skip='north')
    x, y = middle('latch')
    m.box((x - 0.01, y - 0.085, face + 0.02), (x + 0.01, y + 0.045, face + 0.04), WORN, skip='north')
    # The air comes in low down through a grille with a filter behind it.
    m.box(*corners('inlet', 0.008), STEEL, skip='north')
    slats(m, (*middle('inlet'), face + 0.008), SOUTH, items['inlet'][2] - 0.05, items['inlet'][3] - 0.04, 13, door)
    # The disconnect, set to ON.
    m.box(*corners('disconnect', 0.03), WORN, skip='north')
    x, y = middle('disconnect')
    y -= 0.01
    m.tube([(x, y, face + 0.03), (x, y, face + 0.045)], 0.05, DARK, sides=14)
    m.box((x - 0.013, y - 0.075, face + 0.045), (x + 0.013, y + 0.075, face + 0.062), STEEL, skip='north')
    # A frame stands round the keypad, so that it sits sunk in it.
    left, low, wide, tall = items['keypad']
    rim = 0.014
    for x0, y0, x1, y1 in ((left, low, left + wide, low + rim), (left, low + tall - rim, left + wide, low + tall),
                           (left, low + rim, left + rim, low + tall - rim), (left + wide - rim, low + rim, left + wide, low + tall - rim)):
        m.box((x0, y0, face), (x1, y1, face + 0.018), WORN, skip='north')
    for lamp in ('lampPower', 'lampRun', 'lampOverload'):
        m.tube([(*middle(lamp), face), (*middle(lamp), face + 0.012)], items[lamp][2] / 2, DARK, sides=10)
    # The selector's collar. The game draws its bar, which turns.
    x, y = middle('selector')
    m.tube([(x, y, face), (x, y, face + 0.02)], items['selector'][2] / 2, DARK, sides=14)
    m.tube([(*middle('reset'), face), (*middle('reset'), face + 0.014)], items['reset'][2] / 2, DARK, sides=10)
    m.tube([(*middle('reset'), face + 0.014), (*middle('reset'), face + 0.035)], 0.026, GRIP, sides=10)
    # The fan that draws the heat out, on the roof, and beside it the conduit.
    m.box((-0.3, top, back + 0.01), (0.3, top + 0.09, front - 0.02), NEWER, skip='bottom north')
    for k in range(5):
        y = top + 0.012 + k * 0.014
        m.flat((0, y + 0.003, front - 0.019), SOUTH, 0.54, 0.006, DARK)
    m.tube([(0.37, top, back + 0.08), (0.37, top + 0.03, back + 0.08)], 0.04, STEEL, sides=8)
    m.tube([(0.37, top + 0.03, back + 0.08), (0.37, h, back + 0.08)], 0.025, STEEL, sides=8, caps=False)
    return m


# Machines in pairs that each carry their own tag, so each has its own model.
# src/world/models.ts names the same ones.
TAGGED = ('Condensate pump', 'Circulating water pump', 'Feed pump', 'Fuel feeder', 'Burner')


def make_room(area, makers, out, loose, top=math.inf, wanted=None):
    """
    Makes every machine that stands in one area of the map, each checked against
    the box it has there. loose holds what isn't a machine on the map, by name.
    top is where the room ends, if another is above it. Given no area, wanted
    says which machines to make, by their row in the map.
    """
    with open(os.path.join(ROOT, 'src/data/map.json')) as f:
        station = json.load(f)
    if area:
        room = next(a for a in station['areas'] if a['name'] == area)
        wanted = lambda e: e['bottom'] < top and room['x'] <= e['x'] < room['x'] + room['w'] and room['z'] <= e['z'] < room['z'] + room['d']
    models = {}
    for e in station['equipment']:
        if not wanted(e):
            continue
        w, h, d = e['w'], round(e['h'] - e['bottom'], 3), e['d']
        # Machines of one kind and size share a model. The game finds it by this name.
        # A pump with its tag on it is no longer like its twin, in the rooms that say so.
        kind = e['name'][:-2] if e['name'][-2:] in (' A', ' B') and e['name'][:-2] not in TAGGED else e['name']
        # Every motor controller is the same cabinet.
        maker = e['name']
        if maker.endswith(' controller'):
            kind = maker = 'Motor controller'
        name = f'{kind} {w:g}x{h:g}x{d:g}'
        if name not in models:
            models[name] = (makers[maker](name, w, h, d, e['bottom']), (w, h, d), e['bottom'] % 4 == 0)
    for name, make in loose.items():
        models[name] = (make(name), None, False)

    total = 0
    for name, (m, box, _) in models.items():
        count = triangles(m)
        total += count
        points = [p for f in m.faces for p in f[0]]
        low = [min(p[i] for p in points) for i in range(3)]
        high = [max(p[i] for p in points) for i in range(3)]
        print(f'{name:28} {count:6} triangles')
        if box:
            limit = ((-box[0] / 2, box[0] / 2), (0, box[1]), (-box[2] / 2, box[2] / 2))
            for i, axis in enumerate('xyz'):
                if low[i] < limit[i][0] - 0.002 or high[i] > limit[i][1] + 0.002:
                    raise SystemExit(f'{name} sticks out of its box along {axis}: {low[i]:.3f} to {high[i]:.3f}')
    print(f'{"All models":28} {total:6} triangles')

    save(models, out)


def save(models, out):
    """Writes models as one glTF file. Each comes with its box, if any, and whether it stands on a floor."""
    path = os.path.join(ROOT, 'src/assets/models', out)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    shades = contact_shade([m for m, _, floor in models.values() if floor])
    shades.update(contact_shade([m for m, _, floor in models.values() if not floor], floor=False))
    build([m for m, _, _ in models.values()], shades)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    export(path)
    print(f'{os.path.getsize(path) / 1e6:.2f} MB written')

