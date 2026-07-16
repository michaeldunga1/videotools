const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const {
  runFfmpeg, even, mp4Flags, atempoChain, transposeFilter, overlayPosition, imageOverlayPosition, imageSourceArgs,
  resolveFontFile, drawtextPosition, escapeFilterPath, TEXT_COLORS,
  buildDrawtextFilter, buildRotatedTextFilterComplex,
} = require('./ffmpeg');
const {
  normalizeTrackConfig, normalizeMasterConfig, buildMediaMixerFilter,
} = require('./mixer');
const { parseTimeToSeconds, formatSecondsToTime } = require('./time-format');

function getMediaDuration(filePath) {
  return new Promise((resolve, reject) => {
    const ffprobe = spawn('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', filePath,
    ]);
    let stdout = '';
    ffprobe.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    ffprobe.on('close', (code) => {
      if (code === 0) resolve(parseFloat(stdout.trim()) || 0);
      else reject(new Error('Could not read video duration.'));
    });
    ffprobe.on('error', reject);
  });
}

function getVideoDimensions(filePath) {
  return new Promise((resolve, reject) => {
    const ffprobe = spawn('ffprobe', [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height',
      '-of', 'csv=p=0', filePath,
    ]);
    let stdout = '';
    ffprobe.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    ffprobe.on('close', (code) => {
      if (code === 0) {
        const [width, height] = stdout.trim().split(',').map(Number);
        resolve({ width: even(width) || 1280, height: even(height) || 720 });
      } else reject(new Error('Could not read video dimensions.'));
    });
    ffprobe.on('error', reject);
  });
}

const AUDIO_FORMATS = {
  mp3: { ext: '.mp3', args: ['-c:a', 'libmp3lame', '-q:a', '2'] },
  wav: { ext: '.wav', args: ['-c:a', 'pcm_s16le'] },
  m4a: { ext: '.m4a', args: ['-c:a', 'aac', '-b:a', '192k'] },
};

const CONVERT_FORMATS = {
  mp4: { ext: '.mp4', video: ['-c:v', 'libx264'], audio: ['-c:a', 'aac', '-b:a', '192k'] },
  webm: { ext: '.webm', video: ['-c:v', 'libvpx-vp9'], audio: ['-c:a', 'libopus', '-b:a', '128k'] },
  mov: { ext: '.mov', video: ['-c:v', 'libx264'], audio: ['-c:a', 'aac', '-b:a', '192k'] },
  mkv: { ext: '.mkv', video: ['-c:v', 'libx264'], audio: ['-c:a', 'aac', '-b:a', '192k'] },
};

function num(value, fallback) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

function baseName(file) {
  return path.parse(file.originalname).name;
}

function extOf(file, fallback = '.mp4') {
  return path.extname(file.originalname) || fallback;
}

const COPY_OUTPUT_TOOLS = new Set(['mute-video', 'strip-metadata', 'add-audio', 'volume-video']);

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function finishEncodeArgs(hasAudio, outputPath) {
  return hasAudio ? encodeVideo(outputPath) : encodeVideoOnly(outputPath);
}

