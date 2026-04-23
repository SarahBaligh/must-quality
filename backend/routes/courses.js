const express = require("express");
const db = require("../db");
const { requireAuth, requirePermission } = require("../middleware/requireAuth");
const router = express.Router();

// GET /api/courses — Get all courses
router.get("/", requireAuth, requirePermission("courses", "view"), (req, res) => {
  const courses = db.getCourses();
  res.json({ courses });
});

// POST /api/courses — Add new course (admin/main_admin only)
router.post("/", requirePermission("courses", "create"), (req, res) => {
  const { code, name } = req.body;
  if (!code || !name)
    return res.status(400).json({ error: "يرجى إدخال كود واسم المقرر" });
  const result = db.addCourse(code.trim().toUpperCase(), name.trim());
  if (!result.success) return res.status(409).json({ error: result.error });
  res.status(201).json({ course: result.course });
});

// PUT /api/courses/:id — Edit course (admin/main_admin only)
router.put("/:id", requirePermission("courses", "update"), (req, res) => {
  const { code, name } = req.body;
  if (!code || !name)
    return res.status(400).json({ error: "يرجى إدخال كود واسم المقرر" });
  const result = db.updateCourse(
    req.params.id,
    code.trim().toUpperCase(),
    name.trim(),
  );
  if (!result.success) return res.status(409).json({ error: result.error });
  res.json({ course: result.course });
});

// DELETE /api/courses/:id — Delete course (admin/main_admin only)
router.delete("/:id", requirePermission("courses", "delete"), (req, res) => {
  const result = db.deleteCourse(req.params.id);
  if (!result.success) return res.status(404).json({ error: result.error });
  res.json({ ok: true });
});

module.exports = router;
