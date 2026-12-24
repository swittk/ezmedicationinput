# Parser Directionality

## Product boundary (mandatory before interpreting the architecture)

**Read [AGENTS.md](AGENTS.md) first.** EZMedInput is a **fast, best-effort clinical SIG parser/suggester for clinicians who review and edit the results**; it is **not** an autonomous prescribing or comprehensive medication-safety validator.

Technical improvements here are accepted only if they help advertised or plausible clinical language **without** imposing extra cost on the common path, adding special-case refusal machinery for contrived phrases, or deleting partially understood/source/FHIR meaning. Wrong laterality, dosage, cadence, and course in ordinary inputs are real bugs; incomplete interpretation of nonsensical or highly unusual inputs does not justify bloating the grammar. Keep HPSG typed and FHIR downstream, not a second post-parse clinical interpreter. Human correction remains part of the product.


## 0.3.3 architecture

This section governs 0.3.3. Older design and migration notes below are background, not alternate execution paths or proof of completion. [AGENTS.md](AGENTS.md) owns the product contract.

### Stock vocabulary in source and packaged builds
Dictionary authors use the stock vocabulary spelling provider; patient requests use the live lexer. The package’s private import map selects ordinary generated lexical data modules in packaged builds, or the original providers during source development. The build compares generated values against the original stock providers, including optional fields and Set contents. New languages, terminology and explicit options still route through the registered providers. No verifier or vocabulary JSON parser runs on a patient request.

### Running clinical and authoring checks
Use `npm run test:clinical -- path/to/spec.ts` for ordinary isolated iteration. It omits only the explicitly designated `test/authoring/` directory; source, custom-provider and hostile-input checks in mixed fixtures still run. Use `npm run test:authoring` for the original whole-stock assertions and their distinct source tapes. `npm test` still discovers both. Registration changes must pass their actual configured authoring evidence; a selected clinical sample cannot replace it.

### Partial interpretation
Preserve a complete original interval beside an independently saturated clause when its boundary is licensed by the grammar. This includes a hard-delimited independent sentence and a registered nonclinical closing on a completed program. Unrecognized words alone do not prove clinical independence. A complete affirmative singleton followed by a maximal unclassified word run, unresolved original predicate, or the first exterior comma's full original tail may retain quantity and timing **provisionally**, with the exact tail attached on normalized labels. This last alternative neither treats a comma as an independent sentence nor issues a dose; a genuine full interpretation takes precedence. An original unresolved scope operator prevents its opaque interval from acting as an independent clause. Missing clinical roles stay absent, the original words remain editable, and a verified interpretation of more original tokens outranks opaque coverage regardless of ordinary preferences. Do not rerun the parser, extract a dose from an unresolved clause or widen an administration across it. When safe separation cannot be proved, retain the whole ambiguous region uncoded.

### Layer ownership

| Layer | Owns | Does not own |
| --- | --- | --- |
| Registered language providers and lexer | Vocabulary, surface recognition, source spans, locale capabilities and typed lexical candidates. | Clinical attachment, scope, or scheduling. |
| Registered HPSG productions | Typed scope, valence, attachment, quantity and temporal ownership, polarity, coordination and declared ambiguity. | Output-format or execution policy. |
| Bounded native chart | Indexes, admits, transports, packs and realizes the registered deductions. | A second grammar, token-based reinterpretation, or a second executor. |
| Native clinical graph and canonical course | The selected medication and procedure facts, independent actions, shared references, authored source and uncoded details. | Repairing missing grammar or inventing an executable dose, clock or course. |
| Realization and FHIR adapters | Render selected meaning; import independently supplied supported R5/R6 into typed facts, and project those facts faithfully. | Re-parsing emitted prose, selecting ownership or using FHIR to repair grammar. |
| Scheduling and supply | Consume typed executable facts and report genuinely non-executable constraints through the existing public contract. | Inferring clinical facts from SIG text. Do not change 0.3.2 execution policy as a side effect of 0.3.3 grammar recovery. Verify parity using identical typed inputs; investigate actual downstream differences separately. |

### Language extension acceptance

