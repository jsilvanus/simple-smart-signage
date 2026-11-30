// Overlay text on pictures: the scrim must keep white text at WCAG AA (4.5:1) even over a white picture.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const RUNTIME = fs.readFileSync(fileURLToPath(new URL('../../src/views/runtime.js', import.meta.url)), 'utf8');

function channel(c) {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
function luminance([r, g, b]) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** Colour of a background picture colour `bg` under a black scrim with alpha `a`. */
function underScrim(bg, a) {
  return bg.map((c) => Math.round(c * (1 - a)));
}

test('overlay scrim is solid and keeps white text at 4.5:1 over the brightest picture', () => {
  const m = RUNTIME.match(/\.sissi-view \.sv-stage \.sv-text \{[^}]*background: rgba\(0,0,0,([\d.]+)\)/);
  assert.ok(m, 'overlay text must sit on a solid scrim (no gradient fade)');
  const alpha = Number(m[1]);
  const worst = underScrim([255, 255, 255], alpha);
  const ratio = contrast([255, 255, 255], worst);
  assert.ok(ratio >= 4.5, `white on the scrim over a white picture is ${ratio.toFixed(2)}:1`);
});
