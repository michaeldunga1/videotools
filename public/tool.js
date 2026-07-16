const ACCEPT = {
  video: 'video/mp4,video/webm,video/quicktime,video/x-msvideo,video/x-matroska,image/gif',
  videos: 'video/mp4,video/webm,video/quicktime,video/x-msvideo,video/x-matroska,image/gif',
  pip: 'video/mp4,video/webm,video/quicktime,video/x-msvideo,video/x-matroska,image/gif',
  insert: 'video/mp4,video/webm,video/quicktime,video/x-msvideo,video/x-matroska,image/gif',
  image: 'image/jpeg,image/png,image/webp,image/gif',
  photos: 'image/jpeg,image/png,image/webp,image/gif',
  audio: 'audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/aac',
  photo: 'image/jpeg,image/png,image/webp,image/gif',
};

const HINTS = {
  video: 'MP4, WebM, MOV, AVI, MKV',
  videos: 'Select multiple video files',
  pip: 'MP4, WebM, MOV, AVI, MKV',
  insert: 'MP4, WebM, MOV, AVI, MKV',
  image: 'JPG, PNG, WebP, GIF',
  photos: 'Select 2 to 50 images in order',
  audio: 'MP3, WAV, OGG, M4A, AAC',
  photo: 'JPG, PNG, WebP, GIF',
};

const params = new URLSearchParams(location.search);
const toolId = params.get('id');
const form = document.getElementById('form');
const status = document.getElementById('status');

let tool = null;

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

function handleMediaPreview(field, files) {
  if (!files.length) return;

  if (field.type === 'videos') {
    showMergePlaylist([...files]);
    return;
  }

  if (field.type === 'photos' && files.length) {
    showImagePreview(files[0], `${field.label} (1 of ${files.length})`);
    return;
  }

  if (field.type === 'video') {
    loadMediaPlayer(field.name, files[0], { label: field.label || 'Input video' });
    return;
  }

  if (field.type === 'pip') {
    loadMediaPlayer(field.name, files[0], { label: field.label || 'Inner video' });
    return;
  }

  if (field.type === 'insert') {
    loadMediaPlayer(field.name, files[0], { label: field.label || 'Insert video' });
    return;
  }

  if (field.type === 'audio') {
    loadMediaPlayer(field.name, files[0], { label: 'Input audio' });
    return;
  }

  if (field.type === 'image' || field.type === 'photo') {
    showImagePreview(files[0], field.label);
  }
}

function createFileField(field) {
  const zone = document.createElement('div');
  zone.className = 'drop-zone';
  zone.id = `zone-${field.name}`;

  const input = document.createElement('input');
  input.type = 'file';
  input.name = field.name;
  input.id = field.name;
  input.accept = ACCEPT[field.type] || '';
  if (field.required !== false) input.required = true;
  if (field.multiple) input.multiple = true;

  zone.innerHTML = `
    <div class="label">${field.label}</div>
    <div class="hint">${field.hint || HINTS[field.type] || ''}</div>
    <div class="filename" id="name-${field.name}"></div>
  `;
  zone.prepend(input);

  setupDropZone(zone, input);

  input.addEventListener('change', () => {
    const nameEl = document.getElementById(`name-${field.name}`);
    const files = input.files;
    if (files.length) {
      zone.classList.add('has-file');
      let label = field.multiple
        ? `${files.length} file(s) selected`
        : files[0].name;
      if (field.min != null && files.length < field.min) {
        label += ` — need at least ${field.min}`;
        zone.classList.remove('has-file');
      }
      if (field.max != null && files.length > field.max) {
        label += ` — maximum ${field.max}`;
        zone.classList.remove('has-file');
      }
      nameEl.textContent = label;
      if (zone.classList.contains('has-file')) {
        handleMediaPreview(field, files);
      }
    }
    updateSubmit();
    updateConditionalFields();
  });

  return zone;
}

function createNumberField(field) {
  const wrap = document.createElement('div');
  wrap.className = 'field-group';
  wrap.innerHTML = `<label class="field-label" for="${field.name}">${field.label}</label>`;

  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'input';
  input.name = field.name;
  input.id = field.name;
  input.value = field.default ?? '';
  if (field.min != null) input.min = field.min;
  if (field.max != null) input.max = field.max;
  if (field.step != null) input.step = field.step;

  wrap.appendChild(input);
  return wrap;
}

function createSelectField(field) {
  const wrap = document.createElement('div');
  wrap.className = 'field-group';
  wrap.innerHTML = `<label class="field-label" for="${field.name}">${field.label}</label>`;

  const select = document.createElement('select');
  select.className = 'select';
  select.name = field.name;
  select.id = field.name;

  for (const opt of field.options) {
    const option = document.createElement('option');
    option.value = opt.value;
    option.textContent = opt.label;
    if (field.default != null && String(field.default) === String(opt.value)) {
      option.selected = true;
    }
    select.appendChild(option);
  }

  wrap.appendChild(select);
  return wrap;
}

