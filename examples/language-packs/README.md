# Registered medication languages

To extend the parser, import your language module and call `registerMedicationLanguagePack(pack)`. The Spanish module here is an executable example, not a complete Spanish SIG vocabulary.

- Declare original word forms, numbers and units; choose the fixed surface tokenizer or standard Intl word segmentation. Multiword route forms enter the same clinical Route relation as every other language.
- Register month forms, date governors and literal date layouts. `6 de enero de 2027` uses the shared civil-date interpretation; no Spanish-specific calendar or scheduler runs.
- For real local syntax, add checked productions using `medicationGrammar`. The example unifies a singular/plural clock article with its actual hour; it cannot make a missing medication, amount or date. Lexical reads are over the original finite table. Clinical objects are realized only from selected daughters.
- Declare finite wording for the selected Method, scalar Amount/Unit, Route, clock and civil date. The registered renderer cannot call a parser or read source text. If a clause contains additional unsupported meaning, the existing complete default rendition is retained. Re-register a changed pack explicitly. A declared locale does not accept replacement with a procedural token pre-parser.

The fixture uses only the public entry point. See `test/reconstruction/third-language-installation.spec.ts` for registration, agreement, quantities, route, dates, own-label reopening, opposite readings and source work.
