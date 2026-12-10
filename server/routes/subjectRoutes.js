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

        const actor = (req.user && req.user.username) || 'admin';
        const expectedVersion = req.body.expectedVersion;
        const forceOverwrite = Boolean(req.body.forceOverwrite);

        let result;
        if (req.body.exportData) {
            result = await catalogStore.saveCatalogState({
                data: req.body.exportData,
                expectedVersion,
                forceOverwrite,
                updatedBy: actor
            });
        } else {
            result = await catalogStore.saveSubject(subjectData, {
                expectedVersion,
                forceOverwrite,
                updatedBy: actor
            });
        }

        if (result && result.validationError) {
            return res.status(400).json({ success: false, message: result.validationError });
        }
        if (result && result.conflict) {
            return res.status(409).json({
                success: false,
                code: 'VERSION_CONFLICT',
                message: `Catalog updated to v${result.serverVersion} by ${result.updatedBy || 'another session'}. Reload latest changes first.`,
                serverVersion: result.serverVersion,
                updatedAt: result.updatedAt,
                updatedBy: result.updatedBy,
                latestData: result.latestCatalog
            });
        }
        if (result && result.error) {
            return res.status(500).json({ success: false, message: result.error.message });
        }

        try {
            await supabaseAdmin.from('subjects').upsert({
                id: subjectData.id || subjectData.code,
                title: subjectData.title,
                semester: subjectData.semester,
                branches: subjectData.branches,
                resources: subjectData.resources
            });
        } catch {
            // Best-effort sync
        }

        res.status(200).json({
            success: true,
            message: 'Subject saved successfully.',
            catalog_version: result.catalog_version,
            updated_at: result.updated_at,
            updated_by: result.updated_by,
            catalog: result.catalog,
            data: subjectData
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
        const { id, subjectId, branchCode } = req.body;
        const targetId = id || subjectId;

        if (!targetId) {
            return res.status(400).json({ success: false, message: 'Subject ID required' });
        }

        const actor = (req.user && req.user.username) || 'admin';
        const expectedVersion = req.body.expectedVersion;
        const forceOverwrite = Boolean(req.body.forceOverwrite);

        let result;
        if (req.body.exportData) {
            result = await catalogStore.saveCatalogState({
                data: req.body.exportData,
                expectedVersion,
                forceOverwrite,
                updatedBy: actor
            });
        } else {
            result = await catalogStore.deleteSubject({ id: targetId, branchCode }, {
                expectedVersion,
                forceOverwrite,
                updatedBy: actor
            });
        }

        if (result && result.conflict) {
            return res.status(409).json({
                success: false,
                code: 'VERSION_CONFLICT',
                message: `Catalog updated to v${result.serverVersion} by ${result.updatedBy || 'another session'}. Reload latest changes first.`,
                serverVersion: result.serverVersion,
                updatedAt: result.updatedAt,
                updatedBy: result.updatedBy,
                latestData: result.latestCatalog
            });
        }

        try {
            if (!branchCode || branchCode === 'ALL') {
                await supabaseAdmin.from('subjects').delete().eq('id', targetId);
            }
        } catch {
            // Ignore if subjects table missing
        }

        res.status(200).json({
            success: true,
            message: 'Subject deleted successfully.',
            catalog_version: result.catalog_version,
            updated_at: result.updated_at,
            updated_by: result.updated_by,
            catalog: result.catalog,
            id: targetId
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
