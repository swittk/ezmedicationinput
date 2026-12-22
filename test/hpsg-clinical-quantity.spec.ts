import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { normalizeUnit } from "../src/unit-lexicon";
import { getDoseQuantityUnit } from "../src/maps";
import { parseMedicationGuard } from "../src/medication-condition";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter } from "../src/advice-locale-adapter";
import { getMedicationLexerLocalePack, registerMedicationLexerLocalePack } from "../src/lexer/locale";
import { scanSurfaceTokens } from "../src/lexer/surface";
import { SurfaceTokenKind } from "../src/lexer/token-types";
import { unifySynsem } from "../src/hpsg/unification";
import { describe, expect, it } from "vitest";
import { clauseProjectionPresentation, parseClauseSign, parseClauseState, tokenize } from "../src/parser";
import { explicitDoseLexicalEnd } from "../src/hpsg/rules/core-rules";
import { projectHpsgSignToState } from "../src/hpsg/projection";
import { canonicalFromFhir, canonicalToFhir, getAnchoredCourseDuration, parserStateFromFhir, parseTimingAdministrationDuration, TIMING_ADMINISTRATION_DURATION_EXTENSION_URL } from "../src/fhir";
import {
  calculateTotalUnits, evaluateMedicationCondition, importCanonicalCourse, projectCanonicalCourse,
  getEmaQuantityComparator, getMedicationInstructionAction, fromFhirDosage,
  parseInstructionActions,
  getDosageCondition,
  nextDueDoses, nextDueDosesDetailed,
  formatSig, formatCanonicalAdministration, formatCanonicalCourse,
  parseSig as parsePublicSig,
  toDosageDetails,
  resolveMedicationInstructionAction,
  toFhirR5Dosages
} from "../src/index";
import { parseSig } from "./helpers/r5-parser";
import { AdviceArgumentRole, AdviceForce, type CanonicalInstructionGraph } from "../src/types";
import { EventTiming, FhirPeriodUnit, RouteCode, type FhirDosage, type FhirDosageDetails, type FhirQuantity, type FhirR6DosageInstruction, type FhirR6Quantity, type ParseOptions } from "../src/types";
import { EMA_QUANTITY_COMPARATOR_EXTENSION_URL, getQuantityComparator } from "../src/fhir-quantity-operator";
import { formatZonedIso } from "../src/execution/calendar";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { timeOfDayRule } from "../src/hpsg/rules/timing-rules";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";

/** Scalar dose/rate choices use SimpleQuantity at either wire boundary.
 * Their operator survives in the existing extension; native clinical facts
 * still carry their operator directly and are asserted separately below. */
function expectSimpleQuantityOperator(quantity: FhirQuantity | undefined, comparator: string | undefined): void {
  expect(quantity?.comparator).toBeUndefined();
  expect(quantity?._comparator).toBeUndefined();
  expect(getQuantityComparator(quantity)).toBe(comparator);
  if (comparator !== undefined) {
    const expectedCodes: Record<string, string> = {
      "<": "100000000050", "<=": "100000000052", ">": "100000000051",
      ">=": "100000000053", "~": "100000000055", ad: "100000165006"
    };
    expect(quantity?.extension?.find(item => item.url === EMA_QUANTITY_COMPARATOR_EXTENSION_URL)?.valueCoding)
      .toMatchObject({ system: "http://spor.ema.europa.eu/v1/lists/100000000008", code: expectedCodes[comparator] });
  }
  if (comparator === undefined) {
    expect(quantity?.extension?.some(item => item.url === EMA_QUANTITY_COMPARATOR_EXTENSION_URL) ?? false).toBe(false);
  }
}
import { getTimingMonthDays, TIMING_DAY_OF_MONTH_EXTENSION_URL } from "../src/fhir";

describe("HPSG clinical quantity grammar", () => {
  it.each([
    ["0-2x/day", 0, "d"], ["0- 2x/day", 0, "d"],
    ["0 -2x/d", 0, "d"], ["0 - 2x/day", 0, "d"],
    ["1– 2x/week", 1, "wk"], ["1 —2x/wk", 1, "wk"],
    ["1 – 2x/day", 1, "d"], ["1- 2x/day", 1, "d"]
  ] as const)("keeps compact cadence %s separate from the authored dose", (cadence, low, periodUnit) => {
    const source = "Take 1 tablet " + cadence;
    const token = lexInput(source).find(item => item.sourceStart === source.indexOf(cadence))!;
    expect(token.original).toBe(cadence.replace(/\s/g, ""));
    expect(source.slice(token.sourceStart, token.sourceEnd)).toBe(cadence);
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].amounts?.[0].range).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: low, frequencyMax: 2, period: 1, periodUnit });
      expect(course.instruction).toBe(source);
    }
  });

  it.each(["0- 2x/day", "0 -2x/day", "0 - 2x/day"])(
    "retains Thai ophthalmic cadence %s without inventing a dose", cadence => {
      const source = "หยอดตาทั้งสองข้าง " + cadence + " PRN คันตา";
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.length ?? 0).toBe(0);
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 0, frequencyMax: 2, period: 1, periodUnit: "d" });
        expect(course.instruction).toBe(source);
      }
    });

  it.each([".5mL/min", "0.5 mL/min", "50 mL per hour"])("preserves the fractional infusion flow ceiling in %s", maximum => {
    const source = "Infuse 50 mL, maximum " + maximum, parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 50, unit: "mL" });
      expect(members[0].amounts?.[0].rate).toBeUndefined();
      expect(members[0].amounts?.[0].rateRatio).toBeUndefined();
      // This is a flow ceiling, not a cumulative dose allowance. The existing
      // authored-rate-constraint owner retains the complete instruction.
      expect(members[0].limits).toBeUndefined();
      expect(members[0].additionalInstructions).toContainEqual({ text: "maximum " + maximum });
      expect(members[0].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(maximum);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("does not impose an invented one-dose cap on a PRN fixed-duration infusion", () => {
    const input = "Infuse 25 mL IV over 1 hour as needed for pain";
    const parsed = parsePublicSig(input);
    expect(parsed.items).toHaveLength(1);
    const dosage = parsed.fhir[0];
    expect(dosage.asNeeded).toBe(true);
    expect(dosage.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 25, code: "mL" });
    expect(dosage.timing?.repeat).toMatchObject({ duration: 1, durationUnit: "h" });
    expect(dosage.timing?.repeat?.count).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0]?.prn?.enabled).toBe(true);
    const strict = toFhirR5Dosages(parsed.fhirNext)[0];
    expect(strict.timing?.repeat?.count).toBeUndefined();
    expect(canonicalFromFhir(strict).schedule?.count).toBeUndefined();

    // Unlike PRN, an actually one-time fixed-duration infusion retains count=1.
    const oneTime = parsePublicSig("Infuse 25 mL IV over 1 hour once").fhir[0];
    expect(oneTime.timing?.repeat?.count).toBe(1);
    const recurring = parsePublicSig("Infuse 25 mL IV over 1 hour QD PRN").fhir[0];
    expect(recurring.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(recurring.timing?.repeat?.count).toBeUndefined();
  });

  it.each([
    {
      source: "Infuse 25 mL IV over 1 hour on days 1 and 15 of each month",
      expected: ["2026-11-01", "2026-11-15", "2026-12-01", "2026-12-15"]
    },
    {
      source: "Infuse 25 mL IV over 1 hour on day 1 of each month",
      expected: ["2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01"]
    },
    {
      source: "Infuse 25 mL IV over 1 hour on 02/11/2026 and 09/11/2026",
      expected: ["2026-11-02", "2026-11-09"]
    }
  ])("keeps recurring or source-dated infusions uncapped: $source", ({ source, expected }) => {
    const parsed = parsePublicSig(source);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      administrationDuration: { value: 1, unit: "h" }
    });
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.timing?.repeat?.count).toBeUndefined();
      expect(row.timing?.repeat).toMatchObject({ duration: 1, durationUnit: "h" });
      expect(row.doseAndRate?.[0]?.rateRatio).toMatchObject({
        numerator: { value: 25, code: "mL" },
        denominator: { value: 1, code: "h" }
      });
      const due = nextDueDoses(row, {
        from: "2026-11-01T00:00:00+07:00",
        orderedAt: "2026-11-01T00:00:00+07:00",
        timeZone: "Asia/Bangkok",
        limit: expected.length
      });
      expect(due.map(iso => iso.slice(0, 10))).toEqual(expected);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("retains count one only for a genuinely one-time infusion", () => {
    const parsed = parsePublicSig("Infuse 25 mL IV over 1 hour once");
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.timing?.repeat).toMatchObject({ count: 1, duration: 1, durationUnit: "h" });
    }
  });

  it("lowers resolved quantities directly from typed canonical semantics, without a post-parse clinical resolver", () => {
    const weightRate = canonicalToFhir(parseClauseState("dopamine 5 mcg/kg/min IV").primaryClause);
    expect(weightRate.doseAndRate?.[0].rateQuantity).toMatchObject({
      value: 5, unit: "ug/kg/min", code: "ug/kg/min",
      system: "http://unitsofmeasure.org"
    });
    expect(weightRate.doseAndRate?.[0].doseQuantity).toBeUndefined();

    const fixed = canonicalToFhir(parseClauseState("Infuse 50 ML over 30 minutes IV").primaryClause);
    expect(fixed.doseAndRate?.[0]).toMatchObject({
      doseQuantity: { value: 50, code: "mL" },
      rateRatio: {
        numerator: { value: 50, code: "mL" },
        denominator: { value: 30, code: "min" }
      }
    });
  });

  it("retains an explicit fluid infusion rate through both FHIR import paths", () => {
    const parsed = parsePublicSig("Infuse 500 mL IV over 2 hours");
    const row = parsed.fhir[0];
    const expected = row.doseAndRate?.[0]?.rateRatio;
    expect(expected).toMatchObject({
      numerator: { value: 500, code: "mL" },
      denominator: { value: 2, code: "h" }
    });
    expect(row.extension?.some(extension =>
      extension.url.endsWith("medication-infusion-carrier-material"))).not.toBe(true);

    const strictRow = toFhirR5Dosages(parsed.fhirNext)[0];
    for (const clause of [
      canonicalFromFhir(strictRow),
      parserStateFromFhir(strictRow).primaryClause
    ]) {
      expect(clause.clinicalQuantity).toMatchObject({
        representation: "dose-with-rate-ratio",
        status: "resolved",
        numerator: { value: 500, unit: "mL", dimension: "volume" },
        projectedDose: { value: 500, unit: "mL" },
        administrationDuration: { value: 2, unit: "h" }
      });
      expect(clause.clinicalQuantity?.carrierMaterial).toBeUndefined();
      expect(canonicalToFhir(clause).doseAndRate?.[0]?.rateRatio).toEqual(expected);
    }
  });

  it("does not infer a carrier meaning for unrelated active-dose and fluid-rate quantities", () => {
    const row: FhirDosage = {
      doseAndRate: [{
        doseQuantity: { value: 5, unit: "mg" },
        rateRatio: {
          numerator: { value: 100, unit: "mL" },
          denominator: { value: 2, unit: "h" }
        }
      }]
    };
    expect(canonicalFromFhir(row).clinicalQuantity).toBeUndefined();
    expect(parserStateFromFhir(row).primaryClause.clinicalQuantity).toBeUndefined();
  });

  it("projects dimensional weight-rate evidence into canonical IR", () => {
    const state = parseClauseState("dopamine 5 mcg/kg/min IV");
    expect(state.primaryClause.clinicalQuantity).toEqual({
      representation: "rate-quantity",
      status: "resolved",
      numerator: { value: 5, unit: "ug", dimension: "mass" },
      denominators: [
        { value: 1, unit: "kg", dimension: "patient-mass" },
        { value: 1, unit: "min", dimension: "time" }
      ],
      requiresPatientWeight: true
    });
    expect(state.primaryClause.dose).toBeUndefined();
    expect(state.primaryClause.evidence).toContainEqual(expect.objectContaining({
      rule: "hpsg.lex.clinicalQuantity.weightRate"
    }));
  });

  it("keeps a per-kg dose symbolic until patient weight is supplied", () => {
    const state = parseClauseState("0.5 mg/kg PO BID");
    expect(state.primaryClause.clinicalQuantity).toMatchObject({
      representation: "dose",
      status: "resolved",
      numerator: { value: 0.5, unit: "mg", dimension: "mass" },
      denominators: [{ value: 1, unit: "kg", dimension: "patient-mass" }],
      projectedDose: { value: 0.5, unit: "mg/kg" },
      requiresPatientWeight: true
    });
    expect(state.primaryClause.dose).toEqual({ value: 0.5, unit: "mg/kg" });
    expect(state.primaryClause.schedule).toMatchObject({
      frequency: 2,
      period: 1,
      periodUnit: "d"
    });
  });

  it.each([
    "10 mg/kg daily divided into 3 doses",
    "10 mg/kg daily in 3 divided doses",
    "10 mg/kg PO daily divided into 3 doses",
    "10 mg/kg QD divided into 3 doses",
    "10 mg/kg once daily divided into 3 doses"
  ])("divides an explicit daily weight-based total without erasing the patient-mass denominator: %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.items).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.clinicalQuantity).toMatchObject({
      representation: "dose",
      status: "resolved",
      numerator: { value: 10, unit: "mg", dimension: "mass" },
      denominators: [
        { value: 1, unit: "kg", dimension: "patient-mass" },
        { value: 1, unit: "d", dimension: "time" }
      ],
      dailyTotal: true,
      dividedDoseCount: 3,
      requiresPatientWeight: true,
      projectedDose: { value: 10 / 3, unit: "mg/kg" }
    });
    expect(clause.dose?.value).toBeCloseTo(10 / 3);
    expect(clause.dose?.unit).toBe("mg/kg");
    expect(clause.schedule).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const dosage of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(dosage.doseAndRate?.[0]?.doseQuantity?.value).toBeCloseTo(10 / 3);
      expect(dosage.doseAndRate?.[0]?.doseQuantity?.code).toBe("mg/kg");
      expect(dosage.timing?.repeat).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
      expect(dosage.timing?.code?.coding?.some(coding => coding.code === "QD")).not.toBe(true);
    }
  });

  it("derives a per-administration dose and cadence from an explicit divided daily total", () => {
    const state = parseClauseState("10 mg/kg/day divided into 3 doses");
    expect(state.primaryClause.clinicalQuantity).toMatchObject({
      representation: "dose",
      status: "resolved",
      dailyTotal: true,
      dividedDoseCount: 3,
      projectedDose: { value: 10 / 3, unit: "mg/kg" },
      denominators: [
        { unit: "kg", dimension: "patient-mass" },
        { unit: "d", dimension: "time" }
      ]
    });
    expect(state.primaryClause.dose).toEqual({ value: 10 / 3, unit: "mg/kg" });
    expect(state.primaryClause.schedule).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
    expect(state.primaryClause.leftovers).toEqual([]);
    expect(state.primaryClause.evidence).toContainEqual(expect.objectContaining({
      rule: "hpsg.lex.clinicalQuantity.divisionCount"
    }));
  });

  it.each([
    "30 mg daily divided into 3 doses",
    "30 mg daily in 3 divided doses"
  ])("projects a daily total as three 10 mg administrations: %s", (source) => {
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.clinicalQuantity).toMatchObject({
      representation: "dose",
      status: "resolved",
      numerator: { value: 30, unit: "mg", dimension: "mass" },
      denominators: [{ value: 1, unit: "d", dimension: "time" }],
      dailyTotal: true,
      dividedDoseCount: 3,
      projectedDose: { value: 10, unit: "mg" }
    });
    expect(clause.dose).toEqual({ value: 10, unit: "mg" });
    expect(clause.schedule).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const dosage of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(dosage.doseAndRate?.[0]?.doseQuantity).toMatchObject({
        value: 10, unit: "mg"
      });
      expect(dosage.timing?.repeat).toMatchObject({
        frequency: 3, period: 1, periodUnit: "d"
      });
      expect(nextDueDoses(dosage, {
        from: "2026-10-26T08:00:00+07:00",
        orderedAt: "2026-10-26T08:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 3
      })).toEqual([
        "2026-10-26T08:00:00+07:00",
        "2026-10-26T14:00:00+07:00",
        "2026-10-26T20:00:00+07:00"
      ]);
    }
  });

  it("does not retain a contradictory QD code after typed daily-total division", () => {
    const parsed = parsePublicSig("30 mg PO QD in 3 divided doses");
    for (const dosage of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(dosage.doseAndRate?.[0]?.doseQuantity?.value).toBe(10);
      expect(dosage.timing?.repeat).toMatchObject({
        frequency: 3, period: 1, periodUnit: "d"
      });
      expect(dosage.timing?.code?.coding?.some(c => c.code === "QD")).not.toBe(true);
    }
  });

  it("does not divide an ordinary once-daily 30 mg administration without a split", () => {
    const parsed = parsePublicSig("30 mg daily");
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(30);
    expect(parsed.fhir[0].timing?.repeat?.frequency).toBe(1);
  });

  it.each([
    "one whole tablet PO BID",
    "one entire tablet PO BID",
    "one full tablet PO BID"
  ])("recognizes the stated complete tablet as one tablet: %s", (source) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({
      value: 1, unit: "tab"
    });
    expect(parsed.fhir[0].timing?.repeat).toMatchObject({
      frequency: 2, period: 1, periodUnit: "d"
    });
    expect(toFhirR5Dosages(parsed.fhirNext)[0]?.doseAndRate?.[0]?.doseQuantity)
      .toMatchObject({ value: 1, unit: "tab" });
  });

  it("understands pre-nominal division modifiers for a dimensional daily total", () => {
    const clause = parseClauseState("10 mg/kg/day in 3 divided doses").primaryClause;
    expect(clause.clinicalQuantity).toMatchObject({
      numerator: { value: 10, unit: "mg" },
      dividedDoseCount: 3,
      projectedDose: { value: 10 / 3, unit: "mg/kg" }
    });
    expect(clause.schedule).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
    expect(clause.leftovers).toEqual([]);
  });

  it("keeps infusion duration per administration alongside recurring cadence", () => {
    const state = parseClauseState(
      "infuse dopamine at 5 mcg/kg/min IV for 30 minutes every 8 hours"
    );
    expect(state.primaryClause.clinicalQuantity).toMatchObject({
      representation: "rate-quantity",
      status: "resolved",
      administrationDuration: { value: 30, unit: "min" }
    });
    expect(state.primaryClause.schedule).toMatchObject({
      period: 8,
      periodUnit: "h",
      administrationDuration: 30,
      administrationDurationUnit: "min"
    });
    expect(state.primaryClause.schedule?.count).toBeUndefined();
    expect(state.primaryClause.schedule?.duration).toBeUndefined();
  });

  it("projects fixed volume over time as dose plus rate ratio from typed evidence", () => {
    const parsed = parseSig("Infuse 50 ML over 30 minutes IV");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.clinicalQuantity).toMatchObject({
      representation: "dose-with-rate-ratio",
      numerator: { value: 50, unit: "mL", dimension: "volume" },
      denominators: [{ value: 30, unit: "min", dimension: "time" }],
      administrationDuration: { value: 30, unit: "min" }
    });
    expect(parsed.fhir.doseAndRate?.[0]).toMatchObject({
      doseQuantity: { value: 50, unit: "mL", code: "mL" },
      rateRatio: {
        numerator: { value: 50, unit: "mL", code: "mL" },
        denominator: { value: 30, unit: "min", code: "min" }
      }
    });
  });

  it.each([
    ["over", "an hour"],
    ["for", "an hour"],
    ["over", "one hour"],
    ["for", "1 hour"]
  ])("treats %s %s as a one-hour administration quantity", (lead, duration) => {
    const source = `Infuse 25 mL ${lead} ${duration}`;
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    const dosage = parsed.fhir[0];

    expect(parsed.items).toHaveLength(1);
    expect(clause.clinicalQuantity).toMatchObject({
      representation: "dose-with-rate-ratio",
      status: "resolved",
      numerator: { value: 25, unit: "mL", dimension: "volume" },
      denominators: [{ value: 1, unit: "h", dimension: "time" }],
      administrationDuration: { value: 1, unit: "h" }
    });
    expect(clause.schedule).toMatchObject({
      count: 1,
      administrationDuration: 1,
      administrationDurationUnit: "h"
    });
    expect(clause.schedule?.duration).toBeUndefined();
    expect(dosage.timing?.repeat).toMatchObject({ count: 1, duration: 1, durationUnit: "h" });
    expect(dosage.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(dosage.doseAndRate?.[0]).toMatchObject({
      doseQuantity: { value: 25, code: "mL" },
      rateRatio: {
        numerator: { value: 25, code: "mL" },
        denominator: { value: 1, code: "h" }
      }
    });
    const strictR5 = toFhirR5Dosages(parsed.fhirNext)[0];
    const r6 = parsed.fhirNext.step[0]?.component[0];
    for (const projected of [strictR5, r6]) {
      expect(projected?.timing?.repeat).toMatchObject({ count: 1, duration: 1, durationUnit: "h" });
      expect(projected?.timing?.repeat?.boundsDuration).toBeUndefined();
      expect(projected?.doseAndRate?.[0]?.rateRatio).toMatchObject({
        numerator: { value: 25, code: "mL" },
        denominator: { value: 1, code: "h" }
      });
    }

    const sign = parseClauseSign(source);
    const durationSource = `${lead} ${duration}`;
    expect(sign?.synsem.head.schedule?.sourceRanges).toContainEqual({
      start: source.indexOf(durationSource),
      end: source.indexOf(durationSource) + durationSource.length
    });
  });

  describe("sequential infusion duration semantics", () => {
    it.each([
      "Infuse 50 mL over 30 min, then 25 mL over 60 min",
      "Infuse 50 mL over 30 min, then infuse 25 mL over 60 min"
    ])("keeps each stage as its own fixed-volume infusion: %s", source => {
      const parsed = parsePublicSig(source);
      expect(parsed.items).toHaveLength(2);
      expect(parsed.meta.canonical.clauses).toHaveLength(2);

      const expected = [
        { amount: 50, duration: 30 },
        { amount: 25, duration: 60 }
      ];
      for (let index = 0; index < expected.length; index += 1) {
        const clause = parsed.meta.canonical.clauses[index];
        const dosage = parsed.fhir[index];
        expect(clause.method?.coding?.code).toBe("764794000");
        expect(clause.clinicalQuantity).toMatchObject({
          representation: "dose-with-rate-ratio",
          status: "resolved",
          numerator: { value: expected[index].amount, unit: "mL", dimension: "volume" },
          denominators: [{ value: expected[index].duration, unit: "min", dimension: "time" }],
          administrationDuration: { value: expected[index].duration, unit: "min" }
        });
        expect(clause.schedule).toMatchObject({
          count: 1,
          administrationDuration: expected[index].duration,
          administrationDurationUnit: "min"
        });
        expect(clause.schedule?.duration).toBeUndefined();
        expect(dosage.timing?.repeat).toMatchObject({
          count: 1,
          duration: expected[index].duration,
          durationUnit: "min"
        });
        expect(dosage.timing?.repeat?.boundsDuration).toBeUndefined();
        expect(dosage.doseAndRate?.[0]).toMatchObject({
          doseQuantity: { value: expected[index].amount, code: "mL" },
          rateRatio: {
            numerator: { value: expected[index].amount, code: "mL" },
            denominator: { value: expected[index].duration, code: "min" }
          }
        });
      }
    });

    it("preserves the two rates through strict R5 and R6 round trips", () => {
      const parsed = parsePublicSig("Infuse 50 mL over 30 min, then 25 mL over 60 min");
      const strictR5 = toFhirR5Dosages(parsed.fhirNext);
      const restoredR6 = toDosageDetails(strictR5);

      expect(strictR5.map(dosage => dosage.timing?.repeat)).toMatchObject([
        { count: 1, duration: 30, durationUnit: "min" },
        { count: 1, duration: 60, durationUnit: "min" }
      ]);
      expect(strictR5.map(dosage => dosage.doseAndRate?.[0]?.rateRatio?.denominator)).toMatchObject([
        { value: 30, code: "min" },
        { value: 60, code: "min" }
      ]);
      expect(restoredR6.step.map(step => step.component[0]?.timing?.repeat)).toMatchObject([
        { count: 1, duration: 30, durationUnit: "min" },
        { count: 1, duration: 60, durationUnit: "min" }
      ]);
    });

    it("handles varied volume and elapsed-time units without combining stage rates", () => {
      const parsed = parsePublicSig(
        "Infuse 0.5 L over 2 hours, then 125 mL over 45 minutes"
      );
      expect(parsed.fhir).toHaveLength(2);
      expect(parsed.fhir[0].doseAndRate?.[0]).toMatchObject({
        doseQuantity: { value: 0.5, code: "L" },
        rateRatio: {
          numerator: { value: 0.5, code: "L" },
          denominator: { value: 2, code: "h" }
        }
      });
      expect(parsed.fhir[1].doseAndRate?.[0]).toMatchObject({
        doseQuantity: { value: 125, code: "mL" },
        rateRatio: {
          numerator: { value: 125, code: "mL" },
          denominator: { value: 45, code: "min" }
        }
      });

      const scheduleOptions = {
        from: "2026-10-24T08:00:00+07:00",
        timeZone: "Asia/Bangkok",
        limit: 3
      };
      expect(nextDueDoses(parsed.fhir[0], scheduleOptions)).toHaveLength(1);
      expect(nextDueDoses(parsed.fhir[1], scheduleOptions)).toHaveLength(1);
      expect(calculateTotalUnits({
        dosage: parsed.fhir[0], from: scheduleOptions.from,
        durationValue: 1, durationUnit: "d", timeZone: scheduleOptions.timeZone
      })).toMatchObject({ totalUnits: 0.5, unit: "L" });
      expect(calculateTotalUnits({
        dosage: parsed.fhir[1], from: scheduleOptions.from,
        durationValue: 1, durationUnit: "d", timeZone: scheduleOptions.timeZone
      })).toMatchObject({ totalUnits: 125, unit: "mL" });
    });

    it("keeps an explicit course duration separate from infusion duration", () => {
      const infusion = parsePublicSig(
        "Infuse 25 mL over 60 min once daily for 3 days"
      );
      const clause = infusion.meta.canonical.clauses[0];
      expect(clause.schedule).toMatchObject({
        frequency: 1,
        period: 1,
        periodUnit: "d",
        administrationDuration: 60,
        administrationDurationUnit: "min",
        duration: 3,
        durationUnit: "d"
      });
      expect(infusion.fhir[0].timing?.repeat).toMatchObject({
        frequency: 1,
        period: 1,
        periodUnit: "d",
        duration: 60,
        durationUnit: "min",
        boundsDuration: { value: 3, code: "d" }
      });
      const strictR5 = toFhirR5Dosages(infusion.fhirNext);
      const restoredR6 = toDosageDetails(strictR5);
      expect(strictR5[0].timing?.repeat).toMatchObject({
        duration: 60,
        durationUnit: "min",
        boundsDuration: { value: 3, code: "d" }
      });
      expect(restoredR6.step[0].component[0]?.timing?.repeat).toMatchObject({
        duration: 60,
        durationUnit: "min",
        boundsDuration: { value: 3, code: "d" }
      });
      for (const representation of [infusion, strictR5, restoredR6]) {
        expect(nextDueDoses(representation, {
          from: "2026-10-24T08:00:00+07:00",
          timeZone: "Asia/Bangkok",
          limit: 10
        })).toHaveLength(3);
        expect(calculateTotalUnits({
          dosage: representation,
          from: "2026-10-24T08:00:00+07:00",
          durationValue: 5,
          durationUnit: "d",
          timeZone: "Asia/Bangkok"
        })).toMatchObject({ totalUnits: 75, unit: "mL" });
      }

      const oralCourse = parsePublicSig("Take 1 tablet daily for 7 days");
      expect(oralCourse.fhir[0].timing?.repeat).toMatchObject({
        frequency: 1,
        period: 1,
        periodUnit: "d",
        boundsDuration: { value: 7, code: "d" }
      });
      expect(oralCourse.fhir[0].timing?.repeat?.duration).toBeUndefined();
    });

    it("keeps an indefinite administration hour separate from a repeated infusion course", () => {
      const source = "Infuse 25 mL over an hour once daily for 3 days";
      const infusion = parsePublicSig(source);
      const clause = infusion.meta.canonical.clauses[0];

      expect(clause.clinicalQuantity).toMatchObject({
        representation: "dose-with-rate-ratio",
        numerator: { value: 25, unit: "mL", dimension: "volume" },
        denominators: [{ value: 1, unit: "h", dimension: "time" }],
        administrationDuration: { value: 1, unit: "h" }
      });
      expect(clause.schedule).toMatchObject({
        frequency: 1,
        period: 1,
        periodUnit: "d",
        administrationDuration: 1,
        administrationDurationUnit: "h",
        duration: 3,
        durationUnit: "d"
      });
      expect(infusion.fhir[0].timing?.repeat).toMatchObject({
        frequency: 1,
        period: 1,
        periodUnit: "d",
        duration: 1,
        durationUnit: "h",
        boundsDuration: { value: 3, code: "d" }
      });
      expect(infusion.fhir[0].doseAndRate?.[0]?.rateRatio).toMatchObject({
        numerator: { value: 25, code: "mL" },
        denominator: { value: 1, code: "h" }
      });
      const strictR5 = toFhirR5Dosages(infusion.fhirNext)[0];
      const r6 = infusion.fhirNext.step[0]?.component[0];
      for (const projected of [strictR5, r6]) {
        expect(projected?.timing?.repeat).toMatchObject({
          frequency: 1,
          period: 1,
          periodUnit: "d",
          duration: 1,
          durationUnit: "h",
          boundsDuration: { value: 3, code: "d" }
        });
        expect(projected?.doseAndRate?.[0]?.rateRatio?.denominator).toMatchObject({
          value: 1, code: "h"
        });
      }
    });

    it("does not universally reinterpret for-duration as infusion duration", () => {
      const headed = parsePublicSig("Infuse 25 mL for 60 min");
      expect(headed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        representation: "dose-with-rate-ratio",
        administrationDuration: { value: 60, unit: "min" }
      });
      expect(headed.fhir[0].timing?.repeat).toMatchObject({
        count: 1, duration: 60, durationUnit: "min"
      });
      expect(headed.fhir[0].timing?.repeat?.boundsDuration).toBeUndefined();

      const unheaded = parsePublicSig("25 mL for 60 min");
      expect(unheaded.meta.canonical.clauses[0].clinicalQuantity).toBeUndefined();
      expect(unheaded.fhir[0].doseAndRate?.[0]?.rateRatio).toBeUndefined();
      expect(unheaded.fhir[0].timing?.repeat?.duration).toBeUndefined();
      expect(unheaded.fhir[0].timing?.repeat?.boundsDuration).toMatchObject({
        value: 60, code: "min"
      });
    });
  });

  it.each([
    ["Infuse IV at 5 MCG/min for 1 hour", "ug/min"],
    ["Infuse IV at 100 ML/HR for 30 minutes", "mL/h"]
  ])("preserves UCUM case through canonical rate projection: %s", (source, code) => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity",
      status: "resolved"
    });
    expect(parsed.fhir.doseAndRate?.[0]?.rateQuantity).toMatchObject({
      code,
      unit: code,
      system: "http://unitsofmeasure.org"
    });
  });

  it("keeps unsupported weight-rate suffixes visible without erasing the typed quantity", () => {
    for (const source of ["5 mcg/kg/bolus IV", "5 mg/kg/month IV", "5 mg/kg/night IV"]) {
      const parsed = parseSig(source);
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        status: "unsupported",
        reviewReason: "unsupported-weight-based-rate",
        requiresPatientWeight: true
      });
      expect(parsed.fhir.text).toBe(source);
    }
  });

  it.each(["week", "w", "wk", "wks"])("represents a supported weekly weight-based rate directly: %s", (period) => {
    const source = `5 mg/kg/${period} IV`;
    const parsed = parseSig(source);
    expect(parsed.fhir.text).toBe(source);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      status: "resolved", requiresPatientWeight: true
    });
    expect(parsed.fhir.doseAndRate?.[0]?.rateQuantity).toMatchObject({
      value: 5, code: "mg/kg/wk"
    });
  });

  it("parses compact weight units followed by a spaced per-time suffix", () => {
    const infusion = parseSig("dopamine 5 mcg/kg per min IV");
    expect(infusion.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved", requiresPatientWeight: true
    });
    expect(infusion.fhir.doseAndRate?.[0]?.rateQuantity).toMatchObject({
      value: 5, code: "ug/kg/min"
    });

    const divided = parseSig("5 mg/kg per day divided into 3 doses PO");
    expect(divided.fhir.doseAndRate?.[0]?.doseQuantity?.unit).toBe("mg/kg");
    expect(divided.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBeCloseTo(5 / 3);
    expect(divided.fhir.timing?.repeat).toMatchObject({
      frequency: 3, period: 1, periodUnit: "d"
    });
  });

  it.each([
    "Infuse at 125 mL/h over 8 hours",
    "Infuse at 125 mL/hr over 8 hours",
    "Infuse at 125 mL/h for 8 hours"
  ])("attaches the explicit duration to the infusion rate, not the course: %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved",
      numerator: { value: 125, unit: "mL" },
      administrationDuration: { value: 8, unit: "h" }
    });
    const dosage = parsed.fhir[0];
    expect(dosage.doseAndRate?.[0]?.rateQuantity).toMatchObject({ value: 125, code: "mL/h" });
    expect(dosage.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    expect(dosage.timing?.repeat).toMatchObject({ duration: 8, durationUnit: "h" });
    expect(dosage.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it.each([
    ["Infuse at 100 mL/h and observe for 30 minutes", false],
    ["Infuse at 100 mL/h then observe for 30 minutes", true],
    ["Infuse at 100 mL/h; observe for 30 minutes", true],
    ["Infuse at 100 mL/h, and observe for 30 minutes", false]
  ] as const)("does not attach a separate observation duration to the infusion: %s", (source, sequential) => {
    const result = parsePublicSig(source);
    expect(result.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved",
      numerator: { value: 100, unit: "mL" }
    });
    expect(result.meta.canonical.clauses[0].clinicalQuantity?.administrationDuration).toBeUndefined();
    expect(result.fhir[0].doseAndRate?.[0]?.rateQuantity).toMatchObject({
      value: 100, code: "mL/h"
    });
    expect(result.fhir[0].timing?.repeat?.duration).toBeUndefined();
    if (sequential) {
      expect(result.fhir).toHaveLength(2);
      expect(result.fhir[0].text).toBe("Infuse at 100 mL/h");
      expect(result.fhir[1].text).toMatch(/^observe for 30 minutes\.?$/i);
      expect(result.fhirNext.renderedInstruction).toBe(source);
    } else {
      expect(result.meta.leftoverText).toBeFalsy();
      expect(result.fhirNext.renderedInstruction).toBe(source);
    }
  });

  it.each([
    "Infuse at 100 mL/h, over 2 hours",
    "Infuse at 100 mL/h IV over 2 hours",
    "Infuse at 100 mL/h, IV, over 2 hours",
    "Infuse at 100 mL/h for 2 hours"
  ])("keeps an infusion-local duration through optional commas and route: %s", source => {
    const result = parsePublicSig(source);
    expect(result.meta.canonical.clauses[0].clinicalQuantity?.administrationDuration)
      .toEqual({ value: 2, unit: "h" });
    expect(result.fhir[0].doseAndRate?.[0]?.rateQuantity).toMatchObject({
      value: 100, code: "mL/h"
    });
    expect(result.fhir[0].timing?.repeat).toMatchObject({
      duration: 2, durationUnit: "h"
    });
    expect(result.fhir[0].timing?.repeat?.boundsDuration).toBeUndefined();
  });

  it("keeps a separate observation interval out of weight-based infusion time", () => {
    const source = "Infuse IV at 5 mcg/kg/min and observe for 30 minutes";
    const result = parsePublicSig(source);
    expect(result.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved", requiresPatientWeight: true,
      denominators: [
        { value: 1, unit: "kg", dimension: "patient-mass" },
        { value: 1, unit: "min", dimension: "time" }
      ]
    });
    expect(result.meta.canonical.clauses[0].clinicalQuantity?.administrationDuration).toBeUndefined();
    expect(result.fhir[0].doseAndRate?.[0]?.rateQuantity).toMatchObject({
      value: 5, code: "ug/kg/min"
    });
    expect(result.fhir[0].timing?.repeat?.duration).toBeUndefined();
    expect(result.meta.leftoverText).toBeFalsy();
    expect(result.fhirNext.renderedInstruction).toBe(source);
    for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].rate).toMatchObject({ value: 5, unit: "ug/kg/min" });
      expect(members[1].amounts?.length ?? 0).toBe(0);
      expect(members[1].syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "observe" }, args: [{ role: "duration", quantity: { value: 30, unit: "min" } }] }
      ]);
    }
  });

  it("keeps an over-duration attached to a patient-weight infusion rate", () => {
    const parsed = parsePublicSig("Infuse IV at 5 mcg/kg/min over 8 hours");
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved", requiresPatientWeight: true,
      administrationDuration: { value: 8, unit: "h" },
      denominators: [
        { value: 1, unit: "kg", dimension: "patient-mass" },
        { value: 1, unit: "min", dimension: "time" }
      ]
    });
    for (const dosage of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(dosage.doseAndRate?.[0]?.rateQuantity).toMatchObject({ value: 5, code: "ug/kg/min" });
      expect(dosage.timing?.repeat).toMatchObject({ duration: 8, durationUnit: "h" });
      expect(dosage.timing?.repeat?.boundsDuration).toBeUndefined();
    }
  });

  it("preserves an undivided daily total as a rate quantity instead of pretending it is a bolus", () => {
    const parsed = parseSig("10 mg/kg/day");
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      status: "incomplete",
      dailyTotal: true,
      reviewReason: "incomplete-weight-based-dose"
    });
    expect(parsed.fhir.doseAndRate?.[0]?.rateQuantity).toMatchObject({
      value: 10, code: "mg/kg/d"
    });
  });
});


describe("compositional amount, rate, and division ownership", () => {
  it.each([
    ["Give 10 mg/kg/day PO divided into 2 doses", 1, "d"],
    ["Give 10 mg/kg/24h PO divided into 2 doses", 24, "h"],
    ["Give 10 mg/kg/day divided into two equal doses PO", 1, "d"],
    ["Give 10 mg/kg/day in two equal doses orally", 1, "d"]
  ] as const)("composes division across a route without turning the divisor into a dose: %s", (source, period, periodUnit) => {
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 5, unit: "mg/kg" });
    expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 2, period, periodUnit });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      status: "resolved", dividedDoseCount: 2,
      numerator: { value: 10 }, projectedDose: { value: 5, unit: "mg/kg" }
    });
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it.each([
    "Administer 500 mL IV at 50 mL/hr",
    "Infuse 250 mL at 25 mL/hr IV"
  ])("retains the independently stated amount and rate: %s", source => {
    const parsed = parseSig(source);
    const expectedAmount = source.includes("500") ? 500 : 250;
    const expectedRate = expectedAmount / 10;
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir.doseAndRate?.[0]).toMatchObject({
      doseQuantity: { value: expectedAmount, unit: "mL" },
      rateQuantity: { value: expectedRate, code: "mL/h" }
    });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved",
      projectedDose: { value: expectedAmount, unit: "mL" }
    });
  });
});


it("represents the original compact 24-hour weight-total case without inventing an absolute dose", () => {
  const source = "5 mcg/kg/24h IV";
  const parsed = parseSig(source);
  expect(parsed.fhir.text).toBe(source);
  expect(parsed.fhir.route?.text).toBe("intravenous");
  expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
  expect(parsed.fhir.doseAndRate?.[0]?.rateQuantity).toMatchObject({ value: 5 / 24, code: "ug/kg/h" });
  expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
    numerator: { value: 5, unit: "ug" }, requiresPatientWeight: true,
    denominators: [{ value: 1, unit: "kg" }, { value: 24, unit: "h" }]
  });
});


it.each([
  ["Infuse 25 mL over 60 min", undefined, undefined],
  ["Infuse 25 mL over 60 min daily for 3 days", 3, "d"]
])("projects selected duration semantics without diagnostic evidence in %s", (input, courseDuration, courseUnit) => {
  const sign = parseClauseSign(input);
  if (!sign) throw new Error("Expected a typed infusion sign");
  // The typed grammar resolves both duration owners before projection.
  // A fresh target receives those meanings even without diagnostic evidence;
  // it does not need a later repair of competing, prepopulated timing values.
  expect(sign.synsem.head.schedule?.administrationDuration).toBe(60);
  expect(sign.synsem.head.schedule?.duration).toBe(courseDuration);
  expect(sign.synsem.head.schedule?.durationUnit).toBe(courseUnit);
  const state = new ParserState(input, parseClauseState(input).tokens);
  projectHpsgSignToState({ ...sign, evidence: [] }, state, state.tokens, {
    addDayOfWeekList: () => {},
    addWhen: () => {},
    markToken: () => {},
    recordEvidence: () => {},
    refreshMethodSurface: () => {},
    setRoute: () => {}
  }, clauseProjectionPresentation());
  expect(state.primaryClause.schedule?.administrationDuration).toBe(60);
  expect(state.primaryClause.schedule?.administrationDurationUnit).toBe("min");
  expect(state.primaryClause.schedule?.duration).toBe(courseDuration);
  expect(state.primaryClause.schedule?.durationUnit).toBe(courseUnit);
});


describe("additive dose quantities and conditional measurement ownership", () => {
  it.each([
    ["Take one and a half tablets every morning", 1.5],
    ["Take 1 and a half tablets every morning", 1.5],
    ["Take two and a half tablets every morning", 2.5],
    ["Take 2 and three quarters tablets every morning", 2.75]
  ])("forms one typed additive quantity daughter for %s", (source, expected) => {
    const sign = parseClauseSign(source);
    const state = parseClauseState(source);
    const parsed = parsePublicSig(source);

    expect(sign?.synsem.head.dose).toMatchObject({ value: expected, unit: "tab" });
    expect(sign?.evidence).toContainEqual(expect.objectContaining({
      rule: "hpsg.lex.clinicalQuantity.additiveFractionDose"
    }));
    expect(state.primaryClause.dose).toEqual({ value: expected, unit: "tab" });
    expect(state.primaryClause.leftovers).toEqual([]);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({
      value: expected,
      unit: "tab"
    });
    expect(parsed.fhir[0].timing?.repeat?.when).toEqual(["MORN"]);
    expect(parsed.input).toBe(source);
  });

  it("does not extend the shared-unit construction across an intervening tablet unit", () => {
    const source = "Take one tablet and half a tablet every morning";
    const sign = parseClauseSign(source);

    expect(sign?.evidence).not.toContainEqual(expect.objectContaining({
      rule: "hpsg.lex.clinicalQuantity.additiveFractionDose"
    }));
    expect(parsePublicSig(source).input).toBe(source);
  });

  it.each([
    "Take 2 tablets daily if weight above 70kg; otherwise 1 tablet daily",
    "Take 2 tablets daily if weight above 70kg; otherwise take 1 tablet daily"
  ])("keeps the body-weight measurement distinct from both medication doses: %s", source => {
    const parsed = parsePublicSig(source);
    const quantities = parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity);
    const twoTabletRow = parsed.items.find(item =>
      item.fhir.doseAndRate?.[0]?.doseQuantity?.value === 2
    );

    expect(quantities).toContainEqual(expect.objectContaining({ value: 2, unit: "tab" }));
    expect(quantities).toContainEqual(expect.objectContaining({ value: 1, unit: "tab" }));
    expect(quantities).not.toContainEqual(expect.objectContaining({ value: 70, unit: "kg" }));
    expect(getDosageCondition(twoTabletRow?.fhir ?? {})).toMatchObject({
      kind: "measurement",
      name: "weight",
      operation: "gt",
      value: 70,
      unit: "kg"
    });
    expect(parsed.items.some(item => item.fhir.asNeeded === true)).toBe(false);
    expect(parsed.input).toBe(source);
  });

  it("continues to accept an explicitly administered 70 kg product quantity", () => {
    const source = "Administer 70 kg product daily";
    const parsed = parsePublicSig(source);

    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({
      value: 70,
      unit: "kg"
    });
    expect(parsed.input).toBe(source);
  });
});


describe("prenominal supplemental dose quantities", () => {
  it.each([
    ["take an extra half tablet HS", 0.5, true],
    ["take an additional 0.5 tablet HS", 0.5, true],
    ["take extra one tablet", 1, false]
  ] as const)("keeps the supplemental modifier inside one typed dose: %s",
    (source, expectedDose, hasBedtime) => {
      const sign = parseClauseSign(source);
      const state = parseClauseState(source);
      const parsed = parsePublicSig(source);

      expect(sign?.synsem.head.dose).toMatchObject({ value: expectedDose, unit: "tab" });
      expect(sign?.evidence).toContainEqual(expect.objectContaining({
        rule: "hpsg.lex.dose.supplementalQuantity"
      }));
      expect(state.primaryClause.dose).toEqual({ value: expectedDose, unit: "tab" });
      expect(state.primaryClause.evidence).toContainEqual(expect.objectContaining({
        rule: "hpsg.lex.dose.supplementalQuantity"
      }));
      expect(state.primaryClause.leftovers).toEqual([]);
      expect(parsed.meta.leftoverText).toBeUndefined();
      expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({
        value: expectedDose,
        unit: "tab"
      });
      expect(parsed.fhir[0].timing?.repeat?.when).toEqual(hasBedtime ? ["HS"] : undefined);
      expect(parsed.meta.canonical.clauses[0]?.rawText).toBe(source);
      expect(parsed.input).toBe(source);
    });

  it("does not turn an ordinary modified object into a medication dose", () => {
    const source = "an extra cleaning tissue";
    const sign = parseClauseSign(source);
    const state = parseClauseState(source);
    const parsed = parsePublicSig(source);

    expect(sign?.synsem.head.dose).toBeUndefined();
    expect(state.primaryClause.dose).toBeUndefined();
    expect(parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    expect(parsed.input).toBe(source);
  });

  it("keeps the full modifier phrase on the right of a fixed-clock boundary", () => {
    const source = "Take 1 tablet at 07:00, 11:00, 15:00 and 19:00; take an extra half tablet at bedtime if symptoms worsen";
    const parsed = parsePublicSig(source);
    const regular = parsed.fhir.find(row =>
      row.doseAndRate?.[0]?.doseQuantity?.value === 1
    );
    const supplemental = parsed.fhir.find(row =>
      row.doseAndRate?.[0]?.doseQuantity?.value === 0.5
    );

    expect(parsed.fhir).toHaveLength(2);
    expect(regular?.timing?.repeat?.timeOfDay).toEqual([
      "07:00:00", "11:00:00", "15:00:00", "19:00:00"
    ]);
    expect(supplemental?.timing?.repeat?.when).toEqual(["HS"]);
    expect(getDosageCondition(regular!)).toBeUndefined();
    expect(supplemental?.asNeeded === true || Boolean(getDosageCondition(supplemental!))).toBe(true);
    expect(parsed.meta.canonical.clauses[0]?.rawText.toLowerCase()).not.toContain("extra");
    expect(parsed.meta.canonical.clauses[1]?.rawText.toLowerCase())
      .toMatch(/^take an extra half tablet/u);
    expect(parsed.meta.canonical.clauses[1]?.leftovers).toEqual([]);
    expect(parsed.input).toBe(source);
  });

  it("keeps a conditional supplemental bedtime dose independent of the waking-hours base", () => {
    const source = "Take 1 tablet every 4 hours while awake; take an extra half tablet at bedtime only if symptoms persist.";
    const parsed = parsePublicSig(source);
    const regular = parsed.fhir.find(row =>
      row.doseAndRate?.[0]?.doseQuantity?.value === 1
    );
    const supplemental = parsed.fhir.find(row =>
      row.doseAndRate?.[0]?.doseQuantity?.value === 0.5
    );

    expect(parsed.fhir).toHaveLength(2);
    expect(parsed.fhirNext.step).toHaveLength(1);
    expect(parsed.fhirNext.step[0]?.component).toHaveLength(2);
    expect(regular?.timing?.repeat).toMatchObject({ period: 4, periodUnit: "h" });
    expect(regular?.timing?.repeat?.when).toBeUndefined();
    expect(regular?.asNeeded).not.toBe(true);
    expect(getDosageCondition(regular!)).toBeUndefined();
    expect(supplemental?.timing?.repeat?.when).toEqual(["HS"]);
    expect(supplemental?.asNeeded === true || Boolean(getDosageCondition(supplemental!))).toBe(true);
    expect(parsed.meta.canonical.clauses[1]?.rawText).toContain("an extra half tablet");
    expect(parsed.meta.canonical.clauses[1]?.leftovers).toEqual([]);
    expect(parsed.input).toBe(source);

    const orderedAt = "2026-11-02T00:00:00+07:00";
    const schedule = {
      orderedAt,
      from: orderedAt,
      timeZone: "Asia/Bangkok",
      eventClock: {
        [EventTiming.Wake]: "06:30",
        [EventTiming["Before Sleep"]]: "22:00"
      },
      limit: 5
    } as const;
    const expectedTimes = ["06:30", "10:30", "14:30", "18:30", "22:00"];
    for (const regimen of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(nextDueDoses(regimen, schedule).map(value => value.slice(11, 16)))
        .toEqual(expectedTimes);
      expect(calculateTotalUnits({
        dosage: regimen,
        ...schedule,
        durationValue: 7,
        durationUnit: "d"
      })).toMatchObject({ totalUnits: 31.5, unit: "tab", quantityKind: "maximum" });
    }
  });
});


describe("conditional observation quantities never become medication doses", () => {
  it.each([
    "Take 1 tablet every morning. Take 1 extra tablet if weight increases by 2 kg in 3 days.",
    "Take 1 tablet in the morning. Take an extra 1 tablet if weight gain exceeds 2 kg over 3 days."
  ])("preserves the two tablet administrations and the complete observation condition: %s", input => {
    const parsed = parsePublicSig(input);
    expect(parsed.fhir.map(row => row.doseAndRate?.[0]?.doseQuantity))
      .toMatchObject([{ value: 1, unit: "tab" }, { value: 1, unit: "tab" }]);
    expect(parsed.fhir.every(row => row.timing?.repeat?.boundsDuration === undefined)).toBe(true);
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
    expect(getDosageCondition(parsed.fhir[0])).toBeUndefined();
    expect(getDosageCondition(parsed.fhir[1])).toMatchObject({ kind: "text" });
    const last = parsed.fhir[1];
    expect(last.text).toContain("weight");
    expect(last.text).toContain("2 kg");
    expect(last.text).toContain("3 days");
    const strict = toFhirR5Dosages(parsed.fhirNext);
    expect(strict.map(row => row.doseAndRate?.[0]?.doseQuantity))
      .toMatchObject([{ value: 1, unit: "tab" }, { value: 1, unit: "tab" }]);
    for (const frame of parseInstructionActions(input)) {
      for (const argument of frame.args) {
        if (argument.role !== "amount" || !argument.span) continue;
        expect(argument.span.start).toBeGreaterThanOrEqual(frame.span.start);
        expect(argument.span.end).toBeLessThanOrEqual(frame.span.end);
        expect(argument.quantity?.unit).not.toBe("kg");
      }
    }
  });

  it.each([
    ["Take 1 tablet at 07:00. If weight increases by 2 kg, take 2 extra tablets at noon.",
      [{ value: 1, unit: "tab" }, { value: 2, unit: "tab" }], "weight increases by 2 kg", "07:00"],
    ["Inject 5 units at 08:00; if creatinine rises by 0.3 mg/dL, inject 3 additional units at noon.",
      [{ value: 5, unit: "U" }, { value: 3, unit: "U" }], "creatinine rises by 0.3 mg/dL", "08:00"]
  ] as const)("keeps a text-valued guard on its measured consequent: %s", (input, doses, condition, standingTime) => {
    const parsed = parsePublicSig(input);
    expect(parsed.meta.leftoverText ?? "").toBe("");
    for (const output of [
      parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhirNext)),
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))
    ]) {
      const day = "2026-11-02";
      const options = { orderedAt: day + "T00:00:00+07:00", from: day + "T00:00:00+07:00",
        timeZone: "Asia/Bangkok", eventClock: { NOON: "12:00" }, limit: 4 };
      const times = (enabled: boolean) => nextDueDoses(output, {
        ...options, evaluateCondition: () => enabled
      }).filter(value => value.startsWith(day)).map(value => value.slice(11, 16));
      expect(times(false)).toEqual([standingTime]);
      expect(times(true)).toEqual([standingTime, "12:00"]);
    }
    const rows = toFhirR5Dosages(parsed.fhirNext);
    expect(rows.map(row => row.doseAndRate?.[0]?.doseQuantity)).toMatchObject(doses);
    expect(getDosageCondition(rows[0])).toBeUndefined();
    expect(getDosageCondition(rows[1])).toMatchObject({ kind: "text", text: condition });
  });

  it.each([
    "body weight increases by 2 kg in 3 days",
    "creatinine rises by 0.3 mg/dL in 48 hours"
  ])("keeps a measurement window inside its registered predicate: %s", condition => {
    const parsed = parsePublicSig("Take 1 tablet in the morning; if " + condition + ", take 2 extra tablets at noon.");
    for (const output of [parsed.meta.canonical.course, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const input = JSON.parse(JSON.stringify(output));
      const [standing, additional] = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(standing.predicate).toBeUndefined();
      expect(additional.predicate).toMatchObject({ kind: "text", text: condition });
      expect(additional.amounts[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(additional.schedule?.recurrence).toMatchObject({ anchors: ["NOON"] });
      const day = "2026-11-02";
      const options = { orderedAt: day + "T00:00:00+07:00", from: day + "T00:00:00+07:00",
        timeZone: "Asia/Bangkok", eventClock: { MORN: "08:00", NOON: "12:00" }, limit: 4 };
      const sameDay = (enabled: boolean) => nextDueDoses(input, {
        ...options, evaluateCondition: () => enabled
      }).filter(time => time.startsWith(day)).map(time => time.slice(11, 16));
      expect(sameDay(false)).toEqual(["08:00"]);
      expect(sameDay(true)).toEqual(["08:00", "12:00"]);
    }
  });

  it("still interprets a real quantified medication instruction rather than banning mass units", () => {
    const parsed = parsePublicSig("Take 2 g daily for 3 days.");
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 2, unit: "g" });
    expect(parsed.fhir[0].timing?.repeat?.boundsDuration?.value).toBe(3);
  });
  it.each([
    ["Take 2 additional tablets if weight rises by 2 kg within 72 hours.", 2],
    ["Take an additional half tablet if weight decreases by 1 kg over 3 days.", 0.5],
    ["Take 1 extra tablet if creatinine rises by 0.3 mg/dl in 48 hours.", 1]
  ] as const)("keeps the observation window separate for adjacent quantified conditional forms: %s", (input, amount) => {
    const parsed = parsePublicSig(input);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: amount, unit: "tab" });
    expect(parsed.fhir[0].timing?.repeat?.boundsDuration).toBeUndefined();
    expect(getDosageCondition(parsed.fhir[0])).toMatchObject({ kind: "text" });
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it.each([
    "Take 1 tablet in the morning; if body weight increases by 2 kg in 3 days, take an extra 1 tablet at noon.",
    "Take 1 tablet in the morning. If weight increases by 2 kg, take 1 extra tablet at noon.",
    "Take 1 tablet in the morning and take an extra 1 tablet at noon if body weight increases by 2 kg in 3 days."
  ])("attaches a conditional extra administration without conditioning the unrelated standing dose: %s", input => {
    const parsed = parsePublicSig(input);
    expect(parsed.fhirNext.step).toHaveLength(1);
    expect(parsed.fhir).toHaveLength(2);
    expect(getDosageCondition(parsed.fhir[0])).toBeUndefined();
    expect(getDosageCondition(parsed.fhir[1])).toBeDefined();
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const day = "2026-11-02";
      const options = { orderedAt: day + "T00:00:00+07:00", from: day + "T00:00:00+07:00",
        timeZone: "Asia/Bangkok", eventClock: { MORN: "08:00", NOON: "12:00" }, limit: 4 };
      const times = (enabled: boolean) => nextDueDoses(dosage, {
        ...options, evaluateCondition: () => enabled
      }).filter(value => value.startsWith(day)).map(value => value.slice(11, 16));
      expect(times(false)).toEqual(["08:00"]);
      expect(times(true)).toEqual(["08:00", "12:00"]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it.each([
    "Take 1 tablet at 08:00 for 7 days if dialysis day.",
    "Take 1 tablet at 08:00 for 7 days if it is a dialysis day.",
    "รับประทาน 1 เม็ด เวลา 08:00 เป็นเวลา 7 วัน ถ้าเป็นวันฟอกไต"
  ])("retains an explicit context-day condition without inventing the patient's calendar: %s", input => {
    const parsed = parsePublicSig(input);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    // Calendar membership is supplied by the caller, not a coded patient problem.
    expect(getDosageCondition(parsed.fhir[0])).toMatchObject({ kind: "text" });
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const options = { orderedAt: "2026-11-02T00:00:00+07:00", from: "2026-11-02T00:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 2 };
      expect(nextDueDoses(dosage, { ...options, evaluateCondition: () => false })).toEqual([]);
      expect(nextDueDoses(dosage, { ...options, evaluateCondition: () => true })[0])
        .toBe("2026-11-02T08:00:00+07:00");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it.each(["only if dialysis day", "unless dialysis day", "เฉพาะเมื่อเป็นวันฟอกไต"])(
    "does not recode contextual day membership as a patient problem under an explicit guard: %s", guard => {
      const input = "Take 1 tablet at 08:00 for 7 days " + guard + ".";
      const parsed = parsePublicSig(input);
      const condition = getDosageCondition(parsed.fhir[0]);
      if (guard.startsWith("unless")) {
        expect(condition).toMatchObject({ kind: "not", condition: { kind: "text" } });
      } else expect(condition).toMatchObject({ kind: "text" });
      expect(getDosageCondition(toFhirR5Dosages(parsed.fhirNext)[0])).toEqual(condition);
      expect(parsed.fhirNext.renderedInstruction).toBe(input);
    const query = { orderedAt: "2026-11-02T00:00:00+07:00", from: "2026-11-02T00:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 1 };
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const view = JSON.parse(JSON.stringify(wire));
      expect(nextDueDoses(view, { ...query, evaluateCondition: () => false })).toEqual([]);
      expect(nextDueDoses(view, { ...query, evaluateCondition: () => true })).toEqual(["2026-11-02T08:00:00+07:00"]);
    }
    }
  );

});


describe("finite duration follows an administration adjunct", () => {
  it.each([
    "Take 1 tablet with snacks for 14 days.",
    "Take 1 tablet with snacks for 2 weeks."
  ])("keeps the course bound separate from the adjunct object: %s", input => {
    const parsed = parsePublicSig(input);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir[0].timing?.repeat?.boundsDuration?.value).toBe(input.includes("14") ? 14 : 2);
    expect(parsed.fhir[0].timing?.repeat?.boundsDuration?.code).toBe(input.includes("14") ? "d" : "wk");
    expect(parsed.fhir[0].timing?.repeat?.when).toBeUndefined();
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });
  it("does not promote the duration of an unrelated procedure into the medication course", () => {
    const parsed = parsePublicSig("Take 2 tablets with meals; wash hands for 14 seconds.");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 2, unit: "tab" });
    expect(parsed.fhir[0].timing?.repeat?.boundsDuration).toBeUndefined();
  });
});


describe("calendar month-day source ownership", () => {
  const activeDays = Array.from({ length: 14 }, (_, index) => index + 1);
  it.each([
    "1 tab PO QD on days 1-14 of each month",
    "1 tablet daily on days 1 through 14 each month",
    "รับประทาน 1 เม็ด วันละครั้ง วันที่ 1-14 ของทุกเดือน"
  ])("never projects monthly calendar ordinals into the prescribed dose: %s", input => {
    const parsed = parsePublicSig(input);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0]).toMatchObject({
      doseQuantity: { value: 1, unit: "tab" }
    });
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.meta.canonical.clauses[0].schedule?.dayOfMonth).toEqual(activeDays);
    expect(parsed.meta.canonical.clauses[0].dose?.range).toBeUndefined();
    const strict = toFhirR5Dosages(parsed.fhirNext);
    for (const row of [parsed.fhir[0], strict[0]]) {
      expect(getTimingMonthDays(row.timing?.repeat)).toEqual(activeDays);
      expect(row.timing?.repeat?.extension?.filter(ext =>
        ext.url === TIMING_DAY_OF_MONTH_EXTENSION_URL)).toHaveLength(14);
    }
    const reopened = toDosageDetails(strict);
    expect(getTimingMonthDays(reopened.step[0].component[0].timing?.repeat)).toEqual(activeDays);
    expect(formatSig(strict[0], "long", { locale: "en" })).toContain("on days 1–14 of each month");
    expect(formatSig(strict[0], "long", { locale: "th" })).toContain("วันที่ 1–14 ของทุกเดือน");
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it("keeps isolated monthly day 31 without fabricating shorter-month occurrences", () => {
    const parsed = parsePublicSig("Take 1 tablet daily on day 31 of every month.");
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(getTimingMonthDays(parsed.fhir[0].timing?.repeat)).toEqual([31]);
    expect(formatSig(parsed.fhir[0], "long")).toContain("on day 31 of each month");
  });

  it.each([
    ["range", activeDays], ["single day", [31]], ["separate days", [1, 15]],
    ["three separate days", [1, 15, 28]]
  ] as const)("reparses source-less English and Thai monthly %s in both styles", (_name, days) => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: {
        frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
        extension: days.map(day => ({ url: TIMING_DAY_OF_MONTH_EXTENSION_URL, valuePositiveInt: day }))
      } }
    };
    for (const locale of ["en", "th"] as const) for (const style of ["short", "long"] as const) {
      const text = formatSig(row, style, { locale });
      const reparsed = parsePublicSig(text);
      expect(reparsed.fhir, text).toHaveLength(1);
      expect(reparsed.fhir[0].doseAndRate?.[0], text).toMatchObject({ doseQuantity: { value: 1, unit: "tab" } });
      expect(getTimingMonthDays(reparsed.fhir[0].timing?.repeat), text).toEqual(days);
      expect(reparsed.fhir[0].timing?.repeat?.frequency, text).toBe(1);
    }
  });

  it.each([
    ["1 tab PO QD on days 1-14 of each month", activeDays],
    ["รับประทาน 1 เม็ด วันละครั้ง วันที่ 1-14 ของทุกเดือน", activeDays],
    ["Take 1 tablet daily on day 31 of every month.", [31]]
  ] as const)("can reparse human-readable EN/TH short AND long monthly restrictions: %s", (input, days) => {
    const original = parsePublicSig(input);
    for (const dosage of [original.fhir[0], toFhirR5Dosages(original.fhirNext)[0]]) {
      for (const locale of ["en", "th"] as const) {
        for (const mode of ["short", "long"] as const) {
          const formatted = formatSig(dosage, mode, { locale });
          expect(formatted).not.toContain("month:");
          expect(formatted).not.toContain("วันที่:");
          const reentered = parsePublicSig(formatted, { locale });
          expect(reentered.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
          expect(reentered.fhir[0].doseAndRate?.[0]?.doseRange).toBeUndefined();
          expect(getTimingMonthDays(reentered.fhir[0].timing?.repeat)).toEqual([...days]);
        }
      }
    }
  });

  it("does not say once monthly for imported days 1 and 15 without a frequency", () => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: {
        period: 1, periodUnit: FhirPeriodUnit.Month,
        extension: [1, 15].map(day => ({ url: TIMING_DAY_OF_MONTH_EXTENSION_URL, valuePositiveInt: day }))
      } }
    };
    for (const locale of ["en", "th"] as const) for (const style of ["short", "long"] as const) {
      const text = formatSig(row, style, { locale });
      expect(text).not.toContain(locale === "en" ? "once monthly" : "เดือนละครั้ง");
      if (style === "short") expect(text).not.toContain("Q1MO");
      expect(text).toContain(locale === "en"
        ? "on days 1 and 15 of each month" : "วันที่ 1 และ 15 ของทุกเดือน");
      expect(getTimingMonthDays(parsePublicSig(text, { locale }).fhir[0].timing?.repeat))
        .toEqual([1, 15]);
    }
  });

  it("reparses a noncontiguous month-day set imported from FHIR in both languages", () => {
    const base = parsePublicSig("Take 1 tablet daily on day 1 of every month.").fhir[0];
    const imported = {
      ...base, timing: { ...base.timing, repeat: { ...base.timing?.repeat, extension: [
        { url: TIMING_DAY_OF_MONTH_EXTENSION_URL, valuePositiveInt: 1 },
        { url: TIMING_DAY_OF_MONTH_EXTENSION_URL, valuePositiveInt: 15 }
      ] } }
    };
    expect(getTimingMonthDays(imported.timing.repeat)).toEqual([1, 15]);
    for (const locale of ["en", "th"] as const) {
      for (const mode of ["short", "long"] as const) {
        const formatted = formatSig(imported, mode, { locale });
        expect(formatted).toContain(locale === "en"
          ? "on days 1 and 15 of each month" : "วันที่ 1");
        const next = parsePublicSig(formatted, { locale });
        expect(next.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
        expect(next.fhir[0].doseAndRate?.[0]?.doseRange).toBeUndefined();
        expect(getTimingMonthDays(next.fhir[0].timing?.repeat)).toEqual([1, 15]);
      }
    }
  });

  it("retains true medication quantity and finite course when no monthly-day head exists", () => {
    const parsed = parsePublicSig("Take 2 tablets daily for 14 days.");
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(2);
    expect(parsed.fhir[0].timing?.repeat?.boundsDuration?.value).toBe(14);
    expect(getTimingMonthDays(parsed.fhir[0].timing?.repeat)).toBeUndefined();
  });
});


describe("CodeRabbit 2026-10-25 second review: schedule-only semantics", () => {
  it("preserves a clinician-authored monthly-day restriction without requiring a separate QD token", () => {
    const source = "1 tab PO on days 1-14 of each month";
    const typed = parseClauseSign(source)?.synsem.head.schedule;
    const actual = parseClauseState(source).primaryClause.schedule;
    expect(typed?.dayOfMonth).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(actual?.dayOfMonth).toEqual(typed?.dayOfMonth);
    expect(getTimingMonthDays(canonicalToFhir(parseClauseState(source).primaryClause).timing?.repeat))
      .toEqual(typed?.dayOfMonth);
  });

  it("preserves an unanchored menstrual-cycle restriction even without a separate cadence", () => {
    const source = "1 tab PO on cycle days 3-7";
    const typed = parseClauseSign(source)?.synsem.head.schedule;
    const actual = parseClauseState(source).primaryClause.schedule;
    expect(typed?.cycleDayConstraint?.days).toEqual([3, 4, 5, 6, 7]);
    expect(actual?.cycleDayConstraint).toMatchObject({
      days: [3, 4, 5, 6, 7],
      reason: "missing-or-unresolved-cycle-anchor"
    });
  });
});


describe("qualified clinical quantity family: source through HPSG and FHIR", () => {
  const prefixes = [
    ["", undefined], ["approximately ", "~"], ["about ", "~"],
    ["~", "~"], ["≈", "~"], [">=", ">="], ["≥", ">="],
    ["<=", "<="], ["≤", "<="], ["at least ", ">="], ["no more than ", "<="],
    ["more than ", ">"], ["less than ", "<"]
  ] as const;

  it.each(prefixes)("preserves '%s' on a full infusion amount and its derived rate", (prefix, comparator) => {
    for (const separator of [" ", ""]) {
      // Word prefixes have ordinary spaced units; compact symbol doses
      // share the same bounded clinical construction, not a new parser.
      if (separator === "" && prefix.endsWith(" ")) continue;
      const input = `Infuse ${prefix}500${separator}mL IV over 2 hours once`;
      const parsed = parsePublicSig(input);
      const canonical = parsed.meta.canonical.clauses[0];
      expect(canonical.dose).toMatchObject({ value: 500, unit: "mL" });
      expect(canonical.dose?.comparator).toBe(comparator);
      expect(canonical.clinicalQuantity?.administrationDuration).toEqual({ value: 2, unit: "h" });
      const native = parsed.fhirNext.step[0].component[0].doseAndRate![0];
      expect(native.doseQuantity).toMatchObject({ value: 500, unit: "mL" });
      expectSimpleQuantityOperator(native.doseQuantity, comparator);
      expect(native.rateRatio?.numerator).toMatchObject({ value: 500, unit: "mL" });
      expect(native.rateRatio?.numerator?.comparator).toBe(comparator);
      expect(native.rateRatio?.denominator).toMatchObject({ value: 2, unit: "h" });
      const r5 = toFhirR5Dosages(parsed.fhirNext);
      expect(r5[0].doseAndRate?.[0].doseQuantity?.value).toBe(500);
      expect(getEmaQuantityComparator(r5[0].doseAndRate?.[0].doseQuantity)).toBe(comparator);
      const reopened = toDosageDetails(JSON.parse(JSON.stringify(r5))).step[0].component[0]
        .doseAndRate?.[0];
      expect(reopened?.doseQuantity).toMatchObject({ value: 500, unit: "mL" });
      expectSimpleQuantityOperator(reopened?.doseQuantity, comparator);
      expect(reopened?.rateRatio?.numerator).toMatchObject({ value: 500, unit: "mL" });
      expect(getQuantityComparator(reopened?.rateRatio?.numerator)).toBe(comparator);
      expect(reopened?.rateRatio?.denominator).toMatchObject({ value: 2, unit: "h" });
      expect(parsed.input).toBe(input);
      expect(parsed.meta.leftoverText).toBeUndefined();
    }
  });

  it.each([
    ["approximately ", "", "~", undefined],
    ["", "approximately ", undefined, "~"],
    ["at least ", "no more than ", ">=", "<="],
    ["~", "<=", "~", "<="],
    ["", "", undefined, undefined]
  ] as const)("keeps '%s' drug and '%s' carrier qualifiers independent", (active, carrier, drugOp, carrierOp) => {
    const input = `Infuse ${active}20 mg in ${carrier}500 mL normal saline over 4 hours once`;
    const parsed = parsePublicSig(input);
    const entry = parsed.fhirNext.step[0].component[0].doseAndRate![0];
    expect(entry.doseQuantity).toMatchObject({ value: 20, unit: "mg" });
    expectSimpleQuantityOperator(entry.doseQuantity, drugOp);
    expect(entry.rateRatio?.numerator).toMatchObject({ value: 500, unit: "mL" });
    expect(entry.rateRatio?.numerator?.comparator).toBe(carrierOp);
    expect(entry.rateRatio?.denominator).toMatchObject({ value: 4, unit: "h" });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.carrierMaterial?.text).toBe("normal saline");
    expect(parsed.meta.leftoverText).toBeUndefined();
    const fromStored = toDosageDetails(JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))));
    expect(fromStored.step[0].component[0].doseAndRate?.[0]).toEqual(entry);
  });

  it.each([
    ["approximately ", "", "~", undefined],
    ["", "approximately ", undefined, "~"],
    ["at least ", "no more than ", ">=", "<="],
    ["~", ">=", "~", ">="],
    ["", "", undefined, undefined]
  ] as const)("keeps '%s' dose and '%s' independently stated rate separate", (dose, rate, doseOp, rateOp) => {
    const parsed = parsePublicSig(`Infuse ${dose}500 mL IV at ${rate}100 mL/hr once`);
    const entry = parsed.fhirNext.step[0].component[0].doseAndRate![0];
    expect(entry.doseQuantity).toMatchObject({ value: 500, unit: "mL" });
    expectSimpleQuantityOperator(entry.doseQuantity, doseOp);
    expect(entry.rateQuantity).toMatchObject({ value: 100, unit: "mL/h" });
    expectSimpleQuantityOperator(entry.rateQuantity, rateOp);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const numeric = () => calculateTotalUnits({ dosage: parsed, durationValue: 1,
      durationUnit: "d", from: "2026-11-01T00:00:00Z", orderedAt: "2026-11-01T00:00:00Z", timeZone: "UTC" });
    if (doseOp === ">=") expect(numeric).toThrow(/lower bound/);
    else expect(numeric().totalUnits).toBe(500);
  });

  it.each(["approximately ", "~", ">=", "≤"])("retains %s on unresolved daily amounts and divided doses without inventing a scalar", prefix => {
    const expected = prefix === ">=" ? ">=" : prefix === "≤" ? "<=" : "~";
    const incomplete = parsePublicSig(`${prefix}6 mg/kg/day`);
    expect(incomplete.meta.canonical.clauses[0].dose).toBeUndefined();
    expect(incomplete.meta.canonical.clauses[0].clinicalQuantity?.numerator.comparator).toBe(expected);
    expect(incomplete.fhir[0].doseAndRate?.[0].doseQuantity).toBeUndefined();
    const rate = incomplete.fhirNext.step[0].component[0].doseAndRate?.[0].rateQuantity;
    expect(rate).toMatchObject({ value: 6, unit: "mg/kg/d" });
    expectSimpleQuantityOperator(rate, expected);
    const divided = parsePublicSig(`${prefix}6 mg/kg/day in 3 divided doses`);
    expect(divided.meta.canonical.clauses[0].dose).toMatchObject({ value: 2, unit: "mg/kg", comparator: expected });
    const dividedQuantity = divided.fhirNext.step[0].component[0].doseAndRate?.[0].doseQuantity;
    expect(dividedQuantity).toMatchObject({ value: 2, unit: "mg/kg" });
    expectSimpleQuantityOperator(dividedQuantity, expected);
    const infusion = parsePublicSig(`Infuse ${prefix}2 mcg/kg/min`);
    expect(infusion.meta.canonical.clauses[0].dose).toBeUndefined();
    const infusionRate = infusion.fhirNext.step[0].component[0].doseAndRate?.[0].rateQuantity;
    expect(infusionRate).toMatchObject({ value: 2, unit: "ug/kg/min" });
    expectSimpleQuantityOperator(infusionRate, expected);
  });
});


describe("qualified infusion duration imported as a Ratio denominator", () => {
  it.each([["100000000055", "~"], ["100000000053", ">="], ["100000000052", "<="]] as const)(
    "retains standard EMA code %s in structured duration, R5 output and R6 display", (code, comparator) => {
      const source: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" },
        rateRatio: { numerator: { value: 500, unit: "mL" }, denominator: {
          value: 2, unit: "h", extension: [{ url: "http://ema.europa.eu/fhir/extension/comparator",
            valueCoding: { system: "http://spor.ema.europa.eu/v1/lists/100000000008", code } }]
        } }
      }] };
      const canonical = canonicalFromFhir(source);
      expect(canonical.clinicalQuantity?.administrationDuration).toEqual({ value: 2, unit: "h", comparator });
      expect(canonical.dose?.comparator).toBeUndefined();
      const saved = canonicalToFhir(canonical);
      expect(saved.doseAndRate?.[0].rateRatio?.denominator?.value).toBe(2);
      expectSimpleQuantityOperator(saved.doseAndRate?.[0].rateRatio?.denominator, comparator);
      expect(formatSig(toDosageDetails([saved]), "long", { locale: "en" }))
        .toContain(`Rate: 500 mL / ${comparator}2 h`);
    }
  );
});


describe("comparative mixed numbers and shared dimensional quantities", () => {
  it.each([
    ["Take at most two and a half tablets at bedtime", 2.5, "tab", "<="],
    ["Take approximately 2 and a quarter tablets daily", 2.25, "tab", "~"],
    ["Take >=2 and three quarters tablets daily", 2.75, "tab", ">="],
    ["Take ≤2 and one half tablets daily", 2.5, "tab", "<="],
    ["Take ~2 and 1/2 tablets daily", 2.5, "tab", "~"],
    ["Take at least one and two thirds tablets daily", 1 + 2 / 3, "tab", ">="],
    ["Dissolve at most two and a half tablets in water", 2.5, "tab", "<="],
    ["squeeze at most two and a half cm ribbon cream onto each spot", 2.5, "cm ribbon", "<="]
  ] as const)("retains the qualified mixed number in %s", (text, value, unit, comparator) => {
    const parsed = parsePublicSig(text);
    const reopened = toDosageDetails(JSON.parse(JSON.stringify(parsed.fhir)));
    for (const quantity of [parsed.fhir[0].doseAndRate?.[0].doseQuantity,
      parsed.fhirNext.step[0].component[0].doseAndRate?.[0].doseQuantity,
      reopened.step[0].component[0].doseAndRate?.[0].doseQuantity]) {
      expect(quantity?.value).toBeCloseTo(value);
      expect(quantity?.unit).toBe(unit);
      expectSimpleQuantityOperator(quantity, comparator);
    }
    expect(parsed.input).toBe(text);
  });

  it("keeps unit-bearing coordinated amounts independent of the mixed-number construction", () => {
    const parsed = parsePublicSig("Take at most two tablets and half a tablet at bedtime");
    const amounts = parsed.fhirNext.step.flatMap(step => step.component.flatMap(
      component => component.doseAndRate?.map(value => value.doseQuantity) ?? []));
    expect(amounts.map(value => value?.value)).toEqual([2, 0.5]);
    expect(amounts.map(getQuantityComparator)).toEqual(["<=", undefined]);
    expect(amounts.map(value => value?.comparator)).toEqual([undefined, undefined]);
    expect(parsePublicSig("Take two and a half tablets daily").fhirNext.step[0]
      .component[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2.5 });
  });

  it.each(["µ", "μ", "u", "mc"])("normalizes attached and separated %sg rates with identical ownership", micro => {
    for (const [prefix, comparator] of [["~", "~"], [">=", ">="], ["≤", "<="]] as const) {
      for (const suffix of ["/kg/min", "/hr"]) {
        const joined = parsePublicSig(`Infuse ${prefix}0.1${micro}g${suffix}`);
        const separated = parsePublicSig(`Infuse ${prefix}0.1 ${micro}g${suffix}`);
        const a = joined.fhirNext.step[0].component[0].doseAndRate?.[0];
        const b = separated.fhirNext.step[0].component[0].doseAndRate?.[0];
        expect(a).toEqual(b);
        expect(a?.rateQuantity).toMatchObject({ value: 0.1,
          unit: suffix === "/hr" ? "ug/h" : "ug/kg/min" });
        expectSimpleQuantityOperator(a?.rateQuantity, comparator);
        expect(a?.doseQuantity).toBeUndefined();
        expect(getEmaQuantityComparator(joined.fhir[0].doseAndRate?.[0].rateQuantity)).toBe(comparator);
      }
    }
  });

  it("retains the daily-total qualifier through later feature merges without dividing twice", () => {
    const context = { normalizeSiteText: (text: string) => text,
      isCompatibleRouteRefinement: () => true };
    for (const comparator of ["~", "<=", ">="] as const) {
      const combined = unifySynsem({ head: { dose: { value: 30, unit: "mg",
        comparator, divisionCount: 2 } }, valence: {}, cont: {} },
      { head: { schedule: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
        valence: {}, cont: {} }, context)!;
      expect(combined.head.dose?.clinicalQuantity?.numerator).toMatchObject({ value: 30, comparator });
      expect(combined.head.dose?.clinicalQuantity?.projectedDose).toMatchObject({ value: 15, comparator });
      const mergedAgain = unifySynsem(combined, { head: { dose: { divisionCount: 2 } },
        valence: {}, cont: {} }, context)!;
      expect(mergedAgain.head.dose?.value).toBe(15);
      expect(mergedAgain.head.dose?.clinicalQuantity?.numerator).toMatchObject({ value: 30, comparator });
      expect(mergedAgain.head.dose?.clinicalQuantity?.projectedDose).toMatchObject({ value: 15, comparator });
    }
    for (const text of ["approximately 30 mg daily in 2 divided doses",
      "approximately 30 mg daily in 2 divided doses PO",
      "approximately 30 mg daily in 2 divided doses with food"]) {
      const parsed = parsePublicSig(text);
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.numerator)
        .toMatchObject({ value: 30, comparator: "~" });
      const dividedQuantity = parsed.fhirNext.step[0].component[0].doseAndRate?.[0].doseQuantity;
      expect(dividedQuantity).toMatchObject({ value: 15 });
      expectSimpleQuantityOperator(dividedQuantity, "~");
      expect(calculateTotalUnits({ dosage: parsed, from: "2026-11-02T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(30);
    }
  });
});

describe("fractional million and attached dimensional rate families", () => {
  it.each([
    ["approximately two and a half million units PO daily", 2500000, "U", "~"],
    ["two and a half million units PO daily", 2500000, "U", undefined],
    ["~2 and a half million units", 2500000, "U", "~"],
    [">=2 and three quarters million IU once", 2750000, "IU", ">="],
    ["approximately two and a half tablets", 2.5, "tab", "~"],
    ["Take two and a half tablets daily", 2.5, "tab", undefined]
  ] as const)("does not lose magnitude or comparator in %s",
    (input, value, unit, comparator) => {
      const parsed = parsePublicSig(input);
      const dose = parsed.fhirNext.step[0].component[0].doseAndRate?.[0].doseQuantity;
      expect(dose).toMatchObject({ value, unit });
      expectSimpleQuantityOperator(dose, comparator);
      const r5 = parsed.fhir[0].doseAndRate?.[0].doseQuantity;
      expect(r5?.value).toBe(value);
      expect(getEmaQuantityComparator(r5)).toBe(comparator);
      const reopened = toDosageDetails(JSON.parse(JSON.stringify(parsed.fhir)));
      const savedDose = reopened.step[0].component[0].doseAndRate?.[0].doseQuantity;
      expect(savedDose?.value).toBe(value);
      expectSimpleQuantityOperator(savedDose, comparator);
      expect(parsed.input).toBe(input);
    }
  );

  it.each([
    ["~", "~"], [">=", ">="], ["≤", "<="]
  ] as const)("joins attached and separated mass/time denominators without losing %s", (symbol, comparator) => {
    for (const micro of ["µ", "μ", "u", "mc"]) {
      const joined = parsePublicSig(`Infuse ${symbol}0.1${micro}g/kg per min`);
      const separated = parsePublicSig(`Infuse ${symbol}0.1 ${micro}g/kg per min`);
      const compact = parsePublicSig(`Infuse ${symbol}0.1${micro}g/kg/min`);
      const doses = [joined, separated, compact].map(result =>
        result.fhirNext.step[0].component[0].doseAndRate?.[0]);
      for (const dose of doses) {
        expect(dose?.rateQuantity).toMatchObject({
          value: 0.1, unit: "ug/kg/min"
        });
        expectSimpleQuantityOperator(dose?.rateQuantity, comparator);
        expect(dose?.doseQuantity).toBeUndefined();
      }
      expect(doses[0]).toEqual(doses[1]);
      expect(doses[0]).toEqual(doses[2]);
      expect(getEmaQuantityComparator(joined.fhir[0].doseAndRate?.[0].rateQuantity))
        .toBe(comparator);
    }
  });

  it.each([
    ["Infuse approximately 0.1mcg/kg per minute", "~"],
    ["Infuse approximately 0.1µg/kg per minute", "~"],
    ["Infuse ~0.1mcg/kg per minute", "~"],
    ["Infuse 0.1mcg/kg per minute", undefined],
    ["Infuse 0.1mcg/kg/min", undefined],
    ["Infuse ~0.1 mcg/kg per minute", "~"]
  ] as const)("shares the compact and separated per-minute grammar for %s", (text, comparator) => {
    const parsed = parsePublicSig(text);
    const dose = parsed.fhirNext.step[0].component[0].doseAndRate?.[0];
    expect(dose?.doseQuantity).toBeUndefined();
    expect(dose?.rateQuantity).toMatchObject({ value: 0.1, unit: "ug/kg/min" });
    expectSimpleQuantityOperator(dose?.rateQuantity, comparator);
    expect(getEmaQuantityComparator(parsed.fhir[0].doseAndRate?.[0].rateQuantity)).toBe(comparator);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.input).toBe(text);
  });

  it("does not invent a per-minute rate when only a per-kilogram dose was authored", () => {
    const amount = parsePublicSig("Inject approximately 0.1 µg/kg once");
    const dose = amount.fhirNext.step[0].component[0].doseAndRate?.[0];
    expect(dose?.doseQuantity).toMatchObject({
      value: 0.1, unit: "ug/kg"
    });
    expectSimpleQuantityOperator(dose?.doseQuantity, "~");
    expect(dose?.rateQuantity).toBeUndefined();
  });
});


describe("compact million multiplier stays distinct from an attached medication unit", () => {
  it.each([
    ["Inject .5m units, at most 1 million units daily", 500000, 1000000],
    ["Inject 2m units, at most 3 million units daily", 2000000, 3000000]
  ] as const)("retains the complete preceding amount before a daily cap: %s", (source, dose, maximum) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: dose, unit: "U" });
      expect(getQuantityComparator(member.amounts?.[0].quantity)).toBeUndefined();
      expect(member.limits).toEqual(expect.arrayContaining([
        expect.objectContaining({ scope: "period", amount: expect.objectContaining({ value: maximum, unit: "U" }),
          period: expect.objectContaining({ value: 1, unit: "d" }) })
      ]));
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.maxDosePerPeriod).toMatchObject([{ numerator: { value: maximum, unit: "U" }, denominator: { value: 1, unit: "d" } }]);
      expect(row.timing?.repeat?.frequency).toBeUndefined();
    }
  });
  it.each([
    ["approximately 2.4M IU IM once", 2400000, "~"],
    ["~2.4M IU IM once", 2400000, "~"],
    [">=2.4m IU IM once", 2400000, ">="],
    ["≤2.4M IU IM once", 2400000, "<="],
    ["2.4M IU IM once", 2400000, undefined],
    ["approximately 2.4 million IU IM once", 2400000, "~"]
  ] as const)("keeps the authored numeric million and comparator for %s",
    (text, value, comparator) => {
      const parsed = parsePublicSig(text);
      const dose = parsed.fhirNext.step[0].component[0].doseAndRate?.[0].doseQuantity;
      expect(dose).toMatchObject({ value, unit: "IU" });
      expectSimpleQuantityOperator(dose, comparator);
      const r5 = parsed.fhir[0].doseAndRate?.[0].doseQuantity;
      expect(r5).toMatchObject({ value, unit: "IU" });
      expect(getEmaQuantityComparator(r5)).toBe(comparator);
      const reopened = toDosageDetails(toFhirR5Dosages(parsed.fhirNext)).step[0]
        .component[0].doseAndRate?.[0].doseQuantity;
      expect(reopened).toMatchObject({ value, unit: "IU" });
      expectSimpleQuantityOperator(reopened, comparator);
      expect(parsed.input).toBe(text);
    });
});

describe("adversarial compact infusion carriers and leading-decimal rates", () => {
  it.each([
    ["Infuse 20mg in 500mL over 4 hours", false, false, undefined],
    ["Infuse 20 mg in 500 mL over 4 hours", false, false, undefined],
    ["Infuse 20mg in approximately 500mL over 4 hours", true, false, undefined],
    ["Infuse approximately 20mg in 500mL over 4 hours", false, true, undefined],
    ["Infuse 20mg in 500mL normal saline over 4 hours", false, false, "normal saline"]
  ] as const)("keeps independently authored active and attached carrier amounts: %s",
    (input, approximateCarrier, approximateDrug, carrierMaterial) => {
      const parsed = parsePublicSig(input);
      const amount = parsed.fhirNext.step[0].component[0].doseAndRate![0];
      expect(amount.doseQuantity).toMatchObject({ value: 20, unit: "mg" });
      expectSimpleQuantityOperator(amount.doseQuantity, approximateDrug ? "~" : undefined);
      expect(amount.rateRatio?.numerator).toMatchObject({ value: 500, unit: "mL" });
      expect(amount.rateRatio?.numerator?.comparator).toBe(approximateCarrier ? "~" : undefined);
      expect(amount.rateRatio?.denominator).toMatchObject({ value: 4, unit: "h" });
      if (carrierMaterial) expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.carrierMaterial?.text)
        .toBe(carrierMaterial);
      const recovered = toDosageDetails(JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))));
      expect(recovered.step[0].component[0].doseAndRate?.[0].doseQuantity?.value).toBe(20);
      expect(recovered.step[0].component[0].doseAndRate?.[0].rateRatio?.numerator?.value).toBe(500);
      const reopened = recovered.step[0].component[0].doseAndRate?.[0];
      expectSimpleQuantityOperator(reopened?.doseQuantity, approximateDrug ? "~" : undefined);
      expect(reopened?.rateRatio?.numerator?.comparator).toBe(approximateCarrier ? "~" : undefined);
      expect(reopened?.rateRatio?.denominator).toMatchObject({ value: 4, unit: "h" });
      expect(getQuantityComparator(reopened?.rateRatio?.denominator)).toBeUndefined();
      expect(parsed.input).toBe(input);
    }
  );

  it.each([
    ["Infuse .1mcg/kg/min", undefined],
    ["Infuse ~.1mcg/kg/min", "~"],
    ["Infuse ≈.1mcg/kg/min", "~"],
    ["Infuse >=.1mcg/kg/min", ">="],
    ["Infuse <=.1mcg/kg/min", "<="],
    ["Infuse approximately .1mcg/kg/min", "~"],
    ["Infuse .1mcg/kg per min", undefined],
    ["Infuse .1mcg/kg/min.", undefined]
  ] as const)("preserves a leading decimal and a source comparator in %s",
    (input, comparator) => {
      const parsed = parsePublicSig(input);
      const rate = parsed.fhirNext.step[0].component[0].doseAndRate?.[0].rateQuantity;
      expect(rate).toMatchObject({ value: 0.1, unit: "ug/kg/min" });
      expectSimpleQuantityOperator(rate, comparator);
      expect(parsed.fhirNext.step[0].component[0].doseAndRate?.[0].doseQuantity).toBeUndefined();
      expect(getEmaQuantityComparator(parsed.fhir[0].doseAndRate?.[0].rateQuantity))
        .toBe(comparator);
      expect(parsed.input).toBe(input);
    }
  );
});


describe("November 16 qualified glued tablet fractions", () => {
  it.each([
    ["≤1/2 tablet", 0.5, "<="],
    [">=3/4 tab", 0.75, ">="],
    ["~1/2 tab", 0.5, "~"],
    ["≤0.5 tablet", 0.5, "<="],
    ["≤ 1/2 tablet", 0.5, "<="]
  ] as const)("%s retains its comparator and clinical numeric dose", (sig, value, comparator) => {
    const parsed = parsePublicSig(sig, { context: { dosageForm: "tablet" } });
    const dose = parsed.meta.canonical.clauses[0]?.dose;
    expect(dose?.value).toBe(value);
    expect(dose?.comparator).toBe(comparator);
    expect(parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity?.value).toBe(value);
  });
  it.each(["≤1/0 tablet", "≥2/0 tablet"])("retains an invalid fraction without inventing a numeric dose: %s", sig => {
    const parsed = parsePublicSig(sig, { context: { dosageForm: "tablet" } });
    for (const value of [parsed.meta.canonical.clauses[0]?.dose?.value,
      parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity?.value]) {
      expect(value).toBeUndefined();
    }
    for (const input of [parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))])
      expect(formatSig(input, "long", { locale: "en", realizationMode: "roundtrip" })).toContain(sig);
  });
});


describe("November 17 review: comparator-headed million quantity", () => {
  it.each([
    ["approximately 2.4M IU IM once", "~"],
    ["about 2.4m IU IM once", "~"],
    ["≤2.4m IU IM once", "<="],
  ] as const)(
    "preserves qualified million scaling in %s",
    (source, comparator) => {
      const parsed = parsePublicSig(source);
      const quantity = parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity;
      expect(quantity).toMatchObject({ value: 2400000, unit: "IU" });
      expect(getQuantityComparator(quantity)).toBe(comparator);
      expect(parsed.meta.canonical.clauses[0].dose)
        .toMatchObject({ value: 2400000, unit: "IU", comparator });
    }
  );
});


describe("rate and timestamp interchange family", () => {
  const parseSig = parsePublicSig;
describe("rate heads shared with inclusive quantity comparators", () => {
  it.each([
    ["at most", "<="], ["at least", ">="],
    ["at approximately", "~"], ["at no more than", "<="],
    ["at", undefined], ["@", undefined],
  ] as const)("preserves the dimensional rate licensed by '%s'", (lead, comparator) => {
    for (const unit of ["mL/hr", "mL / hr", "mL per hour"]) {
      const input = `IV ${lead} 100 ${unit}`;
      const parsed = parseSig(input);
      const dose = parsed.fhirNext.step[0].component[0].doseAndRate![0];
      expect(dose.rateQuantity, input).toMatchObject({ value: 100, unit: "mL/h" });
      expect(getQuantityComparator(dose.rateQuantity), input).toBe(comparator);
      expect(dose.rateQuantity).not.toHaveProperty("comparator");
      for (const step of parsed.fhirNext.step ?? []) for (const component of step.component)
        for (const entry of component.doseAndRate ?? []) expect(entry.doseQuantity, input).toBeUndefined();
      expect(parsed.input).toBe(input);
      expect(parsed.meta.leftoverText, input).toBeUndefined();
      const reopened = toDosageDetails(JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))));
      const recovered = reopened.step[0].component[0].doseAndRate![0];
      expect(recovered.rateQuantity, input).toEqual(dose.rateQuantity);
      for (const step of reopened.step ?? []) for (const component of step.component)
        for (const entry of component.doseAndRate ?? []) expect(entry.doseQuantity, input).toBeUndefined();
    }
  });

  it.each([
    ["IV at most 0.5mg/min", "<="],
    ["IV at least 0.5 mg / min", ">="],
    ["Infuse at most 0.5 mg per minute", "<="],
  ] as const)("keeps amount and per-time units together in %s", (input, comparator) => {
    const dose = parseSig(input).fhirNext.step[0].component[0].doseAndRate![0];
    expect(dose.rateQuantity).toMatchObject({ value: 0.5, unit: "mg/min" });
    expect(getQuantityComparator(dose.rateQuantity)).toBe(comparator);
    expect(dose.doseQuantity).toBeUndefined();
  });

  it.each([
    ["IV, 100 mL/hr", undefined],
    ["IV, approximately 100 mL/hr", "~"],
    ["IV, at most 100 mL/hr", "<="],
    ["approximately 100 mL/hr, IV", "~"],
  ] as const)("retains a route-licensed rate through one comma: %s", (source, comparator) => {
    const parsed = parseSig(source);
    const component = parsed.fhirNext.step![0].component[0];
    expect(component.route?.coding?.[0].code).toBe("47625008");
    expect(component.doseAndRate?.[0].rateQuantity).toMatchObject({ value: 100, unit: "mL/h" });
    expect(getQuantityComparator(component.doseAndRate?.[0].rateQuantity)).toBe(comparator);
    expect(component.doseAndRate?.[0].doseQuantity).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].additionalInstructions).toBeUndefined();
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.input).toBe(source);
  });

  it("keeps two explicit administrations separate across a numeric-headed comma", () => {
    const parsed = parseSig("Give 5 mg IV in the morning, 10 mg IV at night");
    const components = parsed.fhirNext.step![0].component;
    expect(components).toHaveLength(2);
    expect(components[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 5, unit: "mg" });
    expect(components[0].timing?.repeat?.when).toEqual(["MORN"]);
    expect(components[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 10, unit: "mg" });
    expect(components[1].timing?.repeat?.when).toEqual(["NIGHT"]);
  });

  it("retains scalar comparators and requires a rate head for unmarked rates", () => {
    const scalar = parseSig("Take at most 2 tablets daily").fhirNext.step[0].component[0].doseAndRate![0];
    expect(scalar.doseQuantity).toMatchObject({ value: 2, unit: "tab" });
    expect(getQuantityComparator(scalar.doseQuantity)).toBe("<=");
    expect(scalar.rateQuantity).toBeUndefined();
    const unmarked = parseSig("100 mL/hr");
    expect(unmarked.fhirNext.step).toHaveLength(1);
    expect(unmarked.fhirNext.step![0].component).toHaveLength(1);
    const retained = unmarked.fhirNext.step![0].component[0];
    expect(retained.text).toBe("100 mL/hr");
    expect(unmarked.fhirNext.renderedInstruction).toBe("100 mL/hr");
    for (const entry of retained.doseAndRate ?? []) {
      for (const choice of ["doseQuantity", "doseRange", "rateQuantity", "rateRange", "rateRatio"] as const)
        expect(entry[choice]).toBeUndefined();
    }
    expect(unmarked.input).toBe("100 mL/hr");
    const qualifiedTablet = parseSig("at most 2 tablets daily").fhirNext.step[0].component[0].doseAndRate![0];
    expect(qualifiedTablet.doseQuantity).toMatchObject({ value: 2, unit: "tab" });
    expect(getQuantityComparator(qualifiedTablet.doseQuantity)).toBe("<=");
    expect(qualifiedTablet.rateQuantity).toBeUndefined();
  });
});

describe("execution timestamps retain the accepted instant", () => {
  it.each([
    ["2026-11-02T12:00:00.500Z", "UTC", "2026-11-02T12:00:00.500+00:00"],
    ["2026-11-02T12:00:00.001Z", "Asia/Bangkok", "2026-11-02T19:00:00.001+07:00"],
    ["2026-11-02T12:00:00.050Z", "Asia/Kathmandu", "2026-11-02T17:45:00.050+05:45"],
    ["2026-11-01T05:59:59.999Z", "America/New_York", "2026-11-01T01:59:59.999-04:00"],
    ["2026-11-01T06:00:00.001Z", "America/New_York", "2026-11-01T01:00:00.001-05:00"],
  ])("preserves explicit event %s in %s", (instant, timeZone, expected) => {
    const dosage: FhirDosage = {
      timing: { event: [instant] },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    };
    const due = nextDueDoses(dosage, { from: instant, orderedAt: instant, timeZone, limit: 1 });
    expect(due).toEqual([expected]);
    expect(Date.parse(due[0])).toBe(Date.parse(instant));
  });

  it("keeps whole-second output stable and formats pre-epoch fractions correctly", () => {
    expect(formatZonedIso(new Date("2026-11-02T12:00:00Z"), "UTC"))
      .toBe("2026-11-02T12:00:00+00:00");
    expect(formatZonedIso(new Date("1969-12-31T23:59:59.500Z"), "UTC"))
      .toBe("1969-12-31T23:59:59.500+00:00");
  });
});

});


describe("round 27: numeric constituents own dimensional continuations", () => {
  it.each(["1 and a half", "one and a half", "1.5"])("keeps the entire %s mL/h rate", number => {
    const parsed = parsePublicSig(`Infuse ${number} mL per hour`);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose?.value).toBeUndefined();
    expect(clause.clinicalQuantity?.numerator).toMatchObject({ value: 1.5, unit: "mL" });
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(row.doseAndRate).toHaveLength(1);
      expect(row.doseAndRate![0].rateQuantity).toMatchObject({ value: 1.5, code: "mL/h" });
      expect(row.doseAndRate![0].doseQuantity).toBeUndefined();
    }
  });
  it.each(["about", "approximately", "at most"])("retains %s duration independently of the active and carrier amounts", qualifier => {
    const parsed = parsePublicSig(`Infuse 20 mg in 500 mL normal saline over ${qualifier} 2 hours`);
    const comparator = qualifier === "at most" ? "<=" : "~";
    const q = parsed.meta.canonical.clauses[0].clinicalQuantity;
    expect(q?.projectedDose).toMatchObject({ value: 20, unit: "mg" });
    expect(q?.projectedDose?.comparator).toBeUndefined();
    expect(q?.rateNumerator).toMatchObject({ value: 500, unit: "mL" });
    expect(q?.rateNumerator?.comparator).toBeUndefined();
    expect(q?.denominators).toEqual([{ value: 2, unit: "h", dimension: "time", comparator }]);
    expect(q?.administrationDuration).toMatchObject({ value: 2, unit: "h", comparator });
    expect(q?.carrierMaterial?.text).toBe("normal saline");
    const entry = parsed.fhirNext.step[0].component[0].doseAndRate![0];
    expect(entry.doseQuantity).toMatchObject({ value: 20, code: "mg" });
    expect(entry.rateRatio?.numerator).toMatchObject({ value: 500, code: "mL" });
    expect(entry.rateRatio?.denominator).toMatchObject({ value: 2, code: "h" });
    expect(getQuantityComparator(entry.rateRatio?.denominator)).toBe(comparator);
  });
});


describe("round 28: qualified infusion durations keep their clinical operator", () => {
  it.each([
    ["Infuse 500 mL over at most 2 hours", "<="],
    ["Infuse 500 mL IV over at most 2 hours", "<="],
    ["Infuse 500 mL over at least 2 hours", ">="],
    ["Infuse 20 mg in 500 mL saline over at most 2 hours", "<="],
    ["Infuse 20 mg in 500 mL saline over at least 2 hours", ">="],
    ["Infuse 500 mL over 2 hours", undefined],
    ["Infuse 20 mg in 500 mL saline over 2 hours", undefined]
  ] as const)("preserves the duration in %s", (source, comparator) => {
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.clinicalQuantity?.administrationDuration).toMatchObject({
      value: 2, unit: "h", ...(comparator ? { comparator } : {})
    });
    expect(clause.schedule?.administrationDurationComparator).toBe(comparator);
    expect(parsed.meta.canonical.course!.stages[0].administrations[0]
      .schedule?.recurrence?.occurrenceDurationComparator).toBe(comparator);
    for (const input of [parsed.fhirNext, toDosageDetails(toFhirR5Dosages(parsed.fhirNext))]) {
      const component = input.step![0].component[0];
      expect(component.doseAndRate![0].rateRatio!.denominator)
        .toMatchObject({ value: 2, code: "h" });
      expect(getQuantityComparator(component.doseAndRate![0].rateRatio!.denominator)).toBe(comparator);
      expect(component.timing?.repeat?.duration).toBe(comparator ? undefined : 2);
      expect(nextDueDoses(input, { orderedAt: "2026-11-21T08:00:00Z",
        from: "2026-11-21T08:00:00Z", timeZone: "UTC", limit: 1 }))
        .toEqual(["2026-11-21T08:00:00+00:00"]);
    }
    for (const row of toFhirR5Dosages(parsed.fhirNext)) {
      expect(canonicalFromFhir(row).schedule?.administrationDurationComparator).toBe(comparator);
      expect(row.timing?.repeat?.duration).toBe(comparator ? undefined : 2);
    }
    expect(parsed.meta.canonical.course?.instruction).toBe(source);
  });
});

describe("round30 qualified scalar infusion duration", () => {
  it.each([
    ["approximately", "~"], ["at most", "<="], ["at least", ">="]
  ])("keeps %s duration separate from the one-hour rate denominator", (qualifier, comparator) => {
    const parsed = parsePublicSig("Infuse at 100 mL/h for " + qualifier + " 2 hours");
    const quantity = parsed.meta.canonical.clauses[0].clinicalQuantity!;
    expect(quantity.administrationDuration).toEqual({ value: 2, unit: "h", comparator });
    expect(quantity.denominators).toEqual([{ value: 1, unit: "h", dimension: "time" }]);
    const inputs = [parsed.fhir, parsed.fhirNext, toDosageDetails(parsed.fhir), toFhirR5Dosages(parsed.fhirNext)];
    for (const input of inputs) {
      const before = JSON.stringify(input);
      const imported = JSON.parse(before);
      const recurrence = importCanonicalCourse(imported).stages[0].administrations[0].schedule!.recurrence!;
      expect(recurrence).toMatchObject({
        occurrenceDuration: 2, occurrenceDurationUnit: "h", occurrenceDurationComparator: comparator
      });
      expect(recurrence.courseLength).toBeUndefined();
      expect(JSON.stringify(imported)).toBe(before);
    }
    expect(parsed.fhir[0].doseAndRate![0].rateQuantity).toMatchObject({ value: 100, unit: "mL/h" });
    expect(getQuantityComparator(parsed.fhir[0].doseAndRate![0].rateQuantity!)).toBeUndefined();
  });
});

describe("round30 carrier duration keeps one wire owner", () => {
  it.each([
    "Infuse 500 mL over approximately 2 hours",
    "Infuse 1 g in 500 mL saline over approximately 2 hours"
  ])("keeps the carrier denominator authoritative after editing %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.fhir, toFhirR5Dosages(parsed.fhirNext)]) {
      const row = JSON.parse(JSON.stringify(input[0]));
      expect(row.timing?.repeat?.extension?.some((extension: { url: string }) =>
        extension.url === "urn:ezmedicationinput:StructureDefinition:timing-administration-duration")).not.toBe(true);
      row.doseAndRate[0].rateRatio.denominator.value = 3;
      const recurrence = importCanonicalCourse([row]).stages[0].administrations[0].schedule!.recurrence!;
      expect(recurrence).toMatchObject({
        occurrenceDuration: 3, occurrenceDurationUnit: "h", occurrenceDurationComparator: "~"
      });
      expect(canonicalFromFhir(row).schedule).toMatchObject({
        administrationDuration: 3, administrationDurationUnit: "h", administrationDurationComparator: "~"
      });
    }
  });
});

describe("round30 qualified duration unit ownership", () => {
  it("uses the qualified Quantity unit until a live exact duration supplies the duration owner", () => {
    const parsed = parsePublicSig("Infuse at 100 mL/h for approximately 2 hours");
    const row = JSON.parse(JSON.stringify(parsed.fhir[0])) as FhirDosage;
    const repeat = row.timing!.repeat!;
    const quantity = repeat.extension!.find(item =>
      item.url === "urn:ezmedicationinput:StructureDefinition:timing-administration-duration")!.valueQuantity!;
    repeat.durationUnit = FhirPeriodUnit.Hour;
    quantity.value = 3;
    quantity.code = "min";
    quantity.unit = "minutes";
    const before = JSON.stringify(row);
    for (const input of [[row], toDosageDetails([row])]) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!;
      expect(recurrence).toMatchObject({
        occurrenceDuration: 3, occurrenceDurationUnit: "min", occurrenceDurationComparator: "~"
      });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("approximately 3 minutes");
    }
    expect(canonicalFromFhir(row).schedule).toMatchObject({
      administrationDuration: 3, administrationDurationUnit: "min", administrationDurationComparator: "~"
    });
    expect(parserStateFromFhir(row).primaryClause.schedule).toMatchObject({
      administrationDuration: 3, administrationDurationUnit: "min", administrationDurationComparator: "~"
    });
    expect(JSON.stringify(row)).toBe(before);
    const exactRow = { ...row, timing: { ...row.timing, repeat: { ...repeat, duration: 4 } } };
    expect(importCanonicalCourse([exactRow]).stages[0].administrations[0].schedule!.recurrence)
      .toMatchObject({ occurrenceDuration: 4, occurrenceDurationUnit: "h", occurrenceDurationComparator: undefined });
  });
});

describe("round31 independent and compact infusion durations", () => {
  it.each(["self", "carrier"] as const)("keeps a distinct duration beside the %s carrier rate denominator", kind => {
    const row: FhirDosage = JSON.parse(JSON.stringify(parsePublicSig(kind === "self"
      ? "Infuse 120 mL over approximately 2 hours"
      : "Infuse 20 mg in 120 mL saline over approximately 2 hours").fhir[0]));
    (row.timing ??= {}).repeat ??= {};
    row.timing.repeat!.extension = [{
      url: "urn:ezmedicationinput:StructureDefinition:timing-administration-duration",
      valueQuantity: { value: 3, code: "h", unit: "hours", system: "http://unitsofmeasure.org", comparator: ">=" }
    }];
    const before = JSON.stringify(row);
    const clause = canonicalFromFhir(row);
    expect(clause.schedule).toMatchObject({
      administrationDuration: 3, administrationDurationUnit: "h", administrationDurationComparator: ">="
    });
    for (const input of [[row], [canonicalToFhir(clause)], toDosageDetails([row]),
      toDosageDetails([canonicalToFhir(clause)])]) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].schedule!.recurrence).toMatchObject({
        occurrenceDuration: 3, occurrenceDurationUnit: "h", occurrenceDurationComparator: ">="
      });
      const projected = toFhirR5Dosages(input)[0];
      const denominator = projected.doseAndRate![0].rateRatio!.denominator!;
      expect(denominator).toMatchObject({ value: 2, code: "h" });
      expect(getQuantityComparator(denominator)).toBe("~");
      expect(canonicalFromFhir(projected).schedule).toMatchObject({
        administrationDuration: 3, administrationDurationUnit: "h", administrationDurationComparator: ">="
      });
    }
    expect(JSON.stringify(row)).toBe(before);
  });

  it.each([
    ["Infuse at 100 mL/hr for ~2h", "~", 2, "h"],
    ["Infuse at 100 mL/hr for ≤2h", "<=", 2, "h"],
    ["Infuse at 100 mL/hr for ≥30min", ">=", 30, "min"],
    ["Infuse at 100 mL/hr for 2h", undefined, 2, "h"],
    ["Infuse at 2 mcg/kg/min for ~2h", "~", 2, "h"]
  ] as const)("retains the trailing joined duration in %s", (source, comparator, value, unit) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity!.administrationDuration)
      .toEqual({ value, unit, ...(comparator ? { comparator } : {}) });
    for (const input of [parsed.fhir, parsed.fhirNext]) {
      const before = JSON.stringify(input);
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!;
      expect(recurrence).toMatchObject({ occurrenceDuration: value, occurrenceDurationUnit: unit });
      expect(recurrence.occurrenceDurationComparator).toBe(comparator);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("round32 complete numeric daughters in dimensional quantities", () => {
  it.each(["Infuse 500 mL over about half an hour", "Infuse 20 mg in 500 mL saline over about half an hour",
    "Infuse 500 mL over about 0.5 hours"])("keeps qualified fraction articles inside %s", source => {
    const parsed = parsePublicSig(source);
    const quantity = parsed.meta.canonical.clauses[0].clinicalQuantity!;
    expect(quantity.denominators).toContainEqual({ value: 0.5, unit: "h", dimension: "time", comparator: "~" });
    expect(quantity.administrationDuration).toEqual({ value: 0.5, unit: "h", comparator: "~" });
    for (const input of [parsed.fhir, parsed.fhirNext]) {
      const administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.amounts![0].rateRatio!.denominator).toMatchObject({ value: 0.5, unit: "h", comparator: "~" });
      expect(administration.schedule!.recurrence).toMatchObject({
        occurrenceDuration: 0.5, occurrenceDurationUnit: "h", occurrenceDurationComparator: "~"
      });
    }
  });

  it.each(["IV @100 mL/hr", "IV @ 100 mL/hr", "IV @.5 mL/hr", "IV @ .5 mL/hr"])(
    "recognizes the exact attached or separate rate marker in %s", source => {
      const parsed = parsePublicSig(source);
      const value = source.includes(".5") ? 0.5 : 100;
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        representation: "rate-quantity", numerator: { value, unit: "mL" },
        denominators: [{ value: 1, unit: "h" }]
      });
      for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
        expect(row.doseAndRate![0].rateQuantity).toMatchObject({ value, unit: "mL/h" });
        expect(row.route!.coding!.some(coding => coding.code === "47625008")).toBe(true);
        for (const amount of row.doseAndRate ?? []) {
          expect(amount.doseQuantity).toBeUndefined();
          expect(amount.doseRange).toBeUndefined();
          expect("doseExpression" in amount && amount.doseExpression).toBeFalsy();
        }
      }
    });

  it.each([[".5M", 500000], ["2M", 2000000], ["0.5 million", 500000]] as const)(
    "keeps the million multiplier in the numeric head: %s", (amount, value) => {
      const parsed = parsePublicSig("Infuse " + amount + " IU per hour");
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        representation: "rate-quantity", numerator: { value, unit: "[iU]" },
        denominators: [{ value: 1, unit: "h" }]
      });
      for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
        expect(row.doseAndRate![0].rateQuantity).toMatchObject({ value, unit: "[iU]/h" });
        for (const amount of row.doseAndRate ?? []) {
          expect(amount.doseQuantity).toBeUndefined();
          expect(amount.doseRange).toBeUndefined();
          expect("doseExpression" in amount && amount.doseExpression).toBeFalsy();
        }
      }
    });

  it("keeps an attached clock temporal and a compact million scalar dose outside the rate construction", () => {
    const clock = parsePublicSig("Take 1 tablet @09:00");
    expect(clock.meta.canonical.clauses[0].schedule?.timeOfDay).toEqual(["09:00:00"]);
    expect(clock.meta.canonical.clauses[0].clinicalQuantity).toBeUndefined();
    const scalar = parsePublicSig(".5M IU IM once");
    expect(scalar.meta.canonical.clauses[0].dose).toMatchObject({ value: 500000, unit: "IU" });
    expect(scalar.meta.canonical.clauses[0].clinicalQuantity).toBeUndefined();
    expect(scalar.fhir[0].doseAndRate![0].rateQuantity).toBeUndefined();
  });
});

describe("round33 exact fractional duration and rate ownership", () => {
  it.each([
    ["Infuse 100 mL over half an hour", 0.5, "h", undefined],
    ["Infuse 100 mL over half hour", 0.5, "h", undefined],
    ["Infuse 20 mg in 100 mL saline over half an hour", 0.5, "h", undefined],
    ["Infuse 100 mL over about half an hour", 0.5, "h", "~"],
    ["Infuse 100 mL over 30 minutes", 30, "min", undefined],
  ] as const)("preserves the complete elapsed duration in %s", (source, value, unit, comparator) => {
    const parsed = parsePublicSig(source);
    const quantity = parsed.meta.canonical.clauses[0].clinicalQuantity!;
    expect(quantity?.administrationDuration).toEqual({ value, unit, ...(comparator ? { comparator } : {}) });
    for (const input of [parsed.fhir, parsed.fhirNext]) {
      const a = importCanonicalCourse(input).stages[0].administrations[0];
      expect(a.amounts![0].rateRatio!.denominator).toMatchObject({ value, unit });
      expect(a.amounts![0].rateRatio!.denominator!.comparator).toBe(comparator);
      expect(a.schedule!.recurrence).toMatchObject({ occurrenceDuration: value, occurrenceDurationUnit: unit });
    }
  });

  it("keeps an oral hourly cumulative limit separate from an infusion rate", () => {
    const source = "Take 5 mL by mouth as needed, at most 10 mL per hour";
    const parsed = parsePublicSig(source);
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 5, unit: "mL" });
    expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod)
      .toEqual([{ amount: 10, unit: "mL", period: 1, periodUnit: "h" }]);
    expect(parsed.fhir[0].maxDosePerPeriod).toMatchObject([{
      numerator: { value: 10, unit: "mL" }, denominator: { value: 1, unit: "h" },
    }]);
    expect(parsed.fhirNext.step![0].component[0].safety?.doseLimit).toMatchObject([{
      scope: "period", valueQuantity: { value: 10, unit: "mL" }, period: { value: 1, unit: "h" },
    }]);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.representation).not.toBe("rate-quantity");
    for (const row of [...parsed.fhir, ...parsed.fhirNext.step.flatMap(step => step.component)])
      for (const amount of row.doseAndRate ?? []) {
        expect(amount.rateQuantity).toBeUndefined();
        expect(amount.rateRatio).toBeUndefined();
        expect(amount.rateRange).toBeUndefined();
      }
    const infusion = parsePublicSig("IV at most 100 mL/hr");
    expect(infusion.meta.canonical.clauses[0].clinicalQuantity)
      .toMatchObject({ representation: "rate-quantity", numerator: { value: 100, unit: "mL", comparator: "<=" } });
  });
});


describe("round33 adjacent oral limit attachment", () => {
  it.each([
    ["Give 100 mL per hour", undefined],
    ["Administer at most 100 mL per hour", "<="],
    ["Infuse at most 100 mL per hour", "<="]
  ] as const)(
    "keeps an independently headed rate in %s", (source, comparator) => {
      const parsed = parsePublicSig(source);
      expect(parsed.input).toBe(source);
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        representation: "rate-quantity", numerator: { value: 100, unit: "mL" },
        denominators: [{ value: 1, unit: "h", dimension: "time" }]
      });
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.numerator.comparator).toBe(comparator);
      for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0],
        JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))[0]]) {
        expect(row.doseAndRate).toHaveLength(1);
        const amount = row.doseAndRate![0];
        expect(amount.doseQuantity).toBeUndefined();
        expect(amount.doseRange).toBeUndefined();
        expect(amount.rateQuantity).toMatchObject({ value: 100, unit: "mL/h", code: "mL/h" });
        expectSimpleQuantityOperator(amount.rateQuantity, comparator);
      }
    });
  it.each(["Give", "Administer", "Take"])("keeps the oral dose before a cumulative limit after %s", head => {
    const source = head + " 5 mL orally, at most 10 mL per hour";
    const parsed = parsePublicSig(source);
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 5, unit: "mL" });
    expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod)
      .toEqual([{ amount: 10, unit: "mL", period: 1, periodUnit: "h" }]);
    expect(parsed.fhir[0].maxDosePerPeriod).toMatchObject([{
      numerator: { value: 10, unit: "mL" }, denominator: { value: 1, unit: "h" },
    }]);
    expect(parsed.fhirNext.step![0].component[0].safety?.doseLimit).toMatchObject([{
      scope: "period", valueQuantity: { value: 10, unit: "mL" }, period: { value: 1, unit: "h" },
    }]);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toBeUndefined();
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(row.doseAndRate![0].doseQuantity!.value).toBe(5);
      expect(row.doseAndRate![0].rateQuantity).toBeUndefined();
      expect(row.doseAndRate![0].rateRatio).toBeUndefined();
    }
  });
});

describe("round34 complete dimensional numeric phrases", () => {
  it.each([
    ["Give 1 million units per hour", 1000000],
    ["Give one and a half million units per hour", 1500000],
    ["Administer half a million units per hour", 500000],
    ["Give 100 units per hour", 100],
  ] as const)("keeps the whole administration rate in %s", (source, value) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", numerator: { value, unit: "[iU]" },
      denominators: [{ value: 1, unit: "h" }],
    });
    for (const input of [parsed.fhir, parsed.fhirNext]) {
      const amounts = importCanonicalCourse(input).stages[0].administrations[0].amounts!;
      expect(amounts[0].rate?.value).toBe(value);
      for (const amount of amounts) {
        expect(amount.quantity).toBeUndefined();
        expect(amount.range).toBeUndefined();
        expect(amount.expression).toBeUndefined();
      }
    }
    expect(parsed.input).toBe(source);
  });

  it.each([
    ["Infuse 100 mL over one and a half hours", 1.5, undefined],
    ["Infuse 100 mL over one and three quarters hours", 1.75, undefined],
    ["Infuse 20 mg in 100 mL saline over two and a half hours", 2.5, undefined],
    ["Infuse 100 mL over approximately one and a half hours", 1.5, "~"],
    ["Infuse 100 mL over 1.5 hours", 1.5, undefined],
  ] as const)("retains the complete duration in %s", (source, value, comparator) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.administrationDuration)
      .toEqual({ value, unit: "h", ...(comparator ? { comparator } : {}) });
    for (const input of [parsed.fhir, parsed.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].rateRatio?.numerator).toMatchObject({ value: 100, unit: "mL" });
      expect(member.amounts![0].rateRatio?.denominator).toMatchObject({ value, unit: "h" });
      expect(member.amounts![0].rateRatio?.denominator?.comparator).toBe(comparator);
    }
    expect(parsed.input).toBe(source);
  });

  it.each(["h", "hr", "hrs", "hour", "hours"])("retains an oral ten-mL maximum per %s without a rate", unit => {
    const parsed = parsePublicSig("Give 5 mL orally, at most 10 mL per " + unit);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 5, unit: "mL" });
    expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod)
      .toEqual([{ amount: 10, unit: "mL", period: 1, periodUnit: "h" }]);
    expect(parsed.fhir[0].maxDosePerPeriod).toMatchObject([{
      numerator: { value: 10, unit: "mL" }, denominator: { value: 1, unit: "h" },
    }]);
    expect(parsed.fhirNext.step![0].component[0].safety?.doseLimit).toMatchObject([{
      scope: "period", valueQuantity: { value: 10, unit: "mL" }, period: { value: 1, unit: "h" },
    }]);
    for (const input of [parsed.fhir, parsed.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.amounts![0].rate).toBeUndefined();
      expect(member.amounts![0].rateRatio).toBeUndefined();
    }
  });
});


describe("round35 quantity ownership and lexical neighbors", () => {
  it.each([
    ["2 million", 2000000, "units"],
    ["1 and a half", 1.5, "mg"],
    ["about 20", 20, "mg"],
  ])("keeps the active amount in Give %s %s with a carrier", (number, value, unit) => {
    const input = "Give " + number + " " + unit + " in 50 mL over 1 hour";
    const parsed = parsePublicSig(input);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const quantity = parsed.meta.canonical.clauses[0].clinicalQuantity;
    expect(quantity?.projectedDose).toMatchObject({ value, unit: unit === "units" ? "[iU]" : unit });
    expect(quantity?.rateNumerator).toMatchObject({ value: 50, unit: "mL" });
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity?.value).toBe(value);
      expect(row.doseAndRate?.[0].rateRatio?.numerator?.value).toBe(50);
      expect(row.doseAndRate?.[0].rateRatio?.denominator).toMatchObject({ value: 1, code: "h" });
    }
    expect(parsed.input).toBe(input);
  });

  it("licenses the entire mixed amount under a generic infusion head with for", () => {
    const parsed = parsePublicSig("Give 1 and a half mL for 1 hour");
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.projectedDose).toEqual({ value: 1.5, unit: "mL" });
    expect(parsed.fhir[0].doseAndRate?.[0].rateRatio?.denominator).toMatchObject({ value: 1, code: "h" });
    const control = parsePublicSig("Give 1 tablet, maximum 2 tablets per day");
    expect(control.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(control.fhir[0].doseAndRate?.[0].rateQuantity).toBeUndefined();
  });

  it.each(["about", "at most"])("keeps the %s qualifier on a next-day unitless dose", qualifier => {
    const input = "Take 1 tablet tonight, then " + qualifier + " 2 the next morning";
    const parsed = parsePublicSig(input);
    expect(parsed.meta.canonical.clauses[1].dose).toMatchObject({
      value: 2, unit: "tab", comparator: qualifier === "about" ? "~" : "<="
    });
    expect(getQuantityComparator(parsed.fhir[1].doseAndRate?.[0].doseQuantity))
      .toBe(qualifier === "about" ? "~" : "<=");
    expect(parsed.meta.canonical.clauses[1].schedule).toMatchObject({
      when: ["MORN"], phaseStartReference: "previous-phase-next-day", count: 1
    });
    const control = parsePublicSig("Take 1 tablet daily for about one week");
    expect(control.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    expect(control.meta.canonical.clauses[0].dose?.comparator).toBeUndefined();
  });

  it.each(["≤๑ /๒", "≤๑ / ๒", "≤๑/๒", "≤๑/ ๒", "≤1 /๒", "≤๑ /2",
    "≤1 / 2", "≤1 /2", "≤1/ 2", "≤1/2"])(
    "retains a Thai qualified fraction across spacing: %s", number => {
      const input = "กิน " + number + " เม็ด";
      const parsed = parsePublicSig(input);
      expect(parsed.meta.canonical.clauses).toHaveLength(1);
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 0.5, unit: "tab", comparator: "<=" });
      for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 0.5, unit: "tab" });
        expect(getQuantityComparator(row.doseAndRate?.[0].doseQuantity)).toBe("<=");
      }
      expect(parsed.input).toBe(input);
    });

  it.each(["", " daily", " twice daily"])(
    "retains a divided infusion's finite count or explicit daily cadence (%s)", cadence => {
    for (const preparation of ["100 mL", "20 mg in 100 mL"]) {
      const source = "Infuse " + preparation + " over 1 hour" + cadence + " in 2 divided doses";
      const parsed = parsePublicSig(source);
      const dose = preparation.startsWith("20") ? { value: 10, unit: "mg" } : { value: 50, unit: "mL" };
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        numerator: { value: 100, unit: "mL" }, dividedDoseCount: 2,
        projectedDose: dose, administrationDuration: { value: 1, unit: "h" }
      });
      for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject(dose);
        expect(row.doseAndRate?.[0].rateRatio).toMatchObject({
          numerator: { value: 50, unit: "mL" }, denominator: { value: 1, unit: "h" }
        });
        expect(row.timing?.repeat).toMatchObject({ duration: 1, durationUnit: "h" });
        if (cadence) {
          expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
          expect(row.timing?.repeat?.count).toBeUndefined();
        } else {
          expect(row.timing?.repeat?.count).toBe(2);
          expect(row.timing?.repeat?.frequency).toBeUndefined();
          expect(row.timing?.repeat?.period).toBeUndefined();
          expect(row.timing?.repeat?.periodUnit).toBeUndefined();
        }
      }
      const options = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 4 };
      for (const input of [parsed, parsed.meta.canonical.course!, parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))]) {
        if (cadence) expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: dose.value * 2, unit: dose.unit });
        else expect(nextDueDoses(input, options)).toEqual([]);
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
    }
  });

  it.each([
    ["20 mg in approximately 100 mL", undefined, "~"],
    ["approximately 20 mg in 100 mL", "~", undefined],
    ["at most 20 mg in at least 100 mL", "<=", ">="],
  ])("divides the drug amount independently of the carrier: %s", (amount, doseComparator, carrierComparator) => {
    const parsed = parsePublicSig("Infuse " + amount + " over 1 hour in 2 divided doses");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 10, unit: "mg" });
    expect(clause.dose?.comparator).toBe(doseComparator);
    expect(clause.clinicalQuantity?.projectedDose).toEqual({ value: 10, unit: "mg",
      ...(doseComparator ? { comparator: doseComparator } : {}) });
    expect(clause.clinicalQuantity?.rateNumerator).toEqual({ value: 50, unit: "mL",
      ...(carrierComparator ? { comparator: carrierComparator } : {}) });
    expect(clause.clinicalQuantity?.numerator).toMatchObject({ value: 100, unit: "mL" });
    expect(clause.clinicalQuantity?.numerator.comparator).toBe(carrierComparator);
    expect(parsed.fhirNext.renderedInstruction).toBe("Infuse " + amount + " over 1 hour in 2 divided doses");
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 10, unit: "mg" });
      expect(getQuantityComparator(row.doseAndRate?.[0].doseQuantity)).toBe(doseComparator);
      expect(row.doseAndRate?.[0].rateRatio).toMatchObject({
        numerator: { value: 50, unit: "mL" }, denominator: { value: 1, unit: "h" }
      });
      expect(getQuantityComparator(row.doseAndRate?.[0].rateRatio?.numerator)).toBe(carrierComparator);
      expect(row.timing?.repeat).toMatchObject({ count: 2, duration: 1, durationUnit: "h" });
      expect(row.timing?.repeat?.frequency).toBeUndefined();
      expect(row.timing?.repeat?.period).toBeUndefined();
    }
  });

  it.each([
    ["a half hour", 0.5, undefined], ["half an hour", 0.5, undefined],
    ["about a half hour", 0.5, "~"], ["a quarter hour", 0.25, undefined], ["2 hours", 2, undefined]
  ] as const)("reads the complete elapsed duration %s", (duration, value, comparator) => {
    const parsed = parsePublicSig("Infuse 100 mL over " + duration);
    const elapsed = parsed.meta.canonical.clauses[0].clinicalQuantity?.administrationDuration;
    expect(elapsed).toMatchObject({ value, unit: "h" });
    expect(elapsed?.comparator).toBe(comparator);
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      const denominator = row.doseAndRate?.[0].rateRatio?.denominator;
      expect(denominator).toMatchObject({ value, code: "h" });
      expect(getQuantityComparator(denominator)).toBe(comparator);
    }
  });

  it.each([["h", "h", 1], ["hr", "h", 1], ["min", "min", 1], ["day", "d", 1], ["wk", "wk", 1], ["24h", "h", 24]] as const)(
    "retains a compact maximum denominator /%s", (suffix, unit, period) => {
      const parsed = parsePublicSig("Take 5 mL every 2 hours, maximum 10 mL/" + suffix);
      expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod)
        .toEqual([{ amount: 10, unit: "mL", period, periodUnit: unit }]);
      expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 5, unit: "mL" });
      expect(parsed.fhir[0].doseAndRate?.[0].rateQuantity).toBeUndefined();
    });

  it("shows a monthly maximum beside independent permitted month days", () => {
    const row: FhirDosage = { asNeeded: true, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequencyMax: 1, period: 1, periodUnit: FhirPeriodUnit.Month,
        extension: [1, 15].map(day => ({ url: TIMING_DAY_OF_MONTH_EXTENSION_URL, valuePositiveInt: day })) } } };
    for (const input of [row, toDosageDetails([row])]) {
      const text = formatSig(input, "short", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("<=1x/1mo");
      expect(text).toContain("PRN");
      expect(text).toContain("on days 1 and 15 of each month");
    }
  });
});

describe("round36 complete quantity constituents", () => {
  it.each(["about 1 tablet", "at most 1 tablet", "≤1 tablet", "about half a tablet"])(
    "keeps the clock target for %s", amount => {
      const parsed = parsePublicSig("Take 2 tablets at 08:00 and 20:00 for 3 days, then reduce the 20:00 dose to " + amount);
      const last = parsed.fhirNext.step[1].component;
      expect(last).toHaveLength(2);
      const morning = last.find(row => row.timing?.repeat?.timeOfDay?.includes("08:00:00"))!;
      const evening = last.find(row => row.timing?.repeat?.timeOfDay?.includes("20:00:00"))!;
      expect(morning.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "tab" });
      expect(evening.doseAndRate?.[0].doseQuantity).toMatchObject({ value: amount.includes("half") ? 0.5 : 1, unit: "tab" });
      expect(getQuantityComparator(evening.doseAndRate?.[0].doseQuantity)).toBe(amount.startsWith("about") ? "~" : "<=");
    });

  it("changes only the named clock after a bounded course without inventing another bound", () => {
    const source = "Take 2 tablets at 08:00 and 20:00 for 3 days, then reduce the 20:00 dose to about half a tablet.";
    const parsed = parsePublicSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const strictR5 = toFhirR5Dosages(parsed.fhirNext);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(strictR5)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const { stages } = importCanonicalCourse(input);
      expect(stages).toHaveLength(2);
      const initialCourse = stages[0].administrations[0].schedule?.recurrence?.courseLength;
      expect(initialCourse?.value).toBe(3);
      expect(initialCourse?.unit).toMatch(/^(d|days?)$/);
      const later = stages[1].administrations;
      expect(later.map(a => [a.schedule?.recurrence?.clocks, a.amounts?.[0].quantity?.value])).toEqual([
        [["08:00:00"], 2], [["20:00:00"], 0.5]
      ]);
      expect(getQuantityComparator(later[0].amounts?.[0].quantity)).toBeUndefined();
      expect(getQuantityComparator(later[1].amounts?.[0].quantity)).toBe("~");
      expect(later[0].schedule?.recurrence?.courseLength).toBeUndefined();
      expect(later[1].schedule?.recurrence?.courseLength).toBeUndefined();
    }
  });

  it("does not use an unselected clock to replace another authored position", () => {
    const parsed = parsePublicSig("Take 2 tablets at 08:00 and 20:00 for 3 days, then reduce the 18:00 dose to about half a tablet");
    const prior = parsed.meta.canonical.course!.stages[0].administrations;
    expect(prior.flatMap(a => a.schedule?.recurrence?.clocks ?? [])).toEqual(["08:00:00", "20:00:00"]);
    expect(prior.map(a => a.amounts?.[0].quantity?.value)).toEqual([2]);
    expect(parsed.meta.leftoverText).toContain("18:00");
  });

  it.each(["via a peripheral IV", "via an intravenous line", "IV"])(
    "keeps a route determiner separate from the amount: %s", route => {
      const parsed = parsePublicSig("Give " + route + " 500 mL for 2 hours");
      const clause = parsed.meta.canonical.clauses[0];
      expect(clause.dose).toMatchObject({ value: 500, unit: "mL" });
      expect(clause.clinicalQuantity?.administrationDuration).toEqual({ value: 2, unit: "h" });
      expect(clause.route?.code).toBe("47625008");
      for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
        expect(row.route?.coding).toContainEqual(expect.objectContaining({
          system: "http://snomed.info/sct", code: "47625008",
        }));
        expect(row.doseAndRate?.[0].rateRatio).toMatchObject({
          numerator: { value: 500, code: "mL" }, denominator: { value: 2, code: "h" }
        });
      }
    });

  it.each([
    ["three quarters of an hour", 0.75, undefined],
    ["about three quarters of an hour", 0.75, "~"],
    ["five quarters of an hour", 1.25, undefined],
    ["0.75 hours", 0.75, undefined], ["2 hours", 2, undefined],
  ] as const)("keeps the drug volume separate from %s", (duration, value, comparator) => {
    const parsed = parsePublicSig("Infuse 100 mL over " + duration);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 100, unit: "mL" });
    expect(clause.clinicalQuantity?.administrationDuration).toEqual({
      value, unit: "h", ...(comparator ? { comparator } : {})
    });
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 100, unit: "mL" });
      expect(row.doseAndRate?.[0].rateRatio?.denominator).toMatchObject({ value, code: "h" });
      expect(getQuantityComparator(row.doseAndRate?.[0].rateRatio?.denominator)).toBe(comparator);
    }
  });

  it("keeps an earlier actual dose from licensing an unrelated maximum as an infusion", () => {
    const parsed = parsePublicSig("Give 5 mL every 2 hours, maximum 10 mL for 1 hour");
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 5, unit: "mL" });
    for (const row of [...parsed.fhir, ...parsed.fhirNext.step.flatMap(step => step.component)]) {
      for (const dose of row.doseAndRate ?? []) {
        expect(dose.rateRatio).toBeUndefined();
        expect(dose.rateQuantity).toBeUndefined();
        expect(dose.rateRange).toBeUndefined();
      }
    }
    const temporal = parsePublicSig("Take 1 tablet daily for about one week");
    expect(temporal.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    expect(temporal.meta.canonical.clauses[0].dose?.comparator).toBeUndefined();
  });
});


describe("round36 authored duration endpoints", () => {
  it.each([false, true])("keeps a qualified occurrence upper bound with carrier=%s", carrier => {
    const parsed = parsePublicSig(carrier ? "Infuse 100 mL over at least 1 hour" : "Apply 1 g");
    let clause = { ...parsed.meta.canonical.clauses[0], schedule: {
      ...parsed.meta.canonical.clauses[0].schedule,
      administrationDuration: 1, administrationDurationMax: 2,
      administrationDurationUnit: FhirPeriodUnit.Hour, administrationDurationComparator: ">=" as const,
    } };
    for (let save = 0; save < 3; save++) {
      const before = JSON.stringify(clause);
      const wire = canonicalToFhir(clause);
      const repeat = wire.timing!.repeat!;
      const marker = repeat.extension!.find(extension => extension.url === TIMING_ADMINISTRATION_DURATION_EXTENSION_URL)!;
      expect(marker.valueRange?.low).toMatchObject({ value: 1, code: "h" });
      expect(getQuantityComparator(marker.valueRange?.low)).toBe(">=");
      expect(marker.valueRange?.high).toMatchObject({ value: 2, code: "h" });
      expect(repeat.duration).toBeUndefined();
      expect(repeat.durationMax).toBeUndefined();
      expect(JSON.stringify(clause)).toBe(before);
      const imported = canonicalFromFhir(wire);
      expect(imported.schedule?.administrationDurationRange).toMatchObject({
        low: { value: 1, code: "h", comparator: ">=" }, high: { value: 2, code: "h" } });
      clause = imported as typeof clause;
    }
  });

  it.each([["day", "days"], ["days", "day"]])(
    "preserves separately authored low=%s and high=%s labels", (lowUnit, highUnit) => {
      let row: FhirDosage = { timing: { repeat: { boundsRange: {
        low: { value: 1, unit: lowUnit, system: "http://unitsofmeasure.org", code: "d" },
        high: { value: 3, unit: highUnit, system: "http://unitsofmeasure.org", code: "d" },
      } } } };
      for (let save = 0; save < 3; save++) {
        const before = JSON.stringify(row);
        const next = canonicalToFhir(canonicalFromFhir(row));
        const authored = {
          low: { value: 1, unit: lowUnit, system: "http://unitsofmeasure.org", code: "d" },
          high: { value: 3, unit: highUnit, system: "http://unitsofmeasure.org", code: "d" },
        };
        expect(next.timing?.repeat?.boundsRange).toEqual({
          low: authored.low, high: { ...authored.high, unit: lowUnit }
        });
        expect(getAnchoredCourseDuration(next)?.valueRange).toEqual(authored);
        expect(importCanonicalCourse(next).stages[0].administrations[0].schedule?.recurrence?.courseLengthRange)
          .toMatchObject(authored);
        expect(JSON.stringify(row)).toBe(before);
        row = next;
      }
    });

  it("preserves an authored scalar duration label independently of its UCUM code", () => {
    const row: FhirDosage = { timing: { repeat: { boundsDuration: {
      value: 1, unit: "one authored day", system: "http://unitsofmeasure.org", code: "d",
    } } } };
    expect(canonicalToFhir(canonicalFromFhir(row)).timing?.repeat?.boundsDuration)
      .toEqual(row.timing!.repeat!.boundsDuration);
  });
});

describe("round37 fractional unit complements and event-period limits", () => {
  it.each([
    ["half a", 0.5], ["half of a", 0.5], ["three quarters of a", 0.75],
    ["five quarters of a", 1.25], ["about half a", 0.5], ["a", 1], ["0.5", 0.5],
  ] as const)("retains the full numeric head of %s mL per hour", (amount, value) => {
    const parsed = parsePublicSig("Infuse " + amount + " mL per hour");
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const q = parsed.meta.canonical.clauses[0].clinicalQuantity;
    expect(q).toMatchObject({ representation: "rate-quantity", status: "resolved",
      numerator: { value, unit: "mL" }, denominators: [{ value: 1, unit: "h", dimension: "time" }] });
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toBeUndefined();
      expect(row.doseAndRate?.[0].rateQuantity).toMatchObject({ value, unit: "mL/h" });
      expect(getQuantityComparator(row.doseAndRate?.[0].rateQuantity)).toBe(amount.startsWith("about") ? "~" : undefined);
    }
  });

  it("keeps a fractional volume and a fractional weight rate with their own denominators", () => {
    const volume = parsePublicSig("Infuse half a mL over 1 hour");
    for (const row of [volume.fhir[0], volume.fhirNext.step[0].component[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 0.5, unit: "mL" });
      expect(row.doseAndRate?.[0].rateRatio).toMatchObject({
        numerator: { value: 0.5, unit: "mL" }, denominator: { value: 1, unit: "h" },
      });
    }
    const weight = parsePublicSig("Infuse half a mg per kg per hour");
    expect(weight.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", numerator: { value: 0.5, unit: "mg" },
      denominators: [{ value: 1, unit: "kg" }, { value: 1, unit: "h" }],
    });
  });

  it.each(["per night", "/night", "/nights", "per 2 nights", "over 2 nights"])(
    "retains %s without inventing a rolling 24-hour maximum", period => {
      const source = "Take 1 tablet at bedtime as needed, max 1 tablet" + (period.startsWith("/") ? "" : " ") + period;
      const parsed = parsePublicSig(source);
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
      const schedule = parsed.meta.canonical.clauses[0].schedule;
      expect(schedule?.maxDosePerPeriod).toBeUndefined();
      expect(schedule?.when).toEqual(["HS"]);
      expect(schedule?.duration).toBeUndefined();
      expect(parsed.fhir.every(row => !row.maxDosePerPeriod?.length)).toBe(true);
      for (const input of [parsed, parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))])
        expect(nextDueDoses(input, { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { NIGHT: "20:00", HS: "22:00" }, limit: 3 })).toEqual([
          "2026-01-01T22:00:00+00:00", "2026-01-02T22:00:00+00:00", "2026-01-03T22:00:00+00:00",
        ]);
      const completeMaximum = "max 1 tablet" + (period.startsWith("/") ? "" : " ") + period;
      expect(parsed.longText.toLowerCase()).toContain(completeMaximum);
      expect(parsed.fhir.map(row => row.text).join(" ")).toContain(period);
    });

  it.each([["per day", "d", 1], ["/day", "d", 1], ["per hour", "h", 1], ["/24h", "h", 24]] as const)(
    "retains the declared elapsed maximum %s", (period, unit, value) => {
      const parsed = parsePublicSig("Take 1 tablet as needed, max 2 tablets" + (period.startsWith("/") ? "" : " ") + period);
      expect(parsed.fhir[0].maxDosePerPeriod?.[0]).toMatchObject({
        numerator: { value: 2, unit: "tab" }, denominator: { value, unit },
      });
    });
});


describe("round38 complete authored duration and maximum constituents", () => {
  it.each([".5h", ".5hr", ".5hours", "0.5h", "0.5 h", "~.5h"])(
    "retains the exact or qualified attached infusion duration %s", duration => {
      const parsed = parsePublicSig("Infuse 100 mL/hr for " + duration);
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.administrationDuration)
        .toMatchObject({ value: 0.5, unit: "h" });
      for (const input of [parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))]) {
        const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
        expect(recurrence).toMatchObject({ occurrenceDuration: 0.5, occurrenceDurationUnit: "h" });
        expect(recurrence?.occurrenceDurationComparator).toBe(duration.startsWith("~") ? "~" : undefined);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain(duration.startsWith("~") ? "over approximately 0.5 hours" : "over 0.5 hours");
      }
    });

  it.each([["/12h", 12, "h"], ["/24h", 24, "h"], ["/.5h", 0.5, "h"],
    ["/30min", 30, "min"], ["/2wk", 2, "wk"], [" / 12 h", 12, "h"],
    [" per 12 h", 12, "h"], [" in 12 h", 12, "h"], ["/day", 1, "d"]] as const)(
    "keeps the explicit maximum period %s as authored", (period, value, unit) => {
      const parsed = parsePublicSig("Take 1 mg daily, max 10 mg" + period);
      expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod)
        .toEqual([{ amount: 10, unit: "mg", period: value, periodUnit: unit }]);
      const r5 = parsed.fhir[0];
      expect(r5.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "mg" });
      expect(r5.doseAndRate?.[0].rateQuantity).toBeUndefined();
      expect(r5.maxDosePerPeriod?.[0]).toMatchObject({
        numerator: { value: 10, unit: "mg" }, denominator: { value, unit }
      });
      const restored = toDosageDetails(JSON.parse(JSON.stringify(parsed.fhir)));
      expect(restored.step[0].component[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "mg" });
      expect(restored.step[0].component[0].safety?.doseLimit?.[0]?.period).toMatchObject({ value, unit });
    });

  it("keeps BEFORE an appointment distinct from a coded UNTIL directive", () => {
    const source = "Take 1 tablet once before the next appointment";
    const parsed = parsePublicSig(source);
    expect(parsed.input).toBe(source);
    for (const input of [parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))]) {
      const text = formatSig(input, "long", { locale: "en" });
      expect(text.toLowerCase()).toContain("before the next appointment");
      expect(text.toLowerCase()).not.toContain("until");
    }
    expect(parsed.fhir[0].timing?.repeat).toMatchObject({ count: 1 });
    expect(parsed.fhir[0].additionalInstruction?.flatMap(advice => advice.coding ?? []) ?? [])
      .not.toContainEqual(expect.objectContaining({ code: "1287351008" }));
    const until = parsePublicSig("Take 1 tablet until the next appointment");
    expect(until.fhir[0].additionalInstruction?.flatMap(advice => advice.coding ?? []))
      .toContainEqual(expect.objectContaining({ code: "1287351008" }));
  });

  it.each(["until next morning", "until the next evening", "until next day", "till next morning", "through the next night"])(
    "keeps %s as one visible unresolved ending instruction", ending => {
      const parsed = parsePublicSig("1 tab PO BID " + ending);
      for (const suggestion of [parsed.shortText, parsed.longText]) {
        expect(suggestion.toLowerCase()).toContain(ending);
        expect(suggestion).toContain("BID");
      }
      const row = parsed.fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(row.timing?.repeat?.when).toBeUndefined();
      expect(row.timing?.repeat?.boundsPeriod).toBeUndefined();
      for (const input of [parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))]) {
        const text = formatSig(input, "long", { locale: "en" });
        expect(text.toLowerCase()).toContain(ending);
        expect(text.toLowerCase()).not.toContain("at the next");
      }
    });

  it.each([
    ["Give 1-2 mL, maximum 10 mL for 1 hour", 1, 2],
    ["Infuse 100–200 mL, no more than 50 mL/hr", 100, 200],
  ] as const)("keeps a ranged dose ahead of its later maximum: %s", (source, low, high) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ range: { low, high }, unit: "mL" });
    expect(parsed.input).toBe(source);
    if (source.startsWith("Give")) {
      // This original partial phrase promises a useful complete suggestion,
      // not an invented executable interpretation of "maximum ... for".
      expect(parsed.shortText).toContain("maximum 10 mL for 1 hour");
      expect(parsed.longText).toContain("maximum 10 mL for 1 hour");
      expect(parsed.meta.canonical.course?.instruction).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      const rendered = parsed.fhir[0].extension?.find(item =>
        item.url === "urn:ezmedicationinput:StructureDefinition:medication-rendered-instruction");
      expect(rendered?.extension?.find(item => item.url === "instruction")?.valueString).toBe(source);
    }
    if (source.startsWith("Infuse")) {
      expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod).toBeUndefined();
      for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
        expect(row.maxDosePerPeriod).toBeUndefined();
        expect(row.additionalInstruction?.map(instruction => instruction.text)).toContain("no more than 50 mL/hr");
      }
      expect(parsed.fhirNext.step[0].component[0].safety?.doseLimit).toBeUndefined();
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase()).toContain("no more than 50 ml/hr");
    }
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      const dose = row.doseAndRate?.[0];
      expect(dose?.doseRange).toMatchObject({ low: { value: low, unit: "mL" }, high: { value: high, unit: "mL" } });
      expect(dose?.doseQuantity).toBeUndefined();
      expect(dose?.rateQuantity).toBeUndefined();
      expect(dose?.rateRatio).toBeUndefined();
      expect(dose?.rateRange).toBeUndefined();
    }
  });

  it.each(["Infuse", "Run", "Administer", "Give"])(
    "preserves the completed %s rate and a separate unsupported rate ceiling", head => {
      const parsed = parsePublicSig(head + " 20 mL over 1 h, no more than 50 mL/hr");
      expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 20, unit: "mL" });
      expect(parsed.fhir[0].doseAndRate?.[0].rateRatio).toMatchObject({
        numerator: { value: 20, unit: "mL" }, denominator: { value: 1, unit: "h" }
      });
      expect(parsed.fhir[0].doseAndRate?.[0].rateQuantity).toBeUndefined();
      expect(parsed.fhir[0].maxDosePerPeriod).toBeUndefined();
      expect(parsed.fhir[0].additionalInstruction?.map(instruction => instruction.text)).toContain("no more than 50 mL/hr");
      expect(parsed.fhirNext.step[0].component[0].safety?.doseLimit).toBeUndefined();
      const control = parsePublicSig(head + " no more than 50 mL/hr");
      expect(control.fhir[0].doseAndRate?.[0].rateQuantity).toMatchObject({ value: 50, unit: "mL/h" });
      expect(getQuantityComparator(control.fhir[0].doseAndRate?.[0].rateQuantity)).toBe("<=");
    });
});

describe("round38 independent occurrence duration endpoints", () => {
  it.each([
    [{ value: 90, unit: "min", code: "min" }, { value: 2, unit: "h", code: "h" }, "90 minutes", "2 hours", "90 นาที", "2 ชั่วโมง"],
    [{ value: 1, unit: "hour", code: "h", comparator: ">=" }, { value: 120, unit: "minutes", code: "min", comparator: "<" }, "1 hour", "120 minutes", "อย่างน้อย 1 ชั่วโมง", "น้อยกว่า 120 นาที"],
    [{ value: 1, unit: "h", code: "h" }, { value: 2, unit: "h", code: "h" }, "1", "2 hours", "1", "2 ชั่วโมง"],
    [undefined, { value: 2, unit: "h", code: "h" }, undefined, "2 hours", undefined, "ไม่เกิน 2 ชั่วโมง"],
    [{ value: 90, unit: "min", code: "min" }, undefined, "90 minutes", undefined, "อย่างน้อย 90 นาที", undefined],
  ] as const)("retains every endpoint through R5/current R6 and canonical preview", (low, high, lowText, highText, lowThai, highThai) => {
    const duration = { id: "duration-range", ...(low ? { low: { ...low, id: "low" } } : {}),
      ...(high ? { high: { ...high, id: "high" } } : {}) };
    let row: FhirDosage = projectCanonicalCourse({ kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ rate: { value: 100, unit: "mL/h" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
        occurrenceDurationRange: duration } }
    }] }] }).fhir[0];
    const readRange = (marker: Parameters<typeof parseTimingAdministrationDuration>[0]) => {
      const mixed = low && high && (low.unit !== high.unit || low.code !== high.code);
      if (mixed) {
        expect(marker?.valueRange).toBeUndefined();
        expect(marker?.extension?.find(child => child.url === "low")?.valueQuantity)
          .toMatchObject({ value: low.value, unit: low.unit, code: low.code, id: "low" });
        expect(marker?.extension?.find(child => child.url === "high")?.valueQuantity)
          .toMatchObject({ value: high.value, unit: high.unit, code: high.code, id: "high" });
      } else expect(marker?.valueRange).toBeDefined();
      const retained = parseTimingAdministrationDuration(marker)?.range;
      expect(retained?.id).toBe("duration-range");
      return retained;
    };
    for (let pass = 0; pass < 3; pass++) {
      const before = JSON.stringify(row);
      const clause = canonicalFromFhir(row);
      expect(clause.schedule?.administrationDurationRange?.low?.value).toBe(low?.value);
      expect(clause.schedule?.administrationDurationRange?.high?.value).toBe(high?.value);
      const detail = toDosageDetails([row]);
      const r6Range = readRange(detail.step[0].component[0].timing?.repeat?.extension?.find(
        item => item.url === TIMING_ADMINISTRATION_DURATION_EXTENSION_URL));
      for (const side of ["low", "high"] as const) {
        const authored = side === "low" ? low : high;
        const original = authored ? { value: authored.value, unit: authored.unit, code: authored.code, id: side } : undefined;
        for (const projected of [clause.schedule?.administrationDurationRange?.[side], r6Range?.[side]]) {
          if (original) expect(projected).toMatchObject(original);
          else expect(projected).toBeUndefined();
          expect(getQuantityComparator(projected)).toBe(authored && "comparator" in authored ? authored.comparator : undefined);
        }
      }
      for (const input of [[row], detail]) {
        const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!;
        expect(recurrence.occurrenceDurationRange?.low?.value).toBe(low?.value);
        expect(recurrence.occurrenceDurationRange?.high?.value).toBe(high?.value);
        for (const side of ["low", "high"] as const) {
          const authored = side === "low" ? low : high;
          const endpoint = recurrence.occurrenceDurationRange?.[side];
          if (authored) expect(endpoint).toMatchObject({ value: authored.value, unit: authored.unit, code: authored.code, id: side });
          else expect(endpoint).toBeUndefined();
          expect(getQuantityComparator(endpoint)).toBe(authored && "comparator" in authored ? authored.comparator : undefined);
        }
        expect(recurrence.occurrenceDuration).toBeUndefined();
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        if (lowText) expect(en).toContain(lowText);
        if (highText) expect(en).toContain(highText);
        if (low && (!high || "comparator" in low && low.comparator === ">="))
          expect(en).toContain("at least " + lowText);
        if (high && "comparator" in high && high.comparator === "<")
          expect(en).toContain("less than " + highText);
        if (high && !low) expect(en).toContain("up to " + highText);
        if (lowThai) expect(th).toContain(lowThai);
        if (highThai) expect(th).toContain(highThai);
        if (lowThai && highThai) expect(th.indexOf(lowThai)).toBeLessThan(th.indexOf(highThai));
        if (low) expect(recurrence.occurrenceDurationRange?.low?.unit).toBe(low.unit);
        if (high) expect(recurrence.occurrenceDurationRange?.high?.unit).toBe(high.unit);
      }
      const written = toFhirR5Dosages(detail)[0];
      expect(written.timing?.repeat?.duration).toBeUndefined();
      expect(written.timing?.repeat?.durationMax).toBeUndefined();
      const range = readRange(written.timing?.repeat?.extension?.find(item => item.url === TIMING_ADMINISTRATION_DURATION_EXTENSION_URL));
      for (const side of ["low", "high"] as const) {
        const expected = side === "low" ? low : high;
        if (expected) expect(range?.[side]).toMatchObject({ value: expected.value, unit: expected.unit, code: expected.code, id: side });
        else expect(range?.[side]).toBeUndefined();
        expect(getQuantityComparator(range?.[side])).toBe(expected && "comparator" in expected ? expected.comparator : undefined);
      }
      const clauseWritten = canonicalToFhir(clause);
      expect(clauseWritten.timing?.repeat?.duration).toBeUndefined();
      const clauseRange = readRange(clauseWritten.timing?.repeat?.extension?.find(
        item => item.url === TIMING_ADMINISTRATION_DURATION_EXTENSION_URL));
      for (const side of ["low", "high"] as const) {
        const expected = side === "low" ? low : high;
        if (expected) expect(clauseRange?.[side]).toMatchObject({
          value: expected.value, unit: expected.unit, code: expected.code, id: side
        });
        else expect(clauseRange?.[side]).toBeUndefined();
        expect(getQuantityComparator(clauseRange?.[side])).toBe(expected && "comparator" in expected ? expected.comparator : undefined);
      }
      expect(JSON.stringify(row)).toBe(before);
      row = JSON.parse(JSON.stringify(written));
    }
  });
});


it("keeps an explicitly added upper duration endpoint with its authored unit and marker identity", () => {
  const original: FhirDosage = { doseAndRate: [{ rateQuantity: { value: 20, unit: "mL/h" } }],
    timing: { repeat: { extension: [{
      url: TIMING_ADMINISTRATION_DURATION_EXTENSION_URL, id: "authored-duration",
      valueRange: { low: { value: 90, unit: "min", code: "min", id: "minimum" } }
    }] } } };
  let wire = structuredClone(toDosageDetails([original]));
  const repeat = wire.step[0].component[0].timing!.repeat!;
  repeat.durationMax = 2;
  repeat.durationUnit = FhirPeriodUnit.Hour;
  for (let pass = 0; pass < 3; pass++) {
    const recurrence = importCanonicalCourse(wire).stages[0].administrations[0].schedule!.recurrence!;
    expect(recurrence.occurrenceDurationRange).toMatchObject({
      low: { value: 90, unit: "min", code: "min", id: "minimum" },
      high: { value: 2, unit: "h", code: "h" }
    });
    expect(recurrence.occurrenceDuration).toBeUndefined();
    expect(recurrence.occurrenceDurationMax).toBeUndefined();
    const saved = toFhirR5Dosages(wire);
    const marker = saved[0].timing!.repeat!.extension!.find(item => item.url === TIMING_ADMINISTRATION_DURATION_EXTENSION_URL)!;
    expect(marker.id).toBe("authored-duration");
    expect(marker.valueRange).toBeUndefined();
    expect(marker.extension?.find(item => item.url === "low")?.valueQuantity)
      .toMatchObject({ value: 90, unit: "min" });
    expect(marker.extension?.find(item => item.url === "high")?.valueQuantity)
      .toMatchObject({ value: 2, unit: "h" });
    expect(saved[0].timing!.repeat!.durationMax).toBeUndefined();
    wire = toDosageDetails(JSON.parse(JSON.stringify(saved)));
  }
});


describe("round39 independent delimiters and annotated durations", () => {
  it.each(["", " ", "\n        ", "\t\t"])(
    "keeps the spaced maximum period after an independent delimiter (%j)", indent => {
      const parsed = parsePublicSig("Take 1 tablet in the morning;" + indent +
        "Take 1 tablet daily, max 4 tablets / 24 h");
      expect(parsed.meta.canonical.clauses).toHaveLength(2);
      for (const rows of [parsed.fhir, toFhirR5Dosages(parsed.fhirNext),
        toFhirR5Dosages(toDosageDetails(JSON.parse(JSON.stringify(parsed.fhir))))]) {
        expect(rows).toHaveLength(2);
        expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(rows[0].timing?.repeat?.when).toEqual(["MORN"]);
        expect(rows[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(rows[1].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(rows[1].maxDosePerPeriod).toHaveLength(1);
        expect(rows[1].maxDosePerPeriod?.[0]).toMatchObject({
          numerator: { value: 4, unit: "tab" }, denominator: { value: 24, unit: "h" }
        });
      }
    });

  it("keeps an independent slash between complete numeric administrations", () => {
    const parsed = parsePublicSig("Take 1 tablet / 2 tablets in the evening");
    expect(parsed.fhir).toHaveLength(2);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "tab" });
    expect(parsed.fhir[1].timing?.repeat?.when).toEqual(["EVE"]);
  });


  it.each(["min", "min{infusion}", "min{infusion}{pump}"])(
    "interprets %s without rewriting the authored duration", code => {
      const duration = { id: "prescribed-duration", value: 30, code, unit: "minutes",
        system: "http://unitsofmeasure.org" };
      const row: FhirDosage = { doseAndRate: [{ rateQuantity: { value: 100, unit: "mL/h" } }],
        timing: { repeat: { count: 1, extension: [{
          url: TIMING_ADMINISTRATION_DURATION_EXTENSION_URL, valueQuantity: duration
        }] } } };
      const before = JSON.stringify(row);
      const details = toDosageDetails([row]);
      for (const input of [[row], details, JSON.parse(JSON.stringify(toFhirR5Dosages(details)))]) {
        const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!;
        expect(recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
        expect(calculateTotalUnits({ dosage: input, from: "2026-01-01T00:00:00Z",
          durationValue: 1, durationUnit: "d", timeZone: "UTC" }))
          .toMatchObject({ totalUnits: 50, unit: "mL" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("over 30 minutes");
        const projected = toFhirR5Dosages(Array.isArray(input) ? toDosageDetails(input) : input);
        expect(projected[0].timing?.repeat?.extension?.find(item =>
          item.url === TIMING_ADMINISTRATION_DURATION_EXTENSION_URL)?.valueQuantity).toEqual(duration);
      }
      expect(JSON.stringify(row)).toBe(before);
    });

  it.each(["unknown{infusion}", "min{infusion}/h"])(
    "retains an unrecognized duration code %s without inventing minutes from its label", code => {
      const duration = { value: 30, code, unit: "minutes", system: "http://unitsofmeasure.org" };
      const row: FhirDosage = { timing: { repeat: { extension: [{
        url: TIMING_ADMINISTRATION_DURATION_EXTENSION_URL, valueQuantity: duration
      }] } } };
      const details = toDosageDetails([row]);
      for (const input of [[row], details]) {
        const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
        expect(recurrence?.occurrenceDuration).toBe(30);
        expect(recurrence?.occurrenceDurationUnit).toBeUndefined();
        const projected = toFhirR5Dosages(Array.isArray(input) ? toDosageDetails(input) : input);
        expect(projected[0].timing?.repeat?.duration).toBeUndefined();
        expect(projected[0].timing?.repeat?.durationUnit).toBeUndefined();
        expect(projected[0].timing?.repeat?.extension?.find(item =>
          item.url === TIMING_ADMINISTRATION_DURATION_EXTENSION_URL)?.valueQuantity).toEqual(duration);
      }
    });
});


describe("round40 supported decimal dose periods", () => {
  it.each([[".5h", 0.5], [".25h", 0.25], ["0.5h", 0.5], ["0.5 h", 0.5]] as const)(
    "retains the exact attached cap period %s", (period, value) => {
      const input = "Take 1 mg daily, max 2 mg per " + period;
      const parsed = parsePublicSig(input);
      expect(parsed.fhirNext.renderedInstruction).toBe(input);
      for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "mg" });
        expect(row.maxDosePerPeriod?.[0]).toMatchObject({
          numerator: { value: 2, unit: "mg" }, denominator: { value, unit: "h", code: "h" }
        });
        expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      }
    });

});


it("keeps supplied configured realization with its typed result", () => {
  const source = "Agitate until frothy";
  // The caller supplied a Result without an Until relation. The actual SIG
  // grammar may retain authored Until; this is the independent typed-data contract.
  const supplied: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [{
    force: AdviceForce.Sequence, origin: "semantic-resolver",
    predicate: { lemma: "clinic-agitate", semanticClass: "preparation", display: "Agitate",
      realizer: "result", realizerConfig: { locales: { th: { fallbackObject: "ยา" } } } },
    span: { start: 0, end: 20 }, sourceText: source,
    args: [{ role: AdviceArgumentRole.Result, text: "frothy", normalized: "foam", conceptId: "foam",
      i18n: { en: "foam", th: "ฟอง" }, span: { start: 14, end: 20 } }]
  }] };
  const row: FhirDosage = { extension: [buildInstructionGraphExtension(supplied)!] };
  const parsed = fromFhirDosage(row);
  const action = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
  expect(action.predicate).toMatchObject({ realizer: "result",
    realizerConfig: { locales: { th: { fallbackObject: "ยา" } } } });
  expect(action.args[0]).toMatchObject({ role: "result", conceptId: "foam", span: { start: 14, end: 20 } });
  expect(parsed.longText).toBe("Agitate to form foam.");
  for (const input of [toDosageDetails([row]), JSON.parse(JSON.stringify(row))]) {
    expect(formatSig(input, "long", { locale: "en" })).toBe("Agitate to form foam.");
    expect(formatSig(input, "long", { locale: "th" })).toContain("ฟอง");
    expect(importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.actions[0].predicate)
      .toMatchObject({ realizer: "result", realizerConfig: { locales: { th: { fallbackObject: "ยา" } } } });
  }
});


describe("round42 infusion arguments and saved action lookup", () => {
  it.each([", ", " at "])("keeps an infusion volume and its rate in one administration: %s", separator => {
    const source = "Infuse 1 L" + separator + "100 mL/hr";
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "L" });
    expect(parsed.input).toBe(source);
    expect(parsed.fhir).toHaveLength(1);
    expect(toFhirR5Dosages(parsed.fhirNext)).toHaveLength(1);
    expect(parsed.fhirNext.step.reduce((count, step) => count + step.component.length, 0)).toBe(1);
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "L" });
      expect(row.doseAndRate?.[0].rateQuantity).toMatchObject({ value: 100, unit: "mL/h" });
    }
    expect(parsed.fhir[0].maxDosePerPeriod).toBeUndefined();
  });

  it.each([", ", " at "])("retains an authored infusion range beside its independent rate: %s", separator => {
    const source = "Infuse 500 to 1000 mL" + separator + "100 mL/hr";
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toEqual({ range: { low: 500, high: 1000 }, unit: "mL" });
    expect(parsed.fhir).toHaveLength(1);
    expect(toFhirR5Dosages(parsed.fhirNext)).toHaveLength(1);
    expect(parsed.fhirNext.step.reduce((count, step) => count + step.component.length, 0)).toBe(1);
    expect(clause.clinicalQuantity?.administrationDuration).toBeUndefined();
    expect(clause.clinicalQuantity?.projectedDose).toBeUndefined();
    expect(parsed.meta.canonical.course?.stages[0].administrations[0].amounts).toEqual([{
      range: { low: { value: 500, unit: "mL" }, high: { value: 1000, unit: "mL" } },
      rate: { value: 100, unit: "mL/h", system: "http://unitsofmeasure.org", code: "mL/h" }
    }]);
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.doseAndRate?.[0].doseRange).toMatchObject({
        low: { value: 500, unit: "mL" }, high: { value: 1000, unit: "mL" }
      });
      expect(row.doseAndRate?.[0].doseQuantity).toBeUndefined();
      expect(row.doseAndRate?.[0].rateQuantity).toMatchObject({ value: 100, unit: "mL/h" });
      expect(row.timing?.repeat?.duration).toBeUndefined();
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
    }
    expect(parsed.input).toBe(source);
  });

  it.each(["intravenous", "IV", "intravenous route", "intravenously", ", intravenous"])(
    "keeps the infusion duration beyond the already recognized IV route %s", route => {
    const parsed = parsePublicSig("5 mL/h " + route + " for 2 hours");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.clinicalQuantity?.administrationDuration).toEqual({ value: 2, unit: "h" });
    expect(clause.route?.code).toBe("47625008");
    expect(clause.schedule?.duration).toBeUndefined();
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.doseAndRate?.[0].rateQuantity).toMatchObject({ value: 5, unit: "mL/h" });
      expect(row.timing?.repeat).toMatchObject({ count: 1, duration: 2, durationUnit: "h" });
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "47625008" }));
    }
    for (const dosage of [parsed, parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))])
      expect(calculateTotalUnits({ dosage, orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: "d" }).totalUnits).toBe(10);
  });

  it("resolves an unambiguous saved custom action code through the existing package lookup", () => {
    const options: ParseOptions = { instructionActionMap: {
      masticate: { code: "clinic-chew", display: "Masticate" }
    } };
    expect(resolveMedicationInstructionAction("clinic-chew", options))
      .toMatchObject({ code: "clinic-chew", display: "Masticate" });
    expect(resolveMedicationInstructionAction("masticate", options))
      .toMatchObject({ code: "clinic-chew", display: "Masticate" });
    expect(parseInstructionActions("masticate", 0, options)[0]?.predicate.lemma).toBe("clinic-chew");
    expect(parseInstructionActions("clinic-chew", 0, options)).toEqual([]);
  });
});


describe("round43 IV route after carrier volume", () => {
  it.each([
    ["50 mL", "intravenous route", "over"],
    ["50mL", "intravenous", "over"],
    ["50 mL", "intravenous", "over"],
    ["50mL", "intravenous", "for"],
    ["50 mL", "IV", "over"],
    ["50mL", "intravenously", "over"]
  ] as const)("keeps the existing IV route between %s and %s %s duration", (volume, route, lead) => {
    const source = `Give 20 mg in ${volume} ${route} ${lead} 1 hour`;
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(clause.dose).toEqual({ value: 20, unit: "mg" });
    expect(clause.route?.code).toBe("47625008");
    expect(clause.clinicalQuantity?.carrierMaterial).toBeUndefined();
    expect(clause.clinicalQuantity?.administrationDuration).toEqual({ value: 1, unit: "h" });
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "47625008" }));
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 20, unit: "mg" });
      expect(row.doseAndRate?.[0].rateRatio).toMatchObject({
        numerator: { value: 50, unit: "mL" }, denominator: { value: 1, unit: "h" }
      });
      expect(row.timing?.repeat).toMatchObject({ count: 1, duration: 1, durationUnit: "h" });
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
    }
    expect(parsed.input).toBe(source);
  });

  it("keeps intravenous fluid as the carrier material when a noun follows the adjective", () => {
    const source = "Give 20 mg in 500 mL intravenous fluid over 4 hours";
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.clinicalQuantity?.carrierMaterial?.text).toBe("intravenous fluid");
    expect(clause.route).toBeUndefined();
    expect(clause.dose).toEqual({ value: 20, unit: "mg" });
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.route).toBeUndefined();
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 20, unit: "mg" });
      expect(row.doseAndRate?.[0].rateRatio).toMatchObject({
        numerator: { value: 500, unit: "mL" }, denominator: { value: 4, unit: "h" }
      });
    }
    expect(parsed.input).toBe(source);
  });
});


describe("round45 authored volume and rate ownership", () => {
  it.each([
    "Infuse 100 mL at 30 mL/hr in 2 divided doses",
    "Infuse 100 mL in 2 divided doses at 30 mL/hr"
  ])("divides the authored volume while retaining the independent rate: %s", input => {
    const parsed = parsePublicSig(input);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 50, unit: "mL" });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      numerator: { value: 30, unit: "mL" }, dividedDoseCount: 2,
      projectedDose: { value: 50, unit: "mL" }
    });
    const reopened = toDosageDetails(JSON.parse(JSON.stringify(parsed.fhir)));
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0],
      toFhirR5Dosages(parsed.fhirNext)[0], reopened.step[0].component[0]]) {
      expect(row.doseAndRate).toHaveLength(1);
      expect(row.doseAndRate![0].doseQuantity).toMatchObject({ value: 50, unit: "mL" });
      expect(row.doseAndRate![0].rateQuantity).toMatchObject({ value: 30, unit: "mL/h" });
    }
    expect(parsed.input).toBe(input);
  });

  it("keeps the completed IV volume beside its typed rate ceiling", () => {
    const source = "Infuse 100 mL IV, no more than 50 mL/hr", parsed = parsePublicSig(source);
    const reopened = toDosageDetails(JSON.parse(JSON.stringify(parsed.fhir)));
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0],
      toFhirR5Dosages(parsed.fhirNext)[0], reopened.step[0].component[0]]) {
      expect(row.doseAndRate).toHaveLength(1);
      expect(row.doseAndRate![0].doseQuantity).toMatchObject({ value: 100, unit: "mL" });
      expect(row.doseAndRate![0].rateQuantity).toMatchObject({ value: 50, unit: "mL/h" });
      expect(getQuantityComparator(row.doseAndRate![0].rateQuantity)).toBe("<=");
      expect(row.doseAndRate![0].rateRatio).toBeUndefined();
    }
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) expect(row.maxDosePerPeriod).toBeUndefined();
    expect(parsed.fhirNext.step[0].component[0].safety?.doseLimit).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, reopened]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(member.amounts?.[0].rate).toMatchObject({ value: 50, unit: "mL/h", comparator: "<=" });
      expect(member.limits).toBeUndefined();
    }
    expect(parsed.input).toBe(source);
    const control = parsePublicSig("IV, at most 50 mL/hr");
    expect(control.fhir[0].doseAndRate![0].doseQuantity).toBeUndefined();
    expect(control.fhir[0].doseAndRate![0].rateQuantity).toMatchObject({ value: 50, unit: "mL/h" });
    expect(getQuantityComparator(control.fhir[0].doseAndRate![0].rateQuantity)).toBe("<=");
  });
});


describe("round46 supported quantity and boundary ownership", () => {
  it.each(["Infuse 1 L 100 mL/hr", "Infuse 1 L at 100 mL/hr"])(
    "retains the authored volume and following rate without rescaling: %s", source => {
      const parsed = parsePublicSig(source);
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "L" });
      for (const input of [parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "L" });
        expect(member.amounts?.[0].rate).toMatchObject({ value: 100, unit: "mL/h" });
        expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      }
      const wireAmounts = [parsed.fhir[0].doseAndRate?.[0], parsed.fhirNext.step[0].component[0].doseAndRate?.[0]];
      for (const amount of wireAmounts) {
        expect(amount?.doseQuantity).toMatchObject({ value: 1, unit: "L" });
        expect(amount?.rateQuantity).toMatchObject({ value: 100, unit: "mL/h" });
      }
    });

  it("keeps a typed relative ending on its actual dose, not its independent sibling", () => {
    const ending = "until 08:00 the next morning";
    const parsed = parsePublicSig("Instill 1 drop in the left eye every 6 hours " + ending +
      ". Take 2 tablets at noon for 1 day.");
    const course = parsed.meta.canonical.course!;
    for (const wire of [course, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const input = JSON.parse(JSON.stringify(wire));
      const [first, second] = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
      expect(first.amounts[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(first.target?.coding?.[0].code).toBe("1290031003");
      expect(first.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(first.schedule?.recurrence?.clocks).toBeUndefined();
      expect(first.phaseEnd).toMatchObject({ anchor: "unresolved", description: ending });
      expect(second.amounts[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(second.schedule?.recurrence).toMatchObject({ anchors: ["NOON"], courseLength: { value: 1 } });
      expect(["d", "day"]).toContain(second.schedule?.recurrence?.courseLength?.unit);
      expect(second.phaseEnd).toBeUndefined();
      expect(() => nextDueDoses(input, { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", eventClock: { NOON: "12:00" }, limit: 10 })).toThrow(/treatment-start offset/u);
    }
  });

  it.each(["until the next morning", "until 8 AM the next morning", "until 08:00 the next morning",
    "until 08:00 น. the next morning",
    "until 8am next morning", "until 8:30am the next day", "until 8:30 am the next day",
    "until 8:30pm the next day", "until 8:30 pm the next day", "until the next morning at 8 AM",
    "until the next morning at 08:00", "until 8 AM on the next morning",
    "until 8:30am on the next day", "until 08:00 on next day",
    "until noon the next day", "until midday the next day", "until 12 PM the next day", "by 8.30 the next day",
    "until the next day at noon", "until the next day at midday", "until the next day at 12:00"])("retains the relative ending %s without turning it into an onset", ending => {
    const source = "Take 1 tablet every 6 hours " + ending;
    const parsed = parsePublicSig(source);
    const query = { orderedAt: "2026-12-01T08:00:00Z", from: "2026-12-01T08:00:00Z",
      timeZone: "UTC", eventClock: { MORN: "08:00" }, limit: 10 };
    const course = parsed.meta.canonical.course!;
    expect(parsed.meta.canonical.clauses[0].schedule?.treatmentStartOffsetDays).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].schedule?.timeOfDay).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].schedule?.when).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.courseEnd)
      .toEqual({ anchor: "unresolved", description: ending });
    expect(course.stages[0].administrations[0].phaseEnd)
      .toEqual({ anchor: "unresolved", description: ending });
    for (const input of [parsed, course, parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      expect(() => nextDueDoses(input, query)).toThrow(/treatment-start offset/);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: "d" }))
        .toThrow(/treatment-start offset/);
    }
    for (const input of [parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.phaseEnd).toMatchObject({ anchor: "unresolved", description: ending });
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "roundtrip" })).toContain(ending);
    }
    const bounded = parsePublicSig("Take 1 tablet every 6 hours for 1 day");
    for (const input of [bounded, bounded.fhirNext, JSON.parse(JSON.stringify(bounded.fhir))]) {
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-01T14:00:00+00:00",
        "2026-12-01T20:00:00+00:00", "2026-12-02T02:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: "d" }).totalUnits).toBe(4);
    }
  });

  it("keeps an inferred single dose implicit in the unmodified public administration formatter", () => {
    const source = "Swallow whole daily";
    const parsed = parsePublicSig(source, { assumeSingleDiscreteDose: true, context: { dosageForm: "tablet" } });
    const course = parsed.meta.canonical.course!;
    const member = course.stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.syntax?.dose).toMatchObject({ value: 1, unit: "tab", defaulted: true, defaultedUnit: "tab" });
    const text = formatCanonicalAdministration(member, "long", { locale: "en", realizationMode: "roundtrip" });
    expect(text).toContain("Swallow whole");
    expect(text).toContain("daily");
    expect(text).not.toContain("1 tablet");
    expect(formatCanonicalCourse(course, "long", { locale: "en", realizationMode: "roundtrip" })).toBe(source);
  });
});


describe("round49 product strength and complete fractional quantities", () => {
  it("keeps saline strength outside the administered volume's duration cue", () => {
    const source = "Infuse saline 0.9 % 500 mL for 2 hours";
    const parsed = parsePublicSig(source);
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toEqual({ value: 500, unit: "mL" });
    expect(clause.clinicalQuantity).toMatchObject({
      representation: "dose-with-rate-ratio", numerator: { value: 500, unit: "mL" },
      denominators: [{ value: 2, unit: "h" }], administrationDuration: { value: 2, unit: "h" }
    });
    expect(clause.schedule?.duration).toBeUndefined();
    const cold = JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)));
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], cold[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 500, unit: "mL" });
      expect(row.doseAndRate?.[0].rateRatio).toMatchObject({
        numerator: { value: 500, unit: "mL" }, denominator: { value: 2, unit: "h" }
      });
      expect(row.timing?.repeat).toMatchObject({ count: 1, duration: 2, durationUnit: "h" });
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
    }
    const earlierDose = parsePublicSig("Infuse 100 mL, no more than 50 mL over 2 hours");
    expect(earlierDose.meta.canonical.clauses[0].clinicalQuantity).toBeUndefined();
    expect(earlierDose.meta.canonical.clauses[0].schedule?.maxDosePerPeriod).toEqual([
      { amount: 50, unit: "mL", period: 2, periodUnit: "h" }
    ]);
    expect(earlierDose.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 100, unit: "mL" });
  });

  it.each([
    ["Take three quarters of a million units daily", 750000, undefined],
    ["Take half a million units daily", 500000, undefined],
    ["Take a quarter million units daily", 250000, undefined],
    ["Inject less than three quarters of a million units daily", 750000, "<"],
    ["Infuse three quarters of a million units over 1 hour", 750000, undefined]
  ] as const)("keeps the complete million multiplier and qualifier: %s", (source, value, comparator) => {
    const parsed = parsePublicSig(source);
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({
      value, unit: "U", ...(comparator ? { comparator } : {})
    });
    const cold = JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)));
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], cold[0]]) {
      expect(row.doseAndRate).toHaveLength(1);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value, unit: "U" });
      expectSimpleQuantityOperator(row.doseAndRate?.[0].doseQuantity, comparator);
    }
    expect(parsed.meta.canonical.course?.stages[0].administrations[0].amounts?.[0].quantity)
      .toMatchObject({ value, unit: "U", ...(comparator ? { comparator } : {}) });
  });
});


describe("round50 attached decimal rates and independent divided doses", () => {
  it.each([
    ["5mcg/kg/0.5h", 5, 0.5, undefined],
    ["5mcg/kg/.5h", 5, 0.5, undefined],
    ["~5mcg/kg/0.5h", 5, 0.5, "~"],
    ["~5mcg/kg/.5h", 5, 0.5, "~"],
    ["0.1mcg/kg/0.5h", 0.1, 0.5, undefined],
    ["0.1mcg/kg/.5h", 0.1, 0.5, undefined],
    ["~5mcg/kg/1h", 5, 1, "~"],
    ["~5 mcg/kg/0.5h", 5, 0.5, "~"]
  ] as const)("keeps the complete rate constituent in %s", (quantity, value, hours, comparator) => {
    const source = "Infuse " + quantity + " IV";
    const parsed = parsePublicSig(source);
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved",
      numerator: { value, unit: "ug", dimension: "mass" },
      denominators: [
        { value: 1, unit: "kg", dimension: "patient-mass" },
        { value: hours, unit: "h", dimension: "time" }
      ]
    });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.numerator.comparator).toBe(comparator);
    expect(parsed.fhirNext.step).toHaveLength(1);
    const cold = JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)));
    for (const rows of [parsed.fhir, parsed.fhirNext.step[0].component, cold]) {
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate).toHaveLength(1);
      const amount = rows[0].doseAndRate![0];
      expect(amount.doseQuantity).toBeUndefined();
      expect(amount.doseRange).toBeUndefined();
      expect(amount.rateQuantity).toMatchObject({ value: value / hours, unit: "ug/kg/h", code: "ug/kg/h" });
      expectSimpleQuantityOperator(amount.rateQuantity, comparator);
    }
    for (const course of [parsed.meta.canonical.course!,
      importCanonicalCourse(JSON.parse(JSON.stringify(parsed.fhir))),
      importCanonicalCourse(JSON.parse(JSON.stringify(parsed.fhirNext)))]) {
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const amounts = course.stages[0].administrations[0].amounts!;
      expect(amounts).toHaveLength(1);
      expect(amounts[0].quantity).toBeUndefined();
      expect(amounts[0].range).toBeUndefined();
      expect(amounts[0].rate).toMatchObject({ value: value / hours, unit: "ug/kg/h" });
      expect(amounts[0].rate?.comparator).toBe(comparator);
    }
  });

  it.each([
    "Infuse 20 mg in 2 divided doses at 0.1 mg/kg/hr",
    "Infuse 20 mg at 0.1 mg/kg/hr in 2 divided doses"
  ])("keeps authored dose units separate from patient-weight rate units: %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 10, unit: "mg" });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved", dividedDoseCount: 2,
      numerator: { value: 0.1, unit: "mg", dimension: "mass" },
      denominators: [
        { value: 1, unit: "kg", dimension: "patient-mass" },
        { value: 1, unit: "h", dimension: "time" }
      ],
      projectedDose: { value: 10, unit: "mg" }
    });
    expect(parsed.fhirNext.step).toHaveLength(1);
    const cold = JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)));
    for (const rows of [parsed.fhir, parsed.fhirNext.step[0].component, cold]) {
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate).toHaveLength(1);
      expect(rows[0].doseAndRate![0].doseQuantity).toMatchObject({ value: 10, unit: "mg", code: "mg" });
      expect(rows[0].doseAndRate![0].rateQuantity).toMatchObject({ value: 0.1, unit: "mg/kg/h", code: "mg/kg/h" });
    }
    for (const course of [parsed.meta.canonical.course!,
      importCanonicalCourse(JSON.parse(JSON.stringify(parsed.fhir))),
      importCanonicalCourse(JSON.parse(JSON.stringify(parsed.fhirNext)))]) {
      expect(course.stages[0].administrations[0].amounts).toMatchObject([{
        quantity: { value: 10, unit: "mg" }, rate: { value: 0.1, unit: "mg/kg/h" }
      }]);
    }
  });

  it("retains the patient-weight denominator of an authored divided daily total", () => {
    const source = "Give 20 mg/kg/day in 2 divided doses";
    const parsed = parsePublicSig(source);
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 10, unit: "mg/kg" });
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({
      frequency: 2, period: 1, periodUnit: "d"
    });
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0],
      toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.doseAndRate).toHaveLength(1);
      expect(row.doseAndRate![0].doseQuantity).toMatchObject({ value: 10, unit: "mg/kg" });
      expect(row.doseAndRate![0].rateQuantity).toBeUndefined();
    }
  });
});

describe("round51 divided infusion and relative-end ownership", () => {
  it.each([
    ["Infuse 100 mL at 30 mL/hr in 2 divided doses", false],
    ["Infuse 100 mL at 30 mL/hr daily in 2 divided doses", true],
    ["Infuse 100 mL daily in 2 divided doses at 30 mL/hr", true],
    ["Infuse 100 mL in 2 divided doses daily at 30 mL/hr", true],
    ["Infuse 100 mL daily at 30 mL/hr in 2 divided doses", true],
  ] as const)("retains authored divisions and independent rate: %s", (source, daily) => {
    const parsed = parsePublicSig(source);
    const before = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 50, unit: "mL" });
    expect(clause.clinicalQuantity).toMatchObject({
      representation: "rate-quantity", numerator: { value: 30, unit: "mL" },
      denominators: [{ value: 1, unit: "h", dimension: "time" }],
      dividedDoseCount: 2, projectedDose: { value: 50, unit: "mL" }
    });
    expect(clause.schedule?.administrationDuration).toBeUndefined();
    expect(clause.schedule?.duration).toBeUndefined();
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0],
      toFhirR5Dosages(JSON.parse(JSON.stringify(parsed.fhirNext)))[0]]) {
      expect(row.doseAndRate).toHaveLength(1);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 50, unit: "mL" });
      expect(row.doseAndRate?.[0].rateQuantity).toMatchObject({ value: 30, unit: "mL/h" });
      expect(row.timing?.repeat?.duration).toBeUndefined();
      expect(row.timing?.repeat?.durationUnit).toBeUndefined();
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      if (daily) {
        expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(row.timing?.repeat?.count).toBeUndefined();
      } else {
        expect(row.timing?.repeat?.count).toBe(2);
        expect(row.timing?.repeat?.frequency).toBeUndefined();
        expect(row.timing?.repeat?.period).toBeUndefined();
        expect(row.timing?.repeat?.periodUnit).toBeUndefined();
      }
    }
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    for (const input of [parsed, parsed.meta.canonical.course!, parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))]) {
      if (daily) expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 300, unit: "mL" });
      else {
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
          .toThrow(/no executable frequency or dosing time/);
      }
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps an independently authored onset clock before the unresolved course end", () => {
    const source = "Take 1 tablet every 6 hours at 8 AM until the next morning";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.phaseEnd).toMatchObject({ anchor: "unresolved", description: "until the next morning" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", clocks: ["08:00:00"] });
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("round56: explicit division and occurrence bounds", () => {
  it.each([
    "Infuse 100 mL at 30 mL/hr in 2 divided doses the next day",
    "Infuse 100 mL the next day in 2 divided doses at 30 mL/hr",
    "Infuse 100 mL at 30 mL/hr in 2 divided doses"
  ])("retains two explicit administrations independently of onset: %s", source => {
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const clause = parsed.meta.canonical.clauses[0];
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(clause.dose).toEqual({ value: 50, unit: "mL" });
    expect(clause.clinicalQuantity).toMatchObject({ dividedDoseCount: 2, numerator: { value: 30, unit: "mL" } });
    expect(clause.schedule?.count).toBe(2);
    expect(clause.schedule?.treatmentStartOffsetDays).toBe(source.includes("next day") ? 1 : undefined);
    for (const input of [parsed.fhir, parsed.fhirNext, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      const row = toFhirR5Dosages(input)[0];
      expect(row.timing?.repeat?.count).toBe(2);
      expect(row.doseAndRate?.[0]).toMatchObject({ doseQuantity: { value: 50, unit: "mL" },
        rateQuantity: { value: 30, unit: "mL/h" } });
      const imported = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      if (source.includes("next day")) expect(imported.stages[0].start).toMatchObject({
        anchor: "treatment-day-start", displacement: { value: 1, unit: "d" }
      });
      else expect(imported.stages[0].start).toBeUndefined();
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([false, true])("keeps a sole infusion ceiling independent of the one-infusion default: %s", capped => {
    const source = "Infuse 100 mL over 30 minutes" + (capped ? ", up to 3 doses" : "");
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({
      administrationDuration: 30, administrationDurationUnit: "min" });
    const strictR5 = toFhirR5Dosages(parsed.fhirNext)[0];
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], strictR5]) {
      expect(row.timing?.repeat?.count).toBe(capped ? undefined : 1);
      expect(row.timing?.repeat?.countMax).toBe(capped ? 3 : undefined);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 100, unit: "mL" });
    }
    if (capped) for (const row of [parsed.fhir[0], strictR5]) {
      expect(row.timing?.repeat?._count?.extension).toContainEqual({
        url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
      });
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["Give 10 mg/kg/12h PO divided into 2 doses", 12, "h"],
    ["Give 10 mg/kg/12h in 2 divided doses PO", 12, "h"],
    ["Give 10 mg/kg/24h PO divided into 2 doses", 24, "h"],
    ["Give 10 mg/kg per day PO divided into 2 doses", 1, "d"],
    ["Give 10 mg/kg per 24 hours PO divided into 2 doses", 24, "h"],
    ["Give 10 mg / kg / 24 h PO divided into 2 doses", 24, "h"],
    ["Give 10mg / kg per 24 hours PO divided into 2 doses", 24, "h"],
    ["Give 10 mg/kg per 12 hours PO divided into 2 doses", 12, "h"],
    ["Give 10 mg/kg per 48 hours PO divided into 2 doses", 48, "h"],
    ["Give 10 mg/kg per 30 minutes PO divided into 2 doses", 30, "min"],
    ["Give 10 mg/kg per 1 week PO divided into 2 doses", 1, "wk"]
  ] as const)("divides the authored weight-based total over its original period: %s", (source, period, periodUnit) => {
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0]).toMatchObject({ dose: { value: 5, unit: "mg/kg" },
      schedule: { frequency: 2, period, periodUnit }, clinicalQuantity: { representation: "dose",
        numerator: { value: 10, unit: "mg" }, dividedDoseCount: 2, requiresPatientWeight: true,
        denominators: [{ value: 1, unit: "kg", dimension: "patient-mass" },
          { value: period, unit: periodUnit, dimension: "time" }] } });
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.doseAndRate).toHaveLength(1);
      expect(row.doseAndRate![0].doseQuantity).toMatchObject({ value: 5, unit: "mg/kg" });
      expect(row.doseAndRate![0].rateQuantity).toBeUndefined();
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period, periodUnit });
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["Give 10 mg/kg per 12 hours PO", 10 / 12, "mg/kg/h"],
    ["Give 10 mg / kg / 24 h PO", 10 / 24, "mg/kg/h"]
  ] as const)("keeps an undivided spaced weight rate dose-free: %s", (source, value, code) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.requiresPatientWeight).toBe(true);
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toBeUndefined();
      expect(row.doseAndRate?.[0].rateQuantity?.value).toBeCloseTo(value);
      expect(row.doseAndRate?.[0].rateQuantity?.code).toBe(code);
      expect(row.timing?.repeat?.frequency).toBeUndefined();
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("keeps a divided spaced weight total relative until the patient weight is supplied", () => {
    const source = "Give 10 mg/kg per 24 hours PO divided into 2 doses";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
      timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day };
    for (const dosage of [parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(calculateTotalUnits({ dosage, ...options })).toMatchObject({ totalUnits: 10, unit: "mg/kg" });
      expect(calculateTotalUnits({ dosage, ...options, patientWeightKg: 20 }))
        .toMatchObject({ totalUnits: 200, unit: "mg" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("executes an explicit 24-hour weight total in two elapsed half-day doses", () => {
    const source = "Give 10 mg/kg/24h PO divided into 2 doses";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC" };
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      expect(nextDueDoses(dosage, { ...query, limit: 2 })).toEqual([
        "2026-12-01T00:00:00+00:00", "2026-12-01T12:00:00+00:00"
      ]);
      for (const from of ["2026-12-01T00:00:00Z", "2026-12-01T12:00:00Z"])
        expect(calculateTotalUnits({ dosage, ...query, from, durationValue: 12,
          durationUnit: FhirPeriodUnit.Hour, patientWeightKg: 70 })).toMatchObject({ totalUnits: 350, unit: "mg" });
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 24,
        durationUnit: FhirPeriodUnit.Hour, patientWeightKg: 70 })).toMatchObject({ totalUnits: 700, unit: "mg" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("leaves a bare weight rate dose-free and keeps an independent infusion amount separate", () => {
    const bare = parsePublicSig("Give 10 mg/kg/12h PO");
    expect(bare.meta.canonical.clauses[0].dose).toBeUndefined();
    expect(bare.meta.canonical.clauses[0].clinicalQuantity?.representation).toBe("rate-quantity");
    expect(bare.fhir[0].doseAndRate?.[0].doseQuantity).toBeUndefined();
    expect(bare.fhir[0].timing?.repeat?.frequency).toBeUndefined();
    const independent = parsePublicSig("Infuse 20 mg at 0.1 mg/kg/hr in 2 divided doses");
    expect(independent.meta.canonical.clauses[0].dose).toEqual({ value: 10, unit: "mg" });
    expect(independent.fhir[0].doseAndRate?.[0]).toMatchObject({ doseQuantity: { value: 10, unit: "mg" },
      rateQuantity: { value: 0.1, unit: "mg/kg/h" } });
    expect(independent.fhir[0].timing?.repeat?.count).toBe(2);
    expect(independent.fhir[0].timing?.repeat?.period).toBeUndefined();
  });
});


describe("round57 route-owned infusion boundaries", () => {
  it.each(["100 mL/hr IV over 30 minutes", "Infuse 100 mL/hr IV over 30 minutes", "100 mL/hr, IV over 30 minutes", "100 mL/hr IV"])(
    "retains the existing IV route in %s", text => {
      const parsed = parsePublicSig(text), duration = text.includes("over");
      expect(parsed.meta.canonical.clauses).toHaveLength(1);
      const clause = parsed.meta.canonical.clauses[0];
      expect(clause.route?.code).toBe("47625008");
      expect(clause.clinicalQuantity).toMatchObject({ representation: "rate-quantity",
        numerator: { value: 100, unit: "mL" }, denominators: [{ value: 1, unit: "h" }] });
      expect(clause.clinicalQuantity?.administrationDuration).toEqual(duration ? { value: 30, unit: "min" } : undefined);
      for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
        expect(row.route?.coding?.some(coding => coding.code === "47625008")).toBe(true);
        expect(canonicalFromFhir(row).route?.code).toBe("47625008");
      }
    });
  it("joins a route-only infusion volume and comma-separated rate", () => {
    const parsed = parsePublicSig("500 mL IV, 100 mL/hr");
    expect(parsed.fhirNext.step?.[0].component[0].doseAndRate?.[0].rateQuantity)
      .toMatchObject({ value: 100, unit: "mL/h" });
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0]).toMatchObject({ dose: { value: 500, unit: "mL" },
      route: { code: "47625008" }, clinicalQuantity: { representation: "rate-quantity",
        numerator: { value: 100, unit: "mL" }, denominators: [{ value: 1, unit: "h" }] } });
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 500, unit: "mL" });
      expect(row.doseAndRate?.[0].rateQuantity).toMatchObject({ value: 100, unit: "mL/h" });
    }
  });
  it("keeps separately timed IV doses as separate administrations", () => {
    const parsed = parsePublicSig("Give 5 mg IV in the morning, 10 mg IV at night");
    expect(parsed.meta.canonical.clauses.map(clause => clause.dose?.value)).toEqual([5, 10]);
    expect(parsed.meta.canonical.clauses.map(clause => clause.schedule?.when)).toEqual([[EventTiming.Morning], [EventTiming.Night]]);
    expect(parsed.fhir).toHaveLength(2);
    expect(parsed.fhir.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([5, 10]);
  });
});


describe("round58 qualified rate ownership and Thai unit aliases", () => {
  it("retains an unlicensed qualified rate as source instead of an exact suffix rate", () => {
    const parsed = parsePublicSig("Infuse 500 mL, not more than 1000 units/hr");
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 500, unit: "mL" });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].additionalInstructions)
      .toEqual([{ text: "not more than 1000 units/hr", attachment: "administration" }]);
    expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod).toBeUndefined();
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhirNext.step).toHaveLength(1);
    expect(parsed.fhirNext.step[0].component).toHaveLength(1);
    for (const dose of [...parsed.fhir, ...parsed.fhirNext.step[0].component]) {
      expect(dose.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 500, unit: "mL" });
      for (const amount of dose.doseAndRate ?? []) {
        expect(amount.rateQuantity).toBeUndefined();
        expect(amount.rateRatio).toBeUndefined();
      }
      expect(JSON.stringify(dose)).toContain("not more than 1000 units/hr");
      expect(dose.additionalInstruction).toEqual([{ text: "not more than 1000 units/hr" }]);
    }
  });
  it("keeps an explicitly licensed approximate rate with its comparator", () => {
    const parsed = parsePublicSig("Infuse 500 mL at approximately 1000 units/hr");
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      numerator: { value: 1000, unit: "[iU]", comparator: "~" },
      denominators: [{ value: 1, unit: "h" }] });
    for (const dose of [parsed.fhir[0], parsed.fhirNext.step![0].component[0]]) {
      expect(dose.doseAndRate?.[0].rateQuantity).toMatchObject({ value: 1000, unit: "[iU]/h" });
      expectSimpleQuantityOperator(dose.doseAndRate?.[0].rateQuantity, "~");
    }
  });
  it.each(["tablet", "tablets", "เม็ด"])("folds a Thai spaced fraction with the existing %s alias", unit => {
    const parsed = parsePublicSig("กิน ๑ / ๒ " + unit);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 0.5, unit: "tab" });
    for (const dose of [parsed.fhir[0], parsed.fhirNext.step![0].component[0]])
      expect(dose.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 0.5, unit: "tab" });
  });
});


describe("round59 glued qualified fraction words", () => {
  it.each([
    ["~3 quarters of a", 0.75, "~"],
    [">=3 quarters of a", 0.75, ">="],
    ["~1/2", 0.5, "~"],
    ["about 3 quarters of a", 0.75, "~"],
    ["~0.75", 0.75, "~"]
  ] as const)("keeps the literal fractional rate and qualifier: %s mL per hour", (amount, value, comparator) => {
    const source = "Infuse " + amount + " mL per hour";
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved",
      numerator: { value, unit: "mL", comparator },
      denominators: [{ value: 1, unit: "h" }]
    });
    expect(parsed.meta.canonical.clauses[0].leftovers).toEqual([]);
    const saved = JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)));
    for (const row of [parsed.fhir[0], parsed.fhirNext.step![0].component[0], saved[0]]) {
      const rate = row.doseAndRate![0].rateQuantity;
      expect(rate).toMatchObject({ value, unit: "mL/h", code: "mL/h" });
      expect(getQuantityComparator(rate)).toBe(comparator);
    }
    const reopened = importCanonicalCourse(saved);
    const administration = reopened.stages[0].administrations[0];
    expect(administration.amounts?.[0].rate).toMatchObject({ value, unit: "mL/h", comparator });
  });
});


describe("round60 divided ranges beside independent infusion rates", () => {
  it.each([
    "Infuse 100–200 mL daily in 2 divided doses at 30 mL/hr",
    "Infuse 100–200 mL at 30 mL/hr daily in 2 divided doses"
  ])("divides the authored daily volume range while retaining the independent flow rate: %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ range: { low: 50, high: 100 }, unit: "mL" });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved", numerator: { value: 30, unit: "mL" },
      denominators: [{ value: 1, unit: "h" }],
    });
    const values = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))];
    for (const input of values) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ range: { low: { value: 50, unit: "mL" }, high: { value: 100, unit: "mL" } },
        rate: { value: 30, unit: "mL/h" } }]);
      expect(member.schedule!.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const query = { from: "2026-01-01T00:00:00Z", orderedAt: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      expect(nextDueDoses(input, query)).toEqual(["2026-01-01T08:00:00+00:00", "2026-01-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 200, unit: "mL", quantityKind: "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    const scalar = parsePublicSig("Infuse 100 mL daily in 2 divided doses at 30 mL/hr");
    expect(scalar.meta.canonical.course!.stages[0].administrations[0].amounts)
      .toMatchObject([{ quantity: { value: 50, unit: "mL" }, rate: { value: 30, unit: "mL/h" } }]);
  });
});

describe("round63 local timing and quantity ownership", () => {
  it.each([
    ["Take 1 tablet at 8 AM in the morning and at bedtime every day", [EventTiming["Before Sleep"]], ["08:00", "22:00"]],
    ["Take 1 tablet at 8 AM and in the morning and at bedtime every day", [EventTiming.Morning, EventTiming["Before Sleep"]], ["08:00", "09:00", "22:00"]]
  ] as const)("keeps only independently authored positions: %s", (source, events, clocks) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule?.when).toEqual(events);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
      timeZone: "UTC", limit: clocks.length * 2, eventClock: { MORN: "09:00", HS: "22:00" } };
    const expected = [1, 2].flatMap(day => clocks.map(clock => `2026-12-0${day}T${clock}:00+00:00`));
    for (const input of [parsed, parsed.meta.canonical.course!, parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))])
      expect(nextDueDoses(input, query)).toEqual(expected);
  });

  it.each([false, true])("keeps finite event-anchored divisions distinct from daily divisions (%s)", daily => {
    const parsed = parsePublicSig("Infuse 100 mL at 30 mL/hr" + (daily ? " daily" : "") +
      " in 2 divided doses in the morning and at bedtime");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 50, unit: "mL" });
    expect(clause.clinicalQuantity?.dividedDoseCount).toBe(2);
    expect(clause.schedule?.count).toBe(daily ? undefined : 2);
    expect(clause.schedule?.when).toEqual([EventTiming.Morning, EventTiming["Before Sleep"]]);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
      timeZone: "UTC", limit: 5, eventClock: { MORN: "09:00", HS: "22:00" } };
    const expected = ["2026-12-01T09:00:00+00:00", "2026-12-01T22:00:00+00:00",
      ...(daily ? ["2026-12-02T09:00:00+00:00", "2026-12-02T22:00:00+00:00", "2026-12-03T09:00:00+00:00"] : [])];
    for (const input of [parsed, parsed.meta.canonical.course!, parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))]) {
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: daily ? 300 : 100, unit: "mL" });
    }
  });

  it.each(["~500mL", "about 500 mL", "500mL"])("keeps a later source-only limit independent of the %s dose", amount => {
    const parsed = parsePublicSig("Infuse " + amount + ", not more than 1000 units/hr");
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 500, unit: "mL" });
    const comparator = amount === "500mL" ? undefined : "~";
    expect(parsed.meta.canonical.clauses[0].dose?.comparator).toBe(comparator);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].additionalInstructions)
      .toEqual([{ text: "not more than 1000 units/hr", attachment: "administration" }]);
    expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod).toBeUndefined();
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhirNext.step).toHaveLength(1);
    expect(parsed.fhirNext.step[0].component).toHaveLength(1);
    for (const row of [...parsed.fhir, ...parsed.fhirNext.step[0].component]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 500, unit: "mL" });
      expectSimpleQuantityOperator(row.doseAndRate?.[0].doseQuantity, comparator);
      for (const dose of row.doseAndRate ?? []) {
        expect(dose.rateQuantity).toBeUndefined();
        expect(dose.rateRatio).toBeUndefined();
      }
      expect(JSON.stringify(row)).toContain("not more than 1000 units/hr");
      expect(row.additionalInstruction).toEqual([{ text: "not more than 1000 units/hr" }]);
    }
    const licensed = parsePublicSig("Infuse " + amount + " at approximately 1000 units/hr");
    expect(licensed.meta.canonical.clauses[0].clinicalQuantity?.numerator)
      .toMatchObject({ value: 1000, unit: "[iU]", comparator: "~" });
  });

  it.each(["up to 3 doses", "for 3 doses"])("keeps a capped successor separate from its loading phase: %s", count => {
    const parsed = parsePublicSig("Take 1 tablet daily for 3 days, then 2 tablets " + count);
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    expect(parsed.meta.canonical.clauses.map(clause => clause.dose?.value)).toEqual([1, 2]);
    const [first, second] = parsed.meta.canonical.clauses;
    expect(first.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", duration: 3, durationUnit: "d" });
    expect(first.schedule?.count).toBeUndefined();
    expect(first.schedule?.countMax).toBeUndefined();
    expect(second.schedule?.count).toBe(count.startsWith("up") ? undefined : 3);
    expect(second.schedule?.countMax).toBe(count.startsWith("up") ? 3 : undefined);
    expect(parsed.fhir.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.fhirNext.step).toHaveLength(2);
  });

  it("keeps a built-in procedural action's immediate modifier under a custom code collision", () => {
    const options: ParseOptions = { instructionActionMap: { flush: { code: "rinse", procedural: false, display: "Flush" } } };
    for (const supplied of [undefined, options]) {
      const parsed = parsePublicSig("Apply 1 g cream daily; rinse immediately", supplied);
      expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(parsed.meta.canonical.clauses[0].schedule?.when).toBeUndefined();
      expect(parsed.fhir[0].timing?.repeat?.when).toBeUndefined();
      expect(parsed.longText).toMatch(/\brinse[;.]?\s+immediately\b/iu);
    }
    const immediate = parsePublicSig("Infuse 1 mL immediately", options);
    expect(immediate.meta.canonical.clauses[0].schedule?.when).toContain(EventTiming.Immediate);
  });
});

describe("round63 inherited next-day positions", () => {
  it.each([false, true])("keeps an inherited clock list within its authored day unless recurrence is explicit (%s)", daily => {
    const parsed = parsePublicSig("Take 1 tablet at 8 AM and 8 PM for 3 days, then take 2 tablets the next day" +
      (daily ? " at 8 AM and 8 PM every day" : " at the same times"));
    const schedule = parsed.meta.canonical.clauses[1].schedule!;
    expect(schedule.phaseStartReference).toBe("previous-phase-next-day");
    expect(schedule.timeOfDay).toEqual(["08:00:00", "20:00:00"]);
    expect(schedule.count).toBeUndefined();
    expect(schedule.duration).toBe(daily ? undefined : 1);
    expect(schedule.durationUnit).toBe(daily ? undefined : "d");
    const query = { orderedAt: "2026-11-01T00:00:00Z", from: "2026-11-01T00:00:00Z",
      timeZone: "UTC", limit: 9 };
    const due = nextDueDoses(parsed, query);
    const expected = [1, 2, 3, 4].flatMap(day =>
      ["08:00", "20:00"].map(clock => `2026-11-0${day}T${clock}:00+00:00`));
    if (daily) expected.push("2026-11-05T08:00:00+00:00");
    expect(due).toEqual(expected);
    expect(calculateTotalUnits({ dosage: parsed, ...query, durationValue: 5, durationUnit: "d" }).totalUnits)
      .toBe(daily ? 14 : 10);
  });
});

describe("round63 paired clock qualifiers", () => {
  it.each([
    ["Take 1 tablet at 8 AM in the morning and at 8 PM in the evening every day", false],
    ["Take 1 tablet in the morning at 8 AM and in the evening at 8 PM every day", false],
    ["Take 1 tablet at 8 PM in the evening and at 8 AM in the morning every day", false],
    ["Take 1 tablet at 8 AM and in the morning and at 8 PM in the evening every day", true]
  ] as const)("retains each clock's local daypart ownership: %s", (text, independentMorning) => {
    const parsed = parsePublicSig(text);
    expect(parsed.meta.canonical.clauses[0].schedule?.when)
      .toEqual(independentMorning ? [EventTiming.Morning] : undefined);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
      timeZone: "UTC", limit: independentMorning ? 6 : 4, eventClock: { MORN: "09:00", EVE: "18:00" } };
    const expected = [1, 2].flatMap(day =>
      ["08:00", ...(independentMorning ? ["09:00"] : []), "20:00"].map(clock => `2026-12-0${day}T${clock}:00+00:00`));
    for (const value of [parsed, parsed.meta.canonical.course!, parsed.fhirNext, JSON.parse(JSON.stringify(parsed.fhir))]) {
      expect(nextDueDoses(value, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: value, ...query, durationValue: 2, durationUnit: "d" }).totalUnits)
        .toBe(independentMorning ? 6 : 4);
    }
  });
});


describe("round65 supported quantity and successor ownership", () => {
  it.each(["saline slowly IV", "saline IV slowly"])("keeps manner separate from carrier material: %s", phrase => {
    const parsed = parsePublicSig("Infuse 20 mg in about 100 mL " + phrase + " over 30 minutes");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.clinicalQuantity?.carrierMaterial?.text).toBe("saline");
    expect(clause.dose).toEqual({ value: 20, unit: "mg" });
    expect(clause.clinicalQuantity?.rateNumerator).toEqual({ value: 100, unit: "mL", comparator: "~" });
    expect(clause.schedule).toMatchObject({ administrationDuration: 30, administrationDurationUnit: "min" });
    expect(parsed.longText).toContain("slowly");
  });
  it.each(["tablets/24 hours", "tablets / 24 hours", "tablets/24h"])("retains the complete maximum period in %s", period => {
    const source = "Take 1 tablet daily, max 2 " + period;
    const parsed = parsePublicSig(source), schedule = parsed.meta.canonical.clauses[0].schedule!;
    expect(schedule.maxDosePerPeriod).toEqual([{ amount: 2, unit: "tab", period: 24, periodUnit: "h" }]);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(schedule.evidence?.find(item => item.rule === "hpsg.lex.schedule.maximumDosePerPeriod")?.spans)
      .toContainEqual({ start: source.indexOf("max"), end: source.length, text: source.slice(source.indexOf("max")) });
    expect(parsed.fhir[0].maxDosePerPeriod).toMatchObject([{ numerator: { value: 2, unit: "tab" }, denominator: { value: 24, unit: "h" } }]);
  });
  it.each([false, true])("keeps an onset-only PRN successor free of unstated recurrence (%s)", prn => {
    const parsed = parsePublicSig("Take 1 tablet daily for 3 days, then from day 4 take 2 tablets" +
      (prn ? " as needed for pain" : ""));
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    const clause = parsed.meta.canonical.clauses[1];
    expect(clause.dose).toEqual({ value: 2, unit: "tab" });
    expect(clause.schedule).toMatchObject({ treatmentStartOffsetDays: 3, phaseStartReference: "treatment-day-start" });
    expect(clause.schedule?.frequency).toBe(prn ? undefined : 1);
    expect(clause.schedule?.period).toBe(prn ? undefined : 1);
    expect(clause.schedule?.periodUnit).toBe(prn ? undefined : "d");
    expect(clause.schedule?.timingCode).toBeUndefined();
    if (prn) expect(clause.prn).toMatchObject({ enabled: true, reason: { text: "pain" } });
    for (const row of [parsed.fhir[1], parsed.fhirNext.step![1].component[0]])
      expect(row.timing?.repeat?.frequency).toBe(prn ? undefined : 1);
  });
});

describe("round65 preparation and application sites", () => {
  it.each([",", ";"])("keeps each action's independently authored site across %s", separator => {
    const source = "Rinse the skin" + separator + " apply 1 g to the rash";
    const options: ParseOptions = { instructionActionMap: { flush: { code: "rinse", procedural: false, display: "Flush" } } };
    for (const supplied of [undefined, options]) {
      const parsed = parsePublicSig(source, supplied), clause = parsed.meta.canonical.clauses[0];
      expect(parsed.meta.canonical.clauses).toHaveLength(1);
      expect(clause.dose).toEqual({ value: 1, unit: "g" });
      expect(clause.site?.text).toBe("rash");
      expect(clause.site?.coding).toBeUndefined();
      expect(clause.instructionGraph?.actions.find(action => action.predicate.lemma === "rinse")?.args)
        .toContainEqual(expect.objectContaining({ role: "site", normalized: "skin" }));
      for (const value of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const text = formatSig(value, "long");
        expect(text).toMatch(/rinse the skin/iu);
        expect(text).toMatch(/apply 1 g to the rash/iu);
        expect(text.match(/skin/giu)).toHaveLength(1);
        expect(text.match(/rash/giu)).toHaveLength(1);
      }
      expect(parsed.fhir[0].site?.text).toBe("rash");
    }
  });
  it("retains the site of standalone cleansing and the existing shared-site preparation", () => {
    const standalone = parsePublicSig("Rinse the skin");
    expect(standalone.meta.canonical.clauses[0].method?.text).toBe("Rinse");
    expect(standalone.meta.canonical.clauses[0].site?.text).toBe("skin");
    const shared = parsePublicSig("wash affected area then apply thin layer bid");
    expect(shared.longText).toBe("Wash the affected area; then apply a thin layer twice daily to the affected area.");
    expect(shared.meta.canonical.clauses[0].site?.text).toBe("affected area");
    expect(shared.meta.canonical.clauses[0].schedule?.frequency).toBe(2);
  });
});


it.each(["tablet/2 nights", "tablet / 2 nights"])("round67 retains the complete night maximum advice: %s", denominator => {
  const source = "Take 1 tablet daily, maximum 1 " + denominator;
  const parsed = parsePublicSig(source), clause = parsed.meta.canonical.clauses[0];
  expect(clause.additionalInstructions).toContainEqual(expect.objectContaining({ text: "maximum 1 " + denominator }));
  expect(clause.schedule?.maxDosePerPeriod).toBeUndefined();
  expect(clause.schedule?.when).toBeUndefined();
  for (const row of [parsed.fhir[0], parsed.fhirNext.step![0].component[0]]) {
    expect(row.maxDosePerPeriod).toBeUndefined();
    expect(row.additionalInstruction?.map(value => value.text).join(" ")).toContain("maximum 1 " + denominator);
  }
});


describe("round68 active biologic quantity and authored decimal maximum", () => {
  it.each([false, true])("keeps the active IU dose beside its carrier with configured unit=%s", configured => {
    const options: ParseOptions | undefined = configured ? { unitMap: { iu: "[iU]" } } : undefined;
    const parsed = parsePublicSig("Give 1000 IU in 50 mL over 1 hour", options);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 1000, unit: "[iU]" });
    expect(clause.clinicalQuantity?.projectedDose).toMatchObject({ value: 1000, unit: "[iU]" });
    expect(clause.clinicalQuantity?.rateNumerator).toMatchObject({ value: 50, unit: "mL" });
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1000, code: "[iU]" });
      expect(row.doseAndRate?.[0].rateRatio?.numerator).toMatchObject({ value: 50, code: "mL" });
      expect(row.doseAndRate?.[0].rateRatio?.denominator).toMatchObject({ value: 1, code: "h" });
    }
  });

  it.each(["mL/1.5 hours", "mL per 1.5 hours"])("retains the authored decimal maximum period: %s", units => {
    const parsed = parsePublicSig("Take 5 mL every 2 hours, max 10 " + units);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 5, unit: "mL" });
    expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod)
      .toEqual([{ amount: 10, unit: "mL", period: 1.5, periodUnit: "h" }]);
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]])
      expect(row.maxDosePerPeriod).toEqual([expect.objectContaining({
        numerator: expect.objectContaining({ value: 10, code: "mL" }),
        denominator: expect.objectContaining({ value: 1.5, code: "h" })
      })]);
  });
});

describe("round69 selected infusion head and sequential durations", () => {
  it.each([
    { source: "Infuse 0.1 mg/kg/hr for 2 hours, then 0.05 mg/kg/hr for 4 hours", field: "rate", values: [0.1, 0.05], unit: "mg/kg/h" },
    { source: "Infuse 7 mg/hr for 2 hours, then 3.5 mg/hr for 4 hours", field: "rate", values: [7, 3.5], unit: "mg/h" },
    { source: "Infuse 14 mg over 2 hours, then 14 mg over 4 hours", field: "quantity", values: [14, 14], unit: "mg" }
  ])("preserves both finite administrations and their independent amounts: $source", ({ source, field, values, unit }) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (let index = 0; index < 2; index += 1) {
      const clause = parsed.meta.canonical.clauses[index];
      expect(clause.method?.coding?.code).toBe("764794000");
      expect(clause.schedule).toMatchObject({
        count: 1, administrationDuration: index === 0 ? 2 : 4,
        administrationDurationUnit: "h"
      });
      expect(clause.schedule?.duration).toBeUndefined();
    }
    const options = {
      orderedAt: "2026-12-01T08:00:00Z", from: "2026-12-01T08:00:00Z",
      timeZone: "UTC", patientWeightKg: 70, limit: 5
    };
    const views = [
      importCanonicalCourse(parsed.fhirNext),
      JSON.parse(JSON.stringify(parsed.fhir)) as typeof parsed.fhir,
      JSON.parse(JSON.stringify(parsed.fhirNext)) as typeof parsed.fhirNext,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))) as FhirDosage[]
    ];
    for (const dosage of views) {
      const original = JSON.stringify(dosage);
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(2);
      for (let index = 0; index < 2; index++) {
        const amount = stages[index].administrations[0].amounts[0];
        expect(field === "rate" ? amount.rate : amount.quantity).toMatchObject({ value: values[index], unit });
      }
      expect(calculateTotalUnits({
        ...options, dosage, durationValue: 1, durationUnit: "d"
      })).toMatchObject({ totalUnits: 28, unit: "mg", quantityKind: "scheduled" });
      expect(nextDueDoses(dosage, options)).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-01T10:00:00+00:00"
      ]);
      expect(JSON.stringify(dosage)).toBe(original);
    }
  });

  it("keeps a recurring or PRN mass infusion free of an invented once cap", () => {
    for (const suffix of ["daily", "as needed for pain"]) {
      const parsed = parsePublicSig("Infuse 14 mg over 2 hours " + suffix);
      const schedule = parsed.meta.canonical.clauses[0].schedule;
      expect(schedule).toMatchObject({ administrationDuration: 2, administrationDurationUnit: "h" });
      expect(schedule?.count).toBeUndefined();
      expect(schedule?.duration).toBeUndefined();
    }
  });

  it("does not give an inherited oral head administration-duration ownership", () => {
    const parsed = parsePublicSig("Take 14 mg over 2 hours, then 14 mg over 4 hours");
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    for (let index = 0; index < 2; index += 1) {
      const clause = parsed.meta.canonical.clauses[index];
      expect(clause.method?.text).toBe("Take");
      expect(clause.schedule).toMatchObject({ duration: index === 0 ? 2 : 4, durationUnit: "h" });
      expect(clause.schedule?.administrationDuration).toBeUndefined();
      expect(clause.schedule?.count).toBeUndefined();
    }
    const compactDaily = parsePublicSig("Take 3 mg/day for 3 days, then 2 mg/day for 3 days");
    // The daily denominator owns dose cadence, never an infusion run time.
    expect(compactDaily.fhirNext.renderedInstruction).toBe("Take 3 mg/day for 3 days, then 2 mg/day for 3 days");
    expect(compactDaily.meta.canonical.clauses).toHaveLength(2);
    for (const [index, clause] of compactDaily.meta.canonical.clauses.entries()) {
      expect(clause.dose).toMatchObject({ value: index === 0 ? 3 : 2, unit: "mg" });
      expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", duration: 3, durationUnit: "d" });
      expect(clause.clinicalQuantity?.representation).not.toBe("rate-quantity");
      expect(clause.schedule?.administrationDuration).toBeUndefined();
      expect(clause.schedule?.count).toBeUndefined();
    }
    for (const input of [compactDaily.meta.canonical.course!, compactDaily.fhir, compactDaily.fhirNext]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      for (const [index, stage] of stages.entries()) {
        expect(stage.administrations).toHaveLength(1);
        const member = stage.administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: index === 0 ? 3 : 2, unit: "mg" });
        expect(member.amounts?.[0].rate).toBeUndefined();
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d",
          courseLength: { value: 3 } });
        const courseLength = member.schedule?.recurrence?.courseLength;
        expect(courseLength?.code ?? courseLength?.unit).toBe("d");
        expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      }
    }
  });

  it("preserves explicit divided daily totals under the inherited oral head", () => {
    const parsed = parsePublicSig(
      "Take 30 mg daily in 3 divided doses for 3 days, then 15 mg daily in 3 divided doses for 3 days"
    );
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    for (let index = 0; index < 2; index += 1) {
      const clause = parsed.meta.canonical.clauses[index];
      expect(clause.method?.text).toBe("Take");
      expect(clause.dose).toMatchObject({ value: index === 0 ? 10 : 5, unit: "mg" });
      expect(clause.schedule).toMatchObject({
        frequency: 3, period: 1, periodUnit: "d", duration: 3, durationUnit: "d"
      });
      expect(clause.schedule?.administrationDuration).toBeUndefined();
      expect(clause.schedule?.count).toBeUndefined();
    }
    expect(calculateTotalUnits({
      dosage: parsed, orderedAt: "2026-12-01T08:00:00Z", from: "2026-12-01T08:00:00Z",
      timeZone: "UTC", durationValue: 6, durationUnit: "d"
    })).toMatchObject({ totalUnits: 135, unit: "mg" });
  });
});

describe("round69 selected administration duration ownership", () => {
  it.each([
    { source: "Infuse 14 mg over 2 hours", method: "Infuse", borrowed: "mix", code: "infuse", elapsed: 2 },
    { source: "Take 14 mg over 2 hours", method: "Take", borrowed: "infuse", code: "take", elapsed: undefined }
  ])("retains the selected duration license despite a distinct code collision: $source", ({ source, method, borrowed, code, elapsed }) => {
    const options: ParseOptions = { instructionActionMap: { "custom-procedure": {
      ...getMedicationInstructionAction(borrowed)!, code, display: "Custom procedure", aliases: []
    } } };
    for (const supplied of [undefined, options]) {
      const parsed = parsePublicSig(source, supplied);
      expect(parsed.meta.canonical.clauses[0].method?.text).toBe(method);
      for (const clause of [parsed.meta.canonical.clauses[0],
        ...[parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]].map(row => canonicalFromFhir(row))]) {
        expect(clause.dose).toMatchObject({ value: 14, unit: "mg" });
        expect(clause.schedule?.administrationDuration).toBe(elapsed);
        expect(clause.schedule?.administrationDurationUnit).toBe(elapsed === undefined ? undefined : "h");
        expect(clause.schedule?.duration).toBe(elapsed === undefined ? 2 : undefined);
      }
      expect(parsed.input).toBe(source);
    }
  });
});


describe("round70 compact minute clocks", () => {
  it.each([["8:30am", "08:30:00"], ["8:30pm", "20:30:00"]])(
    "retains the authored minute and meridiem in %s", (clock, expected) => {
      const parsed = parsePublicSig("Take 1 tablet at " + clock);
      expect(parsed.meta.canonical.clauses[0].schedule?.timeOfDay).toEqual([expected]);
      expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toEqual([expected]);
      expect(parsed.fhirNext.step[0].component[0].timing?.repeat?.timeOfDay).toEqual([expected]);
    });
});


describe("round72 reviewed quantity and onset ownership", () => {
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [
    structuredClone(parsed.meta.canonical.course!),
    JSON.parse(JSON.stringify(parsed.fhir)) as FhirDosage[],
    JSON.parse(JSON.stringify(parsed.fhirNext)) as typeof parsed.fhirNext,
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))) as FhirDosage[]
  ];

  it("retains an authored divided count beside an explicit next-day onset", () => {
    const parsed = parsePublicSig("Infuse 100 mL at 30 mL/hr in 2 divided doses starting the next day at 08:00 and 20:00");
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.dividedDoseCount).toBe(2);
    const options = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 5 };
    for (const dosage of views(parsed)) {
      const before = JSON.stringify(dosage);
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 50, unit: "mL" });
      expect(member.schedule?.recurrence?.count).toBe(2);
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(nextDueDoses(dosage, options)).toEqual([
        "2026-12-02T08:00:00+00:00", "2026-12-02T20:00:00+00:00"
      ]);
      expect(JSON.stringify(dosage)).toBe(before);
    }
    const untimed = parsePublicSig("Infuse 100 mL over 2 hours in 2 divided doses starting the next day");
    for (const dosage of views(untimed)) {
      const recurrence = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.count).toBe(2);
      expect(recurrence?.frequency).toBeUndefined();
      expect(recurrence?.clocks).toBeUndefined();
      expect(nextDueDoses(dosage, options)).toEqual([]);
    }
  });

  it.each([
    ["50 to 100", "mL/hr", "Infuse at"], ["50–100", "mL/hr", "Infuse at"],
    ["50-100", "mL/hr", "Infuse at"], ["between 50 and 100", "mL/hr", "Infuse"],
    ["between 50 and 100", "mL/hr", "Infuse at"],
  ])("retains both endpoints of a headed infusion rate range: %s %s (%s)", (range, unit, head) => {
    const source = head + " " + range + " " + unit;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].raw.text).toBe(source);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved",
      numerator: { range: { low: 50, high: 100 }, unit: "mL", dimension: "volume" },
      denominators: [{ value: 1, unit: "h", dimension: "time" }]
    });
    expect(parsed.meta.canonical.clauses[0].dose).toBeUndefined();
    for (const dosage of views(parsed)) {
      const before = JSON.stringify(dosage), course = importCanonicalCourse(dosage);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts[0].rateRange).toMatchObject({
        low: { value: 50, unit: "mL/h" }, high: { value: 100, unit: "mL/h" }
      });
      expect(member.amounts[0].quantity).toBeUndefined();
      expect(member.amounts[0].range).toBeUndefined();
      expect(member.amounts[0].rate).toBeUndefined();
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "roundtrip" })).toContain(range + " " + unit);
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir[0].doseAndRate?.[0].rateRange).toMatchObject({
        low: { value: 50, code: "mL/h" }, high: { value: 100, code: "mL/h" }
      });
      expect(projected.fhirNext.step?.[0].component?.[0].doseAndRate?.[0].rateRange).toMatchObject({
        low: { value: 50, code: "mL/h" }, high: { value: 100, code: "mL/h" }
      });
      expect(JSON.stringify(dosage)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
    const exact = parsePublicSig("Infuse at 100 mL/hr");
    for (const dosage of views(exact)) {
      const rate = importCanonicalCourse(dosage).stages[0].administrations[0].amounts?.[0].rate;
      expect(rate).toMatchObject({ value: 100, unit: "mL/h",
        system: "http://unitsofmeasure.org", code: "mL/h" });
    }
  });

  it("review3f retains a rate range and its independently authored infusion duration", () => {
    const source = "Infuse at 50 to 100 mL/hr over 2 hours", parsed = parsePublicSig(source);
    for (const dosage of views(parsed)) {
      const before = JSON.stringify(dosage), course = importCanonicalCourse(dosage);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts[0].rateRange).toMatchObject({
        low: { value: 50, unit: "mL/h" }, high: { value: 100, unit: "mL/h" }
      });
      expect(member.amounts[0].quantity).toBeUndefined();
      expect(member.amounts[0].rate).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceDuration).toBe(2);
      expect(member.schedule?.recurrence?.occurrenceDurationUnit).toBe("h");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("retains a complete weighted rate range without inventing a scalar administration", () => {
    const source = "Infuse at 0.05 to 0.1 mcg/kg/min", parsed = parsePublicSig(source);
    const saved = JSON.stringify(parsed), clause = parsed.meta.canonical.clauses[0];
    expect(clause.raw.text).toBe(source);
    expect(clause.dose).toBeUndefined();
    expect(clause.clinicalQuantity).toMatchObject({ representation: "rate-quantity", status: "resolved",
      numerator: { range: { low: 0.05, high: 0.1 }, unit: "ug", dimension: "mass" },
      denominators: [{ value: 1, unit: "kg", dimension: "patient-mass" },
        { value: 1, unit: "min", dimension: "time" }], requiresPatientWeight: true });
    expect(clause.clinicalQuantity?.projectedDose).toBeUndefined();
    for (const dosage of views(parsed)) {
      const before = JSON.stringify(dosage), course = importCanonicalCourse(dosage);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts[0].rateRange).toMatchObject({
        low: { value: 0.05, unit: "ug/kg/min" }, high: { value: 0.1, unit: "ug/kg/min" }
      });
      expect(member.amounts[0].quantity).toBeUndefined();
      expect(member.amounts[0].range).toBeUndefined();
      expect(member.amounts[0].rate).toBeUndefined();
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.period).toBeUndefined();
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "roundtrip" }))
        .toContain("0.05 to 0.1 mcg/kg/min");
      expect(JSON.stringify(dosage)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("locates every clock on the next civil day after the predecessor occurrence", () => {
    const parsed = parsePublicSig("Take 1 tablet at 22:00 and take 2 tablets the next day at 06:00 and 08:00");
    const options = { orderedAt: "2026-12-01T23:00:00Z", from: "2026-12-01T23:00:00Z", timeZone: "UTC", limit: 5 };
    for (const dosage of views(parsed)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, options)).toEqual([
        "2026-12-02T22:00:00+00:00", "2026-12-03T06:00:00+00:00", "2026-12-03T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 5, unit: "tab" });
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each(["take about 2", "about 2", "take about 2 tablets"])("keeps an approximate continued dose beside its timing reference: %s", continuation => {
    const parsed = parsePublicSig("Take 1 tablet at 8 AM and 8 PM for 3 days, then " + continuation + " at the same times");
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    expect(parsed.meta.canonical.clauses[1].dose).toMatchObject({ value: 2, unit: "tab", comparator: "~" });
    for (const dosage of views(parsed)) {
      const member = importCanonicalCourse(dosage).stages[1].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(getQuantityComparator(member.amounts[0].quantity)).toBe("~");
      expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
      expect(nextDueDoses(dosage, { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-04T00:00:00Z", timeZone: "UTC", limit: 2 }))
        .toEqual(["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00"]);
    }
  });

  it("keeps independent heads excluded from unit inheritance and preserves route-licensed quantities", () => {
    const changed = parsePublicSig("Take 1 tablet at 8 AM and 8 PM for 3 days, then give about 2 at the same times");
    // Give owns its own qualified Amount. PreviousTime identifies the
    // earlier clocks, but the new head cannot borrow Take's medication unit.
    expect(changed.meta.canonical.clauses).toHaveLength(2);
    expect(changed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    const second = changed.meta.canonical.clauses[1];
    expect(second.method?.text).toBe("Give");
    expect(second.dose).toMatchObject({ value: 2, comparator: "~" });
    expect(second.dose?.unit).toBeUndefined();
    expect(second.schedule).toBeUndefined();
    expect(second.provisionalSchedule?.timeOfDay).toEqual(["08:00:00", "20:00:00"]);
    expect(second.additionalInstructions?.map(row => row.text)).toEqual(["at the same times"]);
    expect(changed.warnings.some(text => text.includes("Confirm its unit"))).toBe(true);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-04T00:00:00Z", timeZone: "UTC" };
    for (const dosage of views(changed)) {
      const value = importCanonicalCourse(dosage).stages[1].administrations[0].amounts[0].quantity;
      expect(value?.unit).toBeUndefined();
      expect(value?.value).toBe(2);
      expect(getQuantityComparator(value)).toBe("~");
      expect(nextDueDoses(dosage, { ...query, limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
    const route = parsePublicSig("Take about 2 tablets by mouth").meta.canonical.clauses[0];
    expect(route.dose).toMatchObject({ value: 2, unit: "tab", comparator: "~" });
    expect(route.route?.code).toBe("26643006");
  });

  it.each(["mL/.5 hours", "mL/0.5 hours", "mL/.5h"])("retains the unsupported fractional rate ceiling in %s", units => {
    const constraint = "no more than 50 " + units, parsed = parsePublicSig("Infuse 100 mL, " + constraint);
    for (const dosage of views(parsed)) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(member.amounts?.[0].rate).toBeUndefined();
      expect(member.limits).toBeUndefined();
      for (const locale of ["en", "th"])
        expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" }).toLowerCase()).toContain(constraint.toLowerCase());
    }
    expect(parsed.fhir[0].additionalInstruction?.map(instruction => instruction.text)).toContain(constraint);
  });
});

describe("round74 dated NEXT and inherited administration duration", () => {
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [
    structuredClone(parsed.meta.canonical.course!),
    JSON.parse(JSON.stringify(parsed.fhir)) as FhirDosage[],
    JSON.parse(JSON.stringify(parsed.fhirNext)) as typeof parsed.fhirNext,
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))) as FhirDosage[]
  ];

  it.each([false, true])("uses a dated open origin but retains finite counted completion (%s)", counted => {
    const source = "Take 1 tablet daily at 20:00 starting 2026-11-23" +
      (counted ? " for 2 doses" : "") + ", then take 2 tablets at 08:00 the next morning";
    const parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, { orderedAt: "2026-11-23T00:00:00Z", from: "2026-11-23T00:00:00Z",
        timeZone: "UTC", limit: 5 })).toEqual(counted ? [
          "2026-11-23T20:00:00+00:00", "2026-11-24T20:00:00+00:00", "2026-11-25T08:00:00+00:00"
        ] : ["2026-11-23T20:00:00+00:00", "2026-11-24T08:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([false, true])("removes only a derived end when inherited Infuse owns the duration (%s)", authoredEnd => {
    const source = "Infuse 100 mL over 2 hours starting 2026-11-22 at 08:00, then from 2026-11-23 " +
      "100 mL over 1 day weekly at 09:00" + (authoredEnd ? " through 2026-12-01" : "");
    const parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const repeat = course.stages[1].administrations[0].schedule?.recurrence;
      expect(repeat?.calendarWindow).toMatchObject({ start: "2026-11-23" });
      expect(repeat?.calendarWindow?.end).toBe(authoredEnd ? "2026-12-01" : undefined);
      expect(repeat?.occurrenceDuration).toBe(1);
      expect(repeat?.occurrenceDurationUnit).toBe("d");
      expect(repeat?.courseLength).toBeUndefined();
      expect(nextDueDoses(input, { orderedAt: "2026-11-22T00:00:00Z", from: "2026-11-22T00:00:00Z",
        timeZone: "UTC", limit: 4 })).toEqual([
          "2026-11-22T08:00:00+00:00", "2026-11-23T09:00:00+00:00", "2026-11-30T09:00:00+00:00",
          ...(!authoredEnd ? ["2026-12-07T09:00:00+00:00"] : [])
        ]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("round76 lexical quantity ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each(["over an hour", "over 1 hour", "within an hour"])(
    "keeps the administered volume separate from its complete maximum period: %s", period => {
      const source = "Infuse 100 mL IV, no more than 50 mL " + period;
      const parsed = parsePublicSig(source), clause = parsed.meta.canonical.clauses[0];
      expect(clause.dose).toEqual({ value: 100, unit: "mL" });
      expect(clause.schedule?.maxDosePerPeriod).toEqual([{ amount: 50, unit: "mL", period: 1, periodUnit: "h" }]);
      expect(parsed.meta.leftoverText).toBeUndefined();
      const r6 = fresh(parsed.fhirNext), saved = fresh(toFhirR5Dosages(r6));
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), r6, saved]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
        expect(member.amounts?.[0].rate).toBeUndefined();
      }
      for (const row of [...parsed.fhir, ...saved]) expect(row.maxDosePerPeriod)
        .toMatchObject([{ numerator: { value: 50, unit: "mL" }, denominator: { value: 1, unit: "h" } }]);
      expect(r6.step[0].component[0].safety?.doseLimit)
        .toMatchObject([{ scope: "period", valueQuantity: { value: 50, unit: "mL" }, period: { value: 1, unit: "h" } }]);
      expect(parsed.input).toBe(source);
    });

  it.each(["Take .25-.5 mg daily", "Take .25–.5 mg daily", "Take .25—.5 mg daily",
    "Take .25-0.5 mg daily", "Take .25 -.5 mg daily", "รับประทาน .25-.5 มิลลิกรัม วันละครั้ง",
    "รับประทาน .๒๕–.๕มิลลิกรัม วันละครั้ง"])(
    "keeps both leading-decimal range endpoints: %s", source => {
      const parsed = parsePublicSig(source);
      expect(parsed.meta.canonical.clauses).toHaveLength(1);
      expect(parsed.meta.canonical.clauses[0].dose).toEqual({ range: { low: 0.25, high: 0.5 }, unit: "mg" });
      expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const r6 = fresh(parsed.fhirNext), saved = fresh(toFhirR5Dosages(r6));
      for (const row of [...parsed.fhir, ...r6.step[0].component, ...saved]) {
        expect(row.doseAndRate?.[0].doseQuantity).toBeUndefined();
        expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 0.25, unit: "mg" }, high: { value: 0.5, unit: "mg" } });
      }
      expect(parsed.input).toBe(source);
    });

  it("keeps sentence periods separate from a compact leading-decimal range", () => {
    const parsed = parsePublicSig("Take .25-.5 mg daily. Do not drive.");
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ range: { low: 0.25, high: 0.5 }, unit: "mg" });
    expect(parsed.longText).toContain("Do not drive");
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it.each(["~", "≈", "around"])("keeps a %s-qualified clock out of scalar dose fallback", qualifier => {
    const source = "Take " + qualifier + " 8 PM", parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].dose).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].schedule?.timeOfDay).toEqual(["20:00:00"]);
    for (const row of [...parsed.fhir, ...parsed.fhirNext.step[0].component]) expect(row.doseAndRate).toBeUndefined();
    expect(parsed.input).toBe(source);
  });

  it("retains a qualified medication amount beside an independent clock", () => {
    const parsed = parsePublicSig("Take ~ 8 mg at 8 PM");
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 8, unit: "mg", comparator: "~" });
    expect(parsed.meta.canonical.clauses[0].schedule?.timeOfDay).toEqual(["20:00:00"]);
  });
});


it.each([["mL/hour", 1], ["mL/.5 hours", 0.5]] as const)(
  "round76 keeps an oral cumulative maximum with its authored %s period", (unit, period) => {
    const parsed = parsePublicSig("Take 5 mL as needed, no more than 10 " + unit);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.amounts?.[0].rate).toBeUndefined();
      expect(member.limits).toMatchObject([{ scope: "period", amount: { value: 10, unit: "mL" }, period: { value: period, unit: "h" } }]);
    }
  });


it.each([
  ["by mouth", undefined],
  ["custom oral route", { routeMap: { "custom oral route": RouteCode["Oral route"] } }],
] as const)("round76 keeps the cumulative cap under a typed %s route", (route, options) => {
  const parsed = parsePublicSig("Give 5 mL " + route + ", no more than 10 mL/hour", options);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(member.amounts?.[0].rate).toBeUndefined();
    expect(member.limits).toMatchObject([
      { scope: "period", amount: { value: 10, unit: "mL" }, period: { value: 1, unit: "h" } }
    ]);
  }
});

it("round76 retains a daily cumulative volume ceiling under the infusion head", () => {
  const parsed = parsePublicSig("Infuse 100 mL IV, no more than 500 mL/day");
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
    expect(member.amounts?.[0].rate).toBeUndefined();
    expect(member.limits).toMatchObject([
      { scope: "period", amount: { value: 500, unit: "mL" }, period: { value: 1, unit: "d" } }
    ]);
  }
});


describe("round77 clocked coded course endings", () => {
  it.each([["10:00", "10:00"], ["8:30pm", "20:30"]])("retains the authored %s without inventing a dated end", (clock, normalizedClock) => {
    const ending = "until " + clock + " next visit";
    const parsed = parsePublicSig("Take 1 tablet daily " + ending);
    const instruction = parsed.meta.canonical.clauses[0].additionalInstructions![0];
    expect(instruction.text).toBe(ending);
    expect(instruction.coding).toMatchObject({ code: "1287351008", display: "Until next appointment" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      for (const locale of ["en", "th"]) {
        const sentences = formatSig(input, "long", { locale, realizationMode: "normalized" }).split(/\.\s+/u);
        expect(sentences[0]).toMatch(locale === "en" ? /once daily/u : /วันละ(?:\s*1\s*)?ครั้ง/u);
        expect(sentences[0]).not.toContain(clock);
        expect(sentences[1]).toContain(locale === "th" ? normalizedClock : clock);
        expect(sentences[1]).toMatch(locale === "en" ? /appointment|visit/iu : /นัดครั้งถัดไป/u);
      }
      const administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1 });
      expect(administration.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(administration.schedule?.recurrence?.clocks).toBeUndefined();
      expect(administration.schedule?.recurrence?.calendarWindow).toBeUndefined();
    }
  });
});


describe("round78 next-day onset and complete clinical cap ownership", () => {
  it.each(["starting on the next day", "starting the next day"])(
    "keeps %s open after its first clock", onset => {
      const parsed = parsePublicSig("Take 1 tablet at 8 AM " + onset);
      const schedule = parsed.meta.canonical.clauses[0].schedule!;
      expect(schedule).toMatchObject({ phaseStartReference: "treatment-day-start", treatmentStartOffsetDays: 1,
        timeOfDay: ["08:00:00"] });
      expect(schedule.count).toBeUndefined();
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
        expect(nextDueDoses(input, { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z",
          timeZone: "UTC", limit: 2 })).toEqual(["2026-01-02T08:00:00+00:00", "2026-01-03T08:00:00+00:00"]);
      }
    });

  it.each(["tablets/24h", "tablets per 24 hours"])("retains the cumulative %s limit after Give", unit => {
    const parsed = parsePublicSig("Give 1 tablet, maximum 3 " + unit);
    expect(parsed.fhir[0].maxDosePerPeriod).toMatchObject([{
      numerator: { value: 3, unit: "tab" }, denominator: { value: 24, unit: "h" }
    }]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.amounts?.[0].rate).toBeUndefined();
      expect(member.limits).toMatchObject([
        { scope: "period", amount: { value: 3, unit: "tab" }, period: { value: 24, unit: "h" } }
      ]);
    }
  });

  it.each(["until the next appointment at 8 AM", "until 8 AM the next appointment", "until the next appointment"])(
    "keeps %s outside the recurring cadence", ending => {
      const parsed = parsePublicSig("Take 1 tablet daily " + ending);
      const clocked = ending.includes("8 AM");
      const instruction = parsed.meta.canonical.clauses[0].additionalInstructions![0];
      expect(instruction.text).toBe(clocked ? ending : "Until next appointment");
      expect(instruction.coding?.code).toBe("1287351008");
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        expect(member.schedule?.recurrence?.calendarWindow).toBeUndefined();
        for (const locale of ["en", "th"]) {
          const rendered = formatSig(input, "long", { locale, realizationMode: "normalized" });
          const sentences = rendered.split(/\.\s+/u);
          expect(sentences[0]).toMatch(locale === "en" ? /once daily/u : /วันละ(?:\s*1\s*)?ครั้ง/u);
          expect(sentences[0]).not.toContain("8 AM");
          expect(sentences[1]).toContain(locale === "en" ? "appointment" : "นัดครั้งถัดไป");
          expect(sentences[1].includes("8 AM")).toBe(clocked && locale === "en");
          if (clocked && locale === "th") expect(sentences[1]).toContain("เวลา 08:00");
        }
      }
    });
});


describe("round80 dated single-administration duration ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (source: ReturnType<typeof parsePublicSig>) => [source.meta.canonical.course!,
    fresh(source.fhir), fresh(source.fhirNext), fresh(toFhirR5Dosages(source.fhirNext))];
  const query = { orderedAt: "2026-11-22T00:00:00Z", from: "2026-11-22T00:00:00Z", timeZone: "UTC", limit: 4 };

  it.each([["over", "08:00"], ["for", "08:00"], ["over", "8 AM in the morning"]] as const)(
    "gives the selected elapsed administration one dated clock (%s, %s)", (introducer, clock) => {
    const parsed = parsePublicSig("Infuse 100 mL " + introducer + " 2 hours starting 2026-11-22 at " + clock);
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 2,
        occurrenceDurationUnit: "h", clocks: ["08:00:00"] });
      expect(nextDueDoses(input, query)).toEqual(["2026-11-22T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 100, unit: "mL" });
    }
  });

  it.each(["daily", "for 3 days", "through 2026-11-24", "and in the morning"])("retains independently recurring infusion slots (%s)", cadence => {
    const parsed = parsePublicSig("Infuse 100 mL over 2 hours starting 2026-11-22 at 08:00 " + cadence);
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      const morning = cadence === "and in the morning";
      const config = { ...query, eventClock: { MORN: "11:00" }, limit: morning ? 6 : 3 };
      expect(nextDueDoses(input, config)).toEqual(morning ? [
        "2026-11-22T08:00:00+00:00", "2026-11-22T11:00:00+00:00",
        "2026-11-23T08:00:00+00:00", "2026-11-23T11:00:00+00:00",
        "2026-11-24T08:00:00+00:00", "2026-11-24T11:00:00+00:00"
      ] : ["2026-11-22T08:00:00+00:00", "2026-11-23T08:00:00+00:00", "2026-11-24T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...config, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: morning ? 600 : 300, unit: "mL" });
    }
  });

  it("keeps a fresh wire count absence authoritative for an already structured clock recurrence", () => {
    const note = { url: "urn:clinical:infusion-note", valueString: "retained" };
    const row: FhirDosage = { method: { text: "Infuse" }, extension: [note],
      doseAndRate: [{ doseQuantity: { value: 100, unit: "mL" } }], timing: { repeat: {
        duration: 2, durationUnit: FhirPeriodUnit.Hour, timeOfDay: ["08:00:00"],
        boundsPeriod: { start: "2026-11-22" }
      } } };
    const r6 = fresh(toDosageDetails([row]));
    for (const input of [[fresh(row)], r6, fresh(toFhirR5Dosages(r6))]) {
      const before = fresh(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2026-11-22T08:00:00+00:00", "2026-11-23T08:00:00+00:00"]);
      expect(input).toEqual(before);
    }
    expect(toFhirR5Dosages(r6)[0].extension).toContainEqual(note);
  });
});


describe("qualified maximum and omitted-unit ownership", () => {
  it.each([
    [", ", "no more than 4 tablets daily"], [", ", "not more than 4 tablets daily"],
    [", ", "no more than 4 tablets per day"], [", ", "maximum 4 tablets daily"],
    ["; ", "no more than 4 tablets daily"], [" ", "no more than 4 tablets daily"],
    [" and ", "no more than 4 tablets daily"], [", and ", "no more than 4 tablets daily"]
  ])("keeps %s%s with the existing PRN administration", (separator, limit) => {
      const parsed = parsePublicSig("Take 1 tablet every 4 hours as needed" + separator + limit);
      expect(parsed.meta.canonical.clauses).toHaveLength(1);
      expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 1, unit: "tab" });
      expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({
        period: 4, periodUnit: "h", maxDosePerPeriod: [{ amount: 4, unit: "tab", period: 1, periodUnit: "d" }]
      });
      for (const row of [...parsed.fhir, ...toFhirR5Dosages(parsed.fhirNext)]) {
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.asNeeded).toBe(true);
        expect(row.maxDosePerPeriod).toMatchObject([
          { numerator: { value: 4, unit: "tab" }, denominator: { value: 1, unit: "d" } }
        ]);
      }
    }
  );

  it.each(["then take", "then", "and take", "or"])("keeps %s as a new comparative daily administration", connector => {
    const parsed = parsePublicSig("Take 1 tablet daily, " + connector + " at most 2 tablets daily");
    expect(parsed.meta.canonical.clauses.map(clause => clause.dose)).toEqual([
      { value: 1, unit: "tab" }, { value: 2, unit: "tab", comparator: "<=" }
    ]);
    for (const clause of parsed.meta.canonical.clauses) {
      expect(clause.schedule?.maxDosePerPeriod).toBeUndefined();
      expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });

  it.each([
    ["no more than", "mg/6h"], ["no more than", "mg per 6h"],
    ["no more than", "mg per 6 hours"], ["not more than", "mg/6h"],
    ["maximum", "mg/6h"]
  ])("keeps the %s compact or spaced %s ceiling on its medication", (lead, unitPeriod) => {
    const source = "Give 5 mg IV q2h, " + lead + " 10 " + unitPeriod;
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 5, unit: "mg" });
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({
      period: 2, periodUnit: "h", maxDosePerPeriod: [
        { amount: 10, unit: "mg", period: 6, periodUnit: "h" }
      ]
    });
    for (const row of [...parsed.fhir, ...toFhirR5Dosages(parsed.fhirNext)]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 5, unit: "mg" });
      expect(row.doseAndRate?.[0].rateQuantity).toBeUndefined();
      expect(row.doseAndRate?.[0].rateRatio).toBeUndefined();
      expect(row.timing?.repeat).toMatchObject({ period: 2, periodUnit: "h" });
      expect(row.maxDosePerPeriod).toMatchObject([
        { numerator: { value: 10, unit: "mg" }, denominator: { value: 6, unit: "h" } }
      ]);
    }
  });

  it.each(["not more than", "no more than"])("keeps the one-tablet PRN dose distinct from its daily %s limit", lead => {
    const parsed = parsePublicSig("Take 1 tablet as needed for pain, " + lead + " 4 tablets per day");
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 1, unit: "tab" });
    expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod)
      .toEqual([{ amount: 4, unit: "tab", period: 1, periodUnit: "d" }]);
    for (const row of [...parsed.fhir, ...toFhirR5Dosages(parsed.fhirNext)]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.asNeeded).toBe(true);
      expect(row.maxDosePerPeriod).toMatchObject([
        { numerator: { value: 4, unit: "tab" }, denominator: { value: 1, unit: "d" } }
      ]);
    }
  });

  it.each([
    ["every 6 hours", { period: 6, periodUnit: "h" }],
    ["q6h", { period: 6, periodUnit: "h" }],
    ["BID", { frequency: 2, period: 1, periodUnit: "d" }]
  ] as const)("keeps a qualified daily volume cap on the %s administration", (cadence, schedule) => {
    const parsed = parsePublicSig("Give 1 mL " + cadence + ", no more than 3 mL per 24 hours");
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 1, unit: "mL" });
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({
      ...schedule, maxDosePerPeriod: [{ amount: 3, unit: "mL", period: 24, periodUnit: "h" }]
    });
    for (const row of [...parsed.fhir, ...toFhirR5Dosages(parsed.fhirNext)]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "mL" });
      expect(row.doseAndRate?.[0].rateQuantity).toBeUndefined();
      expect(row.doseAndRate?.[0].rateRatio).toBeUndefined();
      expect(row.timing?.repeat).toMatchObject(schedule);
      expect(row.timing?.repeat?.duration).toBeUndefined();
      expect(row.maxDosePerPeriod).toMatchObject([
        { numerator: { value: 3, unit: "mL" }, denominator: { value: 24, unit: "h" } }
      ]);
    }
  });

  it.each([
    ["Infuse 100 mL, no greater than 50 mL over 1 hour", 100, "mL", 50, 1],
    ["Give 5 mg IV, maximum 10 mg per 2 hours", 5, "mg", 10, 2],
  ] as const)("keeps the administered amount and cumulative limit distinct: %s", (source, dose, unit, cap, period) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: dose, unit });
    expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod)
      .toEqual([{ amount: cap, unit, period, periodUnit: "h" }]);
    for (const row of [...parsed.fhir, ...toFhirR5Dosages(parsed.fhirNext)]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: dose, unit });
      expect(row.doseAndRate?.[0].rateRatio).toBeUndefined();
      expect(row.timing?.repeat?.duration).toBeUndefined();
      expect(row.maxDosePerPeriod).toMatchObject([
        { numerator: { value: cap, unit }, denominator: { value: period, unit: "h" } }
      ]);
    }
  });

  it.each(["after", "in"])("keeps approximation on an omitted-unit dose %s a measured interval", lead => {
    const parsed = parsePublicSig("Take 1 tablet now, then about 2 " + lead + " 6 hours");
    expect(parsed.meta.canonical.clauses[1].dose).toEqual({ value: 2, unit: "tab", comparator: "~" });
    expect(parsed.meta.canonical.clauses[1].schedule?.administrationOffsetMinutes).toBe(360);
    expectSimpleQuantityOperator(parsed.fhirNext.step[1].component[0].doseAndRate?.[0].doseQuantity, "~");
  });
});

describe("comparator-prefixed leading decimal source tokenization", () => {
  it.each(["~", "≈", ">=", "<=", "≥", "≤"] as const)(
    "does not split the decimal point after %s in a compact dose rate", operator => {
      const text = "Infuse " + operator + ".1mcg/kg/min";
      const tokens = lexInput(text);
      expect(tokens.map(token => token.original)).toEqual([
        "Infuse", operator + ".1mcg/kg/min"
      ]);
      expect(tokens[1].sourceStart).toBe(7);
      expect(tokens[1].sourceEnd).toBe(text.length);
      expect(tokens.every(token => token.original !== ".")).toBe(true);
    }
  );

  it("still separates ordinary sentence punctuation after leading-decimal rates", () => {
    const text = "Infuse .1mcg/kg/min. Monitor BP.";
    const tokens = lexInput(text);
    expect(tokens[1].original).toBe(".1mcg/kg/min");
    expect(tokens[2].original).toBe(".");
    expect(tokens.slice(3).some(token => token.lower === "monitor")).toBe(true);
  });
});


describe("round77 leading decimals after clause separators", () => {
  it.each([",", ";"])("keeps the decimal and separator in compact %s directions", separator => {
    const source = "1 tab AM" + separator + ".5 tab PM";
    const tokens = scanSurfaceTokens(source);
    expect(tokens.map(token => token.original)).toEqual(["1", "tab", "AM", separator, ".5", "tab", "PM"]);
    expect(tokens[3].kind).toBe(SurfaceTokenKind.Separator);
    expect(tokens[4]).toMatchObject({ kind: SurfaceTokenKind.Text, start: 9, end: 11 });
    expect(lexInput(source).find(token => token.sourceStart === 9)).toMatchObject({ value: 0.5 });
  });
});


describe("explicit maximum ownership beside a trailing route", () => {
  it.each(["maximum", "max."])("keeps the %s amount as a period cap under trailing IV", lead => {
    const source = "Give 2 mg every 15 minutes as needed, " + lead + " 6 mg per hour IV";
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 2, unit: "mg" });
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({
      period: 15, periodUnit: "min", maxDosePerPeriod: [{ amount: 6, unit: "mg", period: 1, periodUnit: "h" }]
    });
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mg" });
      expect(member.amounts?.[0].rate).toBeUndefined();
      expect(member.asNeeded).toBe(true);
      expect(member.schedule?.recurrence).toMatchObject({ period: 15, periodUnit: "min" });
      expect(member.limits).toMatchObject([
        { scope: "period", amount: { value: 6, unit: "mg" }, period: { value: 1, unit: "h" } }
      ]);
    }
    for (const row of [...parsed.fhir, ...toFhirR5Dosages(parsed.fhirNext)]) {
      expect(row.route?.coding?.[0].code).toBe(RouteCode["Intravenous route"]);
      expect(row.doseAndRate?.[0].rateQuantity).toBeUndefined();
      expect(row.doseAndRate?.[0].rateRatio).toBeUndefined();
    }
  });
});


describe("qualified minute infusion durations", () => {
  it.each([["about 30m", 30], ["about 30 min", 30], ["about one and a half m", 1.5]] as const)(
    "keeps %s on its rate administration", (duration, amount) => {
      const source = "Infuse 100 mL/hr for " + duration, parsed = parsePublicSig(source);
      expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({
        administrationDuration: amount, administrationDurationUnit: "min", administrationDurationComparator: "~", count: 1
      });
      for (const row of [...parsed.fhir, ...toFhirR5Dosages(parsed.fhirNext)]) {
        expect(row.doseAndRate?.[0].rateQuantity).toMatchObject({ value: 100, unit: "mL/h" });
        expect(row.doseAndRate?.[0].doseQuantity).toBeUndefined();
        expect(row.asNeeded).not.toBe(true);
        const quantity = row.timing?.repeat?.extension?.find(extension =>
          extension.url === TIMING_ADMINISTRATION_DURATION_EXTENSION_URL)?.valueQuantity;
        expect(quantity).toMatchObject({ value: amount, code: "min" });
        expect(getQuantityComparator(quantity)).toBe("~");
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
    }
  );
});


describe("declared biological units and explicit dose prohibitions", () => {
  it.each(["[iU] per hour", "[iU]/h", "IU per hour", "units/hour"])(
    "preserves the typed biological activity rate in %s", units => {
      const source = "Infuse 2 " + units, parsed = parsePublicSig(source);
      expect(parsed.input).toBe(source);
      const clause = parsed.meta.canonical.clauses[0];
      expect(clause.dose).toBeUndefined();
      expect(clause.clinicalQuantity).toMatchObject({
        representation: "rate-quantity", status: "resolved",
        numerator: { value: 2, unit: "[iU]", dimension: "biologic-activity" },
        denominators: [{ value: 1, unit: "h", dimension: "time" }]
      });
      for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0],
        toFhirR5Dosages(parsed.fhirNext)[0]]) {
        expect(row.doseAndRate).toHaveLength(1);
        expect(row.doseAndRate![0].doseQuantity).toBeUndefined();
        expect(row.doseAndRate![0].rateQuantity).toMatchObject({ value: 2, unit: "[iU]/h" });
      }
    });

  it.each(["do not exceed", "maximum", "max."])(
    "retains %s as a cumulative cap when the administered amount is omitted", lead => {
      const source = "Take as needed for pain; " + lead + " 2 tablets daily";
      const parsed = parsePublicSig(source), clause = parsed.meta.canonical.clauses[0];
      expect(parsed.input).toBe(source);
      expect(clause.dose).toBeUndefined();
      expect(clause.prn?.enabled).toBe(true);
      expect(clause.schedule?.frequency).toBeUndefined();
      expect(clause.schedule?.maxDosePerPeriod).toEqual([
        { amount: 2, unit: "tab", period: 1, periodUnit: "d" }
      ]);
      for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
        expect(row.doseAndRate).toBeUndefined();
        expect(row.maxDosePerPeriod).toMatchObject([{
          numerator: { value: 2, unit: "tab" }, denominator: { value: 1, unit: "d" }
        }]);
      }
      expect(parsed.fhirNext.step[0].component[0].safety?.doseLimit).toMatchObject([{
        scope: "period", valueQuantity: { value: 2, unit: "tab" }, period: { value: 1, unit: "d" }
      }]);
    });
});


describe("postfix clinical guards beside typed dose limits", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const cases = [
    { locale: "en", dose: "Take 2 tablets q4h", guard: "if SBP > 160", prefix: "If SBP > 160, take 2 tablets q4h",
      joins: [" ", ", ", " and "], quantity: "no more than 4 tablets/day", occurrence: "no more than 4 doses per day" },
    { locale: "th", dose: "รับประทาน 2 เม็ด ทุก 4 ชั่วโมง", guard: "ถ้า SBP > 160", prefix: "ถ้า SBP > 160 ให้รับประทาน 2 เม็ด ทุก 4 ชั่วโมง",
      joins: [" ", ", ", " และ "], quantity: "ไม่เกิน 4 เม็ดต่อวัน", occurrence: "ไม่เกิน 4 ครั้งต่อวัน" }
  ].flatMap(language => (["quantity", "occurrence"] as const).flatMap(kind => [
    ...language.joins.map(join => ({ locale: language.locale, kind,
      source: language.dose + " " + language.guard + join + language[kind] })),
    { locale: language.locale, kind, source: language.prefix + " " + language[kind] }
  ]));

  cases.push({ locale: "en", kind: "occurrence",
    source: "Take 2 tablets q4h if SBP > 160 and no more than 4 times per day" });

  it.each(cases)("keeps $locale $kind ownership in $source", ({ locale, kind, source }) => {
    const parsed = parsePublicSig(source, { locale });
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toFhirR5Dosages(parsed.fhirNext))]) {
      const before = fresh(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
      expect(member.schedule?.recurrence).toMatchObject({ period: 4, periodUnit: "h" });
      if (kind === "quantity") {
        expect(member.limits).toMatchObject([
          { scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } }
        ]);
        expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      } else {
        expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 4, period: 1, periodUnit: "d" });
        expect(member.limits).toBeUndefined();
      }
      const query = { dosage: input, from: "2026-01-01T00:00:00Z", orderedAt: "2026-01-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day };
      expect(calculateTotalUnits({ ...query, evaluateCondition: () => true }).totalUnits)
        .toBe(kind === "quantity" ? 4 : 8);
      let calls = 0;
      expect(calculateTotalUnits({ ...query, evaluateCondition: () => { calls++; return false; } }).totalUnits).toBe(0);
      expect(calls).toBeGreaterThan(0);
      expect(input).toEqual(before);
    }
  });

  it.each([
    ["Take 2 tablets q4h if SBP no more than 160 maximum 4 tablets/day", "en"],
    ["รับประทาน 2 เม็ด ทุก 4 ชั่วโมง ถ้า SBP ไม่เกิน 160 ไม่เกิน 4 เม็ดต่อวัน", "th"]
  ])("keeps the measurement comparison inside its predicate: %s", (source, locale) => {
    const parsed = parsePublicSig(source, { locale });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "le", value: 160 });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.limits).toMatchObject([
        { scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } }
      ]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });


  it.each([
    { source: "Take 2 tablets q4h only if pain persists max 4 tablets per day", locale: "en", quantity: true,
      predicate: { kind: "state", name: "pain persists", expected: true } },
    { source: "รับประทาน 2 เม็ด ทุก 4 ชั่วโมง เฉพาะเมื่อมีไข้ ไม่เกิน 4 เม็ดต่อวัน", locale: "th", quantity: true,
      predicate: { kind: "state", name: "ไข้", expected: true } },
    { source: "Take 2 tablets q4h unless dizzy no more than 4 doses/day", locale: "en", quantity: false,
      predicate: { kind: "not", condition: { kind: "state", name: "dizzy", expected: true } } },
    { source: "Take 2 tablets q4h unless dizzy no more than 4 doses per day", locale: "en", quantity: false,
      predicate: { kind: "not", condition: { kind: "state", name: "dizzy", expected: true } } }
  ])("keeps an explicitly licensed state guard beside its cap: $source", ({ source, locale, quantity, predicate }) => {
    const parsed = parsePublicSig(source, { locale });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject(predicate);
      expect(member.asNeeded).not.toBe(true);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 4, periodUnit: "h" });
      if (quantity) {
        expect(member.limits).toMatchObject([
          { scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } }
        ]);
      } else {
        expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 4, period: 1, periodUnit: "d" });
        expect(member.limits).toBeUndefined();
      }
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([
    ["4 doses/day", "en", 1, "d"], ["4 doses per day", "en", 1, "d"],
    ["4 doses/24h", "en", 24, "h"], ["4 doses per 24 hours", "en", 24, "h"],
    ["4 ครั้ง/วัน", "th", 1, "d"], ["4 ครั้งต่อวัน", "th", 1, "d"],
    ["4 ครั้ง/24 ชั่วโมง", "th", 24, "h"], ["4 ครั้ง / 24 ชั่วโมง", "th", 24, "h"]
  ] as const)("keeps the occurrence noun and recurring period in %s", (limit, locale, period, periodUnit) => {
    const source = (locale === "en" ? "Take 2 tablets q4h PRN pain max "
      : "รับประทาน 2 เม็ด ทุก 4 ชั่วโมง เมื่อปวด ไม่เกิน ") + limit;
    const parsed = parsePublicSig(source, { locale });
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toFhirR5Dosages(parsed.fhirNext))]) {
      const before = fresh(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.asNeeded).toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(member.limits).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({
        period: 4, periodUnit: "h", occurrenceCap: { max: 4, period, periodUnit }
      });
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, from: "2026-01-01T00:00:00Z", orderedAt: "2026-01-01T00:00:00Z",
        timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 16, unit: "tab", quantityKind: "maximum" });
      expect(input).toEqual(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("authored fixed-rate numeric periods", () => {
  it.each([
    ["Infuse 100 mL per hour", 1, "h", 200],
    ["Infuse 100 mL per 1 hour", 1, "h", 200],
    ["Infuse 100 mL per 2 hours", 2, "h", 100],
    ["Infuse 100 mL/2h", 2, "h", 100],
    ["Infuse 100 mL per 30 minutes", 30, "min", 400],
    ["Infuse 100 mL per 0.5 hour", 0.5, "h", 400]
  ] as const)("retains the rate numerator and numeric period without a scalar dose: %s", (source, period, unit, totalUnits) => {
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const ratio = { numerator: { value: 100, unit: "mL" }, denominator: { value: period, unit } };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", numerator: { value: 100, unit: "mL" },
      denominators: [{ value: period, unit, dimension: "time" }]
    });
    for (const course of [parsed.meta.canonical.course!, importCanonicalCourse(parsed.fhir),
        importCanonicalCourse(parsed.fhirNext)]) {
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const amounts = course.stages[0].administrations[0].amounts;
      expect(amounts).toHaveLength(1);
      expect(amounts?.[0].quantity).toBeUndefined();
      if (period === 1) expect(amounts?.[0].rate).toMatchObject({ value: 100, unit: "mL/h" });
      else expect(amounts?.[0].rateRatio).toMatchObject(ratio);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(() => calculateTotalUnits({ dosage: course, from: "2027-01-01T00:00:00Z",
        orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        durationValue: 2, durationUnit: FhirPeriodUnit.Hour })).toThrow("duration per infusion");
    }
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhirNext.step[0].component).toHaveLength(1);
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.doseAndRate).toHaveLength(1);
      expect(row.doseAndRate?.[0].doseQuantity).toBeUndefined();
      if (period === 1) expect(row.doseAndRate?.[0].rateQuantity).toMatchObject({ value: 100, unit: "mL/h" });
      else {
        expect(row.doseAndRate?.[0].rateRatio).toMatchObject(ratio);
        expect(row.doseAndRate?.[0].rateQuantity).toBeUndefined();
      }
      expect(row.timing?.repeat?.duration).toBeUndefined();
      expect(row.maxDosePerPeriod).toBeUndefined();
    }
    const timed = parsePublicSig(source + " over 2 hours");
    for (const dosage of [timed.meta.canonical.course!, timed.fhir, timed.fhirNext]) {
      expect(calculateTotalUnits({ dosage, from: "2027-01-01T00:00:00Z",
        orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        durationValue: 2, durationUnit: FhirPeriodUnit.Hour })).toMatchObject({ totalUnits, unit: "mL" });
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});


describe("registered infusion-duration ownership", () => {
  it.each([
    ["Infuse 100 mL in 1 hour daily for 2 days", 1, "h", 2, 200],
    ["Infuse 100 mL over 1 hour daily for 2 days", 1, "h", 2, 200],
    ["Infuse 100 mL IV in 30 minutes daily for 3 days", 30, "min", 3, 300]
  ] as const)("separates the licensed runtime and finite treatment course: %s", (source, runtime, runtimeUnit, days, totalUnits) => {
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({
      administrationDuration: runtime, administrationDurationUnit: runtimeUnit,
      frequency: 1, period: 1, periodUnit: "d", duration: days, durationUnit: "d"
    });
    expect(parsed.meta.canonical.clauses[0].schedule?.administrationOffsetMinutes).toBeUndefined();
    for (const course of [parsed.meta.canonical.course!, importCanonicalCourse(parsed.fhir),
        importCanonicalCourse(parsed.fhirNext)]) {
      expect(course.stages).toHaveLength(1);
      const administration = course.stages[0].administrations[0];
      expect(administration.amounts?.[0]).toMatchObject({
        quantity: { value: 100, unit: "mL" },
        rateRatio: { numerator: { value: 100, unit: "mL" }, denominator: { value: runtime, unit: runtimeUnit } }
      });
      expect(administration.schedule?.recurrence).toMatchObject({
        occurrenceDuration: runtime, occurrenceDurationUnit: runtimeUnit,
        courseLength: { value: days }, frequency: 1, period: 1, periodUnit: "d"
      });
      expect(["d", "days"]).toContain(administration.schedule?.recurrence?.courseLength?.unit);
      expect(calculateTotalUnits({ dosage: course, from: "2027-01-01T00:00:00Z",
        orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", durationValue: 5, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits, unit: "mL" });
    }
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.timing?.repeat).toMatchObject({
        duration: runtime, durationUnit: runtimeUnit, boundsDuration: { value: days, code: "d" }
      });
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 100, unit: "mL" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("retains one-infusion duration and an ordinary delayed tablet as distinct meanings", () => {
    const infusion = parsePublicSig("Infuse 100 mL in 1 hour");
    expect(infusion.meta.canonical.clauses[0].schedule).toMatchObject({
      administrationDuration: 1, administrationDurationUnit: "h", count: 1
    });
    expect(infusion.meta.canonical.clauses[0].schedule?.administrationOffsetMinutes).toBeUndefined();
    const tablet = parsePublicSig("Take 1 tablet in 1 hour");
    expect(tablet.meta.canonical.clauses[0].schedule).toMatchObject({ administrationOffsetMinutes: 60, count: 1 });
    expect(tablet.meta.canonical.clauses[0].schedule?.administrationDuration).toBeUndefined();
    expect(nextDueDoses(tablet.fhirNext, { from: "2027-01-01T00:00:00Z",
      orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 })).toEqual(["2027-01-01T01:00:00+00:00"]);
  });
});


describe("complete numeric quantities and maximum periods", () => {
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];

  it("retains an independent coded ratio period without inventing an administration duration", async () => {
    const { administrationFromClause } = await import("../src/canonical/compile");
    const source: FhirDosage = { text: "Authored dose and rate", doseAndRate: [{
      doseQuantity: { value: 100, unit: "mL", code: "mL", system: "urn:example:local-volume", id: "active" },
      rateRatio: { numerator: { value: 100, unit: "mL", code: "mL", system: "http://unitsofmeasure.org", id: "rate" },
        denominator: { value: 2, unit: "h", code: "h", system: "http://unitsofmeasure.org" } }
    }] };
    const before = JSON.stringify(source), clause = canonicalFromFhir(source);
    expect(clause.clinicalQuantity?.administrationDuration).toBeUndefined();
    const native = administrationFromClause(clause);
    expect(native.amounts?.[0]).toMatchObject({
      quantity: { value: 100, unit: "mL", code: "mL", system: "urn:example:local-volume" },
      rateRatio: { numerator: { value: 100, unit: "mL" }, denominator: { value: 2, unit: "h" } }
    });
    expect(native.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
    expect(canonicalToFhir(clause).doseAndRate?.[0].rateRatio?.denominator).toMatchObject({ value: 2, code: "h" });
    const retained = importCanonicalCourse([source]).stages[0].administrations[0].amounts![0];
    expect(retained.quantity?.id).toBe("active");
    expect(retained.rateRatio?.numerator?.id).toBe("rate");
    expect(JSON.stringify(source)).toBe(before);
  });

  it.each(["one and three quarters of an hour", "one and three quarters hours"])(
    "keeps the complete mixed duration %s", duration => {
      const source = "Infuse 100 mL over " + duration, parsed = parsePublicSig(source), before = JSON.stringify(parsed);
      for (const value of views(parsed)) {
        const member = importCanonicalCourse(value).stages[0].administrations[0];
        expect(member.amounts?.[0]).toMatchObject({ quantity: { value: 100, unit: "mL" },
          rateRatio: { numerator: { value: 100, unit: "mL" }, denominator: { value: 1.75, unit: "h" } } });
        expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 1.75, occurrenceDurationUnit: "h" });
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(before);
    });

  it.each(["2days", "2day", "2d"])("uses the registered day unit in a weight-rate denominator: %s", period => {
    const source = "Infuse 5 mcg/kg/" + period, parsed = parsePublicSig(source);
    for (const value of views(parsed)) {
      const member = importCanonicalCourse(value).stages[0].administrations[0];
      expect(member.amounts?.[0].rate).toMatchObject({ value: 2.5, unit: "ug/kg/d" });
      expect(member.amounts?.[0].quantity).toBeUndefined();
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["1 -2mg", "1 -2 mg", "1 –2mg", "1 —2mg"])("keeps both range endpoints and the attached unit: %s", dose => {
    const source = "Take " + dose + " daily", parsed = parsePublicSig(source);
    for (const value of views(parsed)) {
      const member = importCanonicalCourse(value).stages[0].administrations[0];
      expect(member.amounts?.[0].range).toMatchObject({ low: { value: 1, unit: "mg" }, high: { value: 2, unit: "mg" } });
      expect(member.amounts?.[0].quantity).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["per night", "/night", "per 2 nights"])("keeps a daypart occurrence maximum as complete advice: %s", period => {
    const source = "Take 1 tablet at bedtime as needed, maximum 2 doses " + period, parsed = parsePublicSig(source);
    for (const value of views(parsed)) {
      const member = importCanonicalCourse(value).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toEqual([EventTiming["Before Sleep"]]);
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(member.limits).toContainEqual(expect.objectContaining({ count: 2, scope: "period", text: "maximum 2 doses " + period }));
      expect(member.safety?.requiresReview).toBe(true);
      expect(formatSig(value, "long", { locale: "en", realizationMode: "normalized" })
        .split("maximum 2 doses " + period)).toHaveLength(2);
      expect(nextDueDoses(value, { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
        timeZone: "UTC", limit: 3 })).toEqual(["2026-12-01T22:00:00+00:00", "2026-12-02T22:00:00+00:00", "2026-12-03T22:00:00+00:00"]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["100 mL / 2 h", "100 mL / 2h", "100 mL /2h", "100 mL/2h"])("keeps a complete comma-separated rate with its active volume: %s", rate => {
    const source = "500 mL IV, " + rate, parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const value of views(parsed)) {
      const course = importCanonicalCourse(value);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]).toMatchObject({ quantity: { value: 500, unit: "mL" },
        rateRatio: { numerator: { value: 100, unit: "mL" }, denominator: { value: 2, unit: "h" } } });
      expect(member.route?.coding?.[0].code).toBe("47625008");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});


describe("elapsed ceiling and decimal range ownership", () => {
  it.each(["per", "within"])("keeps an independently trailing ceiling %s two hours", periodLead => {
    const source = `Infuse 100 mL IV, no more than 200 mL ${periodLead} 2 hours`;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 100, unit: "mL" } }]);
      expect(members[0].amounts?.[0].rate).toBeUndefined();
      expect(members[0].amounts?.[0].rateRatio).toBeUndefined();
      expect(members[0].limits).toMatchObject([{ scope: "period",
        amount: { value: 200, unit: "mL" }, period: { value: 2, unit: "h" } }]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["Infuse 100 mL IV at no more than 200 mL per 2 hours", true, 100],
    ["Infuse no more than 200 mL per 2 hours IV", true, undefined],
    ["Infuse 100 mL IV, no more than 50 mL/hr", false, 100]
  ] as const)("retains independently licensed flow constraints in %s", (source, ratio, volume) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      if (volume === undefined) expect(member.amounts?.[0].quantity).toBeUndefined();
      else expect(member.amounts?.[0].quantity).toMatchObject({ value: volume, unit: "mL" });
      if (ratio) expect(member.amounts?.[0].rateRatio).toMatchObject({
        numerator: { value: 200, unit: "mL", comparator: "<=" }, denominator: { value: 2, unit: "h" }
      });
      else expect(member.amounts?.[0].rate).toMatchObject({ value: 50, unit: "mL/h", comparator: "<=" });
      expect(member.limits?.some(limit => limit.scope === "period") ?? false).toBe(false);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["0.25 –.5mL", "0.25 –.5 mL", "0.25\u00a0–.5 mL",
    "0.25– 0.5mL", "0.25– 0.5 mL", "0.25- .5mL", "0.25— .5 mL"])(
    "keeps both fractional endpoints and the unit span in %s", quantity => {
    const source = `Take ${quantity} daily`, parsed = parsePublicSig(source);
    const tokens = lexInput(source), range = tokens.find(token => token.kind === "NUMBER_RANGE")!;
    const unit = tokens.find(token => token.original === "mL")!;
    expect(range).toMatchObject({ low: 0.25, high: 0.5, sourceStart: 5,
      sourceEnd: source.indexOf(".5") + 2 });
    expect(source.slice(range.sourceStart, range.sourceEnd)).toBe(quantity.slice(0, quantity.indexOf("mL")).trimEnd());
    expect(source.slice(unit.sourceStart, unit.sourceEnd)).toBe("mL");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].range).toMatchObject({
        low: { value: 0.25, unit: "mL" }, high: { value: 0.5, unit: "mL" }
      });
      expect(members[0].amounts?.[0].quantity).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("fixed amount and rate denominator ownership", () => {
  it.each(["Take 5 mg per day", "Take 5 mg/day", "Take 5 mg daily", "Give 5 mg per day by mouth"])(
    "keeps an unmarked daily mass amount as the scalar dose: %s", source => {
      const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mg" });
        expect(members[0].amounts?.[0].rate).toBeUndefined();
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };
        expect(nextDueDoses(input, query)).toEqual(["2026-12-01T09:00:00+00:00", "2026-12-02T09:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 10, unit: "mg" });
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(before);
    }
  );

  it.each(["Infuse 5 mg per hour", "Infuse 5 mg per day", "Infuse 10 mg per 2 days", "Give 5 mg per hour"])(
    "does not turn a rate-owned phrase into a daily dose: %s", source => {
      const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0]?.quantity).toBeUndefined();
        expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
        if (source.endsWith("hour")) {
          expect(members[0].amounts?.[0]?.rate).toMatchObject({ value: 5, unit: "mg/h" });
        } else if (source.includes("2 days")) {
          expect(members[0].amounts?.[0]?.rateRatio).toMatchObject({
            numerator: { value: 10, unit: "mg", system: "http://unitsofmeasure.org", code: "mg" },
            denominator: { value: 2, unit: "d", system: "http://unitsofmeasure.org", code: "d" }
          });
        } else {
          expect(members[0].amounts?.[0]?.rate).toMatchObject({
            value: 5, unit: "mg/d", system: "http://unitsofmeasure.org", code: "mg/d"
          });
        }
        expect(members[0].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
        expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(before);
    }
  );

  it.each(["Take 0.25–0.5 mg per day", "Give 0.25–0.5 mg/day by mouth"])(
    "preserves the full daily dose range before rate ownership: %s", source => {
      const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
      const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].range).toMatchObject({
          low: { value: 0.25, unit: "mg" }, high: { value: 0.5, unit: "mg" }
        });
        expect(members[0].amounts?.[0].quantity).toBeUndefined();
        expect(members[0].amounts?.[0].rate).toBeUndefined();
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(nextDueDoses(input, query)).toEqual(["2026-12-01T09:00:00+00:00", "2026-12-02T09:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 1, unit: "mg", quantityKind: "maximum" });
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(before);
    }
  );

  it("uses registered canonical action valence at the daily quantity boundary", () => {
    const original = getMedicationLexerLocalePack("en");
    registerMedicationLexerLocalePack({ locale: "en", apply: (tokens, input) =>
      (original?.apply(tokens, input) ?? tokens).map((token, index) => token.lower === "clinicgive"
        ? { ...token, index, canonical: "give" } : token.lower === "clinicinfuse"
          ? { ...token, index, canonical: "infuse" } : { ...token, index })
    });
    try {
      for (const [lead, rateOwned] of [["clinicgive", false], ["clinicinfuse", true]] as const) {
        const source = `${lead} 5 mg per day`, parsed = parsePublicSig(source);
        for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
          JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const member = importCanonicalCourse(input).stages[0].administrations[0];
          if (rateOwned) {
            expect(member.amounts?.[0].rate).toMatchObject({
              value: 5, unit: "mg/d", system: "http://unitsofmeasure.org", code: "mg/d"
            });
            expect(member.amounts?.[0].quantity).toBeUndefined();
            expect(member.schedule?.recurrence?.frequency).toBeUndefined();
          } else {
            expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mg" });
            expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
          }
        }
        expect(parsed.fhirNext.renderedInstruction).toBe(source);
      }
    } finally {
      registerMedicationLexerLocalePack(original ?? { locale: "en", apply: tokens =>
        tokens.map((token, index) => ({ ...token, index })) });
    }
  });

  it("keeps the independently admitted daily maximum beside its daily dose", () => {
    const source = "Take 5 mg per day, maximum 10 mg per day", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mg" });
      expect(members[0].amounts?.[0].rate).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].limits).toHaveLength(1);
      expect(members[0].limits?.[0]).toMatchObject({ scope: "period", amount: { value: 10, unit: "mg" },
        period: { value: 1, unit: "d" } });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["100 mL / h", "100 mL/hr", "100 mL / 1 h"])(
    "keeps the complete infusion rate inside the planner probe: %s", rate => {
      const source = "500 mL IV, " + rate, parsed = parsePublicSig(source);
      const before = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toHaveLength(1);
        expect(members[0].amounts?.[0]).toMatchObject({ quantity: { value: 500, unit: "mL" },
          rate: { value: 100, unit: "mL/h" } });
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(before);
    }
  );

  it("keeps an independent administration slash outside quantity ownership", () => {
    const source = "Take 1 tablet at 08:00 / Take 2 tablets at 20:00", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("elapsed occurrence windows and canonical rate terms", () => {
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [
    parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))
  ];
  const query = { orderedAt: "2026-12-01T18:00:00Z", from: "2026-12-01T18:00:00Z", timeZone: "UTC" };

  it.each([
    ["within 24 hours", 24, FhirPeriodUnit.Hour],
    ["within 1440 minutes", 1440, FhirPeriodUnit.Minute],
    ["per 24 hours", 24, FhirPeriodUnit.Hour]
  ] as const)("keeps the elapsed occurrence maximum executable: %s", (period, value, unit) => {
    const source = "Take 1 tablet every 6 hours, maximum 2 doses " + period;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const inputBefore = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h",
        occurrenceCap: { max: 2, period: value, periodUnit: unit } });
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2026-12-01T18:00:00+00:00", "2026-12-02T00:00:00+00:00",
        "2026-12-02T18:00:00+00:00", "2026-12-03T00:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 24, durationUnit: "h" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 48, durationUnit: "h" }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("retains an unresolved rolling civil period as complete advice beside the cadence", () => {
    const source = "Take 1 tablet every 6 hours, maximum 2 doses within 1 day";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(member.limits).toContainEqual(expect.objectContaining({ count: 2, scope: "period", text: "maximum 2 doses within 1 day" }));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, quantityKind: "maximum", explanation: expect.stringContaining("retained but not evaluated") });
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2026-12-01T18:00:00+00:00", "2026-12-02T00:00:00+00:00",
        "2026-12-02T06:00:00+00:00", "2026-12-02T12:00:00+00:00"
      ]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each(["ชั่วโมง", "1 ชั่วโมง", "hr"])("uses the canonical rate denominator while retaining its source: %s", denominator => {
    const source = "IV 10 mL / " + denominator, parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const inputBefore = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts?.[0].rate).toMatchObject({ value: 10, unit: "mL/h" });
      expect(member.amounts?.[0].quantity).toBeUndefined();
      expect(member.route?.coding?.some(coding => coding.code === RouteCode["Intravenous route"])).toBe(true);
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("uses a registered canonical denominator without adding its surface to the clinical unit reader", () => {
    const original = getMedicationLexerLocalePack("en");
    registerMedicationLexerLocalePack({ locale: "en", apply: (tokens, input) =>
      (original?.apply(tokens, input) ?? tokens).map((token, index) => token.lower === "clinichour"
        ? { ...token, index, canonical: "hour" } : { ...token, index })
    });
    try {
      const source = "IV 10 mL / clinichour", parsed = parsePublicSig(source);
      for (const input of views(parsed)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].rate).toMatchObject({ value: 10, unit: "mL/h" });
        expect(member.amounts?.[0].quantity).toBeUndefined();
      }
      expect(parsed.input).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
    } finally {
      registerMedicationLexerLocalePack(original ?? { locale: "en", apply: tokens =>
        tokens.map((token, index) => ({ ...token, index })) });
    }
  });
});


describe("owned event onsets and canonical duration tokens", () => {
  it.each([
    ["bedtime", "HS", "22:00:00"],
    ["bed", "HS", "22:00:00"],
    ["sleep", "HS", "22:00:00"],
    ["breakfast", "ACM", "07:30:00"]
  ] as const)("keeps before %s as administration timing beside a next-day onset", (event, anchor, clock) => {
    const source = `Take 1 tablet once before ${event} the next day`;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].schedule?.treatmentStartOffsetDays).toBe(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const current = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.phaseEnd).toBeUndefined();
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ count: 1, anchors: [anchor] });
      expect(nextDueDoses(input, { orderedAt: "2026-12-07T00:00:00Z", from: "2026-12-07T00:00:00Z",
        timeZone: "UTC", limit: 5 })).toEqual([`2026-12-08T${clock}+00:00`]);
      expect(JSON.stringify(input)).toBe(current);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("reads a registered leading-decimal attached duration without rewriting its source", () => {
    const original = getMedicationLexerLocalePack("en");
    let hits = 0;
    registerMedicationLexerLocalePack({ locale: "en", apply: (tokens, input) =>
      (original?.apply(tokens, input) ?? tokens).map((token, index) => {
        if (token.lower === "clinicspan") { hits++; return { ...token, index, canonical: ".5h" }; }
        return { ...token, index };
      })
    });
    try {
      for (const duration of ["clinicspan", ".5h"]) {
        const source = `Infuse 100 mL over ${duration}`, parsed = parsePublicSig(source), before = JSON.stringify(parsed);
        for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
          JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const current = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
          expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 0.5, occurrenceDurationUnit: "h" });
          expect(member.amounts?.[0]).toMatchObject({ quantity: { value: 100, unit: "mL" },
            rateRatio: { numerator: { value: 100, unit: "mL" }, denominator: { value: 0.5, unit: "h" } } });
          expect(nextDueDoses(input, { orderedAt: "2026-12-07T00:00:00Z", from: "2026-12-07T00:00:00Z",
            timeZone: "UTC", limit: 5 })).toEqual(["2026-12-07T00:00:00+00:00"]);
          expect(JSON.stringify(input)).toBe(current);
        }
        expect(parsed.fhirNext.renderedInstruction).toBe(source);
        expect(JSON.stringify(parsed)).toBe(before);
      }
      expect(hits).toBeGreaterThan(0);
    } finally {
      registerMedicationLexerLocalePack(original ?? { locale: "en", apply: tokens =>
        tokens.map((token, index) => ({ ...token, index })) });
    }
  });
});


describe("reviewed numeric dose and denominator ownership", () => {
  const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));

  it("keeps the scaled dose and its separately stated daily maximum", () => {
    const source = "Inject 1 million units daily, no more than 2 million units daily";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
      const inputBefore = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1000000, unit: "U" } }]);
      expect(members[0].limits).toMatchObject([{ scope: "period",
        amount: { value: 2000000, unit: "U" }, period: { value: 1, unit: "d" } }]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    const qualified = parsePublicSig("Take at most 2 tablets daily").meta.canonical.course!.stages[0].administrations[0];
    expect(qualified.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab", comparator: "<=" });
    expect(qualified.limits).toBeUndefined();
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each(["1 /2", "1 / 2", "1/2", "1 /2tab"])("keeps the denominator in the half-tablet fraction %s", fraction => {
    const source = "Take " + fraction + (fraction.endsWith("tab") ? "" : " tablets") + " daily";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 0.5, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, from: "2026-12-01T08:00:00Z", orderedAt: "2026-12-01T08:00:00Z", timeZone: "UTC",
        durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 1, unit: "tab" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["Give 5 mg per 24 hours by mouth", 24, "h"],
    ["Give 5 mg per day by mouth", 1, "d"],
    ["Give 5 mg /day by mouth", 1, "d"]
  ] as const)("retains the oral amount and authored recurrence denominator: %s", (source, period, unit) => {
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 5, unit: "mg" } }]);
      expect(members[0].amounts?.[0].rate).toBeUndefined();
      expect(members[0].amounts?.[0].rateRatio).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period, periodUnit: unit });
      expect(calculateTotalUnits({ dosage: input, from: "2026-12-01T08:00:00Z", orderedAt: "2026-12-01T08:00:00Z", timeZone: "UTC",
        durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 10, unit: "mg" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    "Give 5mg/24h by mouth, no more than 10mg/48h",
    "Give 5 mg per 24 hours by mouth, no more than 10mg/48h"
  ])("keeps the oral daily dose separate from its compact comparative cap: %s", source => {
    const parsed = parsePublicSig(source), parsedBefore = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mg" });
      expect(member.amounts?.[0].rate).toBeUndefined();
      expect(member.amounts?.[0].rateRatio).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 24, periodUnit: "h" });
      expect(member.limits).toHaveLength(1);
      expect(member.limits?.[0]).toMatchObject({
        scope: "period", amount: { value: 10, unit: "mg" }, period: { value: 48, unit: "h" }
      });
      expect(nextDueDoses(input, { orderedAt: "2026-12-01T08:00:00Z", from: "2026-12-01T08:00:00Z",
        timeZone: "UTC", limit: 3 })).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00", "2026-12-03T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-12-01T08:00:00Z", from: "2026-12-01T08:00:00Z",
        timeZone: "UTC", durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 10, unit: "mg" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Give 5 mg orally every 24 hours; maximum: 10 mg per 48 hours");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ให้ครั้งละ 5 มิลลิกรัม ทุก 24 ชั่วโมง; สูงสุด 10 มิลลิกรัมต่อ 48 ชั่วโมง");
      expect(course.instruction).toBe(source);
      expect(member.text).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });

  it.each(["Give 5 mg per hour", "Infuse 5 mg per 24 hours"])("retains the rate owner for %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
      const amount = importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0];
      expect(amount?.quantity).toBeUndefined();
      if (source.startsWith("Infuse")) expect(amount?.rateRatio).toMatchObject({
        numerator: { value: 5, unit: "mg" }, denominator: { value: 24, unit: "h" } });
      else expect(amount?.rate).toMatchObject({ value: 5, unit: "mg/h" });
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("reviewed partial denominator and elapsed divided-dose ownership", () => {
  it.each([
    "Infuse 10 mg/kg/24 hours IV", "Infuse 10mg/kg/24 hours IV",
    "Infuse 10 mg/kg/24h IV", "Infuse 10 mg / kg / 24 hours IV"
  ])("retains the complete weight-based time denominator: %s", source => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts?.[0].rate).toMatchObject({ value: 10 / 24, unit: "mg/kg/h" });
      expect(members[0].amounts?.[0].quantity).toBeUndefined();
      expect(members[0].amounts?.[0].range).toBeUndefined();
      expect(members[0].schedule?.recurrence).toBeUndefined();
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "Give 30 mg per 24 hours by mouth in 3 divided doses",
    "Give 30mg/24h by mouth in 3 divided doses"
  ])("divides an authored elapsed daily total without changing its period: %s", source => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mg" });
      expect(members[0].amounts?.[0].rate).toBeUndefined();
      expect(members[0].amounts?.[0].rateRatio).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 3, period: 24, periodUnit: "h" });
      const query = { orderedAt: "2026-12-01T08:00:00Z", from: "2026-12-01T08:00:00Z", timeZone: "UTC", limit: 3 };
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-01T16:00:00+00:00", "2026-12-02T00:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 30, unit: "mg" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/\b10 mg\b/u);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("unweighted divided period totals", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC" };
  const periods = [
    { period: 12, unit: FhirPeriodUnit.Hour, words: "12 hours", due: [
      "2026-01-01T00:00:00+00:00", "2026-01-01T04:00:00+00:00", "2026-01-01T08:00:00+00:00"] },
    { period: 24, unit: FhirPeriodUnit.Hour, words: "24 hours", due: [
      "2026-01-01T00:00:00+00:00", "2026-01-01T08:00:00+00:00", "2026-01-01T16:00:00+00:00"] },
    { period: 48, unit: FhirPeriodUnit.Hour, words: "48 hours", due: [
      "2026-01-01T00:00:00+00:00", "2026-01-01T16:00:00+00:00", "2026-01-02T08:00:00+00:00"] },
    { period: 30, unit: FhirPeriodUnit.Minute, words: "30 minutes", due: [
      "2026-01-01T00:00:00+00:00", "2026-01-01T00:10:00+00:00", "2026-01-01T00:20:00+00:00"] },
    // A calendar week keeps the existing whole-day frequency distribution.
    { period: 1, unit: FhirPeriodUnit.Week, words: "1 week", due: [
      "2026-01-01T00:00:00+00:00", "2026-01-03T00:00:00+00:00", "2026-01-05T00:00:00+00:00"] },
  ];
  for (const compact of [false, true]) it.each(periods)(
    `divides the selected $words total into three doses (compact=${compact})`, ({ period, unit, words, due }) => {
      const source = `Give ${compact ? `30mg/${period}${unit}` : `30 mg per ${words}`} by mouth in 3 divided doses`;
      const parsed = parsePublicSig(source), parsedBefore = JSON.stringify(parsed);
      expect(parsed.meta.canonical.clauses).toHaveLength(1);
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        representation: "dose", status: "resolved", numerator: { value: 30, unit: "mg" },
        denominators: [{ value: period, unit, dimension: "time" }], dividedDoseCount: 3,
        projectedDose: { value: 10, unit: "mg" },
      });
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        const administration = course.stages[0].administrations[0];
        expect(administration.amounts).toHaveLength(1);
        expect(administration.amounts![0].quantity).toMatchObject({ value: 10, unit: "mg" });
        expect(administration.amounts![0].rate).toBeUndefined();
        expect(administration.amounts![0].rateRatio).toBeUndefined();
        expect(administration.schedule?.recurrence).toMatchObject({ frequency: 3, period, periodUnit: unit });
        expect(administration.schedule?.recurrence?.courseLength).toBeUndefined();
        expect(administration.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
        expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(due);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: period, durationUnit: unit }))
          .toMatchObject({ totalUnits: 30, unit: "mg" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/\b10 mg\b/u);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/(?<![\d.])10 มิลลิกรัม(?![\u0E00-\u0E7F])/u);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(parsed.fhir[0].text).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(parsedBefore);
    });

  it.each(["30 mg per 48 hours", "30mg/48h"])("retains an independent nonbinding cap after %s divided into doses", total => {
    const source = `Give ${total} by mouth in 3 divided doses, no more than 60mg/48h`;
    const parsed = parsePublicSig(source), parsedBefore = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.amounts).toHaveLength(1);
      expect(administration.amounts![0].quantity).toMatchObject({ value: 10, unit: "mg" });
      expect(administration.amounts![0].rate).toBeUndefined();
      expect(administration.amounts![0].rateRatio).toBeUndefined();
      expect(administration.schedule?.recurrence).toMatchObject({ frequency: 3, period: 48, periodUnit: "h" });
      expect(administration.limits).toHaveLength(1);
      expect(administration.limits![0]).toMatchObject({ scope: "period", amount: { value: 60, unit: "mg" },
        period: { value: 48, unit: "h" } });
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(periods[2].due);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 48, durationUnit: FhirPeriodUnit.Hour }))
        .toMatchObject({ totalUnits: 30, unit: "mg" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhir[0].text).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });

  it.each(["at 30 mL/hr", "@30mL/h"])("keeps an independent infusion rate %s beside a divided volume", rate => {
    const source = `Infuse 100 mL ${rate} in 2 divided doses`;
    const parsed = parsePublicSig(source), parsedBefore = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.amounts).toHaveLength(1);
      expect(administration.amounts![0]).toMatchObject({ quantity: { value: 50, unit: "mL" },
        rate: { value: 30, unit: "mL/h" } });
      expect(administration.schedule?.recurrence?.count).toBe(2);
      expect(administration.schedule?.recurrence?.frequency).toBeUndefined();
      expect(administration.schedule?.recurrence?.period).toBeUndefined();
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });

  it("keeps an explicit infusion duration on its independently selected rate", () => {
    const source = "Infuse 30 mg per 48 hours over 24 hours";
    const parsed = parsePublicSig(source), parsedBefore = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.amounts).toHaveLength(1);
      expect(administration.amounts![0].quantity).toBeUndefined();
      expect(administration.amounts![0].rateRatio).toMatchObject({ numerator: { value: 30, unit: "mg" },
        denominator: { value: 48, unit: "h" } });
      expect(administration.schedule?.recurrence).toMatchObject({ count: 1,
        occurrenceDuration: 24, occurrenceDurationUnit: "h" });
      expect(administration.schedule?.recurrence?.frequency).toBeUndefined();
      expect(administration.schedule?.recurrence?.period).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(["2026-01-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 48, durationUnit: FhirPeriodUnit.Hour }))
        .toMatchObject({ totalUnits: 15, unit: "mg" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
});


describe("authored divided totals beside independent rates", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    "Infuse a total of 100 mL every 12 hours in 2 divided doses at 30 mL/hr",
    "Infuse a total of 100 mL at 30 mL/hr every 12 hours in 2 divided doses",
    "Infuse at 30 mL/hr a total of 100 mL every 12 hours in 2 divided doses",
    "Infuse at 30 mL/hr, a total of 100 mL every 12 hours in 2 divided doses",
    "Infuse at 30 mL/hr; a total of 100 mL every 12 hours in 2 divided doses",
    "At 30 mL/hr, infuse a total of 100 mL every 12 hours in 2 divided doses",
    "Infuse 100 mL in 2 divided doses every 12 hours at 30 mL/hr"
  ])("projects the total's period while retaining its separate rate: %s", source => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts![0]).toMatchObject({ quantity: { value: 50, unit: "mL" },
        rate: { value: 30, unit: "mL/h" } });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 12, periodUnit: "h" });
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2026-01-01T00:00:00+00:00", "2026-01-01T06:00:00+00:00",
        "2026-01-01T12:00:00+00:00", "2026-01-01T18:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 200, unit: "mL" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("50 mL twice every 12 hours");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("50 มิลลิลิตร 2 ครั้ง ทุก 12 ชั่วโมง");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhir[0].text).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["Infuse at 30 mL/hr, avoid alcohol",
      "Infuse the medication. Avoid alcoholic drinks; Rate: 30 mL/h",
      "ให้ยา. หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์; อัตราการให้ยา: 30 mL/h",
      { rate: { value: 30, unit: "mL/h" } }],
    ["Take 1 tablet, swallow whole", "Take 1 tablet orally; then swallow whole.",
      "รับประทานครั้งละ 1 เม็ด จากนั้นกลืนทั้งเม็ด.", { quantity: { value: 1, unit: "tab" } }],
    ["Take 1 tablet, gently with water", "Take 1 tablet orally. Gently with water.",
      "รับประทานครั้งละ 1 เม็ด. gently with water.", { quantity: { value: 1, unit: "tab" } }]
  ] as const)("retains actual advice after a constituent separator: %s", (source, en, th, amount) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts![0]).toMatchObject(amount);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a quantity in an opaque retrospective guard outside the current amount", () => {
    const source = "Take 1 tablet daily only if you took a total of 2 tablets yesterday";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].predicate).toEqual({ kind: "state", expected: true,
        name: "you took a total of 2 tablets yesterday", text: "you took a total of 2 tablets yesterday" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally once daily only if you took a total of 2 tablets yesterday.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง เฉพาะเมื่อ you took a total of 2 tablets yesterday.");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("divides an implicitly once-per-period total without inventing a rate", () => {
    const source = "Infuse a total of 100 mL every 12 hours in 2 divided doses", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].quantity).toMatchObject({ value: 50, unit: "mL" });
      expect(member.amounts![0].rate).toBeUndefined();
      expect(member.amounts![0].rateRatio).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 12, periodUnit: "h" });
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 200, unit: "mL" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("retains a registered infusion runtime introduced by in", () => {
    const source = "Infuse at 100 mL/hr in 1 hour", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toBeUndefined();
      expect(member.amounts![0].rate).toMatchObject({ value: 100, unit: "mL/h" });
      expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 1, occurrenceDurationUnit: "h" });
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(["2026-01-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 100, unit: "mL" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("retains in as a start delay for a non-infusion dose", () => {
    const source = "Take 1 tablet in 1 hour", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(["2026-01-01T01:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("divided dose ranges over an authored period", () => {
  const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    { cadence: "daily", period: 1, periodUnit: FhirPeriodUnit.Day, guarded: true,
      due: ["2026-01-01T08:00:00+00:00", "2026-01-01T14:00:00+00:00", "2026-01-01T20:00:00+00:00"] },
    { cadence: "daily", period: 1, periodUnit: FhirPeriodUnit.Day, guarded: false,
      due: ["2026-01-01T08:00:00+00:00", "2026-01-01T14:00:00+00:00", "2026-01-01T20:00:00+00:00"] },
    { cadence: "every 24 hours", period: 24, periodUnit: FhirPeriodUnit.Hour, guarded: true,
      due: ["2026-01-01T00:00:00+00:00", "2026-01-01T08:00:00+00:00", "2026-01-01T16:00:00+00:00"] },
  ])("partitions each endpoint once ($cadence, guarded=$guarded)", ({ cadence, period, periodUnit, guarded, due }) => {
    const source = "Give 30–60 mg " + cadence + " by mouth in 3 divided doses" +
      (guarded ? " only if SBP > 100, maximum 60 mg per day" : "");
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ range: { low: 10, high: 20 }, unit: "mg" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].range).toMatchObject({
        low: { value: 10, unit: "mg" }, high: { value: 20, unit: "mg" }
      });
      expect(member.amounts![0].quantity).toBeUndefined();
      expect(member.amounts![0].rate).toBeUndefined();
      expect(member.amounts![0].rateRatio).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 3, period, periodUnit });
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      if (guarded) {
        expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 100 });
        expect(member.limits).toHaveLength(1);
        expect(member.limits![0]).toMatchObject({
          scope: "period", amount: { value: 60, unit: "mg" }, period: { value: 1, unit: "d" }
        });
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day,
          evaluateCondition: () => false })).toMatchObject({ totalUnits: 0, unit: "mg" });
      } else {
        expect(member.predicate).toBeUndefined();
        expect(member.limits).toBeUndefined();
      }
      expect(nextDueDoses(input, { ...query, limit: 3, evaluateCondition: () => true })).toEqual(due);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day,
        evaluateCondition: () => true })).toMatchObject({ totalUnits: 60, unit: "mg", quantityKind: "maximum" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("10 to 20 mg");
      expect(th).toMatch(/(?:^|[^\d.])10 ถึง 20 มิลลิกรัม(?=\s|[.;]|$)/u);
      if (guarded) {
        expect(en).toContain("SBP > 100");
        expect(th).toMatch(/\bSBP > 100(?![\d.])/u);
        expect(th).not.toMatch(/\bSBP\s*(?:<|<=|>=)\s*100\b/u);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("review125 weekly and monthly dose totals", () => {
  const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    { source: "Give 10 mg/week", unit: FhirPeriodUnit.Week,
      dates: ["2026-01-01T00:00:00+00:00", "2026-01-08T00:00:00+00:00", "2026-01-15T00:00:00+00:00"] },
    { source: "Give 10 mg/month", unit: FhirPeriodUnit.Month,
      dates: ["2026-01-01T00:00:00+00:00", "2026-02-01T00:00:00+00:00", "2026-03-01T00:00:00+00:00"] }
  ])("retains a dose and its calendar period rather than inventing an infusion: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 10, unit: "mg" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].quantity).toMatchObject({ value: 10, unit: "mg" });
      expect(member.amounts![0].rate).toBeUndefined();
      expect(member.amounts![0].rateRatio).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: fixture.unit });
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(fixture.dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: fixture.unit }))
        .toMatchObject({ totalUnits: 10, unit: "mg" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("10");
        expect(text).toContain(locale === "en" ? (fixture.unit === FhirPeriodUnit.Week ? "weekly" : "monthly")
          : (fixture.unit === FhirPeriodUnit.Week ? "สัปดาห์" : "เดือน"));
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(fixture.source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("weighted ranges with explicit period division", () => {
  const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    "30–60 mg/kg/day in 3 divided doses",
    "30–60 mg/kg daily in 3 divided doses",
    "30–60 mg/kg/day PO in 3 divided doses",
    "30–60 mg/kg/day for 5 days in 3 divided doses",
    "30–60 mg/kg/day with food in 3 divided doses",
  ])("retains both relative endpoints and the authored cadence: %s", source => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ range: { low: 10, high: 20 }, unit: "mg/kg" });
    // The real numerator range and its denominators remain independent facts.
    const quantity = parsed.meta.canonical.clauses[0].clinicalQuantity!;
    expect(quantity).toMatchObject({ representation: "dose", status: "resolved",
      numerator: { range: { low: 30, high: 60 }, unit: "mg", dimension: "mass" },
      denominators: [{ value: 1, unit: "kg", dimension: "patient-mass" },
        { value: 1, unit: FhirPeriodUnit.Day, dimension: "time" }],
      dividedDoseCount: 3, requiresPatientWeight: true });
    expect("value" in quantity.numerator).toBe(false);
    expect(quantity.projectedDose).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].range).toMatchObject({
        low: { value: 10, unit: "mg/kg" }, high: { value: 20, unit: "mg/kg" }
      });
      expect(member.amounts![0].quantity).toBeUndefined();
      expect(member.amounts![0].rate).toBeUndefined();
      expect(member.amounts![0].rateRatio).toBeUndefined();
      if (source === "30–60 mg/kg/day PO in 3 divided doses") {
        expect(member.route?.coding?.some(coding => coding.code === RouteCode["Oral route"])).toBe(true);
      }
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      if (source === "30–60 mg/kg/day for 5 days in 3 divided doses") {
        const length = member.schedule?.recurrence?.courseLength;
        expect(length?.value).toBe(5);
        expect(length?.code ?? length?.unit).toBe(FhirPeriodUnit.Day);
      } else expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      if (source === "30–60 mg/kg/day with food in 3 divided doses")
        expect(member.schedule?.recurrence?.anchors).toEqual([EventTiming.Meal]);
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
        "2026-01-01T08:00:00+00:00", "2026-01-01T14:00:00+00:00", "2026-01-01T20:00:00+00:00"
      ]);
      const relative = calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day });
      expect(relative).toMatchObject({ totalUnits: 60, unit: "mg/kg", quantityKind: "maximum" });
      expect(relative.explanation).toContain("patientWeightKg");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1,
        durationUnit: FhirPeriodUnit.Day, patientWeightKg: 70 }))
        .toMatchObject({ totalUnits: 4200, unit: "mg", quantityKind: "maximum" });
      // Patient-specific execution must not replace the stored relative endpoints.
      expect(member.amounts![0].range).toMatchObject({
        low: { value: 10, unit: "mg/kg" }, high: { value: 20, unit: "mg/kg" }
      });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en"
          ? /(?:^|[^\d.])10 to 20 mg\/kg(?![A-Za-z/])/u
          : /(?:^|[^\d.])10 ถึง 20 mg\/kg(?![A-Za-z/])/u);
        expect(text).not.toContain("30 to 60");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { source: "30–60 mg/kg/day", unit: "mg/kg/d", period: 1, periodUnit: FhirPeriodUnit.Day,
      representation: "dose", status: "incomplete" },
    { source: "30–60 mg/kg/12h", unit: "mg/kg/12h", period: 12, periodUnit: FhirPeriodUnit.Hour,
      representation: "rate-quantity", status: "resolved" }
  ])("preserves the undivided authored range and denominator: $source", ({ source, unit, period, periodUnit, representation, status }) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({ representation, status,
      numerator: { range: { low: 30, high: 60 }, unit: "mg" },
      denominators: [{ value: 1, unit: "kg", dimension: "patient-mass" },
        { value: period, unit: periodUnit, dimension: "time" }] });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      for (const stage of course.stages) for (const member of stage.administrations) {
        expect(member.amounts).toHaveLength(1);
        expect(member.amounts![0]).toMatchObject({ rateRange: {
          low: { value: 30, unit }, high: { value: 60, unit }
        } });
        expect(member.amounts![0].range).toBeUndefined();
        expect(member.amounts![0].quantity).toBeUndefined();
        expect(member.schedule?.recurrence?.frequency).toBeUndefined();
        expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      }
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "infusion-duration-required" }));
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });


  it.each([
    { source: "30–60 mg/kg/12h in 3 divided doses", period: 12, unit: FhirPeriodUnit.Hour,
      duration: 12, durationUnit: FhirPeriodUnit.Hour },
    { source: "30–60 mg/kg/week in 3 divided doses", period: 1, unit: FhirPeriodUnit.Week,
      duration: 7, durationUnit: FhirPeriodUnit.Day }
  ])("projects the selected period once for $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      numerator: { range: { low: 30, high: 60 }, unit: "mg" },
      denominators: [{ value: 1, unit: "kg", dimension: "patient-mass" },
        { value: fixture.period, unit: fixture.unit, dimension: "time" }], dividedDoseCount: 3
    });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts![0].range).toMatchObject({
        low: { value: 10, unit: "mg/kg" }, high: { value: 20, unit: "mg/kg" }
      });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 3,
        period: fixture.period, periodUnit: fixture.unit });
      expect(calculateTotalUnits({ dosage: input, ...query,
        durationValue: fixture.duration, durationUnit: fixture.durationUnit }))
        .toMatchObject({ totalUnits: 60, unit: "mg/kg", quantityKind: "maximum" });
      expect(calculateTotalUnits({ dosage: input, ...query, patientWeightKg: 70,
        durationValue: fixture.duration, durationUnit: fixture.durationUnit }))
        .toMatchObject({ totalUnits: 4200, unit: "mg", quantityKind: "maximum" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("does not repartition a separately licensed weighted infusion rate", () => {
    const source = "Infuse 30–60 mcg/kg/min in 3 divided doses";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", numerator: { range: { low: 30, high: 60 }, unit: "ug" }
    });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts![0].rateRange).toMatchObject({
        low: { value: 30, unit: "ug/kg/min" }, high: { value: 60, unit: "ug/kg/min" }
      });
      expect(member.amounts![0].range).toBeUndefined();
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });


  it.each([
    "Give 30–60 mg/kg/day in 3 divided doses at 10 mL/h",
    "Give 30–60 mg/kg/day at 10 mL/h in 3 divided doses"
  ])("retains the independent rate without repartitioning the active range: %s", source => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0]).toMatchObject({
        range: { low: { value: 10, unit: "mg/kg" }, high: { value: 20, unit: "mg/kg" } },
        rate: { value: 10, unit: "mL/h" }
      });
      expect(member.amounts![0].quantity).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 60, unit: "mg/kg", quantityKind: "maximum" });
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1,
        durationUnit: FhirPeriodUnit.Day, patientWeightKg: 70 }))
        .toMatchObject({ totalUnits: 4200, unit: "mg", quantityKind: "maximum" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

});


describe("review867 canonical attached carrier quantities", () => {
  it("uses the registered canonical carrier token while preserving its source", () => {
    const original = getMedicationLexerLocalePack("en");
    let hits = 0;
    registerMedicationLexerLocalePack({ locale: "en", apply: (tokens, input) => {
      const current = original?.apply(tokens, input) ?? tokens;
      const result: typeof current[number][] = [];
      for (let index = 0; index < current.length; index++) {
        const token = current[index], next = current[index + 1];
        if (token.original === "50" && next?.lower === "clinicml" && token.sourceEnd === next.sourceStart) {
          const sourceText = input.slice(token.sourceStart, next.sourceEnd);
          result.push({ ...next, index: result.length, original: sourceText, lower: sourceText.toLowerCase(),
            canonical: "50ml", sourceStart: token.sourceStart, sourceText });
          index++;
          hits++;
        } else result.push({ ...token, index: result.length });
      }
      return result;
    } });
    try {
      for (const carrier of ["50clinicml", "50ml"]) {
        const source = "Infuse 2 mg in " + carrier + " over 5 minutes";
        const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
        expect(parsed.meta.canonical.clauses).toHaveLength(1);
        for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
          JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const before = JSON.stringify(input), course = importCanonicalCourse(input);
          const members = course.stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(1);
          const member = members[0];
          expect(member.amounts).toHaveLength(1);
          expect(member.amounts![0]).toMatchObject({
            quantity: { value: 2, unit: "mg" },
            rateRatio: { numerator: { value: 50, unit: "mL" }, denominator: { value: 5, unit: "min" } }
          });
          expect(member.amounts![0].range).toBeUndefined();
          expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 5, occurrenceDurationUnit: "min" });
          expect(member.schedule?.recurrence?.frequency).toBeUndefined();
          expect(member.route).toBeUndefined();
          const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(en).toContain("2 mg");
          expect(th).toContain("2 มิลลิกรัม");
          expect(en).toContain("50 mL / 5 min");
          expect(th).toContain("50 mL / 5 min");
          expect(course.instruction).toBe(source);
          expect(JSON.stringify(input)).toBe(before);
        }
        expect(parsed.fhirNext.renderedInstruction).toBe(source);
        expect(JSON.stringify(parsed)).toBe(saved);
      }
      expect(hits).toBeGreaterThan(0);
    } finally {
      registerMedicationLexerLocalePack(original ?? { locale: "en", apply: tokens =>
        tokens.map((token, index) => ({ ...token, index })) });
    }
  });
});


describe("reviewed continuing onset and dotted infusion quantities", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each(["from 2026-11-22 onward", "on 2026-11-22 onwards"])(
    "retains open-ended dated clock recurrence: %s", onset => {
    const source = "Infuse 100 mL over 2 hours " + onset + " at 08:00";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const query = { orderedAt: "2026-11-22T00:00:00Z", from: "2026-11-22T00:00:00Z", timeZone: "UTC", limit: 3 };
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ occurrenceDuration: 2, occurrenceDurationUnit: "h", clocks: ["08:00:00"] });
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual([
        "2026-11-22T08:00:00+00:00", "2026-11-23T08:00:00+00:00", "2026-11-24T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 300, unit: "mL" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["~25", "approximately 25"])("retains dotted-unit administration duration for %s", amount => {
    const source = "Infuse " + amount + " mL. for 60 min", parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 25, unit: "mL", comparator: "~" });
      expect(member.amounts?.[0].rateRatio).toMatchObject({ numerator: { value: 25, unit: "mL", comparator: "~" },
        denominator: { value: 60, unit: "min" } });
      expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 60, occurrenceDurationUnit: "min" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(nextDueDoses(input, { orderedAt: "2026-11-22T08:00:00Z", from: "2026-11-22T08:00:00Z", timeZone: "UTC", limit: 3 }))
        .toEqual(["2026-11-22T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-11-22T08:00:00Z",
        from: "2026-11-22T08:00:00Z", timeZone: "UTC", durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 25, unit: "mL" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["until before breakfast the next morning", "until the next morning before breakfast"])(
    "keeps the whole unresolved end complement: %s", end => {
    const source = "Take 1 tablet every 6 hours " + end, parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.additionalInstructions?.map(instruction => instruction.text)).toContain(end);
      expect(member.phaseEnd).toMatchObject({ anchor: "unresolved", description: end });
      expect(course.stages[0].end).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(end);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("review b03 rate-range administration duration", () => {
  it.each([
    { amount: "0.05 to 0.1", ranged: true },
    { amount: "0.1", ranged: false }
  ])("keeps the approximate administration time on $amount mcg/kg/min", ({ amount, ranged }) => {
    const source = `Infuse at ${amount} mcg/kg/min for ~2h`;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved", requiresPatientWeight: true,
      administrationDuration: { value: 2, unit: "h", comparator: "~" }
    });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].quantity).toBeUndefined();
      if (ranged) expect(member.amounts![0].rateRange).toMatchObject({
        low: { value: 0.05, unit: "ug/kg/min" }, high: { value: 0.1, unit: "ug/kg/min" }
      });
      else expect(member.amounts![0].rate).toMatchObject({ value: 0.1, unit: "ug/kg/min" });
      expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 2,
        occurrenceDurationUnit: "h", occurrenceDurationComparator: "~" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      const repeat = projectCanonicalCourse(course).fhir[0].timing?.repeat;
      expect(repeat?.duration).toBeUndefined();
      expect(repeat?.extension?.find(extension => extension.url === TIMING_ADMINISTRATION_DURATION_EXTENSION_URL))
        .toMatchObject({ valueQuantity: { value: 2, system: "http://unitsofmeasure.org", code: "h",
          extension: [{ url: "http://ema.europa.eu/fhir/extension/comparator",
            valueCoding: { system: "http://spor.ema.europa.eu/v1/lists/100000000008", code: "100000000055" } }]
        } });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("approximately 2 hours");
      expect(th).toContain("ประมาณ 2 ชั่วโมง");
      expect(en).not.toContain("as needed");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("calendar-day denominator dose ownership", () => {
  it.each([
    { source: "Give 10 mg per 2 days", period: 2, unit: FhirPeriodUnit.Day,
      dates: ["2026-03-02T00:00:00+00:00", "2026-03-04T00:00:00+00:00", "2026-03-06T00:00:00+00:00"], total: 30 },
    { source: "Give 10 mg per 2 days at 08:00", period: 2, unit: FhirPeriodUnit.Day,
      dates: ["2026-03-02T08:00:00+00:00", "2026-03-04T08:00:00+00:00", "2026-03-06T08:00:00+00:00"], total: 30 },
    { source: "Give 10 mg per 3 days at 08:00", period: 3, unit: FhirPeriodUnit.Day,
      dates: ["2026-03-02T08:00:00+00:00", "2026-03-05T08:00:00+00:00", "2026-03-08T08:00:00+00:00"], total: 20 },
    { source: "Give 10 mg per day at 08:00", period: 1, unit: FhirPeriodUnit.Day,
      dates: ["2026-03-02T08:00:00+00:00", "2026-03-03T08:00:00+00:00", "2026-03-04T08:00:00+00:00"], total: 60 },
    { source: "Give 10 mg per 24 hours at 08:00", period: 24, unit: FhirPeriodUnit.Hour,
      dates: ["2026-03-02T08:00:00+00:00", "2026-03-03T08:00:00+00:00", "2026-03-04T08:00:00+00:00"], total: 60 }
  ])("keeps the amount and authored denominator in $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    const query = { orderedAt: "2026-03-02T00:00:00Z", from: "2026-03-02T00:00:00Z", timeZone: "UTC", limit: 3 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mg" });
      expect(members[0].amounts?.[0].rate).toBeUndefined();
      expect(members[0].amounts?.[0].rateRatio).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: fixture.period, periodUnit: fixture.unit });
      expect(members[0].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(fixture.dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 6, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.total, unit: "mg", quantityKind: "scheduled" });
      const wire = projectCanonicalCourse(course);
      expect(wire.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 10, unit: "mg" });
      expect(wire.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: fixture.period, periodUnit: fixture.unit });
      expect(wire.fhirNext.step?.[0]?.component?.[0]?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 10, unit: "mg" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(fixture.source);
    expect(parsed.fhirNext.renderedInstruction).toBe(fixture.source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("coded metric spoon ceilings", () => {
  it.each([
    { code: "5.ml", dose: 5 }, { code: "5.mL", dose: 5 },
    { code: "5.ml{metric}", dose: 5 }, { code: "[tsp_m]", dose: 5 },
    { code: "15.ml", dose: 10 }, { code: "15.mL", dose: 10 }
  ])("uses the coded litre identity without rewriting $code", ({ code, dose }) => {
    const system = "http://unitsofmeasure.org";
    const note = { url: "urn:clinic:metric-spoon-note", valueString: "Retain the authored coded ceiling." };
    const source = "Take " + dose + " mL as needed at 08:00 and 20:00; maximum 1 " + code + " per 24 hours.";
    const quantity = { value: dose, unit: "mL", system, code: "mL", extension: [note] };
    const ceiling = { value: 1, system, code, extension: [note] };
    const period = { value: 24, system, code: "h" };
    const original: FhirDosageDetails = {
      renderedInstruction: source, extension: [note],
      step: [{ component: [{ text: source, extension: [note], asNeeded: true,
        timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00", "20:00:00"] } },
        doseAndRate: [{ doseQuantity: quantity }],
        safety: { doseLimit: [{ scope: "period", valueQuantity: ceiling, period }] }
      }] }]
    };
    const originalBefore = JSON.stringify(original), native = importCanonicalCourse(original);
    const initial = projectCanonicalCourse(native);
    const query = { orderedAt: "2026-03-02T00:00:00Z", from: "2026-03-02T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const input of [original, native, JSON.parse(JSON.stringify(initial.fhir)), JSON.parse(JSON.stringify(initial.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toEqual(quantity);
      expect(members[0].limits).toHaveLength(1);
      expect(members[0].limits?.[0]).toMatchObject({ scope: "period", amount: ceiling, period });
      expect(members[0].asNeeded).toBe(true);
      expect(members[0].schedule?.recurrence).toMatchObject({
        frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["08:00:00", "20:00:00"]
      });
      expect(nextDueDoses(input, query)).toEqual(["2026-03-02T08:00:00+00:00", "2026-03-03T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: dose, unit: "mL", quantityKind: "maximum" });
      const wire = projectCanonicalCourse(course);
      expect(wire.fhir[0].doseAndRate?.[0]?.doseQuantity).toEqual(quantity);
      expect(wire.fhir[0].maxDosePerPeriod?.[0]).toEqual({ numerator: ceiling, denominator: period });
      const row = wire.fhirNext.step?.[0]?.component?.[0];
      expect(row?.doseAndRate?.[0]?.doseQuantity).toEqual(quantity);
      expect(row?.safety?.doseLimit?.[0]).toEqual({ scope: "period", valueQuantity: ceiling, period });
      expect(row?.extension).toContainEqual(note);
      expect(wire.fhir[0].extension).toContainEqual(note);
      expect(course.instruction).toBe(source);
      expect(wire.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(original)).toBe(originalBefore);
  });
});


describe("review 2cb selected dimensional quantity and delimiter owners", () => {
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];

  it.each(["5mcg/kg/0.5 h", "5mcg/kg/0.5h", "~5mcg/kg/0.5 h", "~5mcg/kg/0.5h"])(
    "completes the registered decimal time denominator in %s", amount => {
      const source = `Infuse ${amount} IV`, parsed = parsePublicSig(source), saved = structuredClone(parsed);
      const comparator = amount.startsWith("~") ? "~" : undefined;
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        numerator: { value: 5, unit: "ug" }, denominators: [
          { value: 1, unit: "kg", dimension: "patient-mass" },
          { value: 0.5, unit: "h", dimension: "time" }]
      });
      for (const input of views(parsed)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toBeUndefined();
        expect(members[0].amounts?.[0].rate).toMatchObject({ value: 10, unit: "ug/kg/h" });
        expect(getQuantityComparator(members[0].amounts?.[0].rate)).toBe(comparator);
        const wire = projectCanonicalCourse(course);
        expect(wire.fhir[0].doseAndRate?.[0].rateQuantity).toMatchObject({ value: 10, code: "ug/kg/h" });
        expectSimpleQuantityOperator(wire.fhir[0].doseAndRate?.[0].rateQuantity, comparator);
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(saved);
    });

  it("leaves an unfinished decimal denominator unassigned instead of inventing a time unit", () => {
    const source = "Infuse 5mcg/kg/0.5 IV", parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("5mcg/kg/0.5");
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    ["weekly in 2 divided doses", "wk", 7],
    ["in 2 divided doses weekly", "wk", 7],
    ["daily in 2 divided doses", "d", 1]
  ] as const)("uses the authored period for divided infusion volume: %s", (tail, periodUnit, days) => {
    const source = `Infuse 100 mL over 1 hour ${tail}`, parsed = parsePublicSig(source);
    const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 50, unit: "mL" },
        rateRatio: { numerator: { value: 50, unit: "mL" }, denominator: { value: 1, unit: "h" } } }]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit,
        occurrenceDuration: 1, occurrenceDurationUnit: "h" });
      expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: days,
        durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 100, unit: "mL" });
      const due = nextDueDoses(input, { ...query, limit: 3 });
      expect(due).toHaveLength(3);
      const end = Date.parse(query.from) + days * 86400000;
      expect(Date.parse(due[1])).toBeLessThan(end);
      expect(Date.parse(due[2])).toBeGreaterThanOrEqual(end);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([["before", "ACM"], ["after", "PCM"]] as const)(
    "keeps the period before an independent %s-breakfast administration", (relation, anchor) => {
      const source = `Take 5 mL. 30 minutes ${relation} breakfast take 10 mL`, parsed = parsePublicSig(source);
      for (const input of views(parsed)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(2);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
        expect(members[0].schedule).toBeUndefined();
        expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(members[1].schedule?.recurrence).toMatchObject({ anchors: [anchor], offset: 30 });
        expect(members[1].schedule?.recurrence?.courseLength).toBeUndefined();
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
    });

  it("keeps a dotted unit's licensed course-duration continuation", () => {
    const source = "Take 5 mL. for 3 days", parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      const duration = members[0].schedule?.recurrence?.courseLength;
      expect(duration?.value).toBe(3);
      expect(duration?.code ?? duration?.unit).toBe("d");
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it("lets a selected spaced time denominator own its slash", () => {
    const source = "Take 10 mg / 24 hours", parsed = parsePublicSig(source);
    const query = { orderedAt: "2026-01-01T08:00:00Z", from: "2026-01-01T08:00:00Z", timeZone: "UTC" };
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mg" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 24, periodUnit: "h" });
      expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
        "2026-01-01T08:00:00+00:00", "2026-01-02T08:00:00+00:00", "2026-01-03T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 30, unit: "mg" });
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it("keeps a slash separating two independent dose values", () => {
    const source = "Take 1 tablet / 2 tablets in the evening", parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(members[1].schedule?.recurrence?.anchors).toEqual(["EVE"]);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    ["Infuse 0.5 mL, maximum 1 mL in 2 minutes", 0.5, 1, 2, "min"],
    ["Infuse 50 mL over 1 hour, maximum 100 mL per day", 50, 100, 1, "d"],
    ["Take 5 mL, maximum 10 mL/hr", 5, 10, 1, "h"]
  ] as const)("retains an independently licensed cumulative window: %s", (source, dose, cap, period, unit) => {
    const parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: dose, unit: "mL" });
      expect(members[0].limits).toHaveLength(1);
      expect(members[0].limits?.[0]).toMatchObject({ scope: "period", amount: { value: cap, unit: "mL" },
        period: { value: period, unit } });
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["in", "over", "for"])("already retains the public infusion runtime introduced by %s", relation => {
    const source = `Infuse at 100 mL/hr ${relation} 2 hours`, parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].rate).toMatchObject({ value: 100, unit: "mL/h" });
      expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 2, occurrenceDurationUnit: "h" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-01-01T08:00:00Z",
        from: "2026-01-01T08:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 200, unit: "mL" });
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([false, true])("already retains the public dimensional rate endpoints (ranged=%s)", ranged => {
    const source = `Administer ${ranged ? "5 to 10" : "5"} mcg/kg/min`, parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const amount = course.stages[0].administrations[0].amounts?.[0];
      if (ranged) expect(amount?.rateRange).toMatchObject({ low: { value: 5, unit: "ug/kg/min" },
        high: { value: 10, unit: "ug/kg/min" } });
      else expect(amount?.rate).toMatchObject({ value: 5, unit: "ug/kg/min" });
      expect(amount?.quantity).toBeUndefined();
      expect(amount?.range).toBeUndefined();
      const projected = projectCanonicalCourse(course).fhir[0].doseAndRate?.[0];
      if (ranged) expect(projected?.rateRange).toMatchObject({ low: { value: 5, unit: "ug/kg/min" },
        high: { value: 10, unit: "ug/kg/min" } });
      else expect(projected?.rateQuantity).toMatchObject({ value: 5, code: "ug/kg/min" });
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });
});


describe("review3f comparative clock and numeric maximum ownership", () => {
  it.each([
    { source: "Take around 14.30 daily", clock: "14:30:00", daily: true },
    { source: "Take around 14.30", clock: "14:30:00", daily: false },
    { source: "Take around 2 pm", clock: "14:00:00", daily: false }
  ])("retains a comparative clock without inventing an administered quantity: $source", ({ source, clock, daily }) => {
    const parsed = parsePublicSig(source, { context: { dosageForm: "tab" } }), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].schedule?.recurrence?.clocks).toEqual([clock]);
      if (daily) expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir[0].doseAndRate).toBeUndefined();
      expect(projected.fhirNext.step?.[0]?.component?.[0]?.doseAndRate).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it("retains an explicitly authored amount unit after a clock-shaped decimal", () => {
    const source = "Take around 14.30 mL", parsed = parsePublicSig(source, { context: { dosageForm: "tab" } });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 14.3, unit: "mL", comparator: "~" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 14.3, code: "mL" });
      expectSimpleQuantityOperator(projected.fhir[0].doseAndRate?.[0].doseQuantity, "~");
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    { maximum: "50 mL per 1 hour", period: 1 },
    { maximum: "50 mL/1h", period: 1 },
    { maximum: "50 mL per 2 hours", period: 2 }
  ])("keeps an explicitly numbered maximum cumulative: $maximum", ({ maximum, period }) => {
    const source = "Infuse 100 mL IV, maximum " + maximum, parsed = parsePublicSig(source);
    const saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(members[0].amounts?.[0].rate).toBeUndefined();
      expect(members[0].amounts?.[0].rateRatio).toBeUndefined();
      expect(members[0].limits).toEqual([expect.objectContaining({ scope: "period",
        amount: expect.objectContaining({ value: 50, unit: "mL" }),
        period: expect.objectContaining({ value: period, unit: "h" }) })]);
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir[0].maxDosePerPeriod).toMatchObject([{ numerator: { value: 50, code: "mL" },
        denominator: { value: period, code: "h" } }]);
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});

describe("review3f authored dotted-unit locale licensing", () => {
  it.each([
    { unit: "มล", dotted: true }, { unit: "มิลลิลิตร", dotted: false }, { unit: "mL", dotted: true }
  ])("preserves the exact registered punctuation license: $unit", ({ unit, dotted }) => {
    const source = `Rinse mouth with 15 ${unit}. for 30 seconds then spit.`;
    const dot = source.indexOf("."), tokens = lexInput(source);
    expect(tokens.some(token => token.sourceStart === dot && token.original === ".")).toBe(!dotted);
    const measuredUnit = tokens.find(token => token.sourceStart === source.indexOf(unit))!;
    expect(measuredUnit.original).toBe(unit + (dotted ? "." : ""));
    expect(source.slice(measuredUnit.sourceStart, measuredUnit.sourceEnd)).toBe(measuredUnit.original);
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const action = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .find(frame => frame.predicate.lemma === "rinse_mouth")!;
      expect(action.args.find(argument => argument.role === "amount")?.quantity).toMatchObject({ value: 15, unit: "mL" });
      if (dotted) expect(action.args).toContainEqual(expect.objectContaining({ role: "duration", quantity: { value: 30, unit: "s" } }));
      else expect(action.span?.end).toBeLessThanOrEqual(dot);
      expect(course.instruction).toBe(source);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["&.5", "& .5", "&0.5", "and .5"])(
    "review3f preserves the complete half-dose after a registered coordinator: %s", amount => {
    const source = "Take 1 tablet at 08:00 " + amount + " tablet at 20:00";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 0.5]);
      expect(members.map(member => member.amounts?.[0].quantity?.unit)).toEqual(["tab", "tab"]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 0.5]);
      expect(projected.fhirNext.step?.flatMap(step => step.component ?? []).map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 0.5]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("review3f uses standalone punctuation for leading decimal tokens without hiding clinical sentence dots", () => {
    const source = "Take 1 tablet at 08:00 &.5 tablet at 20:00";
    const tokens = scanSurfaceTokens(source);
    const half = tokens.find(token => token.original === ".5");
    expect(half).toBeDefined();
    expect(source.slice(half!.start, half!.end)).toBe(".5");
    expect(tokens.some(token => token.original === ".")).toBe(false);
    expect(scanSurfaceTokens("BID.OS").map(token => token.original)).toEqual(["BID", ".", "OS"]);
  });

});

describe("explicit infusion duration ownership", () => {
  const query = { from: "2026-01-05T08:00:00Z", orderedAt: "2026-01-05T08:00:00Z", timeZone: "UTC", limit: 3 };
  it("keeps the inherited infusion onset separate from its explicit runtime", () => {
    const source = "Infuse 50 mg in 30 minutes, then 25 mg in 6 hours over 30 minutes";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const [first, second] = course.stages.map(stage => stage.administrations[0]);
      expect(first.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(second.delayMinutes).toBe(360);
      expect(second.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(second.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-05T14:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 75, unit: "mg" });
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
  it("retains an independent course duration beside a method-owned runtime", () => {
    const source = "Infuse 50 mg in 30 minutes for 5 days", parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].leftovers).toEqual([]);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].schedule?.recurrence).toMatchObject({
        count: 1, occurrenceDuration: 30, occurrenceDurationUnit: "min", courseLength: { value: 5 }
      });
      const length = course.stages[0].administrations[0].schedule!.recurrence!.courseLength!;
      expect(length.code ?? length.unit).toBe("d");
      expect(nextDueDoses(input, query)).toEqual(["2026-01-05T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 5, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 50, unit: "mg" });
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
  it.each([["half an hour", 0.5, "h"], ["30 minutes", 30, "min"]] as const)(
    "uses the shared duration nominal in the rate denominator: %s", (denominator, value, unit) => {
      const source = `Infuse at 25 mL per ${denominator} over 1 hour`, parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toBeUndefined();
        expect(member.amounts?.[0].rateRatio).toMatchObject({
          numerator: { value: 25, unit: "mL" }, denominator: { value, unit }
        });
        expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 1, occurrenceDurationUnit: "h" });
        expect(nextDueDoses(input, query)).toEqual(["2026-01-05T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 50, unit: "mL" });
        expect(course.instruction).toBe(source);
        expect(input).toEqual(before);
      }
    }
  );
  it("retains divided administration cardinality on a single authored date", () => {
    const source = "Infuse 100 mL at 30 mL/hr in 2 divided doses on 5 Jan 2026", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]).toMatchObject({ quantity: { value: 50, unit: "mL" }, rate: { value: 30, unit: "mL/h" } });
      expect(member.schedule?.recurrence?.count).toBe(2);
      expect(member.schedule?.explicitEvents).toEqual(["2026-01-05"]);
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.period).toBeUndefined();
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
});


describe("dated weighted totals retain their daily division frequency", () => {
  it.each(["08:00", "08:00 and 20:00"])("preserves two divisions with only the authored clocks: %s", clocks => {
    const source = `10 mg/kg/day divided into 2 doses on January 5, 2026 at ${clocks}`;
    const parsed = parsePublicSig(source);
    const expected = clocks.includes("and")
      ? ["2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00"]
      : ["2026-01-05T08:00:00+00:00"];
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mg/kg" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      expect(member.schedule?.explicitEvents).toEqual(["2026-01-05"]);
      expect(member.schedule?.recurrence?.clocks).toEqual(clocks.includes("and") ? ["08:00:00", "20:00:00"] : ["08:00:00"]);
      const options = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 4, patientWeightKg: 10 };
      expect(nextDueDoses(input, options)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length * 50, unit: "mg" });
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
});


describe("complete medication quantity constituents", () => {
  it.each([
    ["1.25 to 2.50", 1.25, 2.5], ["1.75 to 2.50", 1.75, 2.5],
    ["between 1 and 2", 1, 2], ["between 1.25 and 2.50", 1.25, 2.5],
    ["between 1.75 and 2.50", 1.75, 2.5], ["1.25-2.50", 1.25, 2.5],
    ["1.25–2.50", 1.25, 2.5]
  ] as const)("retains the full %s medication range", (surface, low, high) => {
    for (const [unit, canonicalUnit] of [["mL", "mL"], ["mg", "mg"], ["tablets", "tab"]]) {
      const source = `Take ${surface} ${unit} daily`;
      const parsed = parsePublicSig(source, { locale: "en" });
      expect(parsed.meta.canonical.clauses.filter(clause => clause.dose)).toHaveLength(1);
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({
        range: { low, high }, unit: canonicalUnit
      });
      expect(parsed.meta.canonical.clauses[0].schedule?.timeOfDay).toBeUndefined();
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages[0].administrations).toHaveLength(1);
        expect(course.stages[0].administrations[0].amounts?.[0].range).toMatchObject({
          low: { value: low, unit: canonicalUnit }, high: { value: high, unit: canonicalUnit }
        });
        expect(course.stages[0].administrations[0].schedule?.recurrence?.clocks).toBeUndefined();
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it.each(["1.25 to 2.50", "between 1.25 and 2.50", "between 1.75 and 2.50", "1.25-2.50"])(
    "retains separate timed doses beside the %s constituent", surface => {
      const source = `Take ${surface} mL at 08:00 and 5 mL at 20:00 daily`;
      const parsed = parsePublicSig(source, { locale: "en" });
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 2 };
        expect(nextDueDoses(input, query)).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 7.5, unit: "mL" });
      }
    }
  );

  it.each([
    ["1-2", "1 to 2", 7], ["1-2", "1-2", 7], ["1-2", "1–2", 7],
    ["1.25-2.50", "1.25 to 2.50", 7.5], ["1.25-2.50", "1.25–2.50", 7.5],
    ["2.50", "2.50", 7.5]
  ] as const)("binds the %s dose through the %s quantity target", (primary, target, maximum) => {
    for (const unit of ["mL", "mg", "tablets"]) {
      const source = `Take ${primary} ${unit} at 08:00 and 5 ${unit} at 20:00 daily. If dizzy, skip the ${target} ${unit} dose.`;
      const parsed = parsePublicSig(source, { locale: "en" });
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const before = structuredClone(input);
        for (const dizzy of [false, true]) {
          const query = {
            from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 2,
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { dizzy })
          };
          expect(nextDueDoses(input, query).filter(value => value.startsWith("2026-01-05")))
            .toEqual(dizzy ? ["2026-01-05T20:00:00+00:00"] : ["2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
            .toMatchObject({ totalUnits: dizzy ? 5 : maximum });
        }
        expect(input).toStrictEqual(before);
      }
    }
  });
});

describe("registered compound units share medication quantity spans", () => {
  it.each([
    ["Apply", "fingertip units", "FTU"],
    ["Instill", "eye drops", "drop"],
    ["Inject", "insulin units", "U"],
    ["Apply", "full applicators", "applicatorful"]
  ])("retains paired and separated ranges for %s %s", (action, unit, canonicalUnit) => {
    for (const surface of ["between 1 and 2", "1 to 2"]) {
      const source = `${action} ${surface} ${unit} daily`, parsed = parsePublicSig(source, { locale: "en" });
      expect(parsed.meta.canonical.clauses.filter(clause => clause.dose)).toHaveLength(1);
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({
        range: { low: 1, high: 2 }, unit: canonicalUnit
      });
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input);
        expect(course.stages[0].administrations[0].amounts?.[0].range).toMatchObject({
          low: { value: 1, unit: canonicalUnit }, high: { value: 2, unit: canonicalUnit }
        });
      }
    }
  });

  it("binds a compound-unit range target beside a different timed amount", () => {
    const parsed = parsePublicSig("Apply 1-2 fingertip units at 08:00 and 5 fingertip units at 20:00 daily. If dizzy, skip the 1 to 2 fingertip units dose.", { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      for (const dizzy of [false, true]) {
        const query = {
          from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 2,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy })
        };
        expect(nextDueDoses(input, query).filter(value => value.startsWith("2026-01-05")))
          .toEqual(dizzy ? ["2026-01-05T20:00:00+00:00"] : ["2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: dizzy ? 5 : 7, unit: "FTU" });
      }
    }
  });
});


describe("reviewed duration cadence and rolling ownership", () => {
  const fresh = (parsed: ReturnType<typeof parsePublicSig>) => [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
  const query = { from: "2026-12-01T18:00:00Z", orderedAt: "2026-12-01T18:00:00Z", timeZone: "UTC", limit: 4 };
  it.each(["for", "over"])("separates an infusion onset from its %s runtime", relation => {
    const parsed = parsePublicSig("Infuse 100 mL in 2 hours " + relation + " 30 minutes");
    for (const input of fresh(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(importCanonicalCourse(input).stages[0].start).toMatchObject({
        anchor: "treatment-start", displacement: { value: 2 }
      });
      expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T20:00:00+00:00"]);
    }
  });
  it("keeps a single IN runtime and a separate course length", () => {
    for (const suffix of ["", " for 3 days"]) for (const input of fresh(parsePublicSig("Infuse 100 mL in 2 hours" + suffix))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.delayMinutes).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ occurrenceDuration: 2, occurrenceDurationUnit: "h" });
      if (suffix) expect(member.schedule?.recurrence?.courseLength).toMatchObject({ value: 3 });
    }
  });
  it.each(["night", "nights"])("retains the anchor of compact %s cadence", unit => {
    for (const input of fresh(parsePublicSig("Take 1 tablet 1x/" + unit))) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ frequency: 1, period: 1, periodUnit: "d", anchors: [EventTiming.Night] });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/night/u);
      expect(nextDueDoses(input, { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z",
        timeZone: "UTC", limit: 1, eventClock: { NIGHT: "22:15" }, frequencyDefaults: { byCode: { QD: ["08:45"] } } }))
        .toEqual(["2026-12-01T22:15:00+00:00"]);
    }
    expect(parsePublicSig("Take 1 tablet 1x/day").meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence?.anchors).toBeUndefined();
  });
  it.each(["within", "over"])("retains the full unresolved %s civil window without inventing a calendar cap", lead => {
    const warning = "maximum 2 doses " + lead + " 1 day";
    for (const input of fresh(parsePublicSig("Take 1 tablet every 6 hours, " + warning))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(member.limits).toContainEqual(expect.objectContaining({ count: 2, scope: "period", text: warning }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split(warning)).toHaveLength(2);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T18:00:00+00:00", "2026-12-02T00:00:00+00:00", "2026-12-02T06:00:00+00:00", "2026-12-02T12:00:00+00:00"]);
    }
  });
  it("keeps an elapsed occurrence window executable", () => {
    for (const input of fresh(parsePublicSig("Take 1 tablet every 6 hours, maximum 2 doses over 24 hours")))
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T18:00:00+00:00", "2026-12-02T00:00:00+00:00", "2026-12-02T18:00:00+00:00", "2026-12-03T00:00:00+00:00"]);
  });
});

describe("reviewed complete night interval ownership", () => {
  it.each([
    ["twice every night", 1, [EventTiming.Night]],
    ["twice every 2 nights", 2, [EventTiming.Night]],
    ["twice every day", 1, undefined]
  ] as const)("retains the count and authored daypart in %s", (cadence, period, anchors) => {
    const source = "Take 1 tablet " + cadence, parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors).toEqual(anchors);
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each(["1-2x/night", "q1night", "q2nights", "q2 nights", "q1-2nights",
    "every night", "every other night", "every 2 nights", "every 1-2 nights",
    "every 1 to 2 nights", "every 1 night to 2 nights"])("retains the night anchor in %s", cadence => {
    const parsed = parsePublicSig("Take 1 tablet " + cadence);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.anchors).toEqual([EventTiming.Night]);
      expect(recurrence?.periodUnit).toBe("d");
    }
  });
});

describe("reviewed complete infusion runtime daughter", () => {
  it.each(["for", "over"])("shares fractional and numeric runtime meanings after %s", lead => {
    for (const duration of ["30 minutes", "0.5 hours", "half an hour", "one and a half hours"]) {
      const parsed = parsePublicSig("Infuse 100 mL in 2 hours " + lead + " " + duration);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input), r = course.stages[0].administrations[0].schedule?.recurrence;
        expect(course.stages[0].start).toMatchObject({ anchor: "treatment-start", displacement: { value: 2 } });
        expect(r?.occurrenceDuration).toBe(duration === "30 minutes" ? 30 : duration.startsWith("one") ? 1.5 : 0.5);
        expect(r?.occurrenceDurationUnit).toBe(duration === "30 minutes" ? "min" : "h");
        expect(r?.courseLength).toBeUndefined();
        expect(nextDueDoses(input, { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 1 }))
          .toEqual(["2026-12-01T02:00:00+00:00"]);
      }
    }
  });
});

describe("reviewed complete elapsed onset ownership", () => {
  const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 1 };
  it.each(["for", "over"])("keeps a complete fractional onset before a %s runtime", lead => {
    for (const [onset, expected] of [["half an hour", "00:30"], ["one and a half hours", "01:30"]]) {
      const parsed = parsePublicSig("Infuse 100 mL in " + onset + " " + lead + " 30 minutes");
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input), recurrence = course.stages[0].administrations[0].schedule?.recurrence;
        expect(course.stages[0].start?.anchor).toBe("treatment-start");
        expect(recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
        expect(recurrence?.courseLength).toBeUndefined();
        expect(nextDueDoses(input, query)).toEqual(["2026-12-01T" + expected + ":00+00:00"]);
      }
    }
  });
  it.each(["in", "after"])("uses the same complete %s onset for ordinary administration", lead => {
    for (const [onset, expected] of [["half an hour", "00:30"], ["one and a half hours", "01:30"]]) {
      const parsed = parsePublicSig("Take 1 tablet " + lead + " " + onset);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)])
        expect(nextDueDoses(input, query)).toEqual(["2026-12-01T" + expected + ":00+00:00"]);
    }
  });
  it.each(["for", "over"])("retains an approximate fractional runtime after %s", lead => {
    const parsed = parsePublicSig("Infuse 100 mL in 2 hours " + lead + " approximately half an hour");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)])
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ occurrenceDuration: 0.5, occurrenceDurationUnit: "h", occurrenceDurationComparator: "~" });
  });
  it("does not manufacture an exact onset from an approximate duration", () => {
    const parsed = parsePublicSig("Take 1 tablet in approximately half an hour");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].start?.displacement).toBeUndefined();
      expect(course.stages[0].administrations[0].delayMinutes).toBeUndefined();
    }
  });
});

describe("reviewed selected method duration licenses", () => {
  const minutes = (quantity: { value?: number; code?: string; unit?: string } | undefined) =>
    quantity === undefined ? undefined : quantity.value! * ((quantity.code ?? quantity.unit) === "h" ? 60 : 1);
  it.each([undefined, [], ["in"], ["for"], ["in", "for"]].map(licenses => ({ licenses })))("honors the complete registered introducer list $licenses", ({ licenses }) => {
    const stock = getMedicationInstructionAction("infuse")!;
    const definition = { ...stock, code: "pump", display: "Pump", aliases: ["pump"], i18n: {},
      administrationDurationIntroducers: licenses };
    for (const source of ["Pump 100 mL for 30 minutes", "Pump 100 mL in 2 hours for 30 minutes", "Pump 100 mL in 2 hours, for 30 minutes"]) {
      const parsed = parsePublicSig(source, { instructionActionMap: { pump: definition } });
      const hasIn = source.includes(" in "), allowsIn = licenses?.includes("in"), allowsFor = licenses?.includes("for");
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input), member = course.stages[0].administrations[0], r = member.schedule?.recurrence;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
        expect(r?.occurrenceDuration === undefined ? undefined : r.occurrenceDuration * (r.occurrenceDurationUnit === "h" ? 60 : 1))
          .toBe(allowsFor ? 30 : hasIn && allowsIn ? 120 : undefined);
        expect(minutes(r?.courseLength)).toBe(allowsFor ? undefined : 30);
        expect((member.delayMinutes ?? 0) + (minutes(course.stages[0].start?.displacement) ?? 0))
          .toBe(hasIn && (!allowsIn || allowsFor) ? 120 : 0);
      }
    }
  });
  it.each([[], ["in"]].map(licenses => ({ licenses })))("honors explicit stock Infuse override $licenses in the volume construction", ({ licenses }) => {
    const definition = { ...getMedicationInstructionAction("infuse")!, administrationDurationIntroducers: licenses };
    for (const source of ["Infuse 100 mL for 30 minutes", "Infuse 100 mL in 2 hours for 30 minutes", "Infuse 100 mL in 2 hours, for 30 minutes"]) {
      const parsed = parsePublicSig(source, { instructionActionMap: { infuse: definition } });
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input), member = course.stages[0].administrations[0], r = member.schedule?.recurrence;
        const hasIn = source.includes(" in "), allowsIn = licenses.includes("in");
        expect(r?.occurrenceDuration === undefined ? undefined : r.occurrenceDuration * (r.occurrenceDurationUnit === "h" ? 60 : 1))
          .toBe(hasIn && allowsIn ? 120 : undefined);
        expect(minutes(r?.courseLength)).toBe(30);
        expect((member.delayMinutes ?? 0) + (minutes(course.stages[0].start?.displacement) ?? 0))
          .toBe(hasIn && !allowsIn ? 120 : 0);
      }
    }
  });
  it.each(["Administer", "Pump", "Infuse"].flatMap(head => [[], ["in"]].flatMap(licenses =>
    ["for", "over"].map(lead => ({ head, licenses, lead })))))
  ("keeps the selected $head $licenses license before dimensional $lead fallback", ({ head, licenses, lead }) => {
    const definition = { ...getMedicationInstructionAction(head === "Pump" ? "infuse" : head.toLowerCase())!,
      code: head.toLowerCase(), display: head, aliases: [head.toLowerCase()], i18n: {},
      administrationDurationIntroducers: licenses };
    for (const prefix of ["", " in 2 hours"]) {
      const parsed = parsePublicSig(head + " 100 mL" + prefix + " " + lead + " 30 minutes",
        { instructionActionMap: { [head.toLowerCase()]: definition } });
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input), member = course.stages[0].administrations[0], r = member.schedule?.recurrence;
        const runtime = Boolean(prefix) && licenses.includes("in");
        expect(r?.occurrenceDuration === undefined ? undefined : r.occurrenceDuration * (r.occurrenceDurationUnit === "h" ? 60 : 1))
          .toBe(runtime ? 120 : undefined);
        expect(minutes(r?.courseLength)).toBe(30);
        expect((member.delayMinutes ?? 0) + (minutes(course.stages[0].start?.displacement) ?? 0))
          .toBe(prefix && !runtime ? 120 : 0);
        if (!runtime) expect(member.amounts?.[0].rateRatio).toBeUndefined();
      }
    }
  });
  it("keeps registered unit restrictions on local and inherited duration complements", () => {
    const stock = getMedicationInstructionAction("infuse")!;
    const definition = { ...stock, code: "pump", display: "Pump", aliases: ["pump"], i18n: {},
      administrationDurationUnitsByIntroducer: { ...stock.administrationDurationUnitsByIntroducer, in: [FhirPeriodUnit.Hour] } };
    const options = { instructionActionMap: { pump: definition } };
    const days = parsePublicSig("Pump 50 mg for 3 days", options);
    for (const input of [days.meta.canonical.course!, structuredClone(days.fhir), structuredClone(days.fhirNext)]) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.courseLength?.value).toBe(3);
      expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("d");
      expect(recurrence?.occurrenceDuration).toBeUndefined();
    }
    for (const [elapsed, licensed] of [["2 hours", true], ["120 minutes", false]] as const) {
      const parsed = parsePublicSig("Pump 50 mg over 30 minutes, then 25 mg in " + elapsed, options);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input).stages[1].administrations[0], r = course.schedule?.recurrence;
        expect(r?.occurrenceDuration === undefined ? undefined : r.occurrenceDuration * (r.occurrenceDurationUnit === "h" ? 60 : 1))
          .toBe(licensed ? 120 : undefined);
        expect(course.delayMinutes ?? 0).toBe(licensed ? 0 : 120);
      }
    }
  });
  it("keeps stock elapsed runtimes distinct from course days", () => {
    for (const source of ["Infuse 100 mL for 30 minutes", "Give 100 mL for 30 minutes", "100 mL over 30 minutes"]) {
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence)
          .toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      }
    }
    for (const source of ["Infuse 100 mL daily for 3 days", "Infuse 100 mL in 2 hours for 3 days"]) {
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const r = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
        expect(r?.courseLength?.value).toBe(3);
        expect(r?.courseLength?.code ?? r?.courseLength?.unit).toBe("d");
        expect(r?.occurrenceDuration).toBe(source.includes(" in ") ? 2 : undefined);
      }
    }
  });
});


describe("review 89 quantity ownership", () => {
  it.each([
    ["0.05 mcg/kg/min", false, "min", true],
    ["0.05–0.1 mcg/kg/min", true, "min", true],
    ["0.05 to 0.1 mcg/kg/min", true, "min", true],
    ["between 0.05 and 0.1 mcg/kg/min", true, "min", true],
    ["0.05 mcg/kg/h", false, "h", true],
    ["0.05–0.1 mcg/kg/h", true, "h", true],
    ["Infuse at 0.05 to 0.1 mcg/kg/min", true, "min"]
  ] as const)("keeps the elapsed weight rate classification for %s", (source, ranged, periodUnit, periodTotal) => {
    const parsed = parsePublicSig(source), before = structuredClone(parsed);
    const quantity = parsed.meta.canonical.clauses[0].clinicalQuantity!;
    expect(quantity).toMatchObject({ representation: "rate-quantity", status: "resolved",
      numerator: { ...(ranged ? { range: { low: 0.05, high: 0.1 } } : { value: 0.05 }), unit: "ug" },
      denominators: [{ value: 1, unit: "kg", dimension: "patient-mass" },
        { value: 1, unit: periodUnit, dimension: "time" }], requiresPatientWeight: true });
    expect(quantity.dailyTotal).toBe(periodTotal);
    expect(quantity.projectedDose).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const saved = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      const amount = member.amounts![0], unit = "ug/kg/" + periodUnit;
      if (ranged) {
        expect(amount.rateRange).toMatchObject({ low: { value: 0.05, unit }, high: { value: 0.1, unit } });
        expect(amount.rate).toBeUndefined();
      } else {
        expect(amount.rate).toMatchObject({ value: 0.05, unit });
        expect(amount.rateRange).toBeUndefined();
      }
      expect(amount.quantity).toBeUndefined();
      expect(amount.range).toBeUndefined();
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(input).toEqual(saved);
    }
    expect(parsed).toEqual(before);
  });

  it.each([
    ["Apply ~2 fingertip units daily", 4, "FTU"],
    ["Apply approximately 2 fingertip units daily", 5, "FTU"],
    ["Inject ~2 insulin units daily", 4, "U"],
    ["Instill ~2 eye drops at 08:00", 4, "drop"],
    ["Apply ~2 FTU at 08:00", 3, "FTU"]
  ] as const)("owns the complete comparator-qualified unit in %s", (source, end, unit) => {
    const tokens = tokenize(source), savedTokens = structuredClone(tokens);
    expect(explicitDoseLexicalEnd(tokens, 1)).toBe(end);
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 2, unit, comparator: "~" });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const saved = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit, comparator: "~" });
      if (source.endsWith("08:00")) expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(input).toEqual(saved);
    }
    expect(tokens).toEqual(savedTokens);
  });

  it("keeps scalar, range and bounded compound-unit ends separate from a real clock", () => {
    expect(explicitDoseLexicalEnd(tokenize("Apply 2 FTU at 08:00"), 1)).toBe(3);
    expect(explicitDoseLexicalEnd(tokenize("Apply 1 to 2 fingertip units at 08:00"), 1)).toBe(6);
    expect(explicitDoseLexicalEnd(tokenize("Apply ~2 fingertip units daily"), 1, undefined, 3)).toBeUndefined();
  });
});


describe("review89 shared weight denominator classification", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const families = [
    { unit: "mcg/kg/min", numeratorUnit: "ug", low: 0.05, high: 0.1, period: 1, periodUnit: "min" },
    { unit: "mg/kg/h", numeratorUnit: "mg", low: 1, high: 2, period: 1, periodUnit: "h" },
    { unit: "mg/kg/30min", numeratorUnit: "mg", low: 1, high: 2, period: 30, periodUnit: "min" },
    { unit: "mg/kg/day", numeratorUnit: "mg", low: 10, high: 20, period: 1, periodUnit: "d" }
  ] as const;
  const cases = families.flatMap(family => [false, true].flatMap(ranged =>
    ["bare", "infuse", "at", "iv"].map(head => {
      const amount = (ranged ? family.low + "-" + family.high : String(family.low)) + " " + family.unit;
      return { ...family, ranged, source: head === "infuse" ? "Infuse " + amount : head === "at"
        ? "at " + amount : head === "iv" ? amount + " IV" : amount,
        // IV supplies a route; a daily weight denominator remains a total unless an explicit rate head owns it.
        rate: family.periodUnit !== "d" || head === "infuse" || head === "at",
        periodTotal: head === "bare" || family.periodUnit === "d" && head === "iv" };
    })
  ));
  it.each(cases)("keeps scalar and range denominator ownership for $source", fixture => {
    const parsed = parsePublicSig(fixture.source), before = fresh(parsed);
    const quantity = parsed.meta.canonical.clauses[0].clinicalQuantity!;
    expect(quantity).toMatchObject({
      representation: fixture.rate ? "rate-quantity" : "dose",
      status: fixture.rate ? "resolved" : "incomplete",
      numerator: { ...(fixture.ranged ? { range: { low: fixture.low, high: fixture.high } } : { value: fixture.low }),
        unit: fixture.numeratorUnit },
      denominators: [{ value: 1, unit: "kg", dimension: "patient-mass" },
        { value: fixture.period, unit: fixture.periodUnit, dimension: "time" }]
    });
    expect(quantity.dailyTotal).toBe(fixture.periodTotal ? true : undefined);
    expect(quantity.projectedDose).toBeUndefined();
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const saved = fresh(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      const amount = member.amounts![0];
      if (fixture.ranged) {
        const unit = fixture.numeratorUnit + "/kg/" + (fixture.period === 1 ? "" : fixture.period) + fixture.periodUnit;
        expect(amount.rateRange).toMatchObject({ low: { value: fixture.low, unit }, high: { value: fixture.high, unit } });
      } else expect(amount.rate).toMatchObject({ value: fixture.low / fixture.period,
        unit: fixture.numeratorUnit + "/kg/" + fixture.periodUnit });
      expect(amount.quantity).toBeUndefined();
      expect(amount.range).toBeUndefined();
      expect(input).toEqual(saved);
    }
    expect(parsed).toEqual(before);
  });

  it.each(["mg/kg", "mg/kg/dose"].flatMap(unit => [false, true].map(ranged => ({ unit, ranged }))))
  ("keeps a $unit $ranged dose without a time denominator", ({ unit, ranged }) => {
    const parsed = parsePublicSig((ranged ? "10-20" : "10") + " " + unit);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "dose", status: "resolved", denominators: [{ value: 1, unit: "kg", dimension: "patient-mass" }]
    });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.dailyTotal).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject(
      ranged ? { range: { low: 10, high: 20 }, unit: "mg/kg" } : { value: 10, unit: "mg/kg" });
  });

  it.each([false, true])("keeps the explicit divided daily total for range=%s", ranged => {
    const parsed = parsePublicSig((ranged ? "10-20" : "10") + " mg/kg/day in 2 divided doses");
    expect(parsed.meta.canonical.clauses[0]).toMatchObject({
      dose: { ...(ranged ? { range: { low: 5, high: 10 } } : { value: 5 }), unit: "mg/kg" },
      clinicalQuantity: { representation: "dose", status: "resolved", dividedDoseCount: 2 },
      schedule: { frequency: 2, period: 1, periodUnit: "d" }
    });
  });

  it.each([".5h", "2h", "12h", "24h", "week"])("shares an admitted numeric or calendar denominator /%s", period => {
    for (const amount of ["1", "1-2"]) {
      const parsed = parsePublicSig(amount + " mg/kg/" + period);
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        representation: period === "24h" ? "dose" : "rate-quantity",
        status: period === "24h" ? "incomplete" : "resolved", requiresPatientWeight: true, dailyTotal: true
      });
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.reviewReason)
        .toBe(period === "24h" ? "incomplete-weight-based-dose" : undefined);
      expect(parsed.meta.leftoverText).toBeUndefined();
    }
  });

  const runtimes = [
    { amount: "0.05", range: "0.05-0.1", unit: "mcg/kg/min", total: 420, totalUnit: "ug" },
    { amount: "1", range: "1-2", unit: "mg/kg/30min", total: 280, totalUnit: "mg" },
    { amount: "10", range: "10-20", unit: "mg/kg/day", total: 700 / 12, totalUnit: "mg" }
  ] as const;
  it.each(runtimes.flatMap(fixture => [false, true].flatMap(ranged => [false, true].map(headed => ({
    ...fixture, ranged, headed, source: (headed ? "Infuse " : "") +
      (ranged ? fixture.range : fixture.amount) + " " + fixture.unit + " for 2 hours"
  })))))
  ("retains the administration duration or daily-total course bound for $source", fixture => {
    const parsed = parsePublicSig(fixture.source), before = fresh(parsed);
    const rate = fixture.headed || fixture.unit !== "mg/kg/day";
    const warnings = parseClauseSign(fixture.source)?.warnings ?? [];
    const weightRateWarning = "Weight-based rate: patientWeightKg is required to calculate the absolute medication amount.";
    if (rate) expect(warnings).toContain(weightRateWarning);
    else expect(warnings).not.toContain(weightRateWarning);
    const query = { from: "2027-01-05T00:00:00Z", orderedAt: "2027-01-05T00:00:00Z",
      timeZone: "UTC", durationValue: 4, durationUnit: FhirPeriodUnit.Hour, patientWeightKg: 70 };
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      if (rate) {
        expect(row.timing?.repeat).toMatchObject({ count: 1, duration: 2, durationUnit: "h" });
        expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      } else {
        expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 2, code: "h" });
        expect(row.timing?.repeat?.duration).toBeUndefined();
        expect(row.timing?.repeat?.count).toBeUndefined();
      }
    }
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const saved = fresh(input), recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      if (rate) {
        expect(recurrence).toMatchObject({ count: 1, occurrenceDuration: 2, occurrenceDurationUnit: "h" });
        expect(recurrence?.courseLength).toBeUndefined();
        if (fixture.ranged && fixture.unit === "mg/kg/30min")
          expect(() => calculateTotalUnits({ dosage: input, ...query }))
            .toThrowError(expect.objectContaining({ code: "rate-units-unresolved" }));
        else {
          const supply = calculateTotalUnits({ dosage: input, ...query });
          // The finite ranged endpoint doubles each scalar fixture: e.g.
          // 0.1 mcg/kg/min x 70 kg x 120 min = 840 mcg maximum.
          expect(supply.totalUnits).toBeCloseTo(fixture.total * (fixture.ranged ? 2 : 1), 10);
          expect(supply.unit).toBe(fixture.totalUnit);
          if (fixture.ranged) expect(supply.quantityKind).toBe("maximum");
        }
      } else {
        expect(recurrence?.courseLength?.value).toBe(2);
        expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("h");
        expect(recurrence?.occurrenceDuration).toBeUndefined();
      }
      expect(input).toEqual(saved);
    }
    expect(parsed).toEqual(before);
  });

  it.each([
    { source: "Infuse 30 mcg/kg/min in 3 divided doses", ranged: false },
    { source: "at 30 mcg/kg/min in 3 divided doses", ranged: false },
    { source: "at 30–60 mcg/kg/min in 3 divided doses", ranged: true }
  ])("does not divide the separately licensed rate in $source", ({ source, ranged }) => {
    const parsed = parsePublicSig(source), before = fresh(parsed);
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "rate-quantity", status: "resolved",
      numerator: { ...(ranged ? { range: { low: 30, high: 60 } } : { value: 30 }), unit: "ug" }
    });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.dailyTotal).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const saved = fresh(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      if (ranged) expect(member.amounts?.[0].rateRange).toMatchObject({
        low: { value: 30, unit: "ug/kg/min" }, high: { value: 60, unit: "ug/kg/min" }
      });
      else expect(member.amounts?.[0].rate).toMatchObject({ value: 30, unit: "ug/kg/min" });
      expect(member.amounts?.[0].quantity).toBeUndefined();
      expect(member.amounts?.[0].range).toBeUndefined();
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(input).toEqual(saved);
    }
    expect(parsed).toEqual(before);
  });

  it("uses the selected action's existing rate license for either daily numerator shape", () => {
    const stock = getMedicationInstructionAction("infuse")!;
    const options = { instructionActionMap: { infuse: { ...stock, administrationDurationIntroducers: [] } } };
    for (const amount of ["10", "10-20"]) {
      const source = "Infuse " + amount + " mg/kg/day";
      expect(parsePublicSig(source, options).meta.canonical.clauses[0].clinicalQuantity)
        .toMatchObject({ representation: "dose", status: "incomplete", dailyTotal: true });
      expect(parsePublicSig(source).meta.canonical.clauses[0].clinicalQuantity)
        .toMatchObject({ representation: "rate-quantity", status: "resolved" });
    }
  });
});


describe("review89 compound dose boundary ownership", () => {
  const units = [
    { first: "fingertip unit", second: "fingertip units", unit: "FTU", verb: "Apply" },
    { first: "cm ribbon", second: "cm ribbons", unit: "cm ribbon", verb: "Apply" },
    { first: "eye drop", second: "eye drops", unit: "drop", verb: "Instill" },
    { first: "FTU", second: "FTU", unit: "FTU", verb: "Apply" },
    { first: "FTU", second: "fingertip units", unit: "FTU", verb: "Apply" }
  ];
  const qualifiers = [
    { text: "at most ", comparator: "<=" }, { text: "at least ", comparator: ">=" },
    { text: "up to ", comparator: "<=" }, { text: "approximately ", comparator: "~" },
    { text: "", comparator: undefined }
  ];
  const cases = units.flatMap(unit => qualifiers.flatMap(qualifier => ["", ","].map(separator => ({
    ...unit, ...qualifier,
    source: unit.verb + " 1 " + unit.first + " in the morning" + separator + " " + qualifier.text + "2 " + unit.second + " at night"
  }))));
  it.each(cases)("keeps both complete quantities and their schedules in $source", fixture => {
    const parsed = parsePublicSig(fixture.source);
    expect(parsed.meta.canonical.clauses.filter(clause => clause.dose).map(clause => clause.dose)).toEqual([
      { value: 1, unit: fixture.unit },
      { value: 2, unit: fixture.unit, ...(fixture.comparator ? { comparator: fixture.comparator } : {}) }
    ]);
    expect(parsed.fhir.map(dosage => dosage.timing?.repeat?.when)).toEqual([["MORN"], ["NIGHT"]]);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      const amounts = course.stages.flatMap(stage => stage.administrations.flatMap(member => member.amounts ?? []));
      expect(amounts.map(amount => amount.quantity)).toMatchObject([
        { value: 1, unit: fixture.unit },
        { value: 2, unit: fixture.unit, ...(fixture.comparator ? { comparator: fixture.comparator } : {}) }
      ]);
      expect(input).toEqual(saved);
    }
  });
  it.each([
    { amount: "half a fingertip unit", value: 0.5, unit: "FTU", second: "fingertip units" },
    { amount: "one and a half fingertip units", value: 1.5, unit: "FTU", second: "fingertip units" },
    { amount: "1/2 fingertip unit", value: 0.5, unit: "FTU", second: "fingertip units" },
    { amount: "one half cm ribbon", value: 0.5, unit: "cm ribbon", second: "cm ribbons" }
  ])("keeps the complete fraction $amount beside its next dose", fixture => {
    const parsed = parsePublicSig("Apply " + fixture.amount + " in the morning 2 " + fixture.second + " at night");
    expect(parsed.meta.canonical.clauses.filter(clause => clause.dose).map(clause => clause.dose)).toEqual([
      { value: fixture.value, unit: fixture.unit }, { value: 2, unit: fixture.unit }
    ]);
    expect(parsed.fhir.map(dosage => dosage.timing?.repeat?.when)).toEqual([["MORN"], ["NIGHT"]]);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
});


describe("review65 quantity-wire shared clinical constituents", () => {
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [
    parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))
  ];
  it.each(["Infuse", "Drip", "Pump"])("uses the selected %s action for per-time quantities", head => {
    const options = head === "Pump" ? { instructionActionMap: {
      pump: { ...getMedicationInstructionAction("infuse")!, code: "pump", display: "Pump", aliases: ["pump"] }
    } } : undefined;
    const parsed = parsePublicSig(head + " 100 mL/hr", options);
    for (const input of views(parsed)) {
      const amount = importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0];
      expect(amount?.rate).toMatchObject({ value: 100, unit: "mL/h" });
      expect(amount?.quantity).toBeUndefined();
    }
  });
  it.each([
    ["fingertip unit", "fingertip units", "FTU"],
    ["eye drop", "eye drops", "drop"],
    ["cm ribbon", "cm ribbons", "cm ribbon"],
    ["tablet", "tablets", "tab"]
  ] as const)("retains the complete %s unit in a period maximum", (single, plural, unit) => {
    const parsed = parsePublicSig("Apply 1 " + single + " daily; maximum 2 " + plural + " per day");
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
      expect(member.limits).toEqual(expect.arrayContaining([
        expect.objectContaining({ scope: "period", amount: expect.objectContaining({ value: 2, unit }),
          period: expect.objectContaining({ value: 1, unit: "d" }) })
      ]));
    }
  });
  it("preserves the existing compact maximum denominator", () => {
    const parsed = parsePublicSig("Take 1 tablet daily; maximum 2 tablets/day");
    expect(parsed.meta.canonical.clauses[0].schedule?.maxDosePerPeriod)
      .toEqual([{ amount: 2, unit: "tab", period: 1, periodUnit: "d" }]);
  });
  it.each(["Infuse 500 mL IV over 2 hours", "Infuse 1 g in 500 mL IV over 2 hours"])
  ("uses the configured marked IV route in %s", source => {
    const parsed = parsePublicSig(source, { routeMap: { iv: RouteCode["Intravenous central route (qualifier value)"] } });
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.route?.coding).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "418114005" })
      ]));
      expect(member.amounts?.[0].quantity).toMatchObject(source.includes("1 g")
        ? { value: 1, unit: "g" } : { value: 500, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ occurrenceDuration: 2, occurrenceDurationUnit: "h" });
    }
  });
  it.each(["Infuse 100 mL over 1–2 hours", "Infuse 100 mL for 1–2 hours", "100 mL over 1–2 hours"])
  ("preserves fixed total and both runtime endpoints in %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(member.amounts?.[0].rate).toBeUndefined();
      expect(member.amounts?.[0].rateRatio).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceDurationRange).toEqual({
        low: { value: 1, unit: "h" }, high: { value: 2, unit: "h" }
      });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLengthRange).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, from: "2026-01-05T00:00:00Z",
        orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: "d" }).totalUnits).toBe(100);
    }
  });
  it("keeps an authored rate independent of its runtime range", () => {
    const parsed = parsePublicSig("Infuse 50 mL/h over 1–2 hours");
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].rate).toMatchObject({ value: 50, unit: "mL/h" });
      expect(member.schedule?.recurrence?.occurrenceDurationRange).toEqual({
        low: { value: 1, unit: "h" }, high: { value: 2, unit: "h" }
      });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
    }
  });
  it("preserves scalar infusion and separately licensed course durations", () => {
    const scalar = parsePublicSig("Infuse 100 mL over 1 hour");
    expect(scalar.meta.canonical.course!.stages[0].administrations[0].amounts?.[0].rateRatio)
      .toMatchObject({ numerator: { value: 100, unit: "mL" }, denominator: { value: 1, unit: "h" } });
    const course = parsePublicSig("Infuse 100 mL for 2 days");
    expect(course.meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence?.courseLength)
      .toMatchObject({ value: 2, unit: "d" });
    expect(course.meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
  });
});

describe("review65 quantity-wire opposing public constituents", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [
    parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)
  ];
  it.each([
    "Infuse at 1.25 - 2.50 mL/h",
    "Infuse 100 mL at 1.25 - 2.50 mL/h",
    "Infuse at 1.25 -2.50mL/h"
  ])("preserves the complete AT-owned rate range in %s", source => {
    for (const input of views(parsePublicSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].rateRange).toMatchObject({
        low: { value: 1.25, unit: "mL/h" }, high: { value: 2.5, unit: "mL/h" }
      });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.amounts?.[0].quantity?.value).toBe(source.includes("100") ? 100 : undefined);
    }
  });
  it.each([
    ["Take 1.25 to 2.50 mL daily", 1.25, 2.5],
    ["Take between 1 and 2 mL daily", 1, 2],
    ["Take 1 - 2tabs at 20.30", 1, 2]
  ] as const)("preserves medication range ownership in %s", (source, low, high) => {
    for (const input of views(parsePublicSig(source))) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].range)
        .toMatchObject({ low: { value: low }, high: { value: high } });
    }
  });
  it.each(["Take 1 tablet at 08.30, 12.30 /20.30", "Take 1 tablet at 08:30, 12:30 /20:30",
    "Take 1 tablet at 08.30 /12.30 /20.30"])
  ("preserves the dose at every clock-list member in %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      expect(nextDueDoses(input, { from: "2026-01-05T00:00:00Z",
        orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 3 }))
        .toEqual(["2026-01-05T08:30:00+00:00", "2026-01-05T12:30:00+00:00", "2026-01-05T20:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, from: "2026-01-05T00:00:00Z",
        orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: "d" }).totalUnits).toBe(3);
    }
  });
  it("retains both sentence-separated doses after a closing parenthesis", () => {
    for (const input of views(parsePublicSig("Take 1 tablet daily (with food).2 tablets at bedtime"))) {
      expect(importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    }
  });
  it.each(["Infuse 1 g in 500 mL over 2 hours", "Infuse 1 g in 500 mL over approximately 2 hours"])
  ("keeps the established scalar carrier construction in %s", source => {
    for (const input of views(parsePublicSig(source))) {
      const amount = importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0];
      expect(amount?.quantity).toMatchObject({ value: 1, unit: "g" });
      expect(amount?.rateRatio).toMatchObject({
        numerator: { value: 500, unit: "mL" }, denominator: { value: 2, unit: "h" }
      });
      expect(amount?.rate).toBeUndefined();
    }
  });
  it("retains a separate carrier without creating a point runtime rate", () => {
    const source = "Infuse 1 g in 500 mL over 1–2 hours";
    const parsed = parsePublicSig(source);
    expect(parsed.fhir[0].text).toBe(source);
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(members[0].carrierVolume).toMatchObject({ value: 500, unit: "mL" });
      expect(members[0].schedule?.recurrence?.occurrenceDurationRange).toMatchObject({
        low: { value: 1, unit: "h" }, high: { value: 2, unit: "h" }
      });
      for (const amount of members[0].amounts ?? []) {
        expect(amount.rate).toBeUndefined();
        expect(amount.rateRatio).toBeUndefined();
        expect(amount.rateRange).toBeUndefined();
      }
    }
  });
  it("keeps range completion uncertain at a subsequent phase boundary", () => {
    const parsed = parsePublicSig("Infuse 100 mL over 1–2 hours then infuse 50 mL over 1 hour");
    for (const input of views(parsed)) {
      expect(nextDueDoses(input, { from: "2026-01-05T00:00:00Z",
        orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 3 }))
        .toEqual(["2026-01-05T00:00:00+00:00"]);
    }
  });
});

describe("review65 quantity-wire heterogeneous clock-dose boundaries", () => {
  it.each([
    "Take 1 tab at 08.30 - 2tabs at 20.30",
    "Take 1 tab at 08:30 - 2tabs at 20:30",
    "Take 1 tab at 08.30 –2tabs at 20.30",
    "Take 1 tab at 08:30 –2tabs at 20:30"
  ])("assigns both complete doses to their authored clocks in %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => [member.amounts?.[0].quantity?.value,
        member.schedule?.recurrence?.clocks])).toEqual([[1, ["08:30:00"]], [2, ["20:30:00"]]]);
      expect(calculateTotalUnits({ dosage: input, from: "2026-01-05T00:00:00Z",
        orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: "d" }).totalUnits).toBe(3);
    }
  });

  it.each([
    "กินยา 1 เม็ด เวลา 07:00 น. ครึ่งเม็ด เวลา 11:00 น. และ 1 เม็ด เวลา 15:00 น. ทุกวัน",
    "กินยา 1 เม็ด เวลา 07:00 น. และครึ่งเม็ด เวลา 11:00 น. และ 1 เม็ด เวลา 15:00 น. ทุกวัน",
    "กินยา 1 เม็ด เวลา 07:00, ครึ่งเม็ด เวลา 11:00, 1 เม็ด เวลา 15:00 ทุกวัน",
    "กินยา 1 เม็ด เวลา 07:00 ครึ่งเม็ด เวลา 11:00 และ 1 เม็ด เวลา 15:00 ทุกวัน",
    "กินยา 1 เม็ด เวลา 07:00 น. และ 0.5 เม็ด เวลา 11:00 น. และ 1 เม็ด เวลา 15:00 น. ทุกวัน"
])("retains each amount after its complete authored clock: %s", source => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 6 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => [member.amounts?.[0].quantity?.value,
        member.amounts?.[0].quantity?.unit, member.schedule?.recurrence?.clocks]))
        .toEqual([[1, "tab", ["07:00:00"]], [0.5, "tab", ["11:00:00"]], [1, "tab", ["15:00:00"]]]);
      expect(nextDueDosesDetailed(input, query).map(due => [due.time, due.administration.amounts?.[0].quantity?.value]))
        .toEqual([
          ["2027-01-01T07:00:00+00:00", 1], ["2027-01-01T11:00:00+00:00", 0.5], ["2027-01-01T15:00:00+00:00", 1],
          ["2027-01-02T07:00:00+00:00", 1], ["2027-01-02T11:00:00+00:00", 0.5], ["2027-01-02T15:00:00+00:00", 1]
        ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2.5, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

});

describe("review65 quantity-wire compact compound limit periods", () => {
  it.each([
    ["Apply", "fingertip unit", "fingertip units"],
    ["Instill", "eye drop", "eye drops"],
    ["Inject", "insulin unit", "insulin units"],
    ["Inject", "pen click", "pen clicks"],
    ["Apply", "cm ribbon", "cm ribbons"],
    ["Apply", "inch ribbon", "inch ribbons"],
    ["Take", "unit dose vial", "unit dose vials"],
    ["Insert", "full applicator", "full applicators"]
  ])("enforces the declared compound %s %s cap with an attached denominator", (head, single, plural) => {
    const parsed = parsePublicSig(head + " 1 " + single + " every 6 hours; maximum 2 " + plural + "/day");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity?.value).toBe(1);
      const limit = member.limits?.find(limit => limit.scope === "period");
      expect(limit?.amount?.value).toBe(2);
      expect(limit?.period).toMatchObject({ value: 1, unit: "d" });
      expect(calculateTotalUnits({ dosage: input, from: "2026-01-05T00:00:00Z",
        orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: "d" }).totalUnits).toBe(2);
    }
  });
});


describe("review5ca licensed quantity boundaries", () => {
  it.each(["", ","].flatMap(separator => ["for", "over"].map(lead => ({ separator, lead }))))
  ("retains the simple selected infusion runtime after $separator $lead", ({ separator, lead }) => {
    const parsed = parsePublicSig("Infuse 500 mL" + separator + " " + lead + " 30 minutes");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 500, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
    }
  });
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [
    parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)
  ];
  it.each(["", ","].flatMap(separator => ["over", "for"].map(lead => ({ separator, lead }))))
  ("keeps onset before a licensed $separator $lead runtime", ({ separator, lead }) => {
    const parsed = parsePublicSig("Infuse 500 mL in 2 hours" + separator + " " + lead + " 30 minutes");
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 500, unit: "mL" });
      expect(course.stages[0].start?.displacement).toMatchObject({ value: 2, unit: "h" });
      expect(member.schedule?.recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
    }
  });
  it.each(["via peripheral line", "peripheral-line", "line"].flatMap(alias => [true, false].map(before => ({ alias, before }))))
  ("uses the registered route constituent $alias before=$before for its rate", ({ alias, before }) => {
    const source = before ? alias + " 100 mL/hr" : "100 mL/hr " + alias;
    const parsed = parsePublicSig(source, { routeMap: { [alias]: RouteCode["Intravenous route"] } });
    for (const input of views(parsed)) {
      const saved = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].rate).toMatchObject({ value: 100, unit: "mL/h" });
      expect(member.amounts?.[0].quantity).toBeUndefined();
      expect(member.route?.coding).toEqual(expect.arrayContaining([expect.objectContaining({ code: "47625008" })]));
      expect(input).toEqual(saved);
    }
  });
  it("keeps the complete registered route ahead of an overlapping suffix", () => {
    const parsed = parsePublicSig("via peripheral line 100 mL/hr", { routeMap: {
      "via peripheral line": RouteCode["Intravenous route"], line: RouteCode["Oral route"]
    } });
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].rate).toMatchObject({ value: 100, unit: "mL/h" });
      expect(member.route?.coding).toEqual(expect.arrayContaining([expect.objectContaining({ code: "47625008" })]));
    }
  });
  it.each([undefined, { "via peripheral line": RouteCode["Oral route"] }, { iv: RouteCode["Oral route"] }])
  ("does not license a rate from an unknown or non-IV route %j", routeMap => {
    const source = routeMap?.iv ? "100 mL/hr IV" : "100 mL/hr via peripheral line";
    const parsed = parsePublicSig(source, { routeMap });
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined();
      if (routeMap) expect(member.route?.coding).toEqual(expect.arrayContaining([expect.objectContaining({ code: "26643006" })]));
    }
  });
  it.each(["max", "max."])("keeps %s occurrence ceilings separate from fixed frequency", maximum => {
    const parsed = parsePublicSig("Take 1 tablet as needed for pain, " + maximum + " 3 doses daily");
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].asNeeded).toBe(true);
      expect(members[0].schedule?.recurrence?.occurrenceCap).toEqual({ max: 3, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
    }
  });
});


describe("normalized infusion maximum ownership", () => {
  const infuse = "Infuse 0.1 mcg/kg/min for 1 hour";
  it.each<{ source: string; rate?: number; unit?: string; total: number; outputUnit: string; rateMaximum?: boolean;
    cap?: { amount: number; unit: string; period: number; periodUnit: string } }>([
    { source: infuse, rate: 0.1, unit: "ug/kg/min", total: 120, outputUnit: "ug" },
    ...[", maximum 0.2 mcg/kg/min", ", maximum 0.2 mcg per kg per minute", ", do not exceed 0.2 mcg/kg/min"].map(suffix =>
      ({ source: infuse + suffix, rate: 0.1, unit: "ug/kg/min", total: 120, outputUnit: "ug", rateMaximum: true })),
    { source: "Infuse at 0.1 mcg/kg/min for 1 hour, maximum 0.2 mcg/kg/min", rate: 0.1, unit: "ug/kg/min", total: 120, outputUnit: "ug", rateMaximum: true },
    { source: "Infuse 1 mg/h for 1 hour, maximum 2 mg/h", rate: 1, unit: "mg/h", total: 1, outputUnit: "mg", rateMaximum: true },
    { source: infuse + ", maximum 12 mcg/kg per 60 minutes", rate: 0.1, unit: "ug/kg/min", total: 120, outputUnit: "ug",
      cap: { amount: 12, unit: "ug/kg", period: 60, periodUnit: "min" } },
    { source: infuse + ", maximum 10 mcg/kg per day", rate: 0.1, unit: "ug/kg/min", total: 120, outputUnit: "ug",
      cap: { amount: 10, unit: "ug/kg", period: 1, periodUnit: "d" } },
    { source: "Take 0.1–0.2 mg/kg once as needed, maximum 0.1 mg/kg per hour", total: 2, outputUnit: "mg",
      cap: { amount: 0.1, unit: "mg/kg", period: 1, periodUnit: "h" } }
  ])("retains the existing rate or cumulative owner in $source", c => {
    const parsed = parsePublicSig(c.source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const saved = structuredClone(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      if (c.rate !== undefined) expect(members[0].amounts?.[0].rate).toMatchObject({ value: c.rate, unit: c.unit });
      const limits = members[0].limits ?? [];
      if (c.cap) expect(limits.map(limit => ({ scope: limit.scope, amount: limit.amount?.value, unit: limit.amount?.code ?? limit.amount?.unit,
        period: limit.period?.value, periodUnit: limit.period?.code ?? limit.period?.unit }))).toEqual([{ scope: "period", ...c.cap }]);
      else expect(limits).toEqual([]);
      const supply = calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        durationValue: 1, durationUnit: FhirPeriodUnit.Hour, timeZone: "UTC", patientWeightKg: 20 });
      expect(supply).toMatchObject({ totalUnits: c.total, unit: c.outputUnit });
      if (!c.cap) {
        expect(supply.quantityKind).toBe("scheduled");
        expect(supply.explanation ?? "").not.toMatch(/unevaluable maximum-dose/);
      }
      if (c.rateMaximum) {
        const preview = formatSig(input, "long", { locale: "en" });
        expect(preview).toMatch(/maximum|not exceed/i);
        expect(preview).not.toMatch(/maximum:/i);
      }
      expect(input).toEqual(saved);
    }
  });
});

describe("qualified infusion volumes with runtime ranges", () => {
  it.each([
    { source: "about 500 mL IV over 30–60 min", comparator: "~", maximum: 60 },
    { source: "approximately 500 mL IV over 30–60 min", comparator: "~", maximum: 60 },
    { source: "at least 500 mL IV over 30–60 min", comparator: ">=", maximum: 60 },
    { source: "500 mL IV over 30–60 min", comparator: undefined, maximum: 60 },
    { source: "Infuse about 500 mL IV over 30–60 min", comparator: "~", maximum: 60 },
    { source: "about 500 mL IV over 30 min", comparator: "~", maximum: undefined },
  ])("retains the authored amount and runtime in $source", ({ source, comparator, maximum }) => {
    const parsed = parsePublicSig(source), saved = structuredClone(parsed);
    const native = importCanonicalCourse(parsed);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 500, unit: "mL" });
    expect(parsed.meta.canonical.clauses[0].dose?.comparator).toBe(comparator);
    for (const input of [native, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 500, unit: "mL" });
      expect(members[0].amounts?.[0].quantity?.comparator).toBe(comparator);
      const recurrence = members[0].schedule?.recurrence;
      if (maximum !== undefined) {
        expect(recurrence?.occurrenceDurationRange).toMatchObject({
          low: { value: 30, unit: "min" }, high: { value: maximum, unit: "min" }
        });
      } else {
        expect(recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
        expect(recurrence?.occurrenceDurationMax).toBeUndefined();
      }
      expect(recurrence?.courseLength).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});

describe("numeric additive fractions in guarded administrations", () => {
  it.each([
    { portion: "1 and 1/2 tablets", amount: 1.5 },
    { portion: "1 and 1/4 tablets", amount: 1.25 },
    { portion: "1 and 3/4 tablets", amount: 1.75 },
    { portion: "one and a half tablets", amount: 1.5 },
    { portion: "1 and two quarters tablets", amount: 1.5 },
    { portion: "1.5 tablets", amount: 1.5 },
  ])("keeps the independent consequent dose in $portion", ({ portion, amount }) => {
    const source = "Only if awake, take 1 tablet; only if able to swallow, swallow " +
      portion + "; otherwise hold";
    const parsed = parsePublicSig(source), saved = structuredClone(parsed);
    for (const input of [importCanonicalCourse(parsed), JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, amount]);
      expect(members.map(member => member.amounts?.[0].quantity?.unit)).toEqual(["tab", "tab"]);
      expect(members[0].predicate).toMatchObject({ kind: "state", name: "awake", expected: true });
      expect(members[1].predicate).toMatchObject({ kind: "state", name: "able to swallow", expected: true });
      const graph = members[1].syntax?.instructionGraph;
      const hold = graph?.actions.findIndex(action => action.predicate.lemma === "hold");
      expect(hold).toBeGreaterThanOrEqual(0);
      expect(graph!.actions[hold!].predicate.semanticClass).toBe("withhold-administration");
      expect(graph!.relations?.some(relation => relation.toActionIndex === hold &&
        relation.kind === "unless" && relation.condition !== undefined)).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/otherwise,? hold/i);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


describe("independent carrier volumes with ranged runtimes", () => {
  const carrierUrl = "urn:ezmedicationinput:StructureDefinition:medication-infusion-carrier-volume";
  const materialUrl = "urn:ezmedicationinput:StructureDefinition:medication-infusion-carrier-material";
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    ["Infuse 2 mg in 50 mL over 30–60 min", 2, undefined, undefined, undefined, undefined, false],
    ["Infuse about 2 mg in 50 mL over 30–60 min", 2, undefined, "~", undefined, undefined, false],
    ["Infuse 2 mg in approximately 50 mL over 30–60 min", 2, undefined, undefined, "~", undefined, false],
    ["Infuse 1–2 mg in 50 mL saline over 30–60 min", 1, 2, undefined, undefined, "saline", false],
    ["Infuse 2mg in 50mL normal saline IV over 30–60 min", 2, undefined, undefined, undefined, "normal saline", true],
  ] as const)("preserves the active amount, carrier and both runtime bounds in %s",
    (source, low, high, activeOperator, carrierOperator, material, intravenous) => {
      const parsed = parsePublicSig(source), saved = structuredClone(parsed);
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const input of [importCanonicalCourse(parsed), fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], amount = member.amounts?.[0];
        expect(member.amounts).toHaveLength(1);
        if (high === undefined) {
          expect(amount?.quantity).toMatchObject({ value: low, unit: "mg" });
          expect(amount?.quantity?.comparator).toBe(activeOperator);
        } else {
          expect(amount?.range).toMatchObject({ low: { value: low, unit: "mg" }, high: { value: high, unit: "mg" } });
          expect(amount?.quantity).toBeUndefined();
        }
        expect(member.carrierVolume).toMatchObject({ value: 50, unit: "mL" });
        expect(member.carrierVolume?.comparator).toBe(carrierOperator);
        expect(member.carrierMaterial).toBe(material);
        expect(amount?.rate).toBeUndefined();
        expect(amount?.rateRatio).toBeUndefined();
        expect(amount?.rateRange).toBeUndefined();
        expect(member.schedule?.recurrence?.occurrenceDurationRange).toMatchObject({
          low: { value: 30, unit: "min" }, high: { value: 60, unit: "min" }
        });
        expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        expect(member.route?.coding?.some(coding => coding.code === RouteCode["Nasal route"])).not.toBe(true);
        if (intravenous) expect(member.route?.coding).toEqual(expect.arrayContaining([
          expect.objectContaining({ code: RouteCode["Intravenous route"] })
        ]));
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(preview).toContain("mg");
        expect(preview).toContain("Carrier volume: " + (carrierOperator ?? "") + "50 mL" + (material ? " " + material : ""));
        expect(preview).toContain("30 minutes");
        expect(preview).toContain("60 minutes");
        expect(preview).not.toContain("nasal");
        expect(preview).not.toContain("Rate:");
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
      for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
        const volume = row.extension?.find(extension => extension.url === carrierUrl)?.valueQuantity;
        expect(volume).toMatchObject({ value: 50, unit: "mL" });
        expect(getQuantityComparator(volume)).toBe(carrierOperator);
        expect(row.modifierExtension?.some(extension => extension.url === carrierUrl)).not.toBe(true);
      }
      expect(parsed).toStrictEqual(saved);
    });

  it.each(["Infuse 2 mg in 50 mL over 30 min", "Infuse 2 mg in 50 mL saline over 30 min"])
  ("retains the existing point-runtime carrier ratio in %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [importCanonicalCourse(parsed), fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mg" });
      expect(member.amounts?.[0].rateRatio).toMatchObject({
        numerator: { value: 50, unit: "mL" }, denominator: { value: 30, unit: "min" }
      });
      expect(member.carrierVolume).toBeUndefined();
    }
  });

  it.each(["Infuse 50 mL over 30–60 min", "Infuse about 50 mL IV over 30–60 min"])
  ("keeps the sole volume as the active dose in %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [importCanonicalCourse(parsed), fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 50, unit: "mL" });
      expect(member.amounts?.[0].quantity?.comparator).toBe(source.includes("about") ? "~" : undefined);
      expect(member.carrierVolume).toBeUndefined();
      expect(member.amounts?.[0].rateRatio).toBeUndefined();
    }
  });

  it.each(["r5", "r6"] as const)("retains an independently authored %s carrier and quantity annotations", version => {
    const annotation = { url: "urn:example:carrier-note", valueString: "pharmacy volume" };
    const valueAnnotation = { id: "carrier-value", extension: [{ url: "urn:example:value-note", valueString: "authored" }] };
    const volume = {
      value: 50, unit: "millilitres", system: "http://unitsofmeasure.org", code: "mL", id: "carrier-quantity",
      _value: valueAnnotation,
      ...(version === "r6" ? { comparator: "~" as const, extension: [annotation] } : { extension: [annotation, {
        url: EMA_QUANTITY_COMPARATOR_EXTENSION_URL,
        valueCoding: { system: "http://spor.ema.europa.eu/v1/lists/100000000008", code: "100000000055" }
      }] })
    };
    const range = { low: { value: 30, unit: "minutes", system: "http://unitsofmeasure.org", code: "min", id: "low" },
      high: { value: 1, unit: "hour", system: "http://unitsofmeasure.org", code: "h", id: "high" } };
    const material = { url: materialUrl, id: "vehicle", extension: [{ url: "material", valueString: "saline",
      _valueString: { id: "vehicle-label" } }] };
    const row = { doseAndRate: [{ doseQuantity: { value: 2, unit: "mg" } }],
      timing: { repeat: { count: 1, extension: [{ url: TIMING_ADMINISTRATION_DURATION_EXTENSION_URL, valueRange: range }] } },
      extension: [{ url: carrierUrl, id: "carrier-volume", valueQuantity: volume }, material] };
    const input = version === "r5" ? [row as FhirDosage] : { step: [{ component: [row] }] };
    const before = structuredClone(input), course = importCanonicalCourse(input);
    const member = course.stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mg" });
    expect(member.carrierVolume).toMatchObject({ value: 50, unit: "millilitres", system: "http://unitsofmeasure.org",
      code: "mL", comparator: "~", id: "carrier-quantity", _value: valueAnnotation, extension: [annotation] });
    expect(member.carrierMaterial).toBe("saline");
    expect(member.schedule?.recurrence?.occurrenceDurationRange).toEqual(range);
    expect(member.amounts?.[0].rateRatio).toBeUndefined();
    const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(preview).toContain("Carrier volume: ~50 millilitres saline");
    expect(preview).toContain("30 minutes");
    expect(preview).toContain("1 hour");
    let callbacks = 0;
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized", i18n: {
      formatLong: context => {
        callbacks++;
        expect(context.defaultText).toBe(preview);
        expect(context.formatDefault("long")).toBe(preview);
        return "Reviewed infusion directions.";
      }
    } })).toBe("Reviewed infusion directions.");
    expect(callbacks).toBe(1);
    const projections = projectCanonicalCourse(course);
    for (const projected of [projections.fhir[0], projections.fhirNext.step[0].component[0]]) {
      const marker = projected.extension?.find(extension => extension.url === carrierUrl);
      expect(marker).toMatchObject({ id: "carrier-volume", valueQuantity: { value: 50, unit: "millilitres",
        system: "http://unitsofmeasure.org", code: "mL", id: "carrier-quantity", _value: valueAnnotation } });
      expect(marker?.valueQuantity?.extension).toContainEqual(annotation);
      expect(getQuantityComparator(marker?.valueQuantity)).toBe("~");
      expect(projected.extension).toContainEqual(material);
      expect(projected.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "mg" });
      expect(projected.doseAndRate?.[0].rateRatio).toBeUndefined();
    }
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("ปริมาตรสารละลาย: ~50 millilitres saline");
    expect(input).toStrictEqual(before);
  });
});


describe("a8e review per-night dose ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each(["night", "day"] as const)("retains the independently authored dose per %s", denominator => {
    const source = "Take 2 mg/" + denominator, parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mg" });
      expect(member.amounts?.[0].rate).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(member.schedule?.recurrence?.anchors).toEqual(denominator === "night" ? [EventTiming.Night] : undefined);
      if (denominator === "night")
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/2 mg.*night/i);
      expect(input).toEqual(before);
    }
  });

  it("preserves a licensed hourly infusion as a rate", () => {
    const parsed = parsePublicSig("Infuse at 2 mg/hour");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].rate).toMatchObject({ value: 2, unit: "mg/h" });
      expect(member.amounts?.[0].quantity).toBeUndefined();
      expect(input).toEqual(before);
    }
  });
});

describe("focused review shared million dose range", () => {
  it.each([
    ["Inject between 1 and 2 million units", 1000000, 2000000],
    ["Inject 1-2 million units", 1000000, 2000000],
    ["Inject 1 to 2 million units", 1000000, 2000000],
    ["Inject 500000 to 1 million units", 500000, 1000000],
    ["Inject between 500000 and 1 million units", 500000, 1000000],
    ["Inject 500000-1 million units", 500000, 1000000],
    ["Inject between 1 million and 2 million units daily at 08:00", 1000000, 2000000],
    ["Inject between 1 million and 1500000 units", 1000000, 1500000],
    ["Inject between 1 and 2 units", 1, 2]
  ] as const)("preserves both independently understood dose bounds: %s", (source, low, high) => {
    const parsed = parsePublicSig(source);
    const member = parsed.meta.canonical.course!.stages[0].administrations[0];
    expect(member.amounts?.[0].range).toMatchObject({
      low: { value: low, unit: "U" }, high: { value: high, unit: "U" }
    });
    expect(member.amounts?.[0].quantity).toBeUndefined();
    if (source.endsWith("at 08:00")) expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    for (const dosage of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(dosage.doseAndRate?.[0].doseRange).toMatchObject({
        low: { value: low, unit: "U" }, high: { value: high, unit: "U" }
      });
    }
  });

  it.each([
    ["Infuse between 1 and 2 million units per hour", 1000000, 2000000],
    ["Infuse between 500000 and 1 million units per hour", 500000, 1000000]
  ] as const)("preserves both million range magnitudes through dimensional composition: %s", (source, low, high) => {
    const parsed = parsePublicSig(source);
    const range = {
      low: { value: low, code: "[iU]/h" },
      high: { value: high, code: "[iU]/h" }
    };
    expect(parsed.meta.canonical.course!.stages[0].administrations[0].amounts?.[0].rateRange).toMatchObject(range);
    for (const dosage of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(dosage.doseAndRate?.[0].rateRange).toMatchObject(range);
    }
  });

  it("uses the Thai short duration label while keeping the English compact unit", () => {
    const parsed = parsePublicSig("Infuse 50 mL over 30 minutes");
    const course = parsed.meta.canonical.course!;
    expect(formatSig(course, "short", { locale: "th" })).toContain("นาน30นาที");
    expect(formatSig(course, "short", { locale: "en" })).toContain("over30min");
    expect(parsed.meta.canonical.clauses[0].schedule)
      .toMatchObject({ administrationDuration: 30, administrationDurationUnit: "min" });
  });
});


describe("focused review registered lexical owners", () => {
  it.each([
    ["Take 1 tablet at 7pm", "19:00:00"],
    ["Take 1 tablet at 12am", "00:00:00"],
    ["รับประทาน 1 เม็ด at 7pm", "19:00:00"]
  ])("retains the provider-normalized compact clock in %s", (source, expected) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule?.timeOfDay).toEqual([expected]);
    expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toEqual([expected]);
    expect(parsed.fhirNext.step[0].component[0].timing?.repeat?.timeOfDay).toEqual([expected]);
  });

  it("uses the inferred condition provider consistently when closing a medication limit", () => {
    const original = getAdviceLocaleAdapter("th");
    registerAdviceLocaleAdapter({ ...original, medicationConditions: {
      ...original.medicationConditions!, measurementChange: /น้ำหนักเพิ่มขึ้น\s+2\s+kg/iu
    } });
    try {
      const source = "Take 1 tablet only if น้ำหนักเพิ่มขึ้น 2 kg at most 2 tablets per day";
      const inferred = parseMedicationGuard(source);
      const explicit = parseMedicationGuard(source, undefined, undefined, { locale: "th" });
      expect(inferred?.condition).toEqual({ kind: "text", text: "น้ำหนักเพิ่มขึ้น 2 kg" });
      expect(inferred?.end).toBe(source.indexOf("at most"));
      expect(inferred).toEqual(explicit);
    } finally {
      registerAdviceLocaleAdapter(original);
    }
  });
});


describe("review e082 lexical constituent ownership", () => {
  it.each([
    ["Infuse 2 mg in 50 mL normal saline intravenous route over 1 hour", 2, "mg", "normal saline"],
    ["Infuse 50 mL intravenous route over 1 hour", 50, "mL", undefined]
  ] as const)("keeps the complete IV route separate from carrier material: %s", (source, value, unit, material) => {
    const parsed = parsePublicSig(source), clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toEqual({ value, unit });
    expect(clause.route?.code).toBe("47625008");
    expect(clause.clinicalQuantity?.carrierMaterial?.text).toBe(material);
    for (const row of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "47625008" }));
      expect(row.doseAndRate?.[0].rateRatio).toMatchObject({
        numerator: { value: 50, unit: "mL" }, denominator: { value: 1, unit: "h" }
      });
    }
  });

  it.each([["2.4 million", 2400000], ["two and a half million", 2500000], ["half a million", 500000]] as const)(
    "keeps a later guarded administration independent with %s IU", (quantity, value) => {
      const source = `Take 1 tablet only if SBP > 160 and swallow ${quantity} IU only if heart rate < 90`;
      const laterSource = `swallow ${quantity} IU only if heart rate < 90`;
      const selectedDose = parseClauseSign(laterSource)?.synsem.head.dose;
      expect(selectedDose).toMatchObject({ value, unit: "IU" });
      const selectedAmount = selectedDose?.actionBinding?.argument;
      expect(selectedAmount?.quantity).toEqual({ value, unit: "IU" });
      expect(laterSource.slice(selectedAmount?.span?.start, selectedAmount?.span?.end)).toBe(`${quantity} IU`);
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(2);
        expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, value]);
        expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
        expect(members[1].predicate).toMatchObject({ kind: "measurement", name: "heart rate", operation: "lt", value: 90 });
      }
    });

  it("preserves English compact clocks through an ordinary replacement lexer", () => {
    const original = getMedicationLexerLocalePack("en")!;
    try {
      registerMedicationLexerLocalePack({ locale: "en", apply: tokens => tokens.map(token => ({ ...token })) });
      expect(parsePublicSig("Take 1 tablet @7pm", { locale: "en" }).fhir[0].timing?.repeat?.timeOfDay).toEqual(["19:00:00"]);
      registerMedicationLexerLocalePack({ locale: "en", apply: tokens => tokens.map(token =>
        token.original === "@7pm" ? { ...token, canonical: "08:00" } : { ...token }) });
      expect(parsePublicSig("Take 1 tablet @7pm", { locale: "en" }).fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
    } finally { registerMedicationLexerLocalePack(original); }
  });
});


describe("reviewb109 licensed numeric boundaries", () => {
  it.each(["0.25 - 0.5mg/min", "0.25- 0.5mg/min", "0.25 -0.5mg/min", "0.25 - 0.5 mg/min"])
  ("keeps both rate endpoints after at in %s", range => {
    const parsed = parsePublicSig("Infuse at " + range);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].rateRange).toMatchObject({
        low: { value: 0.25, unit: "mg/min" }, high: { value: 0.5, unit: "mg/min" }
      });
      expect(member.amounts![0].rate).toBeUndefined();
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
    }
  });

  it.each(["กินครั้งละ.5เม็ด", "กินครั้งละ.๕เม็ด"])
  ("keeps the leading decimal after the compact dose cue in %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts![0].quantity).toMatchObject({ value: 0.5, unit: "tab" });
    }
    const token = lexInput(source).find(token => token.value === 0.5)!;
    expect(source.slice(token.sourceStart, token.sourceEnd)).toBe(source.includes("๕") ? ".๕" : ".5");
  });

  it("keeps a Thai sentence point after a complete dose", () => {
    const source = "กิน 1 เม็ด.5 เม็ด ก่อนนอน";
    expect(lexInput(source).filter(token => token.value !== undefined).map(token => token.value)).toEqual([1, 5]);
    expect(lexInput(source).some(token => token.original === ".")).toBe(true);
  });
});


describe("review5564 stock route rate licensing", () => {
  it.each(["intravenous route 100 mL/hr", "100 mL/hr intravenous route",
    "IV drip 100 mL/hr", "100 mL/hr IV drip", "IV 100 mL/hr"])(
  "uses the stock route constituent consistently for %s", source => {
    for (const options of [undefined, { routeMap: { unrelated: RouteCode["Oral route"] } }]) {
      const parsed = parsePublicSig(source, options);
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity)
        .toMatchObject({ representation: "rate-quantity", status: "resolved",
          numerator: { value: 100, unit: "mL" } });
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].rate).toMatchObject({ value: 100, unit: "mL/h" });
        expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: RouteCode["Intravenous route"] }));
      }
    }
  });

  it("keeps an explicit non-IV registration ahead of the stock multiword route", () => {
    const parsed = parsePublicSig("intravenous route 100 mL/hr",
      { routeMap: { "intravenous route": RouteCode["Oral route"] } });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toBeUndefined();
    expect(parsed.meta.canonical.course!.stages[0].administrations[0].route?.coding)
      .toContainEqual(expect.objectContaining({ code: RouteCode["Oral route"] }));
  });
});


describe("weighted daily-total denominator classification", () => {
  const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z",
    timeZone: "UTC", patientWeightKg: 60, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext];
  it.each([
    ["40 mg/kg/day", 1, "d"], ["40 mg/kg/24h", 24, "h"],
    ["40mg/kg/24 hours", 24, "h"], ["40 mg/kg per 24 hours", 24, "h"],
    ["Give 40 mg / kg / 24 hours PO", 24, "h"]
  ] as const)("retains an incomplete daily total and its authored denominator: %s", (source, period, unit) => {
    const parsed = parsePublicSig(source), clinical = parsed.meta.canonical.clauses[0].clinicalQuantity;
    expect(clinical).toMatchObject({ representation: "dose", status: "incomplete", dailyTotal: true,
      requiresPatientWeight: true, reviewReason: "incomplete-weight-based-dose",
      numerator: { value: 40, unit: "mg" }, denominators: [
        { value: 1, unit: "kg", dimension: "patient-mass" }, { value: period, unit, dimension: "time" }
      ] });
    expect(clinical?.projectedDose).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].dose).toBeUndefined();
    expect(parseClauseSign(source)?.warnings ?? []).not.toContain(
      "Weight-based rate: patientWeightKg is required to calculate the absolute medication amount.");
    const written = canonicalToFhir(parseClauseState(source).primaryClause).doseAndRate?.[0];
    expect(written?.doseQuantity).toBeUndefined();
    expect(written?.rateQuantity?.value).toBeCloseTo(40 / period);
    expect(written?.rateQuantity?.code).toBe("mg/kg/" + unit);
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toBeUndefined();
      expect(member.amounts?.[0].rate?.value).toBeCloseTo(40 / period);
      expect(member.amounts?.[0].rate?.unit).toBe("mg/kg/" + unit);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(source);
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query }))
        .toThrowError(expect.objectContaining({ code: "infusion-duration-required" }));
    }
  });
  it.each([["day", 1, "d", "mg/kg/d"], ["24h", 24, "h", "mg/kg/24h"]] as const)(
    "keeps numerator ranges incomplete without rewriting their endpoints: %s", (periodText, period, unit, rateUnit) => {
      const parsed = parsePublicSig("40-60 mg/kg/" + periodText);
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        representation: "dose", status: "incomplete", reviewReason: "incomplete-weight-based-dose", dailyTotal: true,
        numerator: { range: { low: 40, high: 60 }, unit: "mg" },
        denominators: [{ value: 1, unit: "kg" }, { value: period, unit }]
      });
      for (const input of views(parsed)) {
        expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0]).toMatchObject({ rateRange: {
          low: { value: 40, unit: rateUnit }, high: { value: 60, unit: rateUnit }
        } });
        expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query }))
          .toThrowError(expect.objectContaining({ code: "infusion-duration-required" }));
      }
    }
  );
  it.each(["Infuse 40 mg/kg/24h for 24 hours", "Infuse 40 mg/kg/day for 24 hours",
    "Infuse IV at 40 mg/kg/24 hours over 24 hours"])("retains explicit rate ownership: %s", source => {
    const parsed = parsePublicSig(source), clinical = parsed.meta.canonical.clauses[0].clinicalQuantity;
    expect(clinical).toMatchObject({ representation: "rate-quantity", status: "resolved",
      requiresPatientWeight: true, administrationDuration: { value: 24, unit: "h" } });
    expect(clinical?.dailyTotal).toBeUndefined();
    expect(clinical?.reviewReason).toBeUndefined();
    for (const input of views(parsed)) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(["2026-12-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBeCloseTo(2400);
    }
  });
  it.each(["40 mg/kg/24h divided into 3 doses", "Give 40 mg/kg per 24 hours PO in 3 divided doses"])(
    "projects the explicit division over the original 24-hour period: %s", source => {
      const parsed = parsePublicSig(source);
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        representation: "dose", status: "resolved", dividedDoseCount: 3,
        numerator: { value: 40, unit: "mg" }, denominators: [{ value: 1, unit: "kg" }, { value: 24, unit: "h" }]
      });
      expect(parsed.meta.canonical.clauses[0].dose?.value).toBeCloseTo(40 / 3);
      for (const input of views(parsed)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity?.value).toBeCloseTo(40 / 3);
        expect(member.amounts?.[0].quantity?.unit).toBe("mg/kg");
        expect(member.amounts?.[0].rate).toBeUndefined();
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 3, period: 24, periodUnit: "h" });
        expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
          "2026-12-01T00:00:00+00:00", "2026-12-01T08:00:00+00:00", "2026-12-01T16:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBeCloseTo(2400);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("mg/kg");
      }
    }
  );
});


describe("infusion course and occurrence duration ownership", () => {
  it.each([
    ["Infuse for 30 minutes to 1 hour", undefined],
    ["Infuse for between 30 minutes and 1 hour", 1]
  ] as const)("retains the upper repeated-unit endpoint of a FOR administration duration: %s", (source, count) => {
    const parsed = parsePublicSig(source);
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.length ?? 0).toBe(0);
      expect(members[0].schedule?.recurrence?.occurrenceDurationRange).toMatchObject({
        low: { value: 30, unit: "min" }, high: { value: 1, unit: "h" }
      });
      if (count === undefined) expect(members[0].schedule?.recurrence?.occurrenceDurationMax).toBeUndefined();
      // Preserve the existing paired-runtime count and the unpaired nominal's omitted count.
      expect(members[0].schedule?.recurrence?.count).toBe(count);
      expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["24 hours to 2 days", "between 24 hours and 2 days"])(
    "keeps a repeated-unit FOR range after cadence on the course owner: %s", duration => {
    const source = "Infuse 100 mL every 8 hours for " + duration, parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h",
        courseLengthRange: { low: { value: 24 }, high: { value: 2 } } });
      const range = member.schedule?.recurrence?.courseLengthRange;
      expect(range?.low?.code ?? range?.low?.unit).toBe("h");
      expect(range?.high?.code ?? range?.high?.unit).toBe("d");
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceDurationMax).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceDurationRange).toBeUndefined();
      expect(course.instruction).toBe(source);
    }
  });

  const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    ["Infuse 100 mL every 8 hours for 24 hours", 24, FhirPeriodUnit.Hour],
    ["Infuse 100 mL every 8 hours for 2 days", 2, FhirPeriodUnit.Day]
  ] as const)("retains the finite course after an authored recurrence: %s", (source, value, unit) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ period: 8, periodUnit: "h",
      duration: value, durationUnit: unit });
    expect(parsed.meta.canonical.clauses[0].schedule?.administrationDuration).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.courseLength?.value).toBe(value);
      expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe(unit);
      const hours = value * (unit === FhirPeriodUnit.Day ? 24 : 1);
      const expected = Array.from({ length: hours / 8 }, (_, index) =>
        "2026-12-" + String(1 + Math.floor(index / 3)).padStart(2, "0") + "T" +
        String(index % 3 * 8).padStart(2, "0") + ":00:00+00:00");
      expect(nextDueDoses(input, { ...query, limit: 10 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: expected.length * 100, unit: "mL" });
    }
  });

  it.each([
    ["Infuse 100 mL for 30 minutes", false],
    ["Infuse 100 mL for 30 minutes every 8 hours", true],
    ["Infuse 100 mL every 8 hours over 30 minutes", true]
  ] as const)("retains a single or separately scoped administration run: %s", (source, recurring) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(recurrence?.courseLength).toBeUndefined();
      if (recurring) expect(recurrence).toMatchObject({ period: 8, periodUnit: "h" });
      else expect(recurrence?.count).toBe(1);
    }
  });

  it.each([
    ["2 hours", true, 6],
    ["2 weeks", false, 4]
  ] as const)("keeps weekday slots independent of the licensed duration: %s", (duration, perRun, doses) => {
    const source = "Infuse 100 mL on Mondays and Thursdays for " + duration;
    const parsed = parsePublicSig(source);
    const expectedDates = ["2026-12-03", "2026-12-07", "2026-12-10", "2026-12-14",
      "2026-12-17", "2026-12-21"].slice(0, doses);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations).toHaveLength(1);
      const recurrence = course.stages[0].administrations[0].schedule?.recurrence;
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 100, unit: "mL" });
      expect(row.timing?.repeat?.dayOfWeek).toEqual(["mon", "thu"]);
      expect(recurrence?.count).toBeUndefined();
      expect(recurrence?.occurrenceDuration).toBe(perRun ? 2 : undefined);
      if (perRun) {
        expect(recurrence?.occurrenceDurationUnit).toBe("h");
        expect(recurrence?.courseLength).toBeUndefined();
      } else {
        expect(recurrence?.courseLength?.value).toBe(2);
        expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("wk");
      }
      expect(nextDueDoses(input, { ...query, limit: 6 }).map(date => date.slice(0, 10))).toEqual(expectedDates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Week }))
        .toMatchObject({ totalUnits: doses * 100, unit: "mL" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps an explicit run and a following finite course independently", () => {
    const parsed = parsePublicSig("Infuse 100 mL over 30 minutes every 8 hours for 24 hours");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min",
        period: 8, periodUnit: "h", courseLength: { value: 24 } });
      expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("h");
      expect(nextDueDoses(input, { ...query, limit: 10 })).toEqual([
        "2026-12-01T00:00:00+00:00", "2026-12-01T08:00:00+00:00", "2026-12-01T16:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 300, unit: "mL" });
    }
  });

  it("retains a course range after cadence without creating a run range", () => {
    const parsed = parsePublicSig("Infuse 100 mL every 8 hours for 24-48 hours");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.courseLengthRange).toMatchObject({ low: { value: 24 }, high: { value: 48 } });
      expect(recurrence?.courseLengthRange?.low?.code ?? recurrence?.courseLengthRange?.low?.unit).toBe("h");
      expect(recurrence?.courseLengthRange?.high?.code ?? recurrence?.courseLengthRange?.high?.unit).toBe("h");
      expect(recurrence?.occurrenceDuration).toBeUndefined();
      expect(recurrence?.occurrenceDurationRange).toBeUndefined();
    }
  });
});


describe("dated event infusion duration ownership", () => {
  it.each(["on 5 October 2026", "starting 2026-10-05"])(
    "treats one dated clock as a single elapsed administration: %s", date => {
    const parsed = parsePublicSig("Infuse 100 mL " + date + " at 08:00 for 30 minutes");
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const recurrence = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({ count: 1, occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(recurrence?.courseLength).toBeUndefined();
      expect(nextDueDoses(dosage, { orderedAt: "2026-10-05T00:00:00Z", from: "2026-10-05T00:00:00Z",
        timeZone: "UTC", limit: 4 })).toEqual(["2026-10-05T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, orderedAt: "2026-10-05T00:00:00Z", from: "2026-10-05T00:00:00Z",
        timeZone: "UTC", durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 100, unit: "mL" });
    }
  });

  it.each(["on 5 October 2026 and 6 October 2026 at 08:00", "daily on 5 October 2026 at 08:00"])(
    "preserves an independently recurring date or frequency: %s", cadence => {
    const parsed = parsePublicSig("Infuse 100 mL " + cadence + " for 30 minutes");
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const recurrence = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.count).toBeUndefined();
      expect(recurrence?.occurrenceDuration).toBeUndefined();
      expect(recurrence?.courseLength).toMatchObject({ value: 30 });
    }
  });
});


describe("daypart infusion amount ownership", () => {
  it.each(["Infuse 100 mL/night", "Infuse 100 mL nightly"])("retains a dose and night anchor in %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(member.amounts?.[0]?.rate).toBeUndefined();
      expect(member.schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
    }
  });
});


describe("comparative flow maximum ownership beside routes", () => {
  it.each(["maximum", "no more than", "at most", "up to", "not greater than"])(
    "keeps %s as the authored constraint with or without IV", head => {
      for (const route of ["", " IV"]) {
        const source = "Infuse 100 mL, " + head + " 50 mL/hr" + route;
        const parsed = parsePublicSig(source);
        for (const view of [parsed.meta.canonical.course,
          JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const course = importCanonicalCourse(view);
          const members = course.stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(1);
          expect(members[0].amounts[0].quantity).toMatchObject({ value: 100, unit: "mL" });
          for (const amount of members[0].amounts ?? []) {
            expect(amount.rate).toBeUndefined();
            expect(amount.rateRatio).toBeUndefined();
            expect(amount.rateRange).toBeUndefined();
          }
          const text = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
          expect(text).toContain("50 mL/hr");
          expect(text.toLowerCase()).toMatch(/maximum|no more than|at most|up to|not greater than/);
        }
      }
    }
  );
  it("retains an explicitly administered IV flow", () => {
    const parsed = parsePublicSig("Infuse 100 mL at 50 mL/hr IV");
    expect(parsed.fhir[0].doseAndRate?.[0].rateQuantity?.value).toBe(50);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(100);
  });
});


describe("review8bf temporal quantity ownership", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  it.each(["Infuse 100 mL IV at 08:00 for 30 minutes daily", "Infuse 100 mL IV for 30 minutes at 08:00 daily"])(
    "keeps runtime before an independently trailing cadence: %s", source => {
      for (const input of views(parsePublicSig(source))) {
        const repeat = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
        expect(repeat).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min", frequency: 1, period: 1, periodUnit: "d" });
        expect(repeat?.courseLength).toBeUndefined();
        expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-06T08:00:00+00:00", "2026-01-07T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 300, unit: "mL" });
      }
    });
  it.each(["Infuse 100 mL IV daily at 08:00 for 3 days", "Infuse 100 mL IV at 08:00 daily for 3 days"])(
    "keeps FOR after an independently authored recurrence as course: %s", source => {
      for (const input of views(parsePublicSig(source))) {
        const repeat = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
        expect(repeat?.courseLength).toMatchObject({ value: 3 });
        expect(repeat?.occurrenceDuration).toBeUndefined();
        expect(nextDueDoses(input, { ...query, limit: 5 })).toHaveLength(3);
      }
    });
});


describe("review8bf retained rate and compact million behavior", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  it.each([{ tail: "in 2 hours over 30 minutes", delay: 120, runtime: 30, unit: "min", volume: 50, date: "2026-01-05T02:00:00+00:00" },
    { tail: "in 1 hour", delay: undefined, runtime: 1, unit: "h", volume: 100, date: "2026-01-05T00:00:00+00:00" }])(
    "keeps the existing rate onset/runtime distinction: $tail", ({ tail, delay, runtime, unit, volume, date }) => {
      for (const input of views(parsePublicSig("Infuse at 100 mL/hr " + tail))) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        if (delay !== undefined) expect(importCanonicalCourse(input).stages[0].start).toMatchObject({ anchor: "treatment-start", displacement: { value: delay / 60 } });
        expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: runtime, occurrenceDurationUnit: unit });
        expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([date]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: volume, unit: "mL" });
      }
    });
  it.each(["2m", "2.5m", ".5m"])("retains the complete public compact million administration: %s", amount => {
    for (const input of views(parsePublicSig("Inject 1 million units in the morning " + amount + " units at night"))) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1000000, parseFloat(amount) * 1000000]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([[EventTiming.Morning], [EventTiming.Night]]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe((1 + parseFloat(amount)) * 1000000);
    }
  });
});


describe("review8bf divided treatment-day cadence", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  it.each([
    { source: "Take 2 tablets every other day in 2 divided doses", period: 2, next: "07" },
    { source: "Take 2 tablets in 2 divided doses every other day", period: 2, next: "07" },
    { source: "Take 2 tablets every 3 days in 2 divided doses", period: 3, next: "08" }
  ])("keeps divided doses on each treatment day: $source", ({ source, period, next }) => {
    for (const input of views(parsePublicSig(source))) {
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00", `2026-01-${next}T08:00:00+00:00`, `2026-01-${next}T20:00:00+00:00`]);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period, periodUnit: "d", frequencyWithinDay: true });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: period + 1, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("on each treatment day");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ในวันที่ใช้ยา");
    }
  });
  it.each([{ tail: "for 3 doses", count: 3 }, { tail: "for 3 days", count: 4 }])(
    "preserves an independent finite administration/course bound: $tail", ({ tail, count }) => {
      for (const input of views(parsePublicSig("Take 2 tablets every other day in 2 divided doses " + tail))) {
        expect(nextDueDoses(input, { ...query, limit: 8 })).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00", "2026-01-07T08:00:00+00:00", "2026-01-07T20:00:00+00:00"].slice(0, count));
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 5, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: count, unit: "tab" });
      }
    });
  it.each([false, true])("retains ordinary clinic defaults or authored clocks (explicit=%s)", explicit => {
    const source = "Take 2 tablets every other day in 2 divided doses" + (explicit ? " at 08:30 and 20:30" : "");
    const options = { ...query, config: { frequencyDefaults: { byFrequency: { "freq:2/d": ["07:00", "19:00"] } } } };
    const clocks = explicit ? ["08:30", "20:30"] : ["07:00", "19:00"];
    for (const input of views(parsePublicSig(source))) {
      expect(nextDueDoses(input, { ...options, limit: 4 })).toEqual([5, 7].flatMap(day => clocks.map(clock => `2026-01-0${day}T${clock}:00+00:00`)));
      expect(nextDueDoses(input, { ...options, from: "2026-01-06T00:00:00Z", limit: 2 })).toEqual(clocks.map(clock => `2026-01-07T${clock}:00+00:00`));
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.clocks)
        .toEqual(explicit ? ["08:30:00", "20:30:00"] : undefined);
    }
  });
  it("keeps the global finite count when the query begins on an untreated day", () => {
    for (const input of views(parsePublicSig("Take 2 tablets every other day in 2 divided doses for 3 doses"))) {
      expect(nextDueDoses(input, { ...query, from: "2026-01-06T00:00:00Z", limit: 5 }))
        .toEqual(["2026-01-07T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, from: "2026-01-06T00:00:00Z", durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
    }
  });

});


describe("complete divided-dose constituents retain cardinality and source", () => {
  const views = (source: string) => {
    const parsed = parsePublicSig(source);
    return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  };

  it.each([
    "Take 600 mg daily in 3 equally divided doses", "Take 600 mg/day in 3 equally divided doses",
    "Take 600 mg daily in three equal divided doses", "Take 600 mg daily divided into 3 equally divided doses"
  ])("resolves only the selected period total: %s", source => {
    for (const input of views(source)) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 200, unit: "mg" });
      expect(rows[0].route?.coding?.[0].code).toBe(RouteCode["Oral route"]);
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", durationValue: 3, durationUnit: "d" })).toMatchObject({ totalUnits: 1800, unit: "mg" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/in (?:3|three) (?:equally |equal )?divided doses/i);
    }
  });

  it.each(["in 2-3 equally divided doses", "in 2 or 3 divided doses", "in two or three equally divided doses"])(
    "preserves an unresolved cardinality without a manufactured nasal route: %s", tail => {
      const source = "Give 600 mg/day " + tail;
      for (const input of views(source)) {
        const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
        expect(rows).toHaveLength(1);
        expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 600, unit: "mg" });
        expect(rows[0].route?.coding?.[0].code).not.toBe(RouteCode["Nasal route"]);
        expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(rows[0].additionalInstruction?.some(instruction => instruction.text === tail)).toBe(true);
        expect(course.instruction).toBe(source);
      }
    });

  it.each(["in 3 divided doses", "in 3 equal divided doses", "in three equally divided doses"])(
    "keeps the complete unselected division when no period total exists: %s", tail => {
      const source = "Take 600 mg " + tail;
      for (const input of views(source)) {
        const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
        expect(rows).toHaveLength(1);
        expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 600, unit: "mg" });
        expect(rows[0].timing?.repeat?.frequency).toBeUndefined();
        expect(rows[0].additionalInstruction?.some(instruction => instruction.text === tail)).toBe(true);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(tail);
        expect(course.instruction).toBe(source);
      }
    });

  it("retains the independent patient-mass denominator when division is explicit", () => {
    const source = "Give 30 mg/kg/day in 3 equally divided doses";
    for (const input of views(source)) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 10, unit: "mg/kg" });
      expect(row.route?.coding?.[0].code).not.toBe(RouteCode["Nasal route"]);
      expect(row.timing?.repeat).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
    }
  });

  it("keeps an independently authored nasal route", () => {
    for (const input of views("Give 1 spray IN every 12 hours")) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "spray" });
      expect(row.route?.coding?.[0].code).toBe(RouteCode["Nasal route"]);
      expect(row.timing?.repeat).toMatchObject({ period: 12, periodUnit: "h" });
      expect(row.timing?.repeat?.frequency ?? 1).toBe(1);
    }
  });
});


describe("typed medication limits keep selected constituent ownership", () => {
  const views = (source: string) => {
    const parsed = parsePublicSig(source);
    return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  };
  const dueOptions = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };

  it.each([
    ["4 mg/24h", "mg"], ["4 mg/24 h", "mg"], ["4 mg per 24 hours", "mg"], ["4 mL/24h", "mL"]
  ])("preserves the complete quantity ceiling without an administered amount: %s", (quantity, unit) => {
    const source = "Give max " + quantity + " as needed for pain";
    for (const input of views(source)) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate).toBeUndefined();
      expect(rows[0].maxDosePerPeriod).toMatchObject([{
        numerator: { value: 4, unit }, denominator: { value: 24, code: "h" }
      }]);
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].asNeededFor?.[0].coding?.[0]).toMatchObject({ code: "22253000", display: "Pain" });
      expect(course.stages[0].administrations[0].limits).toMatchObject([
        { scope: "period", amount: { value: 4, unit }, period: { value: 24, unit: "h" } }
      ]);
      expect(nextDueDoses(input, dueOptions)).toEqual([]);
      expect(course.instruction).toBe(source);
    }
  });


  it.each([
    [
        "Take 1 to 2 tablets every 6 hours as needed for fever or headache. Do not exceed 6 tablets in 24 hours.",
        24,
        "h"
    ],
    [
        "กินครั้งละ 1-2 เม็ด ทุก 6 ชั่วโมง เมื่อมีไข้หรือปวดศีรษะ ไม่เกิน 6 เม็ดต่อวัน",
        1,
        "d"
    ],
    [
        "กินครั้งละ 1-2 เม็ด ทุก 6 ชั่วโมง เมื่อมีไข้หรือปวดศีรษะ ไม่เกินวันละ 6 เม็ด",
        1,
        "d"
    ],
    [
        "กินครั้งละ 1-2 เม็ด ทุก 6 ชั่วโมง เมื่อมีไข้หรือปวดศีรษะ ไม่เกิน 6 เม็ดใน 24 ชั่วโมง",
        24,
        "h"
    ]
] as const)(
    "retains the authored daily ceiling beside a ranged PRN dose: %s", (source, value, unit) => {
      const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].limits).toContainEqual(expect.objectContaining({
          scope: "period", amount: expect.objectContaining({ value: 6, unit: "tab" }),
          period: expect.objectContaining({ value, unit })
        }));
        const [row] = projectCanonicalCourse(course).fhir;
        expect(row.doseAndRate?.[0].doseRange).toMatchObject({
          low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" }
        });
        expect(row.doseAndRate?.[0].doseQuantity).toBeUndefined();
        expect(row.timing?.repeat).toMatchObject({ period: 6, periodUnit: "h" });
        expect(row.asNeeded).toBe(true);
        expect(row.maxDosePerPeriod).toMatchObject([{
          numerator: { value: 6, unit: "tab" }, denominator: { value, unit }
        }]);
        expect(calculateTotalUnits({ dosage: input, from: "2027-01-01T00:00:00Z",
          orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 6, unit: "tab", quantityKind: "maximum" });
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    });

  it("keeps the same selected quantity ownership for a per-administration limit", () => {
    const source = "Give max 4 mg/dose as needed for pain";
    for (const input of views(source)) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate).toBeUndefined();
      expect(row.maxDosePerAdministration).toMatchObject({ value: 4, unit: "mg" });
      expect(row.maxDosePerPeriod).toBeUndefined();
      expect(course.stages[0].administrations[0].limits).toMatchObject([
        { scope: "administration", amount: { value: 4, unit: "mg" } }
      ]);
      expect(nextDueDoses(input, dueOptions)).toEqual([]);
      expect(course.instruction).toBe(source);
    }
  });

  it("keeps an occurrence ceiling separate from a prescribed frequency", () => {
    const source = "Give max 4 doses/day as needed for pain";
    for (const input of views(source)) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(member.limits).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 4, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(nextDueDoses(input, dueOptions)).toEqual([]);
      expect(course.instruction).toBe(source);
    }
  });

  it.each(["Do not give max 4 mg/24h", "If rash develops, give max 4 mg/24h"])(
    "does not release a scoped instruction as an unconditional medication cap: %s", source => {
      for (const input of views(source)) {
        const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
        expect(rows.every(row => !row.maxDosePerPeriod && !row.maxDosePerAdministration && !row.doseAndRate)).toBe(true);
        expect(nextDueDoses(input, dueOptions)).toEqual([]);
        expect(course.instruction).toBe(source);
      }
    });

  it("retains a real procedural occurrence ceiling outside the medication schedule", () => {
    const source = "Take 1 tablet daily, wash hands max 4 times/day";
    for (const input of views(source)) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(member.limits).toBeUndefined();
      expect(course.instruction).toBe(source);
    }
  });

  it("retains the independent comparative infusion-rate owner", () => {
    for (const input of views("Infuse IV at no more than 4 mg/h for 2 hours")) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0].rateQuantity).toMatchObject({ value: 4, unit: "mg/h" });
      expect(getQuantityComparator(row.doseAndRate?.[0].rateQuantity)).toBe("<=");
      expect(row.maxDosePerPeriod).toBeUndefined();
      expect(row.timing?.repeat).toMatchObject({ count: 1, duration: 2, durationUnit: "h" });
    }
  });
});


describe("bounded occurrence counts keep their complete selected head", () => {
  const views = (source: string) => {
    const parsed = parsePublicSig(source);
    return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  };

  it.each(["for up to 3 doses", "for at most 3 doses", "up to 3 doses"])(
    "retains the finite maximum and independent PRN reason: %s", count => {
      const source = "Take 1 tablet " + count + " as needed for pain";
      for (const input of views(source)) {
        const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.timing?.repeat?.count).toBeUndefined();
        expect(row.timing?.repeat?.countMax).toBe(3);
        expect(row.asNeeded).toBe(true);
        expect(row.asNeededFor?.[0].coding?.[0]).toMatchObject({ code: "22253000", display: "Pain" });
        expect(course.instruction).toBe(source);
        expect(calculateTotalUnits({ dosage: input, from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
          timeZone: "UTC", durationValue: 7, durationUnit: "d" })).toMatchObject({ totalUnits: 3, unit: "tab" });
      }
    });

  it("retains a selected period instead of making the count a lifetime maximum", () => {
    const source = "Take 1 tablet for up to 3 doses per day as needed for pain";
    for (const input of views(source)) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 3, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.asNeeded).toBe(true);
      expect(projectCanonicalCourse(course).fhir[0].asNeededFor?.[0].coding?.[0].code).toBe("22253000");
    }
  });

  it("keeps the bounded count local to a real procedure", () => {
    const source = "Take 1 tablet daily, wash hands for up to 3 times";
    for (const input of views(source)) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(course.instruction).toBe(source);
    }
  });
});

describe("metadata-only infusion denominator system", () => {
  it.each(["metadata-only", "legacy-bare", "explicit-ucum"] as const)(
    "preserves %s quantity metadata and computes only an established time unit", kind => {
      const denominator: FhirR6Quantity = { value: 2, code: "h",
        ...(kind === "metadata-only" ? { _system: { extension: [{
          url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
        }] } } : kind === "explicit-ucum" ? {
          system: "http://unitsofmeasure.org", _system: { id: "authored-system" }
        } : {}) };
      const input: FhirR6DosageInstruction = { step: [{ component: [{
        timing: { repeat: { count: 1, duration: 1, durationUnit: "h" } },
        doseAndRate: [{ rateRatio: {
          numerator: { value: 100, unit: "mL", system: "http://unitsofmeasure.org", code: "mL" },
          denominator
        } }]
      }] }] };
      const saved = structuredClone(input), native = importCanonicalCourse(input), projected = projectCanonicalCourse(native);
      const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day };
      for (const dosage of [native, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
        const course = importCanonicalCourse(dosage);
        expect(course.stages[0].administrations[0].amounts[0].rateRatio?.denominator).toEqual(denominator);
        if (kind === "metadata-only") expect(() => calculateTotalUnits({ dosage, ...query }))
          .toThrowError(expect.objectContaining({ code: "rate-units-unresolved" }));
        else expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 50, unit: "mL" });
        const wire = projectCanonicalCourse(course);
        for (const row of [wire.fhir[0], wire.fhirNext.step[0].component[0]])
          expect(row.doseAndRate?.[0].rateRatio?.denominator).toEqual(denominator);
      }
      expect(input).toEqual(saved);
    });

  it.each(["metadata-only", "legacy-bare", "explicit-ucum"] as const)(
    "preserves %s rate quantity without inferring a calculation namespace", kind => {
      const rate: FhirR6Quantity = { value: 100, code: "mL/h",
        ...(kind === "metadata-only" ? { _system: { extension: [{
          url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
        }] } } : kind === "explicit-ucum" ? {
          system: "http://unitsofmeasure.org", _system: { id: "authored-rate-system" }
        } : {}) };
      const input: FhirR6DosageInstruction = { step: [{ component: [{
        timing: { repeat: { count: 1, duration: 1, durationUnit: "h" } },
        doseAndRate: [{ rateQuantity: rate }]
      }] }] };
      const saved = structuredClone(input), native = importCanonicalCourse(input), projected = projectCanonicalCourse(native);
      const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day };
      expect(getDoseQuantityUnit(rate)).toBe("mL/h");
      for (const dosage of [native, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
        const course = importCanonicalCourse(dosage);
        expect(course.stages[0].administrations[0].amounts[0].rate).toEqual(rate);
        if (kind === "metadata-only") expect(() => calculateTotalUnits({ dosage, ...query }))
          .toThrowError(expect.objectContaining({ code: "rate-units-unresolved" }));
        else expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 100, unit: "mL" });
        const wire = projectCanonicalCourse(course);
        for (const row of [wire.fhir[0], wire.fhirNext.step[0].component[0]])
          expect(row.doseAndRate?.[0].rateQuantity).toEqual(rate);
      }
      // An independently authored unit remains usable even when its code's
      // system is unknown; preserve that label and the original metadata.
      const labelled = structuredClone(input);
      labelled.step[0].component[0].doseAndRate![0].rateQuantity = { ...rate, unit: "mL/h" };
      expect(calculateTotalUnits({ dosage: labelled, ...query })).toMatchObject({ totalUnits: 100, unit: "mL" });
      expect(projectCanonicalCourse(importCanonicalCourse(labelled)).fhirNext.step[0].component[0]
        .doseAndRate?.[0].rateQuantity).toEqual({ ...rate, unit: "mL/h" });
      expect(input).toEqual(saved);
    });
});


describe("review934 elapsed administration composition", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-05T00:00:00Z", timeZone: "UTC", limit: 3 };
  it.each([
    { relation: "starting", cadence: "" },
    { relation: "on", cadence: "" },
    { relation: "starting", cadence: " daily" },
  ])("keeps finite runs separate from independently recurring START schedules ($relation$cadence)", ({ relation, cadence }) => {
    const source = "Infuse 500 mL over 2 hours at 08:00 " + relation + " December 5, 2026" + cadence;
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule?.count).toBe(cadence ? undefined : 1);
    const expected = (cadence ? [5, 6, 7] : [5]).map(day => `2026-12-0${day}T08:00:00+00:00`);
    for (const dosage of [parsed, parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: cadence ? 1500 : 500, unit: "mL" });
      expect(JSON.stringify(dosage)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
  it.each(["", " daily"])("divides a ranged-runtime preparation and its carrier%s", cadence => {
    const source = "Infuse 20 mg in 100 mL over 30 to 60 minutes" + cadence + " in 2 divided doses";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const dosage of [parsed, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mg" });
      expect(member.carrierVolume).toMatchObject({ value: 50, unit: "mL" });
      expect(member.schedule?.recurrence?.occurrenceDurationRange).toMatchObject({
        low: { value: 30, unit: "min" }, high: { value: 60, unit: "min" }
      });
      if (cadence) expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      else {
        expect(member.schedule?.recurrence?.count).toBe(2);
        expect(nextDueDoses(dosage, query)).toEqual([]);
      }
    }
    expect(parsed.input).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
  it.each(["day", "24h"])("keeps a routed weight total per %s eligible for division", period => {
    const source = `Give 10 mg/kg/${period} IV in 2 divided doses`, parsed = parsePublicSig(source);
    for (const dosage of [parsed, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mg/kg" });
      expect(member.amounts?.[0].rate).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: period === "day" ? 1 : 24,
        periodUnit: period === "day" ? "d" : "h" });
    }
    expect(parsed.meta.canonical.clauses[0].dose).toEqual(parsePublicSig(source.replace(" IV", "")).meta.canonical.clauses[0].dose);
    const rate = parsePublicSig(source.replace("Give", "Infuse"));
    expect(rate.meta.canonical.clauses[0].clinicalQuantity?.representation).toBe("rate-quantity");
    expect(rate.fhir[0].doseAndRate?.[0].rateQuantity?.value).toBe(period === "day" ? 10 : 10 / 24);
    expect(parsed.input).toBe(source);
  });
  it.each([
    "Infuse 100 mL every other day in 2 divided doses at 30 mL/hr",
    "Infuse 100 mL at 30 mL/hr every other day in 2 divided doses"
  ])("keeps the divided rate on treatment days: %s", source => {
    const parsed = parsePublicSig(source);
    const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
      frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
    for (const dosage of [parsed, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, options)).toEqual([1, 3].flatMap(day => ["08:00", "20:00"]
        .map(clock => `2027-01-0${day}T${clock}:00+00:00`)));
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 4, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 200, unit: "mL" });
    }
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity?.numerator).toMatchObject({ value: 30, unit: "mL" });
  });
  it("retains both fractional runtime endpoints and their shared unit complement", () => {
    const source = "Infuse 100 mL over half to three quarters of an hour", parsed = parsePublicSig(source);
    const original = JSON.stringify(parsed);
    for (const dosage of [parsed, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(dosage), course = importCanonicalCourse(dosage);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(members[0].schedule?.recurrence?.occurrenceDurationRange).toMatchObject({
        low: { value: 0.5, unit: "h" }, high: { value: 0.75, unit: "h" }
      });
      expect(members[0].schedule?.recurrence?.count).toBe(1);
      expect(members[0].target).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(dosage)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["between 30 minutes and 1 hour", "30 minutes to 1 hour"])("retains both duration daughters: %s", duration => {
    const source = "Infuse 100 mL over " + duration, parsed = parsePublicSig(source);
    for (const dosage of [parsed, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(member.schedule?.recurrence?.occurrenceDurationRange).toMatchObject({
        low: { value: 30, unit: "min" }, high: { value: 1, unit: "h" }
      });
      expect(member.schedule?.recurrence?.count).toBe(1);
    }
    expect(parsed.input).toBe(source);
  });
});

describe("review691 inherited infusion delays and divided runtime cadence", () => {
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };

  it("keeps an inherited civil-day delay separate from the preceding infusion runtime", () => {
    const source = "Infuse 100 mL over 30 minutes, then 50 mL in 2 days";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    expect(parsed.meta.canonical.clauses[1].schedule).toMatchObject({ administrationOffsetMinutes: 2880, count: 1 });
    expect(parsed.meta.canonical.clauses[1].schedule?.administrationDuration).toBeUndefined();
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 50, unit: "mL" });
      expect(members[1].delayMinutes).toBe(2880);
      expect(members[1].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(course.instruction).toBe(source);
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each(["over", "in"])("retains the separately licensed inherited short %s runtime", introducer => {
    const source = "Infuse 100 mL over 30 minutes, then 50 mL " + introducer + " 30 minutes";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[1].schedule).toMatchObject({ administrationDuration: 30, administrationDurationUnit: "min", count: 1 });
    expect(parsed.meta.canonical.clauses[1].schedule?.administrationOffsetMinutes).toBeUndefined();
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 50, unit: "mL" });
      expect(members[1].schedule?.recurrence).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min" });
      expect(members[1].delayMinutes).toBeUndefined();
      expect(course.instruction).toBe(source);
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    "Infuse 100 mL over 1–2 hours in 2 divided doses every other day",
    "Infuse 100 mL every other day in 2 divided doses over 1–2 hours"
  ])("completes division exactly once in either cadence order: %s", source => {
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 50, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 2, periodUnit: "d",
        frequencyWithinDay: true, occurrenceDurationRange: {
          low: { value: 1, unit: "h" }, high: { value: 2, unit: "h" }
        } });
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00",
        "2026-01-07T08:00:00+00:00", "2026-01-07T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 200, unit: "mL" });
      expect(course.instruction).toBe(source);
    }
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});

describe("Thai paired course duration ranges", () => {
  const query = {
    from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC"
  };

  it.each([
    { source: "รับประทาน 1 เม็ด ทุก 8 ชั่วโมง นานระหว่าง 24 ชั่วโมง และ 2 วัน", low: 24, lowUnit: "h" },
    { source: "กิน ๑ เม็ด ทุก ๘ ชั่วโมง เป็นเวลาระหว่าง ๒๔ ชั่วโมง ถึง ๒ วัน", low: 24, lowUnit: "h" },
    { source: "กิน 1 เม็ด ทุก 8 ชั่วโมง นานระหว่าง 1 วันครึ่ง ถึง 2 วัน", low: 1.5, lowUnit: "d" }
  ])("preserves the original cadence and authored endpoints: $source", ({ source, low, lowUnit }) => {
    const parsed = parsePublicSig(source, { locale: "th" });
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], recurrence = member.schedule?.recurrence;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).not.toBe(true);
      expect(recurrence).toMatchObject({ period: 8, periodUnit: "h" });
      const range = recurrence?.courseLengthRange;
      expect([range?.low?.value, range?.low?.code ?? range?.low?.unit,
        range?.high?.value, range?.high?.code ?? range?.high?.unit]).toEqual([low, lowUnit, 2, "d"]);
      expect(recurrence?.occurrenceDuration).toBeUndefined();
      expect(recurrence?.occurrenceDurationRange).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("registered FTU bilateral-hand scheduled and PRN phases", () => {
  it.each([
  {
    "id": "ftu-th",
    "source": "ทายาที่มือทั้งสองข้างครั้งละ 1 หน่วยปลายนิ้ว เช้าเย็น 7 วัน หลังจากนั้นทาเมื่อคัน",
    "locale": "th",
    "events": true
  },
  {
    "id": "ftu-th2",
    "source": "ทายา 1 FTU ที่มือทั้งสองข้าง วันละ 2 ครั้ง 7 วัน จากนั้นทาเมื่อคัน",
    "locale": "th",
    "events": false
  },
  {
    "id": "ftu-en",
    "source": "Apply 1 fingertip unit to both hands twice daily for 7 days, then use as needed for itching.",
    "locale": "en",
    "events": false
  }
] as const)("retains amount, site and phase ownership for $id", ({ source, locale, events }) => {
    const parsed = parsePublicSig(source, { locale });
    const original = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    expect(parsed.meta.canonical.clauses.every(clause => !clause.leftovers?.length)).toBe(true);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(course.stages).toHaveLength(2);
      expect(course.stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
      const [first, maintenance] = course.stages.map(stage => stage.administrations[0]);
      for (const administration of [first, maintenance]) {
        expect(administration.amounts).toHaveLength(1);
        expect(administration.amounts![0].quantity).toMatchObject({ value: 1, unit: "FTU" });
        expect(administration.route?.coding).toEqual(expect.arrayContaining([expect.objectContaining({ code: "6064005" })]));
        expect(administration.target?.text).toBe("both hands");
        expect(administration.targetCount).toBe(2);
        expect(administration.doseAllocation).toBe("per-target");
        expect(administration.target?.coding).toEqual(expect.arrayContaining([expect.objectContaining({ code: "85562004:272741003=51440002" })]));
      }
      expect(first.asNeeded).not.toBe(true);
      expect(first.schedule?.recurrence?.courseLength?.value).toBe(7);
      expect(first.schedule?.recurrence?.courseLength?.code ?? first.schedule?.recurrence?.courseLength?.unit).toBe("d");
      if (events) expect(first.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
      else expect(first.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(maintenance.asNeeded).toBe(true);
      expect(maintenance.schedule?.recurrence?.courseLength).toBeUndefined();
      const due = nextDueDosesDetailed(input, {
        from: "2026-12-07T00:00:00+07:00", orderedAt: "2026-12-07T00:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 40, eventClock: { MORN: "08:00", EVE: "18:00" }
      });
      expect(due).toHaveLength(14);
      expect(calculateTotalUnits({ dosage: input,
        from: "2026-12-07T00:00:00+07:00", orderedAt: "2026-12-07T00:00:00+07:00",
        timeZone: "Asia/Bangkok", eventClock: { MORN: "08:00", EVE: "18:00" },
        durationValue: 7, durationUnit: "d"
      })).toMatchObject({ totalUnits: 28, unit: "FTU" });
      expect(due.every(item => item.administration.amounts?.[0].quantity?.value === 1 &&
        item.administration.amounts?.[0].quantity?.unit === "FTU" && item.condition === "none")).toBe(true);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/1 FTU/g)).toHaveLength(2);
      expect(th.match(/1 FTU/g)).toHaveLength(2);
      expect(en.match(/both hands/g)).toHaveLength(2);
      expect(th.match(/มือทั้งสองข้าง/g)).toHaveLength(2);
      expect(en).toContain("for 7 days");
      expect(th).toContain("เป็นเวลา 7 วัน");
      expect(en.split(/then/i)[0]).not.toMatch(/as needed/i);
      expect(th.split("จากนั้น")[0]).not.toContain("ใช้เมื่อ");
      expect(en).toMatch(/then.*as needed.*itching/i);
      expect(th).toMatch(/จากนั้น.*ใช้เมื่อคัน/);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("FULL6201939459 Thai registered numeric units and caps", () => {
  it.each(["1หน่วยปลายนิ้ว", "1 หน่วยปลายนิ้ว"])("keeps the registered FTU quantity in %s", amount => {
    const source = `ทา ${amount} วันละ 2 ครั้ง`, parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input), [member] = course.stages[0].administrations;
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "FTU" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("1 FTU");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
  it.each(["ไม่เกิน 2 ครั้งต่อวัน", "ไม่เกิน 2 ครั้งต่อ วัน"])("preserves the already-supported complete cap: %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 2, period: 1, periodUnit: "d" });
      expect(member.amounts).toBeUndefined();
    }
  });
});


describe("Thai clock suffix between repeated administration heads", () => {
  it.each([".", ".;"])("retains each amount and clock after the suffix %s", punctuation => {
    const source = `รับประทานครั้งละ 1 เม็ด เวลา 8:00 น${punctuation} รับประทานครั้งละ 2 เม็ด เวลา 20:00 น.`;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations).map(member =>
        [member.amounts?.[0].quantity?.value, member.amounts?.[0].quantity?.unit, member.schedule?.recurrence?.clocks]))
        .toEqual([[1, "tab", ["08:00:00"]], [2, "tab", ["20:00:00"]]]);
      expect(nextDueDosesDetailed(input, query).map(due => [due.time, due.administration.amounts?.[0].quantity?.value]))
        .toEqual([["2027-01-01T08:00:00+00:00", 1], ["2027-01-01T20:00:00+00:00", 2],
          ["2027-01-02T08:00:00+00:00", 1], ["2027-01-02T20:00:00+00:00", 2]]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("FULL6202827684 Thai complete clock unit and duration constituents", () => {
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))];

  it.each(["8 นาฬิกา", "8:00 นาฬิกา"])("retains the registered clock in %s", clock => {
    const source = `รับประทาน 1 เม็ด เวลา ${clock}`, parsed = parsePublicSig(source, { locale: "th" });
    const original = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("8:00 am");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("08:00");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("recognizes the complete attached FTU after the administration head", () => {
    const source = "ทา1หน่วยปลายนิ้ว วันละ 2 ครั้ง", parsed = parsePublicSig(source, { locale: "th" });
    const original = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "FTU" });
      expect(members[0].site).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("1 FTU");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "FTU" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(normalizeUnit("หน่วย")).toBeUndefined();
    for (const token of lexInput(source)) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["รับประทานวันละครั้ง", "รับประทาน 1 เม็ด วันละครั้ง"])("retains both unheaded duration endpoints after %s", lead => {
    const source = `${lead} ระหว่าง 5 วัน กับ 1 สัปดาห์`, parsed = parsePublicSig(source, { locale: "th" });
    const original = JSON.stringify(parsed), hasDose = lead.includes("1 เม็ด");
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const recurrence = members[0].schedule?.recurrence, range = recurrence?.courseLengthRange;
      expect(recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(recurrence?.courseLength).toBeUndefined();
      expect([range?.low?.value, range?.low?.code ?? range?.low?.unit,
        range?.high?.value, range?.high?.code ?? range?.high?.unit]).toEqual([5, "d", 1, "wk"]);
      if (hasDose) {
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 10, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 7, unit: "tab" });
      } else expect(members[0].amounts).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("5 days to 1 week");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("5 วัน ถึง 1 สัปดาห์");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("FULL6208297780 unheaded shared-unit course range", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
  it.each([
    ["รับประทานวันละครั้ง ระหว่าง 1 กับ 2 สัปดาห์", false],
    ["รับประทาน 1 เม็ด วันละครั้ง ระหว่าง 1 กับ 2 สัปดาห์", true],
    ["Take once daily between 1 and 2 weeks", false]
  ] as const)("retains the complete range without inventing dose: %s", (source, hasDose) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], recurrence = member.schedule?.recurrence;
      const range = recurrence?.courseLengthRange;
      expect(recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(recurrence?.courseLength).toBeUndefined();
      expect([range?.low?.value, range?.low?.code ?? range?.low?.unit,
        range?.high?.value, range?.high?.code ?? range?.high?.unit]).toEqual([1, "wk", 2, "wk"]);
      if (hasDose) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 21, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 14, unit: "tab" });
      } else expect(member.amounts).toBeUndefined();
      expect(projectCanonicalCourse(course).fhir[0].site).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 20 })).toHaveLength(14);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/1.*2 weeks/);
      expect(th).toMatch(/1.*2 สัปดาห์/);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("leaves a relative event range outside course duration", () => {
    const source = "Take 1 tablet daily between 1 and 2 hours before meals", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLengthRange).toBeUndefined();
      expect(projectCanonicalCourse(course).fhir[0].timing?.repeat?.boundsDuration).toBeUndefined();
      expect(course.instruction).toBe(source);
    }
  });
});


describe("provider-owned period denominator meaning", () => {
  it("preserves a provider-owned denominator distinct from daily cadence", () => {
    const original = getMedicationLexerLocalePack("en")!;
    registerMedicationLexerLocalePack({ ...original, apply: (tokens, input) =>
      original.apply(tokens, input).map(token => token.lower === "clinicperday"
        ? { ...token, canonical: "daily", unitDenominator: true } : token)
    });
    try {
      for (const [source, denominator] of [
        ["Take at most 2 tablets clinicperday", true],
        ["Take at most 2 tablets per day", true],
        ["Take at most 2 tablets daily", false],
        ["กินไม่เกิน 2 เม็ดต่อวัน", true]
      ] as const) {
        const parsed = parsePublicSig(source), originalParse = JSON.stringify(parsed);
        for (const input of [parsed.meta.canonical.course!,
          JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const saved = JSON.stringify(input), course = importCanonicalCourse(input);
          const members = course.stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(1);
          const member = members[0];
          const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
          if (denominator) {
            expect(member.amounts?.[0]?.quantity).toBeUndefined();
            expect(member.schedule?.recurrence?.frequency).toBeUndefined();
            expect(member.limits).toMatchObject([{ scope: "period",
              amount: { value: 2, unit: "tab" }, period: { value: 1, unit: "d" } }]);
            expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
              .toThrow("prescribed quantity per administration is missing");
            expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("maximum: 2 tablets per 1 day");
            expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("สูงสุด 2 เม็ดต่อ 1 วัน");
          } else {
            expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab", comparator: "<=" });
            expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
            expect(member.limits).toBeUndefined();
            expect(nextDueDoses(input, query)).toEqual(["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"]);
            expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
              .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: "maximum" });
          }
          expect(course.instruction).toBe(source);
          expect(JSON.stringify(input)).toBe(saved);
        }
        expect(JSON.stringify(parsed)).toBe(originalParse);
      }
    } finally {
      registerMedicationLexerLocalePack(original);
    }
  });
});


describe("FULL621331 lexical denominator and compact seconds", () => {
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [
    parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))
  ];
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 2 };

  it.each(["ไม่เกิน 4 เม็ดต่อวัน", "ไม่เกิน 4 เม็ด ต่อ วัน"])(
    "retains a day denominator without inventing a dose: %s", source => {
      const options = { locale: "th" }, parsed = parsePublicSig(source, options), saved = JSON.stringify(parsed);
      const token = lexInput(source, options).find(token => token.canonical === "daily")!;
      expect(token.unitDenominator).toBe(true);
      expect(source.slice(token.sourceStart, token.sourceEnd)).toBe(token.original);
      for (const input of views(parsed)) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toBeUndefined();
        expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
        expect(members[0].limits).toMatchObject([{ scope: "period",
          amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } }]);
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toThrow("prescribed quantity per administration is missing");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("maximum: 4 tablets per 1 day");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("สูงสุด 4 เม็ดต่อ 1 วัน");
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    });

  it("retains every-day as cadence rather than a period denominator", () => {
    const source = "ไม่เกิน 4 เม็ด ทุกวัน", parsed = parsePublicSig(source, { locale: "th" });
    expect(lexInput(source, { locale: "th" }).find(token => token.canonical === "daily")?.unitDenominator).toBeUndefined();
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 4, unit: "tab", comparator: "<=" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.limits).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 8, unit: "tab", quantityKind: "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["8:00:30pm", "8:00:30 pm"])("retains seconds in the selected clock: %s", clock => {
    const source = "Take 1 tablet at " + clock, parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const tokens = tokenize(source);
    const context = { state: new ParserState(source, tokens), tokens, limit: tokens.length,
      dateSpans: [], clinicalCache: {}, deps: {} } as HpsgClauseContext;
    const at = tokens.findIndex(token => token.original === "at");
    const signs = timeOfDayRule().match(context, at);
    expect(signs.some(sign => sign.synsem.head.schedule?.timeOfDay?.[0] === "20:00:30" &&
      JSON.stringify(sign.synsem.head.schedule.sourceRanges) ===
        JSON.stringify([{ start: source.indexOf("at "), end: source.length }]))).toBe(true);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["20:00:30"]);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T20:00:30+00:00", "2027-01-02T20:00:30+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" })).toContain("20:00:30");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("8:00:30 pm");
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toContain("20:00:30");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["8:00:60pm", "8:60:30pm", "13:00:30pm"])("keeps invalid compact clock bounds unselected: %s", clock => {
    const parsed = parsePublicSig("Take 1 tablet at " + clock);
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
    }
  });
});

describe("owned standalone relative administration points", () => {
  it.each([
    "Take 2 tablets immediately, then after 1 hour take 1 tablet",
    "Take 2 tablets immediately, then take 1 tablet after 1 hour"
  ])("retains the selected sequence source for its one-dose closure: %s", source => {
    const parsed = parsePublicSig(source, { context: { dosageForm: "tablet" } });
    const schedule = parsed.meta.canonical.clauses[1].schedule!;
    expect(schedule.count).toBe(1);
    expect(schedule.evidence?.filter(entry => entry.scheduleFields?.includes("count")))
      .toMatchObject([{ spans: [{ start: 26, end: 32, text: ", then" }] }]);
  });

  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 4 };
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    "Take 1 tablet in 1 hour", "In 1 hour take 1 tablet",
    "Take 1 tablet after 1 hour", "After 1 hour take 1 tablet",
    "Take 1 tablet in 1 hour.", "In 1 hour take 1 tablet."
  ])("retains one owned delayed occurrence across fresh native and wire views: %s", source => {
    const parsed = parsePublicSig(source), course = parsed.meta.canonical.course!;
    expect(parsed.meta.canonical.clauses[0].schedule)
      .toMatchObject({ administrationOffsetMinutes: 60, count: 1 });
    expect(parsed.meta.canonical.clauses[0].schedule?.administrationDuration).toBeUndefined();
    for (const dosage of [parsed, course, parsed.fhir, fresh(parsed.fhir), parsed.fhirNext, fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T01:00:00+00:00"]);
      expect(nextDueDoses(dosage, { ...query, from: "2027-01-02T00:00:00Z" })).toEqual([]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "scheduled" });
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
  it.each([
    "Take 1 tablet in 1 hour every 8 hours",
    "Take 1 tablet in 1 hour as needed",
    "Take 1 tablet in 1 hour for 3 days"
  ])("keeps authored continuing or unresolved course semantics without a one-dose cap: %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule?.count).toBeUndefined();
    for (const course of [parsed.meta.canonical.course!, importCanonicalCourse(fresh(parsed.fhir)),
      importCanonicalCourse(fresh(parsed.fhirNext))]) {
      expect(course.stages[0].administrations[0].schedule?.recurrence?.count).toBeUndefined();
    }
  });
  it.each([
    "Apply patch to painful area; remove after 12 hours.",
    "แปะแผ่นแปะบริเวณที่ปวด แล้วเอาออกหลัง 12 ชั่วโมง"
  ])("keeps elapsed removal on the second action without an explicit numeric dose: %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule?.administrationOffsetMinutes).toBeUndefined();
    for (const dosage of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toFhirR5Dosages(parsed.fhirNext))]) {
      const saved = fresh(dosage);
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const removal = members.findIndex(member =>
        member.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "remove" &&
          action.args.some(arg => arg.role === "duration" && arg.relation === "after" &&
            arg.quantity?.value === 12 && arg.quantity.unit === "h")));
      expect(removal).toBeGreaterThanOrEqual(0);
      const application = members.findIndex(member =>
        member.method?.coding?.some(coding => coding.code === "738991002") && member.target?.text === "affected area");
      expect(application).toBeGreaterThanOrEqual(0);
      expect(removal).toBeGreaterThanOrEqual(application);
      expect(members[application].schedule?.recurrence?.offset).toBeUndefined();
      expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(dosage).toEqual(saved);
    }
  });

  it("keeps a morning application at its authored time before a delayed removal", () => {
    const parsed = parsePublicSig("Apply patch every morning. Remove after 12 hours.");
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const saved = fresh(dosage);
      expect(nextDueDoses(dosage, { ...query, limit: 2, eventClock: { MORN: "08:00" } }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(dosage).toEqual(saved);
    }
  });

  it("keeps a recurring application distinct from removal without inventing a patch quantity", () => {
    const parsed = parsePublicSig("Apply patch every morning then remove after 12 hours.");
    for (const dosage of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toFhirR5Dosages(parsed.fhirNext))]) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const original = members.find(member => member.method?.coding?.some(coding => coding.code === "738991002"));
      expect(original?.schedule?.recurrence?.anchors).toEqual([EventTiming.Morning]);
      expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
      expect(members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])).toContainEqual(expect.objectContaining({
        predicate: expect.objectContaining({ lemma: "remove" }),
        args: expect.arrayContaining([expect.objectContaining({ role: "duration", relation: "after",
          quantity: { value: 12, unit: "h" } })])
      }));
      expect(nextDueDoses(dosage, { ...query, limit: 2, eventClock: { MORN: "08:00" } }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(() => calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it.each([
    "Use 1 spray in nose and blow nose gently after 5 minutes",
    "Remove patch after 12 hours and replace with new patch"
  ])("keeps another procedure's interval from manufacturing an administration: %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses.every(clause => clause.schedule?.count === undefined)).toBe(true);
    for (const dosage of [parsed, parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" })).toThrow();
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
});
