// The handheld: a small strip that is always on screen away from the board. It
// shows load, pressure, drum level and the newest alarm.
import { type Alarms, newestAlarm, readAlarm, RED_ALARMS } from '../sim/alarms.ts';
import type { Readings } from '../sim/plant.ts';
import { ALARM_TEXT, DEAD, percent } from './alarmText.ts';
import { make, write } from './find.ts';

const READOUTS: { label: string; read: (now: Readings) => number }[] = [
  { label: 'Load', read: (now) => now.generatorOutput },
  { label: 'Pressure', read: (now) => now.steamPressure },
  { label: 'Drum level', read: (now) => now.drumLevel },
];

export function createHandheld(root: HTMLElement): (now: Readings, alarms: Alarms) => void {
  const readouts = READOUTS.map(({ label, read }) => {
    const readout = make(root, 'div', 'readout');
    make(readout, 'span', 'label', label);
    return { read, value: make(readout, 'b', 'value') };
  });
  const newest = make(root, 'div', 'alarm');
  return (now, alarms) => {
    for (const { read, value } of readouts) write(value, now.gaugesLive ? percent(read(now)) : DEAD);
    const alarm = now.gaugesLive ? newestAlarm(alarms) : undefined;
    write(newest, !now.gaugesLive ? 'No signal' : alarm ? ALARM_TEXT[alarm] : 'No alarms');
    const red = alarm !== undefined && RED_ALARMS.includes(alarm);
    newest.classList.toggle('lit', alarm !== undefined);
    newest.classList.toggle('red', red);
    newest.classList.toggle('amber', alarm !== undefined && !red);
    newest.classList.toggle('sounding', alarm !== undefined && readAlarm(alarms, alarm).sounding);
  };
}
