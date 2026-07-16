const ACCEPT_MEDIA = 'video/mp4,video/webm,video/quicktime,video/x-msvideo,video/x-matroska,image/gif,audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/aac';

const MIN_TRACKS = 2;
const MAX_TRACKS = 6;

const form = document.getElementById('form');
const tracksEl = document.getElementById('tracks');
const masterPanel = document.getElementById('masterPanel');
const projectSettings = document.getElementById('projectSettings');
const addTrackBtn = document.getElementById('addTrackBtn');
const submitBtn = document.getElementById('submitBtn');
const status = document.getElementById('status');

const tracks = [];

function mediaKind(file) {
  if (!file) return '';
  return file.type.startsWith('audio/') ? 'Audio' : 'Video';
}

function bindRangeEl(el, out, suffix = '', format = null) {
  if (!el || !out) return;
  const update = () => {
    out.textContent = format ? format(el.value) : `${el.value}${suffix}`;
  };
  el.addEventListener('input', update);
  update();
}

function bindPanEl(el, out) {
  if (!el || !out) return;
  const update = () => {
    const v = parseInt(el.value, 10);
    out.textContent = v === 0 ? 'C' : v < 0 ? `L${Math.abs(v)}` : `R${v}`;
  };
  el.addEventListener('input', update);
  update();
}