Freeze the built public package before adding a language. Its pack may register original tokenization/morphology, terminology, literal date layouts, typed grammatical productions and normalized presentation; adding that pack cannot edit the parser, chart, selected projection, wire adapters, or scheduler. Original lexical sources and grammatical equations compile under exactly the same mandatory work and ownership checks as stock. A declared locale cannot acquire a procedural whole-input lexer through the legacy registration API. Changing terminology requires explicit registration or a new immutable catalog identity; a warmed parse never enumerates a catalog to detect mutation.

Acceptance uses the **already built** public package, an external pack module and no private imports. Check genuine language-specific grammar and opposition, typed amount/route/clock/date across detached canonical and FHIR forms, normalized own-language reopening, unchanged stock languages before/after registration, and no stale readings after replacement. Run `npm run check:language-extension` after building the host. Strict rendering templates operate only on declared selected clinical fields, never on raw text, other candidates or the parser. Their work is bounded by installed template size and emitted bytes. A tiny pack need not cover every clinical construction; unsupported output uses the complete default representation, not an incomplete translation. Stock rendering and tokenizer preprocessing outside the declared primitives are not automatically covered by chart certification.

### One registered authority, bounded execution

Use `npm run audit:composition-work -- --json` for the actual default registered cohort: every port reports original-source authentication, recognizer cost, complete lexical-to-active-facet cost, issues and deferred payload status. `--require-work` exits nonzero while any installed source is missing either proof. This is not a certificate for arbitrary tokenizer/provider options, selected clinical payload implementation, or rendering. The authoring installer requires both proofs for every stock and configured source; an arbitrary eager callback is not certifiable, even on an authenticated row. This lexical-work certificate is distinct from a practical bound on combinations of constituents.

- Score ties use the exact lexicographic order of persistent proof descriptions (authored preference, local rule/feature key, left, right). A parse-local balanced ordered interner compares previously ranked children by their current in-order positions; rotations cannot change their relative order. With R distinct descriptions, insertion takes O(log²(R+1)) tree steps and comparisons take O(log(R+1)), plus local key/string bytes. No comparison traverses selected histories, drops tied supports or realizes a clinical value. Lexical matching, chart admission, rank bookkeeping and selected output work are separate bounds.
- Independent finite roles are joined only through compatible observed role sets. For nine standing Time roles (including genuine civil start, end and local calendar exclusion), at most 511 nonempty classes exist **per posting direction at one split**. In a frozen index this costs at most 511 common-role checks and 73,584 inverse-word reads; with arbitrarily interleaved arrivals the corresponding limits are 261,121 and 2,350,089. Both directions, source construction, mask construction, and rows from genuinely compatible classes are separate costs. Zero eligible pairs does not mean zero index work.
- Reading the winning result evaluates only the declared selected daughter values, once per node in an iterative postorder. Every strict production must explicitly declare its selected input roles: unary left/none; binary left/right/both/none. A relation that needs a right-hand value but only the left-hand extent declares `selectedInputs:"right"`; reading the hidden left value is invalid. Hard punctuation, a heading and a scope introducer need not be realized. The engine charges O(V+E) on this selected dependency DAG, excluding the work of individual clinical result builders and the size of actual output. A branch with a shared recipient projects the original recipient and its selected branch tokens, not the continuous text envelope spanning its siblings.

