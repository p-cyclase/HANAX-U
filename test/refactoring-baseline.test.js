const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('../vendor/js-yaml-4.1.0.min.js');

const {
    FILE_NAME_RULES,
    filenameFragment,
    singerFilenameFragment,
    createOutputTrackName
} = require('../filename-rules.js');
const { getLabLabel, toHiragana } = require('../lab-labels.js');
const {
    defaultResolution,
    ticksToLabTime,
    ticksToLabTimeWithTempos,
    formatLabTime
} = require('../lab-time.js');
const {
    parseUstxText,
    validateProject,
    buildResynchronizedOutput,
    buildLog
} = require('../ustx-organization.js');
const {
    settingsKey,
    mappingHistoryKey,
    maxMappingHistoryPerSpeaker,
    loadSettings,
    saveSettings,
    loadMappingHistory,
    saveMappingHistory,
    getMappingHistory,
    rememberMapping
} = require('../settings-storage.js');
global.createOutputTrackName = createOutputTrackName;
const {
    importCinkToProsodyProject,
    generateNoteSequence,
    exportNoteSequenceToUstx
} = require('../converter.js');

test('ファイル命名規則: 4種類の形式とsingerパスを処理する', () => {
    const options = {
        text: 'セリフ',
        singer: 'Bank\\Mimori',
        fallbackSinger: 'singer'
    };

    assert.equal(FILE_NAME_RULES.trackNumberDigits, 3);
    assert.equal(createOutputTrackName(0, { ...options, format: 'number' }), '001');
    assert.equal(createOutputTrackName(0, { ...options, format: 'number-singer' }), '001_Mimori');
    assert.equal(createOutputTrackName(0, { ...options, format: 'number-text' }), '001_セリフ');
    assert.equal(createOutputTrackName(0, { ...options, format: 'number-singer-text' }), '001_Mimori_セリフ');
    assert.equal(singerFilenameFragment('A/B/C'), 'C');
    assert.equal(filenameFragment(' a/b? ', 24), 'a_b_');
});

test('LABラベル: かな探索、休符、母音継続、先頭silを処理する', () => {
    assert.equal(toHiragana('カタカナ'), 'かたかな');
    assert.equal(getLabLabel('あ↑', 'sil'), 'a');
    assert.equal(getLabLabel('ン', 'a'), 'N');
    assert.equal(getLabLabel('R', 'a'), 'sil');
    assert.equal(getLabLabel('+', 'e'), 'e');
    assert.equal(getLabLabel('- s', 'sil'), 'sil');
    assert.equal(getLabLabel('', 'o'), 'o');
});

test('LAB時刻: 通常変換とテンポ変更を含む整頓モードを換算する', () => {
    assert.equal(defaultResolution, 480);
    assert.equal(ticksToLabTime(240, 200), 1_500_000);
    assert.equal(formatLabTime(0), '00000');
    assert.equal(formatLabTime(1_500_000), '1500000');

    const tempos = [
        { position: 0, bpm: 200 },
        { position: 480, bpm: 100 }
    ];
    assert.equal(ticksToLabTimeWithTempos(480, tempos, 480), 3_000_000);
    assert.equal(ticksToLabTimeWithTempos(720, tempos, 480), 6_000_000);
});

function readTestUstx(name) {
    return fs.readFileSync(path.join(__dirname, name), 'utf8');
}

function restoreTrackNames(data, originalData) {
    const restored = yaml.load(yaml.dump(data, { noRefs: true }));
    restored.tracks.forEach((track, index) => {
        track.track_name = originalData.tracks[index].track_name;
    });
    return restored;
}

