// The plant: fuel makes heat, heat makes steam, and feedwater replaces the
// water that leaves as steam. Every amount is a share: 1 is full flow or normal
// pressure, and drum level runs from 0, empty, to 1, full.
import night from '../data/night.json' with { type: 'json' };
import data from '../data/plant.json' with { type: 'json' };

/** Plain data, so it can be saved. Look at it through readPlant. */
export interface Plant {
  /** Where the player has set each control. */
  loadDemand: number;
  fuelDemand: number;
  feedwaterDemand: number;
  /** How far open each valve is. They take time to travel. */
  steamValve: number;
  feedwaterValve: number;
  /** How hard the fire burns, and how much of its heat has reached the water. */
  fire: number;
  heat: number;
  pressure: number;
  /** Water in the drum, without the bubbles in it. */
  water: number;
  /** Level added by bubbles as pressure falls, or lost as it rises. */
  swell: number;
}

/**
 * What the board, the handheld and the tests can see. The locked tests use
 * these and the actions below: add to them, but never rename or remove one.
 */
export interface Readings {
  loadDemand: number;
  fuelDemand: number;
  feedwaterDemand: number;
  drumLevel: number;
  steamPressure: number;
  steamFlow: number;
  feedwaterFlow: number;
}

const share = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * A steady plant at this load, with every control worked by hand and nothing
 * due to go wrong. The locked tests start here, so keep it that way.
 */
export function runningPlant(load: number): Plant {
  const flow = share(load);
  return {
    loadDemand: flow,
    fuelDemand: flow,
    feedwaterDemand: flow,
    steamValve: flow,
    feedwaterValve: flow,
    fire: flow,
    heat: flow,
    pressure: 1,
    water: data.normalLevel,
    swell: 0,
  };
}

// Actions. Each sets a control from 0 to 1, and the plant takes time to follow.
export const setLoad = (p: Plant, to: number): Plant => ({ ...p, loadDemand: share(to) });
export const setFuel = (p: Plant, to: number): Plant => ({ ...p, fuelDemand: share(to) });
export const setFeedwater = (p: Plant, to: number): Plant => ({ ...p, feedwaterDemand: share(to) });

const steamFlow = (p: Plant): number => p.steamValve * p.pressure;

export function readPlant(p: Plant): Readings {
  return {
    loadDemand: p.loadDemand,
    fuelDemand: p.fuelDemand,
    feedwaterDemand: p.feedwaterDemand,
    drumLevel: share(p.water + p.swell),
    steamPressure: p.pressure,
    steamFlow: steamFlow(p),
    feedwaterFlow: p.feedwaterValve,
  };
}

const TICK = 1 / night.ticksPerSecond;

/** Closes part of the gap each tick, so it starts fast and settles slowly. */
const settle = (value: number, target: number, seconds: number): number =>
  value + ((target - value) * TICK) / seconds;

/** Moves at one speed, taking this many seconds from end to end. */
const travel = (value: number, target: number, seconds: number): number =>
  value + Math.min(TICK / seconds, Math.max(-TICK / seconds, target - value));

/** Advances the plant by exactly one tick. */
export function stepPlant(p: Plant): Plant {
  const steam = steamFlow(p);
  // Making more steam than leaves raises pressure. Taking more lowers it.
  const pressure = Math.max(0, p.pressure + ((p.heat - steam) * TICK) / data.pressureSeconds);
  const pressureRate = (pressure - p.pressure) / TICK;
  return {
    ...p,
    steamValve: travel(p.steamValve, p.loadDemand, data.steamValveSeconds),
    feedwaterValve: travel(p.feedwaterValve, p.feedwaterDemand, data.feedwaterValveSeconds),
    // Two delays in a row, so new fuel barely shows at first.
    fire: settle(p.fire, p.fuelDemand, data.fireSeconds),
    heat: settle(p.heat, p.fire, data.heatSeconds),
    pressure,
    water: share(p.water + ((p.feedwaterValve - steam) * TICK) / data.drumFillSeconds),
    // Falling pressure lets the water boil up into bubbles. Rising pressure
    // squeezes them out.
    swell: settle(p.swell, -pressureRate * data.swellSize, data.swellSeconds),
  };
}
