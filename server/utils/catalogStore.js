const supabaseAdmin = require('../config/supabaseAdmin');

const BUCKET = 'academic-files';
const STATE_PATH = 'published_state/app_data.json';
const META_PATH = 'published_state/catalog_meta.json';

let cache = {
    version: 0,
    updatedAt: null,
    data: null,
    hydrated: false
};

let writeQueue = Promise.resolve();

function parsePositiveInt(val) {
    const num = Number(val);
    return Number.isInteger(num) && num >= 0 ? num : null;
}

async function downloadJsonFromStorage(filePath) {
    try {
        const storage = supabaseAdmin.storage && supabaseAdmin.storage.from(BUCKET);
        if (!storage || typeof storage.download !== 'function') return null;
        const { data: blobData, error } = await storage.download(`${filePath}?t=${Date.now()}`);
        if (error || !blobData) return null;
        const text = typeof blobData.text === 'function'
            ? await blobData.text()
            : Buffer.isBuffer(blobData)
                ? blobData.toString('utf-8')
                : String(blobData);
        const parsed = JSON.parse(text);
        return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch {
        return null;
    }
}

async function syncMetaTable(version, updatedAt) {
    try {
        await supabaseAdmin
            .from('catalog_meta')
            .upsert({
                id: 'global',
                catalog_version: version,
                updated_at: updatedAt
            });
    } catch {
        // Optional table: ignore if catalog_meta has not been created in Postgres yet
    }
}

async function readMetaTable() {
    try {
        const { data, error } = await supabaseAdmin
            .from('catalog_meta')
            .select('catalog_version, updated_at')
            .eq('id', 'global')
            .maybeSingle();
        if (!error && data && parsePositiveInt(data.catalog_version) !== null) {
            return {
                version: Number(data.catalog_version),
                updatedAt: data.updated_at || null
            };
        }
    } catch {
        // Ignore if table does not exist yet
    }
    return null;
}

async function uploadJsonToStorage(filePath, payload) {
    const storage = supabaseAdmin.storage && supabaseAdmin.storage.from(BUCKET);
    if (!storage || typeof storage.upload !== 'function') {
        return { error: { message: 'Supabase storage unavailable' } };
    }
    const buffer = Buffer.from(JSON.stringify(payload, null, 2), 'utf-8');
    return await storage.upload(filePath, buffer, {
        contentType: 'application/json',
        cacheControl: '0',
        upsert: true
    });
}

async function hydrateFromBackend(force = false) {
    if (cache.hydrated && !force) {
        return cache;
    }

    const [stateObj, metaObj, dbMeta] = await Promise.all([
        downloadJsonFromStorage(STATE_PATH),
        downloadJsonFromStorage(META_PATH),
        readMetaTable()
    ]);

    const stateVer = stateObj ? parsePositiveInt(stateObj.__catalog_version) : null;
    const metaVer = metaObj ? parsePositiveInt(metaObj.catalog_version) : null;
    const dbVer = dbMeta ? parsePositiveInt(dbMeta.version) : null;

    const candidates = [stateVer, metaVer, dbVer, cache.version].filter(v => v !== null && v > 0);
    const resolvedVersion = candidates.length > 0 ? Math.max(...candidates) : (stateObj ? 1 : 0);

    const resolvedUpdatedAt =
        (metaObj && metaObj.updated_at) ||
        (stateObj && stateObj.__updated_at) ||
        (dbMeta && dbMeta.updatedAt) ||
        cache.updatedAt ||
        new Date().toISOString();

    if (stateObj) {
        cache.data = {
            ...stateObj,
            __catalog_version: resolvedVersion,
            __updated_at: resolvedUpdatedAt
        };
    }

    cache.version = resolvedVersion;
    cache.updatedAt = resolvedUpdatedAt;
    cache.hydrated = true;

    return cache;
}

async function getVersionMeta(forceRefresh = false) {
    const state = await hydrateFromBackend(forceRefresh);
    return {
        catalog_version: state.version || 0,
        updated_at: state.updatedAt || new Date().toISOString()
    };
}

async function getCatalog(forceRefresh = false) {
    const state = await hydrateFromBackend(forceRefresh);
    return {
        catalog_version: state.version || 0,
        updated_at: state.updatedAt || new Date().toISOString(),
        data: state.data || {}
    };
}

function enqueueWrite(taskFn) {
    const run = writeQueue.then(taskFn, taskFn);
    writeQueue = run.catch(() => {});
    return run;
}

async function saveCatalogState({ data, expectedVersion, forceOverwrite = false }) {
    return enqueueWrite(async () => {
        const current = await hydrateFromBackend(false);
        const currentVersion = current.version || 0;
        const parsedExpected = parsePositiveInt(expectedVersion);

        if (parsedExpected !== null && parsedExpected < currentVersion && !forceOverwrite) {
            return {
                conflict: true,
                serverVersion: currentVersion,
                updatedAt: current.updatedAt,
                latestData: current.data || {}
            };
        }

        const nextVersion = currentVersion + 1;
        const updatedAt = new Date().toISOString();
        const cleanData = (data && typeof data === 'object') ? { ...data } : {};
        cleanData.__catalog_version = nextVersion;
        cleanData.__updated_at = updatedAt;

        const { data: uploadData, error } = await uploadJsonToStorage(STATE_PATH, cleanData);
        if (error) {
            return { error };
        }

        await Promise.all([
            uploadJsonToStorage(META_PATH, { catalog_version: nextVersion, updated_at: updatedAt }),
            syncMetaTable(nextVersion, updatedAt)
        ]);

        cache = {
            version: nextVersion,
            updatedAt,
            data: cleanData,
            hydrated: true
        };

        return {
            conflict: false,
            catalog_version: nextVersion,
            updated_at: updatedAt,
            data: uploadData || cleanData
        };
    });
}

async function bumpMetaVersion() {
    return enqueueWrite(async () => {
        const current = await hydrateFromBackend(false);
        const nextVersion = (current.version || 0) + 1;
        const updatedAt = new Date().toISOString();

        const nextData = current.data
            ? { ...current.data, __catalog_version: nextVersion, __updated_at: updatedAt }
            : null;

        await Promise.all([
            uploadJsonToStorage(META_PATH, { catalog_version: nextVersion, updated_at: updatedAt }),
            nextData ? uploadJsonToStorage(STATE_PATH, nextData) : Promise.resolve(),
            syncMetaTable(nextVersion, updatedAt)
        ]);

        cache = {
            version: nextVersion,
            updatedAt,
            data: nextData,
            hydrated: true
        };

        return {
            catalog_version: nextVersion,
            updated_at: updatedAt
        };
    });
}

function resetForTests() {
    cache = {
        version: 0,
        updatedAt: null,
        data: null,
        hydrated: false
    };
    writeQueue = Promise.resolve();
}

module.exports = {
    getVersionMeta,
    getCatalog,
    saveCatalogState,
    bumpMetaVersion,
    resetForTests
};
