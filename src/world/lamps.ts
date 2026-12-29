// The station's light. A few real-time lamps with shadows serve whichever zone
// the player is in. Every other lamp, and those same lamps once the player has
// left, are worked out once and kept in the surfaces. So are the emergency lamps,
// which only light up when all the others are out.
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Int8BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  type MeshLambertMaterial,
  MeshStandardMaterial,
  ShaderChunk,
  SpotLight,
  type Texture,
  Vector3,
} from 'three';
import light from '../data/light.json' with { type: 'json' };
import look from '../data/look.json' with { type: 'json' };
import type { Rect } from './collision.ts';
import { type Burning, type Point, lightParts, skyOn } from './light.ts';
import { type Box, within } from './rooms.ts';
import { SHADOWS } from './shadows.ts';

export interface KeyLamp extends Point {
  aim: Point;
}

/** A part of a room, and the lamps that are lit in real time there. */
export interface Zone {
  box: Box;
  lamps: KeyLamp[];
}

/** The light in one room, which every surface in it shares. */
export interface Room {
  zones: Zone[];
  /** 1 while the real-time lamps are in the zone, and 0 once its stored light has taken over. */
  live: { value: number }[];
  /** Light from no lamp: the night sky's, or what a room's own walls throw about. */
  ambient: { value: Color };
  /** Stores the light on a shape where it stands, seen from its own normals. */
  store(shape: BufferGeometry, within?: boolean): BufferGeometry;
}

export interface Lamps {
  /** The real-time lamps, to go in the scene. */
  group: Group;
  /** The night sky's light stays when the lamps go out. A room lit by its own walls keeps only a part of that, from 0 to 1. */
  room(zones: Zone[], others: readonly Point[], ambient: Color, ambientAt?: (normal: Point) => number, inTheDark?: number): Room;
  /** Makes a material take the room's light. */
  paint<T extends MeshStandardMaterial | MeshLambertMaterial>(material: T, room: Room, mute?: { average: Color; keep: number }): T;
  /** Something lit up in itself, which goes out with the lamps. */
  glow(color: number): MeshBasicMaterial;
  /** Keeps the small lights on a panel lit for as long as there is any power, from the batteries too. */
  pilot(material: MeshLambertMaterial): MeshLambertMaterial;
  /** Stand-ins that cast the shadows of these shapes in a room, without their smallest parts. */
  cast(shapes: BufferGeometry[], room: Room): Group;
  /** True while the real-time lamps are in a room. Nothing outside it needs to cast a shadow. */
  serving(room: Room): boolean;
  /**
   * The light at a place from no real-time lamp, on something facing east, west,
   * up, down, south and north, for what is carried about and can't keep its own.
   * Returns how far the real-time lamps light the place, from 0 to 1.
   */
  probe(at: Point, out: readonly Color[]): number;
  /** Moves the lamps to the player's zone. Call once a frame. */
  follow(at: Point, seconds: number, moving: readonly Point[], stirred: boolean): void;
  /** How brightly the station's lamps burn: 1 as normal, 0 for a blackout. */
  power: { value: number };
  /** Sets how brightly every lamp burns. */
  burn(lamps: Burning): void;
}

/**
 * Three.js works out every lamp's light on every pixel. This leaves out a lamp
 * where it can't reach or the surface faces away, along with its shadow.
 */
export function skipUnlit(chunk: string): string {
  const spot = chunk.indexOf('getSpotLightInfo( spotLight, geometryPosition, directLight );');
  if (spot < 0) return chunk;
  const rest = chunk
    .slice(spot)
    .replace(';', ';\n\t\tdirectLight.visible = directLight.visible && liveA + liveB > 0.0 && dot( geometryNormal, directLight.direction ) > 0.0;')
    .replace('RE_Direct( directLight', 'if ( directLight.visible ) RE_Direct( directLight');
  return chunk.slice(0, spot) + rest;
}

