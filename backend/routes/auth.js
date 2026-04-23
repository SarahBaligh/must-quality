const express = require("express");
const bcrypt = require("bcryptjs");
const db = require("../db");
const { generateOTP, sendOTPEmail } = require("../emailService");
const { normalizePermissions, isMainAdmin } = require("../rbac");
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
  const roleKey = row.role_key || row.role;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: roleKey,
    roleId: row.role_id,
    roleName: row.role_name,
    permissions: isMainAdmin({ role: roleKey })
      ? {
        dashboard: { view: true, manageUsers: true, manageRoles: true },
        courses: { view: true, create: true, update: true, delete: true },
        courseReports: {
          view: true,
          create: true,
          update: true,
          delete: true,
          allowedCourseCodes: [],
        },
        qualityReports: {
          view: true,
          create: true,
          update: true,
          delete: true,
          allowedStandardKeys: [],
        },
        forms: { view: true, upload: true, delete: true },
      }
      : normalizePermissions(parsePermissions(row.role_permissions)),
  };
}

function getUserByEmailOrName(loginInput) {
  const isEmail = loginInput.includes("@");
  const where = isEmail ? "u.email = ?" : "u.name = ?";
  return db
    .prepare(
      `SELECT u.*, r.role_key, r.name AS role_name, r.permissions AS role_permissions
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE ${where}`,
    )
    .get(loginInput);
}

function getUserByIdWithRole(userId) {
  return db
    .prepare(
      `SELECT u.*, r.role_key, r.name AS role_name, r.permissions AS role_permissions
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?`,
    )
    .get(userId);
}

function hasManageUsersPermission(req) {
  return req.session.user?.permissions?.dashboard?.manageUsers === true;
}

