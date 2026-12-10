const express = require('express');
const router = express.Router();
const catalogStore = require('../utils/catalogStore');

function setNoStoreHeaders(res, version) {
    res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'Surrogate-Control': 'no-store',
        'ETag': `"v${Number(version || 0)}"`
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
            updated_at: meta.updated_at
        });
    } catch (err) {
        next(err);
    }
});

/**
 * @desc    Get authoritative published catalog snapshot with version & timestamp
 * @route   GET /api/catalog
 * @access  Public
 */
router.get('/', async (req, res, next) => {
    try {
        const forceRefresh = req.query.refresh === '1';
        const catalog = await catalogStore.getCatalog(forceRefresh);
        const etag = `"v${Number(catalog.catalog_version || 0)}"`;
        setNoStoreHeaders(res, catalog.catalog_version);

        if (req.headers['if-none-match'] === etag && catalog.catalog_version > 0) {
            return res.status(304).end();
        }

        const sinceVersion = Number(req.query.sinceVersion);
        if (
            Number.isInteger(sinceVersion) &&
            sinceVersion > 0 &&
            catalog.catalog_version > 0 &&
            sinceVersion === catalog.catalog_version
        ) {
            return res.status(200).json({
                success: true,
                unchanged: true,
                catalog_version: catalog.catalog_version,
                updated_at: catalog.updated_at
            });
        }

        return res.status(200).json({
            success: true,
            unchanged: false,
            catalog_version: catalog.catalog_version,
            updated_at: catalog.updated_at,
            data: catalog.data
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