/** Surroundings, if given, show as a sheen on the surfaces that can shine. */
export function createLamps(occluders: readonly Rect[], surroundings?: Texture, emergency: readonly Point[] = []): Lamps {
  const power = { value: 1 };
  const spare = { value: 0 };
  const spareColor = { value: new Color(...(light.emergency.color as [number, number, number])).multiplyScalar(light.emergency.strength) };
  const spareLight = lightParts(emergency, occluders);
  const lampColor = { value: new Color(...(light.lamp.color as [number, number, number])) };
  const rooms: Room[] = [];
  const dimmed: { room: Room; ambient: Color; inTheDark: number }[] = [];
  const casters: { group: Group; room: Room }[] = [];
  const glows: { material: MeshBasicMaterial; color: Color }[] = [];
  const pilots: { material: MeshLambertMaterial; bright: number }[] = [];

  const group = new Group();
  const pool = Array.from({ length: look.lamps }, () => {
    const lamp = new SpotLight(lampColor.value, 0, look.lampReach, look.lampAngle, look.lampSoftness, look.lampDecay);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(look.shadowPixels, look.shadowPixels);
    lamp.shadow.bias = -0.0015;
    lamp.shadow.normalBias = 0.03;
    lamp.shadow.camera.near = 0.15;
    // Most of what casts a shadow never moves, so each map is kept until told.
    lamp.shadow.autoUpdate = false;
    lamp.shadow.camera.layers.set(SHADOWS);
    group.add(lamp, lamp.target);
    return lamp;
  });

  let now: { room: Room; index: number } | undefined;
  let level = 0;
  /** Lamps whose shadows are out of date. They take turns, one a frame, as doing them together stutters. */
  const owed = new Set<SpotLight>();
  /** True after the lamps move, until the shadows from where they stood are gone. */
  let arriving = false;
  let sinceMoving = 0;
  let turn = 0;

  /** The zone the player stands in, or else the nearest. */
  function nearest(at: Point): { room: Room; index: number } | undefined {
    let best: { room: Room; index: number } | undefined;
    let least = Infinity;
    for (const room of rooms) {
      room.zones.forEach(({ box }, index) => {
        const away = Math.hypot(
          Math.max(0, box.minX - at.x, at.x - box.maxX),
          Math.max(0, box.bottom - at.y, at.y - box.top),
          Math.max(0, box.minZ - at.z, at.z - box.maxZ),
        );
        if (away < least) [least, best] = [away, { room, index }];
      });
    }
    return best;
  }

  /** Six points at one place, one facing each way, to take the stored light there. */
  const sides = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(new Float32Array(18), 3))
    .setAttribute('normal', new Float32BufferAttribute([1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1], 3));
  /**
   * The light stored for each place it has been asked for, as six points' `stored`
   * and `toward`. Working it out is the dear part, and it never changes.
   */
  const probed = new Map<string, [Float32Array, Float32Array]>();

  return {
    group,
    power,
    probe(at, out) {
      const found = nearest(at);
      if (!found) return 0;
      const { room } = found;
      // It changes slowly, so places a step or so apart share it.
      const key = `${rooms.indexOf(room)},${Math.round(at.x * 3)},${Math.round(at.y * 3)},${Math.round(at.z * 3)}`;
      let taken = probed.get(key);
      if (!taken) {
        const points = sides.getAttribute('position');
        for (let i = 0; i < points.count; i++) points.setXYZ(i, at.x, at.y, at.z);
        room.store(sides);
        taken = [sides.getAttribute('stored').array as Float32Array, sides.getAttribute('toward').array as Float32Array];
        if (probed.size >= 8000) probed.clear();
        probed.set(key, taken);
      }
      const [stored, toward] = taken;
      const [liveA, liveB] = [room.live[0]!.value, room.live[1]!.value];
      out.forEach((color, i) => {
        const lit = (stored[i * 4 + 1]! + stored[i * 4 + 2]! * (1 - liveA) + stored[i * 4 + 3]! * (1 - liveB)) * power.value;
        const batteries = spare.value * toward[i * 4 + 3]!;
        color.copy(room.ambient.value).multiplyScalar(stored[i * 4]! * look.ambientStrength);
        color.r += (lampColor.value.r * lit + spareColor.value.r * batteries) * look.storedStrength;
        color.g += (lampColor.value.g * lit + spareColor.value.g * batteries) * look.storedStrength;
        color.b += (lampColor.value.b * lit + spareColor.value.b * batteries) * look.storedStrength;
      });
      return Math.max(liveA, liveB);
    },
    room(zones, others, ambient, ambientAt, inTheDark = 1) {
      const still = lightParts(others, occluders);
      const keyed = zones.map((zone) => lightParts(zone.lamps, occluders));
      const room: Room = {
        zones,
        live: [{ value: 0 }, { value: 0 }],
        ambient: { value: ambient },
        store(shape, within) {
          const at = shape.getAttribute('position');
          const normal = shape.getAttribute('normal');
          const stored = new Float32Array(at.count * 4);
          const from = new Float32Array(at.count * 4);
          const point = new Vector3();
          const facing = new Vector3();
          const known = new Map<string, readonly [number, number, number, number, number, number, number, number]>();
          for (let i = 0; i < at.count; i++) {
            point.fromBufferAttribute(at, i);
            facing.fromBufferAttribute(normal, i);
            // Light changes slowly, so points a hand apart can share it.
            const key = `${Math.round(point.x * 6)},${Math.round(point.y * 6)},${Math.round(point.z * 6)},${Math.round(facing.x * 3)},${Math.round(facing.y * 3)},${Math.round(facing.z * 3)}`;
            let found = known.get(key);
            if (!found) {
              const base = still(point, facing, within);
              const keys = keyed.map((part) => part(point, facing, within));
              const all = [base, ...keys];
              const sum = all.reduce((total, p) => total + p.glow, 0) || 1;
              const way = (axis: 'x' | 'y' | 'z') => all.reduce((total, p) => total + p.toward[axis] * p.glow, 0) / sum;
              found = [ambientAt ? ambientAt(facing) : skyOn(facing, light.roomFill), base.glow, keys[0]?.glow ?? 0, keys[1]?.glow ?? 0, way('x'), way('y'), way('z'), spareLight(point, facing, within).glow];
              known.set(key, found);
            }
            stored.set(found.slice(0, 4), i * 4);
            from.set(found.slice(4), i * 4);
          }
          return shape.setAttribute('stored', new Float32BufferAttribute(stored, 4)).setAttribute('toward', new Float32BufferAttribute(from, 4));
        },
      };
      rooms.push(room);
      dimmed.push({ room, ambient: ambient.clone(), inTheDark });
      return room;
    },

    paint(material, room, mute) {
      const [liveA, liveB] = room.live;
      if (surroundings && material instanceof MeshStandardMaterial) {
        material.envMap = surroundings;
        material.envMapIntensity = look.reflections;
      }
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, { liveA, liveB, lampPower: power, lampColor, sparePower: spare, spareColor, ambientColor: room.ambient });
        if (mute) Object.assign(shader.uniforms, { muteTo: { value: mute.average }, muteKeep: { value: mute.keep } });
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec4 stored;\nattribute vec4 toward;\nvarying vec4 vStored;\nvarying vec4 vToward;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStored = stored;\nvToward = vec4((viewMatrix * vec4(toward.xyz, 0.0)).xyz, toward.w);');
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec4 vStored;\nvarying vec4 vToward;\nuniform float liveA;\nuniform float liveB;\nuniform float lampPower;\nuniform vec3 lampColor;\nuniform float sparePower;\nuniform vec3 spareColor;\nuniform vec3 ambientColor;\nuniform vec3 muteTo;\nuniform float muteKeep;',
          )
          .replace('#include <map_fragment>', `#include <map_fragment>\n${mute ? 'diffuseColor.rgb = mix(muteTo, diffuseColor.rgb, muteKeep);' : ''}`)
          .replace('#include <lights_fragment_begin>', skipUnlit(ShaderChunk.lights_fragment_begin).replace('( NUM_POINT_LIGHTS > 0 )', '( NUM_POINT_LIGHTS < 0 )'))
          .replace(
            '#include <lights_fragment_maps>',
            `#if defined( USE_ENVMAP ) && defined( STANDARD )
              vec3 roomFill = irradiance;
            #endif
            #include <lights_fragment_maps>
            // Only the sheen is wanted: the stored light already fills the room.
            // It goes out with the lamps, and is dimmed where things meet.
            #if defined( USE_ENVMAP ) && defined( STANDARD )
              irradiance = roomFill;
              #ifdef USE_COLOR_ALPHA
                radiance *= lampPower * vColor.a;
              #else
                radiance *= lampPower;
              #endif
            #endif`,
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            {
              #ifdef USE_COLOR_ALPHA
                float shut = vColor.a;
              #else
                float shut = 1.0;
              #endif
              float real = max(liveA, liveB) * mix(1.0, shut, ${look.contactOnDirect.toFixed(2)});
              reflectedLight.directDiffuse *= real;
              reflectedLight.directSpecular *= real;
              // Any other light, such as a shot's, is added here, as it is none of the room's lamps'.
              #if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
                IncidentLight other;
                for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
                  getPointLightInfo(pointLights[i], geometryPosition, other);
                  RE_Direct(other, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
                }
              #endif
              float lamps = vStored.y + vStored.z * (1.0 - liveA) + vStored.w * (1.0 - liveB);
              #ifdef USE_NORMALMAP
                // Stored light still comes from somewhere, so bumps can show in it.
                float flatOn = dot(nonPerturbedNormal, vToward.xyz);
                lamps *= clamp(1.0 + (dot(normal, vToward.xyz) - flatOn) * 1.4, 0.35, 1.8);
              #endif
              reflectedLight.indirectDiffuse += diffuseColor.rgb * shut * (ambientColor * vStored.x * ${look.ambientStrength.toFixed(2)} + (lampColor * lampPower * lamps + spareColor * sparePower * vToward.w) * ${look.storedStrength.toFixed(2)});
            }`,
          );
      };
      material.customProgramCacheKey = () => `room ${mute ? 'muted' : ''}`;
      return material;
    },

    glow(color) {
      const material = new MeshBasicMaterial({ color, toneMapped: false });
      glows.push({ material, color: material.color.clone() });
      return material;
    },

    pilot(material) {
      pilots.push({ material, bright: material.emissiveIntensity });
      return material;
    },

    burn({ station, emergency: batteries }) {
      power.value = station;
      spare.value = batteries;
      for (const lamp of pool) lamp.intensity = look.lampIntensity * station;
      for (const { material, color } of glows) material.color.copy(color).multiplyScalar(Math.max(0.02, station));
      for (const { room, ambient, inTheDark } of dimmed) room.ambient.value.copy(ambient).multiplyScalar(inTheDark + (1 - inTheDark) * station);
      for (const { material, bright } of pilots) material.emissiveIntensity = bright * Math.max(station, batteries);
    },

    serving: (room) => now?.room === room,

    cast(shapes, room) {
      // In blocks, so that each lamp draws only those it can reach.
      const blocks = new Map<string, number[]>();
      // What lies just outside the room, such as the sides of its doorways, goes with what is next to it.
      const boxes = room.zones.map((zone) => zone.box);
      const row = (at: number, from: number, to: number, size: number) => Math.floor((Math.min(to - 0.01, Math.max(from, at)) - from) / size);
      const [bottom, top] = [Math.min(...boxes.map((b) => b.bottom)), Math.max(...boxes.map((b) => b.top))];
      const [north, south] = [Math.min(...boxes.map((b) => b.minZ)), Math.max(...boxes.map((b) => b.maxZ))];
      const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
      const [across, up] = [new Vector3(), new Vector3()];
      for (const shape of shapes) {
        const at = shape.getAttribute('position');
        const count = shape.index?.count ?? at.count;
        const corner = (i: number) => shape.index?.getX(i) ?? i;
        for (let i = 0; i < count; i += 3) {
          a.fromBufferAttribute(at, corner(i));
          b.fromBufferAttribute(at, corner(i + 1));
          c.fromBufferAttribute(at, corner(i + 2));
          const area = across.subVectors(b, a).cross(up.subVectors(c, a)).length() / 2;
          if (area < look.leastCaster) continue;
          const key = `${row((a.y + b.y + c.y) / 3, bottom, top, look.casterBlock.tall)},${row((a.z + b.z + c.z) / 3, north, south, look.casterBlock.long)}`;
          let block = blocks.get(key);
          if (!block) blocks.set(key, (block = []));
          block.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        }
      }
      const group = new Group();
      const unseen = new MeshBasicMaterial();
      for (const block of blocks.values()) {
        // The normals are never used. Without them these would need a shader of
        // their own, apart from the one that doors and zombies share.
        const shape = new BufferGeometry()
          .setAttribute('position', new Float32BufferAttribute(block, 3))
          .setAttribute('normal', new Int8BufferAttribute(new Int8Array(block.length), 3));
        const mesh = new Mesh(shape, unseen);
        mesh.castShadow = true;
        mesh.layers.set(SHADOWS);
        group.add(mesh);
      }
      casters.push({ group, room });
      return group;
    },

    follow(at, seconds, moving, stirred) {
      const here = now && within(now.room.zones[now.index]!.box, at.x, at.y, at.z, look.zoneMargin);
      const want = here ? now : nearest(at);
      const settled = now !== undefined && want !== undefined && want.room === now.room && want.index === now.index;
      const step = seconds / look.fadeSeconds;
      if (settled) level = arriving ? 0 : Math.min(1, level + step);
      else if (now && level > 0) level = Math.max(0, level - step);
      else {
        now = want;
        arriving = true;
        now?.room.zones[now.index]!.lamps.forEach((key, i) => {
          const lamp = pool[i];
          if (!lamp) return;
          lamp.position.set(key.x, key.y, key.z);
          lamp.target.position.set(key.aim.x, key.aim.y, key.aim.z);
          lamp.updateMatrixWorld();
          lamp.target.updateMatrixWorld();
          owed.add(lamp);
        });
      }
      for (const room of rooms) room.live.forEach((live, i) => (live.value = now?.room === room && now.index === i ? level : 0));
      for (const caster of casters) caster.group.visible = now?.room === caster.room;
      if (stirred) for (const lamp of pool) owed.add(lamp);
      sinceMoving += seconds;
      // Lamps that are out throw no shadows, so those wait until they are back on. Each
      // is drawn once all the same, so that nothing is left to get ready by then.
      if (power.value === 0 && pool.every((lamp) => lamp.shadow.map)) return;
      const [next] = owed;
      if (next) {
        owed.delete(next);
        next.shadow.needsUpdate = true;
        return;
      }
      arriving = false;

      // Shadows of things that always move are caught up on less often.
      if (moving.length > 0 && sinceMoving >= 1 / look.movingShadowsPerSecond) {
        sinceMoving = 0;
        for (let i = 0; i < pool.length; i++) {
          turn = (turn + 1) % pool.length;
          const lamp = pool[turn]!;
          if (!moving.some((m) => Math.hypot(m.x - lamp.position.x, m.y - lamp.position.y, m.z - lamp.position.z) < look.lampReach * 0.7)) continue;
          lamp.shadow.needsUpdate = true;
          break;
        }
      }
    },
  };
}
