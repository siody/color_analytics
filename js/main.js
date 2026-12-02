import { analysisBounds, difference, measure, zoneFor, zoneNames } from './analysis.js';
import { chromaMinimum, colorHex, colorReading, describeColor, hueNames, labFromRgb, readSample, rgbFromLab } from './color.js';
import { buildPalette, paletteBin } from './palette.js';
import { demoUrl, readContent } from './resources.js';
import { densityRange, readScopes, scopeHeight, scopeWidth, signal, vectorBins } from './scopes.js';
import { clamp, fixed, signed } from './utils.js';

const $ = (id) => document.getElementById(id);
const theme = getComputedStyle(document.documentElement);
const zoneColors = ['--shadow', '--middle', '--light'].map((name) => theme.getPropertyValue(name).trim());
const photoIds = ['source', 'reference'];
const photos = {};
const requests = { source: 0, reference: 0 };
let lower = 33;
let upper = 66;
let mask = -1;
let selectRegion = false;
let renderFrame = 0;
let view = 'overview';
let comparing = false;
const displayedPhotoIds = () => comparing ? photoIds : ['source'];
const activePhoto = () => photos[$('analysis-photo').value];
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  });
}

function makePhoto(image, name) {
  const scale = Math.min(1, 1050 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const labs = new Float32Array(pixels.data.length);
  for (let i = 0; i < labs.length; i += 4) {
    if (pixels.data[i + 3] !== 255) continue;
    const [l, a, b] = labFromRgb(pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]);
    labs[i] = l;
    labs[i + 1] = a;
    labs[i + 2] = b;
    labs[i + 3] = Math.hypot(a, b);
  }
  return { name, pixels, labs, width: canvas.width, height: canvas.height,
    originalWidth: image.naturalWidth, originalHeight: image.naturalHeight, region: null };
}

const colorDetails = new Map();

function detailAttributes(key, name) {
  return ' data-color-detail="' + key + '" popovertarget="color-detail" aria-haspopup="dialog" aria-expanded="false" aria-label="' + name + '，查看颜色详情"';
}

function colorChip(group, key, name, extraClass = '') {
  const style = ' class="chip ' + extraClass + '" style="background:' + (group?.color || '#29364a') + '"';
  return group ? '<button type="button"' + style + detailAttributes(key, name) + '></button>' :
    '<span' + style + ' title="无样本" aria-label="无样本"></span>';
}

function stacked(parts) {
  return '<div class="stacked">' + parts.filter((part) => part.share > 0).map(({ color, share, name, detailKey }) => {
    const label = name + ' ' + fixed(share * 100) + '%';
    const attrs = ' title="' + label + '" style="width:' + share * 100 + '%;background:' + color + '"';
    return detailKey ? '<button type="button"' + attrs + detailAttributes(detailKey, label) + '></button>' : '<span' + attrs + '></span>';
  }).join('') + '</div>';
}

function renderDistributionGroup(result, photoId, label = '') {
  const heading = label ? '<h3 class="distribution-photo-title">' + label + '</h3>' : '';
  const group = '<div class="distribution-group">' + heading;
  if (!result.total) {
    return group + '<p>当前范围无有效像素。</p></div>';
  }
  const photo = photos[photoId];
  const grayColors = ['#526176', '#8897a9', '#d3dfec'];
  const tones = zoneNames.map((name, i) => ({
    name, color: grayColors[i], share: result.zones[i]?.share || 0, detailKey: result.zones[i] ? photoId + '-' + i : null
  }));
  const hues = result.hues.map((count, i) => {
    const name = hueNames[i];
    const share = count ? count / result.chromatic : 0;
    const detailKey = photoId + '-hue-' + i;
    if (count) {
      colorDetails.set(detailKey, {
        title: '色相占比 · ' + name, photo: photo.name, scope: photo.region ? '选区' : '整图',
        share, count, denominator: '有色像素', lab: result.hueAverages[i]
      });
    }
    return { name, color: 'hsl(' + i * 30 + ' 71% 57%)', share, detailKey };
  });
  const byShare = hues.filter((hue) => hue.share > 0).sort((a, b) => b.share - a.share);
  const legend = (parts) => '<div class="distribution-legend">' + parts.map(({ name, color, share, detailKey }) => {
    const label = name + ' ' + fixed(share * 100) + '%';
    const mark = '<i class="dot" style="background:' + color + '"></i>' + label;
    return detailKey ? '<button type="button"' + detailAttributes(detailKey, label) + '>' + mark + '</button>' : '<span>' + mark + '</span>';
  }).join('') + '</div>';
  const tag = label ? 'h4' : 'h3';
  const title = '<' + tag + ' class="distribution-metric-title">';
  return group + title + '三段明度占比 · L* ' + lower + ' / ' + upper + '</' + tag + '>' + stacked(tones) + legend(tones) +
    title + '色相占比 · 仅计 C* ≥ ' + chromaMinimum + ' 的像素</' + tag + '>' +
    (byShare.length ? stacked(hues) + legend(byShare) : '<p>当前范围无足够色度的像素。</p>') +
    '<p class="notes">有色像素 ' + fixed(result.chromatic / result.total * 100) + '% · 近黑 ' +
    fixed(result.black / result.total * 100) + '% · 近白 ' + fixed(result.white / result.total * 100) + '%</p></div>';
}

function renderDistribution(source, reference) {
  const sourceGroup = renderDistributionGroup(source, 'source', reference ? '待调图' : '');
  const referenceGroup = reference ? renderDistributionGroup(reference, 'reference', '参考图') : '';
  $('distribution').innerHTML = sourceGroup + referenceGroup;
}

function direction(a, b) {
  const axes = [];
  if (Math.abs(a) >= 1) axes.push(a > 0 ? '偏品红' : '偏绿');
  if (Math.abs(b) >= 1) axes.push(b > 0 ? '偏暖黄' : '偏冷蓝');
  return axes.join(' · ') || '接近中性';
}

function adjustment(change) {
  if (!change) return '—';
  const axes = [];
  if (Math.abs(change.a) >= 1) axes.push(change.a > 0 ? '向品红' : '向绿');
  if (Math.abs(change.b) >= 1) axes.push(change.b > 0 ? '向暖黄' : '向冷蓝');
  return axes.join(' · ') || '色偏接近';
}

