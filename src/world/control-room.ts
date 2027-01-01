// The control room: lit on every pixel, with shadows.
// It only dresses the room. What can be walked into is still the map's.
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  Color,
  Group,
  type Material,
  Mesh,
  MeshLambertMaterial,
  type MeshLambertMaterialParameters,
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
  PlaneGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import room from '../data/control-room.json' with { type: 'json' };
import units from '../data/units.json' with { type: 'json' };
import type { Rect } from './collision.ts';
import type { Lamps, Room } from './lamps.ts';
import { emergencyLamp, lightFrom } from './emergency.ts';
import { STATION } from './layout.ts';
import { TURN } from './models.ts';
import { CONTROL_ROOM, doorstep, within } from './rooms.ts';
import { SKIN, ahead, reach, skinOver, trimmed } from './skin.ts';
import { annunciator, ceilingTiles, chart, clockFace, dials, floorTiles, paintedSteel, wallPaint } from './textures.ts';

const { CELL, DECKS, DECK_THICKNESS, DOORS, EMERGENCY_LAMPS, EQUIPMENT, SOLIDS } = STATION;
const floor = room.floor;
const ceiling = floor + room.ceiling;
const area = CONTROL_ROOM;

/** A box by its corners, or nothing if it has no size. */
function box(minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number): BoxGeometry | undefined {
  if (maxX <= minX || maxY <= minY || maxZ <= minZ) return undefined;
  // Cut up, so that stored light can vary along it.
  const parts = (metres: number) => Math.max(1, Math.round(metres));
  const [w, h, d] = [maxX - minX, maxY - minY, maxZ - minZ];
  return new BoxGeometry(w, h, d, parts(w), parts(h), parts(d)).translate((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
}

/** Takes away the underside of a box. */
function bottomless(shape: BoxGeometry): BoxGeometry {
  const under = shape.groups[3]!;
  const index = Array.from(shape.index!.array);
  index.splice(under.start, under.count);
  shape.setIndex(index);
  return shape;
}

/**
 * Lays a texture by where each corner is, so it runs on across separate boxes.
 * With turnedIn, the paint of a wall goes on round the edges of its openings:
 * a windowsill is the color that the wall has at that height.
 */
function lay(shape: BufferGeometry, across: number, up: number, from = 0, turnedIn = false): BufferGeometry {
  const at = shape.getAttribute('position');
  const normal = shape.getAttribute('normal');
  const uv = shape.getAttribute('uv');
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    if (Math.abs(normal.getY(i)) > 0.5) uv.setXY(i, turnedIn ? (x + z) / across : x / across, turnedIn ? (y - from) / up : z / across);
    else uv.setXY(i, (Math.abs(normal.getX(i)) > 0.5 ? z : x) / across, (y - from) / up);
  }
  return shape;
}

/** Shows one of several pictures that share a texture. */
function cell(shape: BufferGeometry, column: number, columns: number): BufferGeometry {
  const uv = shape.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, (column + uv.getX(i)) / columns);
  return shape;
}

export interface ControlRoom {
  group: Group;
  /** A door leaf of this room's, where the leaf stands when shut. */
  door(leaf: Rect & { bottom: number; top: number }): { shape: BufferGeometry; paint: Material };
}

