const express = require("express");
const bcrypt = require("bcryptjs");
const db = require("../db");
const { generateOTP, sendOTPEmail } = require("../emailService");
const router = express.Router();

db.clearExpiredOTPs();

function parsePermissions(raw) {
  if (!raw) return {};
  try {
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch (_) {
    return {};
  }
}

function publicUserFromRow(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    permissions: parsePermissions(row.permissions),
  };
}

// GET /api/auth/me — restore session on page load
router.get("/me", (req, res) => {
  res.json({ user: req.session.user || null });
});

// POST /api/auth/signup/request-otp
router.post("/signup/request-otp", async (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password)
    return res.status(400).json({ error: "يرجى ملء جميع الحقول" });
  if (password.length < 8)
    return res
      .status(400)
      .json({ error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل" });

  if (db.prepare("SELECT id FROM users WHERE email = ?").get(email))
    return res.status(409).json({ error: "هذا البريد الإلكتروني مسجل مسبقاً" });

  let role = "viewer";
  const emailLower = email.toLowerCase();

  if (emailLower.endsWith("@must.edu.eg")) {
    const users = db
      .prepare("SELECT * FROM users WHERE lower(email) LIKE '%@must.edu.eg'")
      .all();
    if (users.length === 0) role = "main_admin";
    else role = "admin";
  }

  const otp = generateOTP();
  db.saveOTP(email, otp);

  const result = await sendOTPEmail(email, otp);
  if (!result.success) {
    console.error("Failed to send OTP:", result.error);
    return res.status(500).json({ error: "فشل في إرسال كود التحقق" });
  }

  req.session.pendingRegistration = { name, email, password, role };

  let roleMsg = "";
  if (role === "main_admin") roleMsg = " (مدير عام)";
  else if (role === "admin") roleMsg = " (مدير)";
  else roleMsg = " (مشاهد)";

  const payload = {
    message: result.previewUrl
      ? "تم إنشاء رسالة التحقق (وضع التطوير — افتح الرابط لرؤية الكود)"
      : "تم إرسال كود التحقق إلى بريدك الإلكتروني",
    assignedRole: role,
    roleMessage: "دورك: " + roleMsg,
  };
  if (result.previewUrl) payload.previewUrl = result.previewUrl;
  else if (result.devOtp) payload.devOtp = result.devOtp;
  res.json(payload);
});

// POST /api/auth/signup/verify
router.post("/signup/verify", (req, res) => {
  const { email } = req.body;
  const otp = String(req.body?.otp || "").replace(/\D/g, "").trim();

  if (!email || !otp)
    return res
      .status(400)
      .json({ error: "يرجى إدخال البريد الإلكتروني وكود التحقق" });

  if (otp.length !== 5)
    return res.status(400).json({ error: "كود التحقق يجب أن يكون 5 أرقام" });

  const otpResult = db.verifyOTP(email, otp);
  if (!otpResult.valid) return res.status(400).json({ error: otpResult.error });

  const pending = req.session.pendingRegistration;
  if (!pending || pending.email !== email)
    return res
      .status(400)
      .json({ error: "انتهت مهلة التسجيل، يرجى المحاولة مرة أخرى" });

  const hash = bcrypt.hashSync(pending.password, 10);
  const defaultPerms = JSON.stringify({ reportAccess: "courseAndQuality" });
  const insertResult = db
    .prepare(
      "INSERT INTO users (name, email, password, role, permissions) VALUES (?, ?, ?, ?, ?)",
    )
    .run(pending.name, pending.email, hash, pending.role, defaultPerms);

  delete req.session.pendingRegistration;

  const row = db
    .prepare("SELECT * FROM users WHERE id = ?")
    .get(insertResult.lastInsertRowid);
  const user = publicUserFromRow(row);
  req.session.user = user;
  res.status(201).json({ user, message: "تم إنشاء الحساب بنجاح" });
});

// POST /api/auth/signup/resend
router.post("/signup/resend", async (req, res) => {
  const { email } = req.body;

  if (!email)
    return res.status(400).json({ error: "يرجى إدخال البريد الإلكتروني" });

  const pending = req.session.pendingRegistration;
  if (!pending || pending.email !== email)
    return res
      .status(400)
      .json({ error: "لا توجد عملية تسجيل معلقة لهذا البريد" });

  const otp = generateOTP();
  db.saveOTP(email, otp);

  const result = await sendOTPEmail(email, otp);
  if (!result.success) {
    return res.status(500).json({ error: "فشل في إرسال كود التحقق" });
  }

  const payload = {
    message: result.previewUrl
      ? "تم إنشاء رسالة جديدة (تطوير — افتح الرابط لرؤية الكود)"
      : "تم إعادة إرسال كود التحقق",
  };
  if (result.previewUrl) payload.previewUrl = result.previewUrl;
  else if (result.devOtp) payload.devOtp = result.devOtp;
  res.json(payload);
});

// POST /api/auth/login
router.post("/login", (req, res) => {
  const { email, password } = req.body;

  if (!email || !password)
    return res.status(400).json({ error: "يرجى إدخال جميع البيانات" });

  // Check if input is email or name
  const isEmail = email.includes("@");
  const query = isEmail
    ? "SELECT * FROM users WHERE email = ?"
    : "SELECT * FROM users WHERE name = ?";
  const row = db.prepare(query).get(email);

  if (!row || !bcrypt.compareSync(password, row.password))
    return res.status(401).json({ error: "بيانات الدخول غير صحيحة" });

  if (row.is_active === 0)
    return res
      .status(403)
      .json({ error: "حسابك غير نشط، يرجى التواصل مع الإدارة" });

  const user = publicUserFromRow(row);
  req.session.user = user;
  res.json({ user });
});

// POST /api/auth/logout
router.post("/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// GET /api/auth/users
router.get("/users", (req, res) => {
  if (!req.session.user || !["admin", "main_admin"].includes(req.session.user.role))
    return res.status(403).json({ error: "غير مصرح" });

  const rows = db
    .prepare(
      "SELECT id, name, email, role, is_active, permissions, created_at FROM users ORDER BY id ASC",
    )
    .all();
  const users = rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    isActive: r.is_active !== 0,
    permissions: parsePermissions(r.permissions),
    created_at: r.created_at,
  }));
  res.json({ users });
});

