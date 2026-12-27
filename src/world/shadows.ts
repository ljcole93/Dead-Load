// What casts a shadow. Lamps look only at their own layer, so simple stand-ins
// on it can cast for detailed things without ever being drawn.
import type { Mesh } from 'three';

export const SHADOWS = 1;

/** Lets something that moves cast shadows as well as be seen. */
export function casts(mesh: Mesh): void {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.layers.enable(SHADOWS);
}
