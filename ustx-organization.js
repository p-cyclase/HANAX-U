/**
 * ustx-organization.js - USTX整頓モードのデータ処理
 *
 * DOM、ZIP化、ダウンロードには依存しない。UI側は入力ファイルと設定を渡し、
 * 返されたデータをZIPへ格納する。
 */

const HANAX_USTX_ORGANIZATION = (() => {
    const filenameRules = typeof module !== 'undefined' && module.exports
        ? require('./filename-rules.js')
        : { createOutputTrackName };
    const labLabels = typeof module !== 'undefined' && module.exports
        ? require('./lab-labels.js')
        : HANAX_LAB_LABELS;
    const labTime = typeof module !== 'undefined' && module.exports
        ? require('./lab-time.js')
        : HANAX_LAB_TIME;

    function parseUstxText(text, yaml) {
        let data;
        try {
            data = yaml.load(String(text).replace(/^\uFEFF/, ''));
        } catch (_) {
            throw new Error('USTXのYAML形式が正しくありません。');
        }
        return validateProject(data);
    }

    function validateProject(data) {
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new Error('USTXプロジェクトの内容が正しくありません。');
        }
        if (!Array.isArray(data.tracks) || !Array.isArray(data.voice_parts)) {
            throw new Error('USTXにトラックまたはボイスパートが見つかりません。');
        }
        const resolution = Number(data.resolution || labTime.defaultResolution);
        if (!Number.isFinite(resolution) || resolution <= 0) {
            throw new Error('USTXのresolutionが正しくありません。');
        }
        if (!Array.isArray(data.tempos) || data.tempos.length === 0) {
            throw new Error('USTXにテンポ情報が見つかりません。');
        }
        const tempos = data.tempos.map((tempo, index) => {
            const position = Number(tempo?.position);
            const bpm = Number(tempo?.bpm);
            if (!Number.isFinite(position) || position < 0 || !Number.isFinite(bpm) || bpm <= 0) {
                throw new Error(`USTXの${index + 1}番目のテンポが正しくありません。`);
            }
            return { position, bpm };
        }).sort((a, b) => a.position - b.position);
        if (tempos[0].position !== 0) {
            throw new Error('USTXの先頭テンポが0 ticksに設定されていません。');
        }

        const tracks = data.tracks.map((track, index) => {
            if (!track || typeof track !== 'object') {
                throw new Error(`USTXの${index + 1}番目のトラックが正しくありません。`);
            }
            return {
                index,
                singer: typeof track.singer === 'string' ? track.singer : '',
                originalName: String(track.track_name ?? '')
            };
        });
        const partsByTrack = tracks.map(() => []);
        data.voice_parts.forEach((part, partIndex) => {
            const trackIndex = Number(part?.track_no);
            const position = Number(part?.position);
            if (!Number.isInteger(trackIndex) || trackIndex < 0 || trackIndex >= tracks.length || !Number.isFinite(position) || position < 0 || !Array.isArray(part?.notes)) {
                throw new Error(`USTXの${partIndex + 1}番目のボイスパートが正しくありません。`);
            }
            const notes = part.notes.map((note, noteIndex) => {
                const notePosition = Number(note?.position);
                const duration = Number(note?.duration);
                if (!Number.isFinite(notePosition) || notePosition < 0 || !Number.isFinite(duration) || duration <= 0) {
                    throw new Error(`USTXのパート${partIndex + 1}・ノート${noteIndex + 1}の位置または長さが正しくありません。`);
                }
                return {
                    position: position + notePosition,
                    duration,
                    lyric: String(note?.lyric ?? ''),
                    partIndex,
                    noteIndex
                };
            });
            partsByTrack[trackIndex].push({ partIndex, position, name: String(part.name ?? ''), notes });
        });

        const normalizedTracks = tracks.map(track => {
            const parts = partsByTrack[track.index].sort((a, b) => a.position - b.position || a.partIndex - b.partIndex);
            const notes = parts.flatMap(part => part.notes).sort((a, b) => a.position - b.position || a.partIndex - b.partIndex || a.noteIndex - b.noteIndex);
            let previousEnd = 0;
            notes.forEach((note, index) => {
                if (index > 0 && note.position < previousEnd) {
                    throw new Error(`トラック${track.index + 1}に重なるノートがあります。重なるノートは別トラックへ分けてください。`);
                }
                previousEnd = note.position + note.duration;
            });
            return { ...track, parts, notes };
        });
        return { data, resolution, tempos, tracks: normalizedTracks };
    }

    function buildResynchronizedOutput(project, { format, includeLab, yaml }) {
        const outputDict = yaml.load(yaml.dump(project.data, { noRefs: true }));
        const tracks = project.tracks.map(track => {
            const text = track.parts.map(part => part.name).join('');
            const trackName = filenameRules.createOutputTrackName(track.index, {
                text,
                singer: track.singer,
                fallbackSinger: 'singer',
                format
            });
            outputDict.tracks[track.index].track_name = trackName;
            const lab = includeLab ? buildLabFile(track.notes, project.tempos, project.resolution) : null;
            const warnings = [];
            if (track.parts.length === 0) warnings.push('ボイスパートがありません。空のTXTを出力しました。');
            track.parts.forEach(part => {
                if (!part.name) warnings.push(`パート${part.partIndex + 1}のアイテム名が空です。`);
            });
            return { ...track, text, trackName, lab, warnings };
        });
        return {
            ustxYaml: yaml.dump(outputDict, { noRefs: true, lineWidth: -1 }),
            tracks,
            internalName: String(project.data.name ?? ''),
            tempoCount: project.tempos.length
        };
    }

    function buildLabFile(notes, tempos, resolution) {
        let carriedLabel = 'sil';
        let cursor = 0;
        const warnings = [];
        const rows = [];
        const appendRow = (startTick, endTick, label) => {
            if (endTick <= startTick) return;
            rows.push(`${labTime.formatLabTime(labTime.ticksToLabTimeWithTempos(startTick, tempos, resolution))} ${labTime.formatLabTime(labTime.ticksToLabTimeWithTempos(endTick, tempos, resolution))} ${label}`);
        };
        notes.forEach(note => {
            if (note.position > cursor) {
                appendRow(cursor, note.position, 'sil');
                carriedLabel = 'sil';
            }
            const label = labLabels.getLabLabel(note.lyric, carriedLabel);
            appendRow(note.position, note.position + note.duration, label);
            carriedLabel = label;
            cursor = note.position + note.duration;
        });
        return { content: `${rows.join('\n')}${rows.length ? '\n' : ''}`, labelCount: rows.length, warnings };
    }

    function buildLog({ sourceFileName, baseName, output, includeLab, trackNameFormat, generatedAt = new Date() }) {
        const lines = [
            'HANAX-U USTX Organization Log',
            `Generated (UTC): ${generatedAt.toISOString()}`,
            '',
            '[Source]',
            `file: ${sourceFileName}`,
            'format: USTX organization',
            `internal_name: ${output.internalName || '(not set)'}`,
            `tempo_entries: ${output.tempoCount}`,
            '',
            '[Output settings]',
            `track_name_format: ${trackNameFormat}`,
            `zip_content: ${includeLab ? 'TXT・LAB' : 'TXTのみ'}`,
            `ustx: ${baseName}.ustx`,
            '',
            '[Tracks]'
        ];
        output.tracks.forEach(track => {
            lines.push(`- ${track.trackName}`);
            lines.push(`  original_track_name: ${track.originalName || '(not set)'}`);
            lines.push(`  singer: ${track.singer || '(not set)'}`);
            lines.push(`  text_file: Export/${baseName}_${track.trackName}.txt`);
            lines.push(`  text: ${track.text}`);
            track.warnings.forEach(warning => lines.push(`  warning: ${warning}`));
            if (includeLab) {
                lines.push(`  lab_file: Export/${baseName}_${track.trackName}.lab`);
                lines.push(`  lab_labels: ${track.lab.labelCount}`);
                track.lab.warnings.forEach(warning => lines.push(`  lab_warning: note ${warning.noteIndex}, position ${warning.position}, lyric ${JSON.stringify(warning.lyric)}, replaced with sil (${warning.reason})`));
            }
        });
        return `${lines.join('\n')}\n`;
    }

    return Object.freeze({ parseUstxText, validateProject, buildResynchronizedOutput, buildLabFile, buildLog });
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = HANAX_USTX_ORGANIZATION;
}
