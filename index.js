const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { createUpload, groupFiles } = require('./lib/upload');
const { handlers, getOutputExt } = require('./lib/handlers');
const { TOOLS, CATEGORIES } = require('./lib/tools-meta');

const app = express();
const PORT = process.env.PORT || 3000;

const UPLOAD_DIR = path.join(__dirname, 'uploads');
const OUTPUT_DIR = path.join(__dirname, 'output');

for (const dir of [UPLOAD_DIR, OUTPUT_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const upload = createUpload(UPLOAD_DIR);

function cleanup(...files) {
  for (const file of files) {
    if (file) fs.unlink(file, () => {});
  }
}

function zipFiles(filePaths, zipPath) {
  return new Promise((resolve, reject) => {
    execFile('zip', ['-j', zipPath, ...filePaths], (err) => {
      if (err) reject(new Error('Failed to create zip archive.'));
      else resolve();
    });
  });
}

app.get('/favicon.ico', (_req, res) => {
  res.redirect(301, '/favicon.svg');
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/tools', (_req, res) => {
  res.json({ tools: TOOLS, categories: CATEGORIES });
});

app.post('/api/:toolId', upload.any(), async (req, res) => {
  const { toolId } = req.params;
  const handler = handlers[toolId];

  if (!handler) {
    return res.status(404).json({ error: 'Unknown tool.' });
  }

  const files = groupFiles(req.files);
  const ext = getOutputExt(toolId, req.body, files);
  const outputName = `${crypto.randomUUID()}${ext}`;
  const outputPath = path.join(OUTPUT_DIR, outputName);

  try {
    const result = await handler(files, req.body, outputPath, UPLOAD_DIR);
    let downloadPath = outputPath;
    let downloadName = result.downloadName;
    const extraCleanup = [];

    if (result.multiOutput) {
      const base = path.basename(outputPath, ext);
      const frameFiles = fs.readdirSync(OUTPUT_DIR)
        .filter((f) => f.startsWith(`${base}-`) && f.endsWith('.jpg'))
        .map((f) => path.join(OUTPUT_DIR, f));

      if (!frameFiles.length) throw new Error('No frames were extracted.');

      const zipPath = path.join(OUTPUT_DIR, `${base}.zip`);
      await zipFiles(frameFiles, zipPath);
      downloadPath = zipPath;
      extraCleanup.push(...frameFiles);
    }

    cleanup(...result.inputs);

    res.download(downloadPath, downloadName, (err) => {
      cleanup(downloadPath, ...extraCleanup);
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Failed to send file.' });
      }
    });
  } catch (err) {
    cleanup(...Object.values(files).flat().map((f) => f.path), outputPath);
    res.status(500).json({ error: err.message || 'Processing failed.' });
  }
});

app.use((err, _req, res, _next) => {
  if (err) {
    return res.status(400).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Video tools running at http://localhost:${PORT}`);
});