test('USTX整頓: 成功フィクスチャを再命名し、トラック名以外を維持する', () => {
    const sourceText = readTestUstx('resync_success.ustx');
    const project = parseUstxText(sourceText, yaml);
    const output = buildResynchronizedOutput(project, {
        format: 'number-singer-text',
        includeLab: true,
        yaml
    });
    const outputData = yaml.load(output.ustxYaml);

    assert.equal(output.tracks.length, project.tracks.length);
    assert.equal(output.tracks[0].text, project.tracks[0].parts.map(part => part.name).join(''));
    assert.ok(output.tracks.every(track => track.lab?.labelCount > 0));
    assert.ok(output.tracks.every(track => /^\d{3}_/.test(track.trackName)));
    assert.deepEqual(restoreTrackNames(outputData, project.data), project.data);
});

test('USTX整頓: 警告フィクスチャの特殊音素をLABへ出力する', () => {
    const project = parseUstxText(readTestUstx('resync_warning.ustx'), yaml);
    const output = buildResynchronizedOutput(project, {
        format: 'number',
        includeLab: true,
        yaml
    });

    const lab = output.tracks.flatMap(track => track.lab.content.trim().split('\n'));
    assert.ok(lab.some(row => row.endsWith(' sil')));
    assert.ok(lab.some(row => row.endsWith(' a') || row.endsWith(' i') || row.endsWith(' u') || row.endsWith(' e') || row.endsWith(' o')));
});

test('USTX整頓: 不正なテンポとノート重なりを拒否する', () => {
    const invalidTempo = yaml.load(readTestUstx('resync_error3.ustx'));
    assert.throws(() => validateProject(invalidTempo), /テンポ/);

    const overlappingNotes = yaml.load(readTestUstx('resync_error1.ustx'));
    assert.throws(() => validateProject(overlappingNotes), /重なるノート/);
});

test('USTX整頓: ログに入力名と出力設定を記録する', () => {
    const project = parseUstxText(readTestUstx('resync_success.ustx'), yaml);
    const output = buildResynchronizedOutput(project, {
        format: 'number-singer',
        includeLab: false,
        yaml
    });
    const log = buildLog({
        sourceFileName: 'resync_success.ustx',
        baseName: 'resync_success',
        output,
        includeLab: false,
        trackNameFormat: 'number-singer',
        generatedAt: new Date('2026-11-18T00:00:00.000Z')
    });

    assert.match(log, /file: resync_success\.ustx/);
    assert.match(log, /track_name_format: number-singer/);
    assert.match(log, /zip_content: TXTのみ/);
});

function createMemoryStorage() {
    const values = new Map();
    return {
        getItem(key) {
            return values.has(key) ? values.get(key) : null;
        },
        setItem(key, value) {
            values.set(key, String(value));
        }
    };
}

test('設定保存: 保存済み設定を同じ値で復元する', () => {
    const storage = createMemoryStorage();
    const settings = {
        inputs: { bpm: '200', fbHz: '150' },
        trackNameFormat: 'number-singer',
        includeLab: true
    };

    saveSettings(storage, settings);
    assert.equal(JSON.parse(storage.getItem(settingsKey)).inputs.bpm, '200');
    assert.deepEqual(loadSettings(storage), settings);
    assert.deepEqual(loadSettings(createMemoryStorage()), {});
});

test('話者マッピング履歴: 同じsingerは更新し、話者ごとに最大5件を保つ', () => {
    const speakerId = 'speaker-style';
    let history = {};
    history = rememberMapping(history, speakerId, { singer: 'Mimori', phonemizer: 'DEFAULT', renderer: 'CLASSIC' });
    history = rememberMapping(history, speakerId, { singer: 'Mimori', phonemizer: 'JA', renderer: 'WORLDLINE-R' });
    assert.deepEqual(getMappingHistory(history, speakerId), [
        { singer: 'Mimori', phonemizer: 'JA', renderer: 'WORLDLINE-R' }
    ]);

    for (let index = 0; index < 6; index += 1) {
        history = rememberMapping(history, speakerId, { singer: `Singer${index}`, phonemizer: 'DEFAULT', renderer: 'CLASSIC' });
    }
    assert.equal(getMappingHistory(history, speakerId).length, maxMappingHistoryPerSpeaker);
    assert.equal(getMappingHistory(history, speakerId)[0].singer, 'Singer5');

    const storage = createMemoryStorage();
    saveMappingHistory(storage, history);
    assert.deepEqual(loadMappingHistory(storage), history);
    assert.ok(storage.getItem(mappingHistoryKey));
});

