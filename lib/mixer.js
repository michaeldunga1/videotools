const { spawn } = require('child_process');
const { even, atempoChain } = require('./ffmpeg');

function num(value, fallback) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function defaultTrackConfig() {
  return {
    volume: 1,
    pan: 0,
    muted: false,
    solo: false,
    delay: 0,
    trimStart: 0,
    trimEnd: 0,
    fadeIn: 0,
    fadeOut: 0,
    bass: 0,
    mid: 0,
    treble: 0,
    highpass: 0,
    lowpass: 0,
    speed: 1,
    reverb: 0,
    compress: false,
    invertPhase: false,
    opacity: 1,
    size: 33,
    posX: 85,
    posY: 85,
    brightness: 0,
    contrast: 1,
    saturation: 1,
    videoFadeIn: 0,
    videoFadeOut: 0,
    hflip: false,
    vflip: false,
  };
}

function defaultMasterConfig() {
  return {
    volume: 1,
    pan: 0,
    normalize: false,
    limiter: false,
    fadeIn: 0,
    fadeOut: 0,
    frameRate: 0,
  };
}

function normalizeTrackConfig(raw) {
  const d = defaultTrackConfig();
  if (!raw || typeof raw !== 'object') return d;
  return {
    volume: clamp(num(raw.volume, d.volume), 0, 2),
    pan: clamp(num(raw.pan, d.pan), -100, 100),
    muted: !!raw.muted,
    solo: !!raw.solo,
    delay: Math.max(0, num(raw.delay, d.delay)),
    trimStart: Math.max(0, num(raw.trimStart, d.trimStart)),
    trimEnd: Math.max(0, num(raw.trimEnd, d.trimEnd)),
    fadeIn: Math.max(0, num(raw.fadeIn, d.fadeIn)),
    fadeOut: Math.max(0, num(raw.fadeOut, d.fadeOut)),
    bass: clamp(num(raw.bass, d.bass), -12, 12),
    mid: clamp(num(raw.mid, d.mid), -12, 12),
    treble: clamp(num(raw.treble, d.treble), -12, 12),
    highpass: clamp(num(raw.highpass, d.highpass), 0, 500),
    lowpass: clamp(num(raw.lowpass, d.lowpass), 0, 20000),
    speed: clamp(num(raw.speed, d.speed), 0.5, 2),
    reverb: clamp(num(raw.reverb, d.reverb), 0, 100),
    compress: !!raw.compress,
    invertPhase: !!raw.invertPhase,
    opacity: clamp(num(raw.opacity, d.opacity), 0, 1),
    size: clamp(num(raw.size, d.size), 10, 100),
    posX: clamp(num(raw.posX, d.posX), 0, 100),
    posY: clamp(num(raw.posY, d.posY), 0, 100),
    brightness: clamp(num(raw.brightness, d.brightness), -1, 1),
    contrast: clamp(num(raw.contrast, d.contrast), 0, 2),
    saturation: clamp(num(raw.saturation, d.saturation), 0, 3),
    videoFadeIn: Math.max(0, num(raw.videoFadeIn, d.videoFadeIn)),
    videoFadeOut: Math.max(0, num(raw.videoFadeOut, d.videoFadeOut)),
    hflip: !!raw.hflip,
    vflip: !!raw.vflip,
  };
}

function normalizeMasterConfig(raw) {
  const d = defaultMasterConfig();
  if (!raw || typeof raw !== 'object') return d;
  return {
    volume: clamp(num(raw.volume, d.volume), 0, 2),
    pan: clamp(num(raw.pan, d.pan), -100, 100),
    normalize: !!raw.normalize,
    limiter: !!raw.limiter,
    fadeIn: Math.max(0, num(raw.fadeIn, d.fadeIn)),
    fadeOut: Math.max(0, num(raw.fadeOut, d.fadeOut)),
    frameRate: clamp(num(raw.frameRate, d.frameRate), 0, 60),
  };
}

function trackIncluded(cfg, anySolo) {
  if (cfg.muted) return false;
  if (anySolo && !cfg.solo) return false;
  return true;
}

function mixerOutputResolution(resolution, sourceW, sourceH) {
  if (resolution === '1080p') return { width: 1920, height: 1080 };
  if (resolution === '720p') return { width: 1280, height: 720 };
  return { width: even(sourceW) || 1280, height: even(sourceH) || 720 };
}

function appendAtempo(chain, speed) {
  if (speed === 1) return chain;
  return `${chain},${atempoChain(speed)}`;
}

