function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "غير مصرح" });
  next();
}

function requirePermission(moduleName, action, deniedMessage = "غير مصرح") {
  return function permissionGuard(req, res, next) {
    if (!req.session.user) return res.status(401).json({ error: "غير مصرح" });
    if (req.session.user.permissions?.[moduleName]?.[action] === true) {
      return next();
    }
    return res.status(403).json({ error: deniedMessage });
  };
}

function requireAdmin(req, res, next) {
  return requirePermission(
    "dashboard",
    "view",
    "غير مصرح — للوصول الإداري فقط",
  )(req, res, next);
}

function requireMainAdmin(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "غير مصرح" });
  if (req.session.user.permissions?.dashboard?.manageRoles === true) {
    return next();
  }
  return res
    .status(403)
    .json({ error: "غير مصرح - يتطلب صلاحيات المدير العام" });
}

module.exports = {
  requireAuth,
  requireAdmin,
  requireMainAdmin,
  requirePermission,
};
