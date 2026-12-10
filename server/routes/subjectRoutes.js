const express = require('express');
const router = express.Router();
const supabaseAdmin = require('../config/supabaseAdmin');
const { protect, requireAdmin } = require('../middleware/authMiddleware');
const catalogStore = require('../utils/catalogStore');

/**
 * @desc    Upsert subject (Save / Update subject)
 * @route   POST /api/subjects/upsert
 * @access  Protected (Admin only)
 */
router.post('/upsert', protect, requireAdmin, async (req, res, next) => {
    try {
        const subjectData = req.body.subject || req.body;
        if (!subjectData || (!subjectData.id && !subjectData.code && !subjectData.title)) {
            return res.status(400).json({ success: false, message: 'Invalid subject payload' });
        }

        // 1. Check conflict & sync global state app_data.json if state payload provided
        let meta = null;
        if (req.body.exportData) {
            const stateResult = await catalogStore.saveCatalogState({
                data: req.body.exportData,
                expectedVersion: req.body.expectedVersion,
                forceOverwrite: Boolean(req.body.forceOverwrite)
            });
            if (stateResult.conflict) {
                return res.status(409).json({
                    success: false,
                    code: 'VERSION_CONFLICT',
                    message: `Catalog updated to v${stateResult.serverVersion} by another session. Reload latest changes first.`,
                    serverVersion: stateResult.serverVersion,
                    updatedAt: stateResult.updatedAt,
                    latestData: stateResult.latestData
                });
            }
            if (stateResult.error) {
                console.warn('[SubjectRoutes] Warning publishing state to storage:', stateResult.error.message);
            } else {
                meta = { catalog_version: stateResult.catalog_version, updated_at: stateResult.updated_at };
            }
        }

        // 2. Optionally upsert into public.subjects table if created in DB
        let dbData = null;
        try {
            const { data, error } = await supabaseAdmin
                .from('subjects')
                .upsert(subjectData)
                .select();
            if (!error) dbData = data;
        } catch {
            // Ignore if subjects table does not exist in DB schema
        }

        if (!meta) {
            meta = await catalogStore.bumpMetaVersion();
        }

        res.status(200).json({
            success: true,
            message: 'Subject saved successfully through backend proxy.',
            catalog_version: meta.catalog_version,
            updated_at: meta.updated_at,
            data: dbData || subjectData
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Delete subject
 * @route   POST /api/subjects/delete
 * @access  Protected (Admin only)
 */
router.post('/delete', protect, requireAdmin, async (req, res, next) => {
    try {
        const { id, subjectId } = req.body;
        const targetId = id || subjectId;

        if (!targetId) {
            return res.status(400).json({ success: false, message: 'Subject ID required' });
        }

        // 1. Check conflict & sync global state app_data.json if state payload provided
        let meta = null;
        if (req.body.exportData) {
            const stateResult = await catalogStore.saveCatalogState({
                data: req.body.exportData,
                expectedVersion: req.body.expectedVersion,
                forceOverwrite: Boolean(req.body.forceOverwrite)
            });
            if (stateResult.conflict) {
                return res.status(409).json({
                    success: false,
                    code: 'VERSION_CONFLICT',
                    message: `Catalog updated to v${stateResult.serverVersion} by another session. Reload latest changes first.`,
                    serverVersion: stateResult.serverVersion,
                    updatedAt: stateResult.updatedAt,
                    latestData: stateResult.latestData
                });
            }
            if (!stateResult.error) {
                meta = { catalog_version: stateResult.catalog_version, updated_at: stateResult.updated_at };
            }
        }

        // 2. Delete from subjects table if exists
        try {
            await supabaseAdmin
                .from('subjects')
                .delete()
                .eq('id', targetId);
        } catch {
            // Ignore if subjects table does not exist
        }

        if (!meta) {
            meta = await catalogStore.bumpMetaVersion();
        }

        res.status(200).json({
            success: true,
            message: 'Subject deleted successfully through backend proxy.',
            catalog_version: meta.catalog_version,
            updated_at: meta.updated_at,
            id: targetId
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