function encodeVideo(outputPath) {
  return ['-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...mp4Flags(outputPath)];
}

function encodeVideoOnly(outputPath) {
  return ['-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', ...mp4Flags(outputPath), '-an'];
}

function probeHasAudio(filePath) {
  return new Promise((resolve) => {
    const ffprobe = spawn('ffprobe', [
      '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type',
      '-of', 'csv=p=0', filePath,
    ]);
    let stdout = '';
    ffprobe.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    ffprobe.on('close', () => resolve(stdout.trim().includes('audio')));
    ffprobe.on('error', () => resolve(false));
  });
}

function probeHasVideo(filePath) {
  return new Promise((resolve) => {
    const ffprobe = spawn('ffprobe', [
      '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=codec_type',
      '-of', 'csv=p=0', filePath,
    ]);
    let stdout = '';
    ffprobe.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    ffprobe.on('close', () => resolve(stdout.trim().includes('video')));
    ffprobe.on('error', () => resolve(false));
  });
}

async function buildTandemGridFilter(videos, layout) {
  const count = videos.length;
  const cellW = even(640);
  const cellH = even(360);
  const rowW = cellW * 2;

  const durations = await Promise.all(videos.map((v) => getMediaDuration(v.path)));
  const maxDur = Math.max(...durations);

  const scales = videos.map((_, i) => {
    const padDur = Math.max(0, maxDur - durations[i]);
    const tpad = padDur > 0.05 ? `,tpad=stop_mode=clone:stop_duration=${padDur.toFixed(3)}` : '';
    return `[${i}:v]scale=${cellW}:${cellH}:force_original_aspect_ratio=decrease,pad=${cellW}:${cellH}:(ow-iw)/2:(oh-ih)/2,setsar=1${tpad}[v${i}]`;
  });

  let composite;
  if (count === 2) {
    const stack = layout === 'vertical' ? 'vstack' : 'hstack';
    composite = `[v0][v1]${stack}=inputs=2:shortest=0[outv]`;
  } else if (layout === 'vertical' && count === 3) {
    composite = '[v0][v1]vstack=inputs=2:shortest=0[t01];[t01][v2]vstack=inputs=2:shortest=0[outv]';
  } else if (layout === 'vertical' && count === 4) {
    composite = [
      '[v0][v1]vstack=inputs=2:shortest=0[t01]',
      '[t01][v2]vstack=inputs=2:shortest=0[t012]',
      '[t012][v3]vstack=inputs=2:shortest=0[outv]',
    ].join(';');
  } else if (count === 3) {
    composite = [
      '[v0][v1]hstack=inputs=2:shortest=0[top]',
      `[v2]pad=${rowW}:${cellH}:(ow-iw)/2:(oh-ih)/2:black[v2p]`,
      '[top][v2p]vstack=inputs=2:shortest=0[outv]',
    ].join(';');
  } else {
    composite = [
      '[v0][v1]hstack=inputs=2:shortest=0[row0]',
      '[v2][v3]hstack=inputs=2:shortest=0[row1]',
      '[row0][row1]vstack=inputs=2:shortest=0[outv]',
    ].join(';');
  }

  const videoFilter = [...scales, composite].join(';');

  const audioIndices = [];
  for (let i = 0; i < count; i++) {
    if (await probeHasAudio(videos[i].path)) audioIndices.push(i);
  }

  if (!audioIndices.length) {
    return { filter: videoFilter, hasAudio: false };
  }

  const audioInputs = audioIndices.map((i) => `[${i}:a]`).join('');
  const audioFilter = `${audioInputs}amix=inputs=${audioIndices.length}:duration=longest:dropout_transition=0[aout]`;
  return { filter: `${videoFilter};${audioFilter}`, hasAudio: true };
}

function getGridCellPositions(count, layout, cellW, cellH) {
  const rowW = cellW * 2;
  if (count === 2) {
    if (layout === 'vertical') {
      return [{ x: 0, y: 0 }, { x: 0, y: cellH }];
    }
    return [{ x: 0, y: 0 }, { x: cellW, y: 0 }];
  }
  if (count === 3) {
    return [{ x: 0, y: 0 }, { x: cellW, y: 0 }, { x: (rowW - cellW) / 2, y: cellH }];
  }
  return [
    { x: 0, y: 0 }, { x: cellW, y: 0 },
    { x: 0, y: cellH }, { x: cellW, y: cellH },
  ];
}

function getGridCanvasSize(count, layout, cellW, cellH) {
  if (count === 2 && layout === 'vertical') {
    return { width: cellW, height: cellH * 2 };
  }
  if (count === 2) {
    return { width: cellW * 2, height: cellH };
  }
  return { width: cellW * 2, height: cellH * 2 };
}

async function buildSequentialGridFilter(videos, layout) {
  const count = videos.length;
  const cellW = even(640);
  const cellH = even(360);
  const durations = await Promise.all(videos.map((v) => getMediaDuration(v.path)));
  const totalDur = durations.reduce((sum, d) => sum + d, 0);
  const { width, height } = getGridCanvasSize(count, layout, cellW, cellH);
  const positions = getGridCellPositions(count, layout, cellW, cellH);
  const scale = `scale=${cellW}:${cellH}:force_original_aspect_ratio=decrease,pad=${cellW}:${cellH}:(ow-iw)/2:(oh-ih)/2,setsar=1`;

  const parts = [`color=c=black:s=${width}x${height}:d=${totalDur.toFixed(3)}:r=30[bg]`];

  for (let i = 0; i < count; i++) {
    parts.push(`[${i}:v]${scale},split=2[sc${i}a][sc${i}b]`);
    parts.push(`[sc${i}b]trim=end_frame=1,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${totalDur.toFixed(3)}[f${i}]`);
  }

  let current = 'bg';
  for (let i = 0; i < count; i++) {
    const { x, y } = positions[i];
    parts.push(`[${current}][f${i}]overlay=${x}:${y}[lay${i}]`);
    current = `lay${i}`;
  }

  let startTime = 0;
  for (let i = 0; i < count; i++) {
    const endTime = startTime + durations[i];
    const { x, y } = positions[i];
    parts.push(`[sc${i}a]setpts=PTS-STARTPTS+${startTime.toFixed(3)}/TB[p${i}]`);
    const outLabel = i === count - 1 ? 'outv' : `seq${i}`;
    parts.push(`[${current}][p${i}]overlay=${x}:${y}:enable='between(t\\,${startTime.toFixed(3)}\\,${endTime.toFixed(3)})'[${outLabel}]`);
    current = outLabel;
    startTime = endTime;
  }

  const audioParts = [];
  const audioLabels = [];
  for (let i = 0; i < count; i++) {
    if (await probeHasAudio(videos[i].path)) {
      audioParts.push(`[${i}:a]aformat=sample_rates=44100:channel_layouts=stereo[a${i}]`);
    } else {
      audioParts.push(`anullsrc=r=44100:cl=stereo:d=${durations[i].toFixed(3)}[a${i}]`);
    }
    audioLabels.push(`[a${i}]`);
  }
  audioParts.push(`${audioLabels.join('')}concat=n=${count}:v=0:a=1[aout]`);

  return {
    filter: `${parts.join(';')};${audioParts.join(';')}`,
    hasAudio: true,
  };
}

const XFADE_TRANSITIONS = {
  fade: 'fade',
  'slide-left': 'slideleft',
  'slide-right': 'slideright',
  'slide-up': 'slideup',
  'slide-down': 'slidedown',
};

function buildSegmentJoinFilter(segmentCount, d0, d1, z, xfade, hasAudio) {
  const parts = [];
  if (segmentCount === 3) {
    const offset1 = Math.max(0, d0 - z).toFixed(3);
    const offset2 = Math.max(0, d0 + d1 - z).toFixed(3);
    parts.push(`[0:v][1:v]xfade=transition=${xfade}:duration=${z}:offset=${offset1}[v01]`);
    parts.push(`[v01][2:v]xfade=transition=${xfade}:duration=${z}:offset=${offset2}[outv]`);
    if (hasAudio) {
      parts.push(`[0:a][1:a]acrossfade=d=${z}[a01]`, `[a01][2:a]acrossfade=d=${z}[aout]`);
    }
  } else {
    const offset1 = Math.max(0, d0 - z).toFixed(3);
    parts.push(`[0:v][1:v]xfade=transition=${xfade}:duration=${z}:offset=${offset1}[outv]`);
    if (hasAudio) parts.push(`[0:a][1:a]acrossfade=d=${z}[aout]`);
  }
  return parts.join(';');
}

function buildSlideshowXfadeFilter(count, slideDur, z, xfade) {
  const parts = [];
  let runningDur = slideDur;
  let prev = '0:v';
  for (let i = 1; i < count; i++) {
    const out = i === count - 1 ? 'outv' : `xv${i}`;
    const offset = Math.max(0, runningDur - z).toFixed(3);
    parts.push(`[${prev}][${i}:v]xfade=transition=${xfade}:duration=${z}:offset=${offset}[${out}]`);
    prev = out;
    runningDur += slideDur - z;
  }
  return { filter: parts.join(';'), duration: runningDur };
}

function buildVariableSlideshowXfadeFilter(durations, z, xfade) {
  const parts = [];
  let runningDur = durations[0];
  let prev = '0:v';
  for (let i = 1; i < durations.length; i++) {
    const out = i === durations.length - 1 ? 'outv' : `xv${i}`;
    const offset = Math.max(0, runningDur - z).toFixed(3);
    parts.push(`[${prev}][${i}:v]xfade=transition=${xfade}:duration=${z}:offset=${offset}[${out}]`);
    prev = out;
    runningDur += durations[i] - z;
  }
  return { filter: parts.join(';'), duration: runningDur };
}

function parseTimestampList(raw, imageCount, audioDur, mode) {
  let list;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      list = raw.split(/[\n,]+/).map((s) => parseFloat(s.trim())).filter((n) => Number.isFinite(n));
    }
  } else {
    list = raw;
  }

  if (!Array.isArray(list) || list.length !== imageCount) {
    throw new Error(`Provide exactly ${imageCount} timestamps — one per image.`);
  }

  const timestamps = list.map((t, i) => {
    const n = parseTimeToSeconds(t);
    if (!Number.isFinite(n) || n < 0) {
      throw new Error(`Timestamp ${i + 1} ("${t}") is invalid. Use M:SS, H:MM:SS, or seconds (e.g. 1:30, 0:45.5).`);
    }
    if (n >= audioDur) {
      throw new Error(`Timestamp ${i + 1} (${formatSecondsToTime(n)}) must be less than audio duration (${formatSecondsToTime(audioDur)}).`);
    }
    return n;
  });

  const seen = new Set();
  for (const t of timestamps) {
    if (seen.has(t)) throw new Error('Timestamps must be unique — no duplicates.');
    seen.add(t);
  }

  if (mode === 'begin') {
    for (let i = 0; i < timestamps.length - 1; i++) {
      if (timestamps[i] >= timestamps[i + 1]) {
        throw new Error('In "image begins" mode, timestamps must strictly increase with each image.');
      }
    }
  } else if (mode === 'end') {
    if (timestamps[0] <= 0) {
      throw new Error('In "image ends" mode, the first timestamp must be greater than 0.');
    }
    for (let i = 0; i < timestamps.length - 1; i++) {
      if (timestamps[i] >= timestamps[i + 1]) {
        throw new Error('In "image ends" mode, timestamps must strictly increase with each image.');
      }
    }
  } else {
    throw new Error('Timestamp mode must be "begin" or "end".');
  }

  return timestamps;
}

function computeTimestampSegments(timestamps, mode, audioDur) {
  const n = timestamps.length;
  const imageDurations = [];

  if (mode === 'begin') {
    for (let i = 0; i < n - 1; i++) imageDurations.push(timestamps[i + 1] - timestamps[i]);
    imageDurations.push(audioDur - timestamps[n - 1]);
    return { imageDurations, leader: timestamps[0], trailer: 0 };
  }

  imageDurations.push(timestamps[0]);
  for (let i = 1; i < n; i++) imageDurations.push(timestamps[i] - timestamps[i - 1]);
  return { imageDurations, leader: 0, trailer: Math.max(0, audioDur - timestamps[n - 1]) };
}

async function createSolidClip(clipPath, duration, w, h, color = 'black') {
  await runFfmpeg([
    '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=${w}x${h}:d=${duration.toFixed(3)}:r=25`,
    '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-r', '25', '-an',
    ...mp4Flags(clipPath), clipPath,
  ]);
}

