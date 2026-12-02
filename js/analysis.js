import { chromaMinimum, hueBucket, hueFromRgb, hueNames, swatch } from './color.js';

export const zoneNames = ['阴影', '中间调', '高光'];

export function analysisBounds(photo) {
  return photo.region || { left: 0, top: 0, right: photo.width, bottom: photo.height };
}

export function zoneFor(l, lower, upper) {
  return l < lower ? 0 : l < upper ? 1 : 2;
}

export function measure(photo, lower, upper) {
  const bins = Array(50).fill(0);
  const hues = Array(12).fill(0);
  const hueSums = hueNames.map(() => [0, 0, 0]);
  const sums = zoneNames.map(() => ({ count: 0, l: 0, a: 0, b: 0, chroma: 0 }));
  let total = 0;
  let chromatic = 0;
  let black = 0;
  let white = 0;
  if (photo) {
    const { labs, pixels, width, height } = photo;
    const box = analysisBounds(photo);
    for (let y = box.top; y < box.bottom; y++) {
      for (let x = box.left; x < box.right; x++) {
        const offset = (y * width + x) * 4;
        if (pixels.data[offset + 3] !== 255) continue;
        const l = labs[offset], a = labs[offset + 1], bAxis = labs[offset + 2];
        const sum = sums[zoneFor(l, lower, upper)];
        sum.count++;
        sum.l += l;
        sum.a += a;
        sum.b += bAxis;
        const chroma = labs[offset + 3];
        sum.chroma += chroma;
        const r = pixels.data[offset], g = pixels.data[offset + 1], b = pixels.data[offset + 2];
        if (chroma >= chromaMinimum) {
          const hue = hueBucket(hueFromRgb(r, g, b));
          hues[hue]++;
          hueSums[hue][0] += l;
          hueSums[hue][1] += a;
          hueSums[hue][2] += bAxis;
          chromatic++;
        }
        if (Math.max(r, g, b) <= 1) black++;
        if (Math.min(r, g, b) >= 254) white++;
        bins[Math.min(49, Math.floor(l / 2))]++;
        total++;
      }
    }
  }
  const zones = sums.map(({ count, l, a, b, chroma }) => {
    if (!count) return null;
    const averageA = a / count;
    const averageB = b / count;
    return { count, share: count / total, l: l / count, a: averageA, b: averageB, chroma: chroma / count,
      strength: Math.hypot(averageA, averageB), color: swatch(l / count, averageA, averageB) };
  });
  const hueAverages = hueSums.map((sum, i) => hues[i] ? sum.map((value) => value / hues[i]) : null);
  return { bins: bins.map((count) => total ? count / total : 0), zones, total, hues, hueAverages, chromatic, black, white };
}

export function difference(source, reference) {
  if (!source || !reference) return null;
  return { l: reference.l - source.l, a: reference.a - source.a, b: reference.b - source.b };
}