- A registered production and its declared typed requirements are authoritative. An observer may expose a fact the production selected: its original daughter/owner, exact source extent, role, outstanding valence, scope and polarity. Carry that evidence through admission, projection and transfer; do not reconstruct it from a token spelling, whichever candidate appeared first, or the last item in a normalized argument array.
- Admission may reject only where a necessary condition of the registered operation is disproved. Use typed port, source incidence, span, dependency and compatibility intersections. Unknown but compatible support remains eligible. A closed constituent must not borrow timing, dose, polarity or another selected argument from its neighbor. A chart veto that disagrees with a directly invoked registered operation is a bug, not missing grammar.
- Share the predicate or typed observation at its original owner. Reuse the same evidence in original, compiled and actual chart paths. Do not add a parallel whitelist, duplicate token scan, alternate semantic engine, legacy fallback, speculative formatting, greedy tie-break or arbitrary cap to make a case pass.
- Declare each stock grammar family once in `src/composition/runtime-registry.ts`; the authoring entry imports the same declarations. Its module under `src/composition/grammar/<family>/` owns original lexical ports, typed daughter requirements, exclusions and rule results. Installing a family must not require adding a case to the parser, generic kernel, projection or scheduler. The engine in `src/composition/kernel.ts` has no semantic imports. No retired controller or loading option may bypass it.
- The authoring entry uses `compileBoundedGrammar`. The patient-facing entry specializes the same trusted declarations and builds chart indexes without running or importing the verifier. The registered equations use finite or original-evidence slots and checked incidence; an opaque callback, two unbounded partner populations, or unproved recursive source extent rejects the installation. Uncertified prototypes preserved in history and source ledgers are not alternate runtime paths. The selected local course hides all history before public projection.
- The installer, not the family, enumerates every physical source posting in its declared original orientation. Each legal row has one authenticated mapping to its live features and selected payload. A port with no bounded original endpoint or no registered row interpretation is rejected. No per-family scan, source reselection, or alternate input emitter is invoked.
- Separate three bounds: chart admissions, original lexical posting density, and work actually done constructing/recognizing/projecting rows. A one-result-per-start function can still rescan all suffixes. A finite trie has constant declaration-dependent width; variable-length nouns need an original indexed or amortized argument, not a width cap. A deferred formatter still owes output-sensitive work for the selected interpretation. Unproved callbacks are not evidence of bounded runtime.
- Terminology catalogs and their entries are immutable by caller contract. Replace a catalog by identity or register a provider revision to change it. A warm parse performs fixed catalog-reference lookups, never defensive content scans. A locale may register additional declarative grammatical families; the same public installer checks their source work and composition bounds. The locale supplies vocabulary, not a fallback parser.
- Provider outputs are local: a selected spelling, exact extent, original typed value and producer. The source context supplies neither an older chart nor a pre-composed interpretation. A medication quantity is licensed only by its actual positive owner; timing may attach only at that owner's available exterior. A registered procedure may positively prove that it has no medication, but absence of a quantity is not that proof.

### Admission of a new grammar relationship

A family registration is not by itself evidence of generalization. Each production must express a distinct grammatical relationship, not enumerate combinations of independent relations (such as a particular combination of guard, schedule, dose and delimiter). Prefer connecting existing typed daughters. A whole-input restriction is justified only by a real closed-source obligation such as resolving an otherwise ambiguous reference, not by convenient search pruning.

Each potentially multiplying join must be justified by an enforceable bound: an original unique/incidence relationship, a factorized independent product, or an equivalent checked bound on both candidate discovery and multiplicity *within* matching index buckets. An index alone is not a bound. Continuations expose only fields capable of changing a still-legal future deduction; sealed history is inaccessible and realized on the selected proof. No beam, arbitrary search limit, first success or favorable stress timing substitutes for this requirement. Reject unsupported registrations rather than widening the chart. The reconstruction is incomplete until the compiler enforces the full contract; the current executable guards and growing adversarial suite are necessary, not a claim of completion.

### Packing, projection and verification

- Compose by registered unary/binary equations over indexed, adjacent, typed inputs. Every eligible complete candidate competes. Do not settle scope by first success. Independent histories use a factored continuation interface exposing exactly the still-live owner/requirements. Preserve derivations as a DAG and realize the winning payload after selection. Packing may not discard still-correlated alternatives or the original incidence of an operand.
- `src/composition/parse.ts` runs the installed grammar; `src/composition/projection.ts` publishes only the winning typed program. Canonical and FHIR adapters can serialize or import supported facts; neither they nor the scheduler are the source of missing grammar. Preserve ambiguous or unsupported text without making up doses.
- Run `npm run check:composition` and the reconstruction operation and public-clinical tests. Validate actual original owners and rejected opposing scopes, clinical outcomes on each carrier, and each originating carrier's normalized EN/TH labels after fresh parsing. Repeated width and unselected alternatives must not cause eager product growth. Record failed probes as well as successful joins.
- Compare against the frozen reference for behavioral discovery, not approval by parity. `docs/composition-migration/*.jsonl` is a non-runtime source ledger: old path, valid constraints/exclusions, replacement operation and witnesses or explicit gaps. It does not install rules. Unknown/partial cases stay open. The old native combination guide and implementation-specific tests describe the historical system only.