function createTrackStrip(index) {
  const strip = document.createElement('div');
  strip.className = 'mixer-channel';
  strip.dataset.index = index;

  strip.innerHTML = `
    <div class="mixer-channel-head">
      <span class="mixer-track-num">CH ${index + 1}</span>
      <span class="mixer-track-type" id="type-${index}">—</span>
      <button type="button" class="mixer-btn-remove" data-remove="${index}" title="Remove" ${index < MIN_TRACKS ? 'hidden' : ''}>×</button>
    </div>

    <div class="drop-zone mixer-drop-compact" id="zone-${index}">
      <input type="file" id="file-${index}" accept="${ACCEPT_MEDIA}">
      <div class="label">Drop media</div>
      <div class="filename" id="name-${index}"></div>
    </div>

    <div class="mixer-ms-buttons">
      <button type="button" class="mixer-ms-btn" id="mute-${index}" title="Mute">M</button>
      <button type="button" class="mixer-ms-btn" id="solo-${index}" title="Solo">S</button>
    </div>

    <div class="mixer-fader-wrap">
      <label class="mixer-fader-label">Vol</label>
      <input type="range" class="mixer-fader" id="vol-${index}" min="0" max="200" value="100" orient="vertical">
      <output id="vol-${index}-out">100%</output>
    </div>

    <label class="mixer-knob">
      <span>Pan</span>
      <input type="range" id="pan-${index}" min="-100" max="100" value="0">
      <output id="pan-${index}-out">C</output>
    </label>

    <details class="mixer-details" open>
      <summary>Timing</summary>
      <label class="mixer-mini">Delay (s)<input type="number" id="delay-${index}" min="0" step="0.1" value="0"></label>
      <label class="mixer-mini">Trim in (s)<input type="number" id="trimStart-${index}" min="0" step="0.1" value="0"></label>
      <label class="mixer-mini">Trim out (s)<input type="number" id="trimEnd-${index}" min="0" step="0.1" value="0" placeholder="auto"></label>
      <label class="mixer-mini">Fade in (s)<input type="number" id="fadeIn-${index}" min="0" step="0.1" value="0"></label>
      <label class="mixer-mini">Fade out (s)<input type="number" id="fadeOut-${index}" min="0" step="0.1" value="0"></label>
      <label class="mixer-mini">Speed<input type="range" id="speed-${index}" min="50" max="200" value="100"><output id="speed-${index}-out">1.0×</output></label>
    </details>

    <details class="mixer-details">
      <summary>EQ &amp; filters</summary>
      <label class="mixer-mini">Bass (dB)<input type="range" id="bass-${index}" min="-12" max="12" value="0"><output id="bass-${index}-out">0</output></label>
      <label class="mixer-mini">Mid (dB)<input type="range" id="mid-${index}" min="-12" max="12" value="0"><output id="mid-${index}-out">0</output></label>
      <label class="mixer-mini">Treble (dB)<input type="range" id="treble-${index}" min="-12" max="12" value="0"><output id="treble-${index}-out">0</output></label>
      <label class="mixer-mini">High-pass (Hz)<input type="number" id="highpass-${index}" min="0" max="500" step="10" value="0" placeholder="off"></label>
      <label class="mixer-mini">Low-pass (Hz)<input type="number" id="lowpass-${index}" min="0" max="20000" step="100" value="0" placeholder="off"></label>
    </details>

    <details class="mixer-details">
      <summary>Effects</summary>
      <label class="mixer-mini">Reverb %<input type="range" id="reverb-${index}" min="0" max="100" value="0"><output id="reverb-${index}-out">0</output></label>
      <label class="mixer-mini mixer-check"><input type="checkbox" id="compress-${index}"> Compressor</label>
      <label class="mixer-mini mixer-check"><input type="checkbox" id="invertPhase-${index}"> Invert phase</label>
    </details>

    <details class="mixer-details mixer-video-panel" id="videoPanel-${index}" hidden>
      <summary>Video</summary>
      <label class="mixer-mini">Opacity %<input type="range" id="opacity-${index}" min="0" max="100" value="100"><output id="opacity-${index}-out">100</output></label>
      <label class="mixer-mini">Layer size %<input type="range" id="size-${index}" min="10" max="100" value="33"><output id="size-${index}-out">33</output></label>
      <label class="mixer-mini">Pos X %<input type="range" id="posX-${index}" min="0" max="100" value="85"><output id="posX-${index}-out">85</output></label>
      <label class="mixer-mini">Pos Y %<input type="range" id="posY-${index}" min="0" max="100" value="85"><output id="posY-${index}-out">85</output></label>
      <label class="mixer-mini">Brightness<input type="range" id="brightness-${index}" min="-100" max="100" value="0"><output id="brightness-${index}-out">0</output></label>
      <label class="mixer-mini">Contrast<input type="range" id="contrast-${index}" min="0" max="200" value="100"><output id="contrast-${index}-out">1.0</output></label>
      <label class="mixer-mini">Saturation<input type="range" id="saturation-${index}" min="0" max="300" value="100"><output id="saturation-${index}-out">1.0</output></label>
      <label class="mixer-mini">V fade in (s)<input type="number" id="videoFadeIn-${index}" min="0" step="0.1" value="0"></label>
      <label class="mixer-mini">V fade out (s)<input type="number" id="videoFadeOut-${index}" min="0" step="0.1" value="0"></label>
      <label class="mixer-mini mixer-check"><input type="checkbox" id="hflip-${index}"> Flip horizontal</label>
      <label class="mixer-mini mixer-check"><input type="checkbox" id="vflip-${index}"> Flip vertical</label>
    </details>
  `;

  const zone = strip.querySelector('.mixer-drop-compact');
  const input = strip.querySelector('input[type="file"]');
  const muteBtn = strip.querySelector(`#mute-${index}`);
  const soloBtn = strip.querySelector(`#solo-${index}`);

  setupDropZone(zone, input);

  input.addEventListener('change', () => {
    const file = input.files[0];
    const nameEl = strip.querySelector(`#name-${index}`);
    const typeEl = strip.querySelector(`#type-${index}`);
    const videoPanel = strip.querySelector(`#videoPanel-${index}`);
    if (file) {
      zone.classList.add('has-file');
      nameEl.textContent = file.name;
      typeEl.textContent = mediaKind(file);
      tracks[index].file = file;
      videoPanel.hidden = file.type.startsWith('audio/');
      loadMediaPlayer(`track-${index}`, file, { label: `CH ${index + 1}` });
    } else {
      zone.classList.remove('has-file');
      nameEl.textContent = '';
      typeEl.textContent = '—';
      tracks[index].file = null;
      videoPanel.hidden = true;
    }
    updateSubmitState();
  });

  muteBtn.addEventListener('click', () => {
    muteBtn.classList.toggle('is-muted');
    updateSubmitState();
  });
  soloBtn.addEventListener('click', () => soloBtn.classList.toggle('is-solo'));

  bindRangeEl(strip.querySelector(`#vol-${index}`), strip.querySelector(`#vol-${index}-out`), '%');
  bindPanEl(strip.querySelector(`#pan-${index}`), strip.querySelector(`#pan-${index}-out`));
  bindRangeEl(strip.querySelector(`#bass-${index}`), strip.querySelector(`#bass-${index}-out`));
  bindRangeEl(strip.querySelector(`#mid-${index}`), strip.querySelector(`#mid-${index}-out`));
  bindRangeEl(strip.querySelector(`#treble-${index}`), strip.querySelector(`#treble-${index}-out`));
  bindRangeEl(strip.querySelector(`#reverb-${index}`), strip.querySelector(`#reverb-${index}-out`));
  bindRangeEl(strip.querySelector(`#opacity-${index}`), strip.querySelector(`#opacity-${index}-out`));
  bindRangeEl(strip.querySelector(`#size-${index}`), strip.querySelector(`#size-${index}-out`));
  bindRangeEl(strip.querySelector(`#posX-${index}`), strip.querySelector(`#posX-${index}-out`));
  bindRangeEl(strip.querySelector(`#posY-${index}`), strip.querySelector(`#posY-${index}-out`));
  bindRangeEl(strip.querySelector(`#speed-${index}`), strip.querySelector(`#speed-${index}-out`), '', (v) => `${(v / 100).toFixed(1)}×`);
  bindRangeEl(strip.querySelector(`#brightness-${index}`), strip.querySelector(`#brightness-${index}-out`));
  bindRangeEl(strip.querySelector(`#contrast-${index}`), strip.querySelector(`#contrast-${index}-out`), '', (v) => (v / 100).toFixed(1));
  bindRangeEl(strip.querySelector(`#saturation-${index}`), strip.querySelector(`#saturation-${index}-out`), '', (v) => (v / 100).toFixed(1));

  strip.querySelector('[data-remove]').addEventListener('click', () => removeTrack(index));

  return strip;
}