function readJsonFixture(name) {
    return JSON.parse(fs.readFileSync(path.join(__dirname, name), 'utf8'));
}

function summarizeProsody(project) {
    return project.lines.map(line => ({
        text: line.text,
        moras: line.accent_phrases.flatMap(phrase => (phrase.moras || []).map(mora => ({
            text: mora.text || mora.hira || '',
            accent: mora.accent || 0
        })))
    }));
}

function summarizeNotes(noteSequence) {
    return noteSequence.noteParts.map(part => part.notes.map(note => ({
        position: note.position,
        duration: note.duration,
        tone: note.tone,
        lyric: note.lyric,
        pitch: note.pitch
    })));
}

const normalConversionOptions = Object.freeze({
    bpm: 200,
    portamentoLengthMs: 75,
    alpha: 3,
    beta: 20,
    fbHz: 150,
    phraseMagnitude: 0.35,
    accentMagnitude: 0.45,
    phraseResetThresholdSemitones: 1.5,
    phraseCommandThresholdSemitones: 2.5
});

test('通常変換: CINK・VOICEVOXを同じモーラとノート列へ正規化する', () => {
    const cinkProject = importCinkToProsodyProject(readJsonFixture('normal_success.cink'));
    const voicevoxProject = importCinkToProsodyProject(readJsonFixture('normal_success.vvproj'));
    const cinkNotes = generateNoteSequence(cinkProject, normalConversionOptions);
    const voicevoxNotes = generateNoteSequence(voicevoxProject, normalConversionOptions);

    assert.deepEqual(summarizeProsody(cinkProject), summarizeProsody(voicevoxProject));
    assert.deepEqual(summarizeNotes(cinkNotes), summarizeNotes(voicevoxNotes));
});

test('通常変換: Exporterは話者マッピング・命名規則・内部nameをUSTXデータへ反映する', () => {
    const project = importCinkToProsodyProject(readJsonFixture('normal_success.cink'));
    const sequence = generateNoteSequence(project, normalConversionOptions);
    const mapping = {
        [project.lines[0].speaker_id]: {
            singer: 'Bank\\Mimori',
            phonemizer: 'OpenUtau.Plugin.Builtin.JapanesePresampPhonemizer',
            renderer: 'WORLDLINE-R'
        }
    };
    const { ustxDict } = exportNoteSequenceToUstx(sequence, {
        projectName: 'normal_success',
        singerMappings: mapping,
        trackNameFormat: 'number-singer',
        expressionValues: { norm: 50 }
    });

    assert.equal(ustxDict.name, 'normal_success');
    assert.equal(ustxDict.tracks[0].singer, 'Bank\\Mimori');
    assert.equal(ustxDict.tracks[0].track_name, '001_Mimori');
    assert.equal(ustxDict.tracks[0].phonemizer, 'OpenUtau.Plugin.Builtin.JapanesePresampPhonemizer');
    assert.equal(ustxDict.tracks[0].renderer_settings.renderer, 'WORLDLINE-R');
    assert.equal(ustxDict.expressions.norm.default_value, 50);
    assert.deepEqual(ustxDict.voice_parts[0].notes[0].vibrato, {
        length: 0,
        period: 200,
        depth: 0,
        in: 0,
        out: 0,
        shift: 0,
        drift: 0,
        vol_link: 0
    });

    global.jsyaml = yaml;
    try {
        const browserYaml = exportNoteSequenceToUstx(sequence, {
            projectName: 'normal_success',
            singerMappings: mapping,
            trackNameFormat: 'number-singer',
            expressionValues: { norm: 50 }
        }).ustxYaml;
        assert.deepEqual(yaml.load(browserYaml), ustxDict);
    } finally {
        delete global.jsyaml;
    }
});
