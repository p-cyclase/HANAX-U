/**
 * converter.js - 通常変換パイプラインの互換API
 *
 * 実装はImporter / Generator / Exporterへ分離し、このファイルは既存の
 * 呼び出し元へ従来どおりの関数名を提供する。
 */

const hanaxImporter = typeof module !== 'undefined' && module.exports
    ? require('./prosody-importer.js')
    : HANAX_PROSODY_IMPORTER;
const hanaxGenerator = typeof module !== 'undefined' && module.exports
    ? require('./fujisaki-generator.js')
    : HANAX_FUJISAKI_GENERATOR;
const hanaxExporter = typeof module !== 'undefined' && module.exports
    ? require('./ustx-exporter.js')
    : HANAX_USTX_EXPORTER;

function importCinkToProsodyProject(data) {
    return hanaxImporter.importProject(data);
}

function generateNoteSequence(prosodyProject, options = {}) {
    return hanaxGenerator.generateNoteSequence(prosodyProject, options);
}

function exportNoteSequenceToUstx(noteSequence, options = {}) {
    return hanaxExporter.exportNoteSequenceToUstx(noteSequence, options);
}

function resolveExportOptions(options = {}) {
    return hanaxExporter.resolveOptions(options);
}

function parseDialogueLines(data) {
    return hanaxImporter.parseDialogueLines(data);
}

function convertCinkToUstx(data, options = {}) {
    const prosodyProject = importCinkToProsodyProject(data);
    const noteSequence = generateNoteSequence(prosodyProject, options);
    return { ...exportNoteSequenceToUstx(noteSequence, options), stats: noteSequence.stats };
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        importCinkToProsodyProject,
        generateNoteSequence,
        exportNoteSequenceToUstx,
        resolveExportOptions,
        convertCinkToUstx,
        parseDialogueLines
    };
}
