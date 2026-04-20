function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "غير مصرح" });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "غير مصرح" });
  if (!["admin", "main_admin"].includes(req.session.user.role))
    return res.status(403).json({ error: "غير مصرح — للمديرين فقط" });
  next();
}

module.exports = { requireAuth, requireAdmin };