function drawPhoto(id, region) {
  const root = $(id);
  const photo = photos[id];
  if (!photo) return;
  const canvas = root.querySelector('canvas');
  canvas.hidden = false;
  if (canvas.width !== photo.width || canvas.height !== photo.height) {
    canvas.width = photo.width;
    canvas.height = photo.height;
  }
  const ctx = canvas.getContext('2d');
  const box = region || photo.region;
  let displayed = photo.pixels;
  if (mask !== -1) {
    displayed = new ImageData(new Uint8ClampedArray(photo.pixels.data), photo.width, photo.height);
    for (let i = 0; i < displayed.data.length; i += 4) {
      if (displayed.data[i + 3] !== 255) continue;
      if (zoneFor(photo.labs[i], lower, upper) === mask) {
        const x = (i / 4) % photo.width;
        const y = Math.floor(i / 4 / photo.width);
        if (!box || (x >= box.left && x < box.right && y >= box.top && y < box.bottom)) continue;
      }
      displayed.data[i] *= .26;
      displayed.data[i + 1] *= .26;
      displayed.data[i + 2] *= .26;
    }
  }
  ctx.putImageData(displayed, 0, 0);
  if (box) {
    ctx.setLineDash([]);
    ctx.strokeStyle = '#101722';
    ctx.lineWidth = 4;
    ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    ctx.strokeStyle = '#dae7ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
  }
}

function drawHistogram(source, reference) {
  const canvas = $('histogram');
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  const sections = [0, lower, upper, 100].map((v) => v * width / 100);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = zoneColors[i] + '11';
    ctx.fillRect(sections[i], 0, sections[i + 1] - sections[i], height);
  }
  ctx.strokeStyle = '#29384b';
  ctx.lineWidth = 1;
  for (let y = 1; y < height; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y + .5);
    ctx.lineTo(width, y + .5);
    ctx.stroke();
  }
  const peak = Math.max(.01, ...source.bins, ...(reference?.bins ?? []));
  function plot(bins, color) {
    const step = width / bins.length;
    ctx.beginPath();
    ctx.moveTo(0, height);
    bins.forEach((count, i) => ctx.lineTo((i + .5) * step, height - count / peak * (height - 7)));
    ctx.lineTo(width, height);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, 0, 0, height);
    fill.addColorStop(0, color + '55');
    fill.addColorStop(1, color + '14');
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (reference?.total) plot(reference.bins, zoneColors[2]);
  if (source.total) plot(source.bins, '#9abaff');
  sections.slice(1, 3).forEach((x, index) => {
    ctx.strokeStyle = zoneColors[index === 0 ? 0 : 2];
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
    ctx.setLineDash([]);
  });
}

function render() {
  if (colorPopover.matches(':popover-open')) colorPopover.hidePopover();
  colorDetails.clear();
  const sourceLabel = comparing ? '待调图' : '照片';
  const source = measure(photos.source, lower, upper);
  const reference = comparing ? measure(photos.reference, lower, upper) : null;
  for (const [id, label, result] of [['source', sourceLabel, source], ['reference', '参考图', reference]]) {
    if (!result) continue;
    result.zones.forEach((zone, i) => {
      if (!zone) return;
      colorDetails.set(id + '-' + i, {
        title: label + ' · ' + zoneNames[i] + '代表色', photo: photos[id].name,
        scope: photos[id].region ? '选区' : '整图', share: zone.share, count: zone.count,
        denominator: '有效像素', lab: [zone.l, zone.a, zone.b]
      });
    });
  }
  $('photos').classList.toggle('is-comparing', comparing);
  $('photos-title').textContent = comparing ? '照片对照' : '照片预览';
  $('source-label').textContent = sourceLabel;
  const sourceButton = $('source').querySelector('.replace');
  sourceButton.textContent = photos.source ? '更换' : '选择照片';
  sourceButton.setAttribute('aria-label', photos.source ? '更换' + sourceLabel : '选择照片');
  $('source').querySelector('canvas').setAttribute('aria-label', sourceLabel + '预览');
  $('reference').hidden = !comparing;
  $('toggle-comparison').disabled = !photos.source;
  $('toggle-comparison').textContent = comparing ? '退出对比模式' : '进入对比模式';
  $('compare-panel').hidden = !comparing;
  $('hist-legend').hidden = !comparing;
  $('histogram').setAttribute('aria-label', (comparing ? '待调图和参考图' : '照片') + '的 CIELAB 明度分布');
  $('tone-subtitle').textContent = (comparing ? '待调图 · ' : '') + (photos.source?.region ? '选区' : '整图');
  $('clear-region').hidden = !displayedPhotoIds().some((id) => photos[id]?.region);
  document.querySelectorAll('[data-mask]').forEach((button) => {
    button.setAttribute('aria-pressed', Number(button.dataset.mask) === mask);
  });
  $('tones').innerHTML = source.zones.map((zone, i) => {
    let details = '<span class="tone-desc">无样本</span>';
    if (zone) {
      const warning = zone.count < 30 ? ' · 样本较少' :
        zone.chroma > 4 && zone.strength < zone.chroma * .25 ? ' · 颜色可能相互抵消' : '';
      details = '<span class="tone-values"><span>a* <b>' + signed(zone.a) + '</b></span>' +
        '<span>b* <b>' + signed(zone.b) + '</b></span><span>色偏强度 <b>' + fixed(zone.strength) + '</b></span></span>' +
        '<span class="tone-desc">' + direction(zone.a, zone.b) + warning + '</span>' +
        '<span class="coverage"><i style="width:' + (zone.share * 100) + '%"></i></span>';
    }
    return '<div class="tone' + (mask === i ? ' is-selected' : '') + '"><button class="tone-toggle" data-tone="' + i +
      '" aria-pressed="' + (mask === i) + '"><span class="tone-meta"><strong>' + zoneNames[i] +
      '</strong><span class="mono">' + (zone ? fixed(zone.share * 100) + '%' : '—') + '</span></span>' + details +
      '</button>' + colorChip(zone, 'source-' + i, zoneNames[i] + '代表色', 'tone-chip') + '</div>';
  }).join('');
  $('comparisons').innerHTML = comparing ? source.zones.map((zone, i) => {
    const target = reference.zones[i];
    const change = difference(zone, target);
    const values = change ? [signed(change.l), signed(change.a), signed(change.b)] : ['—', '—', '—'];
    return '<tr><th scope="row"><span class="tone-name"><i class="dot" style="background:' + zoneColors[i] + '"></i>' +
      zoneNames[i] + '</span></th><td><span class="swatches">' + colorChip(zone, 'source-' + i, '待调图 ' + zoneNames[i]) +
      '<span aria-hidden="true">→</span>' + colorChip(target, 'reference-' + i, '参考图 ' + zoneNames[i]) + '</span></td>' +
      values.map((value) => '<td><span class="mono">' + value + '</span></td>').join('') +
      '<td class="direction">' + adjustment(change) + '</td></tr>';
  }).join('') : '';
  displayedPhotoIds().forEach((id) => drawPhoto(id));
  drawHistogram(source, reference);
  renderDistribution(source, reference);
  renderActiveView();
}

