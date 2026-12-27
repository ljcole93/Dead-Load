// Draws the people standing about. A look test: they do nothing and block nothing.
import {
  AnimationMixer,
  BufferAttribute,
  type Material,
  type Object3D,
  type Scene,
  SkinnedMesh,
  Timer,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import people from '../data/people.json' with { type: 'json' };

type Point = { x: number; y: number; z: number };
type Shade = (at: Point, normal: Point) => readonly number[];

const TURN: Record<string, number> = { south: 0, east: Math.PI / 2, north: Math.PI, west: -Math.PI / 2 };

function skinned(root: Object3D): SkinnedMesh {
  let found: SkinnedMesh | undefined;
  root.traverse((o) => {
    if (o instanceof SkinnedMesh) found = o;
  });
  if (!found) throw new Error('The model has no body');
  return found;
}

/** Each corner of the body where it is now, in the world. */
function corners(body: SkinnedMesh): Vector3[] {
  body.skeleton.update();
  const at = body.geometry.getAttribute('position');
  return Array.from({ length: at.count }, (_, i) =>
    body.applyBoneTransform(i, new Vector3().fromBufferAttribute(at, i)).applyMatrix4(body.matrixWorld),
  );
}

/** Puts everyone in the scene once their model has loaded. Call the result each frame. */
export function addPeople(scene: Scene, material: Material, shade: Shade, cell: number): () => void {
  const mixers: AnimationMixer[] = [];
  const loader = new GLTFLoader();
  for (const model of new Set(people.standing.map((p) => p.model))) {
    loader.load(`models/${model}.glb`, (file) => {
      for (const person of people.standing.filter((p) => p.model === model)) {
        const figure = clone(file.scene);
        const body = skinned(figure);
        const mixer = new AnimationMixer(figure);
        mixer.clipAction(file.animations[0]!).play();
        mixer.update(0);
        // The bones are beside the body, so the whole figure has to be placed first.
        figure.updateMatrixWorld(true);
        const heights = corners(body).map((v) => v.y);
        const low = Math.min(...heights);
        const scale = people.heightMetres / (Math.max(...heights) - low);
        figure.scale.setScalar(scale);
        figure.rotation.y = TURN[person.faces]!;
        figure.position.set(person.x * cell, person.height - low * scale, person.z * cell);
        figure.updateMatrixWorld(true);
        // The light is worked out once, where they stand, as it is for the walls.
        body.geometry = body.geometry.clone();
        const own = body.geometry.getAttribute('color');
        const normals = body.geometry.getAttribute('normal');
        const colors = new Float32Array(own.count * 3);
        const normal = new Vector3();
        corners(body).forEach((at, i) => {
          normal.fromBufferAttribute(normals, i).transformDirection(body.matrixWorld);
          const [r, g, b] = shade(at, normal);
          colors.set([own.getX(i) * r!, own.getY(i) * g!, own.getZ(i) * b!], i * 3);
        });
        body.geometry.setAttribute('color', new BufferAttribute(colors, 3));
        body.material = material;
        // Its bounds are those of the unposed model, which would hide it wrongly.
        body.computeBoundingSphere();
        scene.add(figure);
        mixers.push(mixer);
      }
    });
  }
  const timer = new Timer();
  return () => {
    timer.update();
    for (const mixer of mixers) mixer.update(timer.getDelta());
  };
}
