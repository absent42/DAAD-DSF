# Synthetic test fixtures

Hand-written files, one per dialect quirk found while designing the parser.
Each is deliberately small and targets a known failure mode.

These are synthetic and originate with this project. The real corpus used
during design (commercial Aventuras AD adventures and other third-party
sources) is not committed. Run `npx tsx scripts/smoke-corpus.mjs <dir>`
against a local copy before a release.

| Fixture | Guards against |
|---|---|
| midline-header.dsf | a /PRO header appended to an /OBJ data row |
| decompiled-obj.sce | two-numeric-column /OBJ rows |
| spanish-dirs.sce | non-English direction words with non-conventional ids |
| ifdef-location.dsf | #ifdef adding a location inside /CON |
| tok-section.sce | a /TOK table being fed to another section parser |
| tricky-text.dsf | semicolons and section names inside quoted /LTX prose |
| entry-formats.dsf | all three process entry formats and inline condacts |
