class MediaPlayer {
  constructor(container, { type = 'video', label = 'Preview' } = {}) {
    this.type = type;
    this.label = label;
    this.objectUrl = null;
    this.container = container;

    this.root = document.createElement('div');
    this.root.className = `media-player media-player--${type}`;
    this.root.innerHTML = `
      <div class="media-player-header">
        <span class="media-player-label">${label}</span>
        <span class="media-player-filename"></span>
      </div>
      <div class="media-player-viewport">
        <video class="media-element" playsinline></video>
        <audio class="media-element"></audio>
        <div class="media-player-audio-visual" hidden>
          <div class="audio-visual-icon">♪</div>
          <div class="audio-visual-bars">
            <span></span><span></span><span></span><span></span><span></span>
          </div>
        </div>
      </div>
      <div class="media-player-controls">
        <button type="button" class="mp-btn mp-play" title="Play/Pause">▶</button>
        <button type="button" class="mp-btn mp-skip-back" title="Back 10s">⏪</button>
        <button type="button" class="mp-btn mp-skip-fwd" title="Forward 10s">⏩</button>
        <span class="mp-time"><span class="mp-current">0:00</span> / <span class="mp-duration">0:00</span></span>
        <input type="range" class="mp-seek" min="0" max="1000" value="0" step="1">
        <div class="mp-volume-wrap">
          <button type="button" class="mp-btn mp-mute" title="Mute">🔊</button>
          <input type="range" class="mp-volume" min="0" max="100" value="100">
        </div>
        <select class="mp-speed" title="Playback speed">
          <option value="0.25">0.25×</option>
          <option value="0.5">0.5×</option>
          <option value="0.75">0.75×</option>
          <option value="1" selected>1×</option>
          <option value="1.25">1.25×</option>
          <option value="1.5">1.5×</option>
          <option value="2">2×</option>
        </select>
        <button type="button" class="mp-btn mp-loop" title="Loop">🔁</button>
        <button type="button" class="mp-btn mp-fullscreen" title="Fullscreen">⛶</button>
      </div>
    `;

    container.appendChild(this.root);

    this.video = this.root.querySelector('video.media-element');
    this.audio = this.root.querySelector('audio.media-element');
    this.media = type === 'audio' ? this.audio : this.video;
    this.other = type === 'audio' ? this.video : this.audio;
    this.other.style.display = 'none';

    this.viewport = this.root.querySelector('.media-player-viewport');
    this.audioVisual = this.root.querySelector('.media-player-audio-visual');
    this.filenameEl = this.root.querySelector('.media-player-filename');
    this.playBtn = this.root.querySelector('.mp-play');
    this.seekBar = this.root.querySelector('.mp-seek');
    this.volumeBar = this.root.querySelector('.mp-volume');
    this.muteBtn = this.root.querySelector('.mp-mute');
    this.speedSelect = this.root.querySelector('.mp-speed');
    this.loopBtn = this.root.querySelector('.mp-loop');
    this.fullscreenBtn = this.root.querySelector('.mp-fullscreen');
    this.currentEl = this.root.querySelector('.mp-current');
    this.durationEl = this.root.querySelector('.mp-duration');

    if (type === 'audio') {
      this.video.style.display = 'none';
      this.audioVisual.hidden = false;
      this.fullscreenBtn.style.display = 'none';
    } else {
      this.audio.style.display = 'none';
    }

    this.bindEvents();
    this.root.hidden = true;
  }

