/**
 * prosody-importer.js - CINK / VOICEVOX を形式共通のプロソディへ正規化する。
 */

const HANAX_PROSODY_IMPORTER = (() => {
    function sanitizeText(text) {
        if (!text) return '';
        return String(text).replace(/\uFFFD/g, '').trim();
    }

    function importProject(data) {
        const lines = parseDialogueLines(data);
        if (!lines || lines.length === 0) {
            throw new Error('入力されたプロジェクト内に有効なセリフ（アクセント句）が見つかりませんでした。');
        }
        return { sourceFormat: isVoicevoxProject(data) ? 'voicevox' : 'coeiroink', lines };
    }

    function parseDialogueLines(data) {
        const lines = [];
        if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
            if (isVoicevoxProject(data)) {
                return parseVoicevoxDialogueLines(data);
            } else if (Array.isArray(data.textBoxes)) {
                data.textBoxes.forEach((textBox, index) => {
                    if (typeof textBox !== 'object' || textBox === null) return;
                    const rawText = textBox.text || textBox.plain_text || `Line_${String(index + 1).padStart(4, '0')}`;
                    const text = sanitizeText(rawText) || `Line_${String(index + 1).padStart(4, '0')}`;
                    const accentPhrases = normalizeAccentPhrases(textBox.prosodyDetail || textBox.accent_phrases || []);
                    lines.push({
                        ...extractSpeakerIdentity(textBox),
                        text,
                        accent_phrases: accentPhrases.length > 0 ? accentPhrases : makeAccentPhrasesFromText(text),
                        pause_len: textBox.pauseLength
                    });
                });
            } else if (data.audioQueryMap) {
                const queryMap = data.audioQueryMap || {};
                const textMap = data.textMap || {};
                const keys = data.audioKeys || Object.keys(queryMap);
                keys.forEach((key, index) => {
                    const query = queryMap[key] || {};
                    lines.push({
                        ...extractSpeakerIdentity(query),
                        text: sanitizeText(textMap[key] || query.text || `Line ${index + 1}`),
                        accent_phrases: normalizeAccentPhrases(query.accent_phrases || query.prosodyDetail)
                    });
                });
            } else if (data.accent_phrases || data.prosodyDetail) {
                lines.push(extractDialogueItem(data, 0));
            } else if (data.tracks || data.audio_items || data.block_list || data.speaker_blocks) {
                const blocks = data.tracks || data.audio_items || data.block_list || data.speaker_blocks || [];
                blocks.forEach((block, index) => lines.push(extractDialogueItem(block, index)));
            } else {
                Object.keys(data).forEach(key => {
                    const value = data[key];
                    if (value && typeof value === 'object' && (value.accent_phrases || value.prosodyDetail)) {
                        lines.push({
                            ...extractSpeakerIdentity(value),
                            text: sanitizeText(value.text || key),
                            accent_phrases: normalizeAccentPhrases(value.accent_phrases || value.prosodyDetail)
                        });
                    }
                });
            }
        } else if (Array.isArray(data)) {
            data.forEach((item, index) => {
                if (typeof item === 'object' && item !== null) lines.push(extractDialogueItem(item, index));
            });
        }
        return lines.filter(line => line && line.text && line.accent_phrases && line.accent_phrases.length > 0);
    }

    function isVoicevoxProject(data) {
        return Boolean(data && typeof data === 'object' && data.talk
            && Array.isArray(data.talk.audioKeys) && data.talk.audioItems && typeof data.talk.audioItems === 'object');
    }

    function parseVoicevoxDialogueLines(data) {
        const audioItems = data.talk.audioItems;
        return data.talk.audioKeys.map((key, index) => {
            const item = audioItems[key];
            if (!item || typeof item !== 'object') return null;
            const text = sanitizeText(item.text || `Line ${index + 1}`);
            const accentPhrases = normalizeVoicevoxAccentPhrases(item.query?.accentPhrases);
            return {
                ...extractVoicevoxSpeakerIdentity(item.voice),
                text,
                accent_phrases: accentPhrases.length > 0 ? accentPhrases : makeAccentPhrasesFromText(text)
            };
        }).filter(Boolean);
    }

    function extractVoicevoxSpeakerIdentity(voice) {
        const speakerId = sanitizeText(voice?.speakerId || '');
        const rawStyleId = voice?.styleId;
        const styleId = rawStyleId === undefined || rawStyleId === null || rawStyleId === '' ? null : rawStyleId;
        return {
            speaker_name: speakerId,
            speaker_uuid: speakerId,
            style_id: styleId,
            style_name: styleId === null ? '' : String(styleId),
            speaker_id: speakerId && styleId !== null ? `${speakerId}:${styleId}` : ''
        };
    }

    function normalizeVoicevoxAccentPhrases(prosody) {
        if (!Array.isArray(prosody)) return [];
        return prosody.map(phrase => {
            if (!phrase || typeof phrase !== 'object' || !Array.isArray(phrase.moras)) return null;
            const accentPosition = Number.isInteger(phrase.accent) ? phrase.accent : 0;
            const moras = phrase.moras.map(mora => ({ text: voicevoxMoraToHiragana(mora?.text || ''), phoneme: '' }))
                .filter(mora => mora.text);
            if (moras.length === 0) return null;
            const hasValidAccentPosition = accentPosition >= 1 && accentPosition <= moras.length;
            moras.forEach((mora, index) => {
                const moraPosition = index + 1;
                mora.accent = hasValidAccentPosition && (accentPosition === 1
                    ? moraPosition === 1
                    : moraPosition >= 2 && moraPosition <= accentPosition) ? 1 : 0;
            });
            if (phrase.pauseMora) moras.push({ text: '、', accent: 0, phoneme: '' });
            if (phrase.isInterrogative === true) moras.push({ text: '？', accent: 0, phoneme: '' });
            return { moras };
        }).filter(Boolean);
    }

    function voicevoxMoraToHiragana(text) {
        return Array.from(sanitizeText(text)).map(character => {
            const code = character.codePointAt(0);
            return code >= 0x30A1 && code <= 0x30F3 ? String.fromCodePoint(code - 0x60) : character;
        }).join('');
    }

    function normalizeAccentPhrases(prosody) {
        if (!Array.isArray(prosody)) return [];
        const result = [];
        prosody.forEach(phrase => {
            if (Array.isArray(phrase)) {
                const moras = [];
                phrase.forEach(mora => {
                    if (typeof mora !== 'object' || mora === null) return;
                    const text = sanitizeText(mora.hira || mora.text || mora.phoneme || '');
                    moras.push({ text, pitch: mora.pitch || mora.f0, accent: mora.accent || 0, phoneme: mora.phoneme || '' });
                });
                if (moras.length > 0) result.push({ moras });
            } else if (typeof phrase === 'object' && phrase !== null) {
                result.push(phrase);
            }
        });
        return result;
    }

    function extractDialogueItem(item, index) {
        const text = sanitizeText(item.text || item.plain_text || item.title || `Line_${String(index + 1).padStart(4, '0')}`);
        let accentPhrases = item.accent_phrases || item.prosodyDetail;
        if (!accentPhrases && item.audio_query) accentPhrases = item.audio_query.accent_phrases || item.audio_query.prosodyDetail;
        if (!accentPhrases && item.query) accentPhrases = item.query.accent_phrases || item.query.prosodyDetail;
        const normalized = normalizeAccentPhrases(accentPhrases);
        return {
            ...extractSpeakerIdentity(item),
            text,
            accent_phrases: normalized.length > 0 ? normalized : makeAccentPhrasesFromText(text)
        };
    }

    function extractSpeakerIdentity(source) {
        const speakerName = sanitizeText(source.speakerName || source.speaker_name || '');
        const styleName = sanitizeText(source.styleName || source.style_name || '');
        const speakerUuid = sanitizeText(source.speakerUuid || source.speaker_uuid || '');
        const rawStyleId = source.styleId !== undefined ? source.styleId : source.style_id;
        const styleId = rawStyleId === undefined || rawStyleId === null || rawStyleId === '' ? null : rawStyleId;
        return {
            speaker_name: speakerName,
            speaker_uuid: speakerUuid,
            style_id: styleId,
            style_name: styleName,
            speaker_id: speakerUuid && styleId !== null ? `${speakerUuid}:${styleId}` : ''
        };
    }

    function makeAccentPhrasesFromText(text) {
        const moras = Array.from(text).filter(character => !/\s/.test(character))
            .map(character => ({ text: character, pitch: null, accent: 0, phoneme: '' }));
        return moras.length > 0 ? [{ moras }] : [];
    }

    return Object.freeze({ importProject, parseDialogueLines, normalizeVoicevoxAccentPhrases });
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = HANAX_PROSODY_IMPORTER;
}
