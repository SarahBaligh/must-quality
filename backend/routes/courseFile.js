const express = require('express');
const db = require('../db');
const { requireAuth, requirePermission } = require('../middleware/requireAuth');
const { requireCourseReportAccess, requireCourseCodeScope } = require('../middleware/reportAccess');
const { canAccessCourseCode } = require('../rbac');
const router = express.Router();

function parseData(raw) {
  try {
    return JSON.parse(raw);
  } catch (_) {
    return {};
  }
}

function canDeleteCourseReport(req, row) {
  const u = req.session.user;
  if (!u) return false;
  if (u.permissions?.courseReports?.delete === true) return true;
  return row.user_id === u.id;
}

// GET /api/course-file  — list all (viewer access depends on permissions)
router.get('/', requireAuth, requireCourseReportAccess, (req, res) => {
  const rows = db.prepare(
    'SELECT * FROM course_file_reports ORDER BY created_at DESC'
  ).all();
  res.json(
    rows
      .filter((r) => canAccessCourseCode(req.session.user, r.course_code))
      .map((r) => {
        const d = parseData(r.data);
        return { ...d, id: r.id, userId: r.user_id };
      }),
  );
});

// GET /api/course-file/:id
router.get('/:id', requireAuth, requireCourseReportAccess, (req, res) => {
  const row = db.prepare('SELECT * FROM course_file_reports WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'التقرير غير موجود' });
  if (!canAccessCourseCode(req.session.user, row.course_code)) {
    return res.status(403).json({ error: 'لا تملك صلاحية الوصول لهذا المقرر' });
  }
  const d = parseData(row.data);
  res.json({ ...d, id: row.id, userId: row.user_id });
});

// POST /api/course-file  — create (admin only)
router.post(
  '/',
  requirePermission('courseReports', 'create'),
  requireCourseCodeScope,
  (req, res) => {
    const { course_code, course_name, data } = req.body;
    if (!course_code || !course_name || !data)
      return res.status(400).json({ error: 'بيانات ناقصة' });

    const result = db.prepare(
      'INSERT INTO course_file_reports (user_id, course_code, course_name, data) VALUES (?, ?, ?, ?)'
    ).run(req.session.user.id, course_code, course_name, JSON.stringify(data));

    res.status(201).json({ id: result.lastInsertRowid });
  },
);

// PUT /api/course-file/:id  — update (admin only)
router.put('/:id', requirePermission('courseReports', 'update'), (req, res) => {
  const { course_code, course_name, data } = req.body;
  const existing = db
    .prepare('SELECT id, course_code FROM course_file_reports WHERE id = ?')
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ error: 'التقرير غير موجود' });
  if (!canAccessCourseCode(req.session.user, existing.course_code || course_code)) {
    return res.status(403).json({ error: 'لا تملك صلاحية تعديل هذا التقرير' });
  }
  if (!canAccessCourseCode(req.session.user, course_code)) {
    return res.status(403).json({ error: 'لا تملك صلاحية الإسناد لهذا المقرر' });
  }

  db.prepare(
    "UPDATE course_file_reports SET course_code=?, course_name=?, data=?, updated_at=datetime('now') WHERE id=?"
  ).run(course_code, course_name, JSON.stringify(data), req.params.id);

  res.json({ ok: true });
});

// DELETE /api/course-file/:id  — owner or admin
router.delete('/:id', requireAuth, requireCourseReportAccess, (req, res) => {
  const row = db.prepare('SELECT * FROM course_file_reports WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'التقرير غير موجود' });
  if (!canAccessCourseCode(req.session.user, row.course_code)) {
    return res.status(403).json({ error: 'لا تملك صلاحية الوصول لهذا المقرر' });
  }
  if (!canDeleteCourseReport(req, row))
    return res.status(403).json({ error: 'غير مصرح بحذف هذا التقرير' });
  const result = db.prepare('DELETE FROM course_file_reports WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'التقرير غير موجود' });
  res.json({ ok: true });
});

module.exports = router;
