const { chromium } = require('playwright');
const F = 'font-family="Liberation Sans, Arial, sans-serif"';
const INK = '#1b1d1e', CASE = '#a9b1b0', DOOR = '#b6bdbb', DK = '#26292b', PALE = '#d5d2c6', LCD = '#b9c8b4', LINK = '#1d2a22', EDGE = '#7d8685';
const t = (x, y, s, size, o = {}) => `<text x="${x}" y="${y}" ${F} font-size="${size}" fill="${o.c || INK}" text-anchor="${o.a || 'middle'}" font-weight="${o.w || 400}">${s}</text>`;
const r = (x, y, w, h, f, o = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" ${o}/>`;
// The keypad's glass, w wide, in one of its states.
function lcd(x, y, w, state) {
  const h = w * 0.66, u = w / 100, g = [];
  if (state === 'dead') return r(x, y, w, h, '#4d5650', `rx="${u}"`);
  const fault = state === 'fault';
  g.push(r(x, y, w, h, LCD, `rx="${u}"`));
  g.push(r(x, y, w, 12 * u, LINK, `rx="${u}"`));
  const bar = { run: ['REMOTE', 'RUNNING', '64%'], ready: ['REMOTE', 'READY', '0%'], fault: ['REMOTE', 'FAULT', ''] }[state];
  g.push(t(x + 3 * u, y + 8.7 * u, bar[0], 6.6 * u, { c: LCD, a: 'start', w: 700 }), t(x + 58 * u, y + 8.7 * u, bar[1], 6.6 * u, { c: LCD, w: 700 }), t(x + 97 * u, y + 8.7 * u, bar[2], 6.6 * u, { c: LCD, a: 'end', w: 700 }));
  if (fault) {
    g.push(t(x + 50 * u, y + 27 * u, 'Motor overload', 11.5 * u, { c: LINK, w: 700 }), t(x + 50 * u, y + 40 * u, 'Stopped at 1152 rpm', 7.6 * u, { c: LINK }), t(x + 50 * u, y + 57 * u, 'Press RESET', 8.4 * u, { c: LINK, w: 700 }));
  } else {
    const v = state === 'run' ? ['1152', '38.4', '102', '41', '655'] : ['0', '0.0', '0', '0', '655'];
    g.push(t(x + 66 * u, y + 32 * u, v[0], 20 * u, { c: LINK, a: 'end', w: 700 }), t(x + 70 * u, y + 32 * u, 'rpm', 8.5 * u, { c: LINK, a: 'start' }));
    g.push(`<path d="M${x + 3 * u} ${y + 37 * u}H${x + 97 * u}M${x + 50 * u} ${y + 37 * u}V${y + 63 * u}M${x + 3 * u} ${y + 50 * u}H${x + 97 * u}" stroke="${LINK}" stroke-width="${0.5 * u}"/>`);
    [[v[1] + ' Hz', 25, 47], [v[2] + ' A', 75, 47], ['Torque ' + v[3] + '%', 25, 60], ['Bus ' + v[4] + ' V', 75, 60]].forEach(([s, a, b], i) => g.push(t(x + a * u, y + b * u, s, (i < 2 ? 9.4 : 6.9) * u, { c: LINK, w: i < 2 ? 700 : 400 })));
  }
  return g.join('');
}
function keypad(x, y, w, state, words) {
  const u = w / 100, g = [r(x, y, w, 168 * u, DK, `rx="${5 * u}"`), lcd(x + 8 * u, y + 9 * u, 84 * u, state)];
  const lit = { run: '#4fae74', ready: '#4fae74', fault: '#c2453a', dead: '#33383a' }[state];
  g.push(`<circle cx="${x + 50 * u}" cy="${y + 72 * u}" r="${2.6 * u}" fill="${lit}"/>`);
  const key = (kx, ky, kw, kh, s, f = '#767d7e', c = '#f0efe9') => g.push(r(x + kx * u, y + ky * u, kw * u, kh * u, f, `rx="${2.4 * u}"`), t(x + (kx + kw / 2) * u, y + (ky + kh / 2 + 2.4) * u, s, (s.length > 4 ? 5.6 : 7) * u, { c, w: 700 }));
  key(8, 80, 24, 13, 'MENU'); key(68, 80, 24, 13, 'BACK');
  key(38, 80, 24, 13, '▲'); key(38, 97, 24, 13, 'ENTER'); key(8, 97, 24, 13, '◀'); key(68, 97, 24, 13, '▶'); key(38, 114, 24, 13, '▼');
  key(8, 114, 24, 13, 'HELP'); key(68, 114, 24, 13, 'LOG');
  key(8, 136, 24, 20, 'START', '#3f7a58'); key(38, 136, 24, 20, 'LOCAL', '#767d7e'); key(68, 136, 24, 20, 'STOP', '#8a3d36');
  return g.join('');
}
const M = 560; // points to the metre
function cabinet(ox, floor) { // ox: its middle
  const X = (m) => ox + m * M, Y = (m) => floor - m * M, g = [];
  const box = (l, b, w, h, f, o) => g.push(r(X(l), Y(b + h), w * M, h * M, f, o));
  box(-0.4, 0, 0.8, 0.08, DK); box(-0.43, 0.08, 0.86, 1.82, CASE, `stroke="${EDGE}" stroke-width="2"`);
  box(-0.3, 1.9, 0.6, 0.09, CASE, `stroke="${EDGE}" stroke-width="2"`); for (let i = 0; i < 5; i++) box(-0.27, 1.912 + i * 0.014, 0.54, 0.006, DK);
  box(0.345, 1.9, 0.05, 0.12, '#8b9293'); 
  box(-0.4, 0.11, 0.8, 1.76, DOOR, `stroke="${EDGE}" stroke-width="2.5" rx="3"`);
  for (const y of [0.25, 0.95, 1.66]) box(-0.418, y, 0.022, 0.1, DK, 'rx="2"');
  // Plate
  box(-0.36, 1.68, 0.4, 0.14, PALE, `stroke="${INK}" stroke-width="1.5"`); g.push(t(X(-0.16), Y(1.758), 'FEED PUMP A', 25, { w: 700 }), t(X(-0.16), Y(1.703), 'P-1A drive · 480 V · from SG1', 13.5));
  // Disconnect
  box(0.09, 1.5, 0.26, 0.32, '#8f9797', `stroke="${EDGE}" stroke-width="1.5" rx="4"`); g.push(t(X(0.2), Y(1.772), 'ON', 14, { w: 700 }), t(X(0.22), Y(1.522), 'DISCONNECT', 11, { w: 700 }), t(X(0.302), Y(1.642), 'OFF', 12, { w: 700 }));
  g.push(`<circle cx="${X(0.2)}" cy="${Y(1.65)}" r="${0.06 * M}" fill="${DK}"/>`, r(X(0.187), Y(1.725), 0.026 * M, 0.15 * M, '#5b6163', 'rx="5"'));
  // Keypad, in a sunken frame
  box(-0.36, 1.2, 0.285, 0.45, '#8f9797', `stroke="${EDGE}" stroke-width="1.5" rx="4"`); g.push(keypad(X(-0.345), Y(1.638), 0.255 * M, 'run'));
  // Lamps
  [['POWER', -0.02, '#efece0'], ['RUN', 0.115, '#58b67d'], ['OVERLOAD', 0.25, '#5a4319']].forEach(([s, x, f]) => { g.push(`<circle cx="${X(x + 0.02)}" cy="${Y(1.415)}" r="${0.034 * M}" fill="${DK}"/><circle cx="${X(x + 0.02)}" cy="${Y(1.415)}" r="${0.024 * M}" fill="${f}"/>`); g.push(r(X(x + 0.02) - 31, Y(1.36), 62, 17, PALE, `stroke="${INK}"`), t(X(x + 0.02), Y(1.336), s, s.length > 6 ? 9.6 : 11, { w: 700 })); });
  // Selector and reset
  g.push(`<circle cx="${X(0.05)}" cy="${Y(1.195)}" r="${0.042 * M}" fill="${DK}"/>`, `<rect x="${X(0.05) - 5}" y="${Y(1.195) - 21}" width="10" height="42" rx="4" fill="#6b7274" transform="rotate(40 ${X(0.05)} ${Y(1.195)})"/>`, t(X(0.05), Y(1.256), 'OFF', 11, { w: 700 }), t(X(-0.012), Y(1.236), 'LOCAL', 9.5, { w: 700 }), t(X(0.118), Y(1.236), 'REMOTE', 9.5, { w: 700 }));
  g.push(`<circle cx="${X(0.265)}" cy="${Y(1.195)}" r="${0.036 * M}" fill="${DK}"/><circle cx="${X(0.265)}" cy="${Y(1.195)}" r="${0.026 * M}" fill="#c9c9c2"/>`, r(X(0.265) - 28, Y(1.135), 56, 17, PALE, `stroke="${INK}"`), t(X(0.265), Y(1.111), 'RESET', 11, { w: 700 }));
  // Warning sign
  box(-0.36, 0.86, 0.22, 0.27, PALE, `stroke="${INK}" stroke-width="2.5"`); g.push(r(X(-0.36) + 3, Y(1.13) + 3, 0.22 * M - 6, 32, '#8c2f28'), t(X(-0.25), Y(1.13) + 26, 'DANGER', 23, { c: '#e9e4d6', w: 700 }), t(X(-0.25), Y(1.13) + 62, 'STORED ENERGY', 12, { w: 700 }), t(X(-0.25), Y(1.13) + 92, 'Turn off and wait', 12.5), t(X(-0.25), Y(1.13) + 109, '5 minutes before', 12.5), t(X(-0.25), Y(1.13) + 126, 'opening', 12.5));
  // Latch
  box(0.3, 0.86, 0.05, 0.2, DK, 'rx="4"'); box(0.315, 0.875, 0.02, 0.13, '#83898a', 'rx="3"');
  // Air inlet, with its filter behind
  box(-0.3, 0.24, 0.6, 0.46, '#8f9797', `stroke="${EDGE}" stroke-width="1.5" rx="3"`); for (let i = 0; i < 13; i++) { box(-0.275, 0.262 + i * 0.0325, 0.55, 0.017, DK); }
  return g.join('');
}
function dcPanel(ox, top) {
  const P = 560, w = 0.73 * P, x0 = ox - w / 2, g = [r(x0 - 12, top - 12, w + 24, 1.1 * P + 24, CASE, `stroke="${EDGE}" stroke-width="2"`), r(x0, top, w, 1.1 * P, DOOR, `stroke="${EDGE}" stroke-width="2.5" rx="3"`)];
  g.push(r(ox - 140, top + 18, 280, 60, PALE, `stroke="${INK}" stroke-width="1.5"`), t(ox, top + 46, 'DC PANEL DP-1', 25, { w: 700 }), t(ox, top + 68, '125 V DC · from batteries', 15));
  const dial = (cx, cy, unit, nums, deg) => { g.push(`<circle cx="${cx}" cy="${cy}" r="50" fill="${DK}"/><circle cx="${cx}" cy="${cy}" r="43" fill="#dedbd0"/>`); nums.forEach((n, i) => { const a = (-135 + i * 270 / (nums.length - 1)) * Math.PI / 180; g.push(t(cx + Math.sin(a) * 31, cy - Math.cos(a) * 31 + 4, n, 11)); }); g.push(t(cx, cy + 32, unit, 13, { w: 700 }), `<path d="M${cx - 3} ${cy + 8}L${cx} ${cy - 36}L${cx + 3} ${cy + 8}Z" fill="${INK}" transform="rotate(${deg} ${cx} ${cy})"/>`); };
  dial(x0 + 68, top + 148, 'V', ['0', '50', '100', '150', '200'], 36); dial(x0 + w - 68, top + 148, 'A', ['100', '50', '0', '50', '100'], 16);
  g.push(t(x0 + w - 104, top + 206, '', 9));
  [['+', -24], ['−', 24]].forEach(([s, d]) => g.push(`<circle cx="${ox + d}" cy="${top + 132}" r="15" fill="${DK}"/><circle cx="${ox + d}" cy="${top + 132}" r="10" fill="#efe9cf"/>`, t(ox + d, top + 165, s, 18, { w: 700 })));
  g.push(r(ox - 52, top + 174, 104, 19, PALE, `stroke="${INK}"`), t(ox, top + 188, 'DC GROUND', 12.5, { w: 700 }));
  g.push(r(x0 + 22, top + 216, w - 44, 378, '#2d3133', 'rx="3"'));
  const names = [['Emergency', 'lights'], ['Board', 'instruments'], ['Switchgear', 'control'], ['Emergency', 'oil pump'], ['Protective', 'relays'], ['Turbine', 'trip'], ['Generator', 'field flash'], ['Spare', '']];
  names.forEach(([a, b], i) => { const cx = ox + (i % 2 ? 91 : -91), y = top + 230 + Math.floor(i / 2) * 91, off = a === 'Spare';
    g.push(r(cx - 78, y, 156, 34, PALE, `stroke="${i === 1 ? '#b4622a' : INK}" stroke-width="${i === 1 ? 4 : 1}"`), t(cx, y + (b ? 15 : 22), a, 14.5, { w: 700 })); if (b) g.push(t(cx, y + 29, b, 13));
    g.push(r(cx - 42, y + 39, 84, 42, '#14171a', 'stroke="#474d50" rx="2"')); for (const d of [-20, 20]) g.push(r(cx + d - 8, y + (off ? 60 : 45), 16, 16, '#d5d2c6', 'rx="2"')); g.push(r(cx - 20, y + (off ? 66 : 51), 40, 5, '#d5d2c6')); });
  return g.join('');
}
const W = 1180, H = 2040, g = [r(0, 0, W, H, '#e8e6df')];
g.push(t(40, 58, 'Drive cabinet, to scale', 34, { a: 'start', w: 700 }), cabinet(290, 1235));
g.push(t(610, 58, 'Its keypad, close up', 34, { a: 'start', w: 700 }));
[['run', 'Running', 620, 92], ['ready', 'Stopped, ready', 900, 92], ['fault', 'Overload tripped', 620, 610], ['dead', 'Breaker open: no power', 900, 610]].forEach(([s, n, x, y]) => g.push(keypad(x, y, 250, s), t(x + 125, y + 452, n, 22, { w: 700 })));
g.push(t(610, 1130, 'The overload lamp lights with the FAULT screen.', 20, { a: 'start' }), t(610, 1160, 'With the breaker open, screen and lamps are dark,', 20, { a: 'start' }), t(610, 1190, 'so the player still has to go and look.', 20, { a: 'start' }));
g.push(`<path d="M40 1275H1140" stroke="#aaa69a" stroke-width="2"/>`, t(40, 1330, 'DC panel, to scale', 34, { a: 'start', w: 700 }), dcPanel(270, 1370));
const notes = [['"Gauges" becomes "Board instruments"', 1], ['The dials on the pumps and pipes work by', 0], ['pressure and have no wire. Only the control', 0], ['board’s own readings need the batteries.', 0], ['', 0], ['Breakers with two poles', 1], ['One for plus and one for minus, tied together.', 0], ['', 0], ['Ground lamps get a label', 1], ['They burn alike while the wiring is sound.', 0], ['', 0], ['Ammeter with zero in the middle', 1], ['Shows the batteries charging or draining.', 0], ['', 0], ['Two more real loads', 1], ['Turbine trip and generator field flash.', 0]];
let ny = 1400; for (const [s, b] of notes) { if (s) g.push(t(560, ny, s, b ? 25 : 21, { a: 'start', w: b ? 700 : 400 })); ny += s ? 33 : 16; }
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1.5 }); await p.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${g.join('')}</svg>`); await p.screenshot({ path: 'drive-and-dc-panel.png' }); await b.close(); console.log('drawn'); })();