function buildOverlayMotionExpr(transition, t1, t2, z, xPct, yPct) {
  const fx = `(W-w)*${xPct}/100`;
  const fy = `(H-h)*${yPct}/100`;
  const t1s = t1.toFixed(3);
  const t2s = t2.toFixed(3);
  const t1z = (t1 + z).toFixed(3);
  const t2mz = (t2 - z).toFixed(3);

  if (transition === 'slide-left') {
    return {
      x: `if(between(t\\,${t1s}\\,${t1z}),-w+(${fx}+w)*((t-${t1s})/${z}),if(between(t\\,${t2mz}\\,${t2s}),${fx}+(-w-${fx})*((t-${t2mz})/${z}),${fx}))`,
      y: fy,
      quoted: true,
    };
  }
  if (transition === 'slide-right') {
    return {
      x: `if(between(t\\,${t1s}\\,${t1z}),W+((${fx})-W)*((t-${t1s})/${z}),if(between(t\\,${t2mz}\\,${t2s}),${fx}+(W-${fx})*((t-${t2mz})/${z}),${fx}))`,
      y: fy,
      quoted: true,
    };
  }
  if (transition === 'slide-up') {
    return {
      x: fx,
      y: `if(between(t\\,${t1s}\\,${t1z}),H+((${fy})-H)*((t-${t1s})/${z}),if(between(t\\,${t2mz}\\,${t2s}),${fy}+(-h-${fy})*((t-${t2mz})/${z}),${fy}))`,
      quoted: true,
    };
  }
  if (transition === 'slide-down') {
    return {
      x: fx,
      y: `if(between(t\\,${t1s}\\,${t1z}),-h+((${fy})+h)*((t-${t1s})/${z}),if(between(t\\,${t2mz}\\,${t2s}),${fy}+(H-${fy})*((t-${t2mz})/${z}),${fy}))`,
      quoted: true,
    };
  }
  return { x: fx, y: fy, quoted: false };
}

function buildImageInVideoFilter({ t1, t2, z, xPct, yPct, transition, windowDur }) {
  const maxW = 0.45;
  const parts = [
    `[1:v][0:v]scale2ref=w='min(iw,main_w*${maxW})':h=-2:force_original_aspect_ratio=decrease[img][base]`,
  ];

  if (transition === 'fade') {
    const fadeOutStart = Math.max(0, windowDur - z).toFixed(3);
    parts.push(`[img]format=rgba,fade=t=in:st=0:d=${z}:alpha=1,fade=t=out:st=${fadeOutStart}:d=${z}:alpha=1[imgfx]`);
  } else {
    parts.push(`[img]format=rgba[imgfx]`);
  }

  parts.push(`[imgfx]setpts=PTS+${t1.toFixed(3)}/TB[imgsync]`);

  const motion = buildOverlayMotionExpr(transition, t1, t2, z, xPct, yPct);
  const xParam = transition.startsWith('slide-') ? `'${motion.x}'` : motion.x;
  const yParam = (transition === 'slide-up' || transition === 'slide-down') ? `'${motion.y}'` : motion.y;

  parts.push(`[base][imgsync]overlay=x=${xParam}:y=${yParam}:enable='between(t\\,${t1.toFixed(3)}\\,${t2.toFixed(3)})':eof_action=pass[outv]`);
  return parts.join(';');
}

