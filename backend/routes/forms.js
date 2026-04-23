const express = require("express");
const path = require("path");
const db = require("../db");
const multer = require("multer");
const { requireAuth, requirePermission } = require("../middleware/requireAuth");
const router = express.Router();

// إعداد مجلد رفع الملفات
const uploadDir = path.join(__dirname, "../data/forms");
if (!require("fs").existsSync(uploadDir))
  require("fs").mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const base = path.basename(file.originalname, ext);
    cb(null, base + "_" + Date.now() + ext);
  },
});
const upload = multer({ storage });

// GET /api/forms — Get all forms
router.get("/", requireAuth, requirePermission("forms", "view"), (req, res) => {
  const forms = db.getForms();
  res.json({ forms });
});

// POST /api/forms — Add new form (admin only)
router.post("/", requirePermission("forms", "upload"), (req, res) => {
  const { name, filePath } = req.body;
  if (!name || !filePath)
    return res
      .status(400)
      .json({ error: "يرجى إدخال اسم النموذج ومسار الملف" });
  const result = db.addForm(name, filePath);
  res
    .status(201)
    .json({ form: result.form, message: "تم إضافة النموذج بنجاح" });
});

// DELETE /api/forms/:id — Delete form (admin only)
router.delete("/:id", requirePermission("forms", "delete"), (req, res) => {
  const { id } = req.params;
  const result = db.deleteForm(id);
  if (!result.success) return res.status(400).json({ error: result.error });
  res.json({ message: "تم حذف النموذج بنجاح" });
});

// POST /api/forms/upload — Upload PDF/Word form (admin only)
router.post(
  "/upload",
  requirePermission("forms", "upload"),
  upload.single("file"),
  (req, res) => {
    if (!req.file) return res.status(400).json({ error: "يرجى اختيار ملف" });
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: "يرجى إدخال اسم النموذج" });
    const filePath = req.file.path;
    const sizeKB = Math.round((req.file.size / 1024) * 100) / 100;
    const result = db.addForm(name, filePath);
    // أضف الحجم للعرض
    result.form.sizeKB = sizeKB;
    res.status(201).json({ form: result.form, message: "تم رفع النموذج بنجاح" });
  },
);

module.exports = router;
