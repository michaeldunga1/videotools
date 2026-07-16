const { spawn } = require('child_process');
const fs = require('fs');

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn('ffmpeg', args);
    let stderr = '';

    ffmpeg.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    ffmpeg.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr || `ffmpeg exited with code ${code}`));
    });

    ffmpeg.on('error', reject);
  });
}

function even(n) {
  const v = parseInt(n, 10);
  return v % 2 === 0 ? v : v - 1;
}

function mp4Flags(outputPath) {
  return outputPath.toLowerCase().endsWith('.mp4') ? ['-movflags', '+faststart'] : [];
}

function atempoChain(speed) {
  const filters = [];
  let remaining = speed;

  while (remaining > 2.0) {
    filters.push('atempo=2.0');
    remaining /= 2.0;
  }
  while (remaining < 0.5) {
    filters.push('atempo=0.5');
    remaining /= 0.5;
  }
  filters.push(`atempo=${remaining}`);
  return filters.join(',');
}

function transposeFilter(degrees) {
  const map = { 90: 'transpose=1', 180: 'transpose=1,transpose=1', 270: 'transpose=2' };
  return map[degrees] || map[90];
}

function overlayPosition(pos) {
  const positions = {
    'top-left': '10:10',
    'top-right': 'W-w-10:10',
    'bottom-left': '10:H-h-10',
    'bottom-right': 'W-w-10:H-h-10',
    center: '(W-w)/2:(H-h)/2',
  };
  return positions[pos] || positions['bottom-right'];
}

const IMAGE_OVERLAY_OFFSETS = [25, 50, 75, 100];

function imageOverlayPosition(position, offsetPct) {
  const p = IMAGE_OVERLAY_OFFSETS.includes(offsetPct) ? offsetPct : 50;
  const positions = {
    'top-left': { x: p, y: p },
    'top-right': { x: 100 - p, y: p },
    'bottom-left': { x: p, y: 100 - p },
    'bottom-right': { x: 100 - p, y: 100 - p },
    center: { x: 50, y: 50 },
    top: { x: 50, y: p },
    bottom: { x: 50, y: 100 - p },
    left: { x: p, y: 50 },
    right: { x: 100 - p, y: 50 },
  };
  return positions[position] || positions.center;
}

function isGif(filePath) {
  return /\.gif$/i.test(filePath || '');
}

/** FFmpeg input args for a still image or animated GIF (-loop is invalid for GIF demuxer). */
function imageSourceArgs(filePath, { duration, framerate = 25 } = {}) {
  if (isGif(filePath)) {
    const args = ['-ignore_loop', '0', '-i', filePath];
    if (duration != null) args.push('-t', Number(duration).toFixed(3));
    return args;
  }
  const args = ['-loop', '1', '-framerate', String(framerate)];
  if (duration != null) args.push('-t', Number(duration).toFixed(3));
  args.push('-i', filePath);
  return args;
}

const FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
];