const handlers = {
  'create-video': async (files, body, outputPath) => {
    const photo = files.photo?.[0];
    const audio = files.audio?.[0];
    if (!photo || !audio) throw new Error('Both a photo and an audio file are required.');

    await runFfmpeg([
      '-y', ...imageSourceArgs(photo.path), '-i', audio.path,
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
      '-c:v', 'libx264', '-tune', 'stillimage', '-c:a', 'aac', '-b:a', '192k',
      '-pix_fmt', 'yuv420p', '-shortest', '-movflags', '+faststart', outputPath,
    ]);

    return { downloadName: 'video.mp4', inputs: [photo.path, audio.path] };
  },

  'create-slideshow': async (files, body, outputPath, uploadDir) => {
    const photos = files.photos;
    const audio = files.audio?.[0];
    const slideDuration = Math.max(0.1, num(body.slideDuration, 3));
    const transition = body.transition || 'fade';
    const z = Math.max(0.1, num(body.transitionDuration, 0.5));
    const resolution = body.resolution || '720p';

    if (!photos || photos.length < 2) throw new Error('At least 2 images are required.');
    if (photos.length > 50) throw new Error('A maximum of 50 images is allowed.');

    const validTransitions = ['fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'none'];
    if (!validTransitions.includes(transition)) {
      throw new Error(`Invalid transition. Choose: ${validTransitions.join(', ')}`);
    }
    if (transition !== 'none' && slideDuration < z) {
      throw new Error('Slide duration must be at least the transition duration.');
    }

    const sizes = { '720p': [1280, 720], '1080p': [1920, 1080] };
    const [width, height] = sizes[resolution] || sizes['720p'];
    const w = even(width);
    const h = even(height);
    const scalePad = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,format=yuv420p`;

    const ts = Date.now();
    const clipPaths = [];
    const tempFiles = [];
    const esc = (p) => p.replace(/'/g, "'\\''");

    try {
      for (let i = 0; i < photos.length; i++) {
        const clipPath = path.join(uploadDir, `slide-${ts}-${i}.mp4`);
        await runFfmpeg([
          '-y', ...imageSourceArgs(photos[i].path, { duration: slideDuration, framerate: 25 }),
          '-vf', scalePad,
          '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-r', '25', '-an',
          ...mp4Flags(clipPath), clipPath,
        ]);
        clipPaths.push(clipPath);
        tempFiles.push(clipPath);
      }

      if (transition === 'none') {
        const listPath = path.join(uploadDir, `slides-${ts}.txt`);
        tempFiles.push(listPath);
        fs.writeFileSync(listPath, clipPaths.map((p) => `file '${esc(p)}'`).join('\n'));

        const args = ['-y', '-f', 'concat', '-safe', '0', '-i', listPath];
        if (audio) args.push('-i', audio.path);
        if (audio) {
          args.push('-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', ...mp4Flags(outputPath));
        } else {
          args.push('-c', 'copy', ...mp4Flags(outputPath));
        }
        args.push(outputPath);
        await runFfmpeg(args);
      } else {
        const xfade = XFADE_TRANSITIONS[transition];
        const { filter } = buildSlideshowXfadeFilter(photos.length, slideDuration, z, xfade);
        const args = ['-y', ...clipPaths.flatMap((p) => ['-i', p])];
        if (audio) args.push('-i', audio.path);
        args.push('-filter_complex', filter, '-map', '[outv]');
        if (audio) {
          args.push('-map', `${photos.length}:a`, '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', ...mp4Flags(outputPath));
        } else {
          args.push(...encodeVideoOnly(outputPath));
        }
        args.push(outputPath);
        await runFfmpeg(args);
      }
    } catch (err) {
      for (const file of tempFiles) fs.unlink(file, () => {});
      throw err;
    }

    return {
      downloadName: 'slideshow.mp4',
      inputs: [...photos.map((p) => p.path), ...(audio ? [audio.path] : []), ...tempFiles],
    };
  },

  'timestamp-video': async (files, body, outputPath, uploadDir) => {
    const photos = files.photos;
    const audio = files.audio?.[0];
    const transition = body.transition || 'fade';
    const z = Math.max(0.1, num(body.transitionDuration, 0.5));
    const resolution = body.resolution || '720p';
    const timestampMode = body.timestampMode || 'begin';

    if (!photos || photos.length < 1) throw new Error('At least 1 image is required.');
    if (photos.length > 50) throw new Error('A maximum of 50 images is allowed.');
    if (!audio) throw new Error('An audio file is required.');

    const validTransitions = ['fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'none'];
    if (!validTransitions.includes(transition)) {
      throw new Error(`Invalid transition. Choose: ${validTransitions.join(', ')}`);
    }
    if (!['begin', 'end'].includes(timestampMode)) {
      throw new Error('Timestamp mode must be "begin" or "end".');
    }

    const audioDur = await getMediaDuration(audio.path);
    const timestamps = parseTimestampList(body.timestamps, photos.length, audioDur, timestampMode);
    const { imageDurations, leader, trailer } = computeTimestampSegments(timestamps, timestampMode, audioDur);

    for (let i = 0; i < imageDurations.length; i++) {
      if (imageDurations[i] <= 0) {
        throw new Error(`Image ${i + 1} would have zero duration — adjust timestamps.`);
      }
      if (transition !== 'none' && imageDurations[i] < z) {
        throw new Error(`Image ${i + 1} duration (${imageDurations[i].toFixed(2)}s) is shorter than the transition (${z}s).`);
      }
    }
    if (leader > 0 && transition !== 'none' && leader < z) {
      throw new Error(`Intro gap (${leader.toFixed(2)}s) is shorter than the transition duration.`);
    }
    if (trailer > 0 && transition !== 'none' && trailer < z) {
      throw new Error(`Outro gap (${trailer.toFixed(2)}s) is shorter than the transition duration.`);
    }

    const sizes = { '720p': [1280, 720], '1080p': [1920, 1080] };
    const [width, height] = sizes[resolution] || sizes['720p'];
    const w = even(width);
    const h = even(height);
    const scalePad = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,format=yuv420p`;

    const ts = Date.now();
    const clipPaths = [];
    const clipDurations = [];
    const tempFiles = [];
    const esc = (p) => p.replace(/'/g, "'\\''");

    try {
      if (leader > 0.05) {
        const leaderPath = path.join(uploadDir, `ts-leader-${ts}.mp4`);
        await createSolidClip(leaderPath, leader, w, h);
        clipPaths.push(leaderPath);
        clipDurations.push(leader);
        tempFiles.push(leaderPath);
      }

      for (let i = 0; i < photos.length; i++) {
        const clipPath = path.join(uploadDir, `ts-slide-${ts}-${i}.mp4`);
        await runFfmpeg([
          '-y', ...imageSourceArgs(photos[i].path, { duration: imageDurations[i], framerate: 25 }),
          '-vf', scalePad,
          '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-r', '25', '-an',
          ...mp4Flags(clipPath), clipPath,
        ]);
        clipPaths.push(clipPath);
        clipDurations.push(imageDurations[i]);
        tempFiles.push(clipPath);
      }

      if (trailer > 0.05) {
        const trailerPath = path.join(uploadDir, `ts-trailer-${ts}.mp4`);
        await createSolidClip(trailerPath, trailer, w, h);
        clipPaths.push(trailerPath);
        clipDurations.push(trailer);
        tempFiles.push(trailerPath);
      }

      if (clipPaths.length === 1) {
        await runFfmpeg([
          '-y', '-i', clipPaths[0], '-i', audio.path,
          '-map', '0:v', '-map', '1:a',
          '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '192k', '-shortest', ...mp4Flags(outputPath), outputPath,
        ]);
      } else if (transition === 'none') {
        const listPath = path.join(uploadDir, `ts-list-${ts}.txt`);
        tempFiles.push(listPath);
        fs.writeFileSync(listPath, clipPaths.map((p) => `file '${esc(p)}'`).join('\n'));

        await runFfmpeg([
          '-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-i', audio.path,
          '-map', '0:v', '-map', '1:a',
          '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '192k', '-shortest', ...mp4Flags(outputPath), outputPath,
        ]);
      } else {
        const xfade = XFADE_TRANSITIONS[transition];
        const { filter } = buildVariableSlideshowXfadeFilter(clipDurations, z, xfade);
        await runFfmpeg([
          '-y', ...clipPaths.flatMap((p) => ['-i', p]), '-i', audio.path,
          '-filter_complex', filter,
          '-map', '[outv]', '-map', `${clipPaths.length}:a`,
          '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '192k', '-shortest', ...mp4Flags(outputPath), outputPath,
        ]);
      }
    } catch (err) {
      for (const file of tempFiles) fs.unlink(file, () => {});
      throw err;
    }

    return {
      downloadName: 'timestamp-video.mp4',
      inputs: [...photos.map((p) => p.path), audio.path, ...tempFiles],
    };
  },

  'video-grid': async (files, body, outputPath, uploadDir) => {
    const videos = files.videos;
    const mode = body.mode || 'tandem';
    const layout = body.layout || 'auto';

    if (!videos || videos.length < 2) throw new Error('At least 2 video files are required.');
    if (videos.length > 4) throw new Error('A maximum of 4 video files is allowed.');

    if (mode === 'sequence') {
      const listPath = path.join(uploadDir, `concat-${Date.now()}.txt`);
      const content = videos.map((v) => `file '${v.path.replace(/'/g, "'\\''")}'`).join('\n');
      fs.writeFileSync(listPath, content);

      try {
        const hasAudio = await probeHasAudio(videos[0].path);
        await runFfmpeg([
          '-y', '-f', 'concat', '-safe', '0', '-i', listPath,
          ...finishEncodeArgs(hasAudio, outputPath), outputPath,
        ]);
      } finally {
        fs.unlink(listPath, () => {});
      }

      return {
        downloadName: 'video-grid-sequence.mp4',
        inputs: videos.map((v) => v.path),
      };
    }

    const resolvedLayout = layout === 'auto'
      ? (videos.length === 2 ? 'horizontal' : 'grid')
      : layout;

    if (mode === 'sequential-grid') {
      const { filter, hasAudio } = await buildSequentialGridFilter(videos, resolvedLayout);
      const args = ['-y', ...videos.flatMap((v) => ['-i', v.path]), '-filter_complex', filter, '-map', '[outv]'];

      if (hasAudio) {
        args.push('-map', '[aout]', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...mp4Flags(outputPath));
      } else {
        args.push(...encodeVideoOnly(outputPath));
      }
      args.push(outputPath);

      await runFfmpeg(args);

      return {
        downloadName: 'video-grid-sequential.mp4',
        inputs: videos.map((v) => v.path),
      };
    }

    const { filter, hasAudio } = await buildTandemGridFilter(videos, resolvedLayout);
    const args = ['-y', ...videos.flatMap((v) => ['-i', v.path]), '-filter_complex', filter, '-map', '[outv]'];

    if (hasAudio) {
      args.push('-map', '[aout]', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...mp4Flags(outputPath));
    } else {
      args.push(...encodeVideoOnly(outputPath));
    }
    args.push(outputPath);

    await runFfmpeg(args);

    return {
      downloadName: 'video-grid-tandem.mp4',
      inputs: videos.map((v) => v.path),
    };
  },

  'mute-video': async (files, _body, outputPath) => {
    const video = files.video?.[0];
    if (!video) throw new Error('A video file is required.');

    await runFfmpeg(['-y', '-i', video.path, '-an', '-c:v', 'copy', ...mp4Flags(outputPath), outputPath]);
    return { downloadName: `${baseName(video)}-muted${extOf(video)}`, inputs: [video.path] };
  },

  'extract-audio': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const format = body.format || 'mp3';
    const config = AUDIO_FORMATS[format];
    if (!video) throw new Error('A video file is required.');
    if (!config) throw new Error('Invalid format. Choose mp3, wav, or m4a.');

    await runFfmpeg(['-y', '-i', video.path, '-vn', ...config.args, outputPath]);
    return { downloadName: `${baseName(video)}-audio${config.ext}`, inputs: [video.path] };
  },

  'trim-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const start = num(body.start, 0);
    const end = num(body.end, 0);
    if (!video) throw new Error('A video file is required.');
    if (end <= start) throw new Error('End time must be greater than start time.');

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-ss', String(start), '-to', String(end), '-i', video.path,
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-trimmed.mp4`, inputs: [video.path] };
  },

  'crop-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const w = even(body.width);
    const h = even(body.height);
    const x = num(body.x, 0);
    const y = num(body.y, 0);
    if (!video) throw new Error('A video file is required.');
    if (!w || !h) throw new Error('Width and height are required.');

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-i', video.path, '-vf', `crop=${w}:${h}:${x}:${y}`,
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-cropped.mp4`, inputs: [video.path] };
  },

  'resize-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const width = even(body.width);
    const height = body.height ? even(body.height) : -2;
    if (!video) throw new Error('A video file is required.');
    if (!width) throw new Error('Width is required.');

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-i', video.path, '-vf', `scale=${width}:${height}`,
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-resized.mp4`, inputs: [video.path] };
  },

  'rotate-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const degrees = parseInt(body.degrees, 10) || 90;
    if (!video) throw new Error('A video file is required.');

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-i', video.path, '-vf', transposeFilter(degrees),
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-rotated.mp4`, inputs: [video.path] };
  },

  'flip-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const direction = body.direction || 'horizontal';
    if (!video) throw new Error('A video file is required.');

    const filters = {
      horizontal: 'hflip',
      vertical: 'vflip',
      both: 'hflip,vflip',
    };
    const filter = filters[direction] || filters.horizontal;

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-i', video.path, '-vf', filter,
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-flipped.mp4`, inputs: [video.path] };
  },

  'speed-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const speed = clamp(num(body.speed, 1), 0.25, 4);
    if (!video) throw new Error('A video file is required.');

    const hasAudio = await probeHasAudio(video.path);
    const videoFilter = `setpts=PTS/${speed}`;
    const args = ['-y', '-i', video.path, '-filter:v', videoFilter];

    if (hasAudio) {
      args.push('-filter:a', atempoChain(speed), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...mp4Flags(outputPath));
    } else {
      args.push(...encodeVideoOnly(outputPath));
    }
    args.push(outputPath);

    await runFfmpeg(args);
    return { downloadName: `${baseName(video)}-${speed}x.mp4`, inputs: [video.path] };
  },

  'compress-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const crf = Math.min(35, Math.max(18, parseInt(body.crf, 10) || 28));
    if (!video) throw new Error('A video file is required.');

    const hasAudio = await probeHasAudio(video.path);
    const args = [
      '-y', '-i', video.path,
      '-c:v', 'libx264', '-crf', String(crf), '-preset', 'fast', '-pix_fmt', 'yuv420p',
    ];
    if (hasAudio) args.push('-c:a', 'aac', '-b:a', '128k');
    else args.push('-an');
    args.push(...mp4Flags(outputPath), outputPath);

    await runFfmpeg(args);
    return { downloadName: `${baseName(video)}-compressed.mp4`, inputs: [video.path] };
  },

  'convert-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const format = body.format || 'mp4';
    const config = CONVERT_FORMATS[format];
    if (!video) throw new Error('A video file is required.');
    if (!config) throw new Error('Invalid format. Choose mp4, webm, mov, or mkv.');

    await runFfmpeg(['-y', '-i', video.path, ...config.video, ...config.audio, ...mp4Flags(outputPath), outputPath]);
    return { downloadName: `${baseName(video)}${config.ext}`, inputs: [video.path] };
  },

  'merge-videos': async (files, body, outputPath, uploadDir) => {
    const videos = files.videos;
    if (!videos || videos.length < 2) throw new Error('At least two video files are required.');

    const listPath = path.join(uploadDir, `concat-${Date.now()}.txt`);
    const content = videos.map((v) => `file '${v.path.replace(/'/g, "'\\''")}'`).join('\n');
    fs.writeFileSync(listPath, content);

    try {
      const hasAudio = await probeHasAudio(videos[0].path);
      await runFfmpeg([
        '-y', '-f', 'concat', '-safe', '0', '-i', listPath,
        ...finishEncodeArgs(hasAudio, outputPath), outputPath,
      ]);
    } finally {
      fs.unlink(listPath, () => {});
    }

    return {
      downloadName: 'merged.mp4',
      inputs: videos.map((v) => v.path),
    };
  },

  'video-to-gif': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const fps = clamp(num(body.fps, 10), 1, 30);
    const width = even(body.width) || 480;
    if (!video) throw new Error('A video file is required.');

    const filter = `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`;

    await runFfmpeg(['-y', '-i', video.path, '-vf', filter, outputPath]);
    return { downloadName: `${baseName(video)}.gif`, inputs: [video.path] };
  },

  'reverse-video': async (files, _body, outputPath) => {
    const video = files.video?.[0];
    if (!video) throw new Error('A video file is required.');

    const hasAudio = await probeHasAudio(video.path);
    const args = ['-y', '-i', video.path, '-vf', 'reverse'];
    if (hasAudio) {
      args.push('-af', 'areverse', ...encodeVideo(outputPath));
    } else {
      args.push(...encodeVideoOnly(outputPath));
    }
    args.push(outputPath);

    await runFfmpeg(args);
    return { downloadName: `${baseName(video)}-reversed.mp4`, inputs: [video.path] };
  },

  'loop-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const count = Math.min(20, Math.max(2, parseInt(body.count, 10) || 2));
    if (!video) throw new Error('A video file is required.');

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-stream_loop', String(count - 1), '-i', video.path,
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-looped.mp4`, inputs: [video.path] };
  },

  'volume-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const volume = num(body.volume, 1);
    if (!video) throw new Error('A video file is required.');
    if (volume < 0 || volume > 5) throw new Error('Volume must be between 0 and 5.');

    const hasAudio = await probeHasAudio(video.path);
    if (!hasAudio) throw new Error('This video has no audio track.');

    await runFfmpeg([
      '-y', '-i', video.path, '-af', `volume=${volume}`,
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
      ...mp4Flags(outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-volume${extOf(video)}`, inputs: [video.path] };
  },

  'add-audio': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const audio = files.audio?.[0];
    const mode = body.mode || 'replace';
    if (!video || !audio) throw new Error('Both a video and an audio file are required.');

    const hasVideoAudio = await probeHasAudio(video.path);

    if (mode === 'mix' && hasVideoAudio) {
      await runFfmpeg([
        '-y', '-i', video.path, '-i', audio.path,
        '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=shortest[aout]',
        '-map', '0:v', '-map', '[aout]',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
        ...mp4Flags(outputPath), outputPath,
      ]);
    } else {
      await runFfmpeg([
        '-y', '-i', video.path, '-i', audio.path,
        '-map', '0:v', '-map', '1:a', '-shortest',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
        ...mp4Flags(outputPath), outputPath,
      ]);
    }

    return { downloadName: `${baseName(video)}-with-audio${extOf(video)}`, inputs: [video.path, audio.path] };
  },

  'video-in-video': async (files, body, outputPath) => {
    const background = files.video?.[0];
    const inner = files.pip?.[0];
    const position = body.position || 'bottom-right';
    const sizePct = Math.min(60, Math.max(15, num(body.size, 33))) / 100;
    const audioMode = body.audio || 'background';

    if (!background || !inner) throw new Error('Both a background video and an inner video are required.');

    const bgDur = await getMediaDuration(background.path);
    const innerDur = await getMediaDuration(inner.path);
    const innerStart = Math.max(0, num(body.innerStart, 0));
    let innerEnd = num(body.innerEnd, 0);

    if (!innerEnd || innerEnd <= innerStart) {
      innerEnd = Math.min(bgDur, innerStart + innerDur);
    }
    if (innerEnd > bgDur) innerEnd = bgDur;
    if (innerEnd <= innerStart) {
      throw new Error('Inner video end time must be after its start time and within the background video.');
    }

    const windowDur = innerEnd - innerStart;
    const trimDur = Math.min(windowDur, innerDur);

    const overlay = overlayPosition(position);
    const scaleExpr = `w=trunc(main_w*${sizePct}/2)*2:h=-2:force_original_aspect_ratio=decrease`;
    const videoFilter = [
      `[1:v][0:v]scale2ref=${scaleExpr}[inner_scaled][bg]`,
      `[inner_scaled]trim=duration=${trimDur.toFixed(3)},setpts=PTS-STARTPTS+${innerStart.toFixed(3)}/TB[inner_sync]`,
      `[bg][inner_sync]overlay=${overlay}:enable='between(t\\,${innerStart.toFixed(3)}\\,${innerEnd.toFixed(3)})':eof_action=pass[outv]`,
    ].join(';');

    const hasBgAudio = await probeHasAudio(background.path);
    const hasInnerAudio = await probeHasAudio(inner.path);

    let filter = videoFilter;
    const args = ['-y', '-i', background.path, '-i', inner.path, '-filter_complex', filter, '-map', '[outv]'];
    let hasAudio = false;

    if (audioMode === 'inner' && hasInnerAudio) {
      filter += `;[1:a]atrim=0:${trimDur.toFixed(3)},asetpts=PTS-STARTPTS,adelay=${Math.round(innerStart * 1000)}|${Math.round(innerStart * 1000)},apad=whole_dur=${bgDur.toFixed(3)}[aout]`;
      args[args.indexOf('-filter_complex') + 1] = filter;
      args.push('-map', '[aout]');
      hasAudio = true;
    } else if (audioMode === 'mix' && hasBgAudio && hasInnerAudio) {
      filter += `;[1:a]atrim=0:${trimDur.toFixed(3)},asetpts=PTS-STARTPTS,adelay=${Math.round(innerStart * 1000)}|${Math.round(innerStart * 1000)}[ain]`;
      filter += `;[0:a][ain]amix=inputs=2:duration=first:dropout_transition=0[aout]`;
      args[args.indexOf('-filter_complex') + 1] = filter;
      args.push('-map', '[aout]');
      hasAudio = true;
    } else if (audioMode !== 'inner' && hasBgAudio) {
      args.push('-map', '0:a');
      hasAudio = true;
    }

    if (hasAudio) {
      args.push('-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...mp4Flags(outputPath));
    } else {
      args.push(...encodeVideoOnly(outputPath));
    }
    args.push(outputPath);

    await runFfmpeg(args);

    return {
      downloadName: `${baseName(background)}-pip.mp4`,
      inputs: [background.path, inner.path],
    };
  },

  'insert-video': async (files, body, outputPath) => {
    const main = files.video?.[0];
    const insert = files.insert?.[0];
    const insertAt = Math.max(0, num(body.time, 0));

    if (!main || !insert) throw new Error('Both a main video and an insert video are required.');

    const mainDur = await getMediaDuration(main.path);
    const insertDur = await getMediaDuration(insert.path);

    if (insertAt >= mainDur) {
      throw new Error('Insert time must be before the end of the main video.');
    }

    const { width, height } = await getVideoDimensions(main.path);
    const scalePad = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
    const hasMainAudio = await probeHasAudio(main.path);
    const hasInsertAudio = await probeHasAudio(insert.path);

    const parts = [
      `[0:v]trim=0:${insertAt.toFixed(3)},setpts=PTS-STARTPTS,${scalePad}[v0]`,
      `[1:v]${scalePad},setpts=PTS-STARTPTS[v1]`,
      `[0:v]trim=${insertAt.toFixed(3)}:${mainDur.toFixed(3)},setpts=PTS-STARTPTS,${scalePad}[v2]`,
      `[v0][v1][v2]concat=n=3:v=1:a=0[outv]`,
    ];

    const args = ['-y', '-i', main.path, '-i', insert.path];
    let hasAudio = false;

    if (hasMainAudio) {
      parts.splice(3, 0,
        `[0:a]atrim=0:${insertAt.toFixed(3)},asetpts=PTS-STARTPTS[a0]`,
        hasInsertAudio
          ? `[1:a]asetpts=PTS-STARTPTS[a1]`
          : `anullsrc=r=44100:cl=stereo:d=${insertDur.toFixed(3)}[a1]`,
        `[0:a]atrim=${insertAt.toFixed(3)}:${mainDur.toFixed(3)},asetpts=PTS-STARTPTS[a2]`,
      );
      parts.push(`[a0][a1][a2]concat=n=3:v=0:a=1[aout]`);
      hasAudio = true;
    }

    args.push('-filter_complex', parts.join(';'), '-map', '[outv]');
    if (hasAudio) {
      args.push('-map', '[aout]', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...mp4Flags(outputPath));
    } else {
      args.push(...encodeVideoOnly(outputPath));
    }
    args.push(outputPath);

    await runFfmpeg(args);

    return {
      downloadName: `${baseName(main)}-inserted.mp4`,
      inputs: [main.path, insert.path],
    };
  },

  'insert-image': async (files, body, outputPath, uploadDir) => {
    const main = files.video?.[0];
    const image = files.image?.[0];
    const insertAt = Math.max(0, num(body.time, 0));
    const duration = Math.max(0.1, num(body.duration, 3));
    const transition = body.transition || 'fade';
    const z = Math.max(0.1, num(body.transitionDuration, 0.5));

    if (!main || !image) throw new Error('Both a main video and an image are required.');

    const validTransitions = ['fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'none'];
    if (!validTransitions.includes(transition)) {
      throw new Error(`Invalid transition. Choose: ${validTransitions.join(', ')}`);
    }
    if (transition !== 'none' && duration < z * 2) {
      throw new Error('Image duration must be at least twice the transition duration.');
    }

    const mainDur = await getMediaDuration(main.path);
    if (insertAt >= mainDur) {
      throw new Error('Insert time must be before the end of the main video.');
    }

    const { width, height } = await getVideoDimensions(main.path);
    const scalePad = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p`;
    const hasMainAudio = await probeHasAudio(main.path);

    const ts = Date.now();
    const imageVideoPath = path.join(uploadDir, `imgvid-${ts}.mp4`);
    const beforePath = path.join(uploadDir, `before-${ts}.mp4`);
    const afterPath = path.join(uploadDir, `after-${ts}.mp4`);
    const listPath = path.join(uploadDir, `concat-${ts}.txt`);
    const tempFiles = [imageVideoPath, beforePath, afterPath, listPath];

    try {
      const imageVideoArgs = ['-y', ...imageSourceArgs(image.path, { duration, framerate: 25 })];
      if (hasMainAudio) {
        imageVideoArgs.push(
          '-f', 'lavfi', '-i', `anullsrc=r=44100:cl=stereo:d=${duration.toFixed(3)}`,
          '-filter_complex', `[0:v]${scalePad}[v]`,
          '-map', '[v]', '-map', '1:a',
          '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '192k', '-shortest',
        );
      } else {
        imageVideoArgs.push(
          '-vf', scalePad,
          '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-an',
        );
      }
      imageVideoArgs.push(...mp4Flags(imageVideoPath), imageVideoPath);
      await runFfmpeg(imageVideoArgs);

      const segmentPaths = [];
      let beforeDur = 0;

      if (insertAt > 0.05) {
        await runFfmpeg([
          '-y', '-i', main.path, '-t', insertAt.toFixed(3),
          ...finishEncodeArgs(hasMainAudio, beforePath), beforePath,
        ]);
        beforeDur = await getMediaDuration(beforePath);
        segmentPaths.push(beforePath);
      }

      await runFfmpeg([
        '-y', '-i', main.path, '-ss', insertAt.toFixed(3),
        ...finishEncodeArgs(hasMainAudio, afterPath), afterPath,
      ]);

      const imageDur = await getMediaDuration(imageVideoPath);
      segmentPaths.push(imageVideoPath, afterPath);

      if (transition === 'none') {
        const esc = (p) => p.replace(/'/g, "'\\''");
        fs.writeFileSync(listPath, segmentPaths.map((p) => `file '${esc(p)}'`).join('\n'));
        await runFfmpeg([
          '-y', '-f', 'concat', '-safe', '0', '-i', listPath,
          '-c', 'copy', ...mp4Flags(outputPath), outputPath,
        ]);
      } else {
        const xfade = XFADE_TRANSITIONS[transition];
        const filter = buildSegmentJoinFilter(segmentPaths.length, beforeDur, imageDur, z, xfade, hasMainAudio);
        const joinArgs = ['-y', ...segmentPaths.flatMap((p) => ['-i', p]), '-filter_complex', filter, '-map', '[outv]'];
        if (hasMainAudio) {
          joinArgs.push('-map', '[aout]', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...mp4Flags(outputPath));
        } else {
          joinArgs.push(...encodeVideoOnly(outputPath));
        }
        joinArgs.push(outputPath);
        await runFfmpeg(joinArgs);
      }
    } catch (err) {
      for (const file of tempFiles) fs.unlink(file, () => {});
      throw err;
    }

    return {
      downloadName: `${baseName(main)}-image-insert.mp4`,
      inputs: [main.path, image.path, ...tempFiles],
    };
  },

  'image-in-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const image = files.image?.[0];
    const t1 = Math.max(0, num(body.start, 0));
    let t2 = num(body.end, 0);
    const position = body.position || 'center';
    const offset = num(body.offset, 50);
    const { x: xPct, y: yPct } = imageOverlayPosition(position, offset);
    const transition = body.transition || 'fade';
    const z = Math.max(0.1, num(body.transitionDuration, 0.5));

    if (!video || !image) throw new Error('Both a video and an image are required.');

    const mainDur = await getMediaDuration(video.path);
    if (!t2 || t2 <= t1) t2 = Math.min(mainDur, t1 + 5);
    if (t2 > mainDur) t2 = mainDur;

    const windowDur = t2 - t1;
    if (transition !== 'none' && windowDur < z * 2) {
      throw new Error('Display duration must be at least twice the transition duration.');
    }

    const validTransitions = ['fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'none'];
    if (!validTransitions.includes(transition)) {
      throw new Error(`Invalid transition. Choose: ${validTransitions.join(', ')}`);
    }

    const filter = buildImageInVideoFilter({ t1, t2, z, xPct, yPct, transition, windowDur });
    const hasAudio = await probeHasAudio(video.path);
    const args = ['-y', '-i', video.path, ...imageSourceArgs(image.path), '-filter_complex', filter, '-map', '[outv]'];

    if (hasAudio) {
      args.push('-map', '0:a', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...mp4Flags(outputPath));
    } else {
      args.push(...encodeVideoOnly(outputPath));
    }
    args.push(outputPath);

    await runFfmpeg(args);

    return {
      downloadName: `${baseName(video)}-overlay.mp4`,
      inputs: [video.path, image.path],
    };
  },

  'watermark-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const image = files.image?.[0];
    const position = body.position || 'bottom-right';
    const opacity = Math.min(1, Math.max(0.1, num(body.opacity, 0.8)));
    if (!video || !image) throw new Error('Both a video and an image are required.');

    const overlay = overlayPosition(position);
    const filter = `[1:v]format=rgba,colorchannelmixer=aa=${opacity}[wm];[0:v][wm]overlay=${overlay}`;
    const hasAudio = await probeHasAudio(video.path);

    await runFfmpeg([
      '-y', '-i', video.path, ...imageSourceArgs(image.path),
      '-filter_complex', filter,
      ...finishEncodeArgs(hasAudio, outputPath), '-shortest', outputPath,
    ]);
    return { downloadName: `${baseName(video)}-watermarked.mp4`, inputs: [video.path, image.path] };
  },

  'text-video': async (files, body, outputPath, uploadDir) => {
    const video = files.video?.[0];
    const text = (body.text || '').trim();
    if (!video) throw new Error('A video file is required.');
    if (!text) throw new Error('Text is required.');

    const position = body.position || 'bottom';
    const textAlign = body.textAlign || 'center';
    const fontSize = clamp(num(body.fontSize, 48), 12, 200);
    const fontColor = body.color || 'white';
    const textOpacity = clamp(num(body.textOpacity, 1), 0.1, 1);
    const showBox = body.box === 'yes';
    const boxColor = body.boxColor || 'black';
    const boxOpacity = clamp(num(body.boxOpacity, 0.5), 0, 1);
    const boxPadding = clamp(num(body.boxPadding, 10), 0, 80);
    const borderWidth = clamp(num(body.borderWidth, 0), 0, 20);
    const borderColor = body.borderColor || 'black';
    const borderOpacity = clamp(num(body.borderOpacity, 0.8), 0.1, 1);
    const shadow = body.shadow === 'yes';
    const shadowOpacity = clamp(num(body.shadowOpacity, 0.6), 0.1, 1);
    const rotation = parseInt(body.rotation, 10) || 0;
    const start = Math.max(0, num(body.start, 0));
    let end = num(body.end, 0);

    if (!TEXT_COLORS.includes(fontColor)) {
      throw new Error(`Invalid text color. Choose: ${TEXT_COLORS.join(', ')}`);
    }
    if (showBox && !TEXT_COLORS.includes(boxColor)) {
      throw new Error(`Invalid box color. Choose: ${TEXT_COLORS.join(', ')}`);
    }
    if (borderWidth > 0 && !TEXT_COLORS.includes(borderColor)) {
      throw new Error(`Invalid border color. Choose: ${TEXT_COLORS.join(', ')}`);
    }
    if (!['left', 'center', 'right'].includes(textAlign)) {
      throw new Error('Text alignment must be left, center, or right.');
    }
    if (![0, 90, 180, 270].includes(rotation)) {
      throw new Error('Rotation must be 0, 90, 180, or 270 degrees.');
    }

    const mainDur = await getMediaDuration(video.path);
    if (!end || end <= start) end = mainDur;
    if (end > mainDur) end = mainDur;

    const { width, height } = await getVideoDimensions(video.path);
    const textPath = path.join(uploadDir, `text-${Date.now()}.txt`);
    fs.writeFileSync(textPath, text, 'utf8');

    const fontfile = escapeFilterPath(resolveFontFile());
    const textfile = escapeFilterPath(textPath);
    const drawOpts = {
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
    };

    const hasAudio = await probeHasAudio(video.path);
    let args;

    if (rotation === 0) {
      args = [
        '-y', '-i', video.path, '-vf', buildDrawtextFilter(drawOpts),
        ...finishEncodeArgs(hasAudio, outputPath), outputPath,
      ];
    } else {
      args = [
        '-y', '-i', video.path,
        '-filter_complex', buildRotatedTextFilterComplex({ ...drawOpts, rotation, width, height }),
        '-map', '[outv]',
        ...(hasAudio
          ? ['-map', '0:a', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...mp4Flags(outputPath)]
          : encodeVideoOnly(outputPath)),
        outputPath,
      ];
    }

    await runFfmpeg(args);

    return {
      downloadName: `${baseName(video)}-text.mp4`,
      inputs: [video.path, textPath],
    };
  },

  'change-fps': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const fps = num(body.fps, 30);
    if (!video) throw new Error('A video file is required.');
    if (![24, 30, 60].includes(fps)) throw new Error('FPS must be 24, 30, or 60.');

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-i', video.path, '-vf', `fps=${fps}`,
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-${fps}fps.mp4`, inputs: [video.path] };
  },

  'grayscale-video': async (files, _body, outputPath) => {
    const video = files.video?.[0];
    if (!video) throw new Error('A video file is required.');

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-i', video.path, '-vf', 'hue=s=0',
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-grayscale.mp4`, inputs: [video.path] };
  },

  'fade-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const fadeIn = Math.max(0, num(body.fadeIn, 1));
    const fadeOut = Math.max(0, num(body.fadeOut, 1));
    if (!video) throw new Error('A video file is required.');

    const duration = await getMediaDuration(video.path);
    if (fadeIn + fadeOut > duration) {
      throw new Error('Fade in and fade out durations combined must not exceed the video length.');
    }
    const fadeOutStart = Math.max(0, duration - fadeOut);

    const hasAudio = await probeHasAudio(video.path);
    const args = [
      '-y', '-i', video.path,
      '-vf', `fade=t=in:st=0:d=${fadeIn},fade=t=out:st=${fadeOutStart}:d=${fadeOut}`,
    ];
    if (hasAudio) {
      args.push('-af', `afade=t=in:st=0:d=${fadeIn},afade=t=out:st=${fadeOutStart}:d=${fadeOut}`);
      args.push(...encodeVideo(outputPath));
    } else {
      args.push(...encodeVideoOnly(outputPath));
    }
    args.push(outputPath);

    await runFfmpeg(args);
    return { downloadName: `${baseName(video)}-faded.mp4`, inputs: [video.path] };
  },

  'screenshot': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const time = num(body.time, 0);
    if (!video) throw new Error('A video file is required.');

    await runFfmpeg(['-y', '-ss', String(time), '-i', video.path, '-frames:v', '1', '-q:v', '2', outputPath]);
    return { downloadName: `${baseName(video)}-screenshot.jpg`, inputs: [video.path] };
  },

  'pad-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const ratio = body.ratio || '16:9';
    if (!video) throw new Error('A video file is required.');

    const targets = {
      '16:9': [1280, 720],
      '9:16': [720, 1280],
      '4:3': [1024, 768],
      '1:1': [720, 720],
    };
    const [w, h] = targets[ratio] || targets['16:9'];

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-i', video.path,
      '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black`,
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-padded.mp4`, inputs: [video.path] };
  },

  'blur-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const strength = Math.min(20, Math.max(1, parseInt(body.strength, 10) || 5));
    if (!video) throw new Error('A video file is required.');

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-i', video.path, '-vf', `boxblur=${strength}:1`,
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-blurred.mp4`, inputs: [video.path] };
  },

  'adjust-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const brightness = clamp(num(body.brightness, 0), -1, 1);
    const contrast = clamp(num(body.contrast, 1), 0, 2);
    if (!video) throw new Error('A video file is required.');

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-i', video.path, '-vf', `eq=brightness=${brightness}:contrast=${contrast}`,
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-adjusted.mp4`, inputs: [video.path] };
  },

  'sharpen-video': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const amount = clamp(num(body.amount, 1), 0.1, 5);
    if (!video) throw new Error('A video file is required.');

    const hasAudio = await probeHasAudio(video.path);
    await runFfmpeg([
      '-y', '-i', video.path, '-vf', `unsharp=5:5:${amount}:5:5:0`,
      ...finishEncodeArgs(hasAudio, outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-sharpened.mp4`, inputs: [video.path] };
  },

  'strip-metadata': async (files, _body, outputPath) => {
    const video = files.video?.[0];
    if (!video) throw new Error('A video file is required.');

    await runFfmpeg([
      '-y', '-i', video.path, '-map_metadata', '-1', '-c', 'copy',
      ...mp4Flags(outputPath), outputPath,
    ]);
    return { downloadName: `${baseName(video)}-clean${extOf(video)}`, inputs: [video.path] };
  },

  'extract-frames': async (files, body, outputPath) => {
    const video = files.video?.[0];
    const interval = num(body.interval, 1);
    if (!video) throw new Error('A video file is required.');

    const framePattern = outputPath.replace(/\.[^.]+$/, '-%04d.jpg');
    await runFfmpeg(['-y', '-i', video.path, '-vf', `fps=1/${interval}`, framePattern]);

    return {
      downloadName: `${baseName(video)}-frames.zip`,
      inputs: [video.path],
      multiOutput: true,
    };
  },

  'media-mixer': async (files, body, outputPath) => {
    const trackFiles = files.tracks;
    if (!trackFiles || trackFiles.length < 2) {
      throw new Error('Add at least 2 media tracks to mix.');
    }
    if (trackFiles.length > 6) throw new Error('A maximum of 6 tracks is allowed.');

    let trackConfigs;
    try {
      const parsed = JSON.parse(body.config || '[]');
      trackConfigs = Array.isArray(parsed)
        ? parsed.map((c) => normalizeTrackConfig(c))
        : trackFiles.map(() => normalizeTrackConfig());
    } catch {
      throw new Error('Invalid track configuration.');
    }

    if (trackConfigs.length !== trackFiles.length) {
      trackConfigs = trackFiles.map(() => normalizeTrackConfig());
    }

    let masterConfig;
    try {
      masterConfig = normalizeMasterConfig(JSON.parse(body.master || '{}'));
    } catch {
      masterConfig = normalizeMasterConfig();
    }

    const videoMode = body.videoMode || 'primary';
    const durationMode = body.durationMode || 'longest';
    const resolution = body.resolution || 'source';

    if (!['primary', 'overlay', 'grid'].includes(videoMode)) {
      throw new Error('Invalid video mode.');
    }
    if (!['longest', 'shortest'].includes(durationMode)) {
      throw new Error('Invalid duration mode.');
    }

    const meta = await Promise.all(trackFiles.map(async (f) => ({
      hasVideo: await probeHasVideo(f.path),
    })));
    const videoCount = meta.filter((m) => m.hasVideo).length;

    if (videoMode === 'grid') {
      if (videoCount < 2) throw new Error('Grid mode needs at least 2 video tracks.');
      if (videoCount > 4) throw new Error('Grid mode supports up to 4 video tracks.');
    }

    const { filter, hasAudio, frameRate } = await buildMediaMixerFilter({
      trackFiles,
      trackConfigs,
      videoMode,
      durationMode,
      resolution,
      master: masterConfig,
      getMediaDuration,
      getVideoDimensions,
      probeHasAudio,
      probeHasVideo,
    });

    const args = [
      '-y',
      ...trackFiles.flatMap((f) => ['-i', f.path]),
      '-filter_complex', filter,
      '-map', '[outv]',
    ];

    if (frameRate > 0) args.push('-r', String(frameRate));

    if (hasAudio) {
      args.push('-map', '[aout]', ...encodeVideo(outputPath));
    } else {
      args.push(...encodeVideoOnly(outputPath));
    }
    args.push(outputPath);

    await runFfmpeg(args);

    return {
      downloadName: 'mixed.mp4',
      inputs: trackFiles.map((f) => f.path),
    };
  },
};

function getOutputExt(toolId, body, files) {
  if (toolId === 'extract-audio') return AUDIO_FORMATS[body.format || 'mp3']?.ext || '.mp3';
  if (toolId === 'convert-video') return CONVERT_FORMATS[body.format || 'mp4']?.ext || '.mp4';
  if (toolId === 'video-to-gif') return '.gif';
  if (toolId === 'screenshot') return '.jpg';
  if (toolId === 'extract-frames') return '.zip';
  if (COPY_OUTPUT_TOOLS.has(toolId)) {
    const video = files.video?.[0] || files.videos?.[0];
    return extOf(video || { originalname: '.mp4' });
  }
  return '.mp4';
}

module.exports = { handlers, getOutputExt, AUDIO_FORMATS, CONVERT_FORMATS };
