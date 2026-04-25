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
    qualityReports: {
        view: false,
        create: false,
        update: false,
        delete: false,
        allowedStandardKeys: [],
    },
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
            qualityReports: {
                view: true,
                create: true,
                update: true,
                delete: true,
                allowedStandardKeys: [],
            },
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
            qualityReports: {
                view: true,
                create: true,
                update: true,
                delete: true,
                allowedStandardKeys: [],
            },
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
            qualityReports: {
                view: true,
                create: false,
                update: false,
                delete: false,
                allowedStandardKeys: [],
            },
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

function normalizeQualityStandardKeys(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    raw.forEach((entry) => {
        const text = String(entry || "").trim().toLowerCase();
        let key = "";
        const genericMatch = text.match(/^(institutional|programmatic)\s*[:#/-]\s*(\d+)$/i);
        if (genericMatch) {
            const type = genericMatch[1].toLowerCase();
            const number = String(parseInt(genericMatch[2], 10) || 0);
            if (!number || number === "0") return;
            key = `${type}:${number}`;
        } else {
            const programmaticMatch = text.match(/^programmatic\s*[:#/-]\s*([a-z0-9_]+)\s*[:#/-]\s*(\d+)$/i);
            if (!programmaticMatch) return;
            const program = String(programmaticMatch[1] || "").trim().toUpperCase();
            const number = String(parseInt(programmaticMatch[2], 10) || 0);
            if (!program || !number || number === "0") return;
            key = `programmatic:${program}:${number}`;
        }
        if (seen.has(key)) return;
        seen.add(key);
        out.push(key);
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
            allowedStandardKeys: normalizeQualityStandardKeys(src?.qualityReports?.allowedStandardKeys),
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

    return p;
}

function hasPermission(user, moduleName, action) {
    const value = user?.permissions?.[moduleName]?.[action];
    return value === true;
}

function canAccessCourseCode(user, courseCode) {
    if (isMainAdmin(user)) return true;
    const codes = user?.permissions?.courseReports?.allowedCourseCodes;
    if (!Array.isArray(codes) || codes.length === 0) return false;
    if (!courseCode) return false;
    return codes.includes(String(courseCode).trim().toUpperCase());
}

function normalizeQualityStandardKey(reportOrKey) {
    if (!reportOrKey) return "";
    if (typeof reportOrKey === "string") {
        const text = reportOrKey.trim();
        const genericMatch = text.match(/^(institutional|programmatic)\s*[:#/-]\s*(\d+)$/i);
        if (genericMatch) {
            const number = String(parseInt(genericMatch[2], 10) || 0);
            return number && number !== "0" ? `${genericMatch[1].toLowerCase()}:${number}` : "";
        }
        const programmaticMatch = text.match(/^programmatic\s*[:#/-]\s*([a-z0-9_]+)\s*[:#/-]\s*(\d+)$/i);
        if (!programmaticMatch) return "";
        const program = String(programmaticMatch[1] || "").trim().toUpperCase();
        const number = String(parseInt(programmaticMatch[2], 10) || 0);
        if (!program || !number || number === "0") return "";
        return `programmatic:${program}:${number}`;
    }
    const type = String(reportOrKey.type || reportOrKey.accreditationType || "").trim().toLowerCase();
    const number = Number(reportOrKey.standardNumber ?? (Number(reportOrKey.standardIndex) + 1));
    if (!type || !Number.isFinite(number) || number <= 0) return "";
    if (type === "programmatic") {
        const program = String(reportOrKey.program || reportOrKey.programCode || "").trim().toUpperCase();
        if (program) return `programmatic:${program}:${number}`;
    }
    return `${type}:${number}`;
}

function canAccessQualityStandard(user, reportOrKey) {
    if (isMainAdmin(user)) return true;
    const keys = user?.permissions?.qualityReports?.allowedStandardKeys;
    if (!Array.isArray(keys) || keys.length === 0) return false;
    const key = normalizeQualityStandardKey(reportOrKey);
    if (!key) return false;
    if (keys.includes(key)) return true;
    const genericMatch = key.match(/^programmatic:[A-Z0-9_]+:(\d+)$/);
    if (genericMatch) {
        return keys.includes(`programmatic:${genericMatch[1]}`);
    }
    return false;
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

module.exports = {
    PERMISSION_TEMPLATE,
    DEFAULT_ROLE_DEFINITIONS,
    parseJson,
    normalizeRoleKey,
    normalizePermissions,
    normalizeCourseCodes,
    hasPermission,
    canAccessCourseCode,
    canAccessQualityStandard,
    normalizeQualityStandardKey,
    isMainAdmin,
    makeFullPermissions,
};