function hasManageRolesPermission(req) {
  return req.session.user?.permissions?.dashboard?.manageRoles === true;
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function isMustEmail(value) {
  return normalizeEmail(value).endsWith("@must.edu.eg");
}

// GET /api/auth/me — restore session on page load
router.get("/me", (req, res) => {
  res.json({ user: req.session.user || null });
});

// POST /api/auth/signup/request-otp
router.post("/signup/request-otp", async (req, res) => {
  const { name, email, password } = req.body;
  const normalizedEmail = normalizeEmail(email);

  if (!name || !email || !password)
    return res.status(400).json({ error: "يرجى ملء جميع الحقول" });
  if (!isMustEmail(normalizedEmail))
    return res.status(400).json({ error: "يُسمح بالتسجيل فقط باستخدام بريد الجامعة @must.edu.eg" });
  if (password.length < 8)
    return res
      .status(400)
      .json({ error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل" });

  if (db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(normalizedEmail))
    return res.status(409).json({ error: "هذا البريد الإلكتروني مسجل مسبقاً" });

  const roleKey = "viewer";

  const role = db
    .prepare("SELECT id, role_key, name FROM roles WHERE role_key = ?")
    .get(roleKey);
  if (!role)
    return res.status(500).json({ error: "تعذر تحديد دور الحساب أثناء التسجيل" });

  const otp = generateOTP();
  db.saveOTP(normalizedEmail, otp);

  const result = await sendOTPEmail(normalizedEmail, otp);
  if (!result.success) {
    console.error("Failed to send OTP:", result.error);
    return res.status(500).json({ error: "فشل في إرسال كود التحقق" });
  }

  req.session.pendingRegistration = {
    name,
    email: normalizedEmail,
    password,
    roleId: role.id,
    roleKey: role.role_key,
  };

  let roleMsg = "";
  if (role.role_key === "main_admin") roleMsg = " (مدير عام)";
  else if (role.role_key === "admin") roleMsg = " (مدير)";
  else roleMsg = " (مشاهد)";

  const payload = {
    message: result.previewUrl
      ? "تم إنشاء رسالة التحقق (وضع التطوير — افتح الرابط لرؤية الكود)"
      : "تم إرسال كود التحقق إلى بريدك الإلكتروني",
    assignedRole: role.role_key,
    roleMessage: "دورك: " + roleMsg,
  };
  if (result.previewUrl) payload.previewUrl = result.previewUrl;
  else if (result.devOtp) payload.devOtp = result.devOtp;
  res.json(payload);
});

// POST /api/auth/signup/verify
router.post("/signup/verify", (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const otp = String(req.body?.otp || "").replace(/\D/g, "").trim();

  if (!email || !otp)
    return res
      .status(400)
      .json({ error: "يرجى إدخال البريد الإلكتروني وكود التحقق" });
  if (!isMustEmail(email))
    return res.status(400).json({ error: "يُسمح بالتسجيل فقط باستخدام بريد الجامعة @must.edu.eg" });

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
  const defaultPerms = JSON.stringify({ source: "role-based" });
  const insertResult = db
    .prepare(
      "INSERT INTO users (name, email, password, role, role_id, permissions) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(
      pending.name,
      pending.email,
      hash,
      pending.roleKey,
      pending.roleId,
      defaultPerms,
    );

  delete req.session.pendingRegistration;

  const row = getUserByIdWithRole(insertResult.lastInsertRowid);
  const user = publicUserFromRow(row);
  req.session.user = user;
  res.status(201).json({ user, message: "تم إنشاء الحساب بنجاح" });
});

// POST /api/auth/signup/resend
router.post("/signup/resend", async (req, res) => {
  const email = normalizeEmail(req.body?.email);

  if (!email)
    return res.status(400).json({ error: "يرجى إدخال البريد الإلكتروني" });
  if (!isMustEmail(email))
    return res.status(400).json({ error: "يُسمح بالتسجيل فقط باستخدام بريد الجامعة @must.edu.eg" });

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

  const row = getUserByEmailOrName(email);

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
  if (!req.session.user || !hasManageUsersPermission(req))
    return res.status(403).json({ error: "غير مصرح" });

  const users = db.getUsersWithRoles();
  res.json({ users });
});

// GET /api/auth/roles
router.get("/roles", (req, res) => {
  if (!req.session.user || !hasManageUsersPermission(req)) {
    return res.status(403).json({ error: "غير مصرح" });
  }
  const roles = db.getRoles();
  res.json({ roles });
});

// POST /api/auth/roles
router.post("/roles", (req, res) => {
  if (!req.session.user || !hasManageRolesPermission(req)) {
    return res
      .status(403)
      .json({ error: "غير مصرح - يتطلب صلاحيات المدير العام" });
  }

  const { key, name, permissions } = req.body || {};
  if (!name || !key || !permissions) {
    return res.status(400).json({ error: "يرجى إدخال مفتاح واسم وصلاحيات الدور" });
  }

  const result = db.createRole(String(name).trim(), String(key).trim(), permissions);
  if (!result.success) return res.status(400).json({ error: result.error });

  res.status(201).json({ message: "تم إنشاء الدور بنجاح", role: result.role });
});

// PUT /api/auth/roles/:id
router.put("/roles/:id", (req, res) => {
  if (!req.session.user || !hasManageRolesPermission(req)) {
    return res
      .status(403)
      .json({ error: "غير مصرح - يتطلب صلاحيات المدير العام" });
  }

  const { name, key, permissions } = req.body || {};
  if (!name || !key || !permissions) {
    return res.status(400).json({ error: "بيانات الدور غير مكتملة" });
  }

  const result = db.updateRole(req.params.id, { name, key, permissions });
  if (!result.success) return res.status(400).json({ error: result.error });

  if (req.session.user.roleId === Number(req.params.id)) {
    const refreshed = db.getUserWithRole(req.session.user.id);
    if (refreshed) req.session.user = refreshed;
  }

  res.json({ message: "تم تحديث الدور بنجاح", role: result.role });
});

// DELETE /api/auth/roles/:id
router.delete("/roles/:id", (req, res) => {
  if (!req.session.user || !hasManageRolesPermission(req)) {
    return res
      .status(403)
      .json({ error: "غير مصرح - يتطلب صلاحيات المدير العام" });
  }

  const result = db.deleteRole(req.params.id);
  if (!result.success) return res.status(400).json({ error: result.error });

  res.json({ message: "تم حذف الدور بنجاح" });
});

// PUT /api/auth/users/:id/role
router.put("/users/:id/role", (req, res) => {
  if (!req.session.user || !hasManageUsersPermission(req)) {
    return res.status(403).json({ error: "غير مصرح" });
  }

  const { id } = req.params;
  const { roleId } = req.body;

  if (!roleId) return res.status(400).json({ error: "يرجى اختيار دور صالح" });

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  if (!user) return res.status(404).json({ error: "المستخدم غير موجود" });

  const result = db.updateUserRole(id, roleId);
  if (!result.success) return res.status(400).json({ error: result.error });

  if (Number(id) === req.session.user.id) {
    const refreshed = db.getUserWithRole(req.session.user.id);
    if (refreshed) req.session.user = refreshed;
  }

  res.json({ message: "تم تحديث الدور بنجاح" });
});

// PUT /api/auth/users/:id/active
router.put("/users/:id/active", (req, res) => {
  if (!req.session.user || !hasManageRolesPermission(req))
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

// DELETE /api/auth/users/:id
router.delete("/users/:id", (req, res) => {
  if (!req.session.user || !hasManageUsersPermission(req)) {
    return res.status(403).json({ error: "غير مصرح" });
  }

  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "معرف المستخدم غير صالح" });
  }

  const user = db.prepare("SELECT id, role FROM users WHERE id = ?").get(id);
  if (!user) {
    return res.status(404).json({ error: "المستخدم غير موجود" });
  }

  if (user.role === "main_admin") {
    return res.status(400).json({ error: "لا يمكن حذف حساب المدير العام" });
  }

  if (id === Number(req.session.user.id)) {
    return res.status(400).json({ error: "لا يمكن حذف حسابك الحالي" });
  }

  db.prepare("DELETE FROM users WHERE id = ?").run(id);
  res.json({ message: "تم حذف المستخدم بنجاح" });
});

module.exports = router;
