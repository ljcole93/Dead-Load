// What the board can do to the plant, and what each of its buttons says. How
// they look is in boardPages.ts, so that the tests can press these without a page.
import data from '../data/board.json' with { type: 'json' };
import plant from '../data/plant.json' with { type: 'json' };
import {
  type Machine,
  type Motor,
  MOTORS,
  type Plant,
  type Readings,
  resetBoiler,
  resetTurbine,
  setAir,
  setFeedwater,
  setFgr,
  setFuel,
  setLevelControl,
  setLoad,
  setSecondaryAir,
  startMachine,
  startPurge,
  type Step,
  stopMachine,
  tripBoiler,
  tripTurbine,
  whyNot,
} from '../sim/plant.ts';
import { percent } from './alarmText.ts';

export interface Press {
  act: (p: Plant) => Plant;
  /** The step this is, if the plant can refuse it. */
  step?: Step;
  /** Why the board itself can't, where the plant could. */
  no?: (p: Plant) => string | undefined;
  /** Said first, and only a second press goes ahead. For whatever stops or trips something. */
  ask?: string;
}

/** Does what the button does. If the plant refuses, it stays as it was and this has its reason. */
export function press(p: Plant, { act, step, no }: Press): { plant: Plant; reason: string | undefined } {
  const mine = no?.(p);
  return { plant: mine ? p : act(p), reason: mine ?? (step && whyNot(p, step)) };
}

const IN_LOCAL = 'It’s in LOCAL. Turn its switch to REMOTE at its drive.';
const START_AT_DRIVE = 'Start it at its drive.';

const isMotor = (name: Machine): name is Motor => (MOTORS as readonly Machine[]).includes(name);

/** Up or down to the next whole step, going by the percentage on show. */
export function nextSetting(from: number, direction: 1 | -1, most: number): number {
  const steps = Math.round(from * 100) / 100 / data.controlStep;
  // A setting already on a step can come out a hair off it.
  const to = direction > 0 ? Math.floor(steps + 1.001) : Math.ceil(steps - 1.001);
  return Math.min(most, Math.max(0, to * data.controlStep));
}

/** Something set by degrees, with a button for less and one for more. */
export interface Control {
  label: string;
  /** Where it is set. The gauges show what the plant makes of it. */
  read: (now: Readings) => number;
  most: number;
  move: (direction: 1 | -1) => Press;
  /** Set on the boiler page, beside its fan, under this word. The rest are on the controls page. */
  boiler?: string;
  /** Something that can work it instead of the player. */
  auto?: { on: (now: Readings) => boolean; press: (now: Readings) => Press };
}

function control(
  label: string,
  demand: 'loadDemand' | 'fuelDemand' | 'airDemand' | 'secondaryDemand' | 'fgrDemand' | 'feedwaterDemand',
  set: (p: Plant, to: number) => Plant,
  step?: Step,
  most = 1,
): Control {
  return {
    label,
    read: (now) => now[demand],
    most,
    move: (direction) => ({ act: (p) => set(p, nextSetting(p[demand], direction, most)), step }),
  };
}

export const CONTROLS: Control[] = [
  control('Load', 'loadDemand', setLoad, 'setLoad'),
  control('Fuel', 'fuelDemand', setFuel, 'setFuel'),
  { ...control('Air', 'airDemand', setAir), boiler: 'Air' },
  { ...control('Secondary air', 'secondaryDemand', setSecondaryAir), boiler: 'Air' },
  { ...control('FGR', 'fgrDemand', setFgr), boiler: 'FGR' },
  {
    ...control('Feedwater', 'feedwaterDemand', setFeedwater, undefined, plant.feedwaterMost),
    // The old level controller. Working the feedwater by hand switches it off too.
    auto: { on: (now) => now.levelControl, press: (now) => ({ act: (p) => setLevelControl(p, !now.levelControl) }) },
  },
];

/** A button for a machine or a step. What it says and does follows the plant. */
export interface Switch {
  label: (now: Readings) => string;
  state: (now: Readings) => string;
  /** Whether its state stands out, with a lit lamp if it has one. */
  on: (now: Readings) => boolean;
  lamp: boolean;
  press: (now: Readings) => Press;
}

function machine(label: string, name: Machine, words: [on: string, off: string] = ['Running', 'Stopped']): Switch {
  const on = (now: Readings): boolean => now.running[name];
  const local = (now: Readings): boolean => isMotor(name) && now.inLocal[name];
  // The plant's own reason comes first, so that a tripped motor says only that it won't start.
  const atDrive = (p: Plant): string | undefined => (isMotor(name) && p.startAtDriveDue[name] ? (whyNot(p, name) ?? START_AT_DRIVE) : undefined);
  return {
    label: () => label,
    state: (now) => `${on(now) ? words[0] : words[1]}${local(now) ? '\nin local' : ''}`,
    on,
    lamp: true,
    press: (now) => {
      if (local(now)) return { act: (p) => p, no: () => IN_LOCAL };
      return on(now)
        ? { act: (p) => stopMachine(p, name), ask: 'Press again to stop' }
        : { act: (p) => startMachine(p, name), step: name, no: atDrive };
    },
  };
}

/** One button trips it, and then resets it. */
function trip(name: string, tripped: (now: Readings) => boolean, act: Press['act'], reset: Press): Switch {
  return {
    label: (now) => `${tripped(now) ? 'Reset' : 'Trip'} ${name}`,
    state: (now) => (tripped(now) ? 'Tripped' : 'Normal'),
    on: tripped,
    lamp: false,
    press: (now) => (tripped(now) ? reset : { act, ask: 'Press again to trip' }),
  };
}

function purgeState({ fireLit, purgeProgress }: Readings): string {
  if (fireLit) return 'Off';
  if (purgeProgress === 0) return 'Needed';
  return purgeProgress < 1 ? percent(purgeProgress) : 'Done';
}

export const SWITCHES = {
  feedPumpA: machine('Feed pump A', 'feedPumpA'),
  feedPumpB: machine('Feed pump B', 'feedPumpB'),
  boiler: trip('boiler', (now) => now.boilerTripped, tripBoiler, { act: resetBoiler, step: 'resetBoiler' }),
  primaryAirFan: machine('Primary air fan', 'primaryAirFan'),
  secondaryAirFan: machine('Secondary fan', 'secondaryAirFan'),
  fgrFan: machine('FGR fan', 'fgrFan'),
  idFan: machine('ID fan', 'idFan'),
  purge: {
    label: () => 'Purge',
    state: purgeState,
    on: (now) => now.purgeProgress === 1,
    lamp: true,
    press: () => ({ act: startPurge, step: 'startPurge' }),
  },
  feederA: machine('Feeder A', 'feederA'),
  feederB: machine('Feeder B', 'feederB'),
  burnerA: machine('Burner A', 'burnerA', ['On', 'Off']),
  burnerB: machine('Burner B', 'burnerB', ['On', 'Off']),
  oilPump: machine('Oil pump', 'oilPump'),
  conveyor: machine('Conveyor', 'conveyor'),
  turbine: trip('turbine', (now) => now.turbineTripped, tripTurbine, { act: resetTurbine, step: 'resetTurbine' }),
} satisfies Record<string, Switch>;
