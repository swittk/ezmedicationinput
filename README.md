# ezmedicationinput

`ezmedicationinput` parses concise clinician shorthand medication instructions into editable dosage rows, with [FHIR R5 Dosage](https://hl7.org/fhir/dosage.html) and current R6 export. It is designed for use in lightweight medication-entry experiences and ships with batteries-included normalization for common Thai/English sig abbreviations.

## Features

- Converts shorthand strings (e.g. `1x3 po pc`, `500 mg po q6h prn pain`) into extended editable dosage rows, with separate R5 and R6 projections.
- Parses multi-clause sigs into multiple dosage items (e.g. `OD ... , OS ...`), with all dosage rows available in the complete `batch.fhir` array.
- Emits timing abbreviations (`timing.code`) and repeat structures simultaneously where possible.
- Maps meal/time blocks to the correct `Timing.repeat.when` **EventTiming** codes and can auto-expand AC/PC/C into specific meals.
- Outputs SNOMED CT route codings (while providing friendly text) and round-trips known SNOMED routes back into the parser.
- Auto-codes common PRN (as-needed) reasons and additional dosage instructions while keeping the raw text when no coding is available.
- Understands ocular and intravitreal shorthand (OD/OS/OU, LE/RE/BE, IVT*, VOD/VOS, etc.) and warns when intravitreal instructions omit an eye side.
- Parses fractional/ minute-based intervals (`q0.5h`, `q30 min`, `q1/4hr`) plus dose and timing ranges.
- Supports extensible dictionaries for routes, units, frequency shorthands, and event timing tokens.
- Applies medication context to infer default units when they are omitted.
- Surfaces warnings when discouraged tokens (`QD`, `QOD`, `BLD`) are used and optionally rejects them.
- Generates upcoming administration timestamps from FHIR dosage data via `nextDueDoses` using configurable clinic clocks.
- Auto-codes common body-site phrases (e.g. "left arm", "right eye") with SNOMED CT anatomy concepts and supports interactive lookup flows for ambiguous sites.
- Represents spatial body-site phrases such as `below ear`, `right side of abdomen`, `between fingers`, and Thai forms like `ระหว่างนิ้วมือ` through structured site metadata.
- Exposes body-site lookup/suggestion/listing helpers and SNOMED postcoordination helpers for UI search and terminology workflows.

## Parser architecture

The parser is built around an HPSG-style lexical/sign grammar: tokens become typed signs, signs unify into clause-level structures, and the final projection emits FHIR `Dosage`. It is **not** a pure academic HPSG implementation; deterministic projection is still required for FHIR shape, terminology lookup, formatting, and compatibility behavior.

## Installation

```bash
npm install ezmedicationinput
```

## Usage

```ts
import { parseSig, toFhirR5Dosages } from "ezmedicationinput";

const batch = parseSig("1x3 po pc", { context: { dosageForm: "tab" } });

// Individual clause and its editable dosage row
console.log(batch.count);               // 1
console.log(batch.items[0].fhir);        // Single EzDosage

// Complete batch for multi-dose or phased instructions
console.log(batch.fhir);                // EzDosage[]: extended R5-shaped editable rows
console.log(batch.fhirNext);            // Current FHIR R6 DosageInstruction

// Strict R5 wire export, including the batch course metadata
const r5Dosages = toFhirR5Dosages(batch.fhir, batch.course);
```

Example output:

```json
{
  "count": 1,
  "items": [
    {
      "fhir": {
        "text": "Take 1 tablet by mouth three times daily after meals.",
        "timing": {
          "code": { "coding": [{ "code": "TID" }], "text": "TID" },
          "repeat": {
            "frequency": 3,
            "period": 1,
            "periodUnit": "d",
            "when": ["PC"]
          }
        },
        "route": { "text": "by mouth" },
        "doseAndRate": [{ "doseQuantity": { "value": 1, "unit": "tab" } }]
      }
    }
  ],
  "fhir": [{ "doseAndRate": [{ "doseQuantity": { "value": 1, "unit": "tab" } }] }]
}
```

### Batch dosage output

`parseSig` and `parseSigAsync` return one batch result containing:

- `count`: number of parsed dosage clauses.
- `items[n].fhir`: the editable `EzDosage` for an individual clause.
- `fhir`: `EzDosage[]` containing all extended R5-shaped editable rows; these are not strict FHIR R5 JSON.
- `fhirNext`: native FHIR R6 `DosageInstruction`, with sequential steps and concurrent dosing components.
- `meta.segments`: source ranges for each clause.
- `shortText`, `longText`, `warnings`, and `meta`: batch-level display and diagnostics.

Use `items[0].fhir` when displaying or editing a single dosage, and
`batch.fhir` when processing the complete flat prescription.
`formatSig` and `fromFhirDosage` accept one dosage; `formatSigBatch`
accepts an array of dosages.

The extended rows under `fhir` remain the compatibility/editing surface.
Use `toFhirR5Dosages(batch.fhir, batch.course)` for strict R5 wire export.
This projects the extended clinical fields into supported R5 fields and extensions,
while retaining the supplied course metadata.

Keep each authored instruction in its own course record. In the public R6
shape, `batch.fhirNext` contains that instruction's `step` list and retained
`renderedInstruction`. When starting from one instruction's R5 rows,
`toDosageDetails(rows)` restores the course wrapper. Keep the boundaries between
separately authored instructions when storing or concatenating row arrays.

The `medication-rendered-instruction` extension also carries row-local source
agreement. Its presence on an inner row does not identify a new instruction:
local agreement can have no `instruction` child. A whole-source marker carries
the instruction and its row baselines; explicit course records are preferable
to inferring boundaries from an extension URL.

Source projection fingerprints bind a saved narrative to a particular projected
clinical row and its retained phase context. They are not stable application
course IDs. An R5 → R6 → R5 conversion can add required phase-context metadata,
changing those fingerprints while preserving the dose, timing and source.
Keep your application record identity separately, retain the source metadata,
and let the import/export APIs evaluate agreement with current clinical fields.

The `fhirNext` object follows the **pinned HL7 R6 CI build dated November 13, 2026**,
whose profiles use the version label `6.0.0-snapshot1`. The
[checked-in contract](fhir/r6/official-snapshot1-20261113-contract.json) records
the supported schema: `DosageInstruction.step[].component[]` contains R6
`Dosage` values. Use `fromFhir(fhirNext)` to import that structure.
The [published September 2026 snapshot](https://www.hl7.org/fhir/6.0.0-snapshot1/dosage.html)
uses the same version label but defines `DosageDetails`; that schema is not a
supported interchange target. The importer checks the current structural
contract, not a datatype name or release tag absent from the JSON. Objects in
the structural overlap are accepted, including text-only `renderedInstruction`
objects and structured dosages using shared fields. Acceptance does not identify
which release produced the object or add support for the September schema.

TypeScript callers of the earlier R6 draft should replace `FhirR6DosageDetails`
with `FhirR6DosageInstruction`. Its `step` property is optional, matching the
current wire contract:

```ts
import type { FhirR6DosageInstruction } from "ezmedicationinput";

function firstStepComponents(instruction: FhirR6DosageInstruction) {
  return instruction.step?.[0]?.component ?? [];
}
```

Empty R6 step lists are omitted on output. For a header containing only shared
Element metadata (such as an ID and unknown extensions), use the explicit
`fromFhir` boundary; mixed R5/R6 dispatch cannot infer a version from those fields.
The R5 editing/export APIs are unchanged; the current reader accepts previously
saved R5 rows without a downstream storage migration. New exports encode an
approximation on `SimpleQuantity` using the EMA quantity-operator coding. The
current reader accepts both that encoding and the older package comparator
child. Older package readers may not recover `~` from a new export; this is not
a guarantee that an older reader can interpret every newer extension encoding.

A phase beginning on the day after the preceding phase uses an application-owned
`step.start.contextCode`: system
`urn:ezmedicationinput:CodeSystem:course-phase-event`, code
`previous-phase-next-day`. It names local midnight following the predecessor's
last occupied treatment day. The scheduler derives that date from the completed
phase, including admitted doses and administration durations, so delayed starts,
count limits, and daylight-saving changes retain their meaning. Any supplied
`offsetDuration` or exact `offsetRange` is applied from that midnight. The
relation binds to the current preceding step in the ordered course. Reordering or
removing a step changes that predecessor; a first step has no predecessor and
leaves the relation unresolved.
The existing R5 course metadata preserves this boundary and its annotations
through saves. Patient-facing wording comes from the course language facet.

### Compose independently authored language versions

`combineMultilingualDosages` accepts parsed batches, single R5 `Dosage` values,
ordered R5 arrays, and current R6 `DosageInstruction` values in the same call.

```ts
import { combineMultilingualDosages, getPrimitiveTranslation, parseSig } from "ezmedicationinput";

const result = combineMultilingualDosages({
  "th-TH": parseSig("รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง", { locale: "th" }),
  "en-US": parseSig("Take 1 tablet by mouth twice daily", { locale: "en" }),
});

if (result.ok) {
  const { fhir, fhirNext } = result; // Strict R5 rows and one current R6 course
  const english = getPrimitiveTranslation(fhirNext._renderedInstruction, "en-US");
} else {
  console.log(result.conflicts); // Locale, clinical path and submitted values
}
```

The first locale key owns the original wording and authored quantities. Use
`{ primaryLocale: "en-US" }` to select a different original. Stage order comes
from the clinical course. Concurrent members need a unique correspondence, such
as distinct coded sites or authored clock times. A missing clinical fact, a
different fact, or an ambiguous match returns a conflict.

The locale keys identify clinician-supplied language versions of the full SIG.
Structured facts are compared independently of that wording. To associate opaque
supplemental instructions or PRN wording, pass their conflict paths in `pairedText`, for example
`["stages[0].administrations[0].additionalInstructions[0]"]`. Only use paths for
wording you have confirmed conveys the same instruction. Both slots must have
wording and their structured context must agree. Wording the parser retained
without interpreting is paired the same way, for example
`["stages[0].administrations[0].instructionGraph.opaqueSpans[0]"]`. A path names the
same position on both sides. A conflict reports both texts only when that path can pair them.

Original wording and embedded translations travel on the relevant primitive
companions, such as `_renderedInstruction`, `additionalInstruction[]._text`, or
`asNeededFor[]._text`.
Use `getPrimitiveTranslation` or `getPrimitiveTranslations` to read them.
`withPrimitiveTranslation` and `withPrimitiveLanguage` return new companion
values while preserving the other annotations. Pass `"markdown"` as the fourth
argument of `withPrimitiveTranslation` when writing R6 `renderedInstruction`,
or pass `undefined` as the content to clear one exact locale.

### Identify clinical text that still needs translation

`hasUntranslatedText(dosage, locale)` returns `true` when clinically meaningful
authored text lacks a supported localization for the requested locale. It accepts
parsed batches, single R5 `Dosage` values, ordered R5 arrays, and current R6
`DosageInstruction` values.

The check uses existing structured meaning, registered terminology and explicit
translations. It includes uncoded instructions, PRN reasons, leftover text and
authored qualifiers that their codes do not fully represent. An independently
authored R6 instruction without structured administrations is checked, including
its language or translation metadata. Generated narrative summaries accompanying
structured administrations do not by themselves set the flag.

Quantity-unit labels follow the same rule: a registered localized label, shared
metric notation, or an explicit whole-unit translation can cover the wording.
A physical code alone does not cover an authored qualifier such as “blue
measuring scoop” or the body-surface qualification in “% BSA”.

```ts
import {
  hasUntranslatedText, parseSig, withPrimitiveTranslation, type FhirDosage
} from "ezmedicationinput";

const structured = parseSig("Take 1 tablet daily");
hasUntranslatedText(structured, "th"); // false: the structured instruction localizes

const advice: FhirDosage = {
  patientInstruction: "Keep your symptom diary with you"
};
hasUntranslatedText(advice, "th"); // true: this authored advice needs translation

const translatedAdvice: FhirDosage = {
  ...advice,
  _patientInstruction: withPrimitiveTranslation(
    undefined, "th", "เก็บสมุดบันทึกอาการไว้กับตัว"
  )
};
hasUntranslatedText(translatedAdvice, "th"); // false
```

Use the boolean alongside `combineMultilingualDosages` to indicate whether a
language version still needs authored text translated. Explicit translations on
primitive companions, canonical translations and compatible locale tags follow
the same localization conventions as the other dosage APIs.

### Compare dosages without composing or executing them

`compareDosages` uses the same complete clinical agreement traversal as
`combineMultilingualDosages`. It accepts native courses or administrations,
parsed results, R5/EzDosage rows or ordered arrays, and R6 instructions. Existing
native courses are reused and wire inputs are imported once. The boolean helper uses that same kernel with diagnostic collection disabled;
Structural/Permissive same-reference calls exit immediately and direct saved-data
comparison does not construct diagnostic paths. The comparison
does not parse source prose, project the input to another FHIR version, schedule
doses, or mutate caller data.

```ts
import { areDosagesEquivalent, compareDosages, parseSig } from "ezmedicationinput";

const english = parseSig("1 tab po bid", { locale: "en" });
const thai = parseSig("รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง", { locale: "th" });
const result = compareDosages(english, thai);
// { status: "equivalent", differences: [] }

const same = areDosagesEquivalent(english, thai); // true only for "equivalent"
const changed = compareDosages(english, parseSig("2 tabs po bid"));
// status: "different"; differences contain the canonical path and both values

const savedDataChanged = !areDosagesEquivalent(english.fhir, thai.fhir, {
  mode: "permissive",
});
```

| Mode | Compared data and defaults |
| --- | --- |
| `clinical` (default) | Native clinical meaning, proven registered unit conversions, unordered event sets, and uniquely aligned parallel members. Unknown units or unmodeled clinical content produce `indeterminate`. |
| `structural` | The supplied representation, with exact values, array order, authored text, IDs, and metadata. For a parsed batch it selects `fhirNext`; for a parsed single result it selects `fhir`, excluding parser diagnostics. |
| `permissive` | Structural legacy change detection: normalizes absent/undefined and empty optional arrays, ignores dosage-row and dose-entry IDs, and compares event/weekday/clock arrays as multisets. Duplicate counts, row/phase order, null, and nested metadata IDs remain significant. |
| `custom` | Clinical comparison with explicit `policy` overrides. |

A clinical difference is established independently of incidental wording or
generated names. Phases, predecessor dependencies, choices, shared allowances,
independent tracks, relative boundaries, route/site/allocation, quantities,
PRN conditions, maxima, and material advice remain significant. Registered
mass or volume conversions do not infer product strength, and calendar months
are not assumed to have a fixed number of days. An ambiguous correspondence or
unpaired supplemental text is `indeterminate`, rather than a claim of equality.

The `policy` options are `units` (`registered` or `exact`),
`missingUnits`/`unknownUnits` (`indeterminate` or `exact`),
`unknownContent` (`indeterminate`, `exact`, or `ignore`),
`ordering` (`clinical`, `preserve`, or `multiset`),
`narrative` (`clinical`, `preserve`, or `ignore`),
`generatedIds` (`ignore` or `preserve`), and
`emptyValues` (`absent` or `preserve`). Use exact or ignored unknown content
only when the caller has established that policy for its use case. Ordering
options never erase phase order, instruction order, or relationship bindings.
Structural modes compare the supplied data shape; unit and unknown-content
interpretation belong to Clinical/Custom. The `emptyValues` switch applies to
Structural/Permissive; clinical import already normalizes absent optional
collections.

For example, `{ mode: "custom", policy: { units: "exact",
narrative: "preserve" } }` preserves authored quantity units and full SIG text.
`primaryLocale`, `otherLocale`, and `pairedText` can establish confirmed
supplemental wording associations using the same paths as multilingual
composition. A `resolveAnchor(boundary, side)` callback can return a shared
identity for an otherwise unresolved external anchor; retained displacement
still has to agree. It supplies context, not a guessed date or a schedule.

### R5 clocks alongside event-based timing

For mixed schedules such as `1 tab with meals and @ 10:00`, the R5
`Timing.repeat.when` retains the meal event. Additional clocks are stored in
`Timing.repeat.extension` under
`urn:ezmedicationinput:StructureDefinition:medication-timing-additional-clock`.
Read each matching extension's `valueTime`; `_valueTime` holds its optional
primitive metadata. Do not rely only on `repeat.timeOfDay` to recover clocks
from a mixed R5 schedule.

```json
{
  "repeat": {
    "when": ["C"],
    "extension": [{
      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-additional-clock",
      "valueTime": "10:00:00"
    }]
  }
}
```

### Internal native clinical model (unstable)

**INTERNAL USE ONLY — NOT A BACKWARD-COMPATIBLE API OR PERSISTENCE FORMAT.**
`CanonicalCourse`, `CanonicalStage`, `CanonicalAdministration`, their
nested clinical types, `meta.canonical`, and the native
import/project/format helpers are implementation surfaces for EZMED
development. **Their structures, identities, field names, invariants, and
function signatures may be changed or removed at any time without
deprecation, migration, compatibility adapters, or support for earlier
internal shapes.** This remains true even where TypeScript types or helper
functions are currently exported from the package. Do not persist these
objects, build downstream integrations against them, or assume one version
can load another version's internal model.

**Only the documented external interchange contracts are compatibility
boundaries:** `.fhir` and the established R5 editing/persistence APIs
remain R5-shaped; `toFhirR5Dosages` produces strict R5 wire output.
`.fhirNext` and `fromFhir` use the *current supported* R6
structure, not obsolete R6 drafts. The internal model is deliberately free
to evolve for maximum clinical expressiveness, performance, and
maintainability; no old internal representation must be retained.

Native courses are parser implementation data. EZMED does not expose a native
editing workflow. Parser and projection outputs, including borrowed provider
listings, are immutable by caller contract; ordinary imports do not deep-clone
or freeze them defensively. Instruction action and concept vocabulary lookups
and listings also return borrowed immutable definitions.
Applications that modify external R5 or current R6 data pass those values back
through the corresponding import boundary. Native scheduling, formatting, and
supply consume clinical facts directly; the R5 reconciliation bridge is confined
to R5 persistence and interchange.

### PRN reasons & additional instructions

`parseSig` identifies PRN (as-needed) clauses and trailing instructions, then
codes them with SNOMED CT whenever possible.

```ts
const result = parseSig("1 tab po q4h prn headache; do not exceed 6 tabs/day");

result.items[0].fhir.asNeededFor;
// → [{
//      text: "headache",
//      coding: [{
//        system: "http://snomed.info/sct",
//        code: "25064002",
//        display: "Headache"
//      }]
//    }]

result.items[0].fhir.additionalInstruction;
// → [{ text: "Do not exceed 6 tablets daily" }]
```

Default symptom vocabulary is vendored declaratively in `symptom-terminology.json`.
It currently contains 100 exact coded symptom concepts with Thai/English surfaces;
HPSG PRN/condition recognition, coding, localization, and `suggestSig` consume the
same derived terminology index. Applications can add shared symptom vocabulary at
runtime through `symptomMap`:

```ts
parseSig(input, {
  symptomMap: {
    migraine: {
      text: "Migraine",
      coding: {
        system: "http://snomed.info/sct",
        code: "37796009",
        display: "Migraine"
      }
    }
  },
  prnReasonResolvers: async (request) => terminologyService.lookup(request),
  prnReasonSuggestionResolvers: async (request) => terminologyService.suggest(request),
});
```

`prnReasonMap` remains supported as a backward-compatible PRN-only override and
takes precedence over `symptomMap` for the same surface. Public helpers
`listSymptomDefinitions`, `resolveSymptomDefinition`, and
`findSymptomDefinitionByCoding` expose the default terminology without coupling
callers to PRN internals.

Use `{reason}` in the sig string (e.g. `prn {migraine}`) to force a lookup even
when a direct match exists. Additional instructions are sourced from a built-in
set of SNOMED CT concepts under *419492006 – Additional dosage instructions* and
fall back to plain text when no coding is available. Parsed instructions are
also echoed in `ParseResult.meta.normalized.additionalInstructions` for quick UI
rendering.

When a PRN reason cannot be auto-resolved, any registered suggestion resolvers
are invoked and their responses are surfaced through
`ParseBatchResult.items[n].meta.prnReasonLookups` so client applications can prompt the user
to choose a coded concept.

### Formatting multi-item results back to sig text

Use either helper depending on your source:

- `formatParseBatch(batch, style?, separator?)` when you already have `parseSig` output.
- `formatSigBatch(dosages, style?, { separator })` when you have an array of FHIR `Dosage` entries.
- `formatSig(dosage, style?, options?)` / `fromFhirDosage(dosage, options?)` when you want
  locale-aware long-text rendering controls for a single dosage.

```ts
import { formatParseBatch, formatSigBatch, parseSig } from "ezmedicationinput";

const batch = parseSig("1 tab po @ 8:00, 2 tabs po with lunch, 1 tab before dinner, 4 tabs po hs");

const shortSig = formatParseBatch(batch, "short");
// => "1 tab PO 08:00, 2 tab PO CD, 1 tab PO ACV, 4 tab PO HS"

const shortFromFhir = formatSigBatch(batch.items.map((item) => item.fhir), "short");
// => same combined short sig text
```

Formatting options:

- `locale`: selects the registered localization, such as `"en"` or `"th"`.
- `realizationMode`: defaults to `"normalized"`. Use `"roundtrip"` when the
  generated text is expected to be parsed again: it chooses attachment-safe
  wording. With a locale or custom localization, structured directions use the
  requested wording even in roundtrip mode. To replay verified original wording
  such as a divided daily total, request roundtrip without a target locale.
- `i18n`: overrides or augments the registered localization callbacks.
- `pairedSiteWording`: defaults to `"each"`. In normalized long text, use
  `"both"` to name both sites and retain the per-site dose, for example
  “Instill 1 drop in both eyes (dose per eye)” or “หยอดตาข้างละ 1 หยด ให้ครบทั้งสองข้าง”.
- `groupMealTimingsByRelation`: compacts repeated meal relation phrases when all
  meal anchors share the same relation.
  Example EN: `after breakfast, lunch and dinner`
  Example TH: `หลังอาหารเช้า กลางวัน และเย็น`
- `includeTimesPerDaySummary`: prepends a daily count when the formatter can
  safely infer one from explicit daily anchors and no cadence already exists.
  Example EN: `three times daily after breakfast, lunch and dinner`
  Example TH: `วันละ 3 ครั้ง หลังอาหารเช้า กลางวัน และเย็น`

Notes:

- `groupMealTimingsByRelation` only applies to homogeneous specific meal anchors
  (`before breakfast/lunch/dinner`, `after breakfast/lunch/dinner`, or `with breakfast/lunch/dinner`).
  When additional non-meal daily anchors exist, the formatter groups the meal
  subset and leaves the extra anchors explicit.
  Example EN: `before breakfast, lunch and dinner and at bedtime`
  Example TH: `ก่อนอาหารเช้า กลางวัน และเย็น และก่อนนอน`
- `includeTimesPerDaySummary` is independent from meal grouping. It counts
  explicit daily anchors only when no `frequency`, `timingCode`, interval, or
  day-of-week cadence is already present.

### Sig (directions) suggestions

Use `suggestSig` to drive autocomplete while the clinician is typing medication
directions. Completion is bounded and shares the parser's terminology and locale
lexicons instead of generating a Cartesian product of canned sig strings. It
accepts the same `ParseOptions` context plus a `limit` and optional custom PRN
reasons.

```ts
import { suggestSig } from "ezmedicationinput";

suggestSig("1 tab po q", { limit: 5 });
// → ["1 tab po qd", "1 tab po qid", "1 tab po q1h", ...]

suggestSig("ทา", { locale: "th", limit: 5 });
// → ["ทา", "ทา วันละครั้ง"]
```

Highlights:

- Complete semantic prefixes are recognized through the live parser/HPSG path
  and short-circuit instead of searching an unrelated suggestion universe.
- Action, route, unit, body-site, PRN, frequency, and timing extensions supplied
  through `ParseOptions` participate in autocomplete where applicable; parser
  terminology remains the source of truth.
- Thai suggestions use the parser-owned Thai lexicon, including Thai defaults,
  action prefixes, grammar words, and PRN symptom tails rather than falling back
  to English shorthand.
- Unit, route, timing, clock, PRN, and meal-dash partials use bounded specialized
  completion paths; unknown prefixes cheaply return no suggestions.
- Suggested representative EN/TH completions are regression-tested by reparsing
  them through the real parser with no leftover text.
- `npm run bench:suggest` reports latency, throughput, and retained/peak memory
  without imposing timing-sensitive test thresholds.


## Extending course realization to another language

**Internal extension example:** the native course-realization facet and its
clinical-model inputs are not a versioned third-party plugin contract.
They may be restructured along with the internal model, without preserving
previous facet shapes. Future language packs should depend on language
boundaries and shared clinical semantics rather than pinning a historic
`CanonicalCourse` layout.

Whole-course wording is a typed optional `course` facet on the existing
`SigLocalization` registration. It complements the same `formatShort` and
`formatLong` clause hooks—there is no separate registry or second parser.

The `formatLong` callback receives the complete clause, `defaultText`, and
`formatDefault(style)`. Its returned string is the final clause wording: custom
formatters may wrap or replace the whole clause and are responsible for that
wording. Defaults use the resolved locale and include the clause's native timing
qualifiers, authored directions, and independent advice. Built-in defaults compose
medication conditions and independent advice from typed facts.

```ts
import {
  importCanonicalCourse,
  FhirPeriodUnit,
  registerSigLocalization,
  resolveSigLocalization,
  formatCanonicalCourse,
} from "ezmedicationinput";

const english = resolveSigLocalization("en")!;
registerSigLocalization({
  locale: "example",
  formatShort: ({ defaultText }) => defaultText,
  formatLong: ({ defaultText }) => defaultText,
  course: {
    ...english.course!,
    dayRange: (first, last) => `Jours ${first}–${last}`,
    noDoseDays: (first, last) => `Pause ${first}–${last}.`,
    rateLabel: "Débit: ",
    unspecified: "non spécifié",
  },
});

// An explicit treatment-day window uses both clause and course wording.
const treatmentDayStart = { coding: [{
  system: "urn:ezmedicationinput:CodeSystem:course-phase-event", code: "treatment-day-start",
}] };
const nativeCourse = importCanonicalCourse({ step: [{
  start: { contextCode: treatmentDayStart, offsetDuration: { value: 0, unit: "d" } },
  end: { contextCode: treatmentDayStart, offsetDuration: { value: 3, unit: "d" } },
  component: [{
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
  }],
}] });
const text = formatCanonicalCourse(nativeCourse, "long", {
  locale: "example", realizationMode: "normalized",
});
// text includes "Jours 1–3" from the registered course.dayRange callback.
```

A full language implementation supplies its own clause hooks and course facet;
the example deliberately inherits the other English strings. Course templates
receive resolved counts, intervals, unit codes, predicates and stage windows.
They do not change clinical scope, calculate dates, choose a treatment branch,
or reinterpret dose numbers. `i18n.inherit`/`i18n.course` can inherit or override
the facet using the existing per-call configuration.

Adding course wording alone does **not** add parsing or autocomplete in that
language. Lexer, relation/action terminology and suggestion registrations keep
their existing roles. This boundary lets a future language-pack installer group
those registrations without changing the shared clinical engine.

## Formal HPSG substrate

The HPSG core now uses an actual typed-feature-structure runtime on the live parse path. Signs participate in a subtype hierarchy, feature appropriateness is validated, general feature unification preserves reentrancy/structure sharing, and phrase mothers unify daughter `SYNSEM` structures rather than relying only on flat TypeScript object merging. Structural AVMs are immutable and memoized because the medication grammar reuses a small number of SYNSEM shapes heavily.

This is intentionally an incremental formalization rather than a claim that the entire grammar is already equivalent to a DELPH-IN grammar: domain leaf-value compatibility (for example route refinement and medication-specific schedule semantics) is still partly implemented in specialized constraint functions, and the semantic representation is the package medication instruction graph rather than MRS. The typed substrate allows those remaining constraints to migrate into declarative feature logic without rewriting the working parser.

## Adversarial real-world parsing and HPSG performance

The repository includes a 50-case TH/EN real-world torture corpus covering oral liquids, mouth rinses, topical workflows, vaginal/rectal applicators, inhalers, nasal sprays, eye/ear drops, patches, insulin/device steps, conditional instructions, and colloquial Thai sequences. A second 28-case weird-clinician corpus stresses eye-drop event sets, safety-condition scope, 0–2/day symptom-adjusted use, ranged leave-on/rinse workflows, patch application, abbreviations, punctuation variants, and TH/EN code-switching. Together they provide 78 adversarial directions plus dedicated FHIR round-trip invariants. The tests assert semantic contracts (dose/range, route, site, method, timing, procedural actions, and selected forbidden false interpretations), not merely that parsing succeeds.

`npm run bench:torture` preserves the original 50-case apples-to-apples performance workload. `npm run bench:adversarial` runs the combined 78-case parser corpus. `npm run bench:roundtrip` measures the 87-case EN/TH/cross-language parse -> human realization -> reparse workload. The parse benchmarks report mean/p50/p95/p99 latency, throughput, and the slowest cases; they are intentionally benchmarks rather than timing-sensitive unit tests.

The HPSG chart uses packed semantic state, an indexed agenda, and a compatible semantic cover across opaque gaps. Procedural constructions use typed local arguments so local instructions such as `wash hands`, `wait 30 minutes`, or inhaler priming do not overwrite the medication's global site, schedule, route, or dose. Additional typed constructions now distinguish safety-condition advice from PRN, symptom-adjusted use from fixed schedules, and the first workflow action (the possible administration head) from later dependent procedure actions. Separated and compact frequency ranges are grammatical schedule constituents, so `0 to 2 times per day` cannot be stolen by the dose grammar.

FHIR cannot represent zero as `Timing.repeat.frequency` because the primitive is positive; a package-owned extension preserves an explicit lower bound of zero while `frequencyMax`, `period`, and `periodUnit` remain standard fields:

`urn:ezmedicationinput:StructureDefinition:medication-timing-frequency-min`

## Procedural instruction semantics and opaque-span enrichment

Complex directions may contain preparation/application workflow that does not fit
FHIR `Dosage` fields cleanly. `ParseResult.meta.normalized.instructionGraph`
retains that meaning as ordered actions, typed arguments, relations, source
spans, provenance, and semantic coverage. The same graph is carried through a
FHIR extension while standard `Dosage.text`, `patientInstruction`, and
`additionalInstruction` remain interoperable fallbacks.

The built-in procedural action and argument vocabularies are declarative and can
be extended with `instructionActionMap` / `instructionConceptMap`, including
institution-owned coding systems. Exact external mappings (such as SNOMED CT)
are additive rather than approximate.

For opaque text that deterministic parsing deliberately leaves uninterpreted,
applications may optionally register `instructionSemanticResolvers`. Resolver
output is a proposal, not trusted parser state: ezmedicationinput revalidates
source ranges, procedural action terminology, argument concepts/body sites, and
units before accepting an action. Invalid proposals leave the source opaque.

```ts
const result = await parseSigAsync("shake bottle, then croon a song", {
  instructionActionMap: {
    sing: {
      code: "sing",
      semanticClass: "activity",
      display: "Sing",
      i18n: { th: "ร้องเพลง" },
      procedural: true
    }
  },
  instructionSemanticResolvers: async ({ sourceText }) => {
    if (sourceText !== "croon a song") return undefined;
    return {
      actions: [
        {
          action: "sing",
          range: { start: 0, end: sourceText.length },
          confidence: 0.91
        }
      ]
    };
  }
});
```

Resolver ranges are relative to the supplied opaque `sourceText`. Accepted
actions are marked `origin: "semantic-resolver"`; optional resolver confidence
is preserved separately from graph `coverage`, so learned semantics are never
indistinguishable from grammar-derived semantics. A resolver failure preserves
the original text and adds a warning. Synchronous resolvers may be used with
`parseSig`; Promise-returning resolvers require `parseSigAsync`.

## Dictionaries

The library exposes default dictionaries in `maps.ts` for routes, units, frequencies (Timing abbreviations + repeat defaults), and event timing tokens. You can extend or override them via the `ParseOptions` argument.

Key EventTiming mappings include:

| Token(s)        | EventTiming |
|-----------------|-------------|
| `ac`            | `AC`
| `pc`            | `PC`
| `wm`, `with meals` | `C`
| `pc breakfast`  | `PCM`
| `pc lunch`      | `PCD`
| `pc dinner`     | `PCV`
| `breakfast`, `bfast`, `brkfst`, `brk` | `CM`
| `lunch`, `lunchtime` | `CD`
| `dinner`, `dinnertime`, `supper`, `suppertime` | `CV`
| `am`, `morning` | `MORN`
| `noon`, `midday`, `mid-day` | `NOON`
| `afternoon`, `aft` | `AFT`
| `pm`, `evening` | `EVE`
| `night`         | `NIGHT`
| `hs`, `bedtime` | `HS`

When `when` is populated, `timeOfDay` is intentionally omitted to stay within HL7 constraints.

Routes always include SNOMED CT codings. Every code from the SNOMED Route of Administration value set is represented so you can confidently pass parsed results into downstream FHIR services that expect coded routes.

### SNOMED body-site coding & interactive probes

Spelled-out application sites are automatically coded when the phrase is known to the bundled SNOMED CT anatomy dictionary. The normalized site text is also surfaced in `Dosage.site.text` and in the `ParseResult.meta.normalized.site` object.

```ts
import { parseSig } from "ezmedicationinput";

const result = parseSig("apply cream to left arm twice daily");

result.items[0].fhir.site?.coding?.[0];
// → { system: "http://snomed.info/sct", code: "368208006", display: "Left upper arm structure" }
```

Spatial site phrases are preserved as structured metadata on `Dosage.site.extension`
and in `ParseResult.meta.normalized.site.spatialRelation`.

```ts
const result = parseSig("apply to area between fingers");

result.items[0].fhir.site?.text;
// → "area between fingers"

result.meta.normalized.site?.spatialRelation;
// → {
//      relationText: "between",
//      targetText: "fingers",
//      targetCoding: {
//        system: "http://snomed.info/sct",
//        code: "7569003",
//        display: "Finger structure"
//      }
//    }
```

Only relations that exist in the FHIR BodyStructure relative-location ValueSet
receive `spatialRelation.relationCoding` (for example `Above`, `Beneath`,
`Posterior`, `Upper`, `Lower`, and `Lateral`). Other useful spatial language,
such as `between`, `around`, `near`, and `inside`, is preserved as
`relationText` without pretending there is an official code for it.

Thai and mixed-language site phrases resolve through the same site grammar:

```ts
parseSig("apply ระหว่างนิ้วมือ", { locale: "th" }).longText;
// → "ทา บริเวณระหว่างนิ้วมือ."

parseSig("apply ระหว่างนิ้วเท้า", { locale: "th" }).longText;
// → "ทา บริเวณระหว่างนิ้วเท้า."

parseSig("apply ระหว่างนิ้ว", {
  locale: "th",
  context: { bodySiteContext: "feet" }
}).longText;
// → "ทา บริเวณระหว่างนิ้วเท้า."
```

When the parser encounters an unfamiliar site, it leaves the text untouched and records nothing in `meta.siteLookups`. Wrapping the phrase in braces (e.g. `apply to {mole on scalp}`) preserves the same parsing behavior but flags the entry as a **probe** so `meta.siteLookups` always contains the request. This allows UIs to display lookup widgets even before a matching code exists. Braces are optional when the site is already recognized—they simply make the clinician's intent explicit.

Unknown body sites still populate `Dosage.site.text` and `ParseResult.meta.normalized.site.text`, allowing UIs to echo the verbatim phrase while terminology lookups run asynchronously.

For typeahead/search UI, use the exported body-site helpers directly:

```ts
import {
  getBodySiteCode,
  getBodySiteCodeAsync,
  getBodySiteText,
  getBodySiteTextAsync,
  listSupportedBodySiteGrammar,
  listSupportedBodySiteText,
  lookupBodySite,
  suggestBodySiteText,
  suggestBodySites
} from "ezmedicationinput";

getBodySiteCode("left ass");
// → { system: "http://snomed.info/sct", code: "723979003", display: "Structure of left buttock" }

getBodySiteText("723979003");
// → "left buttock"

getBodySiteText("22253000:363698007=723979003");
// → "left buttock"

getBodySiteCode("top of head");
// → { system: "http://snomed.info/sct", code: "69536005:106233006=261183002", display: "top of head" }

getBodySiteCode("top of head", { postcoordination: false });
// → undefined

getBodySiteText("69536005:106233006=261183002");
// → "top of head"

getBodySiteCode("right big toe");
// → { system: "http://snomed.info/sct", code: "78883009:272741003=24028007", display: "right great toe" }

getBodySiteText("78883009:272741003=24028007");
// → "right great toe"

getBodySiteText("22253000:363698007=723979003", {
  parsePostcoordination: false
});
// → undefined

lookupBodySite("ระหว่างนิ้ว", { bodySiteContext: "feet" });
// → { text: "between toes", spatialRelation: { relationText: "between", ... }, ... }

suggestBodySites("หนัง", { limit: 5 });
// → [{ text: "scalp", coding: { code: "41695006", ... }, ... }]

suggestBodySiteText("นิ้วโป้ง", { limit: 5 });
// → ["thumb", "great toe", ...]

listSupportedBodySiteText({ limit: 10 });
// → ["abdomen", "affected area", ...]

listSupportedBodySiteGrammar().siteAnchors;
// → ["above", "around", "at", "beneath", "below", "between", ...]
```

`getBodySiteCode` and `getBodySiteText` are convenience wrappers for the common
phrase-to-code and code-to-label cases. `getBodySiteCode` returns direct
pre-coordinated body-site codings when available; otherwise it can build a
SNOMED topographical-modifier expression for coded spatial phrases such as
`top of head` or `below ear`, and SNOMED laterality expressions for digit sites
such as `right big toe`. Parsed medication orders use the same behavior for
`Dosage.site.coding` by default and still preserve the structured spatial
extension; pass `bodySitePostcoordination: false` to `parseSig` when a consumer
only accepts literal body-site codes. `getBodySiteText` resolves finding-site,
topographical-modifier, and laterality postcoordination by default. Pass
`postcoordination: false` or `parsePostcoordination: false` to require literal
body-site codes only.

`lookupBodySite` returns the full resolved metadata, including spatial relation
details. `suggestBodySites` returns ranked bundled/custom candidates for
autocomplete, while `suggestBodySiteText` returns only display labels.
`listSupportedBodySiteText` exposes the bundled/custom label inventory for UI
preloading, and `listSupportedBodySiteGrammar` exposes the supported site
anchors/prepositions, locative relations, partitive heads/modifiers, and
SNOMED-coded spatial relation metadata. Lookup helpers accept `siteCodeMap`;
phrase-based helpers also accept `bodySiteContext`, used only for genuinely
ambiguous shorthand such as Thai `ระหว่างนิ้ว`.

Standalone lookup helpers can also call sync or async terminology hooks:

```ts
getBodySiteCode("clinic site", {
  siteCodeMap: {
    "clinic site": {
      coding: {
        system: "http://example.org/sites",
        code: "CLINIC-SITE",
        display: "Clinic site"
      },
      text: "clinic site"
    }
  }
});

await getBodySiteCodeAsync("remote site", {
  siteCodeResolvers: async (request) => {
    if (request.canonical !== "remote site") return undefined;
    return {
      coding: {
        system: "http://example.org/sites",
        code: "REMOTE-SITE",
        display: "Remote site"
      },
      text: "remote site"
    };
  }
});

await getBodySiteTextAsync(
  { system: "http://example.org/sites", code: "REMOTE-SITE" },
  {
    siteTextResolvers: async (request) =>
      request.originalCoding.code === "REMOTE-SITE" ? "remote site" : undefined
  }
);
```

You can extend or replace the built-in codings via `ParseOptions`:

```ts
import { parseSigAsync } from "ezmedicationinput";

const result = await parseSigAsync("apply to {left temple} nightly", {
  siteCodeMap: {
    "left temple": {
      coding: {
        system: "http://example.org/custom",
        code: "LTEMP",
        display: "Left temple"
      },
      aliases: ["temporal region, left"],
      text: "Left temple"
    }
  },
  // any overrides that the user explicitly selected
  siteCodeSelections: [
    {
      canonical: "scalp",
      resolution: {
        coding: {
          system: "http://snomed.info/sct",
          code: "39937001",
          display: "Scalp structure"
        },
        text: "Scalp"
      }
    }
  ],
  siteCodeResolvers: async (request) => {
    if (request.canonical === "mole on scalp") {
      return {
        coding: { system: "http://snomed.info/sct", code: "39937001", display: "Scalp structure" },
        text: request.text
      };
    }
    return undefined;
  },
  siteCodeSuggestionResolvers: async (request) => {
    if (request.isProbe) {
      return [
        {
          coding: { system: "http://snomed.info/sct", code: "39937001", display: "Scalp structure" },
          text: "Scalp"
        },
        {
          coding: { system: "http://snomed.info/sct", code: "450721000", display: "Temple region structure" },
          text: "Temple"
        }
      ];
    }
    return undefined;
  }
});

result.meta.siteLookups;
// → [{ request: { text: "left temple", isProbe: true, ... }, suggestions: [...] }]
```

  - `siteCodeMap` lets you supply deterministic overrides for normalized site phrases.
  - Entries accept an `aliases` array so punctuation-heavy variants (e.g., "first bicuspid, left") can resolve to the same coding.
  - `siteCodeResolvers` (sync or async) can call external services to resolve sites on demand.
  - `siteCodeSuggestionResolvers` return candidate codes; their results populate `meta.siteLookups[0].suggestions`.
  - `siteCodeSelections` let callers override the automatic match for a detected phrase or range—helpful when a clinician chooses a bundled SNOMED option over a custom override.
  - Each resolver receives the full `SiteCodeLookupRequest`, including the original input, the cleaned site text, and a `{ start, end }` range you can use to highlight the substring in UI workflows.
  - `parseSigAsync` behaves like `parseSig` but awaits asynchronous resolvers and suggestion providers.

#### Site resolver signatures

```ts
export interface SiteCodeLookupRequest {
  originalText: string; // Sanitized phrase before brace/whitespace cleanup
  text: string;         // Brace-free, whitespace-collapsed site text
  normalized: string;   // Lower-case variant of `text`
  canonical: string;    // Normalized key for dictionary lookups
  spatialRelation?: BodySiteSpatialRelation; // Parsed relation + target, when present
  isProbe: boolean;     // True when the sig used `{placeholder}` syntax
  inputText: string;    // Full sig string the parser received
  sourceText?: string;  // Substring extracted from `inputText`
  range?: { start: number; end: number }; // Character range of `sourceText`
}

export type SiteCodeResolver = (
  request: SiteCodeLookupRequest
) => SiteCodeResolution | null | undefined | Promise<SiteCodeResolution | null | undefined>;

export type SiteCodeSuggestionResolver = (
  request: SiteCodeLookupRequest
) =>
  | SiteCodeSuggestionsResult
  | SiteCodeSuggestion[]
  | SiteCodeSuggestion
  | null
  | undefined
  | Promise<SiteCodeSuggestionsResult | SiteCodeSuggestion[] | SiteCodeSuggestion | null | undefined>;
```

`SiteCodeResolution`, `SiteCodeSuggestion`, and `SiteCodeSuggestionsResult` mirror the values shown in the example above. Resolvers can use `request.range` (start inclusive, end exclusive) together with `request.sourceText` to paint highlights or replace the detected phrase in client applications.

Consumers that only need synchronous resolution can continue calling `parseSig`. If any synchronous resolver accidentally returns a Promise, an error is thrown with guidance to switch to `parseSigAsync`.

#### Standalone body-site helper resolver signatures

The standalone helper callbacks are intentionally smaller than parser callbacks
because they only resolve one phrase or one code at a time.

```ts
export interface BodySiteLookupRequest {
  originalText: string;
  text: string;
  normalized: string;
  canonical: string;
  bodySiteContext?: string;
  spatialRelation?: BodySiteSpatialRelation;
}

export type BodySiteResolver = (
  request: BodySiteLookupRequest
) => BodySiteDefinition | null | undefined | Promise<BodySiteDefinition | null | undefined>;

export interface BodySiteTextLookupRequest {
  coding: BodySiteCode;         // decoded literal site when postcoordination is enabled
  originalCoding: BodySiteCode; // original input coding/code
  parsedPostcoordination?: {
    type: "topographicalModifier" | "laterality" | "findingSite";
    siteCode: string;
    modifierCode?: string;
    lateralityCode?: string;
    focusCode?: string;
  };
}

export type BodySiteTextResolver = (
  request: BodySiteTextLookupRequest
) => string | null | undefined | Promise<string | null | undefined>;
```

#### SNOMED finding-site postcoordination helpers

When a PRN reason has a symptom plus site (for example `pain at abdomen`), the
library can represent the coded symptom with a SNOMED finding-site expression.
The helpers are exported for callers that need the same representation outside
the parser.

This is separate from body-site postcoordination. PRN findings use
`363698007 | Finding site |`; spatial body-site phrases use
`106233006 | Topographical modifier |`; laterality on body sites uses
`272741003 | Laterality |`.

```ts
import {
  buildSnomedBodySiteLateralityPostcoordinationCode,
  buildSnomedFindingSiteCoding,
  buildSnomedFindingSitePostcoordinationCode,
  hasSnomedFindingSitePostcoordination
} from "ezmedicationinput";

buildSnomedBodySiteLateralityPostcoordinationCode("78883009", "24028007");
// → "78883009:272741003=24028007"

buildSnomedFindingSitePostcoordinationCode("22253000", "85562004");
// → "22253000:363698007=85562004"

hasSnomedFindingSitePostcoordination("22253000:363698007=85562004");
// → true

buildSnomedFindingSiteCoding({
  focusCoding: {
    system: "http://snomed.info/sct",
    code: "22253000",
    display: "Pain"
  },
  siteCoding: {
    system: "http://snomed.info/sct",
    code: "85562004",
    display: "Hand"
  },
  display: "Pain at hand"
});
```

The spatial site extension helpers are also exported:
`buildBodySiteSpatialRelationExtension`,
`buildBodySiteSpatialRelationExtensions`,
`parseBodySiteSpatialRelationExtension`,
`cloneBodySiteSpatialRelation`, and
`BODY_SITE_SPATIAL_RELATION_EXTENSION_URL`.

You can specify the number of times (total count) the medication is supposed to be used by ending with `for {number} times`, `x {number} doses`, or simply `x {number}`

### Advanced parsing options

`parseSig` accepts a `ParseOptions` object. Highlights:

- `context`: optional medication context (dosage form, strength, container
  metadata, and optional `bodySiteContext`) used to infer defaults and
  disambiguate shorthand body-site phrases. Pass `null` to explicitly disable
  context-based inference.
- `context.bodySiteContext`: optional anatomical context for ambiguous site
  shorthand. Example: Thai `ระหว่างนิ้ว` defaults to fingers, but resolves to
  toes when `bodySiteContext` is `"feet"`, `"foot"`, or another foot/toe phrase.
- `smartMealExpansion`: when `true`, generic AC/PC/C meal abbreviations and
  cadence-only instructions expand into concrete with-meal EventTiming
  combinations (e.g. `1x3` → breakfast/lunch/dinner). This also respects
  `context.mealRelation` when provided and only applies to schedules with four
  or fewer daily doses.
- `smartMealExpansionScope`: optional include/exclude overrides for route codes
  and dosage forms. When omitted, smart meal expansion uses the built-in
  default heuristic. Exclusions take precedence over includes.
- `enableMealDashSyntax`: when `true`, enables shorthand meal-dose patterns
  such as `1-0-1`, `1-0-1 pc`, `10-12-0 ac`, and `1-0-0-1 ac`. The parser
  expands them into multiple dosage clauses aligned to breakfast/lunch/dinner
  (plus bedtime for a 4th slot).
- `twoPerDayPair`: controls whether 2× AC/PC/C doses expand to breakfast+dinner (default) or breakfast+lunch.
- `assumeSingleDiscreteDose`: when `true`, missing discrete doses (such as
  tablets or capsules) default to a single unit when the parser can infer a
  countable unit from context.
- `eventClock`: optional map of `EventTiming` codes to HH:mm strings that drives chronological ordering of parsed `when` values.
- `allowHouseholdVolumeUnits`: defaults to `true`; set to `false` to ignore
  teaspoon/tablespoon units during parsing and suggestions.
- Custom `routeMap`, `unitMap`, `freqMap`, and `whenMap` let you augment the built-in dictionaries without mutating them.
- `siteCodeSelections` override automatic site resolution for matching phrases or ranges so user-picked suggestions stick when re-parsing a sig.

### Next due dose generation

`nextDueDoses` produces upcoming administration timestamps from an existing FHIR `Dosage`. Supply the evaluation window (`from`), optionally the order start (`orderedAt`), and clinic clock details such as a time zone and event timing anchors. When a `Timing.repeat.count` cap exists and prior occurrences have already been administered, pass `priorCount` to indicate how many doses were consumed before the `from` timestamp so remaining administrations are calculated correctly without re-traversing the timeline.

```ts
import { EventTiming, nextDueDoses, parseSig } from "ezmedicationinput";

const { fhir } = parseSig("1x3 po pc", { context: { dosageForm: "tab" } });

const schedule = nextDueDoses(fhir, {
  orderedAt: "2024-01-01T08:15:00Z",
  from: "2024-01-01T09:00:00Z",
  limit: 5,
  timeZone: "Asia/Bangkok",
  eventClock: {
    [EventTiming.Morning]: "08:00",
    [EventTiming.Noon]: "12:00",
    [EventTiming.Evening]: "18:00",
    [EventTiming["Before Sleep"]]: "22:00",
    [EventTiming.Breakfast]: "08:00",
    [EventTiming.Lunch]: "12:30",
    [EventTiming.Dinner]: "18:30"
  },
  mealOffsets: {
    [EventTiming["Before Meal"]]: -30,
    [EventTiming["After Meal"]]: 30
  },
  frequencyDefaults: {
    byCode: { BID: ["08:00", "20:00"] }
  }
});

// → ["2024-01-01T12:30:00+07:00", "2024-01-01T18:30:00+07:00", ...]
```

Use `nextDueDosesDetailed(input, options)` when a caller also needs the dose
that goes with each timestamp. It accepts the same inputs and options, and
preserves the same order and simultaneous administrations.

```ts
import { nextDueDosesDetailed, parseSig } from "ezmedicationinput";

const prescription = parseSig("1 tablet at 08:00 and 2 tablets at 20:00");
const doses = nextDueDosesDetailed(prescription, {
  from: "2026-01-05T00:00:00Z",
  orderedAt: "2026-01-05T00:00:00Z",
  timeZone: "UTC",
  limit: 2
});
const amounts = doses.map(dose => dose.administration.amounts?.[0]?.quantity?.value);
// [1, 2]
```

Each result includes the readonly canonical administration and, when known,
its normalized course position and selected clock, event or date origins.
An anchor for a generic meal can include the particular selected meal.
`asNeeded` and `condition` distinguish PRN and conditional opportunities
from routine scheduling. A condition is `assumed` without an evaluator and
`evaluated` when the supplied evaluator admits it. Ranges, rates, and unknown
amounts retain their authored forms. Use `nextDueDoses` for timestamps alone.

Key rules:

- `when` values map to the clinic `eventClock`. Generic meal codes (`AC`, `PC`, `C`) use `mealOffsets` against breakfast/lunch/dinner anchors.
- Interval-based schedules (`repeat.period` + `periodUnit`) step forward from `orderedAt`, respecting `dayOfWeek` filters.
- Pure frequency schedules (`BID`, `TID`, etc.) fall back to clinic-defined institution times.
- All timestamps are emitted as ISO strings that include the clinic time-zone offset.

Timezone-aware scheduling and supply require `Intl.DateTimeFormat.prototype.formatToParts` and support for the requested IANA time zone.

`from` is required and marks the evaluation window. `orderedAt` is optional—when supplied it acts as the baseline for interval calculations; otherwise the `from` timestamp is reused. The options bag also accepts `timeZone`, `eventClock`, `mealOffsets`, and `frequencyDefaults` at the top level (mirroring the legacy `config` object). `limit` defaults to 10 when omitted.

### Medication amount calculation

`calculateTotalUnits` computes the total amount of medication (and optionally the number of containers) required for a specific duration. It accounts for complex schedules, dose ranges, and unit conversions between doses and containers. A range uses its upper quantity where feasible; interacting quantity and administration-count limits are considered together. For example, 1.5–2 tablets, at most once per day, with a three-tablet limit over 48 hours permits three tablets across two days as 1.5 + 1.5.

Ranged supply with interacting limits uses a bounded exact calculation.
Successful calls return a `TotalUnitsResult`. When the calculation cannot provide
an exact attainable maximum, it throws `MedicationQuantityCalculationError`;
catch the exception and inspect its `code`. For `ranged-capacity-complexity`,
use a shorter supply window or supply a resolved per-administration quantity.
For `ranged-capacity-open-maximum`, a strict range has a finite supremum but
no attainable maximum; the prescriber can resolve the dose or provide a closed
range before requesting a numeric maximum. These exceptions affect supply
calculation only. The structured instruction and source remain available for
parsing, display, persistence, and correction.

```ts
import { calculateTotalUnits, parseSig, FhirPeriodUnit } from "ezmedicationinput";

const { fhir } = parseSig("1 tab PO TID after meals");

const result = calculateTotalUnits({
  dosage: fhir,
  from: "2024-01-01T08:00:00Z",
  durationValue: 7,
  durationUnit: FhirPeriodUnit.Day,
  timeZone: "Asia/Bangkok",
  context: {
    containerValue: 30, // 30 tabs per bottle
    containerUnit: "tab"
  }
});

// → { totalUnits: 21, totalContainers: 1 }
```

It can also handle strength-based conversions (e.g. calculating how many 100mL bottles are needed for a 500mg TID dose of a 250mg/5mL suspension).

Natural SIG units are classified from `unit-terminology.json` instead of being treated as one physics-style unit enum. This is also the source of lexical aliases, standard dose-unit codes, and exact mass/volume conversion factors. Parsed results expose `meta.normalized.unitKind` / `unitSemantics`, and callers can inspect the same vocabulary with `listDoseUnitTerminology()` or `getDoseUnitSemantics(unit)`.

The semantics lookup accepts both dose labels and calculation unit codes: for example, `getDoseUnitSemantics("[iU]")` identifies `IU`. Clinical identity does not require rewriting the display label of an imported quantity. Shared physical codes (such as `cm`) do not imply a product-specific meaning (such as a cream ribbon), and an unspecified `unit` label remains distinct from explicit `IU`.

```ts
const parsed = parseSig("apply 2 FTU to face twice daily");

calculateTotalUnits({
  dosage: parsed.fhir,
  from: "2024-01-01T08:00:00Z",
  durationValue: 7,
  durationUnit: FhirPeriodUnit.Day,
  timeZone: "Asia/Bangkok"
});

// → { totalUnits: 28, totalApproximateQuantity: { value: 14, unit: "g", ... } }
```

Built-in approximations are intentionally conservative and overridable. Current defaults include `FTU -> 0.5 g`, `drop -> 0.05 mL`, `pea-sized amount -> 0.25 mL`, and `shot glass -> 29.5735 mL`; product/device-specific labels should pass `context.unitApproximationMap` when a better value is known. Package-level phrases such as `half bottle` can also be bridged to the inner amount by setting `context.packageUnit`, `containerValue`, and `containerUnit`.

The terminology layer also classifies non-metric SIG units that should not be blindly converted:

- `body_area_proxy`: `palm`, `handprint`, `% BSA`
- `product_specific_amount`: `pea-sized amount`, `shot glass`, `finger length`, `dropperful`, `applicatorful`, `capful`, `scoop`
- `device_actuation`: `puff`, `spray`, `pump`, `actuation`, `click`
- `length_of_product`: `cm ribbon`, `inch ribbon`, `cm strip`, `cm line`, `inch line`
- `counted_presentation`: `patch`, `ring`, `vial`, `ampule`, `nebule`, `respule`, `packet`, `sachet`, `stick-pack`, and similar package/presentation units
- `infusion_rate`: `drop/min` / `gtt/min`, exposed as terminology but not parsed as `doseQuantity` until rate parsing and drop-factor conversion are modeled

`calculateTotalUnits` counts presentation units such as patches and rings as discrete administrations. It does not invent gram/mL conversions for puffs, pumps, applicatorfuls, capfuls, ribbons, body-area proxies, clicks, or release-rate products unless the caller supplies product-specific context.

### Strength parsing

Use `parseStrength` to normalize medication strength strings into FHIR-compliant **Quantity** or **Ratio** structures. It understands percentages, ratios, and composite strengths.

```ts
import { parseStrength } from "ezmedicationinput";

// Percentage (infers g/100mL for liquids or g/100g for solids)
parseStrength("1%", { dosageForm: "cream" }); 
// → { strengthRatio: { numerator: { value: 1, unit: "g" }, denominator: { value: 100, unit: "g" } } }

// Ratios
parseStrength("250mg/5mL");
// → { strengthRatio: { numerator: { value: 250, unit: "mg" }, denominator: { value: 5, unit: "mL" } } }

// Composite (preserves each ingredient separately)
parseStrength("875mg + 125mg");
// → { strengthComponents: [
//     { strengthQuantity: { value: 875, unit: "mg" } },
//     { strengthQuantity: { value: 125, unit: "mg" } }
//   ] }

// Simple Quantity
parseStrength("500mg");
// → { strengthQuantity: { value: 500, unit: "mg" } }
```

`parseStrengthIntoRatio` is also available when you need a FHIR Ratio for one ingredient; it returns `null` for composite strengths.

### Ocular & intravitreal shortcuts

The parser recognizes ophthalmic shorthands such as `OD`, `OS`, `OU`, `LE`, `RE`, and `BE`, as well as intravitreal-specific tokens including `IVT`, `IVTOD`, `IVTOS`, `IVTLE`, `IVTBE`, `VOD`, and `VOS`. Intravitreal sigs require an eye side; the parser surfaces a warning if one is missing so downstream workflows can prompt the clinician for clarification.

## Discouraged Tokens

- `QD` (daily)
- `QOD` (every other day)
- `BLD` / `B-L-D` (with meals)

By default these are accepted with a warning via `ParseResult.warnings`. Set `allowDiscouraged: false` in `ParseOptions` to reject inputs containing them.

## Testing

Run the Vitest test suite:

```bash
npm test
```

## License

MIT