## Goal

Move `ezmedicationinput` from a single mutation-heavy parser pass toward an explicit pipeline:

1. surface scan
2. lexical normalization / expansion
3. semantic annotation
4. clause parsing
5. ambiguity scoring
6. semantic lowering to FHIR and human-readable text

The maintenance problem in this project is no longer raw recognition coverage. It is precedence drift:
- route vs site
- meal timing vs workflow timing
- explicit vs inferred schedule
- PRN reason vs trailing instruction
- clause-local semantics vs carry-forward semantics

The fix is to make those layers explicit.

## Current Direction

The parser now assembles a canonical-clause-backed `ParserState` directly and then lowers to FHIR/text from canonical outputs.

Public outputs now already depend on canonical structure:
- `ParseResult.meta.canonical.clauses`
- `ParseBatchResult.meta.canonical.clauses`
- FHIR lowering
- localized formatting

Each parsed segment becomes one `CanonicalSigClause` with:
- `dose`
- `route`
- `site`
- `schedule`
- `prn`
- `additionalInstructions`
- `warnings`
- clause `span`

That means canonical is now the parser’s semantic working surface, not just metadata hung off the side.

For the grammar layer, this repo is currently choosing an in-repo recursive-descent parser over a new runtime dependency such as Chevrotain.

Reasoning:
- the project already has its own lexer and canonical semantic model
- keeping runtime size and compatibility simple still matters for this package
- the current clause language is narrow enough that a local grammar is maintainable
- suggestions can still be derived later from grammar productions without committing the package to a larger parser toolkit today

## Language-pack boundary during native realization (2026-11-17)

Future locales must plug into language-specific lexicons, grammar licensing,
realization templates, and suggestion adapters; the canonical clinical facts,
clinical composition, execution, and FHIR adapters must remain locale-neutral.
While touching `canonical/format-course.ts`, extract hardcoded EN/TH
course-level wording behind locale-owned realization rather than expanding
language conditionals. Reuse existing locale registries; no second parser,
full language-pack framework, or ordinary-path performance regression.
The concrete EN/TH course realizers live under src/locales/course/ and use the existing SigLocalization registry.

## Complete language-provider boundary (2026-11-29)

All actual language recognition, script policy and wording belongs to existing
registered adapters, lexer packs or declarative lexical features, including
inherited code. Shared HPSG composition, semantic graphs, canonical ownership,
execution, FHIR, suggestions and formatting consume typed facts and provider
capabilities. There is no exception for an old shared language branch. Registered
terminology and translations, provider implementations, default locale identifiers
and interchange compatibility are legitimate data boundaries.

A raw-source recognizer must be expressible through the existing external
provider registration when canonical lexical tokens do not already carry its
meaning. Moving a regex into a closed stock table does not establish that boundary.
Keep source evidence and ordinary English/Thai behavior; avoid a new grammar
framework, parallel parser, repeated passes, broad scans or defensive machinery.

The preliminary third-language demonstration is a private external runtime
consumer. It proves generic dispatch and authored-source fallback without shipping
a new supported locale, expanding the clinical acceptance surface, or creating
review obligations for undeclared language features.

## Native course authority (2026-11-16)

The canonical clause/regimen pipeline now continues into a complete native
clinical course **before** either public FHIR projection. The parser remains
one typed HPSG pass; this is not a second grammar or a competing parser IR.

- `canonical/course.ts` defines the version-neutral clinical facts. No native
  course or administration extends `FhirDosage` or `DosageInstruction`.
- `canonical/compile.ts` composes existing scoped clauses and parallel regimen
  phases. Syntax/source spans are evidence, not another editable dosage truth.
