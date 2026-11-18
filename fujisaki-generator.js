/**
 * fujisaki-generator.js - 藤崎モデルによるF0と編集用ノート列の生成。
 */

const HANAX_FUJISAKI_GENERATOR = (() => {
    const moraTicks = 240;
    const sokuonChars = new Set(['っ', 'ッ']);
    const questionChars = new Set(['？', '?']);
    const commaChars = new Set(['、', ',']);
    const punctuationChars = new Set(['。', '.', '！', '!']);
    const phraseBoundaryChars = new Set([...commaChars, ...questionChars]);

    function resolveOptions(options = {}) {
        const bpm = options.bpm !== undefined ? options.bpm : 180;
        const portamentoLengthMs = options.portamentoLengthMs !== undefined
            ? options.portamentoLengthMs
            : options.portamentoLength !== undefined ? options.portamentoLength * 60000 / bpm / 480 : 60;
        return {
            bpm,
            portamentoLengthMs,
            alpha: options.alpha !== undefined ? options.alpha : 3.0,
            beta: options.beta !== undefined ? options.beta : 20.0,
            fbHz: options.fbHz !== undefined ? options.fbHz : 150.0,
            phraseMagnitude: Number.isFinite(options.phraseMagnitude) ? Math.max(0, options.phraseMagnitude) : 0.35,
            accentMagnitude: Number.isFinite(options.accentMagnitude) ? Math.max(0, options.accentMagnitude) : 0.45,
            phraseResetThresholdSemitones: Number.isFinite(options.phraseResetThresholdSemitones)
                ? Math.max(0, options.phraseResetThresholdSemitones) : 1.5,
            phraseCommandThresholdSemitones: Number.isFinite(options.phraseCommandThresholdSemitones)
                ? Math.max(0, options.phraseCommandThresholdSemitones) : 2.5
        };
    }

    function phraseResponse(time, alpha = 3.0) {
        if (time < 0) return 0;
        return (alpha * alpha) * time * Math.exp(-alpha * time);
    }

    function accentResponse(time, beta = 20.0, gamma = 0.9) {
        if (time < 0) return 0;
        return Math.min(1.0 - (1.0 + beta * time) * Math.exp(-beta * time), gamma);
    }

    function computePitchesForLine(line, bpm = 180, alpha = 3.0, beta = 20.0, fbHz = 150.0,
        phraseMagnitude = 0.35, accentMagnitude = 0.45, phraseCommandThresholdSemitones = 2.5,
        phraseResetThresholdSemitones = 1.5) {
        const accentPhrases = line.accent_phrases || [];
        const moraDurationSec = (60 / Number(bpm)) * 0.5;
        const timelineMoras = [];
        let currentTime = 0;
        const phraseBoundaries = [{ time: 0 }];
        const appendPhraseBoundary = time => {
            const previous = phraseBoundaries[phraseBoundaries.length - 1];
            if (previous.time !== time) phraseBoundaries.push({ time });
        };
        accentPhrases.forEach((accentPhrase, phraseIndex) => {
            (accentPhrase.moras || []).forEach(mora => {
                const text = mora.text || mora.hira || '';
                timelineMoras.push({ mora, startTime: currentTime, text, accent: mora.accent || 0 });
                currentTime += moraDurationSec;
                if (phraseBoundaryChars.has(text)) appendPhraseBoundary(currentTime);
            });
            const pauseSec = accentPhrase.pause_sec || 0;
            if ((pauseSec > 0.05 || accentPhrase.pause_mora) && phraseIndex < accentPhrases.length - 1) {
                appendPhraseBoundary(currentTime);
            }
        });

        const logFb = Math.log(fbHz);
        const semitonePerNaturalLog = 12 / Math.LN2;
        let activePhraseCommands = [{ time: phraseBoundaries[0].time, weight: 1 }];
        const phraseSegments = [{ startTime: phraseBoundaries[0].time, commands: activePhraseCommands }];
        const resetBoundaryTimes = [];
        const phraseSemitonesAt = (commands, time) => commands.reduce((sum, command) => (
            sum + phraseMagnitude * command.weight * phraseResponse(time - command.time, alpha)
        ), 0) * semitonePerNaturalLog;

        phraseBoundaries.slice(1).forEach(boundary => {
            const phraseSemitones = phraseSemitonesAt(activePhraseCommands, boundary.time);
            if (phraseSemitones <= phraseResetThresholdSemitones) {
                activePhraseCommands = [{ time: boundary.time, weight: 1 }];
                resetBoundaryTimes.push(boundary.time);
            } else if (phraseSemitones <= phraseCommandThresholdSemitones) {
                activePhraseCommands = [...activePhraseCommands, { time: boundary.time, weight: 1 }];
            }
            phraseSegments.push({ startTime: boundary.time, commands: activePhraseCommands });
        });

        let prosodySegment = 0;
        let resetBoundaryIndex = 0;
        timelineMoras.forEach(item => {
            while (resetBoundaryIndex < resetBoundaryTimes.length && resetBoundaryTimes[resetBoundaryIndex] <= item.startTime) {
                prosodySegment += 1;
                resetBoundaryIndex += 1;
            }
            item.prosodySegment = prosodySegment;
        });

        let phraseSegmentIndex = 0;
        return timelineMoras.map(item => {
            const time = item.startTime + moraDurationSec / 2;
            while (phraseSegmentIndex + 1 < phraseSegments.length && phraseSegments[phraseSegmentIndex + 1].startTime <= time) {
                phraseSegmentIndex += 1;
            }
            let phraseTerm = 0;
            phraseSegments[phraseSegmentIndex].commands.forEach(command => {
                if (time >= command.time) phraseTerm += phraseMagnitude * command.weight * phraseResponse(time - command.time, alpha);
            });
            let accentTerm = 0;
            timelineMoras.forEach(other => {
                if (other.prosodySegment !== item.prosodySegment || other.accent !== 1) return;
                const start = other.startTime;
                const end = start + moraDurationSec;
                if (time >= start) accentTerm += accentMagnitude * (accentResponse(time - start, beta) - accentResponse(time - end, beta));
            });
            return { mora: item.mora, f0Hz: Math.exp(logFb + phraseTerm + accentTerm) };
        });
    }

    function generateNoteSequence(prosodyProject, options = {}) {
        const pitchOptions = resolveOptions(options);
        const noteParts = [];
        let totalNotesCount = 0;
        const pitchStats = { semitone: 0, rest: 0, phraseResets: 0, f0Min: 999, f0Max: 0 };
        prosodyProject.lines.forEach((line, index) => {
            const notes = buildNotesForDialogue(line, pitchOptions, pitchStats);
            totalNotesCount += notes.length;
            const duration = notes.length > 0 ? notes[notes.length - 1].position + notes[notes.length - 1].duration : 0;
            noteParts.push({ name: line.text || `Line ${index + 1}`, duration, notes });
        });
        return {
            sourceFormat: prosodyProject.sourceFormat,
            lines: prosodyProject.lines,
            options: pitchOptions,
            noteParts,
            stats: {
                sourceFormat: prosodyProject.sourceFormat,
                lineCount: prosodyProject.lines.length,
                totalNotes: totalNotesCount,
                pitchStats,
                lines: prosodyProject.lines
            }
        };
    }

    function buildNotesForDialogue(line, options, pitchStats) {
        const accentPhrases = line.accent_phrases || [];
        const f0Values = computePitchesForLine(line, options.bpm, options.alpha, options.beta, options.fbHz,
            options.phraseMagnitude, options.accentMagnitude, options.phraseCommandThresholdSemitones,
            options.phraseResetThresholdSemitones).map(result => result.f0Hz);
        const moraEvents = accentPhrases.flatMap(phrase => phrase.moras || []);
        f0Values.forEach(f0 => {
            if (f0 < pitchStats.f0Min) pitchStats.f0Min = Math.round(f0);
            if (f0 > pitchStats.f0Max) pitchStats.f0Max = Math.round(f0);
        });
        const nextVoicedTone = startIndex => {
            for (let index = startIndex; index < moraEvents.length; index += 1) {
                const text = moraEvents[index].text || moraEvents[index].hira || '';
                if (!isRestText(text)) return Math.round(hzToMidi(f0Values[index] || options.fbHz));
            }
            return null;
        };
        const notes = [];
        let currentPosition = 0;
        let previousRenderedTone = null;
        let previousSungTone = null;
        let previousMoraAccented = false;
        const appendRest = tone => {
            const rest = createNoteObject(currentPosition, moraTicks, tone, 'R', previousRenderedTone, options.portamentoLengthMs);
            notes.push(rest);
            currentPosition += moraTicks;
            previousRenderedTone = rest.tone;
            pitchStats.rest += 1;
        };
        const fallbackTone = index => Math.round(hzToMidi(f0Values[index] || options.fbHz));
        const previousRestTone = (delta, fallback) => (Number.isFinite(previousSungTone) ? previousSungTone : fallback) + delta;
        const nextLeadingRestTone = (nextTone, fallback) => (nextTone ?? fallback) - 3;

        appendRest(nextLeadingRestTone(nextVoicedTone(0), fallbackTone(0)));
        let fujisakiIndex = 0;
        accentPhrases.forEach((accentPhrase, phraseIndex) => {
            let phraseEndsWithBoundary = false;
            (accentPhrase.moras || []).forEach(mora => {
                const text = mora.text || mora.hira || '';
                const accent = mora.accent || 0;
                const fallback = fallbackTone(fujisakiIndex);
                fujisakiIndex += 1;
                const nextTone = nextVoicedTone(fujisakiIndex);
                if (sokuonChars.has(text)) {
                    appendRest(fallback);
                    phraseEndsWithBoundary = false;
                } else if (questionChars.has(text) || commaChars.has(text) || punctuationChars.has(text) || !text) {
                    appendRest(previousRestTone(questionChars.has(text) ? 5 : (previousMoraAccented ? 3 : -3), fallback));
                    if (nextTone !== null) appendRest(nextLeadingRestTone(nextTone, fallback));
                    previousMoraAccented = false;
                    phraseEndsWithBoundary = true;
                    pitchStats.phraseResets += 1;
                } else {
                    const note = createNoteObject(currentPosition, moraTicks, fallback, text, previousRenderedTone, options.portamentoLengthMs);
                    notes.push(note);
                    currentPosition += moraTicks;
                    previousRenderedTone = note.tone;
                    previousSungTone = note.tone;
                    previousMoraAccented = accent === 1;
                    phraseEndsWithBoundary = false;
                    pitchStats.semitone += 1;
                }
            });
            const pauseSec = accentPhrase.pause_sec || 0;
            if (!phraseEndsWithBoundary && (pauseSec > 0.05 || accentPhrase.pause_mora) && phraseIndex < accentPhrases.length - 1) {
                const fallback = fallbackTone(fujisakiIndex);
                const nextTone = nextVoicedTone(fujisakiIndex);
                appendRest(previousRestTone(previousMoraAccented ? 3 : -3, fallback));
                if (nextTone !== null) appendRest(nextLeadingRestTone(nextTone, fallback));
                previousMoraAccented = false;
                pitchStats.phraseResets += 1;
            }
        });
        if (notes.length > 0 && notes[notes.length - 1].lyric !== 'R') appendRest(previousRestTone(-3, previousRenderedTone));
        return notes;
    }

    function isRestText(text) {
        return sokuonChars.has(text) || questionChars.has(text) || commaChars.has(text) || punctuationChars.has(text) || !text;
    }

    function hzToMidi(frequency) {
        return 69 + 12 * Math.log2(Math.max(1, frequency) / 440);
    }

    function createNoteObject(position, duration, midiPitch, lyric, previousMidi, portamentoLengthMs) {
        const resolvedLyric = !lyric || lyric === '\ufffd' ? 'R' : lyric;
        const tone = Math.round(midiPitch);
        const target = 0;
        const start = previousMidi !== null ? (previousMidi - tone) * 10 : target;
        return {
            position,
            duration,
            tone,
            lyric: resolvedLyric,
            pitch: { data: [{ x: -portamentoLengthMs, y: start, shape: 'io' }, { x: portamentoLengthMs, y: target, shape: 'io' }], snap_first: true },
            vibrato: { length: 0, period: 200, depth: 0, in: 0, out: 0, shift: 0, drift: 0, vol_link: 0 },
            phoneme_expressions: [],
            phoneme_overrides: []
        };
    }

    return Object.freeze({ resolveOptions, computePitchesForLine, generateNoteSequence });
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = HANAX_FUJISAKI_GENERATOR;
}
