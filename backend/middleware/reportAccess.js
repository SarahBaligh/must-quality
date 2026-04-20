/** Viewer permissions.reportAccess — used by course-file & quality-standards list routes */

function reportAccessLevel(user) {
  if (!user) return "full";
  if (user.role === "admin" || user.role === "main_admin") return "full";
  const p = user.permissions && user.permissions.reportAccess;
  if (p === "qualityStandardsOnly") return "qualityOnly";
  if (p === "courseReportsOnly") return "courseOnly";
  return "full";
}

function requireCourseReportAccess(req, res, next) {
  if (reportAccessLevel(req.session.user) === "qualityOnly") {
    return res
      .status(403)
      .json({ error: "لا تملك صلاحية الوصول إلى تقارير ملفات المقررات" });
  }
  next();
}

function requireQualityReportAccess(req, res, next) {
  if (reportAccessLevel(req.session.user) === "courseOnly") {
    return res
      .status(403)
      .json({ error: "لا تملك صلاحية الوصول إلى تقارير معايير الجودة" });
  }
  next();
}

module.exports = {
  reportAccessLevel,
  requireCourseReportAccess,
  requireQualityReportAccess,
};