  bindEvents() {
    this.playBtn.addEventListener('click', () => this.togglePlay());
    this.root.querySelector('.mp-skip-back').addEventListener('click', () => this.skip(-10));
    this.root.querySelector('.mp-skip-fwd').addEventListener('click', () => this.skip(10));
    this.muteBtn.addEventListener('click', () => this.toggleMute());
    this.loopBtn.addEventListener('click', () => this.toggleLoop());
    this.fullscreenBtn.addEventListener('click', () => this.toggleFullscreen());

    this.seekBar.addEventListener('input', () => {
      if (!this.media.duration) return;
      this.media.currentTime = (this.seekBar.value / 1000) * this.media.duration;
    });

    this.volumeBar.addEventListener('input', () => {
      this.media.volume = this.volumeBar.value / 100;
      this.media.muted = false;
      this.updateMuteIcon();
    });

    this.speedSelect.addEventListener('change', () => {
      this.media.playbackRate = parseFloat(this.speedSelect.value);
    });

    this.media.addEventListener('timeupdate', () => this.updateProgress());
    this.media.addEventListener('loadedmetadata', () => this.updateProgress());
    this.media.addEventListener('play', () => { this.playBtn.textContent = '⏸'; this.root.classList.add('is-playing'); });
    this.media.addEventListener('pause', () => { this.playBtn.textContent = '▶'; this.root.classList.remove('is-playing'); });
    this.media.addEventListener('ended', () => { this.playBtn.textContent = '▶'; this.root.classList.remove('is-playing'); });

    this.viewport.addEventListener('click', () => this.togglePlay());
  }

  load(source, filename = '') {
    this.clearUrl();
    if (source instanceof File || source instanceof Blob) {
      this.objectUrl = URL.createObjectURL(source);
      this.media.src = this.objectUrl;
    } else {
      this.media.src = source;
    }
    this.filenameEl.textContent = filename;
    this.root.hidden = false;
    this.media.load();
  }

  clearUrl() {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  togglePlay() {
    if (this.media.paused) this.media.play();
    else this.media.pause();
  }

  skip(seconds) {
    this.media.currentTime = Math.max(0, Math.min(this.media.duration || 0, this.media.currentTime + seconds));
  }

  toggleMute() {
    this.media.muted = !this.media.muted;
    this.updateMuteIcon();
  }

  toggleLoop() {
    this.media.loop = !this.media.loop;
    this.loopBtn.classList.toggle('is-active', this.media.loop);
  }

  toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else this.viewport.requestFullscreen?.();
  }

  updateMuteIcon() {
    const muted = this.media.muted || this.media.volume === 0;
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
  }

  updateProgress() {
    const { currentTime, duration } = this.media;
    this.currentEl.textContent = formatTime(currentTime);
    this.durationEl.textContent = formatTime(duration || 0);
    if (duration) this.seekBar.value = Math.round((currentTime / duration) * 1000);
  }

  destroy() {
    this.media.pause();
    this.clearUrl();
    this.root.remove();
  }
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function getMediaContainer() {
  let el = document.getElementById('media-players');
  if (!el) {
    el = document.createElement('div');
    el.id = 'media-players';
    el.className = 'media-players';
    const form = document.getElementById('form');
    form.parentNode.insertBefore(el, form);
  }
  return el;
}

const playerRegistry = new Map();
let pendingOutput = null;

function clearOutputPreview() {
  if (playerRegistry.has('output')) {
    playerRegistry.get('output').destroy();
    playerRegistry.delete('output');
  }
  const notice = document.getElementById('output-notice');
  if (notice) notice.remove();
  const imageWrap = document.getElementById('image-preview-wrap');
  if (imageWrap?.querySelector('.media-player-label')?.textContent === 'Output') {
    imageWrap.remove();
  }
  pendingOutput = null;
  const actions = document.getElementById('output-actions');
  if (actions) actions.hidden = true;
}

function showOutputDownloadBar(filename) {
  let bar = document.getElementById('output-actions');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'output-actions';
    bar.className = 'output-actions';
    getMediaContainer().appendChild(bar);
  }

  bar.innerHTML = `
    <p class="output-ready-text">Preview your result above. Download when you're ready.</p>
    <button type="button" class="output-download-btn">Download ${filename}</button>
  `;
  bar.querySelector('.output-download-btn').addEventListener('click', downloadPendingOutput);
  bar.hidden = false;
}