function buildTrackAudioChain(inputIdx, cfg, streamDur, label) {
  const trimStart = cfg.trimStart;
  let trimEnd = cfg.trimEnd;
  if (trimEnd <= trimStart || trimEnd <= 0) trimEnd = streamDur;
  else trimEnd = Math.min(trimEnd, streamDur);
  let trimmedDur = Math.max(0.01, trimEnd - trimStart);

  let chain = `[${inputIdx}:a]aformat=sample_rates=44100:channel_layouts=stereo`;

  if (trimStart > 0.05 || trimEnd < streamDur - 0.05) {
    chain += `,atrim=start=${trimStart.toFixed(3)}:end=${trimEnd.toFixed(3)},asetpts=PTS-STARTPTS`;
  }

  chain = appendAtempo(chain, cfg.speed);
  trimmedDur /= cfg.speed;

  if (cfg.bass !== 0) chain += `,equalizer=f=100:t=q:w=1.0:g=${cfg.bass.toFixed(1)}`;
  if (cfg.mid !== 0) chain += `,equalizer=f=1000:t=q:w=1.0:g=${cfg.mid.toFixed(1)}`;
  if (cfg.treble !== 0) chain += `,equalizer=f=8000:t=q:w=1.0:g=${cfg.treble.toFixed(1)}`;
  if (cfg.highpass > 0) chain += `,highpass=f=${Math.round(cfg.highpass)}`;
  if (cfg.lowpass > 0 && cfg.lowpass < 20000) chain += `,lowpass=f=${Math.round(cfg.lowpass)}`;
  if (cfg.compress) chain += ',acompressor=threshold=-18dB:ratio=3:attack=20:release=250';
  if (cfg.reverb > 0) {
    const decay = (0.2 + cfg.reverb / 100 * 0.6).toFixed(2);
    chain += `,aecho=0.8:0.9:40:0.${Math.round(cfg.reverb / 5)}`;
    void decay;
  }
  if (cfg.invertPhase) chain += ',aeval=val(0)*-1|val(1)*-1';

  if (cfg.volume !== 1) chain += `,volume=${cfg.volume.toFixed(3)}`;

  if (cfg.pan !== 0) {
    const l = ((100 - cfg.pan) / 200).toFixed(4);
    const r = ((100 + cfg.pan) / 200).toFixed(4);
    chain += `,pan=stereo|FL=${l}*c0+${l}*c1|FR=${r}*c0+${r}*c1`;
  }

  const delayMs = Math.round(cfg.delay * 1000);
  if (delayMs > 0) chain += `,adelay=${delayMs}|${delayMs}`;

  if (cfg.fadeIn > 0) chain += `,afade=t=in:st=0:d=${cfg.fadeIn.toFixed(3)}`;
  if (cfg.fadeOut > 0) {
    const fadeStart = Math.max(0, trimmedDur + cfg.delay - cfg.fadeOut);
    chain += `,afade=t=out:st=${fadeStart.toFixed(3)}:d=${cfg.fadeOut.toFixed(3)}`;
  }

  chain += `[${label}]`;
  return chain;
}

function buildMasterAudioChain(preLabel, master, outDur) {
  const filters = [];

  if (master.volume !== 1) filters.push(`volume=${master.volume.toFixed(3)}`);

  if (master.pan !== 0) {
    const l = ((100 - master.pan) / 200).toFixed(4);
    const r = ((100 + master.pan) / 200).toFixed(4);
    filters.push(`pan=stereo|FL=${l}*c0+${l}*c1|FR=${r}*c0+${r}*c1`);
  }

  if (master.normalize) filters.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  if (master.limiter) filters.push('alimiter=limit=0.95:attack=7:release=100');
  if (master.fadeIn > 0) filters.push(`afade=t=in:st=0:d=${master.fadeIn.toFixed(3)}`);
  if (master.fadeOut > 0) {
    const st = Math.max(0, outDur - master.fadeOut);
    filters.push(`afade=t=out:st=${st.toFixed(3)}:d=${master.fadeOut.toFixed(3)}`);
  }

  if (!filters.length) return `[${preLabel}]anull[aout]`;
  return `[${preLabel}]${filters.join(',')}[aout]`;
}

