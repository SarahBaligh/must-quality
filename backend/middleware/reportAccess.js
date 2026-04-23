const { canAccessCourseCode, canAccessQualityStandard } = require("../rbac");

function reportAccessLevel(user) {
  if (!user) return "none";
  const c = user.permissions?.courseReports?.view === true;
  const q = user.permissions?.qualityReports?.view === true;
  if (c && q) return "full";
  if (c) return "courseOnly";
  if (q) return "qualityOnly";
  return "none";
}

function requireCourseReportAccess(req, res, next) {
  const access = reportAccessLevel(req.session.user);
  console.log("Report access level for user", req.session.user?.id, "is", access);
  if (access === "qualityOnly" || access === "none") {
    return res
      .status(403)
      .json({ error: "لا تملك صلاحية الوصول إلى تقارير ملفات المقررات" });
  }
  next();
}

function requireQualityReportAccess(req, res, next) {
  const access = reportAccessLevel(req.session.user);
  console.log("Report access level for user", req.session.user?.id, "is", access);
  if (access === "courseOnly" || access === "none") {
    return res
      .status(403)
      .json({ error: "لا تملك صلاحية الوصول إلى تقارير معايير الجودة" });
  }
  next();
}

function requireQualityStandardScope(req, res, next) {
  console.log("Checking quality standard scope for user", req.session.user?.id);
  if (canAccessQualityStandard(req.session.user, req.body?.data || req.body || req.params?.data)) {
    return next();
  }
  return res.status(403).json({ error: "لا تملك صلاحية الوصول لهذا المعيار" });
}

function requireCourseCodeScope(req, res, next) {
  console.log("Checking course code scope for user", req.session.user?.id);
  const code = req.body?.course_code || req.body?.code || req.params?.courseCode;
  if (!canAccessCourseCode(req.session.user, code)) {
    return res.status(403).json({ error: "لا تملك صلاحية الوصول لهذا المقرر" });
  }
  return next();
}

module.exports = {
  reportAccessLevel,
  requireCourseReportAccess,
  requireQualityReportAccess,
  requireCourseCodeScope,
  requireQualityStandardScope,
};
