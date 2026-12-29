// Draws the station. It reads where the player is and decides nothing.
import {
  ACESFilmicToneMapping,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Fog,
  Frustum,
  Mesh,
  type Object3D,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  SpotLight,
  Texture,
  Vector4,
  WebGLRenderer,
} from 'three';
import jobs from '../data/jobs.json' with { type: 'json' };
import light from '../data/light.json' with { type: 'json' };
import player from '../data/player.json' with { type: 'json' };
import sky from '../data/sky.json' with { type: 'json' };
import type { Readings } from '../sim/plant.ts';
import { nextRandom } from '../sim/rng.ts';
import { createBetweenRooms } from './between-rooms.ts';
import type { Rect } from './collision.ts';
import type { Door } from './doors.ts';
import { createFloorPlan } from './floor-plan.ts';
import { STATION } from './layout.ts';
import { type Burning, shadowBox } from './light.ts';
import { doorRoom } from './rooms.ts';
import { casts } from './shadows.ts';
import { SKY } from './shapes.ts';
import type { StationScene } from './station-scene.ts';
import type { Walker } from './walker.ts';

// How far the valve's wheel turns before its shadow is worked out again.
const WHEEL_SHADOW = Math.PI / 60;
// Thinner than this and a machine casts no shadow worth working out.
const SHADOW_METRES = 1.5;
const { DECK_THICKNESS, DECKS, DOORS, EQUIPMENT, ROOFS, SOLIDS, WALL_HEIGHT } = STATION;

/** The things worked by hand that are seen to move. */
export interface Moving {
  /** How far open each valve's wheel is, from 0, shut, to 1. */
  feedwaterValve: number;
  isolationValve: number;
  /** Where the needle of the matching dial stands, in turns from the top. */
  outOfStep: number;
  /** The boiler drain's wheel, from 0, shut, to 1. */
  boilerDrain: number;
  /** As the sight glass and the drum gauges show it, from 0, empty, to 1. */
  drumLevel: number;
}

export interface View {
  draw(walker: Walker, fieldOfView: number, doors: readonly Door[], moving: Moving, seconds: number): void;
  /** Stands the zombies about, or takes them away. crowd is true to bring twenty of them instead of a few. */
  show(zombies: boolean, crowd: boolean): void;
  /** Whether the station has loaded. Until it has, or if it can't, there is nothing to see. */
  state(): 'loading' | 'ready' | 'failed';
  /** Sets how brightly the lamps burn. */
  burn(lamps: Burning): void;
  /** Shows what the plant reads: steam, smoke, machines at work and the town's lights. */
  watch(now: Readings, seconds: number): void;
  /** How bright everything lit is, 1 being as made, and how far off the dark closes in. */
  tune(brightness: number, fogFar: number): void;
  resize(width: number, height: number, pixelRatio: number): void;
  /** Works out every shadow again, one lamp to a picture, as when a door moves. Pictures cost the most then. */
  stir(): void;
  /** The last picture's work, how many things the graphics chip has been given so far, and the puffs of steam in the air. */
  counts(): { calls: number; triangles: number; prepared: number; puffs: number };
}

/** Stars scattered over the upper half of the sky, the same every time. */
function stars(): BufferGeometry {
  let state = sky.seed;
  const random = () => {
    const next = nextRandom(state);
    state = next.state;
    return next.value;
  };
  const points: number[] = [];
  for (let i = 0; i < sky.stars; i++) {
    const around = random() * Math.PI * 2;
    const up = 0.05 + random() * 0.95;
    const out = Math.sqrt(1 - up * up);
    points.push(Math.cos(around) * out * sky.distance, up * sky.distance, Math.sin(around) * out * sky.distance);
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3));
}

