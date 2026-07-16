const form = document.getElementById('form');
const audioInput = document.getElementById('audio');
const photosInput = document.getElementById('photos');
const audioZone = document.getElementById('audioZone');
const photosZone = document.getElementById('photosZone');
const audioName = document.getElementById('audioName');
const photosName = document.getElementById('photosName');
const pairsSection = document.getElementById('pairsSection');
const pairsList = document.getElementById('pairsList');
const pairsSub = document.getElementById('pairsSub');
const audioDurLabel = document.getElementById('audioDurLabel');
const timestampMode = document.getElementById('timestampMode');
const modeHint = document.getElementById('modeHint');
const submitBtn = document.getElementById('submitBtn');
const status = document.getElementById('status');

let audioDuration = null;
let photoFiles = [];

const MODE_HINTS = {
  begin: 'Each timestamp is when that image starts. Use ascending times (e.g. 0:00, 1:30, 3:00). The last image runs until the audio ends.',
  end: 'Each timestamp is when that image ends. The first image starts at 0:00. Times must strictly increase.',
};

/** @param {string|number} raw */
function parseTimeToSeconds(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  const s = String(raw).trim();
  if (!s) return NaN;
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  const parts = s.split(':');
  if (parts.length === 2) {
    const minutes = parseFloat(parts[0]);
    const seconds = parseFloat(parts[1]);
    if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || minutes < 0 || seconds < 0) return NaN;
    return minutes * 60 + seconds;
  }
  if (parts.length === 3) {
    const hours = parseFloat(parts[0]);
    const minutes = parseFloat(parts[1]);
    const seconds = parseFloat(parts[2]);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) return NaN;
    if (hours < 0 || minutes < 0 || seconds < 0) return NaN;
    return hours * 3600 + minutes * 60 + seconds;
  }
  return NaN;
}

function formatSecPart(seconds) {
  const rounded = Math.round(seconds * 100) / 100;
  if (Number.isInteger(rounded)) return String(Math.floor(rounded)).padStart(2, '0');
  const text = rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return rounded < 10 ? text.padStart(4, '0') : text;
}

function formatSecondsToTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${formatSecPart(s)}`;
  return `${m}:${formatSecPart(s)}`;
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

function getAudioDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.src = url;
    audio.addEventListener('loadedmetadata', () => {
      URL.revokeObjectURL(url);
      resolve(audio.duration);
    });
    audio.addEventListener('error', () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read audio duration.'));
    });
  });
}

function renderPairs() {
  pairsList.innerHTML = '';
  if (!photoFiles.length) {
    pairsSection.hidden = true;
    return;
  }

  pairsSection.hidden = false;
  pairsSub.textContent = `${photoFiles.length} image(s) — enter ${photoFiles.length} timestamp(s) as M:SS or H:MM:SS (e.g. 0:00, 1:30, 1:02:15).`;

  photoFiles.forEach((file, i) => {
    const row = document.createElement('div');
    row.className = 'ts-pair-row';
    row.innerHTML = `
      <div class="ts-pair-image">
        <img src="" alt="" class="ts-pair-thumb" id="thumb-${i}">
        <span class="ts-pair-name">${file.name}</span>
      </div>
      <label class="ts-pair-time">
        <span>Timestamp</span>
        <input type="text" class="input ts-time-input" id="ts-${i}" required placeholder="M:SS" pattern="[0-9:.]+" spellcheck="false" inputmode="numeric">
      </label>
    `;
    pairsList.appendChild(row);
    row.querySelector(`#thumb-${i}`).src = URL.createObjectURL(file);
  });

  if (audioDuration != null) {
    audioDurLabel.hidden = false;
    audioDurLabel.textContent = `Audio duration: ${formatSecondsToTime(audioDuration)} — all timestamps must be before this.`;
  }
}

function readTimestampValues() {
  return photoFiles.map((_, i) => document.getElementById(`ts-${i}`).value.trim());
}

function readTimestampsSeconds() {
  return readTimestampValues().map((v) => parseTimeToSeconds(v));
}

