import { clamp } from './utils.js';

export const hueNames = ['红色', '橙色', '黄色', '黄绿色', '绿色', '青绿色', '青色', '天蓝色', '蓝色', '蓝紫色', '紫红色', '玫红色'];
export const chromaMinimum = 5;

const linear = Array.from({ length: 256 }, (_, code) => {
  const value = code / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});
const white = [0.950455927, 1, 1.089057751];
const delta = 6 / 29;
const labPart = (value) => value > delta ** 3 ? Math.cbrt(value) : value / (3 * delta ** 2) + 4 / 29;
const labInverse = (value) => value > delta ? value ** 3 : 3 * delta ** 2 * (value - 4 / 29);

export function labFromRgb(red, green, blue) {
  return labFromLinear(linear[red], linear[green], linear[blue]);
}

function labFromLinear(r, g, b) {
  const y = labPart(0.212639006 * r + 0.715168679 * g + 0.072192315 * b);
  const x = labPart((0.412390799 * r + 0.357584339 * g + 0.180480788 * b) / white[0]);
  const z = labPart((0.019330819 * r + 0.119194780 * g + 0.950532152 * b) / white[2]);
  return [clamp(116 * y - 16, 0, 100), 500 * (x - y), 200 * (y - z)];
}

function encodeChannel(raw) {
  const value = clamp(raw, 0, 1);
  return Math.round(255 * (value <= .0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - .055));
}

export function rgbFromLab(l, a, b) {
  const fy = (l + 16) / 116;
  const x = white[0] * labInverse(fy + a / 500);
  const y = labInverse(fy);
  const z = white[2] * labInverse(fy - b / 200);
  return [
    3.240969942 * x - 1.537383178 * y - 0.498610760 * z,
    -0.969243636 * x + 1.875967502 * y + 0.041555057 * z,
    0.055630080 * x - 0.203976959 * y + 1.056971514 * z
  ].map(encodeChannel);
}

export function swatch(l, a, b) {
  return 'rgb(' + rgbFromLab(l, a, b).join(', ') + ')';
}

export function hueFromRgb(r, g, b, max = Math.max(r, g, b), span = max - Math.min(r, g, b)) {
  if (!span) return 0;
  const sector = max === r ? (g - b) / span : max === g ? 2 + (b - r) / span : 4 + (r - g) / span;
  return (sector * 60 + 360) % 360;
}

export function hueBucket(angle) {
  return Math.floor((angle + 15) / 30) % 12;
}

export function describeColor(l, chroma, hue) {
  if (chroma < chromaMinimum) {
    if (l < 12) return '近黑';
    if (l > 95) return '近白';
    return l < 36 ? '深灰' : l > 67 ? '浅灰' : '中灰';
  }
  const shade = l < 25 ? '极暗' : l < 45 ? '深' : l >= 80 ? '浅' : '';
  return shade + hueNames[hueBucket(hue)];
}

export function colorHex(rgb) {
  return '#' + rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function colorReading(rgb, [l, a, b]) {
  const chroma = Math.hypot(a, b);
  const hue = hueFromRgb(...rgb);
  const labHue = (Math.atan2(b, a) * 180 / Math.PI + 360) % 360;
  const high = Math.max(...rgb) / 255, low = Math.min(...rgb) / 255;
  const light = (high + low) / 2;
  const saturation = high > low ? (high - low) / (1 - Math.abs(2 * light - 1)) : 0;
  return { rgb, hex: colorHex(rgb), l, a, b, chroma, hue, labHue, saturation, light, name: describeColor(l, chroma, hue) };
}

export function readSample(photo, box, point = null) {
  let red = 0, green = 0, blue = 0, count = 0;
  const rgba = photo.pixels.data;
  for (let y = box.top; y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) {
      const i = (y * photo.width + x) * 4;
      if (rgba[i + 3] !== 255) continue;
      red += linear[rgba[i]];
      green += linear[rgba[i + 1]];
      blue += linear[rgba[i + 2]];
      count++;
    }
  }
  if (!count) return null;
  const channels = [red / count, green / count, blue / count];
  const rgb = channels.map(encodeChannel);
  return { box, point, count, ...colorReading(rgb, labFromLinear(...channels)), photo: photo.name };
}