/** Given a level, shows the floor plan at that height instead, seen from above. */
export function createView(canvas: HTMLCanvasElement, level?: number): View {
  if (level !== undefined) return createFloorPlan(canvas, level);
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const scene = new Scene();
  scene.background = new Color(SKY);
  const fog = new Fog(SKY, light.fogNear, light.fogFar.start);
  scene.fog = fog;

  /** What holds the lamps' light back. */
  const occluders: Rect[] = [
    ...SOLIDS.filter((s) => s.kind === 'wall').map((s) => ({ ...s, top: s.top ?? WALL_HEIGHT })),
    ...DECKS.map((d) => ({ ...d, bottom: (d.top ?? 0) - DECK_THICKNESS })),
    ...ROOFS.map((r) => ({ ...r, bottom: WALL_HEIGHT, top: WALL_HEIGHT + DECK_THICKNESS })),
    ...EQUIPMENT.filter((e) => Math.min(e.maxX - e.minX, e.maxZ - e.minZ, e.top - e.bottom) >= SHADOW_METRES).flatMap(
      (e) => shadowBox(e) ?? [],
    ),
  ];
  const between = createBetweenRooms(occluders);
  scene.add(...between.things.map(({ thing }) => thing));

  // Stars stay the same way off wherever the player walks.
  const starry = new Points(stars(), new PointsMaterial({ color: 0xcfd8ea, size: sky.starPixels, sizeAttenuation: false, fog: false, toneMapped: false }));
  scene.add(starry);

  const eye = new PerspectiveCamera(player.fieldOfView.start, 1, 0.1, sky.distance + 20);
  eye.rotation.order = 'YXZ';
  const inView = new Frustum();

  let built: StationScene | undefined;
  let state: 'loading' | 'ready' | 'failed' = 'loading';
  let shown = '';
  let lamps: Burning = { station: 1, emergency: 0 };
  let stirred = false;
  /** How far round the wheel was when its shadow was last worked out. */
  let shadowed = 0;
  const leaves: (Mesh | undefined)[] = [];
  let doorsBefore = '';
  /** Loaded, but not yet drawn for the first time. */
  let arrived: StationScene | undefined;

  /**
   * Gets the graphics chip ready for the station. Otherwise it would do so the
   * first time each thing came into view, and the game would stop for a moment
   * when a door opened.
   */
  async function prepare(made: StationScene): Promise<void> {
    const parts = [...made.parts, ...leaves.filter((leaf) => leaf !== undefined)];
    // The lamps must be on for this, as they decide how everything is lit.
    made.show(true, true, true);
    // Where the browser can, this happens alongside the game instead of stopping it.
    const alongside = renderer.extensions.has('KHR_parallel_shader_compile');
    const ready = parts.map((part) => (alongside ? renderer.compileAsync(part, eye, scene) : renderer.compile(part, eye, scene)));
    made.show(false, false, false);
    await Promise.all(ready);
    const textures = new Set<Texture>();
    for (const part of parts) {
      part.traverse((thing) => {
        if (!(thing instanceof Mesh)) return;
        for (const material of [thing.material].flat()) for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
      });
    }
    for (const texture of textures) {
      renderer.initTexture(texture);
      await new Promise((next) => requestAnimationFrame(next));
    }
  }

  /** Draws the whole station into one pixel, which the real picture then covers. */
  function rehearse(): void {
    const before: [Object3D, boolean, boolean][] = [];
    scene.traverse((thing) => before.push([thing, thing.visible, thing.frustumCulled]));
    for (const [thing] of before) [thing.visible, thing.frustumCulled] = [true, false];
    const whole = renderer.getViewport(new Vector4());
    renderer.setViewport(0, 0, 1, 1);
    // Twice, as shadows are drawn with the number of lamps in the picture before.
    for (let i = 0; i < 2; i++) {
      for (const [thing] of before) if (thing instanceof SpotLight) thing.shadow.needsUpdate = true;
      renderer.render(scene, eye);
    }
    renderer.setViewport(whole);
    for (const [thing, visible, culled] of before) [thing.visible, thing.frustumCulled] = [visible, culled];
  }

  async function load(): Promise<void> {
    try {
      // Loaded apart from the rest, so that the loading screen is up first.
      const { createStationScene } = await import('./station-scene.ts');
      const made = await createStationScene(scene, occluders, renderer);
      made.burn(lamps);
      DOORS.forEach((door, i) => {
        const look = doorRoom(door) && made.door(door);
        if (!look) return;
        const mesh = new Mesh(look.shape, look.paint);
        casts(mesh);
        mesh.visible = false;
        leaves[i] = mesh;
        scene.add(mesh);
      });
      await prepare(made);
      arrived = made;
    } catch (error) {
      console.error(error);
      state = 'failed';
    }
  }
  void load();

  return {
    tune(brightness, fogFar) {
      between.tune(brightness);
      renderer.toneMappingExposure = brightness;
      fog.far = fogFar;
    },
    show(zombies, crowd) {
      const wanted = `${zombies} ${crowd}`;
      if (!built || wanted === shown) return;
      shown = wanted;
      stirred = true;
      state = 'ready';
      built.show(true, zombies, crowd);
    },
    state: () => state,
    burn(burning) {
      lamps = burning;
      between.burn(burning);
      built?.burn(burning);
    },
    watch(now, seconds) {
      between.watch(now, seconds);
      built?.watch(now);
    },
    draw(walker, fieldOfView, doors, moving, seconds) {
      if (arrived) {
        rehearse();
        [built, arrived] = [arrived, undefined];
      }
      // Anticlockwise to open, as seen from in front.
      const turn = (open: number) => open * jobs.wheelTurns * Math.PI * 2;
      const angle = turn(moving.feedwaterValve);
      // The plant keeps nudging it, and working out shadows again for that would never stop.
      if (Math.abs(angle - shadowed) > WHEEL_SHADOW) [shadowed, stirred] = [angle, true];
      between.set(moving.outOfStep, moving.drumLevel);
      DOORS.forEach((doorway, i) => {
        const amount = doors[i]?.amount ?? 0;
        leaves[i]?.position.set(doorway.slide.x * amount, 0, doorway.slide.z * amount);
      });
      if (eye.fov !== fieldOfView) {
        eye.fov = fieldOfView;
        eye.updateProjectionMatrix();
      }
      eye.position.set(walker.x, walker.y + player.eyeHeight, walker.z);
      eye.rotation.set(walker.pitch, walker.yaw, 0);
      starry.position.copy(eye.position);
      if (state === 'ready') {
        const doorsNow = doors.map((d) => d.amount).join();
        built!.turnWheels(angle, turn(moving.isolationValve));
        built!.turnDrain(turn(moving.boilerDrain));
        const jolt = built!.update(walker, seconds, doors, stirred || doorsNow !== doorsBefore);
        // A shot jolts what is seen, never where the player aims.
        if (jolt) {
          eye.rotation.set(walker.pitch + jolt.pitch, walker.yaw + jolt.yaw, jolt.roll);
          eye.translateX(jolt.x).translateY(jolt.y).translateZ(jolt.z);
        }
        doorsBefore = doorsNow;
        stirred = false;
        leaves.forEach((leaf, i) => leaf && (leaf.visible = built!.doorSeen(i)));
        for (const { thing, box, kind } of between.things) thing.visible = built!.couldShow(box, kind);
        eye.updateMatrixWorld();
        built!.trim(inView.setFromProjectionMatrix(eye.projectionMatrix.clone().multiply(eye.matrixWorldInverse)));
      }
      renderer.render(scene, eye);
    },
    resize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      eye.aspect = width / height;
      eye.updateProjectionMatrix();
    },
    stir() {
      stirred = true;
    },
    counts: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      prepared: (renderer.info.programs?.length ?? 0) + renderer.info.memory.textures + renderer.info.memory.geometries,
      puffs: state === 'ready' ? built!.puffs() : 0,
    }),
  };
}