- Native models have no public editor or mutation lifecycle. Independent valid
  R5/R6 input supports best-effort formatting and conversion. Historical edits
  to emitted FHIR and stale-marker reconciliation are best effort only, with no
  further feature or correctness work. Authored SIG phase sequencing remains
  in scope; internal facts need no defensive copying or compatibility machinery.
- `canonical/format-course.ts` renders native facts without R5 lowering.
- `execution/engine.ts` consumes native facts only. Its resolved administration
  windows separately own recurrence origin, first eligibility, exclusive end,
  completion point, and civil cap clock. Scheduling, repeat-cycle horizon, and
  supply use that same phase resolution, not three interpretations of a Date.
  `stage.count` repeats that individual stage; `course.cycleCount` bounds
  whole-course cycles. The grammar's finite course count must never be stored
  in the R6 step count. Its R6 course modifier and the existing R5 bridge retain
  the finite bound, including the last cycle's remaining active interval.
- `execution/calendar.ts` owns the existing timezone/DST/calendar primitives;
  it knows no medication, FHIR, or parser representation.
- `adapters/canonical-course.ts` imports R5/current R6 and exports them. Only
  R5-boundary operations invoke `dosage-course.ts` persistence reconciliation.
- `schedule.ts` is the public input-normalization facade; the old FHIR-shaped
  execution implementation and alternate flat-course phase traversal are gone.

`parseSig().meta.canonical.course` is the internal authority; `.fhir` stays R5
and `.fhirNext` stays the current R6 export. `fromFhir` imports current R6
straight into native meaning and formats that meaning; the returned R5 rows
are outputs only. Existing R5 callers remain supported and do not migrate.

Known clinical changes must override retained external data on export. Unknown
source fields stay separate as provenance and must not silently execute. Native
constraints use an owned list of scope/value/period limits, not the three
R5 maximum-dose fields. Standard clinical codes/units can remain shared enums;
sharing a stable code vocabulary is not permission to use a FHIR wire object
as the internal course model.

Do not add wire-extension decoding, R5/R6 conversion, or a second phase-boundary
implementation to native compilation, formatting, or execution. Architecture
and native-edit tests enforce those boundaries in addition to the established
clinical regression corpus.

## Target Pipeline

### 1. Surface Scan

Responsibility:
- scan raw text directly
- emit exact tokens with exact spans
- preserve separators and punctuation as structural surface facts
- keep raw text lossless and authoritative

Examples of surface token kinds:
- `TEXT`
- `SEPARATOR`
- `PUNCTUATION`

Important rule:
- source spans come from scanning, not from rematching rewritten text
- no medication-domain semantics belong in surface token kinds

### 2. Lexical Normalization / Expansion

Responsibility:
- classify surface text into coarse lexical kinds
- split compact forms while preserving provenance
- keep lexical kinds generic and non-domain-specific

Examples of lexical kinds:
- `WORD`
- `NUMBER`
- `NUMBER_RANGE`
- `ORDINAL`
- `TIME_LIKE`
- `SEPARATOR`
- `PUNCTUATION`

Important rule:
- lexical kinds stay coarse
- no irreversible semantic decisions happen here

### 3. Semantic Annotation

Responsibility:
- attach medication meaning as reusable candidates and word classes
- preserve ambiguity instead of collapsing it early
- centralize domain lexicons so parser passes stop repeating ad hoc string checks

Examples of current annotation buckets:
- `routeCandidates`
- `siteCandidates`
- `timingAbbreviation`
- `eventTiming`
- `dayOfWeek`
- connector roles
- workflow / application / count word classes

Important rule:
- specialty knowledge should be one producer of generic candidates, not a dedicated schema branch

### 4. Clause Parser

Responsibility:
- convert annotated token streams into clause-shaped candidates
- produce explicit semantic structure instead of mutating FHIR fields directly

Core IR:
- `CanonicalSigClause`

Later likely sub-expressions:
- `DoseExpr`
- `RouteExpr`
- `SiteExpr`
- `ScheduleExpr`
- `PrnExpr`
- `AdditionalInstructionExpr`

