import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import { ImportManager } from './import-manager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadRoot = path.join(__dirname, '../tmp/uploads');
const publicRoot = path.join(__dirname, '../public');
const sampleBackupPath = path.join(__dirname, '../sample-data/backup-jira-sample.xml');

await fs.mkdir(uploadRoot, { recursive: true });
await fs.mkdir(publicRoot, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadRoot),
  filename: (_req, file, cb) => {
    const timestamp = Date.now();
    const randomSuffix = Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    const base = path.basename(file.originalname, ext);
    cb(null, `${base}-${timestamp}-${randomSuffix}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 500 * 1024 * 1024 // 500MB default limit
  }
});

const app = express();
const importManager = new ImportManager({ uploadRoot });

const enableTestEndpoints = process.env.ENABLE_TEST_ENDPOINTS === '1';

app.use(express.json());
app.use(express.static(publicRoot));

app.get('/', (_req, res) => {
  res.sendFile(path.join(publicRoot, 'index.html'));
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.post('/api/import', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'File is required (multipart/form-data with field name "file").' });
  }

  try {
    const job = await importManager.queueImport({
      filePath: req.file.path,
      originalName: req.file.originalname,
      size: req.file.size,
      mimeType: req.file.mimetype
    });

    res.status(202).json({
      jobId: job.id,
      status: job.status,
      progress: job.progress,
      fileName: job.fileName
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to queue import.' });
  }
});

app.get('/api/import/:jobId/status', (req, res) => {
  const job = importManager.getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Import job not found.' });
  }

  res.json(importManager.serializeJob(job));
});

app.get('/api/stats', (req, res) => {
  const jobId = req.query.jobId ?? importManager.getLatestCompletedJobId();
  if (!jobId) {
    return res.status(404).json({ error: 'No completed import jobs available yet.' });
  }

  const summary = importManager.getStats(jobId);
  if (!summary) {
    return res.status(404).json({ error: 'Import job not found or not completed.' });
  }

  res.json(summary);
});

app.get('/api/search', (req, res) => {
  const jobId = req.query.jobId ?? importManager.getLatestCompletedJobId();
  if (!jobId) {
    return res.status(404).json({ error: 'No completed import jobs available yet.' });
  }

  const searchResult = importManager.search(jobId, {
    q: req.query.q ?? '',
    type: req.query.type ?? '',
    projectKey: req.query.projectKey ?? '',
    status: req.query.status ?? '',
    limit: req.query.limit ? Number.parseInt(req.query.limit, 10) : 20
  });

  if (!searchResult) {
    return res.status(404).json({ error: 'Import job not found or not completed.' });
  }

  res.json(searchResult);
});

app.get('/api/sample-backup', async (_req, res) => {
  try {
    await fs.stat(sampleBackupPath);
    res.download(sampleBackupPath, 'backup-jira-sample.xml');
  } catch (error) {
    res.status(404).json({ error: 'Sample backup not found.' });
  }
});

if (enableTestEndpoints) {
  app.post('/api/__reset', async (_req, res) => {
    importManager.reset();
    res.json({ status: 'reset' });
  });
}

const PORT = process.env.PORT ?? 3000;

app.listen(PORT, () => {
  console.log(`Jira Backup Import API listening on port ${PORT}`);
});