function createTextField(field) {
  const wrap = document.createElement('div');
  wrap.className = 'field-group';
  wrap.innerHTML = `<label class="field-label" for="${field.name}">${field.label}</label>`;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'input';
  input.name = field.name;
  input.id = field.name;
  input.value = field.default ?? '';
  if (field.placeholder) input.placeholder = field.placeholder;
  input.required = true;

  wrap.appendChild(input);
  return wrap;
}

function updateConditionalFields() {
  if (!tool) return;

  for (const field of tool.fields) {
    if (!field.showWhen) continue;
    const el = document.getElementById(field.name)?.closest('.field-group');
    if (!el) continue;

    let visible = true;
    if (field.showWhen.mode) {
      const mode = document.getElementById('mode')?.value;
      visible = visible && field.showWhen.mode.includes(mode);
    }
    if (field.showWhen.videos != null) {
      const count = document.getElementById('videos')?.files?.length || 0;
      visible = visible && count === field.showWhen.videos;
    }
    if (field.showWhen.box) {
      const box = document.getElementById('box')?.value;
      visible = visible && field.showWhen.box.includes(box);
    }
    if (field.showWhen.shadow) {
      const shadow = document.getElementById('shadow')?.value;
      visible = visible && field.showWhen.shadow.includes(shadow);
    }
    el.style.display = visible ? '' : 'none';
  }
}

function setupConditionalFields() {
  if (!tool?.fields?.some((f) => f.showWhen)) return;

  for (const field of tool.fields) {
    if (field.showWhen?.mode) {
      document.getElementById('mode')?.addEventListener('change', updateConditionalFields);
    }
    if (field.showWhen?.videos != null) {
      document.getElementById('videos')?.addEventListener('change', updateConditionalFields);
    }
    if (field.showWhen?.box) {
      document.getElementById('box')?.addEventListener('change', updateConditionalFields);
    }
    if (field.showWhen?.shadow) {
      document.getElementById('shadow')?.addEventListener('change', updateConditionalFields);
    }
  }
  updateConditionalFields();
}

function updateSubmit() {
  const btn = document.getElementById('submitBtn');
  if (!btn || !tool) return;

  const fileFields = tool.fields.filter((f) => ACCEPT[f.type]);
  const ready = fileFields.every((f) => {
    const input = document.getElementById(f.name);
    if (!input) return false;
    if (!input.files.length) return f.required === false;
    if (f.min != null && input.files.length < f.min) return false;
    if (f.max != null && input.files.length > f.max) return false;
    return true;
  });
  btn.disabled = !ready;
}

function buildForm() {
  document.getElementById('title').textContent = tool.title;
  document.getElementById('description').textContent = tool.description;
  document.title = tool.title;

  for (const field of tool.fields) {
    if (ACCEPT[field.type]) {
      form.appendChild(createFileField(field));
    } else if (field.type === 'number') {
      form.appendChild(createNumberField(field));
    } else if (field.type === 'select') {
      form.appendChild(createSelectField(field));
    } else if (field.type === 'text') {
      form.appendChild(createTextField(field));
    }
  }

  const btn = document.createElement('button');
  btn.type = 'submit';
  btn.id = 'submitBtn';
  btn.textContent = tool.button;
  btn.disabled = true;
  form.appendChild(btn);
  setupConditionalFields();
}

async function init() {
  if (!toolId) {
    document.getElementById('title').textContent = 'Tool not found';
    return;
  }

  const res = await fetch('/api/tools');
  const data = await res.json();
  tool = data.tools.find((t) => t.id === toolId);

  if (!tool) {
    document.getElementById('title').textContent = 'Tool not found';
    return;
  }

  if (tool.page) {
    location.href = tool.page;
    return;
  }

  buildForm();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearOutputPreview();
  status.className = 'status loading';
  status.innerHTML = '<span class="spinner"></span>Processing…';
  document.getElementById('submitBtn').disabled = true;

  const formData = new FormData(form);

  try {
    const res = await fetch(`/api/${tool.id}`, { method: 'POST', body: formData });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Request failed (${res.status})`);
    }

    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/);
    const filename = match?.[1] || 'output';

    showOutputPreview(blob, filename);

    status.className = 'status success';
    status.textContent = 'Done! Preview your result below, then click Download.';
  } catch (err) {
    status.className = 'status error';
    status.textContent = err.message;
  } finally {
    updateSubmit();
  }
});

init();
