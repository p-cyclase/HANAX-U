/**
 * ustx-exporter.js - ノート列をOpenUtau USTXへ出力する。
 */

const HANAX_USTX_EXPORTER = (() => {
    const filenameRules = typeof module !== 'undefined' && module.exports
        ? require('./filename-rules.js')
        : { createOutputTrackName };

    const defaultExpressions = {
        dyn: { name: 'dynamics (curve)', abbr: 'dyn', type: 'Curve', min: -240, max: 120, default_value: 0, is_flag: false, flag: '' },
        pitd: { name: 'pitch deviation (curve)', abbr: 'pitd', type: 'Curve', min: -1200, max: 1200, default_value: 0, is_flag: false, flag: '' },
        clr: { name: 'voice color', abbr: 'clr', type: 'Options', min: 0, max: -1, default_value: 0, is_flag: false, options: [] },
        eng: { name: 'resampler engine', abbr: 'eng', type: 'Options', min: 0, max: 1, default_value: 0, is_flag: false, options: ['', 'worldline'] },
        vel: { name: 'velocity', abbr: 'vel', type: 'Numerical', min: 0, max: 200, default_value: 100, is_flag: false, flag: '' },
        vol: { name: 'volume', abbr: 'vol', type: 'Numerical', min: 0, max: 200, default_value: 100, is_flag: false, flag: '' },
        atk: { name: 'attack', abbr: 'atk', type: 'Numerical', min: 0, max: 200, default_value: 100, is_flag: false, flag: '' },
        dec: { name: 'decay', abbr: 'dec', type: 'Numerical', min: 0, max: 100, default_value: 0, is_flag: false, flag: '' },
        gen: { name: 'gender', abbr: 'gen', type: 'Numerical', min: -100, max: 100, default_value: 0, is_flag: true, flag: 'g' },
        genc: { name: 'gender (curve)', abbr: 'genc', type: 'Curve', min: -100, max: 100, default_value: 0, is_flag: false, flag: '' },
        bre: { name: 'breath', abbr: 'bre', type: 'Numerical', min: 0, max: 100, default_value: 0, is_flag: true, flag: 'B' },
        brec: { name: 'breathiness (curve)', abbr: 'brec', type: 'Curve', min: -100, max: 100, default_value: 0, is_flag: false, flag: '' },
        lpf: { name: 'lowpass', abbr: 'lpf', type: 'Numerical', min: 0, max: 100, default_value: 0, is_flag: true, flag: 'H' },
        norm: { name: 'normalize', abbr: 'norm', type: 'Numerical', min: 0, max: 100, default_value: 50, is_flag: true, flag: 'P' },
        mod: { name: 'modulation', abbr: 'mod', type: 'Numerical', min: 0, max: 100, default_value: 0, is_flag: false, flag: '' },
        'mod+': { name: 'modulation plus', abbr: 'mod+', type: 'Numerical', min: 0, max: 100, default_value: 0, is_flag: false, flag: '' },
        alt: { name: 'alternate', abbr: 'alt', type: 'Numerical', min: 0, max: 16, default_value: 0, is_flag: false, flag: '' },
        dir: { name: 'direct', abbr: 'dir', type: 'Options', min: 0, max: 1, default_value: 0, is_flag: false, options: ['off', 'on'] },
        shft: { name: 'tone shift', abbr: 'shft', type: 'Numerical', min: -36, max: 36, default_value: 0, is_flag: false, flag: '' },
        shfc: { name: 'tone shift (curve)', abbr: 'shfc', type: 'Curve', min: -1200, max: 1200, default_value: 0, is_flag: false, flag: '' },
        tenc: { name: 'tension (curve)', abbr: 'tenc', type: 'Curve', min: -100, max: 100, default_value: 0, is_flag: false, flag: '' },
        voic: { name: 'voicing (curve)', abbr: 'voic', type: 'Curve', min: 0, max: 100, default_value: 100, is_flag: false, flag: '' }
    };
    const supportedPhonemizers = new Set(['OpenUtau.Core.DefaultPhonemizer', 'OpenUtau.Plugin.Builtin.JapanesePresampPhonemizer']);
    const supportedRenderers = new Set(['CLASSIC', 'WORLDLINE-R']);

    function resolveOptions(options = {}) {
        const inputValues = options.expressionValues && typeof options.expressionValues === 'object' ? options.expressionValues : {};
        const resolveExpressionValue = (name, min, max, fallback) => {
            const value = name === 'norm' && Number.isFinite(options.normalize) ? options.normalize : inputValues[name];
            return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
        };
        const expressionValues = {
            gen: resolveExpressionValue('gen', -100, 100, 0),
            bre: resolveExpressionValue('bre', 0, 100, 0),
            lpf: resolveExpressionValue('lpf', 0, 100, 0),
            norm: resolveExpressionValue('norm', 0, 100, 50),
            mod: resolveExpressionValue('mod', 0, 100, 0)
        };
        const singerMappings = options.singerMappings && typeof options.singerMappings === 'object' ? options.singerMappings : {};
        const trackNameFormat = ['number', 'number-singer', 'number-text', 'number-singer-text'].includes(options.trackNameFormat)
            ? options.trackNameFormat : 'number';
        return { expressionValues, normalize: expressionValues.norm, singerMappings, trackNameFormat };
    }

    function resolveSingerMapping(line, singerMappings) {
        const mapping = singerMappings[line.speaker_id];
        const singer = typeof mapping?.singer === 'string' ? mapping.singer.trim() : '';
        if (!singer) return null;
        return {
            singer,
            phonemizer: supportedPhonemizers.has(mapping.phonemizer) ? mapping.phonemizer : 'OpenUtau.Core.DefaultPhonemizer',
            renderer: supportedRenderers.has(mapping.renderer) ? mapping.renderer : 'CLASSIC'
        };
    }

    function createTrackName(index, line, mapping, format) {
        return filenameRules.createOutputTrackName(index, {
            text: line.text || '',
            singer: mapping?.singer || '',
            fallbackSinger: line.speaker_name || line.speaker_uuid || 'speaker',
            format
        });
    }

    function exportNoteSequenceToUstx(noteSequence, options = {}) {
        const exportOptions = resolveOptions(options);
        const projectName = typeof options.projectName === 'string' && options.projectName.trim() ? options.projectName.trim() : 'HANAX-U';
        const tracks = noteSequence.noteParts.map((_, index) => {
            const mapping = resolveSingerMapping(noteSequence.lines[index], exportOptions.singerMappings);
            return {
                ...(mapping ? { singer: mapping.singer } : {}),
                phonemizer: mapping?.phonemizer || 'OpenUtau.Core.DefaultPhonemizer',
                renderer_settings: mapping ? { renderer: mapping.renderer } : {},
                track_name: createTrackName(index, noteSequence.lines[index], mapping, exportOptions.trackNameFormat),
                track_color: 'Blue',
                mute: false,
                solo: false,
                volume: 0,
                pan: 0,
                track_expressions: []
            };
        });
        const voiceParts = noteSequence.noteParts.map((part, index) => ({
            duration: part.duration,
            name: part.name,
            comment: '',
            track_no: index,
            position: 0,
            notes: part.notes,
            curves: []
        }));
        const bpm = noteSequence.options.bpm;
        const ustxDict = {
            name: projectName,
            comment: '',
            output_dir: 'Vocal',
            cache_dir: 'UCache',
            ustx_version: '0.7',
            resolution: 480,
            bpm,
            beat_per_bar: 4,
            beat_unit: 4,
            expressions: {
                ...defaultExpressions,
                ...Object.fromEntries(Object.entries(exportOptions.expressionValues).map(([name, value]) => [
                    name, { ...defaultExpressions[name], default_value: value }
                ]))
            },
            exp_selectors: ['dyn', 'pitd', 'clr', 'eng', 'vel', 'vol', 'atk', 'dec', 'gen', 'bre'],
            exp_primary: 0,
            exp_secondary: 1,
            key: 0,
            time_signatures: [{ bar_position: 0, beat_per_bar: 4, beat_unit: 4 }],
            tempos: [{ position: 0, bpm }],
            tracks,
            voice_parts: voiceParts,
            wave_parts: []
        };
        return { ustxDict, ustxYaml: generateUstxYaml(ustxDict) };
    }

    function generateUstxYaml(data) {
        if (typeof jsyaml !== 'undefined') return jsyaml.dump(data, { indent: 2, noArrayIndent: false, quotingType: '"' });
        return dumpYamlRecursive(data, 0);
    }

    function dumpYamlRecursive(data, indentLevel) {
        const indent = '  '.repeat(indentLevel);
        let output = '';
        if (Array.isArray(data)) {
            data.forEach(item => {
                if (typeof item === 'object' && item !== null) output += `${indent}- ${dumpYamlRecursive(item, indentLevel + 1).trimStart()}`;
                else output += `${indent}- ${formatScalar(item)}\n`;
            });
        } else if (typeof data === 'object' && data !== null) {
            Object.keys(data).forEach((key, index) => {
                const value = data[key];
                const prefix = index === 0 && indentLevel > 0 ? '' : indent;
                if (typeof value === 'object' && value !== null) output += `${prefix}${key}:\n${dumpYamlRecursive(value, indentLevel + 1)}`;
                else output += `${prefix}${key}: ${formatScalar(value)}\n`;
            });
        }
        return output;
    }

    function formatScalar(value) {
        if (typeof value === 'boolean') return value ? 'true' : 'false';
        if (value === null || value === undefined) return '""';
        if (typeof value === 'number') return String(value);
        const text = String(value);
        if (text.includes(':') || text.includes('#') || text.includes('[') || text === '' || !isNaN(text)) return `"${text.replace(/"/g, '\\"')}"`;
        return text;
    }

    return Object.freeze({ resolveOptions, exportNoteSequenceToUstx });
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = HANAX_USTX_EXPORTER;
}
