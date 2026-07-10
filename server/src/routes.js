import { Router } from 'express';
import {
  getStatus, getQr, getGroups, setTargetGroup, logout, reprocessAll, getDebug, llmInfo, getProcessingStats,
} from './whatsapp.js';
import {
  getDrives, getDrive, updateDrive, counts, setApplied,
} from './db.js';

const router = Router();

// ---- WhatsApp connection ----------------------------------------------

router.get('/status', (req, res) => {
  res.json({ ...getStatus(), counts: counts(), llm: llmInfo() });
});

router.get('/qr', (req, res) => {
  const qr = getQr();
  if (!qr) return res.status(404).json({ error: 'No QR available', state: getStatus().state });
  res.json({ qr });
});

router.get('/debug', (req, res) => {
  res.json({ ...getDebug(), processing: getProcessingStats() });
});

router.get('/groups', async (req, res) => {
  try {
    res.json(await getGroups());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/group', (req, res) => {
  const { id, name } = req.body || {};
  if (!id) return res.status(400).json({ error: 'id is required' });
  res.json(setTargetGroup(id, name));
});

router.post('/logout', async (req, res) => {
  await logout();
  res.json(getStatus());
});

router.post('/reprocess', (req, res) => {
  res.json(reprocessAll());
});

// ---- Drives ------------------------------------------------------------

router.get('/drives', (req, res) => {
  const { search, mode, sort, includeDismissed } = req.query;
  res.json(
    getDrives({
      search,
      mode,
      sort,
      includeDismissed: includeDismissed === 'true',
    })
  );
});

router.get('/drives/:id', (req, res) => {
  const drive = getDrive(Number(req.params.id));
  if (!drive) return res.status(404).json({ error: 'Not found' });
  res.json(drive);
});

router.patch('/drives/:id', (req, res) => {
  const drive = getDrive(Number(req.params.id));
  if (!drive) return res.status(404).json({ error: 'Not found' });
  res.json(updateDrive(Number(req.params.id), req.body || {}));
});

router.post('/drives/:id/applied', (req, res) => {
  const drive = getDrive(Number(req.params.id));
  if (!drive) return res.status(404).json({ error: 'Not found' });
  res.json(setApplied(Number(req.params.id), !!req.body?.applied));
});

router.post('/drives/:id/dismiss', (req, res) => {
  const drive = getDrive(Number(req.params.id));
  if (!drive) return res.status(404).json({ error: 'Not found' });
  res.json(updateDrive(Number(req.params.id), { dismissed: 1 }));
});

export default router;
