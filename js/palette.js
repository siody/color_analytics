import { analysisBounds, zoneFor } from './analysis.js';
import { colorHex, describeColor, hueFromRgb, rgbFromLab } from './color.js';

export function paletteBin(l, a, b) {
  return (Math.floor(l / 5) << 12) + (Math.floor((a + 150) / 8) << 6) + Math.floor((b + 150) / 8);
}

function paletteDistance(color, center, weight) {
  return (color.l - center.l) ** 2 + ((color.a - center.a) ** 2 + (color.b - center.b) ** 2) * weight ** 2;
}

function nearestColor(color, centers, weight) {
  let index = 0, best = Infinity;
  centers.forEach((center, i) => {
    const distance = paletteDistance(color, center, weight);
    if (distance < best) { best = distance; index = i; }
  });
  return index;
}

export function buildPalette(photo, count, weight, excludeExtremes, lower, upper) {
  const clusters = [];
  const labels = new Map();
  if (!photo) return { clusters, labels };
  const bins = new Map();
  const { left, top, right, bottom } = analysisBounds(photo);
  const labs = photo.labs;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const offset = (y * photo.width + x) * 4;
      const l = labs[offset], a = labs[offset + 1], b = labs[offset + 2];
      if (photo.pixels.data[offset + 3] !== 255 || (excludeExtremes && (l < 8 || l > 95))) continue;
      const key = paletteBin(l, a, b);
      if (!bins.has(key)) bins.set(key, { l: 0, a: 0, b: 0, count: 0, zones: [0, 0, 0] });
      const bin = bins.get(key);
      bin.l += l;
      bin.a += a;
      bin.b += b;
      bin.count++;
      bin.zones[zoneFor(l, lower, upper)]++;
    }
  }
  const colors = Array.from(bins, ([key, bin]) => ({
    ...bin, key, l: bin.l / bin.count, a: bin.a / bin.count, b: bin.b / bin.count
  }));
  if (!colors.length) return { clusters, labels };
  const mostCommon = colors.reduce((best, color) => color.count > best.count ? color : best);
  let centers = [mostCommon];
  while (centers.length < Math.min(count, colors.length)) {
    let bestScore = 0, next;
    for (const color of colors) {
      const score = Math.min(...centers.map((center) => paletteDistance(color, center, weight))) * Math.sqrt(color.count);
      if (score > bestScore) { bestScore = score; next = color; }
    }
    if (!next) break;
    centers.push(next);
  }
  function assign() {
    const sums = centers.map(() => ({ l: 0, a: 0, b: 0, count: 0, zones: [0, 0, 0] }));
    for (const color of colors) {
      const index = nearestColor(color, centers, weight);
      labels.set(color.key, index);
      const group = sums[index];
      group.l += color.l * color.count;
      group.a += color.a * color.count;
      group.b += color.b * color.count;
      group.count += color.count;
      group.zones.forEach((_, zone) => { group.zones[zone] += color.zones[zone]; });
    }
    return sums;
  }
  for (let step = 0; step < 12; step++) {
    centers = assign().map(({ l, a, b, count }, i) => count ? { l: l / count, a: a / count, b: b / count } : centers[i]);
  }
  assign().forEach(({ l, a, b, count, zones }, index) => {
    if (!count) return;
    l /= count;
    a /= count;
    b /= count;
    const rgb = rgbFromLab(l, a, b);
    const chroma = Math.hypot(a, b);
    clusters.push({ index, count, zones, l, chroma, hex: colorHex(rgb), name: describeColor(l, chroma, hueFromRgb(...rgb)) });
  });
  return { clusters, labels };
}
