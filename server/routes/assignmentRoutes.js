const express = require('express');
const path = require('path');
const crypto = require('crypto');
const router = express.Router();
const multer = require('multer');
const supabaseAdmin = require('../config/supabaseAdmin');
const { protect, requireAdmin } = require('../middleware/authMiddleware');
const { verifyToken } = require('../utils/tokenUtils');
const catalogStore = require('../utils/catalogStore');

async function resolveOptionalAdmin(req) {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
        const token = authHeader.split(' ')[1];
        if (!token) return false;
        const decoded = verifyToken(token);
        const username = decoded ? (decoded.username || decoded.id) : null;
        if (!username) return false;
        const { data: users, error } = await supabaseAdmin
            .from('users')
            .select('username, is_admin')
            .eq('username', username);
        if (error || !Array.isArray(users) || users.length === 0) return false;
        return Boolean(users[0].is_admin);
    } catch {
        return false;
    }
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB
const METRIC_DEDUPE_CACHE = new Map();
const METRIC_DEDUPE_VIEW_MS = 3000;
const METRIC_DEDUPE_DOWNLOAD_MS = 450;

function pruneMetricCache(now) {
    if (METRIC_DEDUPE_CACHE.size < 500) return;
    for (const [k, exp] of METRIC_DEDUPE_CACHE.entries()) {
        if (exp <= now) METRIC_DEDUPE_CACHE.delete(k);
    }
}

/**
 * Inspect magic bytes to verify actual file format (rejects HTML, SVG, scripts, etc.)
 */
function detectSafeFileType(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 8) return null;

    // PDF: %PDF-
    if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
        return { ext: 'pdf', mime: 'application/pdf' };
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47 &&
        buffer[4] === 0x0D && buffer[5] === 0x0A && buffer[6] === 0x1A && buffer[7] === 0x0A
    ) {
        return { ext: 'png', mime: 'image/png' };
    }
    // JPEG: FF D8 FF
    if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
        return { ext: 'jpg', mime: 'image/jpeg' };
    }
    // WEBP: RIFF....WEBP
    if (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
        return { ext: 'webp', mime: 'image/webp' };
    }

    return null;
}

/**
 * Build a server-generated, traversal-proof storage path
 */
