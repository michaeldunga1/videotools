const multer = require('multer');
const path = require('path');
const crypto = require('crypto');

const VIDEO_MIMES = [
  'video/mp4', 'video/webm', 'video/quicktime',
  'video/x-msvideo', 'video/x-matroska', 'image/gif',
];

const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const AUDIO_MIMES = [
  'audio/mpeg', 'audio/wav', 'audio/ogg',
  'audio/mp4', 'audio/x-m4a', 'audio/aac',
];

const FIELD_TYPES = {
  video: VIDEO_MIMES,
  videos: VIDEO_MIMES,
  pip: VIDEO_MIMES,
  insert: VIDEO_MIMES,
  image: IMAGE_MIMES,
  photos: IMAGE_MIMES,
  audio: AUDIO_MIMES,
  photo: IMAGE_MIMES,
  tracks: [...VIDEO_MIMES, ...AUDIO_MIMES],
};

function createStorage(uploadDir) {
  return multer.diskStorage({
    destination: uploadDir,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname);
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  });
}

function createUpload(uploadDir, maxSize = 200 * 1024 * 1024) {
  return multer({
    storage: createStorage(uploadDir),
    limits: { fileSize: maxSize },
    fileFilter: (_req, file, cb) => {
      const allowed = FIELD_TYPES[file.fieldname];
      if (allowed && allowed.includes(file.mimetype)) return cb(null, true);
      cb(new Error(`Invalid file type for ${file.fieldname}: ${file.mimetype}`));
    },
  });
}

function groupFiles(files = []) {
  const grouped = {};
  for (const file of files) {
    if (!grouped[file.fieldname]) grouped[file.fieldname] = [];
    grouped[file.fieldname].push(file);
  }
  return grouped;
}

module.exports = {
  VIDEO_MIMES,
  IMAGE_MIMES,
  AUDIO_MIMES,
  createUpload,
  groupFiles,
};
