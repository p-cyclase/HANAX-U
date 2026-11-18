const test = require('node:test');
const assert = require('node:assert/strict');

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