function setupDropZone(zone, input) {
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('dragover');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('dragover');
    if (e.dataTransfer.files.length) {
      input.files = e.dataTransfer.files;
      input.dispatchEvent(new Event('change'));
    }
  });
}

function renderMasterPanel() {
  masterPanel.innerHTML = `
    <div class="mixer-master-title">Master</div>
    <div class="mixer-fader-wrap mixer-master-fader">
      <label class="mixer-fader-label">Vol</label>
      <input type="range" class="mixer-fader" id="masterVol" min="0" max="200" value="100">
      <output id="masterVol-out">100%</output>
    </div>
    <label class="mixer-knob">
      <span>Pan</span>
      <input type="range" id="masterPan" min="-100" max="100" value="0">
      <output id="masterPan-out">C</output>
    </label>
    <label class="mixer-mini">Fade in (s)<input type="number" id="masterFadeIn" min="0" step="0.1" value="0"></label>
    <label class="mixer-mini">Fade out (s)<input type="number" id="masterFadeOut" min="0" step="0.1" value="0"></label>
    <label class="mixer-mini mixer-check"><input type="checkbox" id="masterNormalize"> Normalize (EBU R128)</label>
    <label class="mixer-mini mixer-check"><input type="checkbox" id="masterLimiter"> Limiter</label>
  `;
  bindRangeEl(masterPanel.querySelector('#masterVol'), masterPanel.querySelector('#masterVol-out'), '%');
  bindPanEl(masterPanel.querySelector('#masterPan'), masterPanel.querySelector('#masterPan-out'));
}

function renderProjectSettings() {
  projectSettings.innerHTML = `
    <label class="mixer-field">
      <span>Video layout</span>
      <select name="videoMode" id="videoMode">
        <option value="primary">Primary track (first video)</option>
        <option value="overlay">Overlay (picture-in-picture)</option>
        <option value="grid">Grid (2–4 videos)</option>
      </select>
    </label>
    <label class="mixer-field">
      <span>Duration</span>
      <select name="durationMode" id="durationMode">
        <option value="longest">Longest track</option>
        <option value="shortest">Shortest track</option>
      </select>
    </label>
    <label class="mixer-field">
      <span>Resolution</span>
      <select name="resolution" id="resolution">
        <option value="source">Match first video</option>
        <option value="720p">1280×720 (HD)</option>
        <option value="1080p">1920×1080 (Full HD)</option>
      </select>
    </label>
    <label class="mixer-field">
      <span>Frame rate</span>
      <select name="frameRate" id="frameRate">
        <option value="0">Source / auto</option>
        <option value="24">24 fps</option>
        <option value="25">25 fps</option>
        <option value="30">30 fps</option>
        <option value="60">60 fps</option>
      </select>
    </label>
  `;
}

function renderTracks() {
  tracksEl.innerHTML = '';
  tracks.forEach((_, i) => tracksEl.appendChild(createTrackStrip(i)));
  addTrackBtn.disabled = tracks.length >= MAX_TRACKS;
  updateSubmitState();
}

function addTrack() {
  if (tracks.length >= MAX_TRACKS) return;
  tracks.push({ file: null });
  renderTracks();
}

