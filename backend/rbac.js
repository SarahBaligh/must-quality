function parseJson(raw, fallback = {}) {
    if (!raw) return fallback;
    try {
        return typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch (_) {
        return fallback;
    }
}

const PERMISSION_TEMPLATE = {
    dashboard: { view: false, manageUsers: false, manageRoles: false },
    courses: { view: true, create: false, update: false, delete: false },
    courseReports: {
        view: false,
        create: false,
        update: false,
        delete: false,
        allowedCourseCodes: [],
    },
    qualityReports: { view: false, create: false, update: false, delete: false },
    forms: { view: false, upload: false, delete: false },
};

const DEFAULT_ROLE_DEFINITIONS = [
    {
        key: "main_admin",
        name: "مدير عام",
        isSystem: 1,
        permissions: {
            dashboard: { view: true, manageUsers: true, manageRoles: true },
            courses: { view: true, create: true, update: true, delete: true },
            courseReports: {
                view: true,
                create: true,
                update: true,
                delete: true,
                allowedCourseCodes: [],
            },
            qualityReports: { view: true, create: true, update: true, delete: true },
            forms: { view: true, upload: true, delete: true },
        },
    },
    {
        key: "admin",
        name: "مدير",
        isSystem: 1,
        permissions: {
            dashboard: { view: true, manageUsers: true, manageRoles: false },
            courses: { view: true, create: true, update: true, delete: true },
            courseReports: {
                view: true,
                create: true,
                update: true,
                delete: true,
                allowedCourseCodes: [],
            },
            qualityReports: { view: true, create: true, update: true, delete: true },
            forms: { view: true, upload: true, delete: true },
        },
    },
    {
        key: "viewer",
        name: "مشاهد",
        isSystem: 1,
        permissions: {
            dashboard: { view: false, manageUsers: false, manageRoles: false },
            courses: { view: true, create: false, update: false, delete: false },
            courseReports: {
                view: true,
                create: false,
                update: false,
                delete: false,
                allowedCourseCodes: [],
            },
            qualityReports: { view: true, create: false, update: false, delete: false },
            forms: { view: true, upload: false, delete: false },
        },
    },
];

function normalizeRoleKey(input) {
    return String(input || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_\-]/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 48);
}

function normalizeCourseCodes(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    raw.forEach((c) => {
        const code = String(c || "").trim().toUpperCase();
        if (!code || seen.has(code)) return;
        seen.add(code);
        out.push(code);
    });
    return out;
}

function normalizePermissions(input) {
    const src = parseJson(input, {});
    if (src?.__roleKey === "main_admin" || src?.role_key === "main_admin") {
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
            qualityReports: { view: true, create: true, update: true, delete: true },
            forms: { view: true, upload: true, delete: true },
        };
    }
    const p = {
        dashboard: {
            view: !!src?.dashboard?.view,
            manageUsers: !!src?.dashboard?.manageUsers,
            manageRoles: !!src?.dashboard?.manageRoles,
        },
        courses: {
            view: src?.courses?.view !== false,
            create: !!src?.courses?.create,
            update: !!src?.courses?.update,
            delete: !!src?.courses?.delete,
        },
        courseReports: {
            view: !!src?.courseReports?.view,
            create: !!src?.courseReports?.create,
            update: !!src?.courseReports?.update,
            delete: !!src?.courseReports?.delete,
            allowedCourseCodes: normalizeCourseCodes(src?.courseReports?.allowedCourseCodes),
        },
        qualityReports: {
            view: !!src?.qualityReports?.view,
            create: !!src?.qualityReports?.create,
            update: !!src?.qualityReports?.update,
            delete: !!src?.qualityReports?.delete,
        },
        forms: {
            view: !!src?.forms?.view,
            upload: !!src?.forms?.upload,
            delete: !!src?.forms?.delete,
        },
    };

    if (src?.all === true) {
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
            qualityReports: { view: true, create: true, update: true, delete: true },
            forms: { view: true, upload: true, delete: true },
        };
    }

    return p;
}

function hasPermission(user, moduleName, action) {
    const value = user?.permissions?.[moduleName]?.[action];
    return value === true;
}

function canAccessCourseCode(user, courseCode) {
    const codes = user?.permissions?.courseReports?.allowedCourseCodes;
    if (!Array.isArray(codes) || codes.length === 0) return true;
    if (!courseCode) return false;
    return codes.includes(String(courseCode).trim().toUpperCase());
}

function isMainAdmin(user) {
    return user?.role === "main_admin" || user?.roleKey === "main_admin";
}

function makeFullPermissions() {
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
        qualityReports: { view: true, create: true, update: true, delete: true },
        forms: { view: true, upload: true, delete: true },
    };
}

module.exports = {
    PERMISSION_TEMPLATE,
    DEFAULT_ROLE_DEFINITIONS,
    parseJson,
    normalizeRoleKey,
    normalizePermissions,
    normalizeCourseCodes,
    hasPermission,
    canAccessCourseCode,
    isMainAdmin,
    makeFullPermissions,
};