function buildVideoEffectsChain(inputIdx, cfg, streamDur, outDur, durationMode, scaleW, scaleH, label) {
  const trimStart = cfg.trimStart;
  let trimEnd = cfg.trimEnd;
  if (trimEnd <= trimStart || trimEnd <= 0) trimEnd = streamDur;
  else trimEnd = Math.min(trimEnd, streamDur);
  let trimmedDur = Math.max(0.01, trimEnd - trimStart);

  let chain = `[${inputIdx}:v]`;
  if (trimStart > 0.05 || trimEnd < streamDur - 0.05) {
    chain += `trim=start=${trimStart.toFixed(3)}:end=${trimEnd.toFixed(3)},`;
  }

  const speed = cfg.speed;
  chain += `setpts=PTS-STARTPTS/${speed.toFixed(3)}`;
  trimmedDur /= speed;

  if (cfg.hflip) chain += ',hflip';
  if (cfg.vflip) chain += ',vflip';

  if (cfg.brightness !== 0 || cfg.contrast !== 1 || cfg.saturation !== 1) {
    chain += `,eq=brightness=${cfg.brightness.toFixed(2)}:contrast=${cfg.contrast.toFixed(2)}:saturation=${cfg.saturation.toFixed(2)}`;
  }

  if (scaleW && scaleH) {
    chain += `,scale=${scaleW}:${scaleH}:force_original_aspect_ratio=decrease,pad=${scaleW}:${scaleH}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  }

  if (durationMode === 'shortest' && trimmedDur > outDur + 0.05) {
    chain += `,trim=duration=${outDur.toFixed(3)},setpts=PTS-STARTPTS`;
    trimmedDur = outDur;
  } else if (durationMode === 'longest') {
    const pad = Math.max(0, outDur - trimmedDur);
    if (pad > 0.05) chain += `,tpad=stop_mode=clone:stop_duration=${pad.toFixed(3)}`;
  }

  if (cfg.videoFadeIn > 0) chain += `,fade=t=in:st=0:d=${cfg.videoFadeIn.toFixed(3)}`;
  if (cfg.videoFadeOut > 0) {
    const st = Math.max(0, outDur - cfg.videoFadeOut);
    chain += `,fade=t=out:st=${st.toFixed(3)}:d=${cfg.videoFadeOut.toFixed(3)}`;
  }

  chain += `[${label}]`;
  return { chain, trimmedDur };
}

async function buildMixerAudioFilter(trackFiles, trackConfigs, durationMode, master, probeHasAudio) {
  const anySolo = trackConfigs.some((c) => c.solo);
  const parts = [];
  const labels = [];
  let ai = 0;

  for (let i = 0; i < trackFiles.length; i++) {
    const cfg = trackConfigs[i];
    if (!trackIncluded(cfg, anySolo)) continue;
    if (!(await probeHasAudio(trackFiles[i].path))) continue;

    const streamDur = await getMediaDuration(trackFiles[i].path);
    parts.push(buildTrackAudioChain(i, cfg, streamDur, `mixa${ai}`));
    labels.push(`[mixa${ai}]`);
    ai++;
  }

  if (!labels.length) return { filter: null, hasAudio: false };

  const mixDur = durationMode === 'shortest' ? 'shortest' : 'longest';
  parts.push(`${labels.join('')}amix=inputs=${labels.length}:duration=${mixDur}:dropout_transition=0[amixpre]`);

  const durs = await Promise.all(trackFiles.map((f) => getMediaDuration(f.path)));
  const outDur = durationMode === 'shortest' ? Math.min(...durs) : Math.max(...durs);
  parts.push(buildMasterAudioChain('amixpre', master, outDur));

  return { filter: parts.join(';'), hasAudio: true };
}

function buildMixerGridVideoFilter(videoIndices, trackConfigs, meta, outW, outH, outDur, durationMode) {
  const count = videoIndices.length;
  const cellW = even(Math.floor(outW / 2));
  const cellH = even(Math.floor(outH / 2));
  const rowW = cellW * 2;

  const scales = videoIndices.map((idx, vi) => {
    const cfg = trackConfigs[idx];
    const { chain } = buildVideoEffectsChain(idx, cfg, meta[idx].duration, outDur, durationMode, cellW, cellH, `v${vi}`);
    return chain;
  });

  let composite;
  if (count === 2) {
    composite = '[v0][v1]hstack=inputs=2:shortest=0[outv]';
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

  return [...scales, composite].join(';');
}

function overlayExpr(cfg) {
  const x = `(W-w)*${cfg.posX / 100}`;
  const y = `(H-h)*${cfg.posY / 100}`;
  return `x=${x}:y=${y}`;
}

async function buildMediaMixerFilter({
  trackFiles,
  trackConfigs,
  videoMode,
  durationMode,
  resolution,
  master,
  getMediaDuration,
  getVideoDimensions,
  probeHasAudio,
  probeHasVideo,
}) {
  const meta = await Promise.all(trackFiles.map(async (f) => ({
    hasVideo: await probeHasVideo(f.path),
    hasAudio: await probeHasAudio(f.path),
    duration: await getMediaDuration(f.path),
  })));

  const durs = meta.map((m) => m.duration);
  const outDur = durationMode === 'shortest' ? Math.min(...durs) : Math.max(...durs);
  const anySolo = trackConfigs.some((c) => c.solo);
  const videoIndices = meta
    .map((m, i) => (m.hasVideo && trackIncluded(trackConfigs[i], anySolo) ? i : -1))
    .filter((i) => i >= 0);

  let srcW = 1280;
  let srcH = 720;
  if (videoIndices.length) {
    const dims = await getVideoDimensions(trackFiles[videoIndices[0]].path);
    srcW = dims.width;
    srcH = dims.height;
  }
  const { width: outW, height: outH } = mixerOutputResolution(resolution, srcW, srcH);

  const { filter: audioFilter, hasAudio } = await buildMixerAudioFilter(
    trackFiles, trackConfigs, durationMode, master, probeHasAudio,
  );

  const videoParts = [];

  if (videoMode === 'grid' && videoIndices.length >= 2 && videoIndices.length <= 4) {
    videoParts.push(buildMixerGridVideoFilter(videoIndices, trackConfigs, meta, outW, outH, outDur, durationMode));
  } else if (videoIndices.length === 0) {
    const fps = master.frameRate > 0 ? master.frameRate : 30;
    videoParts.push(`color=c=black:s=${outW}x${outH}:d=${outDur.toFixed(3)}:r=${fps}[outv]`);
  } else if (videoMode === 'overlay' && videoIndices.length > 1) {
    const baseIdx = videoIndices[0];
    const baseCfg = trackConfigs[baseIdx];
    videoParts.push(buildVideoEffectsChain(baseIdx, baseCfg, meta[baseIdx].duration, outDur, durationMode, outW, outH, 'base').chain);
    let current = 'base';

    for (let vi = 1; vi < videoIndices.length; vi++) {
      const idx = videoIndices[vi];
      const cfg = trackConfigs[idx];
      const sizePct = cfg.size / 100;
      const scaleExpr = `w=trunc(main_w*${sizePct}/2)*2:h=-2:force_original_aspect_ratio=decrease`;

      const { chain: prepChain } = buildVideoEffectsChain(
        idx, { ...cfg, videoFadeIn: 0, videoFadeOut: 0 },
        meta[idx].duration, outDur, durationMode, null, null, `ovin${vi}`,
      );
      videoParts.push(prepChain);

      if (cfg.opacity < 1) {
        videoParts.push(`[ovin${vi}]format=rgba,colorchannelmixer=aa=${cfg.opacity.toFixed(2)}[ovfx${vi}]`);
        videoParts.push(`[ovfx${vi}][${current}]scale2ref=${scaleExpr}[ov${vi}][${current}ref]`);
      } else {
        videoParts.push(`[ovin${vi}][${current}]scale2ref=${scaleExpr}[ov${vi}][${current}ref]`);
      }

      const outLabel = vi === videoIndices.length - 1 ? 'outv' : `lay${vi}`;
      videoParts.push(`[${current}ref][ov${vi}]overlay=${overlayExpr(cfg)}[${outLabel}]`);
      current = outLabel;
    }
  } else {
    const baseIdx = videoIndices[0];
    const baseCfg = trackConfigs[baseIdx];
    videoParts.push(buildVideoEffectsChain(
      baseIdx, baseCfg, meta[baseIdx].duration, outDur, durationMode, outW, outH, 'outv',
    ).chain);
  }

  const videoFilter = videoParts.join(';');
  const filter = audioFilter ? `${videoFilter};${audioFilter}` : videoFilter;

  return { filter, hasAudio, outDur, frameRate: master.frameRate };
}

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
      else reject(new Error('Could not read media duration.'));
    });
    ffprobe.on('error', reject);
  });
}

module.exports = {
  defaultTrackConfig,
  defaultMasterConfig,
  normalizeTrackConfig,
  normalizeMasterConfig,
  buildMediaMixerFilter,
};