function removeTrack(index) {
  if (tracks.length <= MIN_TRACKS) return;
  tracks.splice(index, 1);
  renderTracks();
}

function updateSubmitState() {
  const withFiles = tracks.filter((t) => t.file).length;
  submitBtn.disabled = withFiles < MIN_TRACKS;
}

function readTrackConfig(index) {
  const g = (id) => document.getElementById(`${id}-${index}`);
  const muteBtn = g('mute');
  return {
    volume: (parseFloat(g('vol').value) || 100) / 100,
    pan: parseFloat(g('pan').value) || 0,
    muted: muteBtn?.classList.contains('is-muted') || false,
    solo: g('solo')?.classList.contains('is-solo') || false,
    delay: parseFloat(g('delay').value) || 0,
    trimStart: parseFloat(g('trimStart').value) || 0,
    trimEnd: parseFloat(g('trimEnd').value) || 0,
    fadeIn: parseFloat(g('fadeIn').value) || 0,
    fadeOut: parseFloat(g('fadeOut').value) || 0,
    bass: parseFloat(g('bass').value) || 0,
    mid: parseFloat(g('mid').value) || 0,
    treble: parseFloat(g('treble').value) || 0,
    highpass: parseFloat(g('highpass').value) || 0,
    lowpass: parseFloat(g('lowpass').value) || 0,
    speed: (parseFloat(g('speed').value) || 100) / 100,
    reverb: parseFloat(g('reverb').value) || 0,
    compress: g('compress')?.checked || false,
    invertPhase: g('invertPhase')?.checked || false,
    opacity: (parseFloat(g('opacity')?.value) || 100) / 100,
    size: parseFloat(g('size')?.value) || 33,
    posX: parseFloat(g('posX')?.value) || 85,
    posY: parseFloat(g('posY')?.value) || 85,
    brightness: (parseFloat(g('brightness')?.value) || 0) / 100,
    contrast: (parseFloat(g('contrast')?.value) || 100) / 100,
    saturation: (parseFloat(g('saturation')?.value) || 100) / 100,
    videoFadeIn: parseFloat(g('videoFadeIn')?.value) || 0,
    videoFadeOut: parseFloat(g('videoFadeOut')?.value) || 0,
    hflip: g('hflip')?.checked || false,
    vflip: g('vflip')?.checked || false,
  };
}

function readMasterConfig() {
  return {
    volume: (parseFloat(document.getElementById('masterVol').value) || 100) / 100,
    pan: parseFloat(document.getElementById('masterPan').value) || 0,
    normalize: document.getElementById('masterNormalize').checked,
    limiter: document.getElementById('masterLimiter').checked,
    fadeIn: parseFloat(document.getElementById('masterFadeIn').value) || 0,
    fadeOut: parseFloat(document.getElementById('masterFadeOut').value) || 0,
    frameRate: parseInt(document.getElementById('frameRate').value, 10) || 0,
  };
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearOutputPreview();
  status.className = 'status loading';
  status.innerHTML = '<span class="spinner"></span>Mixing…';
  submitBtn.disabled = true;

  const active = tracks
    .map((t, i) => ({ file: t.file, index: i }))
    .filter((t) => t.file);

  const formData = new FormData();
  active.forEach((t) => formData.append('tracks', t.file));
  formData.append('config', JSON.stringify(active.map((t) => readTrackConfig(t.index))));
  formData.append('master', JSON.stringify(readMasterConfig()));
  formData.append('videoMode', document.getElementById('videoMode').value);
  formData.append('durationMode', document.getElementById('durationMode').value);
  formData.append('resolution', document.getElementById('resolution').value);

  try {
    const res = await fetch('/api/media-mixer', { method: 'POST', body: formData });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    const blob = await res.blob();
    showOutputPreview(blob, 'mixed.mp4');
    status.className = 'status success';
    status.textContent = 'Done! Preview your mix below, then click Download.';
  } catch (err) {
    status.className = 'status error';
    status.textContent = err.message;
  } finally {
    updateSubmitState();
  }
});

addTrackBtn.addEventListener('click', addTrack);

renderMasterPanel();
renderProjectSettings();
tracks.push({ file: null }, { file: null });
renderTracks();

fetch('/api/tools')
  .then((r) => r.json())
  .then(({ tools }) => {
    const tool = tools.find((t) => t.id === 'media-mixer');
    if (tool) document.getElementById('description').textContent = tool.description;
  });
