// Turns the plant's readings, which are shares, into words with real units. What
// a full share is in each is in src/data/units.json.
import night from '../data/night.json' with { type: 'json' };
import plant from '../data/plant.json' with { type: 'json' };
import data from '../data/units.json' with { type: 'json' };

export type Quantity = keyof typeof data.full;

/** A share of full, in words, such as "600 psi". */
export function reading(quantity: Quantity, share: number): string {
  const { amount, unit, places } = data.full[quantity];
  return `${(share * amount).toFixed(places)} ${unit}`;
}

/** A temperature, which the plant already has in °F. */
export const degrees = (temperature: number): string => `${Math.round(temperature)}°F`;

/** The town's share of what it gets at full load, when the plant has taken its own. */
export const townShare = (townPower: number): number => townPower / (1 - plant.stationUse);

/** All that has been sent, which the plant counts in seconds of output, as energy. A night is so many game hours long. */
export function energySent(powerSent: number): string {
  const secondsAnHour = night.nightSeconds / (night.endHour - night.startHour);
  return `${((townShare(powerSent) * data.full.town.amount) / secondsAnHour).toFixed(1)} MWh`;
}
