// The handheld: a small strip that is always on screen away from the board. It
// shows load, pressure, drum level and the newest alarm.
import { type Alarms, newestAlarm, readAlarm, RED_ALARMS } from '../sim/alarms.ts';
import type { Readings } from '../sim/plant.ts';
import { ALARM_TEXT, DEAD, percent } from './alarmText.ts';
import { make, write } from './find.ts';
import { reading } from './units.ts';

const READOUTS: { label: string; words: (now: Readings) => string }[] = [
  { label: 'Load', words: (now) => reading('load', now.generatorOutput) },
  { label: 'Pressure', words: (now) => reading('pressure', now.steamPressure) },
  { label: 'Drum level', words: (now) => percent(now.drumLevel) },
];

export function createHandheld(root: HTMLElement): (now: Readings, alarms: Alarms) => void {
  const readouts = READOUTS.map(({ label, words }) => {
    const readout = make(root, 'div', 'readout');
    make(readout, 'span', 'label', label);
    return { words, value: make(readout, 'b', 'value') };
  });
  const newest = make(root, 'div', 'alarm');
  return (now, alarms) => {
    for (const { words, value } of readouts) write(value, now.gaugesLive ? words(now) : DEAD);
    const alarm = now.gaugesLive ? newestAlarm(alarms) : undefined;
    write(newest, !now.gaugesLive ? 'No signal' : alarm ? ALARM_TEXT[alarm] : 'No alarms');
    const red = alarm !== undefined && RED_ALARMS.includes(alarm);
    newest.classList.toggle('lit', alarm !== undefined);
    newest.classList.toggle('red', red);
    newest.classList.toggle('amber', alarm !== undefined && !red);
    newest.classList.toggle('sounding', alarm !== undefined && readAlarm(alarms, alarm).sounding);
  };
}