Examples:
- `1 tab po bid`
- `apply cream to scalp nightly`
- `1 drop OD qid`

Each clause should preserve:
- raw text
- source span
- parsed structure
- unresolved text when present

### 5. Ambiguity Scorer

Responsibility:
- rank competing interpretations
- keep precedence rules out of parser rule ordering

Examples of ambiguity to score:
- `od` = once daily vs right eye
- `after` = meal timing vs topical workflow
- route implied by site vs site implied by route
- attachment of trailing text to PRN vs additional instruction
- carry-forward vs local reset in multi-clause sigs

Useful scoring principles:
- explicit beats inferred
- fewer leftovers beats more leftovers
- route/site coherence gets a bonus
- improbable clinical combinations get penalties
- preserve raw free text even when structure is uncertain

### 6. Semantic Lowering

Responsibility:
- convert canonical clauses into:
  - FHIR `Dosage`
  - localized text
  - suggestions / completions

Important rule:
- grammar and lexical code should not mutate FHIR directly
- FHIR is an output format, not the parser’s working memory

## Suggestions Direction

Suggestions should eventually come from parser state:
- valid next token classes
- valid next semantic transitions
- active clause expectations

Not from:
- broad cartesian assembly of whole phrases
- global string-product generation followed by filtering

## Migration Plan

### Stage 1

Done or in progress:
- preserve deterministic parser behavior
- add `canonical.clauses` adapter on parse results
- keep existing parser as the source of truth

Definition of done:
- exact source spans are authoritative in the token path
- compatibility parser remains behaviorally stable against the locked test corpus
- canonical clause storage exists as the parser’s real semantic state, not only a post-parse scaffold

### Stage 2

Next:
- finish moving parser hot paths to shared annotation helpers first
- centralize token class predicates and semantic lexicons
- reduce repeated string-set checks across parser passes

Current footing:
- `lexInput()` remains lexical only
- parser-facing `tokenize()` now adds a semantic annotation layer on top
- annotations use generic candidate buckets such as `siteCandidates` and `routeCandidates`
- specialty shorthand like ocular abbreviations is now one producer of generic candidates, not a dedicated schema slot

Definition of done:
- parser hot paths no longer reach directly into timing/route/day raw maps when a shared annotation helper exists
- repeated connector / workflow / site-modifier / count-word string sets are removed from the compatibility parser
- ambiguity such as `od` remains preserved in annotations until parser/scoring time

### Stage 3

Then:
- finish moving clause assembly into explicit collectors and native canonical state
- keep removing mutation-heavy inline precedence blobs from the parser entrypoint

Definition of done:
- `parseClauseState()` is an explicit ordered collector pipeline rather than one giant inline mutation loop
- canonical clause fields are written directly during parsing
- leftover collection, warnings, and advice/site resolution remain post-collectors rather than inline branch clutter
- no parser step reconstructs semantic truth from an older duplicate shell

Current native slice:
- additional-instruction/advice parsing now runs through `src/advice.ts`
- vocabulary lives in `src/advice-terminology.json`
- advice is parsed into `AdviceFrame[]` first and then coded by rule matching
- the old `maps.ts` additional-instruction phrase bag has been removed
- `parseClauseState()` now runs through a recursive-descent clause grammar
- `CoreTerm` is split into schedule / route / site / count / dose / connector productions
- phrase-level schedule grammar now owns cases like `twice daily`
- multiplicative cadence like `1x3` / `1.5 x3` is now a grammar term rather than a parser pre-scan
- custom route phrase/descriptor lookup is built once up front instead of inside the main token loop

### Stage 4

After that:
- introduce an ambiguity scorer
- move precedence decisions out of ordered heuristic branches

Definition of done:
- `od` ocular vs once-daily is resolved through explicit candidate/scoring logic
- `after` / `before` meal-vs-workflow handling is resolved through explicit candidate/scoring logic
- PRN tail attachment and clause carry-forward stop depending primarily on branch order

### Stage 5

Later:
- rebuild suggestions from grammar/parser state
- optionally add tiny ML only as reranker/classifier, not as the core parser