function buildServerStoragePath(body, verifiedExt) {
    const rawHint = String((body && (body.path || body.storagePath)) || '');
    const prefixMatch = rawHint.match(/^(notes|question_bank|assignments)\/([a-zA-Z0-9_-]{1,40})\/([a-zA-Z0-9_-]{1,64})(?:\/(questions|answers|solutions|notes))?(?:\/|$)/);

    let folder = 'uploads/general';
    if (prefixMatch) {
        const [, category, subjectKey, unitId, docType] = prefixMatch;
        folder = docType
            ? `${category}/${subjectKey}/${unitId}/${docType}`
            : `${category}/${subjectKey}/${unitId}`;
    } else {
        const cat = /^(notes|question_bank|assignments)$/.test(String(body?.category || '')) ? body.category : 'uploads';
        const subj = /^[a-zA-Z0-9_-]{1,40}$/.test(String(body?.subjectKey || '')) ? body.subjectKey : 'general';
        folder = `${cat}/${subj}`;
    }

    const uniqueName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${verifiedExt}`;
    return `${folder}/${uniqueName}`;
}

// Configure multer memory storage (limit 10MB + strict extension/MIME allowlist)
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES },
    fileFilter(req, file, cb) {
        const ext = path.extname(String(file.originalname || '')).toLowerCase();
        const mime = String(file.mimetype || '').toLowerCase();
        if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIMES.has(mime)) {
            const err = new Error('Invalid file type. Only PDF, PNG, JPG, and WEBP files are allowed.');
            err.statusCode = 400;
            return cb(err);
        }
        cb(null, true);
    }
});

/**
 * @desc    Upload academic file (PDF/Safe Image) to Supabase Storage
 * @route   POST /api/assignments/upload
 * @access  Protected (Admin only)
 */
router.post('/upload', protect, requireAdmin, upload.single('file'), async (req, res, next) => {
    try {
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ success: false, message: 'No file provided' });
        }

        const detected = detectSafeFileType(req.file.buffer);
        if (!detected) {
            return res.status(400).json({
                success: false,
                message: 'File content failed validation. Only valid PDF, PNG, JPG, and WEBP files are allowed.'
            });
        }

        const storagePath = buildServerStoragePath(req.body, detected.ext);

        const { data, error } = await supabaseAdmin.storage
            .from('academic-files')
            .upload(storagePath, req.file.buffer, {
                contentType: detected.mime,
                upsert: false
            });

        if (error) {
            console.error('[AssignmentRoutes] Supabase storage upload error:', error.message || error);
            return res.status(500).json({ success: false, message: error.message || 'Supabase storage upload failed' });
        }

        const { data: urlData } = supabaseAdmin.storage
            .from('academic-files')
            .getPublicUrl(storagePath);

        const meta = await catalogStore.getVersionMeta(false);

        res.status(200).json({
            success: true,
            path: storagePath,
            publicUrl: urlData ? urlData.publicUrl : null,
            catalog_version: meta.catalog_version,
            updated_at: meta.updated_at,
            updated_by: meta.updated_by,
            data
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Delete academic file from Supabase Storage
 * @route   POST /api/assignments/delete-file
 * @access  Protected (Admin only)
 */
router.post('/delete-file', protect, requireAdmin, async (req, res, next) => {
    try {
        const filePath = String(req.body.path || '').trim();
        if (!filePath || filePath.includes('..') || !/^(notes|question_bank|assignments|uploads)\//.test(filePath)) {
            return res.status(400).json({ success: false, message: 'Invalid academic file path' });
        }

        const { data, error } = await supabaseAdmin.storage
            .from('academic-files')
            .remove([filePath]);

        if (error) {
            console.error('[AssignmentRoutes] Supabase storage remove error:', error);
            return res.status(500).json({ success: false, message: error.message });
        }

        const meta = await catalogStore.getVersionMeta(false);

        res.status(200).json({
            success: true,
            catalog_version: meta.catalog_version,
            updated_at: meta.updated_at,
            updated_by: meta.updated_by,
            data
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Upsert assignment row into public.assignments
 * @route   POST /api/assignments/upsert
 * @access  Protected (Admin only)
 */
router.post('/upsert', protect, requireAdmin, async (req, res, next) => {
    try {
        const assignmentData = { ...req.body };
        if (!assignmentData || (!assignmentData.id && !assignmentData.title)) {
            return res.status(400).json({ success: false, message: 'Invalid assignment data' });
        }

        if (assignmentData.id) {
            try {
                const { data: existingRow } = await supabaseAdmin
                    .from('assignments')
                    .select('id, views, downloads')
                    .eq('id', String(assignmentData.id))
                    .maybeSingle();
                if (existingRow) {
                    assignmentData.views = Math.max(Number(assignmentData.views) || 0, Number(existingRow.views) || 0);
                    assignmentData.downloads = Math.max(Number(assignmentData.downloads) || 0, Number(existingRow.downloads) || 0);
                }
            } catch {
                // Keep incoming values if row read fails
            }
        }

        const { data, error } = await supabaseAdmin
            .from('assignments')
            .upsert(assignmentData)
            .select();

        if (error) {
            console.error('[AssignmentRoutes] Supabase assignments upsert error:', error);
            return res.status(500).json({ success: false, message: error.message });
        }

        const actor = (req.user && req.user.username) || 'admin';
        const meta = await catalogStore.upsertAssignmentInCatalog(assignmentData, { updatedBy: actor });

        res.status(200).json({
            success: true,
            catalog_version: meta.catalog_version,
            updated_at: meta.updated_at,
            updated_by: meta.updated_by,
            catalog: meta.catalog || null,
            data
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Reorder assignments in catalog (and persist order metadata)
 * @route   POST /api/assignments/reorder
 * @access  Protected (Admin only)
 */
router.post('/reorder', protect, requireAdmin, async (req, res, next) => {
    try {
        const { subjectKey, orderedIds, expectedVersion, forceOverwrite } = req.body || {};
        if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
            return res.status(400).json({ success: false, message: 'orderedIds array is required' });
        }

        const actor = (req.user && req.user.username) || 'admin';
        const result = await catalogStore.reorderAssignments(
            { subjectKey, orderedIds },
            { expectedVersion, forceOverwrite: Boolean(forceOverwrite), updatedBy: actor }
        );

        if (result && result.validationError) {
            return res.status(400).json({ success: false, message: result.validationError });
        }
        if (result && result.conflict) {
            return res.status(409).json({
                success: false,
                code: 'VERSION_CONFLICT',
                message: `Newer catalog changes (v${result.serverVersion}) were published by ${result.updatedBy || 'another session'}.`,
                serverVersion: result.serverVersion,
                latestData: result.latestCatalog
            });
        }

        res.status(200).json({
            success: true,
            catalog_version: result.catalog_version,
            updated_at: result.updated_at,
            updated_by: result.updated_by,
            catalog: result.catalog || null
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Delete assignment row from public.assignments
 * @route   POST /api/assignments/delete
 * @access  Protected (Admin only)
 */
router.post('/delete', protect, requireAdmin, async (req, res, next) => {
    try {
        const { id } = req.body;
        if (!id) {
            return res.status(400).json({ success: false, message: 'Assignment ID required' });
        }

        const { data, error } = await supabaseAdmin
            .from('assignments')
            .delete()
            .eq('id', id);

        if (error) {
            console.error('[AssignmentRoutes] Supabase assignments delete error:', error);
            return res.status(500).json({ success: false, message: error.message });
        }

        const actor = (req.user && req.user.username) || 'admin';
        const meta = await catalogStore.deleteAssignmentFromCatalog(id, { updatedBy: actor });

        res.status(200).json({
            success: true,
            catalog_version: meta.catalog_version,
            updated_at: meta.updated_at,
            updated_by: meta.updated_by,
            catalog: meta.catalog || null,
            data
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Publish application global state to published_state/app_data.json
 * @route   POST /api/assignments/publish-state
 * @access  Protected (Admin only)
 */
router.post('/publish-state', protect, requireAdmin, async (req, res, next) => {
    try {
        const statePayload = (req.body && req.body.data && typeof req.body.data === 'object')
            ? req.body.data
            : req.body;
        const expectedVersion = req.body ? req.body.expectedVersion : undefined;
        const forceOverwrite = Boolean(req.body && req.body.forceOverwrite);

        const result = await catalogStore.saveCatalogState({
            data: statePayload,
            expectedVersion,
            forceOverwrite,
            updatedBy: (req.user && req.user.username) || 'admin'
        });

        if (result.conflict) {
            return res.status(409).json({
                success: false,
                code: 'VERSION_CONFLICT',
                message: `Newer catalog changes (v${result.serverVersion}) were published by ${result.updatedBy || 'another session'}. Reload latest changes before publishing.`,
                serverVersion: result.serverVersion,
                updatedAt: result.updatedAt,
                updatedBy: result.updatedBy,
                latestData: result.latestCatalog
            });
        }

        if (result.error) {
            console.error('[AssignmentRoutes] Publish state error:', result.error);
            return res.status(500).json({ success: false, message: result.error.message });
        }

        res.status(200).json({
            success: true,
            catalog_version: result.catalog_version,
            updated_at: result.updated_at,
            updated_by: result.updated_by,
            data: result.catalog
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Read current assignment view/download counters
 * @route   GET /api/assignments/metrics
 * @access  Public
 */
router.get('/metrics', async (req, res, next) => {
    try {
        const rawSubjects = String(req.query.subject || req.query.subjects || '').trim();
        const subjectKeys = rawSubjects
            ? rawSubjects.split(',').map(s => s.trim()).filter(Boolean)
            : [];
        const metrics = await catalogStore.getAssignmentMetrics(subjectKeys);
        res.set({
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0'
        });
        return res.status(200).json({
            success: true,
            metrics
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Safely increment assignment view or download counter (public, strict whitelist)
 * @route   POST /api/assignments/metric
 * @access  Public
 */
router.post('/metric', async (req, res, next) => {
    try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const allowedKeys = new Set(['id', 'metric', 'slot', 'sessionId']);
        const hasUnexpectedFields = Object.keys(body).some(k => !allowedKeys.has(k));
        if (hasUnexpectedFields) {
            return res.status(400).json({
                success: false,
                message: 'Only id and metric fields are allowed on metric updates.'
            });
        }

        const id = String(body.id || '').trim();
        const metric = String(body.metric || '').trim().toLowerCase();
        const rawSlot = String(body.slot || 'default').trim().toLowerCase();
        const slot = ['question', 'answer', 'default'].includes(rawSlot) ? rawSlot : 'default';

        if (!id || !/^[a-zA-Z0-9._-]{1,120}$/.test(id)) {
            return res.status(400).json({ success: false, message: 'Valid assignment ID is required.' });
        }
        if (metric !== 'view' && metric !== 'download') {
            return res.status(400).json({ success: false, message: 'Metric must be "view" or "download".' });
        }

        const now = Date.now();
        pruneMetricCache(now);
        const clientSession = String(body.sessionId || req.headers['x-client-session'] || '').trim().slice(0, 64);
        const rawIp = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.ip || 'unknown';
        const ip = String(rawIp).split(',')[0].trim();
        const dedupeWindow = metric === 'view' ? METRIC_DEDUPE_VIEW_MS : METRIC_DEDUPE_DOWNLOAD_MS;
        const dedupeKey = `${ip}:${clientSession || 'anon'}:${id}:${metric}:${slot}`;
        const existingExpiry = METRIC_DEDUPE_CACHE.get(dedupeKey) || 0;

        res.set({
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0'
        });

        if (existingExpiry > now) {
            const metrics = await catalogStore.getAssignmentMetrics([]);
            const cur = metrics[id] || { views: 0, downloads: 0, questionViews: 0, questionDownloads: 0, solutionViews: 0, solutionDownloads: 0 };
            return res.status(200).json({
                success: true,
                deduped: true,
                id,
                views: cur.views,
                downloads: cur.downloads,
                questionViews: cur.questionViews,
                questionDownloads: cur.questionDownloads,
                solutionViews: cur.solutionViews,
                solutionDownloads: cur.solutionDownloads
            });
        }

        METRIC_DEDUPE_CACHE.set(dedupeKey, now + dedupeWindow);
        const result = await catalogStore.incrementAssignmentMetric({ id, metric, slot });

        if (result && result.validationError) {
            return res.status(400).json({ success: false, message: result.validationError });
        }
        if (result && result.notFound) {
            return res.status(404).json({ success: false, message: 'Assignment not found.' });
        }
        if (result && result.error) {
            return res.status(500).json({ success: false, message: result.error.message || 'Failed to update metric.' });
        }

        return res.status(200).json({
            success: true,
            deduped: false,
            id: result.id,
            views: result.views,
            downloads: result.downloads,
            questionViews: result.questionViews,
            questionDownloads: result.questionDownloads,
            solutionViews: result.solutionViews,
            solutionDownloads: result.solutionDownloads
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Read assignment comments + current comment settings (pending included for admins)
 * @route   GET /api/assignments/comments
 * @access  Public (Admin token enables pending review items)
 */
router.get('/comments', async (req, res, next) => {
    try {
        const id = String(req.query.id || '').trim();
        const rawSubjects = String(req.query.subject || req.query.subjects || '').trim();
        const rawSlot = String(req.query.slot || '').trim().toLowerCase();
        if (rawSlot && !['all', 'question', 'solution', 'answer', 'sol'].includes(rawSlot)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid slot filter. Expected "question" or "solution".'
            });
        }
        const subjectKeys = rawSubjects
            ? rawSubjects.split(',').map(s => s.trim()).filter(Boolean)
            : [];
        const includePending = await resolveOptionalAdmin(req);
        const result = await catalogStore.getAssignmentComments({
            id,
            subjectKeys,
            slot: rawSlot === 'all' ? '' : rawSlot,
            includePending
        });
        res.set({
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0'
        });
        return res.status(200).json({
            success: true,
            commentsByAssignment: result.commentsByAssignment,
            commentsBySlot: result.commentsBySlot,
            settings: result.settings
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Post a student/public assignment comment (strict whitelist + server spam protection)
 * @route   POST /api/assignments/comment
 * @access  Public
 */
router.post('/comment', async (req, res, next) => {
    try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const allowedKeys = new Set(['id', 'name', 'text', 'slot', 'sessionId']);
        const hasUnexpectedFields = Object.keys(body).some(k => !allowedKeys.has(k));
        if (hasUnexpectedFields) {
            return res.status(400).json({
                success: false,
                message: 'Only id, name, text, slot, and sessionId fields are allowed on comment posts.'
            });
        }

        const isAdminCaller = await resolveOptionalAdmin(req);
        const clientSession = String(body.sessionId || req.headers['x-client-session'] || '').trim().slice(0, 64);
        const rawIp = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.ip || 'unknown';
        const ip = String(rawIp).split(',')[0].trim();

        const result = await catalogStore.addAssignmentComment({
            id: body.id,
            name: body.name,
            text: body.text,
            slot: body.slot,
            ip,
            sessionId: clientSession,
            sessionKey: `${ip}:${clientSession || 'anon'}`,
            includePending: isAdminCaller,
            isAdmin: isAdminCaller
        });

        res.set({
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0'
        });

        if (result && result.validationError) {
            return res.status(400).json({ success: false, message: result.validationError });
        }
        if (result && result.disabled) {
            return res.status(403).json({ success: false, code: 'COMMENTS_DISABLED', message: result.message });
        }
        if (result && result.rateLimited) {
            if (result.retryAfterSeconds) {
                res.set('Retry-After', String(result.retryAfterSeconds));
            }
            return res.status(429).json({
                success: false,
                code: result.code || 'RATE_LIMITED',
                retryAfterSeconds: result.retryAfterSeconds || 0,
                message: result.message
            });
        }
        if (result && result.notFound) {
            return res.status(404).json({ success: false, message: 'Assignment not found.' });
        }
        if (result && result.error) {
            return res.status(500).json({ success: false, message: result.error.message || 'Failed to save comment.' });
        }

        return res.status(result.deduped ? 200 : 201).json({
            success: true,
            deduped: Boolean(result.deduped),
            id: result.id || String(body.id || '').trim(),
            slot: result.slot || 'question',
            comment: result.comment || null,
            pending: Boolean(result.pending),
            comments: result.comments || [],
            commentsBySlot: result.commentsBySlot || null,
            settings: result.settings || null,
            catalog_version: result.catalog_version,
            updated_at: result.updated_at,
            message: result.pending
                ? 'Comment submitted and held for admin review.'
                : 'Comment posted successfully!'
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Approve or delete an assignment comment (Admin moderation)
 * @route   POST /api/assignments/comment/approve | /api/assignments/comment/delete
 * @access  Protected (Admin only)
 */
async function handleModerateComment(action, req, res, next) {
    try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const result = await catalogStore.moderateAssignmentComment({
            id: body.id,
            commentId: body.commentId,
            action,
            updatedBy: (req.user && req.user.username) || 'admin'
        });
        if (result && result.validationError) {
            return res.status(400).json({ success: false, message: result.validationError });
        }
        if (result && result.notFound) {
            return res.status(404).json({ success: false, message: 'Assignment or comment not found.' });
        }
        if (result && result.error) {
            return res.status(500).json({ success: false, message: result.error.message || 'Failed to update comment.' });
        }
        return res.status(200).json({
            success: true,
            id: result.id,
            commentId: result.commentId,
            action: result.action,
            comments: result.comments,
            commentsBySlot: result.commentsBySlot || null,
            catalog_version: result.catalog_version,
            updated_at: result.updated_at
        });
    } catch (err) {
        next(err);
    }
}

router.post('/comment/approve', protect, requireAdmin, (req, res, next) => handleModerateComment('approve', req, res, next));
router.post('/comment/delete', protect, requireAdmin, (req, res, next) => handleModerateComment('delete', req, res, next));

module.exports = router;
