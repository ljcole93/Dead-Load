// Shrinks a downloaded character for a phone: all its parts become one mesh
// colored by corner, which is one draw call, and only the named animations stay.
// node scripts/pack-model.ts <source.gltf> <out.glb> <animation>...
import { readFileSync, writeFileSync } from 'node:fs';

const [source, out, ...wanted] = process.argv.slice(2);
if (!source || !out || wanted.length === 0) throw new Error('Give a source, an output and at least one animation');
const gltf = JSON.parse(readFileSync(source, 'utf8'));
const data = gltf.buffers.map((b: { uri: string }) => Buffer.from(b.uri.split(',')[1]!, 'base64'));

const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as const;
type Kind = keyof typeof TYPES;
interface Values {
  type: string;
  kind: Kind;
  list: number[];
  normalized?: boolean;
}

function read(index: number): Values {
  const a = gltf.accessors[index];
  const view = gltf.bufferViews[a.bufferView];
  const Type = TYPES[a.componentType as Kind];
  const width = SIZES[a.type]!;
  const stride = view.byteStride ?? width * Type.BYTES_PER_ELEMENT;
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const bytes: Buffer = data[view.buffer];
  const list: number[] = [];
  for (let i = 0; i < a.count; i++) {
    const at = start + i * stride;
    const copy = Uint8Array.from(bytes.subarray(at, at + width * Type.BYTES_PER_ELEMENT));
    list.push(...new Type(copy.buffer));
  }
  return { type: a.type, kind: a.componentType, list, normalized: a.normalized };
}

const views: object[] = [];
const accessors: object[] = [];
const chunks: Buffer[] = [];
let length = 0;

function write({ type, kind, list, normalized }: Values): number {
  const Type = TYPES[kind];
  const bytes = Buffer.from(Type.from(list).buffer);
  const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]);
  const width = SIZES[type]!;
  views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length });
  chunks.push(padded);
  length += padded.length;
  const column = (i: number) => list.filter((_, j) => j % width === i);
  accessors.push({
    bufferView: views.length - 1,
    componentType: kind,
    count: list.length / width,
    type,
    ...(normalized ? { normalized } : {}),
    // Required for positions and for animation times.
    ...(kind === 5126 && type !== 'MAT4'
      ? {
          min: Array.from({ length: width }, (_, i) => column(i).reduce((a, b) => Math.min(a, b))),
          max: Array.from({ length: width }, (_, i) => column(i).reduce((a, b) => Math.max(a, b))),
        }
      : {}),
  });
  return accessors.length - 1;
}

const names = ['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0'];
const merged: Record<string, Values> = {};
const colors: number[] = [];
const indices: number[] = [];
let corners = 0;
for (const mesh of gltf.meshes) {
  for (const primitive of mesh.primitives) {
    for (const name of names) {
      const part = read(primitive.attributes[name]);
      const whole = (merged[name] ??= { ...part, list: [] });
      if (whole.kind !== part.kind) throw new Error(`Parts store ${name} differently`);
      for (const v of part.list) whole.list.push(v);
    }
    const count = gltf.accessors[primitive.attributes.POSITION].count;
    const [r, g, b] = gltf.materials[primitive.material].pbrMetallicRoughness.baseColorFactor;
    for (let i = 0; i < count; i++) colors.push(r, g, b);
    for (const i of read(primitive.indices).list) indices.push(i + corners);
    corners += count;
  }
}

const attributes = Object.fromEntries(names.map((name) => [name, write(merged[name]!)]));
attributes['COLOR_0'] = write({ type: 'VEC3', kind: 5126, list: colors });
const index = write({ type: 'SCALAR', kind: 5125, list: indices });
const skin = { ...gltf.skins[0], inverseBindMatrices: write(read(gltf.skins[0].inverseBindMatrices)) };

const animations = wanted.map((name) => {
  const found = gltf.animations.find((a: { name: string }) => a.name.split('|').at(-1) === name);
  if (!found) throw new Error(`No animation called ${name}`);
  const samplers = found.samplers.map((s: { input: number; output: number }) => ({
    ...s,
    input: write(read(s.input)),
    output: write(read(s.output)),
  }));
  return { name, channels: found.channels, samplers };
});

let meshed = false;
const nodes = gltf.nodes.map((node: { mesh?: number; skin?: number }) => {
  if (node.mesh === undefined) return node;
  const { mesh: _mesh, skin: _skin, ...rest } = node;
  if (meshed) return rest;
  meshed = true;
  return { ...rest, mesh: 0, skin: 0 };
});

const json = {
  asset: { version: '2.0' },
  scene: gltf.scene,
  scenes: gltf.scenes,
  nodes,
  skins: [skin],
  animations,
  meshes: [{ primitives: [{ attributes, indices: index }] }],
  accessors,
  bufferViews: views,
  buffers: [{ byteLength: length }],
};
const text = Buffer.from(JSON.stringify(json));
const head = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
const word = (...values: number[]) => Buffer.from(Uint32Array.from(values).buffer);
const body = Buffer.concat(chunks);
writeFileSync(
  out,
  Buffer.concat([word(0x46546c67, 2, 28 + head.length + body.length, head.length, 0x4e4f534a), head, word(body.length, 0x004e4942), body]),
);
console.log(`${out}: ${indices.length / 3} triangles, ${Math.round((28 + head.length + body.length) / 1024)} KB`);
