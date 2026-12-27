// How a machine in the map is matched to its model. art/boiler_house.py names
// them the same way: machines of one kind and size share a model.
interface Machine {
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  bottom: number;
  top: number;
}

const short = (metres: number) => String(Math.round(metres * 1000) / 1000);

export const modelName = {
  of: (m: Machine) => `${m.name.replace(/ [AB]$/, '')} ${short(m.maxX - m.minX)}x${short(m.top - m.bottom)}x${short(m.maxZ - m.minZ)}`,
  /** The loader takes spaces and dots out of names. */
  inScene: (name: string) => name.replace(/\s/g, '_').replace(/[[\].:/]/g, ''),
};
