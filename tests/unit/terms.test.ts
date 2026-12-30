// The station is named in American terms (the table in docs/SIGNAGE.md). None of
// the old names may be left in anything the player can read.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const OLD = [
  'sockets?', 'motor cabinets?', 'stair lights?', 'emergency lamps?', 'main switch', 'battery switch', 'battery panel',
  'station transformer', 'backup oil pump', 'cooling (water )?pumps?', 'make-up', 'chemical pump', 'air removal', 'intake screens?',
  'travell?ing crane', 'door motors?', 'draught', 'exhaust fan', '(?<!primary |secondary )air fan',
];
const old = new RegExp(`\\b(${OLD.join('|')})\\b`, 'i');

const root = new URL('../../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');
const files = (folder: string, ending: string): string[] =>
  (readdirSync(new URL(folder, root), { recursive: true }) as string[]).filter((f) => f.endsWith(ending)).map((f) => `${folder}${f}`);

/** Every string in a data file, but for the notes to whoever edits it. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => (key === 'about' ? [] : strings(inner)));
}

/** The quoted words in a script, with its comments left out. */
const quoted = (code: string): string[] =>
  code
    .replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, '')
    .match(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g) ?? [];

// A plate breaks its words into lines with "|".
const found = (where: string, words: string[]): string[] => words.filter((w) => old.test(w.replaceAll('|', ' '))).map((w) => `${where}: ${w}`);

test('no old term is left in anything the player can read', () => {
  // doors.json has no words of its own: its names are the art scripts' names for the kinds of door.
  const data = files('src/data/', '.json').filter((f) => !f.endsWith('doors.json'));
  const code = files('src/', '.ts');
  expect(data.length).toBeGreaterThan(20);
  expect(code.length).toBeGreaterThan(40);
  expect([
    ...data.flatMap((f) => found(f, strings(JSON.parse(read(f))))),
    ...code.flatMap((f) => found(f, quoted(read(f)))),
    ...found('index.html', read('index.html').replace(/<!--[\s\S]*?-->/g, '').split('\n')),
  ]).toEqual([]);
});

test('the check finds an old term, on a plate too', () => {
  expect(found('a', ['Motor|cabinets|MCC1', 'Make-up water', 'Cooling|water pump A', 'Cooling water intake', 'Motor control center'])).toEqual([
    'a: Motor|cabinets|MCC1',
    'a: Make-up water',
    'a: Cooling|water pump A',
  ]);
});
