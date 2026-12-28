// The plant's part of the hidden test menu. It can do things to the plant that
// the player can't, or can't yet.
import data from '../data/board.json' with { type: 'json' };
import { breakDown } from '../sim/casualties.ts';
import {
  coldPlant,
  type Plant,
  runningPlant,
  setLevelControl,
  setLoad,
  stopMachine,
  tripBoiler,
  tripTurbine,
  turnIsolationValve,
} from '../sim/plant.ts';
import { onPress } from './controls.ts';
import { make } from './find.ts';

/** How a session starts: cold, dark and stopped, with the steam isolation valve shut. */
export const sessionPlant = (): Plant => turnIsolationValve(coldPlant(), 0);

/** Already running, with the old level controller minding the drum. */
export const startingPlant = (): Plant => setLevelControl(runningPlant(data.startLoad), true);

/** Takes away both things that power the station. The rest stops by itself. */
export const blackOut = (p: Plant): Plant => stopMachine(tripTurbine(p), 'backupGenerator');

const BUTTONS: [string, (p: Plant) => Plant][] = [
  ['Raise load', (p) => setLoad(p, p.loadDemand + data.testLoadStep)],
  ['Cut load', (p) => setLoad(p, p.loadDemand - data.testLoadStep)],
  ['Running plant', startingPlant],
  ['Trip boiler', tripBoiler],
  ['Trip turbine', tripTurbine],
  ['Trip feed pump', (p) => breakDown(p, p.running.feedPumpB ? 'feedPumpB' : 'feedPumpA')],
  ['Stick valve', (p) => breakDown(p, 'feedwaterValve')],
  ['Plug chute', (p) => breakDown(p, 'chuteA')],
  ['Trip fan', (p) => breakDown(p, 'airFan')],
  ['Black out', blackOut],
];

export function createTestPlant(root: HTMLElement, act: (action: (p: Plant) => Plant) => void): void {
  for (const [label, action] of BUTTONS) onPress(make(root, 'button', 'press', label), () => act(action));
}
