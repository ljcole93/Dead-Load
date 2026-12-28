import { expect, test } from 'vitest';
import board from '../../src/data/board.json' with { type: 'json' };
import night from '../../src/data/night.json' with { type: 'json' };
import { EQUIPMENT, breakDown } from '../../src/sim/casualties.ts';
import { readPlant, runningPlant, stepPlant, tripTurbine } from '../../src/sim/plant.ts';
import { STATION } from '../../src/world/layout.ts';
import { hallAt } from '../../src/world/rooms.ts';
import { OUTLETS, puffsPerSecond } from '../../src/world/steam.ts';

const running = () => runningPlant(board.startLoad);
const steamFrom = (plant: ReturnType<typeof running>) => puffsPerSecond(readPlant(plant).safetyValves);

test('a plant that runs well shows no steam', () => {
  expect(steamFrom(running())).toBe(0);
});

test('steam shows for just as long as the plant says the safety valves are lifted', () => {
  let plant = tripTurbine(running());
  let lifted = 0;
  for (let tick = 0; tick < 240 * night.ticksPerSecond; tick++) {
    plant = stepPlant(plant);
    const open = readPlant(plant).safetyValves > 0;
    expect(steamFrom(plant) > 0).toBe(open);
    if (open) lifted++;
  }
  expect(lifted).toBeGreaterThan(0);
});

test('the further they lift, the more steam there is, and barely open still shows', () => {
  expect(puffsPerSecond(0.01)).toBeGreaterThan(20);
  expect(puffsPerSecond(1)).toBeGreaterThan(puffsPerSecond(0.5));
  expect(puffsPerSecond(0.5)).toBeGreaterThan(puffsPerSecond(0.01));
});

test('a breakdown makes no steam by itself', () => {
  for (const equipment of EQUIPMENT) expect(steamFrom(breakDown(running(), equipment)), equipment).toBe(0);
});

test('it comes out of both safety valves, in the boiler house', () => {
  const valves = STATION.EQUIPMENT.filter((e) => e.name === 'Safety valves');
  expect(OUTLETS).toHaveLength(2);
  OUTLETS.forEach(({ x, y, z }, i) => {
    const valve = valves[i]!;
    expect(x >= valve.minX && x <= valve.maxX && y >= valve.bottom && y <= valve.top && z >= valve.minZ && z <= valve.maxZ).toBe(true);
    expect(hallAt(x, y, z)).toBe('boiler');
  });
});
