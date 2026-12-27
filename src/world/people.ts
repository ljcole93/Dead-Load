// Draws the people standing about. A look test: they do nothing and block nothing.
import { Float32BufferAttribute, type Material, type Scene, Skeleton, SkinnedMesh, Timer, Vector3 } from 'three';
import people from '../data/people.json' with { type: 'json' };
import { buildFigure, idle } from './figure.ts';

type Point = { x: number; y: number; z: number };
type Shade = (at: Point, normal: Point) => readonly number[];

const TURN: Record<string, number> = { south: 0, east: Math.PI / 2, north: Math.PI, west: -Math.PI / 2 };
const LOOKS: Record<string, Record<string, string>> = people.looks;

/** Puts everyone in the scene. Call the result each frame. */
export function addPeople(scene: Scene, material: Material, shade: Shade, cell: number): () => void {
  const standing = people.standing.map((person) => {
    const { geometry, bones, named } = buildFigure(LOOKS[person.look]!);
    const body = new SkinnedMesh(geometry, material);
    body.add(bones[0]!);
    body.updateMatrixWorld(true);
    body.bind(new Skeleton(bones));
    body.position.set(person.x * cell, person.height, person.z * cell);
    body.rotation.y = TURN[person.faces]!;
    body.updateMatrixWorld(true);
    // The light is worked out once, where they stand, as it is for the walls.
    const at = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const own = geometry.getAttribute('color');
    const point = new Vector3();
    const normal = new Vector3();
    const colors = new Float32Array(own.count * 3);
    for (let i = 0; i < at.count; i++) {
      point.fromBufferAttribute(at, i).applyMatrix4(body.matrixWorld);
      normal.fromBufferAttribute(normals, i).transformDirection(body.matrixWorld);
      const [r, g, b] = shade(point, normal);
      colors.set([own.getX(i) * r!, own.getY(i) * g!, own.getZ(i) * b!], i * 3);
    }
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    scene.add(body);
    return named;
  });
  const timer = new Timer();
  return () => {
    timer.update();
    // Each a little out of step with the next.
    standing.forEach((named, i) => idle(named, timer.getElapsed() + i * 2.3));
  };
}
