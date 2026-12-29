# What is on a door, checked. src/data/doors.json lays out each kind of door.
# A script builds each thing inside `with door.item(name)`, and door.close()
# stops the build if what came out breaks the layout or its rules, or if
# something was put on the door that the table doesn't know.
import json
import os
from contextlib import contextmanager

with open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'src/data/doors.json')) as f:
    TABLE = json.load(f)
RULES, DOORS = TABLE['rules'], TABLE['doors']
# How far what is built may differ from the table, in metres: about a sign's edge.
CLOSE = 0.002
ROUNDING = 1e-4


def faults(w, h, rects):
    """What breaks the rules among rectangles on one door. rects maps a name to (kind, left, foot, right, top)."""
    found = []
    edge_kinds = RULES['onTheEdge']
    for i, (a, (kind, x0, y0, x1, y1)) in enumerate(rects.items()):
        margin = min(x0, y0, w - x1, h - y1)
        if kind not in edge_kinds and margin < RULES['edge'] - ROUNDING:
            found.append(f'{a} is {margin * 1000:.0f} mm from the edge')
        for b, (other, u0, v0, u1, v1) in list(rects.items())[i + 1:]:
            apart = max(u0 - x1, x0 - u1, v0 - y1, y0 - v1)
            needs = RULES['signToLamp'] if {kind, other} == {'sign', 'lamps'} else RULES['gap']
            if apart < needs - ROUNDING:
                found.append(f'{a} and {b} are {apart * 1000:.0f} mm apart, not {needs * 1000:.0f}')
    for a, (kind, x0, y0, x1, y1) in rects.items():
        if kind == 'name':
            for b, (other, u0, v0, u1, v1) in rects.items():
                if b != a and other not in edge_kinds and v1 > y0 - RULES['gap'] + ROUNDING:
                    found.append(f'{b} is in the band of the name plate, which stands alone at the top')
    return found


class Door:
    """
    One door of one kind on a model. corner is the lower left of its face as
    seen from in front, way is where it faces, and size is how big it was built.
    """

    def __init__(self, m, kind, corner, way, size):
        self.m, self.kind, self.way, self.corner = m, kind, way, corner
        self.plan = DOORS[kind]
        self.right = (way[2], 0, -way[0])
        self.start = len(m.faces)
        self.built = {}
        self.claimed = set()
        # Doors on one face never lie over each other: that is a mistake in the script.
        along = sum(corner[i] * self.right[i] for i in range(3))
        face = sum(corner[i] * way[i] for i in range(3))
        mine = (way, along, corner[1], along + size[0], corner[1] + size[1], face)
        if not hasattr(m, 'doors'):
            m.doors = []
        for other, x0, y0, x1, y1, depth in m.doors:
            if other == way and abs(depth - face) < 0.05 and min(mine[3], x1) - max(along, x0) > ROUNDING and min(mine[4], y1) - max(corner[1], y0) > ROUNDING:
                raise SystemExit(f'{m.name}, {kind}: this door lies over another')
        m.doors.append(mine)
        if size[0] < self.plan['w'] - CLOSE or size[1] < self.plan['h'] - CLOSE:
            raise SystemExit(f'{kind}: built {size[0]:.3f} x {size[1]:.3f}, smaller than the table says')

    def at(self, name, out=0.0):
        """Where the middle of a thing is, so far in front of the door."""
        _, x, y, _, _ = self.plan['items'][name]
        return tuple(c + r * x + w * out + (y if i == 1 else 0) for i, (c, r, w) in enumerate(zip(self.corner, self.right, self.way)))

    def size(self, name):
        return self.plan['items'][name][3:]

    @contextmanager
    def item(self, name):
        start = len(self.m.faces)
        yield self.at(name)
        points = [p for face in self.m.faces[start:] for p in face[0]]
        across = [sum((p[i] - self.corner[i]) * self.right[i] for i in range(3)) for p in points]
        up = [p[1] - self.corner[1] for p in points]
        self.built[name] = (self.plan['items'][name][0], min(across), min(up), max(across), max(up))
        self.claimed.update(range(start, len(self.m.faces)))

    def close(self):
        found = []
        stray = [i for i in range(self.start, len(self.m.faces)) if i not in self.claimed]
        if stray:
            found.append(f'{len(stray)} faces on the door belong to nothing in the table')
        for name, (kind, x, y, w, h) in self.plan['items'].items():
            if name not in self.built:
                found.append(f'{name} was not built')
                continue
            _, x0, y0, x1, y1 = self.built[name]
            if x0 < x - w / 2 - CLOSE or x1 > x + w / 2 + CLOSE or y0 < y - h / 2 - CLOSE or y1 > y + h / 2 + CLOSE:
                found.append(f'{name} is outside its place: {x0:.3f}..{x1:.3f} by {y0:.3f}..{y1:.3f}')
        found += faults(self.plan['w'], self.plan['h'], self.built)
        if found:
            raise SystemExit(f'{self.m.name}, {self.kind}:\n  ' + '\n  '.join(found))
