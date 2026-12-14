const express = require('express');
const router = express.Router();
const catalogStore = require('../utils/catalogStore');
const { protect, requireAdmin } = require('../middleware/authMiddleware');

function setNoStoreHeaders(res, version) {
    res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'Surrogate-Control': 'no-store',
        'ETag': `"v${Number(version || 0)}"`
    });
}

function handleMutationResult(res, result) {
    if (result && result.validationError) {
        return res.status(400).json({
            success: false,
            message: result.validationError
        });
    }
    if (result && result.conflict) {
        return res.status(409).json({
            success: false,
            code: 'VERSION_CONFLICT',
            message: `Newer catalog changes (v${result.serverVersion}) were published by ${result.updatedBy || 'another session'}. Reload latest changes before saving.`,
            serverVersion: result.serverVersion,
            updatedAt: result.updatedAt,
            updatedBy: result.updatedBy,
            latestCatalog: result.latestCatalog
        });
    }
    if (result && result.error) {
        return res.status(500).json({
            success: false,
            message: result.error.message || 'Catalog persistence error'
        });
    }
    return res.status(200).json({
        success: true,
        catalog_version: result.catalog_version,
        updated_at: result.updated_at,
        updated_by: result.updated_by,
        catalog: result.catalog
    });
}

/**
 * @desc    Lightweight catalog version check (polling / focus / ETag)
 * @route   GET /api/catalog/version
 * @access  Public
 */
