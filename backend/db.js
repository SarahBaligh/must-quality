const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const bcrypt = require("bcryptjs");
const {
  DEFAULT_ROLE_DEFINITIONS,
  normalizePermissions,
  normalizeRoleKey,
  parseJson,
  isMainAdmin,
} = require("./rbac");

function fullPermissions() {
  return {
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
  };
}

const dataDir = path.join(__dirname, "data");
const sessionsDir = path.join(dataDir, "sessions");
const formsDir = path.join(dataDir, "forms");

[dataDir, sessionsDir, formsDir].forEach((d) => {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});

// Use app.db (not must.db) so older local DB files with incompatible schemas are skipped.
const dbPath = path.join(dataDir, "app.db");
const db = new DatabaseSync(dbPath);

db.exec("PRAGMA journal_mode = WAL");
db.exec("PRAGMA foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL,
  role_id INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  permissions TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  permissions TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS otp_codes (
  email TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS forms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS course_file_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  course_code TEXT NOT NULL,
  course_name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS quality_standards_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);
`);

function tableColumns(table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
}

function migrateIfNeeded() {
  try {
    const uc = tableColumns("users");
    if (uc.length && !uc.includes("is_active")) {
      db.exec("ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1");
    }
    if (uc.length && !uc.includes("permissions")) {
      db.exec("ALTER TABLE users ADD COLUMN permissions TEXT");
    }
    if (uc.length && !uc.includes("role_id")) {
      db.exec("ALTER TABLE users ADD COLUMN role_id INTEGER");
    }
  } catch (e) {
    console.warn("DB migrate users:", e.message);
  }
}

function ensureDefaultRoles() {
  const getByKey = db.prepare("SELECT id FROM roles WHERE role_key = ?");
  const insertRole = db.prepare(
    "INSERT INTO roles (role_key, name, permissions, is_system) VALUES (?, ?, ?, ?)",
  );

  DEFAULT_ROLE_DEFINITIONS.forEach((def) => {
    const existing = getByKey.get(def.key);
    const perms = JSON.stringify(normalizePermissions(def.permissions));
    if (!existing) {
      insertRole.run(def.key, def.name, perms, def.isSystem ? 1 : 0);
      return;
    }
    db.prepare("UPDATE roles SET name = ?, permissions = ?, is_system = 1 WHERE id = ?").run(
      def.name,
      perms,
      existing.id,
    );
  });

  const rows = db
    .prepare("SELECT id, role, role_id FROM users ORDER BY id ASC")
    .all();
  const roleIdByKey = Object.fromEntries(
    db
      .prepare("SELECT id, role_key FROM roles")
      .all()
      .map((r) => [r.role_key, r.id]),
  );
  rows.forEach((u) => {
    const key = normalizeRoleKey(u.role) || "viewer";
    const nextRoleId = roleIdByKey[key] || roleIdByKey.viewer;
    if (nextRoleId && u.role_id !== nextRoleId) {
      db.prepare("UPDATE users SET role_id = ? WHERE id = ?").run(nextRoleId, u.id);
    }
  });
}

migrateIfNeeded();
ensureDefaultRoles();

function seedUsersIfEmpty() {
  const { count } = db.prepare("SELECT COUNT(*) AS count FROM users").get();
  if (count > 0) return;

  const hash = (p) => bcrypt.hashSync(p, 10);
  const ins = db.prepare(
    "INSERT INTO users (name, email, password, role, role_id, is_active, permissions) VALUES (?, ?, ?, ?, ?, 1, ?)",
  );
  const roleIdByKey = Object.fromEntries(
    db
      .prepare("SELECT id, role_key FROM roles")
      .all()
      .map((r) => [r.role_key, r.id]),
  );

  ins.run(
    "مدير عام",
    "admin@must.edu.eg",
    hash("admin1234"),
    "main_admin",
    roleIdByKey.main_admin,
    JSON.stringify({
      source: "role:main_admin",
    }),
  );
  ins.run(
    "مدير",
    "admin@must.edu",
    hash("admin1234"),
    "admin",
    roleIdByKey.admin,
    JSON.stringify({ source: "role:admin" }),
  );
  ins.run(
    "مشاهد",
    "viewer@must.edu",
    hash("viewer1234"),
    "viewer",
    roleIdByKey.viewer,
    JSON.stringify({ source: "role:viewer" }),
  );
}

seedUsersIfEmpty();

db.clearExpiredOTPs = function clearExpiredOTPs() {
  const now = Date.now();
  db.prepare("DELETE FROM otp_codes WHERE expires_at < ?").run(now);
};

db.saveOTP = function saveOTP(email, code) {
  db.prepare("DELETE FROM otp_codes WHERE email = ?").run(email);
  db.prepare("INSERT INTO otp_codes (email, code, expires_at) VALUES (?, ?, ?)").run(
    email,
    code,
    Date.now() + 10 * 60 * 1000,
  );
};

db.verifyOTP = function verifyOTP(email, code) {
  const row = db
    .prepare("SELECT * FROM otp_codes WHERE email = ? AND code = ?")
    .get(email, code);
  if (!row) return { valid: false, error: "كود التحقق غير صحيح" };
  if (Date.now() > row.expires_at)
    return { valid: false, error: "كود التحقق انتهت صلاحيته" };
  db.prepare("DELETE FROM otp_codes WHERE email = ?").run(email);
  return { valid: true };
};

db.addCourse = function addCourse(code, name) {
  try {
    const info = db
      .prepare("INSERT INTO courses (code, name) VALUES (?, ?)")
      .run(code, name);
    const course = db.prepare("SELECT * FROM courses WHERE id = ?").get(info.lastInsertRowid);
    return { success: true, course };
  } catch (e) {
    if (String(e.message).includes("UNIQUE")) {
      return { success: false, error: "كود المقرر مسجل مسبقاً" };
    }
    return { success: false, error: "تعذر حفظ المقرر" };
  }
};

db.updateCourse = function updateCourse(id, code, name) {
  try {
    const r = db.prepare("UPDATE courses SET code = ?, name = ? WHERE id = ?").run(code, name, id);
    if (r.changes === 0) return { success: false, error: "المقرر غير موجود" };
    const course = db.prepare("SELECT * FROM courses WHERE id = ?").get(id);
    return { success: true, course };
  } catch (e) {
    if (String(e.message).includes("UNIQUE")) {
      return { success: false, error: "كود المقرر مسجل مسبقاً" };
    }
    return { success: false, error: "تعذر تحديث المقرر" };
  }
};

db.deleteCourse = function deleteCourse(id) {
  const r = db.prepare("DELETE FROM courses WHERE id = ?").run(id);
  if (r.changes === 0) return { success: false, error: "المقرر غير موجود" };
  return { success: true };
};

db.getCourses = function getCourses() {
  return db.prepare("SELECT * FROM courses ORDER BY code ASC").all();
};

db.addForm = function addForm(name, filePath) {
  const info = db
    .prepare("INSERT INTO forms (name, file_path) VALUES (?, ?)")
    .run(name, filePath);
  const form = db.prepare("SELECT id, name, file_path AS filePath, created_at FROM forms WHERE id = ?").get(
    info.lastInsertRowid,
  );
  return { success: true, form };
};

db.deleteForm = function deleteForm(id) {
  const row = db.prepare("SELECT * FROM forms WHERE id = ?").get(id);
  if (!row) return { success: false, error: "النموذج غير موجود" };
  if (row.file_path && fs.existsSync(row.file_path)) {
    try {
      fs.unlinkSync(row.file_path);
    } catch (_) { }
  }
  db.prepare("DELETE FROM forms WHERE id = ?").run(id);
  return { success: true };
};

db.getForms = function getForms() {
  return db
    .prepare("SELECT id, name, file_path AS filePath, created_at FROM forms ORDER BY created_at DESC")
    .all();
};

db.getRoles = function getRoles() {
  return db
    .prepare(
      "SELECT id, role_key, name, permissions, is_system, created_at FROM roles ORDER BY is_system DESC, id ASC",
    )
    .all()
    .map((r) => ({
      id: r.id,
      key: r.role_key,
      name: r.name,
      permissions: isMainAdmin({ role: r.role_key })
        ? fullPermissions()
        : normalizePermissions(parseJson(r.permissions, {})),
      isSystem: r.is_system === 1,
      created_at: r.created_at,
    }));
};

db.getRoleById = function getRoleById(roleId) {
  const row = db
    .prepare("SELECT id, role_key, name, permissions, is_system, created_at FROM roles WHERE id = ?")
    .get(roleId);
  if (!row) return null;
  return {
    id: row.id,
    key: row.role_key,
    name: row.name,
    permissions: isMainAdmin({ role: row.role_key })
      ? fullPermissions()
      : normalizePermissions(parseJson(row.permissions, {})),
    isSystem: row.is_system === 1,
    created_at: row.created_at,
  };
};

db.createRole = function createRole(name, key, permissions) {
  const normalizedKey = normalizeRoleKey(key);
  if (!normalizedKey)
    return { success: false, error: "مفتاح الدور غير صالح" };
  if (["main_admin", "admin", "viewer"].includes(normalizedKey)) {
    return { success: false, error: "هذا المفتاح محجوز للأدوار الأساسية" };
  }
  const exists = db
    .prepare("SELECT id FROM roles WHERE role_key = ?")
    .get(normalizedKey);
  if (exists) return { success: false, error: "مفتاح الدور مستخدم بالفعل" };

  const info = db
    .prepare(
      "INSERT INTO roles (role_key, name, permissions, is_system) VALUES (?, ?, ?, 0)",
    )
    .run(normalizedKey, name, JSON.stringify(normalizePermissions(permissions)));
  return { success: true, role: db.getRoleById(info.lastInsertRowid) };
};

db.updateRole = function updateRole(roleId, payload) {
  const current = db
    .prepare("SELECT id, role_key, is_system FROM roles WHERE id = ?")
    .get(roleId);
  if (!current) return { success: false, error: "الدور غير موجود" };
  if (current.is_system === 1) {
    return { success: false, error: "لا يمكن تعديل الأدوار الأساسية" };
  }
  const nextName = String(payload?.name || "").trim();
  const nextKey = normalizeRoleKey(payload?.key || current.role_key);
  if (!nextName || !nextKey)
    return { success: false, error: "بيانات الدور غير صالحة" };

  const duplicate = db
    .prepare("SELECT id FROM roles WHERE role_key = ? AND id <> ?")
    .get(nextKey, roleId);
  if (duplicate) return { success: false, error: "مفتاح الدور مستخدم بالفعل" };

  db.prepare("UPDATE roles SET role_key = ?, name = ?, permissions = ? WHERE id = ?").run(
    nextKey,
    nextName,
    JSON.stringify(normalizePermissions(payload?.permissions)),
    roleId,
  );
  db.prepare("UPDATE users SET role = ? WHERE role_id = ?").run(nextKey, roleId);
  return { success: true, role: db.getRoleById(roleId) };
};

db.deleteRole = function deleteRole(roleId) {
  const role = db
    .prepare("SELECT id, role_key, is_system FROM roles WHERE id = ?")
    .get(roleId);
  if (!role) return { success: false, error: "الدور غير موجود" };
  if (role.is_system === 1)
    return { success: false, error: "لا يمكن حذف الأدوار الأساسية" };
  const inUse = db
    .prepare("SELECT COUNT(*) AS count FROM users WHERE role_id = ?")
    .get(roleId);
  if (inUse.count > 0)
    return { success: false, error: "لا يمكن حذف الدور لأنه مستخدم من بعض الحسابات" };
  db.prepare("DELETE FROM roles WHERE id = ?").run(roleId);
  return { success: true };
};

db.updateUserRole = function updateUserRole(userId, roleId) {
  const role = db
    .prepare("SELECT id, role_key FROM roles WHERE id = ?")
    .get(roleId);
  if (!role) return { success: false, error: "الدور غير موجود" };
  const user = db.prepare("SELECT id FROM users WHERE id = ?").get(userId);
  if (!user) return { success: false, error: "المستخدم غير موجود" };
  db.prepare("UPDATE users SET role_id = ?, role = ? WHERE id = ?").run(
    role.id,
    role.role_key,
    userId,
  );
  return { success: true };
};

db.getUserWithRole = function getUserWithRole(userId) {
  const row = db
    .prepare(
      "SELECT u.id, u.name, u.email, u.role, u.role_id, u.is_active, u.created_at, r.role_key, r.name AS role_name, r.permissions AS role_permissions FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ?",
    )
    .get(userId);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role_key || row.role || "viewer",
    roleId: row.role_id,
    roleName: row.role_name,
    isActive: row.is_active !== 0,
    permissions: isMainAdmin({ role: row.role_key || row.role })
      ? fullPermissions()
      : normalizePermissions(parseJson(row.role_permissions, {})),
    created_at: row.created_at,
  };
};

db.getUsersWithRoles = function getUsersWithRoles() {
  return db
    .prepare(
      "SELECT u.id, u.name, u.email, u.role, u.role_id, u.is_active, u.created_at, r.role_key, r.name AS role_name, r.permissions AS role_permissions FROM users u LEFT JOIN roles r ON r.id = u.role_id ORDER BY u.id ASC",
    )
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role_key || row.role || "viewer",
      roleId: row.role_id,
      roleName: row.role_name,
      isActive: row.is_active !== 0,
      permissions: isMainAdmin({ role: row.role_key || row.role })
        ? fullPermissions()
        : normalizePermissions(parseJson(row.role_permissions, {})),
      created_at: row.created_at,
    }));
};

module.exports = db;