function validateClientSide() {
  if (!audioInput.files.length || !photoFiles.length) return false;
  if (photoFiles.length > 50) return false;

  const values = readTimestampValues();
  if (values.some((v) => !v)) return false;

  const times = readTimestampsSeconds();
  if (times.some((t) => !Number.isFinite(t) || t < 0)) return false;
  if (audioDuration != null && times.some((t) => t >= audioDuration)) return false;

  const seen = new Set();
  for (const t of times) {
    if (seen.has(t)) return false;
    seen.add(t);
  }

  const mode = timestampMode.value;
  if (mode === 'end' && times[0] <= 0) return false;
  for (let i = 0; i < times.length - 1; i++) {
    if (times[i] >= times[i + 1]) return false;
  }

  return true;
}

function updateSubmitState() {
  submitBtn.disabled = !validateClientSide();
}

function markInvalidInputs() {
  const times = readTimestampsSeconds();
  photoFiles.forEach((_, i) => {
    const input = document.getElementById(`ts-${i}`);
    const t = times[i];
    const invalid = !input.value.trim() || !Number.isFinite(t) || t < 0
      || (audioDuration != null && t >= audioDuration);
    input.classList.toggle('ts-input-invalid', invalid);
  });
}

setupDropZone(audioZone, audioInput);
setupDropZone(photosZone, photosInput);

audioInput.addEventListener('change', async () => {
  const file = audioInput.files[0];
  if (file) {
    audioZone.classList.add('has-file');
    audioName.textContent = file.name;
    loadMediaPlayer('audio', file, { label: 'Audio track' });
    try {
      audioDuration = await getAudioDuration(file);
      renderPairs();
    } catch {
      audioDuration = null;
    }
  } else {
    audioZone.classList.remove('has-file');
    audioName.textContent = '';
    audioDuration = null;
  }
  updateSubmitState();
});

photosInput.addEventListener('change', () => {
  photoFiles = photosInput.files.length ? [...photosInput.files] : [];
  if (photoFiles.length) {
    photosZone.classList.add('has-file');
    photosName.textContent = `${photoFiles.length} image(s) selected`;
    if (photoFiles[0]) showImagePreview(photoFiles[0], `Image 1 of ${photoFiles.length}`);
  } else {
    photosZone.classList.remove('has-file');
    photosName.textContent = '';
  }
  renderPairs();
  updateSubmitState();
});

pairsList.addEventListener('input', () => {
  markInvalidInputs();
  updateSubmitState();
});
timestampMode.addEventListener('change', () => {
  modeHint.textContent = MODE_HINTS[timestampMode.value] || '';
  updateSubmitState();
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!validateClientSide()) return;

  clearOutputPreview();
  status.className = 'status loading';
  status.innerHTML = '<span class="spinner"></span>Creating video…';
  submitBtn.disabled = true;

  const formData = new FormData();
  formData.append('audio', audioInput.files[0]);
  photoFiles.forEach((f) => formData.append('photos', f));
  formData.append('timestamps', JSON.stringify(readTimestampValues()));
  formData.append('timestampMode', timestampMode.value);
  formData.append('resolution', document.getElementById('resolution').value);
  formData.append('transition', document.getElementById('transition').value);
  formData.append('transitionDuration', document.getElementById('transitionDuration').value);

  try {
    const res = await fetch('/api/timestamp-video', { method: 'POST', body: formData });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    const blob = await res.blob();
    showOutputPreview(blob, 'timestamp-video.mp4');
    status.className = 'status success';
    status.textContent = 'Done! Preview your video below, then click Download.';
  } catch (err) {
    status.className = 'status error';
    status.textContent = err.message;
  } finally {
    updateSubmitState();
  }
});

modeHint.textContent = MODE_HINTS.begin;

fetch('/api/tools')
  .then((r) => r.json())
  .then(({ tools }) => {
    const tool = tools.find((t) => t.id === 'timestamp-video');
    if (tool) document.getElementById('description').textContent = tool.description;
  });