router.get('/version', async (req, res, next) => {
    try {
        const forceRefresh = req.query.refresh === '1';
        const meta = await catalogStore.getVersionMeta(forceRefresh);
        const etag = `"v${Number(meta.catalog_version || 0)}"`;
        setNoStoreHeaders(res, meta.catalog_version);

        if (req.headers['if-none-match'] === etag && meta.catalog_version > 0) {
            return res.status(304).end();
        }

        return res.status(200).json({
            success: true,
            catalog_version: meta.catalog_version,
            updated_at: meta.updated_at,
            updated_by: meta.updated_by
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Get authoritative normalized catalog (branches, semesters, subjects, chapters, files)
 * @route   GET /api/catalog
 * @access  Public
 */
router.get('/', async (req, res, next) => {
    try {
        const forceRefresh = req.query.refresh === '1';
        const state = await catalogStore.getCatalog(forceRefresh);
        const etag = `"v${Number(state.catalog_version || 0)}"`;
        setNoStoreHeaders(res, state.catalog_version);

        if (req.headers['if-none-match'] === etag && state.catalog_version > 0) {
            return res.status(304).end();
        }

        const sinceVersion = Number(req.query.sinceVersion);
        if (
            Number.isInteger(sinceVersion) &&
            sinceVersion > 0 &&
            state.catalog_version > 0 &&
            sinceVersion === state.catalog_version
        ) {
            return res.status(200).json({
                success: true,
                unchanged: true,
                catalog_version: state.catalog_version,
                updated_at: state.updated_at,
                updated_by: state.updated_by
            });
        }

        return res.status(200).json({
            success: true,
            unchanged: false,
            catalog_version: state.catalog_version,
            updated_at: state.updated_at,
            updated_by: state.updated_by,
            catalog: state.catalog,
            data: state.catalog
        });
    } catch (err) {
        next(err);
    }
});

function metaOpts(req) {
    return {
        expectedVersion: req.body ? req.body.expectedVersion : undefined,
        forceOverwrite: Boolean(req.body && req.body.forceOverwrite),
        updatedBy: (req.user && req.user.username) || 'admin'
    };
}

// --- Branches (Admin only) ---
router.post('/branches', protect, requireAdmin, async (req, res, next) => {
    try {
        const result = await catalogStore.saveBranch(req.body || {}, metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

router.post('/branches/delete', protect, requireAdmin, async (req, res, next) => {
    try {
        const result = await catalogStore.deleteBranch(req.body && (req.body.code || req.body.id), metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

router.post('/branches/reorder', protect, requireAdmin, async (req, res, next) => {
    try {
        const result = await catalogStore.reorderBranches(req.body && (req.body.orderedCodes || req.body.orderedIds), metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

// --- Semesters (Admin only) ---
router.post('/semesters', protect, requireAdmin, async (req, res, next) => {
    try {
        const result = await catalogStore.saveSemester(req.body || {}, metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

router.post('/semesters/delete', protect, requireAdmin, async (req, res, next) => {
    try {
        const result = await catalogStore.deleteSemester(req.body && (req.body.id || req.body.name), metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

router.post('/semesters/reorder', protect, requireAdmin, async (req, res, next) => {
    try {
        const result = await catalogStore.reorderSemesters(req.body && req.body.orderedIds, metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

// --- Subjects (Admin only) ---
router.post('/subjects', protect, requireAdmin, async (req, res, next) => {
    try {
        const body = req.body || {};
        const payload = body.subject && typeof body.subject === 'object' ? { ...body.subject } : { ...body };
        const result = await catalogStore.saveSubject(payload, metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

router.post('/subjects/delete', protect, requireAdmin, async (req, res, next) => {
    try {
        const result = await catalogStore.deleteSubject({
            id: req.body && (req.body.id || req.body.subjectId),
            branchCode: req.body && req.body.branchCode
        }, metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

router.post('/subjects/reorder', protect, requireAdmin, async (req, res, next) => {
    try {
        const result = await catalogStore.reorderSubjects(req.body && req.body.orderedIds, metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

// --- Chapters / Units & Resource Files (Admin only) ---
router.post('/chapters', protect, requireAdmin, async (req, res, next) => {
    try {
        const body = req.body || {};
        const nested = body.chapter && typeof body.chapter === 'object' ? body.chapter : {};
        const payload = { ...nested, ...body };
        if (nested.id && !payload.id) payload.id = nested.id;
        if (nested.title && !payload.title) payload.title = nested.title;
        if (nested.name && !payload.name) payload.name = nested.name;
        const result = await catalogStore.saveChapter(payload, metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

router.post('/chapters/delete', protect, requireAdmin, async (req, res, next) => {
    try {
        const result = await catalogStore.deleteChapter({
            subjectId: req.body && req.body.subjectId,
            resourceType: req.body && req.body.resourceType,
            chapterId: req.body && req.body.chapterId
        }, metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

router.post('/chapters/reorder', protect, requireAdmin, async (req, res, next) => {
    try {
        const result = await catalogStore.reorderChapters({
            subjectId: req.body && req.body.subjectId,
            resourceType: req.body && req.body.resourceType,
            orderedIds: req.body && req.body.orderedIds
        }, metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

router.post('/files', protect, requireAdmin, async (req, res, next) => {
    try {
        const action = String((req.body && req.body.action) || 'attach').toLowerCase();
        if (action === 'remove') {
            const result = await catalogStore.removeChapterFile({
                subjectId: req.body.subjectId,
                resourceType: req.body.resourceType,
                chapterId: req.body.chapterId,
                view: req.body.view,
                docKey: req.body.docKey
            }, metaOpts(req));
            return handleMutationResult(res, result);
        }
        const result = await catalogStore.attachChapterFile({
            subjectId: req.body.subjectId,
            resourceType: req.body.resourceType,
            chapterId: req.body.chapterId,
            view: req.body.view,
            fileDoc: req.body.fileDoc || req.body.file,
            docKey: req.body.docKey
        }, metaOpts(req));
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

/**
 * @desc    Read global catalog & comments moderation settings
 * @route   GET /api/catalog/settings
 * @access  Public
 */
router.get('/settings', async (req, res, next) => {
    try {
        const result = await catalogStore.getSettings();
        setNoStoreHeaders(res, result.catalog_version);
        return res.status(200).json({
            success: true,
            catalog_version: result.catalog_version,
            updated_at: result.updated_at,
            updated_by: result.updated_by,
            settings: result.settings
        });
    } catch (err) {
        next(err);
    }
});

async function handleSaveSettings(req, res, next) {
    try {
        const result = await catalogStore.saveSettings(req.body || {}, metaOpts(req));
        if (result && result.validationError) {
            return res.status(400).json({ success: false, message: result.validationError });
        }
        if (result && result.conflict) {
            return handleMutationResult(res, result);
        }
        if (result && result.error) {
            return handleMutationResult(res, result);
        }
        setNoStoreHeaders(res, result.catalog_version);
        return res.status(200).json({
            success: true,
            catalog_version: result.catalog_version,
            updated_at: result.updated_at,
            updated_by: result.updated_by,
            settings: result.settings,
            catalog: result.catalog
        });
    } catch (err) {
        next(err);
    }
}

router.put('/settings', protect, requireAdmin, handleSaveSettings);
router.post('/settings', protect, requireAdmin, handleSaveSettings);

// --- Publish Full Catalog (Admin only) ---
router.post('/publish', protect, requireAdmin, async (req, res, next) => {
    try {
        const payload = req.body && (req.body.catalog || req.body.data || req.body);
        const result = await catalogStore.saveCatalogState({
            data: payload,
            expectedVersion: req.body && req.body.expectedVersion,
            forceOverwrite: Boolean(req.body && req.body.forceOverwrite),
            updatedBy: (req.user && req.user.username) || 'admin'
        });
        return handleMutationResult(res, result);
    } catch (err) { next(err); }
});

module.exports = router;