function resolveFontFile() {
  for (const candidate of FONT_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('No suitable font found on the server for text rendering.');
}

const TEXT_COLORS = ['white', 'black', 'yellow', 'red', 'cyan', 'lime', 'orange', 'magenta', 'gray'];

function colorWithOpacity(color, opacity) {
  const a = Math.min(1, Math.max(0, opacity));
  return a >= 0.999 ? color : `${color}@${a.toFixed(2)}`;
}

function drawtextPosition(pos, align = 'center') {
  const margin = 10;
  const yMap = {
    'top-left': margin,
    'top-right': margin,
    'bottom-left': 'h-th-10',
    'bottom-right': 'h-th-10',
    center: '(h-th)/2',
    top: margin,
    bottom: 'h-th-10',
  };
  const y = `y=${yMap[pos] ?? yMap.bottom}`;

  let x;
  let textAlign;
  if (align === 'left') {
    x = `x=${margin}`;
    textAlign = 'text_align=left';
  } else if (align === 'right') {
    x = `x=w-${margin}`;
    textAlign = 'text_align=right';
  } else {
    x = 'x=(w)/2';
    textAlign = 'text_align=center';
  }

  if (pos.includes('left') && align === 'center') {
    x = `x=${margin}`;
    textAlign = 'text_align=left';
  } else if (pos.includes('right') && align === 'center') {
    x = `x=w-${margin}`;
    textAlign = 'text_align=right';
  }

  return `${x}:${y}:${textAlign}`;
}

function buildDrawtextFilter({
  fontfile,
  textfile,
  fontSize,
  fontColor,
  textOpacity,
  position,
  textAlign,
  showBox,
  boxColor,
  boxOpacity,
  boxPadding,
  borderWidth,
  borderColor,
  borderOpacity,
  shadow,
  shadowOpacity,
  start,
  end,
  mainDur,
}) {
  const pos = drawtextPosition(position, textAlign);
  let filter = [
    `drawtext=fontfile=${fontfile}`,
    `textfile=${textfile}`,
    `fontsize=${fontSize}`,
    `fontcolor=${colorWithOpacity(fontColor, textOpacity)}`,
    pos,
  ].join(':');

  if (showBox) {
    filter += `:box=1:boxcolor=${colorWithOpacity(boxColor, boxOpacity)}:boxborderw=${boxPadding}`;
  }
  if (borderWidth > 0) {
    filter += `:borderw=${borderWidth}:bordercolor=${colorWithOpacity(borderColor, borderOpacity)}`;
  }
  if (shadow) {
    filter += `:shadowx=2:shadowy=2:shadowcolor=${colorWithOpacity('black', shadowOpacity)}`;
  }
  if (start > 0.05 || end < mainDur - 0.05) {
    filter += `:enable='between(t\\,${start.toFixed(3)}\\,${end.toFixed(3)})'`;
  }
  return filter;
}

function buildRotatedTextFilterComplex({
  fontfile,
  textfile,
  fontSize,
  fontColor,
  textOpacity,
  position,
  textAlign,
  showBox,
  boxColor,
  boxOpacity,
  boxPadding,
  borderWidth,
  borderColor,
  borderOpacity,
  shadow,
  shadowOpacity,
  rotation,
  start,
  end,
  mainDur,
  width,
  height,
}) {
  const drawOpts = buildDrawtextFilter({
    fontfile,
    textfile,
    fontSize,
    fontColor,
    textOpacity,
    position: 'center',
    textAlign: 'center',
    showBox,
    boxColor,
    boxOpacity,
    boxPadding,
    borderWidth,
    borderColor,
    borderOpacity,
    shadow,
    shadowOpacity,
    start: 0,
    end: mainDur,
    mainDur,
  });

  const canvasW = Math.min(even(width), even(Math.max(width, height)));
  const canvasH = Math.max(80, Math.round(fontSize * 2.5));
  const xform = transposeFilter(rotation);
  const overlay = drawtextOverlayExpr(position, textAlign);
  const enable = (start > 0.05 || end < mainDur - 0.05)
    ? `:enable='between(t\\,${start.toFixed(3)}\\,${end.toFixed(3)})'`
    : '';

  return [
    `color=c=0x00000000:s=${canvasW}x${canvasH}:d=${mainDur.toFixed(3)},format=rgba,${drawOpts}[txsrc]`,
    `[txsrc]${xform}[txrot]`,
    `[0:v][txrot]overlay=${overlay}${enable}[outv]`,
  ].join(';');
}

function drawtextOverlayExpr(position, align) {
  const margin = 10;
  const yMap = {
    'top-left': margin,
    'top-right': margin,
    'bottom-left': 'H-h-10',
    'bottom-right': 'H-h-10',
    center: '(H-h)/2',
    top: margin,
    bottom: 'H-h-10',
  };
  const y = yMap[position] ?? yMap.bottom;
  if (position.includes('left') || align === 'left') return `x=${margin}:y=${y}`;
  if (position.includes('right') || align === 'right') return `x=W-w-${margin}:y=${y}`;
  return `x=(W-w)/2:y=${y}`;
}

function escapeFilterPath(filePath) {
  return filePath.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

module.exports = {
  runFfmpeg,
  even,
  mp4Flags,
  atempoChain,
  transposeFilter,
  overlayPosition,
  imageOverlayPosition,
  IMAGE_OVERLAY_OFFSETS,
  isGif,
  imageSourceArgs,
  resolveFontFile,
  drawtextPosition,
  escapeFilterPath,
  TEXT_COLORS,
  colorWithOpacity,
  buildDrawtextFilter,
  buildRotatedTextFilterComplex,
};