Definition of done:
- suggestions come from parser/clause state, not broad phrase permutation products
- any learned component is optional, local, and constrained to reranking/classification

## Immediate Design Constraint

No cloud LLM in the critical path.

If learned behavior is added later, it should be:
- local
- optional
- deterministic in integration behavior
- scoped to ambiguity resolution, not full semantic generation


## 2026-11-17 — Native model review and hard merge gates

- Understood clinical concepts require explicit typed fields. Known safety
  scopes, limits and exclusive quantity/count/expression choices, site
  references, and event anchors are now typed. Truly unknown wire metadata
  remains opaque provenance only, never executable clinical data.
- Inputs and outputs are immutable **by caller contract**, not by defensive
  copying, freezing or same-instance mutation detection. There is no public
  native edit API. Ordinary independent valid wire conversion preserves supplied
  clinical facts where supported; historical export edits, saved draft/pause
  restoration and source-history reconciliation have no conformance guarantee.
  Per-instance verification need not recheck later caller mutation.
- Preserve responsiveness across ordinary parsing, formatting, FHIR,
  scheduling, supply and suggestion workflows. Investigate reproducible
  regressions and consider absolute latency, realistic usage and cumulative
  cost. Keep detailed measurement policy and results outside product guidance.
- Original audit blocker (resolved in the later direct-adapter checkpoint):
  native-to-R5 used to construct R6 first. Complete R5 and R6 sibling
  projection/import now independently own their source-compatibility codecs.
  The historical issue remains documented here as context, not an active gate.
- Preserve the original PR #13. Update stacked PR #14 only after source,
  compatibility and per-domain performance acceptance is verified.


## 2026-11-17 — Direct sibling adapters and course localization (supersedes prior R5 blocker)

The historical CanonicalCourse -> R6 -> R5 blocker above was resolved
at the complete interchange boundary, not hidden behind a limited fast
path. Native clinical course remains the sole internal authority:

- adapters/r5-course.ts emits strict R5 fields and complete retained edit
  metadata directly from native facts.
- adapters/r5-course.ts reconciles live R5 rows directly. It may decode an
  R6-shaped historical *source snapshot* embedded in an older R5 extension,
  but does not construct a new R6 processing intermediate.
- adapters/canonical-course.ts imports/projects current R6 independently.
  Native parsing, formatting, scheduling and supply do not transit either
  external version on their internal paths.
- Opaque source remains recoverable and inert; understood clinical fields
  are explicit typed values, not generic executable property bags.

Whole-course EN/TH words are a typed CourseLanguage facet on the existing
SigLocalization registry. Shared canonical code computes clinical facts,
dates, conditions and dose/rate scope only. Locale-owned modules in
locales/course/ supply calendars, stages, temporal units, conjunctions,
conditions, exclusions, rate/dose labels and technical fallbacks. An external runtime
consumer can verify registration and inheritance without a second parser or a
new supported production language.

Performance validation covers representative public workflows against a
relevant built baseline. Investigate reproducible regressions and practical
latency costs without compulsory exhaustive sweeps or treating measurement
noise as a product defect.


## 2026-11-17 — Chronological overlap and source replay ownership

Overlapping capped repeat cycles MUST accept actual administrations
in timestamp order, independent of source cycle ordinal. A typed
min-heap is used ONLY when a full first-cycle horizon proves real
overlap; ordinary capped one-stage courses use a cheap structural
non-overlap proof and their established fast path. Supply and nextDue
consume identical accepted timestamps and their clinical rolling-cap
and finite-count allowance; neither makes a second calendar engine.

FHIR R5 and current R6 are independent projections from canonical
meaning. The ancillary instruction graph can lack an Amount even
when the HPSG primary dosage owns an authored quantity. Source
roundtrip may reuse that old text only with source evidence or
verified persisted R5 projection. Historical quantity edits and source-evidence
reconciliation remain best effort only. An inferred default does not claim
to be an authored source quantity.
Persisted source evidence is verified without reparsing or emitting
a new FHIR metadata field; the ordinary parsing and formatting
hot paths never pay a second realization/graph traversal.