export function buildControlRoom(lamps: Lamps): ControlRoom {
  const hung = room.lights.map((l) => ({ x: l.x * CELL, y: ceiling - 0.1, z: l.z * CELL, key: l.key }));
  const lit: Room = lamps.room(
    [{ box: area, lamps: hung.filter((l) => l.key).map((l) => ({ ...l, aim: { x: l.x, y: floor, z: l.z } })) }],
    hung.filter((l) => !l.key),
    new Color(...(room.fillColor as [number, number, number])),
    // Light thrown about by pale walls, a little less of it from below.
    (normal) => room.fill * (0.75 + 0.25 * normal.y),
    room.fillInTheDark,
  );
  const material = (settings: MeshStandardMaterialParameters) => lamps.paint(new MeshStandardMaterial(settings), lit);
  // Matte surfaces get the cheap kind of lighting; only shiny ones pay for more.
  const matte = (settings: MeshLambertMaterialParameters) => lamps.paint(new MeshLambertMaterial(settings), lit);
  const paint = {
    wall: matte({ map: wallPaint(room.ceiling), ...ahead(1) }),
    floor: material({ map: floorTiles(), roughness: 0.42 }),
    ceiling: matte({ map: ceilingTiles() }),
    cabinet: matte({ map: paintedSteel('#6d7d73', 61) }),
    face: matte({ map: paintedSteel('#8d978c', 62) }),
    dark: material({ color: 0x25282a, roughness: 0.4, metalness: 0.5 }),
    chrome: material({ color: 0xc3c7c9, roughness: 0.25, metalness: 0.85 }),
    dial: matte({ map: dials(units.controlRoomDials) }),
    windows: matte({ map: annunciator(room.alarmWindows) }),
    chart: matte({ map: chart() }),
    clock: matte({ map: clockFace() }),
    lamp: lamps.pilot(matte({ color: 0x1c3a28, emissive: 0x58d68a, emissiveIntensity: 0.9 })),
  };
  const shapes = new Map<Material, BufferGeometry[]>();
  const add = (of: Material, ...more: (BufferGeometry | undefined)[]) => {
    const list = shapes.get(of) ?? [];
    for (const shape of more) if (shape) list.push(shape);
    shapes.set(of, list);
  };

  // Walls: the part of each wall that shows inside the room, and halfway into
  // its doorways and windows.
  const near = reach(area);
  for (const wall of SOLIDS.filter((s) => s.kind === 'wall' || s.kind === 'box')) {
    const over = skinOver(wall, near);
    const whole = box(over.minX, over.maxX, over.bottom, over.top, over.minZ, over.maxZ);
    if (!whole) continue;
    const skin = trimmed(whole, near);
    // The roof of the safe room is a ceiling from below, so tiles go there in place of paint.
    if (wall.kind === 'box') add(paint.ceiling, lay(box(over.minX, over.maxX, over.bottom, over.bottom + SKIN / 2, over.minZ, over.maxZ)!, 1.2, 1.2));
    add(paint.wall, lay(wall.kind === 'box' ? bottomless(skin) : skin, 2, room.ceiling, floor, true));
  }
  for (const deck of DECKS.filter((d) => d.top === floor)) {
    const skin = box(
      Math.max(area.minX, deck.minX),
      Math.min(area.maxX, deck.maxX),
      floor - DECK_THICKNESS / 2,
      floor + SKIN,
      Math.max(area.minZ, deck.minZ),
      Math.min(area.maxZ, deck.maxZ),
    );
    if (skin) add(paint.floor, lay(skin, 2, 2));
  }
  for (const door of DOORS) {
    const step = doorstep(door, area);
    if (step) add(paint.dark, box(step.minX, step.maxX, step.bottom, step.top, step.minZ, step.maxZ));
  }
  const [wide, deep] = [area.maxX - area.minX, area.maxZ - area.minZ];
  const top = new PlaneGeometry(wide, deep).rotateX(Math.PI / 2).translate(area.minX + wide / 2, ceiling, area.minZ + deep / 2);
  add(paint.ceiling, lay(top, 1.2, 1.2));

  /** Stands something drawn facing south, at the origin, in its place. */
  const place = (x: number, y: number, z: number, faces: string) => (shape: BufferGeometry) =>
    shape.rotateY(TURN[faces]!).translate(x, y, z);
  /** A box by size and middle, before it is placed. */
  const part = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z);
  const knob = (radius: number, depth: number) => new CylinderGeometry(radius, radius, depth, 12);

  /** A round gauge in a bezel, its face to the south. */
  function gauge(put: (s: BufferGeometry) => BufferGeometry, x: number, y: number, z: number, radius: number, which: number) {
    add(paint.dark, put(knob(radius * 1.14, 0.05).rotateX(Math.PI / 2).translate(x, y, z)));
    add(paint.dial, put(cell(new CircleGeometry(radius, 32), which % 4, 4).translate(x, y, z + 0.027)));
  }

  // Upright panels against a wall.
  for (const panel of room.panels) {
    const put = place(panel.x * CELL, floor, panel.z * CELL, panel.faces);
    const w = panel.width;
    add(paint.cabinet, put(lay(part(w, 2.15, 0.2, 0, 1.075, 0.1), 1, 1)));
    add(paint.dark, put(part(w, 0.1, 0.24, 0, 0.05, 0.12)), put(part(w + 0.04, 0.06, 0.24, 0, 2.18, 0.12)));
    add(paint.face, put(lay(part(w - 0.14, 1.25, 0.02, 0, 1.4, 0.21), 1, 1)));
    add(paint.chrome, put(part(0.02, 0.5, 0.025, 0.04, 0.42, 0.215)), put(part(0.02, 0.5, 0.025, -0.04, 0.42, 0.215)));
    add(paint.dark, put(part(0.012, 0.66, 0.01, 0, 0.42, 0.205)));
    for (let i = 0; i < 4; i++) {
      const x = ((i - 1.5) * (w - 0.3)) / 4;
      if (panel.kind === 'gauges') {
        gauge(put, x, 1.75, 0.23, 0.15, i);
        gauge(put, x, 1.32, 0.23, 0.11, i + 2);
      } else {
        add(paint.dark, put(part(0.34, 0.46, 0.05, x, 1.6, 0.23)));
        add(paint.chart, put(new PlaneGeometry(0.27, 0.34).translate(x, 1.63, 0.257)));
        add(paint.chrome, put(part(0.27, 0.02, 0.02, x, 1.41, 0.26)));
      }
      add(paint.dark, put(part(0.16, 0.06, 0.012, x, 1.05, 0.222)));
      add(paint.lamp, put(knob(0.016, 0.02).rotateX(Math.PI / 2).translate(x - 0.06, 0.94, 0.23)));
      add(paint.chrome, put(knob(0.028, 0.05).rotateX(Math.PI / 2).translate(x + 0.06, 0.94, 0.24)));
    }
  }

  const footprint = (name: string) => {
    const found = EQUIPMENT.find((e) => e.name === name);
    if (!found) throw new Error(`No equipment called ${name}`);
    return found;
  };
  const stand = ({ equipment, faces }: { equipment: string; faces: string }) => {
    const e = footprint(equipment);
    const across = faces === 'north' || faces === 'south';
    return {
      put: place((e.minX + e.maxX) / 2, floor, (e.minZ + e.maxZ) / 2, faces),
      width: across ? e.maxX - e.minX : e.maxZ - e.minZ,
      depth: across ? e.maxZ - e.minZ : e.maxX - e.minX,
      height: e.top - e.bottom,
    };
  };

  // The control desk: a plinth, a sloping top with its switches and an upstand of gauges.
  {
    const { put, width, depth, height } = stand(room.desk);
    const front = depth / 2;
    add(paint.dark, put(part(width - 0.1, 0.1, depth - 0.2, 0, 0.05, -0.05)));
    add(paint.cabinet, put(lay(part(width, height - 0.14, depth - 0.08, 0, 0.1 + (height - 0.14) / 2, -0.04), 1, 1)));
    const slope = 0.2;
    const onTop = (s: BufferGeometry) => put(s.rotateX(slope).translate(0, height + 0.01, 0.08));
    add(paint.face, onTop(lay(part(width, 0.06, depth * 0.72, 0, 0, 0), 1, 1)));
    add(paint.chrome, put(part(width, 0.035, 0.035, 0, height - 0.08, front - 0.02)));
    for (let i = 0; i < 18; i++) {
      const x = -width / 2 + 0.14 + (i * (width - 0.28)) / 17;
      add(paint.dark, onTop(part(0.11, 0.008, 0.075, x, 0.033, -0.2)));
      add(paint.chrome, onTop(knob(0.028, 0.045).translate(x, 0.05, -0.03)));
      add(paint.dark, onTop(part(0.012, 0.02, 0.05, x, 0.08, -0.03)));
      if (i % 2 === 0) add(paint.lamp, onTop(knob(0.017, 0.02).translate(x, 0.038, 0.1)));
      else add(paint.dark, onTop(knob(0.022, 0.03).translate(x, 0.043, 0.1)));
      add(paint.chrome, onTop(part(0.02, 0.05, 0.02, x, 0.05, 0.22)));
    }
    add(paint.cabinet, put(lay(part(width, 0.34, 0.14, 0, height + 0.26, -front + 0.07), 1, 1)));
    for (let i = 0; i < 9; i++) gauge(put, -width / 2 + 0.2 + (i * (width - 0.4)) / 8, height + 0.27, -front + 0.15, 0.1, i);
  }

  // The alarm panel: rows of windows over a row of gauges.
  {
    const { put, width, depth, height } = stand(room.annunciator);
    add(paint.cabinet, put(lay(part(width, height, depth, 0, height / 2, 0), 1, 1)));
    add(paint.dark, put(part(width - 0.1, 0.78, 0.03, 0, height - 0.47, depth / 2)));
    add(paint.windows, put(new PlaneGeometry(width - 0.16, 0.72).translate(0, height - 0.47, depth / 2 + 0.017)));
    for (let i = 0; i < 4; i++) gauge(put, ((i - 1.5) * width) / 4.5, 0.85, depth / 2 + 0.02, 0.15, i);
  }

  // Steel frames round the windows, with a mullion about every 1.2 m.
  for (const pane of room.windows) {
    const length = pane.length * CELL;
    const put = place(pane.x * CELL, floor, pane.z * CELL + length / 2, pane.faces);
    const tall = pane.top - pane.bottom;
    for (const y of [pane.bottom, pane.top]) add(paint.dark, put(part(length + 0.08, 0.08, 0.08, 0, y, 0)));
    const bays = Math.max(1, Math.round(length / 1.2));
    for (let i = 0; i <= bays; i++) add(paint.dark, put(part(0.06, tall, 0.07, -length / 2 + (length * i) / bays, pane.bottom + tall / 2, 0)));
  }

  const { clock } = room;
  const onWall = place(clock.x * CELL, floor + clock.height, clock.z * CELL, clock.faces);
  add(paint.dark, onWall(knob(0.23, 0.06).rotateX(Math.PI / 2).translate(0, 0, 0.03)));
  add(paint.clock, onWall(new CircleGeometry(0.2, 40).translate(0, 0, 0.062)));

  for (const lamp of EMERGENCY_LAMPS) {
    const { x, y, z } = lightFrom(lamp);
    if (within(area, x, y, z)) add(paint.face, emergencyLamp(lamp).body);
  }

  // Cable trays under the ceiling.
  for (const tray of room.trays) {
    const [x, y, z] = [tray.x * CELL, floor + tray.height, tray.z * CELL];
    for (const side of [-0.18, 0.18]) add(paint.chrome, part(0.02, 0.07, tray.length, x + side, y, z + tray.length / 2));
    for (let i = 0.15; i < tray.length; i += 0.3) add(paint.chrome, part(0.36, 0.012, 0.03, x, y - 0.03, z + i));
    for (const side of [-0.09, 0, 0.08]) add(paint.dark, knob(0.025, tray.length).rotateX(Math.PI / 2).translate(x + side, y, z + tray.length / 2));
  }

  const group = new Group();
  const shadows: BufferGeometry[] = [];
  for (const [of, list] of shapes) {
    const mesh = new Mesh(lit.store(mergeGeometries(list)), of);
    mesh.receiveShadow = true;
    // Drawn before the little that lies under them.
    mesh.renderOrder = -1;
    group.add(mesh);
    if (of !== paint.ceiling) shadows.push(mesh.geometry);
  }
  group.add(lamps.cast(shadows, lit));

  // Light panels in the ceiling.
  const panel = (x: number, z: number) => new PlaneGeometry(1.2, 0.6).rotateX(Math.PI / 2).translate(x, ceiling - 0.012, z);
  group.add(new Mesh(mergeGeometries(hung.map((l) => panel(l.x, l.z))), lamps.glow(0xfff6e4)));

  const steel = material({ map: paintedSteel('#56707c', 63), roughness: 0.45, metalness: 0.35 });
  return {
    group,
    door: (leaf) => ({ shape: lit.store(lay(box(leaf.minX, leaf.maxX, leaf.bottom, leaf.top, leaf.minZ, leaf.maxZ)!, 1, 1)), paint: steel }),
  };
}