function downloadPendingOutput() {
  if (!pendingOutput) return;
  const { blob, filename } = pendingOutput;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function getOrCreatePlayer(id, options) {
  if (playerRegistry.has(id)) return playerRegistry.get(id);
  const player = new MediaPlayer(getMediaContainer(), options);
  playerRegistry.set(id, player);
  return player;
}

function loadMediaPlayer(id, file, options = {}) {
  const type = file.type.startsWith('audio/') ? 'audio' : 'video';
  const player = getOrCreatePlayer(id, { type, label: options.label || (type === 'audio' ? 'Audio' : 'Video') });
  player.load(file, file.name);
  player.root.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  return player;
}

function showImagePreview(source, label = 'Image', filename = '') {
  let wrap = document.getElementById('image-preview-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'image-preview-wrap';
    wrap.className = 'image-preview-wrap';
    wrap.innerHTML = `
      <div class="media-player-header">
        <span class="media-player-label"></span>
        <span class="image-preview-filename"></span>
      </div>
      <img class="image-preview" alt="Preview">
    `;
    getMediaContainer().appendChild(wrap);
  }
  wrap.querySelector('.media-player-label').textContent = label;
  wrap.querySelector('.image-preview-filename').textContent = filename || (source.name || '');
  const url = source instanceof File || source instanceof Blob ? URL.createObjectURL(source) : source;
  wrap.querySelector('.image-preview').src = url;
  wrap.hidden = false;
}

function showOutputNotice(message, filename = '') {
  const id = 'output-notice';
  let wrap = document.getElementById(id);
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = id;
    wrap.className = 'output-notice';
    getMediaContainer().appendChild(wrap);
  }
  wrap.innerHTML = `
    <div class="media-player-header">
      <span class="media-player-label">Output preview</span>
      <span class="image-preview-filename">${filename}</span>
    </div>
    <p class="output-notice-text">${message}</p>
  `;
  wrap.hidden = false;
}

function showOutputPreview(blob, filename) {
  clearOutputPreview();
  pendingOutput = { blob, filename };

  const isAudio = blob.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg)$/i.test(filename);
  const isImage = blob.type.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp)$/i.test(filename);
  const isZip = blob.type.includes('zip') || filename.endsWith('.zip');

  if (isZip) {
    showOutputNotice(
      'Frame previews are not shown inline. Download the ZIP to extract individual JPEG frames.',
      filename,
    );
  } else if (isImage) {
    showImagePreview(blob, 'Output preview', filename);
  } else {
    const player = new MediaPlayer(getMediaContainer(), {
      type: isAudio ? 'audio' : 'video',
      label: 'Output preview',
    });
    playerRegistry.set('output', player);
    player.load(blob, filename);
  }

  showOutputDownloadBar(filename);

  const actions = document.getElementById('output-actions');
  actions?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function showMergePlaylist(files) {
  let wrap = document.getElementById('merge-playlist');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'merge-playlist';
    wrap.className = 'merge-playlist';
    getMediaContainer().appendChild(wrap);
  }

  wrap.innerHTML = `<div class="media-player-header"><span class="media-player-label">Playlist</span><span>${files.length} videos</span></div>`;
  const list = document.createElement('div');
  list.className = 'merge-playlist-items';

  files.forEach((file, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'merge-playlist-item';
    btn.textContent = `${i + 1}. ${file.name}`;
    btn.addEventListener('click', () => loadMediaPlayer('video', file, { label: `Video ${i + 1} of ${files.length}` }));
    list.appendChild(btn);
  });

  wrap.appendChild(list);
  wrap.hidden = false;
  loadMediaPlayer('video', files[0], { label: `Video 1 of ${files.length}` });
}

window.MediaPlayer = MediaPlayer;
window.loadMediaPlayer = loadMediaPlayer;
window.showOutputPreview = showOutputPreview;
window.showImagePreview = showImagePreview;
window.showMergePlaylist = showMergePlaylist;
window.downloadPendingOutput = downloadPendingOutput;
window.clearOutputPreview = clearOutputPreview;