function updateThresholds() {
  $('lower-value').textContent = $('lower').value = lower;
  $('upper-value').textContent = $('upper').value = upper;
  cancelAnimationFrame(renderFrame);
  renderFrame = requestAnimationFrame(render);
}

function setPhoto(id, photo) {
  photos[id] = photo;
  const root = $(id);
  root.querySelector('.file').textContent = photo.name;
  root.querySelector('.file').title = photo.name;
  root.querySelector('.size').textContent = photo.originalWidth + ' × ' + photo.originalHeight;
  root.querySelector('.drop-message').hidden = true;
}

async function loadDemo() {
  const version = ++requests.source;
  try {
    const image = await loadImage(demoUrl);
    if (requests.source !== version) return;
    setPhoto('source', makePhoto(image, '多洛米蒂 · 原片.jpg'));
    $('status').textContent = '内置样片 · 多洛米蒂';
  } catch {
    if (requests.source === version) $('status').textContent = '样片读取失败，可导入本地照片。';
  }
  render();
}

async function loadFile(id, file) {
  if (!file) return;
  const version = ++requests[id];
  if (!/\.(jpeg|jpg|png|webp)$/i.test(file.name)) {
    $('status').textContent = '请选择 JPEG、PNG 或 WebP 照片。';
    return;
  }
  const url = URL.createObjectURL(file);
  $('status').textContent = '正在读取 ' + file.name + '…';
  try {
    const photo = makePhoto(await loadImage(url), file.name);
    if (requests[id] !== version) return;
    setPhoto(id, photo);
    render();
    $('status').textContent = measure(photo, lower, upper).total ? '已读取 ' + file.name : '这张照片没有完全不透明的有效像素。';
  } catch {
    if (requests[id] === version) $('status').textContent = '无法读取 ' + file.name + '，请检查文件。';
  } finally {
    URL.revokeObjectURL(url);
  }
}

function pointOnPhoto(event, canvas, photo) {
  const bounds = canvas.getBoundingClientRect();
  const scale = Math.min(bounds.width / photo.width, bounds.height / photo.height);
  const left = bounds.left + (bounds.width - photo.width * scale) / 2;
  const top = bounds.top + (bounds.height - photo.height * scale) / 2;
  return { x: (event.clientX - left) / scale, y: (event.clientY - top) / scale };
}

function selectionBox(start, finish, photo) {
  return {
    left: clamp(Math.floor(Math.min(start.x, finish.x)), 0, photo.width),
    top: clamp(Math.floor(Math.min(start.y, finish.y)), 0, photo.height),
    right: clamp(Math.ceil(Math.max(start.x, finish.x)), 0, photo.width),
    bottom: clamp(Math.ceil(Math.max(start.y, finish.y)), 0, photo.height)
  };
}

const inspection = { photo: null, spaceHeld: false, zoom: 0, x: 0, y: 0, drag: null, sample: null, markedSample: null };
const inspectStage = $('inspect-stage');
const pins = [];
const historyKey = 'color-analysis.samples.v1';
const historyLimit = 100;
let historyStored = true;
const sampleHistory = loadSampleHistory();
const historyTime = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

function loadSampleHistory() {
  let entries;
  try {
    const saved = localStorage.getItem(historyKey);
    entries = saved ? JSON.parse(saved) : [];
  } catch (error) {
    if (!(error instanceof SyntaxError)) historyStored = false;
    return [];
  }
  if (!Array.isArray(entries)) return [];
  return entries.filter((entry) => {
    const sample = entry?.sample;
    return Number.isFinite(entry?.time) && Math.abs(entry.time) <= 8.64e15 && sample &&
      [sample.l, sample.a, sample.b, sample.chroma, sample.hue, sample.labHue, sample.saturation, sample.light, sample.count].every(Number.isFinite) &&
      sample.hue >= 0 && sample.hue < 360 &&
      Array.isArray(sample.rgb) && sample.rgb.length === 3 && sample.rgb.every((value) => Number.isInteger(value) && value >= 0 && value <= 255);
  }).slice(0, historyLimit).map(({ time, sample }) => ({
    time,
    sample: { ...sample, hex: colorHex(sample.rgb), name: describeColor(sample.l, sample.chroma, sample.hue) }
  }));
}

function recordSample(sample, emptyMessage) {
  inspection.sample = inspection.markedSample = sample;
  if (sample) {
    sampleHistory.unshift({ sample, time: Date.now() });
    sampleHistory.length = Math.min(sampleHistory.length, historyLimit);
    try {
      localStorage.setItem(historyKey, JSON.stringify(sampleHistory));
      historyStored = true;
    } catch {
      historyStored = false;
    }
  }
  renderSample(emptyMessage);
  if (sample) $('sample-history').scrollTop = 0;
  drawInspector();
}

function previewCanvas(photo) {
  if (!photo.preview) {
    const canvas = document.createElement('canvas');
    canvas.width = photo.width;
    canvas.height = photo.height;
    canvas.getContext('2d').putImageData(photo.pixels, 0, 0);
    photo.preview = canvas;
  }
  return photo.preview;
}

function inspectLayout(photo, width, height) {
  const fit = Math.min(width / photo.width, height / photo.height);
  const scale = inspection.zoom || fit;
  const overflowX = Math.max(0, (photo.width * scale - width) / 2);
  const overflowY = Math.max(0, (photo.height * scale - height) / 2);
  inspection.x = clamp(inspection.x, -overflowX, overflowX);
  inspection.y = clamp(inspection.y, -overflowY, overflowY);
  return { fit, scale, left: (width - photo.width * scale) / 2 + inspection.x,
    top: (height - photo.height * scale) / 2 + inspection.y };
}

