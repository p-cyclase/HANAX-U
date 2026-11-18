/**
 * settings-storage.js - HANAX-U のブラウザ保存処理
 *
 * localStorageとの入出力と話者マッピング履歴の整形を扱う。
 * DOMの読み書きや、いつ保存するかの判断はUI側に残す。
 */

const HANAX_SETTINGS_STORAGE = (() => {
    const settingsKey = 'hanax-u-settings-v1';
    const mappingHistoryKey = 'hanax-u-mapping-history-v1';
    const maxMappingHistoryPerSpeaker = 5;

    function readStoredValue(storage, key, fallback) {
        try {
            const raw = storage.getItem(key);
            if (!raw) return fallback;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : fallback;
        } catch (error) {
            console.warn('保存済み設定を読み込めませんでした。', error);
            return fallback;
        }
    }

    function writeStoredValue(storage, key, value) {
        try {
            storage.setItem(key, JSON.stringify(value));
        } catch (error) {
            console.warn('設定を保存できませんでした。', error);
        }
    }

    function loadSettings(storage) {
        return readStoredValue(storage, settingsKey, {});
    }

    function saveSettings(storage, settings) {
        writeStoredValue(storage, settingsKey, settings);
    }

    function loadMappingHistory(storage) {
        return readStoredValue(storage, mappingHistoryKey, {});
    }

    function saveMappingHistory(storage, mappingHistory) {
        writeStoredValue(storage, mappingHistoryKey, mappingHistory);
    }

    function getMappingHistory(mappingHistory, speakerId) {
        const history = mappingHistory?.[speakerId];
        if (!Array.isArray(history)) return [];

        const singers = new Set();
        return history.filter(entry => {
            if (!entry || typeof entry.singer !== 'string' || singers.has(entry.singer)) {
                return false;
            }
            singers.add(entry.singer);
            return true;
        });
    }

    function rememberMapping(mappingHistory, speakerId, mapping) {
        const existing = getMappingHistory(mappingHistory, speakerId);
        const withoutSameSinger = existing.filter(entry => entry.singer !== mapping.singer);
        return {
            ...(mappingHistory && typeof mappingHistory === 'object' ? mappingHistory : {}),
            [speakerId]: [mapping, ...withoutSameSinger].slice(0, maxMappingHistoryPerSpeaker)
        };
    }

    return Object.freeze({
        settingsKey,
        mappingHistoryKey,
        maxMappingHistoryPerSpeaker,
        loadSettings,
        saveSettings,
        loadMappingHistory,
        saveMappingHistory,
        getMappingHistory,
        rememberMapping
    });
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = HANAX_SETTINGS_STORAGE;
}
