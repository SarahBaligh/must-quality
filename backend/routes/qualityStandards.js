const express = require('express');
const db = require('../db');
const { requireAuth, requirePermission } = require('../middleware/requireAuth');
const { requireQualityReportAccess } = require('../middleware/reportAccess');
const router = express.Router();

function parseData(raw) {
  try {
    return JSON.parse(raw);
  } catch (_) {
    return {};
  }
}

function canDeleteQSReport(req, row) {
  const u = req.session.user;
  if (!u) return false;
  if (u.permissions?.qualityReports?.delete === true) return true;
  return row.user_id === u.id;
}

// GET /api/quality-standards  — list all (viewer access depends on permissions)
router.get('/', requireAuth, requireQualityReportAccess, (req, res) => {
  const rows = db.prepare(
    'SELECT * FROM quality_standards_reports ORDER BY created_at DESC'
  ).all();
  res.json(
    rows.map((r) => {
      const parsed = parseData(r.data);
      return { ...parsed, id: r.id, type: r.type, userId: r.user_id };
    }),
  );
});

// GET /api/quality-standards/:id
router.get('/:id', requireAuth, requireQualityReportAccess, (req, res) => {
  const row = db.prepare('SELECT * FROM quality_standards_reports WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'التقرير غير موجود' });
  const parsed = parseData(row.data);
  res.json({ ...parsed, id: row.id, type: row.type, userId: row.user_id });
});

// POST /api/quality-standards  — create (admin only)
router.post('/', requirePermission('qualityReports', 'create'), (req, res) => {
  const { type, data } = req.body;
  if (!type || !data)
    return res.status(400).json({ error: 'بيانات ناقصة' });

  const result = db.prepare(
    'INSERT INTO quality_standards_reports (user_id, type, data) VALUES (?, ?, ?)'
  ).run(req.session.user.id, type, JSON.stringify(data));

  res.status(201).json({ id: result.lastInsertRowid });
});

// PUT /api/quality-standards/:id  — update (admin only)
router.put('/:id', requirePermission('qualityReports', 'update'), (req, res) => {
  const { type, data } = req.body;
  if (!db.prepare('SELECT id FROM quality_standards_reports WHERE id = ?').get(req.params.id))
    return res.status(404).json({ error: 'التقرير غير موجود' });

  db.prepare(
    "UPDATE quality_standards_reports SET type=?, data=?, updated_at=datetime('now') WHERE id=?"
  ).run(type, JSON.stringify(data), req.params.id);

  res.json({ ok: true });
});

// DELETE /api/quality-standards/:id  — owner or admin
router.delete('/:id', requireAuth, requireQualityReportAccess, (req, res) => {
  const row = db.prepare('SELECT * FROM quality_standards_reports WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'التقرير غير موجود' });
  if (!canDeleteQSReport(req, row))
    return res.status(403).json({ error: 'غير مصرح بحذف هذا التقرير' });
  const result = db.prepare('DELETE FROM quality_standards_reports WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'التقرير غير موجود' });
  res.json({ ok: true });
});

module.exports = router;