function drawInspector() {
  const photo = activePhoto();
  if (inspection.photo !== photo) {
    Object.assign(inspection, { photo, zoom: 0, x: 0, y: 0, sample: null, markedSample: null, drag: null });
    updateInspectCursor();
  }
  const canvas = $('inspect-canvas');
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  const density = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const ctx = canvas.getContext('2d');
  ctx.scale(density, density);
  $('inspect-size').textContent = '';
  if (!photo) {
    ctx.fillStyle = '#d3dfef';
    ctx.textAlign = 'center';
    ctx.font = '14px system-ui';
    ctx.fillText('请在总览中导入照片', width / 2, height / 2);
    return;
  }
  const { scale, left, top } = inspectLayout(photo, width, height);
  ctx.imageSmoothingEnabled = scale < 1;
  ctx.drawImage(previewCanvas(photo), left, top, photo.width * scale, photo.height * scale);
  const currentPoint = inspection.sample === inspection.markedSample ? inspection.sample : null;
  const marked = inspection.drag?.box || currentPoint?.box;
  if (marked) {
    const x = left + marked.left * scale, y = top + marked.top * scale;
    const w = Math.max(1, (marked.right - marked.left) * scale), h = Math.max(1, (marked.bottom - marked.top) * scale);
    ctx.strokeStyle = '#081019';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = '#f2f7ff';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
    if (currentPoint?.point && !inspection.drag?.box) {
      const cx = left + (currentPoint.point.x + .5) * scale, cy = top + (currentPoint.point.y + .5) * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  $('inspect-size').textContent = Math.round(scale * 100) + '% · ' + photo.width + ' × ' + photo.height + ' 分析像素';
}

function renderColorReading(container, sample, caption, extraFields = []) {
  const { hex, hue, chroma, l, a, b, labHue, saturation, light, rgb, name } = sample;
  const accent = chroma >= chromaMinimum ? 'hsl(' + hue + ' 92% 55%)' : '#808080';
  const hueReadout = chroma >= chromaMinimum ? Math.round(labHue) % 360 + '°' : '—';
  const ramp = [.38, .19, 0, -.20, -.40].map((mix) => {
    const target = mix < 0 ? 0 : 255;
    return colorHex(rgb.map((value) => Math.round(value + (target - value) * Math.abs(mix))));
  });
  const codes = [
    ['HEX', hex],
    ['RGB', 'rgb(' + rgb.join(', ') + ')'],
    ['HSL', 'hsl(' + Math.round(hue) % 360 + '°, ' + Math.round(saturation * 100) + '%, ' + Math.round(light * 100) + '%)']
  ];
  const fields = [
    ['CIELAB', fixed(l) + ' / ' + signed(a) + ' / ' + signed(b)],
    ['LCh', fixed(l) + ' / ' + fixed(chroma) + ' / ' + hueReadout],
    ['明度区间', zoneNames[zoneFor(l, lower, upper)]],
    ...extraFields
  ];
  container.innerHTML = '<div class="sample-colors"><i class="sample-swatch" style="background:' + hex +
    '" aria-hidden="true"></i><div><p class="sample-name">' + name + '</p><p class="sample-source"></p></div>' +
    '<div class="sample-hue"><i class="sample-swatch hue" style="background:' + accent + '" aria-hidden="true"></i>' +
    (chroma >= chromaMinimum ? '高饱和色相' : '近中性色') + '</div></div>' +
    '<div class="sample-values"><div class="sample-ramp" role="img" aria-label="由亮到暗的色阶，中央为当前色">' +
    ramp.map((color) => '<span style="background:' + color + '"></span>').join('') +
    '</div><dl class="sample-codes">' + codes.map(([label, value]) =>
      '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') +
    '</dl></div><dl class="metrics">' + fields.map(([label, value]) =>
      '<dt>' + label + '</dt><dd>' + value + '</dd>').join('') + '</dl>';
  container.querySelector('.sample-source').textContent = caption;
}

function renderSample(message = '') {
  const sample = inspection.sample;
  $('sample-empty').hidden = Boolean(sample);
  $('sample-reading').hidden = $('sample-actions').hidden = !sample;
  $('sample-position').textContent = '';
  if (sample) {
    const { point, count } = sample;
    const coordinates = Number.isInteger(point?.x) && Number.isInteger(point?.y) ? (point.x + 1) + ', ' + (point.y + 1) + ' · ' : '';
    $('sample-position').textContent = coordinates + count + ' px';
    renderColorReading($('sample-reading'), sample, sample.photo);
  } else {
    $('sample-empty').textContent = message || '点击照片查看具体颜色和所属明度区间。';
  }
  const pinList = $('sample-pins');
  pinList.innerHTML = pins.length ? pins.map((pin, i) =>
    '<div class="pin"><i style="background:' + pin.hex + '"></i><span>' + pin.name + ' <b class="mono">' + pin.hex +
    '</b></span><button class="button small ghost" data-remove-pin="' + i + '" aria-label="移除样本 ' + (i + 1) + '">移除</button></div>'
  ).join('') : '<p class="muted">固定取色结果，便于对照。</p>';
  const previous = pins.at(-2), latest = pins.at(-1);
  $('sample-distance').textContent = previous ?
    '最近两点 ΔE76 ' + fixed(Math.hypot(latest.l - previous.l, latest.a - previous.a, latest.b - previous.b)) : '';
  renderSampleHistory();
}

function renderSampleHistory() {
  const list = $('sample-history');
  const scroll = list.scrollTop;
  $('history-count').textContent = sampleHistory.length + ' 条 · ' + (historyStored ? '本机' : '仅本次会话');
  list.innerHTML = sampleHistory.length ? sampleHistory.map(({ sample, time }, i) =>
    '<button class="history-sample" data-history="' + i + '" aria-pressed="' + (sample === inspection.sample) + '">' +
    '<i style="background:' + sample.hex + '" aria-hidden="true"></i><span><strong>' + sample.name +
    ' <span class="mono">' + sample.hex + '</span></strong><small class="history-source"></small></span>' +
    '<small class="mono">' + historyTime.format(time) + '</small></button>'
  ).join('') : '<p class="muted">点取色或区域取色后自动记录。</p>';
  list.querySelectorAll('.history-source').forEach((label, i) => {
    label.textContent = sampleHistory[i].sample.photo;
    label.title = label.textContent;
  });
  list.scrollTop = scroll;
}

function inspectPoint(event) {
  const canvas = $('inspect-canvas');
  const { left: x, top: y, width, height } = canvas.getBoundingClientRect();
  const layout = inspectLayout(activePhoto(), width, height);
  return { x: (event.clientX - x - layout.left) / layout.scale, y: (event.clientY - y - layout.top) / layout.scale };
}

function updateInspectCursor() {
  const gesture = inspection.drag?.tool || (inspection.spaceHeld ? 'grab' : 'point');
  inspectStage.dataset.gesture = gesture;
}

function resetInspectGesture() {
  inspection.spaceHeld = false;
  inspection.drag = null;
  updateInspectCursor();
}

window.addEventListener('keydown', (event) => {
  if (view !== 'inspect' || event.code !== 'Space' || event.defaultPrevented) return;
  const control = event.target.closest?.('button, input, select, textarea, a, [contenteditable]');
  if (control && (control.matches(':focus-visible') || !inspectStage.matches(':hover'))) return;
  event.preventDefault();
  inspection.spaceHeld = true;
  updateInspectCursor();
});
window.addEventListener('keyup', (event) => {
  if (event.code !== 'Space' || !inspection.spaceHeld) return;
  inspection.spaceHeld = false;
  updateInspectCursor();
});
window.addEventListener('blur', () => {
  if (view !== 'inspect') return;
  resetInspectGesture();
  drawInspector();
});

['fit', 'actual'].forEach((id) => {
  $(id).onclick = (event) => {
    Object.assign(inspection, { zoom: id === 'fit' ? 0 : 1, x: 0, y: 0 });
    drawInspector();
    if (event.detail > 0) inspectStage.focus({ preventScroll: true });
  };
});
inspectStage.addEventListener('wheel', (event) => {
  const photo = activePhoto();
  if (!photo) return;
  event.preventDefault();
  const point = inspectPoint(event);
  const { left, top, width, height } = $('inspect-canvas').getBoundingClientRect();
  const { fit, scale } = inspectLayout(photo, width, height);
  inspection.zoom = clamp(scale * (event.deltaY < 0 ? 1.23 : 1 / 1.23), Math.min(1, fit), Math.max(12, fit));
  inspection.x = event.clientX - left - width / 2 + (photo.width / 2 - point.x) * inspection.zoom;
  inspection.y = event.clientY - top - height / 2 + (photo.height / 2 - point.y) * inspection.zoom;
  drawInspector();
}, { passive: false });
inspectStage.onpointerdown = (event) => {
  const photo = activePhoto();
  if (!photo || event.button !== 0 || inspection.drag) return;
  inspectStage.focus({ preventScroll: true });
  event.preventDefault();
  const point = inspectPoint(event);
  const tool = inspection.spaceHeld ? 'pan' : event.ctrlKey ? 'region' : 'point';
  if (tool !== 'pan' && (point.x < 0 || point.y < 0 || point.x >= photo.width || point.y >= photo.height)) return;
  if (tool === 'point') {
    const center = { x: Math.floor(point.x), y: Math.floor(point.y) };
    const radius = Math.floor(Number($('aperture').value) / 2);
    const box = selectionBox({ x: center.x - radius, y: center.y - radius },
      { x: center.x + radius + 1, y: center.y + radius + 1 }, photo);
    recordSample(readSample(photo, box, center), '取色窗口内没有完全不透明的像素。');
    return;
  }
  inspection.drag = { tool, point, clientX: event.clientX, clientY: event.clientY,
    offsetX: inspection.x, offsetY: inspection.y, pointerId: event.pointerId };
  inspectStage.setPointerCapture(event.pointerId);
  updateInspectCursor();
};
inspectStage.onpointermove = (event) => {
  const drag = inspection.drag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (drag.tool === 'pan') {
    inspection.x = drag.offsetX + event.clientX - drag.clientX;
    inspection.y = drag.offsetY + event.clientY - drag.clientY;
  } else {
    drag.box = selectionBox(drag.point, inspectPoint(event), activePhoto());
  }
  drawInspector();
};
inspectStage.onpointerup = (event) => {
  const drag = inspection.drag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  inspection.drag = null;
  updateInspectCursor();
  if (drag.tool === 'region' && (event.clientX !== drag.clientX || event.clientY !== drag.clientY)) {
    const photo = activePhoto();
    const box = selectionBox(drag.point, inspectPoint(event), photo);
    recordSample(readSample(photo, box), '选区内没有完全不透明的像素。');
    return;
  }
  drawInspector();
};
inspectStage.onpointercancel = inspectStage.onlostpointercapture = (event) => {
  if (inspection.drag?.pointerId !== event.pointerId) return;
  inspection.drag = null;
  updateInspectCursor();
  drawInspector();
};
$('sample-history').onclick = (event) => {
  const button = event.target.closest('[data-history]');
  if (!button) return;
  const index = Number(button.dataset.history);
  inspection.sample = sampleHistory[index].sample;
  renderSample();
  $('sample-history').children[index].focus({ preventScroll: true });
  drawInspector();
};
$('pin').onclick = () => {
  if (!inspection.sample) return;
  pins.push(inspection.sample);
  renderSample();
};
$('sample-pins').onclick = (event) => {
  const button = event.target.closest('[data-remove-pin]');
  if (!button) return;
  pins.splice(Number(button.dataset.removePin), 1);
  renderSample();
};
async function copyColorReading(reading, feedback) {
  const hex = reading.querySelector('.sample-codes dd');
  if (!hex) return;
  const value = hex.textContent;
  try {
    await navigator.clipboard.writeText(value);
    if (hex.isConnected) feedback.textContent = '已复制 ' + value;
  } catch {
    if (!hex.isConnected) return;
    const range = document.createRange();
    range.selectNodeContents(hex);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    feedback.textContent = document.execCommand('copy') ? '已复制 ' + value : 'HEX 已选中，可按 Ctrl+C 复制。';
  }
}

$('copy-color').onclick = () => copyColorReading($('sample-reading'), $('status'));

const colorPopover = $('color-detail');
const detailReading = $('color-detail-reading');
const detailFeedback = $('color-detail-feedback');
let colorAnchor = null;

function positionColorDetail() {
  if (!colorAnchor || !colorPopover.matches(':popover-open')) return;
  const { left, right, top, bottom, width } = colorAnchor.getBoundingClientRect();
  const margin = 12;
  const gap = 8;
  const maxLeft = document.documentElement.clientWidth - colorPopover.offsetWidth - margin;
  const maxTop = document.documentElement.clientHeight - colorPopover.offsetHeight - margin;
  const leftSide = left - gap - colorPopover.offsetWidth;
  let x = left + (width - colorPopover.offsetWidth) / 2;
  let y = bottom + gap <= maxTop ? bottom + gap : top - colorPopover.offsetHeight - gap;
  if (right + gap <= maxLeft || leftSide >= margin) {
    x = right + gap <= maxLeft ? right + gap : leftSide;
    y = top;
  }
  colorPopover.style.left = clamp(x, margin, Math.max(margin, maxLeft)) + 'px';
  colorPopover.style.top = clamp(y, margin, Math.max(margin, maxTop)) + 'px';
}

$('view-overview').addEventListener('click', (event) => {
  const button = event.target.closest('[data-color-detail]');
  if (!button) return;
  event.preventDefault();
  const open = colorPopover.matches(':popover-open');
  if (open && button === colorAnchor) {
    colorPopover.hidePopover();
    return;
  }
  const detail = colorDetails.get(button.dataset.colorDetail);
  if (!detail) return;
  colorAnchor?.setAttribute('aria-expanded', 'false');
  colorAnchor = button;
  button.setAttribute('aria-expanded', 'true');
  $('color-detail-title').textContent = detail.title;
  detailFeedback.textContent = '';
  const reading = colorReading(rgbFromLab(...detail.lab), detail.lab);
  renderColorReading(detailReading, reading, detail.photo + ' · ' + detail.scope, [
    ['像素占比', fixed(detail.share * 100) + '% · ' + detail.denominator],
    ['样本数', detail.count.toLocaleString('zh-CN') + ' px']
  ]);
  if (!open) colorPopover.showPopover({ source: button });
  positionColorDetail();
  $('color-detail-close').focus({ preventScroll: true });
});
colorPopover.addEventListener('beforetoggle', (event) => {
  if (event.newState !== 'closed') return;
  colorAnchor?.setAttribute('aria-expanded', 'false');
  colorAnchor = null;
});
$('color-detail-copy').onclick = () => copyColorReading(detailReading, detailFeedback);
window.addEventListener('resize', positionColorDetail);
window.addEventListener('scroll', positionColorDetail, { capture: true, passive: true });

let paletteCache;
let paletteSelected = null;
let paletteHover = null;

function drawPalettePreview() {
  const canvas = $('palette-preview');
  const photo = activePhoto();
  canvas.hidden = !photo;
  if (!photo) return;
  if (canvas.width !== photo.width || canvas.height !== photo.height) {
    canvas.width = photo.width;
    canvas.height = photo.height;
  }
  const ctx = canvas.getContext('2d');
  const index = paletteHover ?? paletteSelected;
  const zone = Number($('palette-zone').value);
  if (index === null && zone === -1) {
    ctx.putImageData(photo.pixels, 0, 0);
    return;
  }
  const box = analysisBounds(photo);
  const excludeExtremes = $('palette-extremes').checked;
  const displayed = new ImageData(new Uint8ClampedArray(photo.pixels.data), photo.width, photo.height);
  for (let y = 0, i = 0; y < photo.height; y++) {
    for (let x = 0; x < photo.width; x++, i += 4) {
      const l = photo.labs[i];
      const inBounds = x >= box.left && x < box.right && y >= box.top && y < box.bottom;
      const inZone = zone === -1 || zoneFor(l, lower, upper) === zone;
      const allowed = !excludeExtremes || (l >= 8 && l <= 95);
      const matches = index === null || paletteCache.value.labels.get(paletteBin(l, photo.labs[i + 1], photo.labs[i + 2])) === index;
      if (displayed.data[i + 3] !== 255 || (inBounds && inZone && allowed && matches)) continue;
      displayed.data[i] *= .24;
      displayed.data[i + 1] *= .24;
      displayed.data[i + 2] *= .24;
    }
  }
  ctx.putImageData(displayed, 0, 0);
}

function renderPalette() {
  const photo = activePhoto();
  const filterBlackWhite = $('palette-extremes').checked;
  const count = Number($('palette-count').value), weight = Number($('palette-weight').value);
  const key = [lower, upper, count, weight, filterBlackWhite].join('/');
  if (!paletteCache || paletteCache.photo !== photo || paletteCache.region !== photo?.region || paletteCache.key !== key) {
    paletteCache = { photo, region: photo?.region, key, value: buildPalette(photo, count, weight, filterBlackWhite, lower, upper) };
    paletteSelected = paletteHover = null;
  }
  const clusters = [...paletteCache.value.clusters].sort((a, b) => a.l - b.l);
  $('palette-bands').innerHTML = zoneNames.map((name, zone) => {
    const total = clusters.reduce((sum, cluster) => sum + cluster.zones[zone], 0);
    const parts = clusters.map((cluster) => ({ name: cluster.name, color: cluster.hex, share: total ? cluster.zones[zone] / total : 0 }));
    return '<div class="palette-band"><strong>' + name + '</strong> · ' +
      (total ? total.toLocaleString() + ' px' + stacked(parts) : '无样本') + '</div>';
  }).join('');
  const zone = Number($('palette-zone').value);
  const population = (cluster) => zone === -1 ? cluster.count : cluster.zones[zone];
  const visible = clusters.filter((cluster) => population(cluster));
  if ($('palette-sort').value === 'coverage') visible.sort((a, b) => population(b) - population(a));
  const total = visible.reduce((sum, cluster) => sum + population(cluster), 0);
  $('palette-colors').innerHTML = visible.map((cluster) =>
    '<button class="palette-card" data-cluster="' + cluster.index + '" aria-pressed="' + (paletteSelected === cluster.index) + '">' +
    '<i style="background:' + cluster.hex + '"></i><strong>' + cluster.name + '</strong><span class="mono">' +
    cluster.hex + ' · ' + fixed(population(cluster) / total * 100) + '%</span><span class="mono">L* ' +
    fixed(cluster.l) + ' · C* ' + fixed(cluster.chroma) + '</span></button>').join('');
  $('palette-status').textContent = total ? (photo.region ? '选区' : '照片') + ' · 悬停或点击色块可定位像素。' : '当前范围无有效像素。';
  drawPalettePreview();
}

for (const id of ['palette-zone', 'palette-count', 'palette-weight', 'palette-sort', 'palette-extremes']) {
  $(id).onchange = () => { paletteSelected = paletteHover = null; renderPalette(); };
}
$('palette-colors').onpointerover = (event) => {
  const card = event.target.closest('[data-cluster]');
  if (card && !card.contains(event.relatedTarget)) {
    paletteHover = Number(card.dataset.cluster);
    drawPalettePreview();
  }
};
$('palette-colors').onpointerout = (event) => {
  const card = event.target.closest('[data-cluster]');
  if (card && !card.contains(event.relatedTarget)) {
    paletteHover = null;
    drawPalettePreview();
  }
};
$('palette-colors').onclick = (event) => {
  const card = event.target.closest('[data-cluster]');
  if (!card) return;
  const index = Number(card.dataset.cluster);
  paletteSelected = paletteSelected === index ? null : index;
  $('palette-colors').querySelectorAll('button').forEach((item) => {
    item.setAttribute('aria-pressed', Number(item.dataset.cluster) === paletteSelected);
  });
  drawPalettePreview();
};

let scopeCache;

function drawScopePreview(photo) {
  const canvas = $('scope-preview');
  canvas.hidden = !photo;
  $('scope-photo-meta').hidden = !photo;
  $('scope-photo-empty').hidden = !!photo;
  if (!photo) return;
  canvas.width = photo.width;
  canvas.height = photo.height;
  canvas.getContext('2d').putImageData(photo.pixels, 0, 0);
  const name = $('scope-photo-name');
  name.textContent = name.title = photo.name;
  $('scope-photo-size').textContent = photo.originalWidth + ' × ' + photo.originalHeight;
}

function drawVector(values, gain) {
  const ctx = $('vectorscope').getContext('2d');
  const size = ctx.canvas.width, center = size / 2, radius = center - 33;
  const px = (cb) => center + radius * cb / .6;
  const py = (cr) => center - radius * cr / .6;
  ctx.fillStyle = '#070b12';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#3f5067';
  ctx.lineWidth = 1.25;
  for (const scale of [.25, .5, .75, 1]) {
    ctx.beginPath();
    ctx.arc(center, center, radius * scale, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(center - radius, center); ctx.lineTo(center + radius, center);
  ctx.moveTo(center, center - radius); ctx.lineTo(center, center + radius);
  ctx.stroke();
  const opacity = densityRange(values, gain);
  const pixelSize = (2 * radius) / (vectorBins - 1);
  for (let i = 0; i < values.length; i++) {
    if (!values[i]) continue;
    const cb = ((i % vectorBins) / (vectorBins - 1) - .5) * 1.2;
    const cr = (.5 - Math.floor(i / vectorBins) / (vectorBins - 1)) * 1.2;
    const r = .52 + 1.5748 * cr, b = .52 + 1.8556 * cb;
    const g = (.52 - .2126 * r - .0722 * b) / .7152;
    const channels = [r, g, b].map((value) => Math.round(36 + clamp(value, 0, 1) * 219));
    ctx.globalAlpha = opacity(values[i]);
    ctx.fillStyle = 'rgb(' + channels.join(',') + ')';
    ctx.fillRect(px(cb) - 1, py(cr) - 1, pixelSize + .65, pixelSize + .65);
  }
  ctx.globalAlpha = 1;
  if ($('skin-guide').checked) {
    const angle = 123 * Math.PI / 180;
    const x = center + radius * Math.cos(angle), y = center - radius * Math.sin(angle);
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = '#f1bb78';
    ctx.beginPath();
    ctx.moveTo(center, center); ctx.lineTo(x, y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f1bb78';
    ctx.font = '14px system-ui';
    ctx.fillText('肤色参考 123°', x - 62, y - 6);
  }
  const targets = [
    ['R', 1, 0, 0, '#ff8692'], ['Mg', 1, 0, 1, '#ff9ee5'], ['B', 0, 0, 1, '#9fb6ff'],
    ['Cy', 0, 1, 1, '#83ecee'], ['G', 0, 1, 0, '#91eab4'], ['Yl', 1, 1, 0, '#f7dc8c']
  ];
  ctx.font = 'bold 14px monospace';
  ctx.lineWidth = 1.7;
  for (const [label, r, g, b, color] of targets) {
    const [, cb, cr] = signal(191.25 * r, 191.25 * g, 191.25 * b);
    const x = px(cb), y = py(cr);
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.strokeRect(x - 5, y - 5, 10, 10);
    ctx.fillText(label, x + 9, y + 5);
  }
  ctx.fillStyle = '#b7c6da';
  ctx.fillText('+Cr', center + 9, 23);
  ctx.fillText('+Cb', size - 39, center + 21);
}

function drawSignal(id, values, gain, colors) {
  const ctx = $(id).getContext('2d');
  const { width, height } = ctx.canvas;
  const inset = 33, bottom = height - 17, horizontal = width - inset - 10;
  ctx.fillStyle = '#070b12';
  ctx.fillRect(0, 0, width, height);
  ctx.font = '11px monospace';
  ctx.strokeStyle = '#324358';
  ctx.fillStyle = '#a5b4c8';
  const guides = id === 'rgb-histogram' ? [0, 64, 128, 192, 255] : [255, 192, 128, 64, 0];
  guides.forEach((level, i) => {
    ctx.beginPath();
    if (id === 'rgb-histogram') {
      const x = inset + i * horizontal / 4;
      ctx.moveTo(x, 8); ctx.lineTo(x, bottom);
      ctx.fillText(level, Math.min(x - 4, width - 20), height - 3);
    } else {
      const y = 10 + i * (bottom - 10) / 4;
      ctx.moveTo(inset, y); ctx.lineTo(width - 10, y);
      ctx.fillText(level, 5, y + 4);
    }
    ctx.stroke();
  });
  if (id === 'rgb-histogram') {
    const peak = Math.max(1, ...values.flatMap((histogram) => Array.from(histogram)));
    values.forEach((histogram, index) => {
      ctx.strokeStyle = colors[index];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      histogram.forEach((count, code) => {
        const x = inset + code * horizontal / 255;
        const y = bottom - clamp(Math.sqrt(count / peak) * gain * .65, 0, 1) * (bottom - 10);
        if (code === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });
    return;
  }
  const opacity = densityRange(values, gain);
  const columnWidth = horizontal / scopeWidth;
  const rowHeight = (bottom - 10) / scopeHeight;
  for (let i = 0; i < values.length; i++) {
    if (!values[i]) continue;
    const column = i % scopeWidth;
    ctx.globalAlpha = opacity(values[i]);
    ctx.fillStyle = colors[Math.floor(column * colors.length / scopeWidth)];
    ctx.fillRect(inset + column * columnWidth, 10 + Math.floor(i / scopeWidth) * rowHeight, columnWidth + .45, rowHeight + .35);
  }
  ctx.globalAlpha = 1;
  if (colors.length === 3) {
    colors.forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillText('RGB'[i], inset + (i + .5) * horizontal / 3, height - 3);
    });
  }
}

function renderScopes() {
  const photo = activePhoto();
  const zone = Number($('scope-zone').value);
  const key = zone === -1 ? '-1' : [zone, lower, upper].join('/');
  if (scopeCache?.photo !== photo) drawScopePreview(photo);
  if (!scopeCache || scopeCache.photo !== photo || scopeCache.region !== photo?.region || scopeCache.key !== key) {
    scopeCache = { photo, region: photo?.region, key, result: readScopes(photo, zone, lower, upper) };
  }
  const { wave, parade, vector, histograms, count } = scopeCache.result;
  const gain = Number($('scope-gain').value);
  const rgbColors = ['#ff677e', '#5edba3', '#729aff'];
  $('scope-gain-value').textContent = fixed(gain) + '×';
  $('scope-count').textContent = count ? count.toLocaleString() + ' px' + (photo.region ? ' · 选区' : '') : '当前范围无有效像素';
  drawVector(vector, gain);
  drawSignal('waveform', wave, gain, ['#dcecff']);
  drawSignal('parade', parade, gain, rgbColors);
  drawSignal('rgb-histogram', histograms, gain, rgbColors);
}

$('scope-zone').onchange = renderScopes;
$('scope-gain').oninput = renderScopes;
$('skin-guide').onchange = renderScopes;

function renderActiveView() {
  $('analysis-photo-control').hidden = view === 'overview' || !comparing;
  if (!comparing) $('analysis-photo').value = 'source';
  if (view === 'inspect') { drawInspector(); renderSample(); }
  else if (view === 'palette') renderPalette();
  else if (view === 'scopes') renderScopes();
}

document.querySelectorAll('[data-view]').forEach((button) => {
  button.onclick = (event) => {
    if (view === 'inspect' && button.dataset.view !== 'inspect') resetInspectGesture();
    view = button.dataset.view;
    document.querySelectorAll('[data-view]').forEach((item) => {
      item.setAttribute('aria-pressed', item === button);
      $('view-' + item.dataset.view).hidden = item !== button;
    });
    renderActiveView();
    if (view === 'inspect' && event.detail > 0) inspectStage.focus({ preventScroll: true });
  };
});
$('analysis-photo').onchange = renderActiveView;
window.addEventListener('resize', () => { if (view === 'inspect') drawInspector(); });

photoIds.forEach((id) => {
  const root = $(id);
  const input = root.querySelector('input');
  const stage = root.querySelector('.stage');
  const canvas = stage.querySelector('canvas');
  const message = stage.querySelector('.drop-message');
  root.querySelector('.replace').onclick = () => input.click();
  input.onchange = () => { loadFile(id, input.files[0]); input.value = ''; };
  stage.ondragover = (event) => {
    event.preventDefault();
    stage.classList.add('dragging');
    message.hidden = false;
  };
  stage.ondragleave = (event) => {
    if (stage.contains(event.relatedTarget)) return;
    stage.classList.remove('dragging');
    message.hidden = Boolean(photos[id]);
  };
  stage.ondrop = (event) => {
    event.preventDefault();
    stage.classList.remove('dragging');
    message.hidden = Boolean(photos[id]);
    loadFile(id, event.dataTransfer.files[0]);
  };
  let start;
  let selectedPhoto;
  canvas.onpointerdown = (event) => {
    if (!selectRegion || event.button !== 0 || !photos[id]) return;
    selectedPhoto = photos[id];
    start = pointOnPhoto(event, canvas, selectedPhoto);
    if (start.x < 0 || start.y < 0 || start.x > selectedPhoto.width || start.y > selectedPhoto.height) {
      start = null;
      return;
    }
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = (event) => {
    if (start && photos[id] === selectedPhoto) {
      drawPhoto(id, selectionBox(start, pointOnPhoto(event, canvas, selectedPhoto), selectedPhoto));
    }
  };
  canvas.onpointerup = (event) => {
    if (!start) return;
    if (photos[id] === selectedPhoto) {
      const box = selectionBox(start, pointOnPhoto(event, canvas, selectedPhoto), selectedPhoto);
      if (box.right - box.left >= 3 && box.bottom - box.top >= 3) selectedPhoto.region = box;
    }
    start = null;
    render();
  };
  canvas.onpointercancel = () => { start = null; drawPhoto(id); };
});

$('lower').oninput = (event) => { lower = Math.min(Number(event.target.value), upper - 1); updateThresholds(); };
$('upper').oninput = (event) => { upper = Math.max(Number(event.target.value), lower + 1); updateThresholds(); };
$('reset').onclick = () => { lower = 33; upper = 66; updateThresholds(); };
$('mask-controls').onclick = (event) => {
  const button = event.target.closest('[data-mask]');
  if (!button) return;
  mask = Number(button.dataset.mask);
  render();
};
$('tones').onclick = (event) => {
  const button = event.target.closest('[data-tone]');
  if (!button) return;
  const zone = Number(button.dataset.tone);
  mask = mask === zone ? -1 : zone;
  render();
  $('tones').querySelector('[data-tone="' + zone + '"]').focus({ preventScroll: true });
};
$('select-region').onclick = () => {
  selectRegion = !selectRegion;
  $('select-region').setAttribute('aria-pressed', selectRegion);
  $('select-region').textContent = selectRegion ? '退出框选' : '框选区域';
  $('scope-message').textContent = selectRegion ? '在任一张照片内拖动，按选区重新统计' : '可拖放 JPEG、PNG 或 WebP 更换照片';
  photoIds.forEach((id) => $(id).querySelector('canvas').classList.toggle('pickable', selectRegion));
};
$('clear-region').onclick = () => {
  displayedPhotoIds().forEach((id) => { if (photos[id]) photos[id].region = null; });
  render();
};
$('toggle-comparison').onclick = () => {
  comparing = !comparing;
  if (comparing) {
    if (!photos.reference) setPhoto('reference', { ...photos.source });
    if (view !== 'overview') document.querySelector('[data-view="overview"]').click();
  }
  render();
};
async function loadContent() {
  try {
    const content = await readContent();
    document.querySelectorAll('[data-content]').forEach((element) => {
      const value = content[element.dataset.content];
      if (typeof value === 'string') element.textContent = value;
    });
  } catch (error) {
    console.warn('页面说明读取失败。', error);
  }
}

render();
loadContent();
loadDemo();
