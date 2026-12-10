'use strict';

/**
 * Engineering Notes Hub - Database Catalog Migration & Verification CLI
 * Usage:
 *   node utils/migrateCatalog.js [--dry-run] [--input path/to/app_data.json]
 *
 * Migrates legacy published_state/app_data.json into structured Supabase tables
 * (branches, semesters, subjects, catalog_meta) + published_state/catalog.json,
 * and verifies item counts before exiting.
 */

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const { migrateLegacyAppDataToCatalogV2, extractCatalogCounts } = require('./catalogSchema');
const catalogStore = require('./catalogStore');

async function main() {
    const args = process.argv.slice(2);
    const dryRun = args.includes('--dry-run');
    const inputIdx = args.indexOf('--input');
    const inputPath = inputIdx >= 0 ? args[inputIdx + 1] : null;

    let legacyData = null;

    if (inputPath) {
        const resolved = path.resolve(inputPath);
        legacyData = JSON.parse(fs.readFileSync(resolved, 'utf-8'));
        console.log(`[Migrate] Loaded legacy JSON from ${resolved}`);
    } else {
        const url = `${process.env.SUPABASE_URL || 'https://qkasthiyysuussaxtkzi.supabase.co'}/storage/v1/object/public/academic-files/published_state/app_data.json?t=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) {
            throw new Error(`Failed to fetch published_state/app_data.json (HTTP ${res.status})`);
        }
        legacyData = await res.json();
        console.log('[Migrate] Fetched live published_state/app_data.json');
    }

    const legacyDocCount = Object.keys(legacyData).filter(k => k.startsWith('doc_upload_')).length;
    const migrated = migrateLegacyAppDataToCatalogV2(legacyData, { updatedBy: 'migrateCatalog' });
    const counts = extractCatalogCounts(migrated);

    console.log('[Migrate] Source legacy doc_upload_* keys:', legacyDocCount);
    console.log('[Migrate] Normalized Catalog v2 counts:', JSON.stringify(counts, null, 2));

    if (counts.totalDocsMapEntries < legacyDocCount) {
        throw new Error(`Verification failed: legacy docs=${legacyDocCount}, migrated docs=${counts.totalDocsMapEntries}`);
    }
    if (counts.subjects === 0 || counts.branches === 0) {
        throw new Error('Verification failed: migrated catalog has 0 subjects or 0 branches');
    }

    if (dryRun) {
        console.log('[Migrate] --dry-run complete. Counts verified without writing to DB.');
        return;
    }

    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        throw new Error('SUPABASE_SERVICE_ROLE_KEY is required in server/.env to write to Supabase.');
    }

    const saved = await catalogStore.saveCatalogState({
        data: migrated,
        forceOverwrite: true,
        updatedBy: 'migrateCatalog'
    });

    if (saved.error) {
        throw new Error(saved.error.message || 'Failed saving catalog');
    }

    const verified = await catalogStore.getCatalog(true);
    const verifiedCounts = extractCatalogCounts(verified.catalog);
    console.log('[Migrate] Persisted catalog_version:', verified.catalog_version);
    console.log('[Migrate] Verified stored DB/Storage counts:', JSON.stringify(verifiedCounts, null, 2));

    if (verifiedCounts.subjects !== counts.subjects || verifiedCounts.totalDocsMapEntries !== counts.totalDocsMapEntries) {
        throw new Error('Post-write count mismatch!');
    }

    console.log('[Migrate] Migration and count verification succeeded.');
}

if (require.main === module) {
    main().catch((err) => {
        console.error('[Migrate] FAILED:', err.message);
        process.exit(1);
    });
}

module.exports = { main };
