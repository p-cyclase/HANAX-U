/**
 * lab-time.js - HANAX-U のLAB時刻換算
 *
 * 通常変換とUSTX整頓モードで共有する。時刻の単位は100ナノ秒。
 */

const HANAX_LAB_TIME = (() => {
    const unitsPerSecond = 10_000_000;
    const defaultResolution = 480;

    function ticksToLabTime(tick, bpm, resolution = defaultResolution) {
        return Math.round((Number(tick) * 60 * unitsPerSecond) / (Number(resolution) * Number(bpm)));
    }

    function ticksToLabTimeWithTempos(targetTick, tempos, resolution) {
        let elapsed = 0;
        for (let index = 0; index < tempos.length; index += 1) {
            const tempo = tempos[index];
            const nextPosition = tempos[index + 1]?.position ?? targetTick;
            if (targetTick <= tempo.position) break;
            const end = Math.min(targetTick, nextPosition);
            if (end > tempo.position) {
                elapsed += ((end - tempo.position) * 60 * unitsPerSecond) / (resolution * tempo.bpm);
            }
            if (targetTick <= nextPosition) break;
        }
        return Math.round(elapsed);
    }

    function formatLabTime(value) {
        return String(value).padStart(5, '0');
    }

    return Object.freeze({
        unitsPerSecond,
        defaultResolution,
        ticksToLabTime,
        ticksToLabTimeWithTempos,
        formatLabTime
    });
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = HANAX_LAB_TIME;
}