// PUT /api/auth/users/:id/role
router.put("/users/:id/role", (req, res) => {
  if (!req.session.user || req.session.user.role !== "main_admin")
    return res
      .status(403)
      .json({ error: "غير مصرح - يتطلب صلاحيات المدير العام" });

  const { id } = req.params;
  const { role } = req.body;

  if (!["admin", "viewer", "main_admin"].includes(role))
    return res.status(400).json({ error: "دور غير صالح" });

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  if (!user) return res.status(404).json({ error: "المستخدم غير موجود" });

  if (user.role === "main_admin" && role !== "main_admin")
    return res
      .status(400)
      .json({ error: "لا يمكن تعديل صلاحيات المدير العام" });

  db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
  res.json({ message: "تم تحديث الدور بنجاح" });
});

// PUT /api/auth/users/:id/active
router.put("/users/:id/active", (req, res) => {
  if (!req.session.user || req.session.user.role !== "main_admin")
    return res
      .status(403)
      .json({ error: "غير مصرح - يتطلب صلاحيات المدير العام" });

  const { id } = req.params;
  const { isActive } = req.body;

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  if (!user) return res.status(404).json({ error: "المستخدم غير موجود" });

  if (user.role === "main_admin")
    return res.status(400).json({ error: "لا يمكن تعطيل حساب المدير العام" });

  const flag = isActive ? 1 : 0;
  db.prepare("UPDATE users SET is_active = ? WHERE id = ?").run(flag, id);
  res.json({ message: isActive ? "تم تفعيل الحساب" : "تم تعطيل الحساب" });
});

// PUT /api/auth/users/:id/permissions
router.put("/users/:id/permissions", (req, res) => {
  if (
    !req.session.user ||
    !["admin", "main_admin"].includes(req.session.user.role)
  )
    return res.status(403).json({ error: "غير مصرح" });

  const { id } = req.params;
  const { permissions } = req.body;

  const target = db.prepare("SELECT role FROM users WHERE id = ?").get(id);
  if (!target) return res.status(404).json({ error: "المستخدم غير موجود" });
  if (target.role !== "viewer")
    return res
      .status(400)
      .json({ error: "صلاحيات التقارير تُعدّل لمستخدمي «مشاهد» فقط" });

  const result = db.updateUserPermissions(id, permissions);
  if (!result.success) return res.status(400).json({ error: result.error });

  res.json({ message: "تم تحديث الصلاحيات بنجاح", user: result.user });
});

module.exports = router;
