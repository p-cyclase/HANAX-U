/**
 * lab-labels.js - HANAX-U のLABラベル判定規則
 *
 * 通常変換とUSTX整頓モードで共有する。DOMやファイル入出力には依存しない。
 */

const HANAX_LAB_LABELS = (() => {
    const vowelGroups = {
        a: 'ぁあかがさざただなはばぱまやらわゎゃ',
        i: 'ぃいきぎしじちぢにひびぴみりゐ',
        u: 'ぅうくぐすずつづぬふぶぷむゆるゔゅ',
        e: 'ぇえけげせぜてでねへべぺめれゑ',
        o: 'ぉおこごそぞとどのほぼぽもよろをょ'
    };

    function toHiragana(text) {
        return Array.from(text, character => {
            const code = character.codePointAt(0);
            return code >= 0x30A1 && code <= 0x30F6 ? String.fromCodePoint(code - 0x60) : character;
        }).join('');
    }

    function getVowelFromKana(character) {
        return Object.entries(vowelGroups).find(([, characters]) => characters.includes(character))?.[0] || '';
    }

    function getLabLabel(lyric, carriedLabel) {
        if (lyric === 'R') return 'sil';

        const sourceLyric = String(lyric || '');
        const hiragana = toHiragana(sourceLyric.normalize('NFKC'));
        const characters = Array.from(hiragana);
        // Search backwards so suffixes such as "あ↑" use the underlying kana.
        // Non-kana aliases (including + and VC notation) use the preceding label.
        for (let index = characters.length - 1; index >= 0; index -= 1) {
            const character = characters[index];
            if (character === 'ん') return 'N';
            const vowel = getVowelFromKana(character);
            if (vowel) return vowel;
        }

        return carriedLabel || 'sil';
    }

    return Object.freeze({ toHiragana, getVowelFromKana, getLabLabel });
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = HANAX_LAB_LABELS;
}
