import { analysisBounds, zoneFor } from './analysis.js';
import { clamp } from './utils.js';

export const scopeWidth = 240;
export const scopeHeight = 128;
export const vectorBins = 250;

export function signal(r, g, b) {
  const y = .2126 * r + .7152 * g + .0722 * b;
  return [y, (b - y) / (255 * 1.8556), (r - y) / (255 * 1.5748)];
}

export function readScopes(photo, zone, lower, upper) {
  const wave = new Uint32Array(scopeWidth * scopeHeight);
  const parade = new Uint32Array(scopeWidth * scopeHeight);
  const vector = new Uint32Array(vectorBins ** 2);
  const histograms = Array.from({ length: 3 }, () => new Uint32Array(256));
  let count = 0;
  if (!photo) return { wave, parade, vector, histograms, count };
  const box = analysisBounds(photo);
  const rgba = photo.pixels.data;
  const paradeWidth = scopeWidth / 3;
  const row = (value) => clamp(Math.round((1 - value / 255) * (scopeHeight - 1)), 0, scopeHeight - 1);
  const vectorIndex = (value) => clamp(Math.round((.5 + value / 1.2) * (vectorBins - 1)), 0, vectorBins - 1);
  for (let y = box.top; y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) {
      const i = (y * photo.width + x) * 4;
      if (rgba[i + 3] !== 255 || (zone !== -1 && zoneFor(photo.labs[i], lower, upper) !== zone)) continue;
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      const [luma, cb, cr] = signal(r, g, b);
      const relativeX = (x - box.left) / (box.right - box.left);
      wave[row(luma) * scopeWidth + Math.floor(relativeX * scopeWidth)]++;
      const col = Math.floor(relativeX * paradeWidth);
      parade[row(r) * scopeWidth + col]++;
      parade[row(g) * scopeWidth + col + paradeWidth]++;
      parade[row(b) * scopeWidth + col + 2 * paradeWidth]++;
      histograms[0][r]++;
      histograms[1][g]++;
      histograms[2][b]++;
      vector[vectorIndex(-cr) * vectorBins + vectorIndex(cb)]++;
      count++;
    }
  }
  return { wave, parade, vector, histograms, count };
}

export function densityRange(values, gain) {
  const populated = values.filter((value) => value > 0).sort();
  const cutoff = populated[Math.floor(populated.length * .95)] || 1;
  const scale = Math.log1p(cutoff);
  return (value) => clamp((.20 + .78 * Math.log1p(value) / scale) * gain, .13, 1);
}
