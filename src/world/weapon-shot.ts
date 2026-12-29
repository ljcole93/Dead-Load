// What a shot throws out: a brief soft flash, its light, and a wisp of smoke.
// All of it follows from how long ago the shot was and which shot it was, with a
// random of its own that nothing in the simulation reads.
import {
  BufferGeometry,
  CanvasTexture,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import data from '../data/weapon.json' with { type: 'json' };
import { nextRandom } from '../sim/rng.ts';

const SHOT = data.shot;

/** How bright the flash is so long after a shot: full at once, and soon gone. */
export const flashAt = (age: number): number => (age < 0 || age >= SHOT.flashSeconds ? 0 : age < 0.012 ? 1 : (1 - (age - 0.012) / (SHOT.flashSeconds - 0.012)) ** 1.5);

/** The same for the light it throws, which lingers a moment longer. */
export const lightAt = (age: number): number => (age < 0 || age >= SHOT.lightSeconds ? 0 : (1 - age / SHOT.lightSeconds) ** 2);

/** Numbers from 0 to 1 that are the same every time for one shot, and unlike the next one's. */
export function chances(shot: number): () => number {
  let state = shot * 7919 + 17;
  const next = () => {
    const drawn = nextRandom(state);
    state = drawn.state;
    return drawn.value;
  };
  // The first few follow the seed too closely.
  next();
  next();
  return next;
}

/** A soft, lumpy patch, thickest in the middle, with no edge anywhere. */
function cloud(): CanvasTexture {
  const board = document.createElement('canvas');
  board.width = board.height = 128;
  const pen = board.getContext('2d')!;
  const next = chances(3);
  for (let i = 0; i < 26; i++) {
    const [far, turn] = [Math.sqrt(next()) * 30, next() * Math.PI * 2];
    const [x, y, r] = [64 + Math.cos(turn) * far, 64 + Math.sin(turn) * far, 12 + next() * 20];
    const spot = pen.createRadialGradient(x, y, 0, x, y, r);
    spot.addColorStop(0, `rgba(255,255,255,${0.16 + next() * 0.16})`);
    spot.addColorStop(1, 'rgba(255,255,255,0)');
    pen.fillStyle = spot;
    pen.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return new CanvasTexture(board);
}

// Four of flame, and a wide glow that is only seen in the dark.
const SHEETS = 5;

export interface Shot {
  mesh: Mesh;
  /**
   * muzzle and along are where the barrel ends and which way it points, from the
   * eyes. place is how brightly the place is lit, for the smoke, and dark how
   * far it is from lit, from 0 to 1, for the fireball.
   */
  update(age: number | undefined, shot: number, muzzle: Vector3, along: Vector3, place: number, dark: number, eyes: Matrix4): void;
}

/**
 * One shape for flash and smoke, so that they cost one draw call. Colors are
 * already multiplied by how solid they are: a flash only adds light, and smoke
 * also hides a little of what is behind it.
 */
export function buildShot(upClose: (shader: WebGLProgramParametersWithUniforms) => void): Shot {
  const count = SHEETS + SHOT.smokePuffs;
  const places = new Float32BufferAttribute(new Float32Array(count * 12), 3).setUsage(DynamicDrawUsage);
  const colors = new Float32BufferAttribute(new Float32Array(count * 16), 4).setUsage(DynamicDrawUsage);
  const uvs = new Float32BufferAttribute(new Float32Array(count * 8), 2).setUsage(DynamicDrawUsage);
  const corners = Array.from({ length: count }, (_, i) => [0, 1, 2, 0, 2, 3].map((c) => i * 4 + c)).flat();
  const shape = new BufferGeometry().setIndex(corners).setAttribute('position', places).setAttribute('color', colors).setAttribute('uv', uvs);
  const paint = new ShaderMaterial({
    uniforms: { map: { value: cloud() } },
    vertexShader: `attribute vec4 color;
      varying vec4 vColor;
      varying vec2 vUv;
      void main() {
        vColor = color;
        vUv = uv;
        #include <begin_vertex>
        #include <project_vertex>
      }`,
    fragmentShader: `uniform sampler2D map;
      varying vec4 vColor;
      varying vec2 vUv;
      void main() {
        float thick = texture2D(map, vUv).a;
        // The colors are the screen's own: changed over after being thinned, faint smoke would glow.
        gl_FragColor = vColor * thick;
      }`,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
  });
  paint.onBeforeCompile = upClose;
  const mesh = new Mesh(shape, paint);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
  mesh.renderOrder = 2;

  const [middle, long, wide, across] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  /** A rectangle about middle, reaching long and wide each way, its picture turned by spin. */
  const sheet = (i: number, spin: number, red: number, green: number, blue: number, solid: number) => {
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], c) => {
      const at = i * 4 + c;
      places.setXYZ(at, middle.x + long.x * a! + wide.x * b!, middle.y + long.y * a! + wide.y * b!, middle.z + long.z * a! + wide.z * b!);
      colors.setXYZW(at, red, green, blue, solid);
      const turn = spin + Math.atan2(b!, a!);
      uvs.setXY(at, 0.5 + Math.cos(turn) * 0.7, 0.5 + Math.sin(turn) * 0.7);
    });
  };

  return {
    mesh,
    update(age, shot, muzzle, along, place, dark, eyes) {
      mesh.visible = age !== undefined && age < SHOT.smokeSeconds + 0.1;
      if (!mesh.visible) return;
      mesh.matrixWorld.copy(eyes);
      const t = age!;
      const next = chances(shot);
      const flash = flashAt(t);
      // Longer than wide: a white heart, then dull orange tongues. The barrel is
      // seen nearly end on, where a flame laid along it in depth would swing
      // wildly with the least unevenness. So it is laid flat to the eyes, straight
      // on from the barrel as the barrel is seen.
      middle.copy(muzzle).addScaledVector(along, -0.4);
      const onward = Math.atan2(muzzle.y / -muzzle.z - middle.y / -middle.z, muzzle.x / -muzzle.z - middle.x / -middle.z);
      const grown = 1 + SHOT.darkGrowth * dark;
      // As it dies it draws back into the muzzle, or its bright middle would be
      // left hanging in the air.
      const drawnIn = 0.3 + 0.7 * flash;
      for (let i = 0; i < SHEETS - 1; i++) {
        const reach = drawnIn * grown * SHOT.flashLength * (0.75 + next() * 0.5) * [0.45, 1, 0.75, 0.6][i]!;
        const broad = grown * SHOT.flashWidth * (0.75 + next() * 0.5) * [0.6, 1, 0.65, 0.55][i]!;
        const turned = onward + (next() - 0.5) * (i > 1 ? 0.5 : 0.12);
        long.set(Math.cos(turned), Math.sin(turned), 0);
        wide.set(-long.y, long.x, 0).multiplyScalar(broad / 2);
        middle.copy(muzzle).addScaledVector(long, reach * 0.24);
        long.multiplyScalar(reach / 2);
        // In the dark the heart burns white, and the tongues pale.
        const [red, green, blue] = i === 0 ? [1.7 + 1.6 * dark, 1.55 + 1.6 * dark, 1.3 + 1.5 * dark] : [1.05 + 0.5 * dark, 0.6 + 0.45 * dark, 0.22 + 0.3 * dark];
        // The picture is not turned at random: its lumps keep to the line.
        sheet(i, (next() - 0.5) * 0.5, red! * flash, green! * flash, blue! * flash, 0);
      }
      // The glare round it, square on to the eyes.
      middle.copy(muzzle).addScaledVector(along, 0.1);
      long.set(SHOT.flashWidth * 2.4, 0, 0);
      wide.set(0, SHOT.flashWidth * 2.4, 0);
      const glare = SHOT.glow * dark * flash;
      sheet(SHEETS - 1, next() * Math.PI * 2, glare, glare * 0.82, glare * 0.55, 0);
      // Smoke leaves the muzzle fast, slows, rises and spreads.
      for (let i = 0; i < SHOT.smokePuffs; i++) {
        const born = 0.02 + i * 0.022;
        const life = SHOT.smokeSeconds * (0.75 + next() * 0.25);
        const [aside, up, spin, far] = [next() - 0.5, next(), next() * Math.PI * 2, 0.6 + next() * 0.8];
        const old = t - born;
        const solid = old <= 0 || old >= life ? 0 : SHOT.smoke * Math.min(1, old / 0.05) * (1 - old / life) ** 1.6;
        const gone = Math.max(0, old);
        middle.copy(muzzle).addScaledVector(along, 0.04 + 0.16 * far * (1 - Math.exp(-gone * 6)));
        middle.x += aside * 0.12 * gone;
        middle.y += (0.05 + up * 0.09) * gone;
        const size = 0.035 + 0.11 * Math.sqrt(gone);
        across.crossVectors(along, middle).normalize();
        // Drawn out upwards, as a wisp is.
        long.crossVectors(middle, across).normalize().multiplyScalar(size * 1.5);
        wide.copy(across).multiplyScalar(size * 0.7);
        // Gray as the place lights it, and warm while the flash still does.
        const gray = 0.2 + 0.35 * Math.min(1, place);
        const warm = lightAt(t) * 0.5;
        sheet(SHEETS + i, spin + gone * aside * 2, (gray + warm) * solid, (gray + warm * 0.6) * solid, (gray + warm * 0.3) * solid, solid);
      }
      places.needsUpdate = colors.needsUpdate = uvs.needsUpdate = true;
    },
  };
}
