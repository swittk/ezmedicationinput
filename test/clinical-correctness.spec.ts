import { parseClauseSign } from "../src/parser";
import { resolveBodySiteLexeme } from "../src/body-site-grammar";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter } from "../src/advice-locale-adapter";
import { parseAdditionalInstructions } from "../src/advice";
import { parseMedicationGuards } from "../src/hpsg/constructions";
import { lexInput } from "../src/lexer/lex";
import { administrationHasDatedSelectedStart } from "../src/canonical/course";
import { canonicalToFhir, getTimingClocks } from "../src/fhir";
import { DOSAGE_RETAINED_R5_SEQUENCE_URL, DOSAGE_RECONCILIATION_SOURCE_URL } from "../src/dosage-course";
import { describe, expect, it } from "vitest";
import { listMedicationSurfaceSegmenters, registerMedicationSurfaceSegmenter } from "../src";
import type { FhirR6DosageInstruction, FhirDosage, CanonicalCourse, ParseOptions } from "../src";
import { formatParseBatch, parseInstructionActions, importCanonicalCourse, projectCanonicalCourse, FhirPeriodUnit, FhirDayOfWeek, EventTiming } from "../src";
import { buildInstructionGraphExtension, parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { retainDraftSteps } from "../src/adapters/canonical-course";
import { AdviceArgumentRole, AdviceModality, AdvicePolarity, AdviceRelation } from "../src/types";
import { calculateTotalUnits, formatSig, lintSig, nextDueDoses, nextDueDosesDetailed, parseStrengthComponents, getDosageCondition, getDosageExcludedDates, getDosageExcludedWeekdays, setDosageExcludedWeekdays, toDosageDetails, toFhirR5Dosages, evaluateMedicationCondition, RouteCode } from "../src";
import { parseSig, parseSigAsync } from "./helpers/r5-parser";
import { parseMedicationGuard } from "../src/medication-condition";
import { setDosageCondition } from "../src";
import { createBoundaryPlan } from "../src/regimen/planner";
import { getDosageAlternativeChoice, setDosageAlternativeChoice, DOSAGE_ALTERNATIVE_CHOICE_URL, fromFhir, fromFhirDosage, parseSig as parseBatch, parseSigAsync as parseBatchAsync } from "../src";

describe("Thai negated numeric guard comparators", () => {
  it.each([
    ["ไม่น้อยกว่า", "ge", 100, 100, 99],
    ["ไม่มากกว่า", "le", 160, 160, 161],
    ["ไม่สูงกว่า", "le", 160, 160, 161],
    ["ไม่ต่ำกว่า", "ge", 100, 100, 99],
    ["ไม่เกิน", "le", 160, 160, 161]
  ] as const)("keeps a Thai blood-pressure guard %s pointed in the correct direction", (
    comparative, operation, threshold, allowed, disallowed
  ) => {
    const source = `รับประทาน 1 เม็ด ถ้าความดัน${comparative} ${threshold}`;
    const parsed = parseSig(source);
    const condition = getDosageCondition(parsed.fhir);
    expect(condition).toMatchObject({
      kind: "measurement", name: "ความดัน", operation, value: threshold
    });
    expect(evaluateMedicationCondition(condition!, { ความดัน: allowed })).toBe(true);
    expect(evaluateMedicationCondition(condition!, { ความดัน: disallowed })).toBe(false);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});

describe("clinical SIG correctness and boundary promotion", () => {
  it.each([
    ["second", "1 tab at 08:00, 1 tab at 20:00 only if BP > 160", [false, true]],
    ["first", "1 tab at 08:00 only if BP > 160, 1 tab at 20:00", [true, false]]
  ] as const)("keeps the %s clock conditioned instead of merging away a guard", (_label, sig, expected) => {
    const parsed = parseSig(sig);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => Boolean(getDosageCondition(item.fhir)))).toEqual([...expected]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.timeOfDay)).toEqual([
      ["08:00:00"], ["20:00:00"]
    ]);
    for (let index = 0; index < 2; index++) {
      const dosage = parsed.items[index].fhir;
      const opts = { from: "2026-10-22T08:00:00+07:00",
        orderedAt: "2026-10-22T08:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 3 };
      const opportunities = nextDueDoses(dosage, opts);
      if (expected[index]) {
        expect(opportunities).toHaveLength(3);
        expect(nextDueDoses(dosage, {
          ...opts, evaluateCondition: () => false
        })).toEqual([]);
        expect(nextDueDoses(dosage, {
          ...opts, evaluateCondition: () => true
        })).toEqual(opportunities);
      } else {
        expect(opportunities.length).toBeGreaterThan(0);
      }
    }
  });

  it("keeps equally conditioned clocks separate so each displayed clause matches its timing", () => {
    const parsed = parseSig(
      "1 tab at 08:00 if SBP > 160, 1 tab at 20:00 if SBP > 160"
    );
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.timeOfDay)).toEqual([
      ["08:00:00"], ["20:00:00"]
    ]);
    expect(parsed.items.map(item => getDosageCondition(item.fhir))).toEqual([
      expect.objectContaining({ kind: "measurement", name: "sbp", value: 160 }),
      expect.objectContaining({ kind: "measurement", name: "sbp", value: 160 })
    ]);
    expect(parsed.items[0].fhir.text).toContain("08:00");
    expect(parsed.items[1].fhir.text).toContain("20:00");
  });

  it.each([
    ["2 tabs at 08:00 if SBP > 160, 1 tab at 20:00 if SBP > 180", [2, 1], [160, 180]],
    ["1 tab at 08:00, 2 tabs at 14:00 if SBP > 160, 3 tabs at 20:00", [1, 2, 3], [undefined, 160, undefined]],
    ["1 tab at 08:00 if SBP > 160, 2 tabs at 14:00, 3 tabs at 20:00 if SBP > 180", [1, 2, 3], [160, undefined, 180]]
  ] as const)("retains independently measured clock owners: %s", (sig, amounts, guards) => {
    const parsed = parseSig(sig);
    expect(parsed.items).toHaveLength(amounts.length);
    for (let i = 0; i < amounts.length; i++) {
      const dosage = parsed.items[i].fhir;
      expect(dosage.doseAndRate?.[0]?.doseQuantity?.value).toBe(amounts[i]);
      expect(dosage.timing?.repeat?.timeOfDay).toEqual([
        i === 0 ? "08:00:00" : i === amounts.length - 1 ? "20:00:00" : "14:00:00"
      ]);
      const condition = getDosageCondition(dosage);
      if (guards[i] === undefined) expect(condition).toBeUndefined();
      else expect(condition).toMatchObject({ kind: "measurement", name: "sbp", value: guards[i] });
    }
  });

  it("preserves ordinary fractional tablet doses without cycle syntax", () => {
    const parsed = parseSig("take .5 tab at 08:00");
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({
      value: 0.5, unit: "tab"
    });
    expect(parsed.fhir.timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
    expect(parsed.fhir.route?.text).toBe("by mouth");
  });

  it("never substitutes a daily maximum for a separately prescribed bare dose", () => {
    const instruction = "take 2 daily maximum 4 tablets per day";
    const parsed = parseBatch(instruction), saved = JSON.stringify(parsed);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(2);
    expect(parsed.fhir[0].maxDosePerPeriod?.[0]?.numerator?.value).toBe(4);
    expect(parsed.fhir[0].maxDosePerPeriod?.[0]?.denominator).toMatchObject({
      value: 1, code: "d"
    });
    expect(parsed.fhir[0].text).toContain(instruction);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 2 } }]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].limits).toMatchObject([{ scope: "period", amount: { value: 4, unit: "tab" } }]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Take 2");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ครั้งละ 2");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("preserves trailing maximum-dose constraints rather than merging them away", () => {
    const parsed = parseSig("1 tab at 08:00, 1 tab at 20:00 max 1 tab/day");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].fhir.maxDosePerPeriod).toBeUndefined();
    expect(parsed.items[1].fhir.maxDosePerPeriod?.[0]?.numerator?.value).toBe(1);
  });


  it.each([
    "1 tab daily except Sundays",
    "กินยา 1 เม็ด ทุกวันยกเว้นวันอาทิตย์"
  ])("excludes Sunday instead of administering on Sunday: %s", instruction => {
    const result = parseSig(instruction);
    expect(result.items).toHaveLength(1);
    expect(result.fhir.timing?.repeat?.dayOfWeek).toEqual([
      "mon", "tue", "wed", "thu", "fri", "sat"
    ]);
    expect(result.meta.leftoverText).toBeUndefined();
    expect(lintSig(instruction).issues).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it.each([
    ["1 tab BID QID", { frequency: 2, period: 1, periodUnit: "d" }, true],
    ["1 tab once daily BID", { frequency: 1, period: 1, periodUnit: "d" }, true],
    ["1 tab q6h q8h", { period: 6, periodUnit: "h" }, true],
    ["1 tab BID q5min", { frequency: 2, period: 1, periodUnit: "d" }, true],
    ["1 tab BID every 8 hours", { frequency: 2, period: 1, periodUnit: "d" }, true],
    ["Apply 1 drop OD BID", { frequency: 2, period: 1, periodUnit: "d" }, false]
  ] as const)("keeps the best supported cadence and source for editable conflicts: %s", (sig, cadence, conflict) => {
    const parsed = parseSig(sig);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.fhir.timing?.repeat).toMatchObject(cadence);
    expect(parsed.input).toBe(sig);
    expect(parsed.fhir.text).toBeTruthy();
    if (conflict) {
      expect(parsed.meta.leftoverText).toBeTruthy();
    }
    if (sig.includes("OD")) expect(parsed.fhir.site?.text).toBe("right eye");
    expect(nextDueDoses(parsed.fhir, {
      from: "2026-10-21T08:00:00+07:00",
      orderedAt: "2026-10-21T08:00:00+07:00",
      timeZone: "Asia/Bangkok",
      limit: 5
    })).toHaveLength(5);
  });

  it("uses genuine word boundaries for an explicit excluded ISO date", () => {
    const input = "1 tab daily except 2026-10-29";
    const parsed = parseSig(input);
    expect(getDosageExcludedDates(parsed.fhir)).toContain("2026-10-29");
    expect(parsed.warnings.some(warning => warning.includes("unresolved-calendar-exclusion")))
      .toBe(false);
  });

  it("keeps an unknown exception recoverable beside the daily suggestion", () => {
    const result = parseSig("1 tab daily except public holidays");
    expect(result.fhir.timing?.repeat).toMatchObject({
      frequency: 1, period: 1, periodUnit: "d"
    });
    expect(result.fhir.text).toBe(result.input);
    expect(result.meta.leftoverText).toContain("except public holidays");
    expect(result.meta.canonical.clauses[0]?.clinicalAdjuncts?.evidence)
      .toContainEqual(expect.objectContaining({
        rule: "hpsg.lex.clinical.calendar-exclusion.unresolved"
      }));
  });

  it("models only-if as a condition rather than a pseudo-PRN", () => {
    const result = parseSig("Take 1 tablet BID only if BP above 160, otherwise hold");
    expect(result.fhir.timing?.repeat?.frequency).toBe(2);
    expect(result.fhir.asNeeded).not.toBe(true);
    expect(getDosageCondition(result.fhir)).toMatchObject({
      kind: "measurement", name: "bp", operation: "gt", value: 160
    });
    expect(result.dosageDetails?.step[0].component[0].condition?.[0]).toMatchObject({
      operation: "gt",
      valueQuantity: { value: 160 }
    });
    expect(result.warnings).toEqual([]);
  });

  it.each(["PRN", "prn", "PrN", "as needed", "AS   NEEDED"])(
    "keeps explicit %s status when an unless guard is present", marker => {
      const input = "Take 1 tab q6h " + marker + " pain unless SBP < 90";
      const parsed = parseSig(input);
      expect(parsed.fhir.asNeeded).toBe(true);
      expect(parsed.fhir.asNeededFor?.[0]?.text?.toLowerCase()).toContain("pain");
      expect(getDosageCondition(parsed.fhir)).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: "sbp", operation: "lt", value: 90 }
      });
      expect(parsed.fhirNext.step[0].component[0].asNeeded).toBe(true);
    }
  );

  it("keeps a prefixed guard separate from its administration and trailing hold", () => {
    const input = "Only if SBP > 100, take 2 tabs as directed, otherwise hold";
    const guard = parseMedicationGuard(input)!;
    expect(guard).toBeDefined();
    expect(input.slice(guard.start, guard.end)).toContain("SBP > 100");
    expect(input.slice(guard.start, guard.end)).not.toContain("as directed");
    expect(input.slice(guard.otherwise!.start, guard.otherwise!.end))
      .toContain("otherwise hold");
    expect(guard.end).toBeLessThan(guard.otherwise!.start);
    expect(guard.condition).toMatchObject({
      kind: "measurement", name: "sbp", operation: "gt", value: 100
    });
    const parsed = parseSig(input);
    const instructionGraph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    const holdAction = instructionGraph?.actions.find(action =>
      action.predicate.lemma === "hold"
    );
    expect(instructionGraph?.sourceText).toBe(input);
    expect(instructionGraph?.sourceText.slice(guard.otherwise!.start, guard.otherwise!.end))
      .toBe(", otherwise hold");
    expect(holdAction).toBeDefined();
    expect(input.slice(holdAction!.span.start, holdAction!.span.end)).toBe("hold");
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(2);
    expect(parsed.fhir.text).toBe(input);
    expect(parsed.fhir.text).toContain("otherwise hold");
    expect(holdAction!.predicate.semanticClass).toBe("withhold-administration");
    const batch = parseBatch(input);
    for (const view of [batch.meta.canonical.course!,
      JSON.parse(JSON.stringify(batch.fhir)), JSON.parse(JSON.stringify(batch.fhirNext))]) {
      const before = JSON.stringify(view);
      const course = importCanonicalCourse(view)!;
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      const index = graph.actions.findIndex(action => action.predicate.lemma === "hold");
      expect(input.slice(graph.actions[index].span.start, graph.actions[index].span.end)).toBe("hold");
      expect(graph.actions[index].predicate.semanticClass).toBe("withhold-administration");
      expect(graph.relations?.find(relation => relation.toActionIndex === index &&
        relation.kind === AdviceRelation.Unless)?.condition).toMatchObject({
          role: AdviceArgumentRole.Condition,
          measurement: { kind: "measurement", name: "sbp", operation: "gt", value: 100 }
        });
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/otherwise,? hold/i);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("งดการให้ยา");
      expect(JSON.stringify(view)).toBe(before);
    }
  });

  it.each([
    "Only if SBP > 100, take 2 tabs BID, otherwise hold",
    "  Only if SBP > 100, take 2 tabs BID, otherwise hold"
  ])("recognizes a prefixed condition and hold without consuming its dose: %s", input => {
    const parsed = parseSig(input);
    expect(parsed.items).toHaveLength(1);
    expect(getDosageCondition(parsed.fhir)).toMatchObject({
      kind: "measurement", name: "sbp", operation: "gt", value: 100
    });
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(2);
    expect(parsed.warnings.some(warning => warning.startsWith("Unresolved schedule"))).toBe(false);
  });

  it("ends a suffixed guard before a following maximum clause", () => {
    const source = "Take 1 tab q4h prn pain unless SBP < 90, max 4 tabs";
    const parsed = parseSig(source);
    expect(getDosageCondition(parsed.fhir)).toMatchObject({
      kind: "not",
      condition: { kind: "measurement", name: "sbp", operation: "lt", value: 90 }
    });
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.fhir.timing?.repeat?.period).toBe(4);
    expect(parsed.fhir.asNeeded).toBe(true);
    expect(parsed.fhir.text).toBe(source);
  });

  it("handles Thai unless-conditions without fabricating a calendar exclusion", () => {
    const result = parseSig("รับประทาน 1 เม็ด วันละ 2 ครั้ง ยกเว้นกรณีความดันต่ำกว่า 100");
    expect(result.warnings.some(warning => warning.includes("unresolved-calendar-exclusion")))
      .toBe(false);
    expect(getDosageCondition(result.fhir)).toMatchObject({
      kind: "not", condition: { kind: "measurement", operation: "lt", value: 100 }
    });
    expect(result.fhir.timing?.repeat?.frequency).toBe(2);
  });

  it.each(["mcg", "MCG", "µg", "μg"])(
    "emits the UCUM ug code for infusion rate spelling %s", spelling => {
      const parsed = parseSig("Infuse IV at 5 " + spelling + "/min for 1 hour");
      expect(parsed.fhir.doseAndRate?.[0].rateQuantity).toMatchObject({
        value: 5, system: "http://unitsofmeasure.org", code: "ug/min"
      });
    }
  );

  it.each([
    ["ML", "mL/h"], ["ml", "mL/h"], ["L", "L/h"],
    ["MG", "mg/h"], ["mg", "mg/h"], ["MCG", "ug/h"],
    ["G", "g/h"]
  ])("normalizes infusion-rate unit %s as UCUM %s", (spelling, ucum) => {
    const source = "Infuse IV at 100 " + spelling + "/HR for 1 hour";
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.rateQuantity).toMatchObject({
      value: 100, unit: ucum, code: ucum, system: "http://unitsofmeasure.org"
    });
    expect(parsed.fhir.text).toContain(spelling + "/HR");
  });

  it.each(["ML", "ml", "mL"])(
    "normalizes the infused volume %s for dose, ratio and canonical clause", spelling => {
      const source = "Infuse 50 " + spelling + " over 30 MIN IV";
      const parsed = parseSig(source);
      expect(parsed.fhir.doseAndRate?.[0]).toMatchObject({
        doseQuantity: { value: 50, unit: "mL", code: "mL" },
        rateRatio: { numerator: { value: 50, unit: "mL", code: "mL" } }
      });
      expect(parsed.meta.canonical.clauses[0].dose?.unit).toBe("mL");
      expect(parsed.fhir.text).toContain(spelling);
    }
  );

  it.each([
    ["dopamine 5 mcg/kg/min IV", "ug/kg/min"],
    ["dopamine 5 mcg/kg/hr IV", "ug/kg/h"],
    ["5 MG/kg/HR IV", "mg/kg/h"],
    ["5 µg/kg/min IV", "ug/kg/min"],
    ["5 UG/kg/MIN IV", "ug/kg/min"],
    ["5 units/kg/h IV", "[iU]/kg/h"]
  ])("represents weight-based %s as a FHIR infusion rate, never a bolus", (sig, unit) => {
    const parsed = parseSig(sig);
    expect(parsed.fhir.doseAndRate?.[0]).toMatchObject({
      rateQuantity: { value: 5, unit, code: unit, system: "http://unitsofmeasure.org" }
    });
    expect(parsed.fhir.doseAndRate?.[0].doseQuantity).toBeUndefined();
    expect(parsed.fhir.text).toBe(sig);
    expect(parsed.warnings).toContainEqual(expect.stringContaining("patientWeightKg"));
    expect(parsed.fhirNext.step[0].component[0].doseAndRate?.[0].rateQuantity?.code)
      .toBe(unit);
  });

  it.each([
    ["5 mg/kg/week IV", "mg/kg/wk", "patientWeightKg"],
    ["5 mcg/kg/bolus IV", undefined, "unsupported-weight-based-rate"]
  ] as const)(
    "keeps a weight-rate suffix and recognized route recoverable: %s", (sig, rateUnit, warning) => {
      const parsed = parseSig(sig);
      expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
      if (rateUnit) {
        expect(parsed.fhir.doseAndRate?.[0]?.rateQuantity).toMatchObject({
          value: 5, unit: rateUnit, code: rateUnit
        });
      } else {
        expect(parsed.fhir.doseAndRate?.[0]?.rateQuantity).toBeUndefined();
      }
      if (rateUnit) {
        expect(parsed.warnings).toContainEqual(expect.stringContaining(warning));
      }
      expect(parsed.fhir.text).toBe(sig);
      expect(parsed.fhir.route?.text).toBe("intravenous");
      if (!rateUnit) {
        expect(parsed.meta.leftoverText).toBeUndefined();
        expect(parsed.meta.canonical.clauses[0]?.clinicalQuantity).toMatchObject({
          representation: "rate-quantity",
          status: "unsupported",
          reviewReason: warning,
          numerator: { value: 5 }
        });
      }
    }
  );

  it("treats an explicitly timed per-kg infusion as one administration, not an entire-course bound", () => {
    const parsed = parseSig("Infuse dopamine at 5 mcg/kg/min IV for 4 h");
    expect(parsed.fhir.doseAndRate?.[0].rateQuantity?.code).toBe("ug/kg/min");
    expect(parsed.fhir.doseAndRate?.[0].doseQuantity).toBeUndefined();
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      count: 1, duration: 4, durationUnit: "h"
    });
    expect(parsed.fhir.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(parsed.warnings).toContainEqual(expect.stringContaining("patientWeightKg"));
  });

  it.each([
    ["Give 500 mL over 2 hours", "h"],
    ["Administer 500 ML over 2 h IV", "h"],
    ["Infuse 500 mL over 2 hr IV", "h"],
    ["Give 500 mL over 30 minutes", "min"]
  ])("interprets fixed-volume %s as a single infusion with explicit rateRatio", (sig, periodUnit) => {
    const parsed = parseSig(sig);
    expect(parsed.fhir.doseAndRate?.[0]).toMatchObject({
      doseQuantity: { value: 500, code: "mL" },
      rateRatio: {
        numerator: { value: 500, code: "mL" },
        denominator: { value: periodUnit === "h" ? 2 : 30, code: periodUnit }
      }
    });
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      count: 1, duration: periodUnit === "h" ? 2 : 30, durationUnit: periodUnit
    });
    expect(parsed.fhir.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(parsed.warnings.some(warning => warning.startsWith("Unresolved schedule")))
      .toBe(false);
    expect(parsed.fhir.text).toBe(sig);
  });

  it("preserves mg/kg dosing without inventing a fixed-dose milligram amount", () => {
    const result = parseSig("0.5 mg/kg PO BID");
    expect(result.fhir.doseAndRate?.[0].doseQuantity).toMatchObject({
      value: 0.5, unit: "mg/kg", code: "mg/kg"
    });
    expect(result.warnings).toContainEqual(expect.stringContaining("patient weight"));
  });

  it("divides an explicit daily weight-based total without treating dose count as the dose", () => {
    const result = parseSig("10 mg/kg/day divided into 3 doses");
    expect(result.fhir.doseAndRate?.[0].doseQuantity?.value).toBeCloseTo(10 / 3);
    expect(result.fhir.doseAndRate?.[0].doseQuantity?.unit).toBe("mg/kg");
    expect(result.fhir.timing?.repeat).toMatchObject({
      frequency: 3, period: 1, periodUnit: "d"
    });
    expect(result.meta.leftoverText).toBeUndefined();
    expect(formatSig(result.fhir)).toBe("10 mg/kg/day divided into 3 doses");
  });

  it("keeps an incomplete daily weight-based total available for correction", () => {
    const result = parseSig("10 mg/kg/day");
    expect(result.fhir.text).toBe("10 mg/kg/day");
    expect(result.meta.leftoverText).toBeUndefined();
    expect(result.meta.canonical.clauses[0]?.clinicalQuantity).toMatchObject({
      representation: "dose",
      status: "incomplete",
      dailyTotal: true
    });
  });

  it("exports a continuous IV rate instead of pretending it is a 2-unit bolus", () => {
    const result = parseSig("Infuse IV at 2 mL/h for 12 hours");
    expect(result.fhir.doseAndRate?.[0]).toMatchObject({
      rateQuantity: { value: 2, unit: "mL/h" }
    });
    expect(result.fhir.doseAndRate?.[0].doseQuantity).toBeUndefined();
    expect(result.fhir.timing?.repeat).toMatchObject({
      count: 1, duration: 12, durationUnit: "h"
    });
    expect(result.meta.leftoverText).toBeUndefined();
  });

  it("exports infusion dose and time distinctly for a fixed volume over time", () => {
    const result = parseSig("Infuse 50 mL over 30 minutes IV");
    expect(result.fhir.doseAndRate?.[0]).toMatchObject({
      doseQuantity: { value: 50, unit: "mL" },
      rateRatio: {
        numerator: { value: 50, unit: "mL" },
        denominator: { value: 30, unit: "min" }
      }
    });
    expect(result.fhir.timing?.repeat).toMatchObject({
      count: 1, duration: 30, durationUnit: "min"
    });
    expect(result.meta.leftoverText).toBeUndefined();
  });

  it("preserves already understood count caps without blocking the schedule", () => {
    const parsed = parseSig("1 tab sl q5min prn chest pain max 3 doses");
    expect(parsed.fhir.timing?.repeat?.count).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?._count?.extension).toContainEqual({
      url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
    });
    expect(parsed.fhir.timing?.repeat).toMatchObject({ countMax: 3 });
    expect(parsed.warnings.some(warning => warning.startsWith("Unresolved schedule"))).toBe(false);
  });

  it("treats 'up to 3 doses' as a total administration cap without absorbing the PRN reason", () => {
    const parsed = parseSig("1 tab SL q5min PRN chest pain up to 3 doses");
    expect(parsed.fhir.timing?.repeat?.count).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?._count?.extension).toContainEqual({
      url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
    });
    expect(parsed.fhir.timing?.repeat).toMatchObject({ countMax: 3,
      period: 5,
      periodUnit: "min"
    });
    expect(parsed.meta.canonical.clauses[0]?.prn?.reason?.text).toBe("chest pain");
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.warnings.some(warning => warning.startsWith("Unresolved schedule"))).toBe(false);
    const opts = { from: "2026-10-21T08:00:00+07:00", orderedAt: "2026-10-21T08:00:00+07:00", timeZone: "Asia/Bangkok", limit: 10, priorCount: 0 };
    expect(nextDueDoses(parsed.fhir, opts)).toHaveLength(3);
    expect(nextDueDoses(parsed.fhir, { ...opts, priorCount: 2 })).toHaveLength(1);
  });

  it("does not interpret an 'up to DATE' treatment boundary as a dose count", () => {
    const parsed = parseSig("1 tab daily up to 30 Sep 2026");
    expect(parsed.fhir.timing?.repeat?.countMax).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0]?.schedule?.countMax).toBeUndefined();
  });

  it.each([
    "infuse 100 mL over 30 minutes every 8 hours",
    "infuse IV at 100 mL/h for 30 minutes every 8 hours",
    "infuse dopamine at 5 mcg/kg/min IV for 30 minutes every 8 hours"
  ])("preserves recurring cadence and per-administration duration for infusion form: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      period: 8,
      periodUnit: "h",
      duration: 30,
      durationUnit: "min"
    });
    expect(parsed.fhir.timing?.repeat?.count).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0]?.schedule).toMatchObject({
      period: 8,
      periodUnit: "h",
      administrationDuration: 30,
      administrationDurationUnit: "min"
    });
    expect(parsed.warnings.some(warning => warning.startsWith("Unresolved schedule"))).toBe(false);
  });

  it("shares a sole trailing cadence across coordinated site-specific doses", () => {
    const source = "instill 1 drop in left eye and 2 drops in right eye twice daily";
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(["left eye", "right eye"]);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat)).toEqual([
      expect.objectContaining({ frequency: 2, period: 1, periodUnit: "d" }),
      expect.objectContaining({ frequency: 2, period: 1, periodUnit: "d" })
    ]);
  });

  it("keeps both site doses and the best supported local cadence when one component conflicts", () => {
    const parsed = parseSig(
      "instill 1 drop in left eye and 2 drops in right eye twice daily q8h"
    );
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(["left eye", "right eye"]);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([1, 2]);
    expect(parsed.items[1].fhir.timing?.repeat).toMatchObject({
      frequency: 2, period: 1, periodUnit: "d"
    });
  });

  it.each([
    ["eye drops", RouteCode["Ocular route (qualifier value)"], "drop"],
    ["transdermal patch", RouteCode["Transdermal route"], "patch"]
  ] as const)("lets dosage-form context outrank generic apply for %s", (dosageForm, route, unit) => {
    const parsed = parseBatch("apply 1 daily", { context: { dosageForm } }), saved = JSON.stringify(parsed);
    expect(parsed.fhir[0].route?.coding?.[0]?.code).toBe(route);
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit });
    expect(parsed.warnings).toEqual([]);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit } }]);
      expect(members[0].route?.coding?.[0]?.code).toBe(route);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe("apply 1 daily");
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["instill 2 daily for 3 days", "eye drops", { quantity: { value: 2, unit: "drop" } }],
    ["กิน 2 วันละครั้ง 3 วัน", "tablet", { quantity: { value: 2, unit: "tab" } }],
    ["take 1-2 daily for 3 days", "tablet", {
      range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } }
    }]
  ] as const)("keeps the owned Amount, daily cadence and finite course: %s", (text, dosageForm, amount) => {
    const parsed = parseBatch(text, { context: { dosageForm } });
    expect(parsed.items[0].meta.leftoverText).toBeUndefined();
    const query = {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 5,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
    };
    for (const wire of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(wire).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([amount]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(nextDueDoses(wire, query)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"
      ]);
    }
  });

  it("retains a configured primary method with the original unitless amount", () => {
    const options: ParseOptions = { context: { dosageForm: "transdermal patch" },
      instructionActionMap: { apply: { code: "local-apply", display: "Local apply",
        primaryAdministrationHead: true, administrationMethod: { system: "urn:clinic:method", code: "local-apply" } } } };
    const parsed = parseBatch("apply 1 daily", options);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "patch" } }]);
      expect(member.method?.coding).toContainEqual(expect.objectContaining({ system: "urn:clinic:method", code: "local-apply" }));
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
    expect(parsed.input).toBe("apply 1 daily");
  });

  it.each([
    ["Take 2 tablets at noon; take 1 tablet with snacks.", "snacks"],
    ["Take 2 tablets at noon. Take 1 tablet with yogurt.", "yogurt"],
    ["Take 2 tablets with every meal; take 1 tablet with each snack.", "each snack", "C"]
  ] as const)("keeps a trailing non-scheduled companion on its own dose: %s", (text, companion, anchor = "NOON") => {
    const parsed = parseBatch(text);
    expect(parsed.items.every(item => !item.meta.leftoverText)).toBe(true);
    for (const wire of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(wire);
      const members: CanonicalCourse["stages"][number]["administrations"][number][] = [];
      for (const stage of course.stages) for (const member of stage.administrations) members.push(member);
      expect(members).toHaveLength(2);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
      expect(members[0].schedule?.recurrence?.anchors).toEqual([anchor]);
      expect(members[0].additionalInstructions?.some(value => value.text?.includes(companion)) ?? false).toBe(false);
      expect(members[1].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(members[1].schedule?.recurrence).toBeUndefined();
      expect(members[1].additionalInstructions).toContainEqual(expect.objectContaining({ text: "Take with " + companion }));
    }
  });

  it("does not schedule a standalone Method from inside a prohibition", () => {
    const parsed = parseBatch("Swallow 2 tablets whole without chewing every morning");
    for (const wire of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(wire).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
      expect(members[0].method?.text).toBe("Swallow");
    }
  });

  it.each(["Take 2 times daily", "2 daily"])("preserves an explicit or standalone counted cadence: %s", source => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].dose?.value).toBeUndefined();
    expect(parsed.fhir[0].doseAndRate).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.amounts ?? []).toHaveLength(0);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps an explicit route over conflicting dosage-form context and warns", () => {
    const parsed = parseSig("apply 1 PO daily", {
      context: { dosageForm: "eye drops" }
    });
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe(RouteCode["Oral route"]);
    expect(parsed.warnings).toContainEqual(expect.stringContaining("conflicts with dosage-form context"));
  });

  it.each([
    ["1 tablet sublingually", "tablet", RouteCode["Sublingual route"]],
    ["Insert 1 vaginal tablet", "tablet", RouteCode["Per vagina"]]
  ] as const)("does not flag a generic tablet form as a route conflict: %s", (source, dosageForm, route) => {
    const parsed = parseSig(source, { context: { dosageForm } });
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe(route);
    expect(parsed.warnings).not.toContainEqual(expect.stringContaining("conflicts with dosage-form context"));
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].route?.coding).toContainEqual(expect.objectContaining({ code: route }));
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toBeUndefined();
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
  });

  it("still warns when an explicitly sublingual dosage form is prescribed orally", () => {
    const parsed = parseSig("Take 1 tablet PO", { context: { dosageForm: "sublingual tablet" } });
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe(RouteCode["Oral route"]);
    expect(parsed.warnings).toContainEqual(expect.stringContaining("conflicts with dosage-form context"));
  });

  it("exports daily dose maximum and FHIR R5 PRN without serializing legacy asNeeded", () => {
    const result = parseSig("1 tab q6h prn fever max 4 tablets/day");
    expect(result.fhir.maxDosePerPeriod).toMatchObject([{
      numerator: { value: 4, unit: "tab" },
      denominator: { value: 1, unit: "d", system: "http://unitsofmeasure.org", code: "d" }
    }]);
    expect(result.fhir.asNeeded).toBe(true);
    expect(result.fhir.asNeeded).toBe(true);
    const serial = JSON.parse(JSON.stringify(result.fhir));
    expect(serial.asNeeded).toBe(true);
    expect(serial).not.toHaveProperty("asNeededBoolean");
  });

  it.each([
    ["1 tab q6h prn fever max 4 tablets/day", undefined, 4, "tab", "d"],
    ["1 drop OD q4h prn irritation, max 3 drops per week", undefined, 3, "drop", "wk"],
    ["1 cap BID do not exceed 2 capsules per day", undefined, 2, "cap", "d"],
    ["1 puff q4h no more than 6 puffs a day", undefined, 6, "puff", "d"],
    ["1 mL daily max. 7 mL/24hrs", undefined, 7, "mL", "h", 24],
    ["รับประทาน 1 เม็ด วันละ 2 ครั้ง ไม่เกิน วันละ 4 เม็ด", "th", 4, "tab", "d"]
  ] as const)("types a periodic dose maximum before the single FHIR projection: %s",
    (source, locale, amount, unit, periodUnit, period = 1) => {
      const parsed = parseSig(source, locale ? { locale } : undefined);
      expect(parsed.meta.canonical.clauses[0]?.schedule?.maxDosePerPeriod).toEqual([{
        amount, unit, period, periodUnit
      }]);
      expect(parsed.fhir.maxDosePerPeriod).toMatchObject([{
        numerator: { value: amount, unit },
        denominator: {
          value: period, unit: periodUnit,
          system: "http://unitsofmeasure.org", code: periodUnit
        }
      }]);
      const evidence = parsed.meta.canonical.clauses[0]?.evidence.find(item =>
        item.rule === "hpsg.lex.schedule.maximumDosePerPeriod"
      );
      expect(evidence?.spans[0]?.text).toMatch(/(?:max|do not exceed|no more than|ไม่เกิน)/u);
      expect(source).toContain(evidence?.spans[0]?.text);
      expect(parsed.meta.leftoverText).toBeUndefined();
      expect(parsed.fhir.text).toBe(source);
      expect(parsed.longText).toBe(source);
      expect(lintSig(source, locale ? { locale } : undefined).issues).toEqual([]);
      if (source.includes("OD")) {
        expect(parsed.fhir.site?.text).toBe("right eye");
        expect(parsed.fhir.route?.coding?.[0]?.code).toBe(RouteCode["Ophthalmic route"]);
        expect(parsed.fhir.asNeeded).toBe(true);
      }
    }
  );

  it.each([
    ["1 tab po q4h if pain no more than 4 doses per day", undefined],
    ["Take 1 tablet if pain and at most 4 doses per day", undefined],
    ["รับประทาน 1 เม็ด เมื่อปวด ไม่เกิน 4 ครั้งต่อวัน", "th"]
  ] as const)("retains the bare pain PRN separately from a maximum count: %s", (source, locale) => {
    const parsed = parseSig(source, locale ? { locale } : undefined);
    expect(parsed.fhir.asNeeded).toBe(true);
    expect(parsed.fhir.asNeededFor?.[0]?.coding?.[0]).toMatchObject({
      system: "http://snomed.info/sct", code: "22253000"
    });
    expect(parsed.meta.canonical.clauses[0]?.schedule?.occurrenceCap)
      .toMatchObject({ max: 4, period: 1, periodUnit: "d" });
    expect(getDosageCondition(parsed.fhir)).toBeUndefined();
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({
      value: 1, unit: "tab"
    });
  });

  it("keeps quantity maxima distinct from occurrence caps and limits PRN supply", () => {
    const quantityCapped = parseSig("2 tabs q4h PRN pain max 4 tablets/day");
    const occurrenceCapped = parseSig("2 tabs q4h PRN pain no more than 4 doses per day");

    expect(quantityCapped.meta.canonical.clauses[0]?.schedule).toMatchObject({
      maxDosePerPeriod: [{ amount: 4, unit: "tab", period: 1, periodUnit: "d" }]
    });
    expect(quantityCapped.meta.canonical.clauses[0]?.schedule?.occurrenceCap)
      .toBeUndefined();
    expect(occurrenceCapped.meta.canonical.clauses[0]?.schedule).toMatchObject({
      occurrenceCap: { max: 4, period: 1, periodUnit: "d" }
    });
    expect(occurrenceCapped.meta.canonical.clauses[0]?.schedule?.maxDosePerPeriod)
      .toBeUndefined();

    expect(calculateTotalUnits({
      dosage: quantityCapped,
      from: "2026-10-23T00:00:00+07:00",
      orderedAt: "2026-10-23T00:00:00+07:00",
      timeZone: "Asia/Bangkok",
      durationValue: 7,
      durationUnit: "d"
    })).toMatchObject({ totalUnits: 28, unit: "tab", quantityKind: "maximum" });
  });

  it("keeps phase order and schedules sequential eye-drop taper weeks", () => {
    const input = "1 drop OD q2h x1wk then qid x1wk then bid x1wk";
    const result = parseSig(input);
    expect(result.items.map(item => item.fhir.sequence)).toEqual([1, 2, 3]);
    const details = result.dosageDetails!;
    expect(details.step).toHaveLength(3);
    expect(details.step.map(step => step.component.length)).toEqual([1, 1, 1]);
    const r5 = toFhirR5Dosages(details);
    expect(r5.map(dose => dose.sequence)).toEqual([1, 2, 3]);
    const first = nextDueDoses(result, {
      from: "2026-10-19T08:00:00+07:00",
      orderedAt: "2026-10-19T08:00:00+07:00",
      timeZone: "Asia/Bangkok",
      limit: 1
    });
    expect(first).toEqual(["2026-10-19T08:00:00+07:00"]);
    expect(nextDueDoses(details, {
      from: "2026-10-26T08:00:00+07:00",
      orderedAt: "2026-10-19T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 1
    })).toEqual(["2026-10-26T08:00:00+07:00"]);
    expect(nextDueDoses(r5, {
      from: "2026-11-02T08:00:00+07:00",
      orderedAt: "2026-10-19T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 1
    })).toEqual(["2026-11-02T08:00:00+07:00"]);
    expect(nextDueDoses(r5, {
      from: "2026-10-19T08:00:00+07:00",
      timeZone: "Asia/Bangkok",
      limit: 2
    })).toEqual([
      "2026-10-19T08:00:00+07:00",
      "2026-10-19T10:00:00+07:00"
    ]);
  });

  it("keeps the sync and async constrained parses equivalent", async () => {
    const input = "1 tab daily except Sundays";
    const sync = parseSig(input);
    const asyncResult = await parseSigAsync(input);
    expect(asyncResult.items[0].fhir.timing).toEqual(sync.items[0].fhir.timing);
    expect(asyncResult.items[0].meta.leftoverText).toEqual(sync.items[0].meta.leftoverText);
  });

  it("retains separate ingredients rather than adding combination product strengths", () => {
    expect(parseStrengthComponents("875 mg + 125 mg")).toEqual([
      { strengthQuantity: { value: 875, unit: "mg" } },
      { strengthQuantity: { value: 125, unit: "mg" } }
    ]);
    expect(parseStrengthComponents("400 mg/5mL + 80 mg/5mL")).toEqual([
      { strengthRatio: { numerator: { value: 400, unit: "mg" }, denominator: { value: 5, unit: "mL" } } },
      { strengthRatio: { numerator: { value: 80, unit: "mg" }, denominator: { value: 5, unit: "mL" } } }
    ]);
    expect(parseStrengthComponents("875 mg + unknown")).toBeNull();
  });

  it.each([
    ["1 tab daily except Mondays and Wednesdays", ["tue", "thu", "fri", "sat", "sun"]],
    ["กินยา 1 เม็ด ทุกวันยกเว้นวันจันทร์และวันพุธ", ["tue", "thu", "fri", "sat", "sun"]],
    ["1 tab daily except Saturday, Sunday and Monday", ["tue", "wed", "thu", "fri"]]
  ] as const)("supports coordinated weekday omissions without dropping the recurrence: %s", (text, days) => {
    const result = parseSig(text);
    expect(result.items).toHaveLength(1);
    expect(result.fhir.timing?.repeat?.dayOfWeek).toEqual(days);
    expect(result.meta.leftoverText).toBeUndefined();
    expect(result.warnings).toEqual([]);
  });

  it.each([
    ["1 tab daily except 20/10/2026 and 22/10/2026", ["2026-10-20", "2026-10-22"]],
    ["กินยา 1 เม็ด ทุกวันยกเว้น 20/10/2569 และ 22/10/2569", ["2026-10-20", "2026-10-22"]],
    ["1 tab daily except Mondays, 20/10/2026 and 22/10/2026", ["2026-10-20", "2026-10-22"]]
  ] as const)("handles multiple explicit omission dates without turning them into doses: %s", (text, dates) => {
    const result = parseSig(text, { locale: /[ก-๙]/u.test(text) ? "th" : "en" });
    expect(result.items).toHaveLength(1);
    expect(getDosageExcludedDates(result.fhir)).toEqual(dates);
    expect(result.fhir.timing?.event).toBeUndefined();
    expect(result.fhir.timing?.repeat?.frequency).toBe(1);
    expect(result.meta.leftoverText).toBeUndefined();
    const original = toFhirR5Dosages(result.dosageDetails!);
    expect(getDosageExcludedDates(original[0])).toEqual(dates);
  });

  it("retains original weekday exceptions in explicit R5 source replay", () => {
    const original = "1 tab daily except Mondays and Wednesdays";
    const parsed = parseSig(original);
    expect(formatSig(parsed.fhir, "short", { realizationMode: "roundtrip" })).toBe(original);
  });

  it("schedules the understood cadence while retaining an unknown exclusion", () => {
    const parsed = parseSig("1 tab daily except public holidays");
    expect(parsed.fhir.text).toBe(parsed.input);
    expect(formatSig(parsed.fhir)).toContain("1 tab");
    expect(parsed.meta.leftoverText).toContain("except public holidays");
    expect(nextDueDoses(parsed, {
      from: "2026-10-19T08:00:00+07:00",
      orderedAt: "2026-10-19T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 3
    })).toEqual([
      "2026-10-19T09:00:00+07:00",
      "2026-10-20T09:00:00+07:00",
      "2026-10-21T09:00:00+07:00"
    ]);
  });

  it("omits explicit dates from emitted administrations but retains ordinary days", () => {
    const result = parseSig("1 tab daily except 20/10/2026 and 22/10/2026");
    expect(nextDueDoses(result.dosageDetails!, {
      from: "2026-10-19T08:00:00+07:00",
      orderedAt: "2026-10-19T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 3
    })).toEqual([
      "2026-10-19T09:00:00+07:00",
      "2026-10-21T09:00:00+07:00",
      "2026-10-23T09:00:00+07:00"
    ]);
  });

  it("evaluates only-if and unless conditions per occurrence instead of discarding them", () => {
    const options = {
      from: "2026-10-19T08:00:00+07:00",
      orderedAt: "2026-10-19T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 2
    };
    const bp = parseSig("take 1 tab BID only if BP >160, otherwise hold");
    expect(nextDueDoses(bp.dosageDetails!, options)).toEqual([
      "2026-10-19T08:00:00+07:00", "2026-10-19T20:00:00+07:00"
    ]);
    expect(nextDueDoses(bp.dosageDetails!, {
      ...options, evaluateCondition: expr => evaluateMedicationCondition(expr, { bp: 160 })
    })).toEqual([]);
    expect(nextDueDoses(bp.dosageDetails!, {
      ...options, evaluateCondition: expr => evaluateMedicationCondition(expr, { bp: 170 })
    })).toEqual(["2026-10-19T08:00:00+07:00", "2026-10-19T20:00:00+07:00"]);
    const dizzy = parseSig("take 1 tab BID unless dizzy or nauseated");
    expect(dizzy.dosageDetails!.step[0].component[0].condition).toHaveLength(1);
    expect(nextDueDoses(dizzy.dosageDetails!, {
      ...options, evaluateCondition: expr =>
        evaluateMedicationCondition(expr, { dizzy: false, nauseated: false })
    })).toHaveLength(2);
    expect(nextDueDoses(dizzy.dosageDetails!, {
      ...options, evaluateCondition: expr =>
        evaluateMedicationCondition(expr, { dizzy: true, nauseated: false })
    })).toEqual([]);
  });

  it.each(["or unless", "or"])("preserves explicit exception-head scope across %s measurement daughters", connector => {
    const source = `Take 1 tablet unless systolic BP is below 100 ${connector} pulse is below 60`;
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    const repeated = connector === "or unless";
    // Independent truth table: repeated heads mean (NOT low BP) OR (NOT low pulse);
    // a single head means NOT (low BP OR low pulse). Unknown comparisons remain unknown
    // unless the known daughter already determines that Boolean expression.
    const cases = [
      { values: { "systolic bp": 110, pulse: 55 }, repeated: true, single: false },
      { values: { "systolic bp": 90, pulse: 70 }, repeated: true, single: false },
      { values: { "systolic bp": 110, pulse: 70 }, repeated: true, single: true },
      { values: { "systolic bp": 90, pulse: 55 }, repeated: false, single: false },
      { values: { "systolic bp": 110 }, repeated: true, single: undefined },
      { values: { "systolic bp": 90 }, repeated: undefined, single: false }
    ];
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const condition = members[0].predicate;
      expect(condition).toMatchObject(repeated ? { kind: "any", conditions: [
        { kind: "not", condition: { kind: "measurement", name: "sbp", operation: "lt", value: 100 } },
        { kind: "not", condition: { kind: "measurement", name: "pulse", operation: "lt", value: 60 } }
      ] } : { kind: "not", condition: { kind: "any", conditions: [
        { kind: "measurement", name: "sbp", operation: "lt", value: 100 },
        { kind: "measurement", name: "pulse", operation: "lt", value: 60 }
      ] } });
      for (const row of cases)
        expect(evaluateMedicationCondition(condition!, row.values)).toBe(repeated ? row.repeated : row.single);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps complex AND conditions together, not as R6 OR alternatives", () => {
    const result = parseSig("take 1 tab BID only if BP >160 and HR >=60");
    const condition = getDosageCondition(result.fhir);
    expect(condition).toMatchObject({
      kind: "all", conditions: [
        { kind: "measurement", name: "bp", operation: "gt", value: 160 },
        { kind: "measurement", name: "hr", operation: "ge", value: 60 }
      ]
    });
    expect(result.dosageDetails?.step[0].component[0].condition).toHaveLength(1);
    expect(getDosageCondition(toFhirR5Dosages(result.dosageDetails!)[0])).toEqual(condition);
  });

  it("round trips and schedules retained R6 repeat-cycle metadata", () => {
    const course = parseSig("1 tab daily").dosageDetails!;
    const enriched = { ...course, repeatCycle: { value: 28, unit: "d", system: "http://unitsofmeasure.org", code: "d" } };
    const flattened = toFhirR5Dosages(enriched);
    expect(toDosageDetails(flattened)).toEqual(enriched);
    expect(nextDueDoses(flattened, {
      from: "2026-10-19T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 2
    })).toEqual([
      "2026-10-19T09:00:00+07:00",
      "2026-10-20T09:00:00+07:00"
    ]);
  });
});

describe("typed medication-guard polarity and measurement-head ellipsis", () => {
  it.each([
    "Take 1 tablet if BG above 180; otherwise skip",
    "Take 1 tablet if BG above 180, otherwise hold",
    "Take 1 tablet if BG above 180"
  ])("keeps a positive administration guard affirmative: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity)
      .toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.asNeeded).not.toBe(true);
    expect(getDosageCondition(parsed.fhir)).toMatchObject({
      kind: "measurement", name: "bg", operation: "gt", value: 180
    });
    expect(getDosageCondition(toFhirR5Dosages(toDosageDetails([parsed.fhir]))[0]))
      .toEqual(getDosageCondition(parsed.fhir));
  });

  it.each([
    ["Take one tablet only if SBP above 100 and below 160", "sbp", "gt", 100, "lt", 160],
    ["Take 1 tablet if glucose at least 70 and less than 180", "glucose", "ge", 70, "lt", 180]
  ] as const)("shares a typed measurement head across a conditional conjunction: %s",
    (source, name, firstOperation, firstValue, secondOperation, secondValue) => {
      const parsed = parseSig(source);
      expect(getDosageCondition(parsed.fhir)).toMatchObject({
        kind: "all",
        conditions: [
          { kind: "measurement", name, operation: firstOperation, value: firstValue },
          { kind: "measurement", name, operation: secondOperation, value: secondValue }
        ]
      });
      expect(parsed.fhir.asNeeded).not.toBe(true);
    }
  );

  it.each([
    "Take 2 tablets daily if weight above 70kg; otherwise 1 tablet daily",
    "Take 2 tablets daily if weight above 70kg, otherwise take 1 tablet daily"
  ])("keeps a numeric IF guard typed when an explicit alternate dose follows: %s", source => {
    const guard = parseMedicationGuard(source);
    expect(guard?.otherwiseHold).toBe(false);
    expect(guard?.alternative).toBeDefined();
    expect(source.slice(guard!.alternative!.start, guard!.alternative!.end))
      .toMatch(/otherwise|else/iu);
    expect(guard?.condition).toMatchObject({
      kind: "measurement", name: "weight", operation: "gt", value: 70, unit: "kg"
    });
    const parsed = parseSig(source);
    expect(parsed.items.some(item => item.fhir.asNeeded === true)).toBe(false);
    expect(parsed.items.some(item =>
      getDosageCondition(item.fhir)?.kind === "measurement"
    )).toBe(true);
  });

  it.each([
    "Take 1 tab if BG > 180; otherwise hold the dose",
    "Take 1 tab if BG > 180, otherwise skip the dose"
  ])("keeps an object-bearing alternate withholding branch out of the positive IF guard: %s", source => {
    const guard = parseMedicationGuard(source);
    expect(guard?.alternative).toBeDefined();
    expect(source.slice(guard!.alternative!.start, guard!.alternative!.end))
      .toMatch(/otherwise|else/iu);
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity)
      .toMatchObject({ value: 1, unit: "tab" });
    expect(getDosageCondition(parsed.fhir)).toMatchObject({
      kind: "measurement", name: "bg", operation: "gt", value: 180
    });
    expect(getDosageCondition(toFhirR5Dosages(toDosageDetails([parsed.fhir]))[0]))
      .toEqual(getDosageCondition(parsed.fhir));
  });

  it("keeps a direct object-bearing HOLD conditional inverse", () => {
    const parsed = parseSig("Take 1 tab daily; hold the dose if BG < 70");
    expect(getDosageCondition(parsed.fhir)).toMatchObject({
      kind: "not",
      condition: { kind: "measurement", name: "bg", operation: "lt", value: 70 }
    });
  });
});

describe("real-world Thai clinical meaning stays independent across source, canonical, R5 and R6", () => {
  type ProjectedClinicalRow = {
    doseAndRate?: Array<{ doseQuantity?: { value?: number; unit?: string } }>;
    timing?: { repeat?: {
      count?: number;
      frequency?: number;
      period?: number;
      periodUnit?: string;
      offset?: number;
      when?: string[];
      boundsDuration?: { value?: number; code?: string; unit?: string };
    } };
    route?: { text?: string };
    method?: { text?: string };
    site?: unknown;
    sequence?: number;
  };

  const dose = (row: ProjectedClinicalRow) => row.doseAndRate?.[0]?.doseQuantity;
  const repeat = (row: ProjectedClinicalRow) => row.timing?.repeat;
  const site = (row: ProjectedClinicalRow) => {
    const value = row.site as { text?: string; concept?: { text?: string } } | undefined;
    return value?.concept?.text ?? value?.text;
  };
  const r6Rows = (parsed: ReturnType<typeof parseSig>) =>
    parsed.fhirNext.step.flatMap(step => step.component);
  const projections = (parsed: ReturnType<typeof parseSig>) => [
    parsed.items.map(item => item.fhir),
    toFhirR5Dosages(parsed.fhirNext),
    r6Rows(parsed)
  ] as const;
  const expectSourceBacked = (source: string, parsed: ReturnType<typeof parseSig>) => {
    expect(parsed.input).toBe(source);
    expect(parsed.items.length).toBeGreaterThan(0);
    for (const item of parsed.items) {
      const clause = item.meta.canonical.clauses[0];
      expect(clause?.rawText).toBeTruthy();
      expect(source).toContain(clause!.rawText);
      expect(clause?.raw.text).toBe(clause?.rawText);
    }
    expect(formatSig(parsed.fhirNext, "long")).toBeTruthy();
    expect(formatSig(parsed.fhirNext, "long", { locale: "th" })).toBeTruthy();
  };

  it.each([
    ["รับประทาน ครึ่งเม็ดตอนเช้า และ 1 เม็ดตอนเย็น", "EVE", "by mouth"],
    ["รับประทาน 1/2 เม็ดตอนเช้า และ 1 เม็ดตอนเย็น", "EVE", "by mouth"],
    ["กินครึ่งเม็ดเช้าและหนึ่งเม็ดเย็น", "EVE", "by mouth"],
    ["กินครึ่งเม็ดเช้า 1 เม็ดเย็น", "EVE", "by mouth"],
    ["กินยา ครึ่งเม็ด ตอนเช้า และหนึ่งเม็ดตอนเย็น", "EVE", "by mouth"],
    ["take half a tablet in the morning and 1 tablet at night", "NIGHT", "by mouth"],
    ["รับประทาน 0.5 เม็ดเช้า 1 เม็ดเย็น", "EVE", "by mouth"],
    ["ครึ่งเม็ดตอนเช้า 1 เม็ดตอนเย็น", "EVE", undefined],
    ["กินยา 1/2 เม็ดเช้า และ 1 เม็ดเย็น", "EVE", "by mouth"]
  ] as const)("keeps half a tablet in the morning distinct from one tablet later: %s",
    (source, later, expectedRoute) => {
      const parsed = parseSig(source);
      expectSourceBacked(source, parsed);
      expect(parsed.items).toHaveLength(2);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.dose))
        .toEqual([{ value: 0.5, unit: "tab" }, { value: 1, unit: "tab" }]);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.schedule?.when))
        .toEqual([["MORN"], [later]]);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.route?.text))
        .toEqual([expectedRoute, expectedRoute]);
      for (const rows of projections(parsed)) {
        expect(rows).toHaveLength(2);
        expect(rows.map(row => dose(row))).toMatchObject([
          { value: 0.5, unit: "tab" }, { value: 1, unit: "tab" }
        ]);
        expect(rows.map(row => repeat(row)?.when)).toEqual([["MORN"], [later]]);
        expect(rows.map(row => row.route?.text)).toEqual([expectedRoute, expectedRoute]);
      }
      const strict = toFhirR5Dosages(parsed.fhirNext);
      expect(formatSig(strict, "long")).toMatch(/0\.5[\s\S]*1 tablet/iu);
      expect(formatSig(strict, "long", { locale: "th" }))
        .toMatch(/0\.5[\s\S]*1 เม็ด/u);
    }
  );

  it.each([
    ["หยอดตาทั้งสองข้างครั้งละ 1 หยด วันละสองครั้ง", 2],
    ["หยอดตาทั้งสองข้างครั้งละ 1 หยด วันละ 2 ครั้ง", 2],
    ["หยอดตาทั้งสองข้างครั้งละ 1 หยด วันละ ๒ ครั้ง", 2],
    ["หยอดตาทั้งสองข้าง 1 หยด วันละสองครั้ง", 2],
    ["หยอดตาทั้งสองข้าง 1 หยด วันละ 2 ครั้ง", 2],
    ["หยอดตาทั้งสองข้าง 1 หยด วันละ สอง ครั้ง", 2],
    ["หยอดตาทั้งสองข้าง 1 หยด สองครั้งต่อวัน", 2],
    ["หยอดตาทั้งสองข้าง 1 หยด วันละสามครั้ง", 3],
    ["หยอดตาทั้งสองข้าง 1 หยด วันละ 3 ครั้ง", 3],
    ["หยอดตาทั้งสองข้าง 1 หยด วันละ ๓ ครั้ง", 3],
    ["หยอดตาทั้งสองข้างครั้งละ ๑ หยด วันละ ๓ ครั้ง", 3],
    ["1 drop OU BID", 2]
  ] as const)("uses the supplied Thai numeral as the bilateral-eye daily frequency: %s",
    (source, frequency) => {
      const parsed = parseSig(source);
      expectSourceBacked(source, parsed);
      expect(parsed.items).toHaveLength(1);
      const clause = parsed.items[0].meta.canonical.clauses[0];
      expect(clause?.dose).toEqual({ value: 1, unit: "drop" });
      expect(clause?.site).toMatchObject({
        text: "both eyes", coding: { code: "40638003" }
      });
      expect(clause?.schedule).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(clause?.schedule?.count).toBeUndefined();
      for (const rows of projections(parsed)) {
        expect(rows).toHaveLength(1);
        expect(dose(rows[0])).toMatchObject({ value: 1, unit: "drop" });
        expect(site(rows[0])).toBe("both eyes");
        expect(rows[0].route?.text).toBe("ophthalmic");
        expect(repeat(rows[0])).toMatchObject({ frequency, period: 1, periodUnit: "d" });
        expect(repeat(rows[0])?.count).toBeUndefined();
      }
      const strict = toFhirR5Dosages(parsed.fhirNext);
      expect(formatSig(strict, "long")).toContain("each eye");
      expect(formatSig(strict, "long", { locale: "th" })).toContain("ตาข้างละ");
    }
  );

  it.each([
    ["กินยา 1 เม็ด เช้าเย็นหลังอาหาร 7 วัน", ["PCM", "PCV"]],
    ["กินยา 1 เม็ด เช้า เย็น หลังอาหาร 7 วัน", ["PCM", "PCV"]],
    ["กินยา 1 เม็ด เช้าและเย็นหลังอาหาร 7 วัน", ["PCM", "PCV"]],
    ["กินยา 1 เม็ด วันละ 2 ครั้ง หลังอาหาร 7 วัน", ["PC"]],
    ["รับประทาน 1 เม็ด วันละ 2 ครั้ง หลังอาหาร 7 วัน", ["PC"]],
    ["กินยา 1 เม็ด หลังอาหารเช้าและเย็น 7 วัน", ["PCM", "PCV"]],
    ["กินยา 1 เม็ด เช้าเย็นหลังอาหาร นาน 7 วัน", ["PCM", "PCV"]],
    ["กินยา 1 เม็ด เช้าเย็นหลังอาหาร เป็นเวลา 7 วัน", ["PCM", "PCV"]],
    ["กินยา 1 เม็ด วันละสองครั้ง หลังอาหาร 7 วัน", ["PC"]],
    ["1 tab po BID pc x 7d", ["PC"]]
  ] as const)("keeps seven days as the course and meal relation as two daily opportunities: %s",
    (source, expectedWhen) => {
      const parsed = parseSig(source);
      expectSourceBacked(source, parsed);
      expect(parsed.items).toHaveLength(1);
      const clause = parsed.items[0].meta.canonical.clauses[0];
      expect(clause?.dose).toEqual({ value: 1, unit: "tab" });
      expect(clause?.route?.text).toBe("by mouth");
      expect(clause?.schedule).toMatchObject({
        duration: 7, durationUnit: "d", when: expectedWhen
      });
      expect(clause?.schedule?.offset).toBeUndefined();
      expect(clause?.schedule?.count).toBeUndefined();
      if (expectedWhen.length === 1) {
        expect(clause?.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      } else if (clause?.schedule?.frequency !== undefined) {
        expect(clause.schedule.frequency).toBe(2);
      }
      for (const rows of projections(parsed)) {
        expect(rows).toHaveLength(1);
        expect(dose(rows[0])).toMatchObject({ value: 1, unit: "tab" });
        expect(rows[0].route?.text).toBe("by mouth");
        expect(repeat(rows[0])?.when).toEqual(expectedWhen);
        expect(repeat(rows[0])?.offset).toBeUndefined();
        expect(repeat(rows[0])?.count).toBeUndefined();
        expect(repeat(rows[0])?.boundsDuration).toMatchObject({ value: 7, code: "d" });
        if (expectedWhen.length === 1) expect(repeat(rows[0])?.frequency).toBe(2);
      }
      const strict = toFhirR5Dosages(parsed.fhirNext);
      expect(formatSig(strict, "long")).toMatch(/after (?:breakfast|meals)/iu);
      expect(formatSig(strict, "long", { locale: "th" })).toContain("หลังอาหาร");
    }
  );

  it.each([
    ["หยอดตาขวา 1 หยดวันละ 4 ครั้ง 7 วัน ตาซ้าย 1 หยดวันละ 2 ครั้ง", true],
    ["หยอดตาขวา 1 หยดวันละ 4 ครั้ง 7 วัน; ตาซ้าย 1 หยดวันละ 2 ครั้ง", true],
    ["หยอดตาขวา 1 หยดวันละ 4 ครั้ง 7 วัน. ตาซ้าย 1 หยดวันละ 2 ครั้ง", true],
    ["หยอดตาขวา 1 หยดวันละ 4 ครั้ง 7 วัน และหยอดตาซ้าย 1 หยดวันละ 2 ครั้ง", true],
    ["หยอดตาขวา 1 หยดวันละ 4 ครั้ง, ตาซ้าย 1 หยดวันละ 2 ครั้ง", false],
    ["หยอดตาขวา 1 หยด วันละ 4 ครั้ง ตาซ้าย 1 หยด วันละ 2 ครั้ง", false],
    ["หยอดตาขวา 1 หยด วันละ 4 ครั้ง 7 วัน; ตาซ้าย 1 หยด วันละ 2 ครั้ง", true],
    ["OD 1 drop QID for 7 days; OS 1 drop BID", true],
    ["Right eye 1 drop QID for 7 days left eye 1 drop BID", true],
    ["OD 1 drop QID x7d OS 1 drop BID", true]
  ] as const)("does not merge independently dosed right- and left-eye instructions: %s",
    (source, rightHasCourse) => {
      const parsed = parseSig(source);
      expectSourceBacked(source, parsed);
      expect(parsed.items).toHaveLength(2);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.site?.text))
        .toEqual(["right eye", "left eye"]);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.dose))
        .toEqual([{ value: 1, unit: "drop" }, { value: 1, unit: "drop" }]);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.schedule?.frequency))
        .toEqual([4, 2]);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.route?.text))
        .toEqual(["ophthalmic", "ophthalmic"]);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.schedule?.count))
        .toEqual([undefined, undefined]);
      expect(parsed.items[0].meta.canonical.clauses[0]?.schedule?.duration)
        .toBe(rightHasCourse ? 7 : undefined);
      expect(parsed.items[1].meta.canonical.clauses[0]?.schedule?.duration).toBeUndefined();
      for (const rows of projections(parsed)) {
        expect(rows).toHaveLength(2);
        const right = rows.find(row => site(row) === "right eye");
        const left = rows.find(row => site(row) === "left eye");
        expect(right).toBeDefined();
        expect(left).toBeDefined();
        expect(dose(right!)).toMatchObject({ value: 1, unit: "drop" });
        expect(dose(left!)).toMatchObject({ value: 1, unit: "drop" });
        expect(repeat(right!)).toMatchObject({ frequency: 4, period: 1, periodUnit: "d" });
        expect(repeat(left!)).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(repeat(right!)?.count).toBeUndefined();
        expect(repeat(left!)?.count).toBeUndefined();
        expect(repeat(right!)?.boundsDuration?.value).toBe(rightHasCourse ? 7 : undefined);
        expect(repeat(left!)?.boundsDuration).toBeUndefined();
        expect([right!.route?.text, left!.route?.text]).toEqual(["ophthalmic", "ophthalmic"]);
      }
      const strict = toFhirR5Dosages(parsed.fhirNext);
      const defaultDisplay = formatSig(strict, "long");
      expect(defaultDisplay).toContain("right eye");
      expect(defaultDisplay).toContain("left eye");
      const thaiDisplay = formatSig(strict, "long", { locale: "th" });
      expect(thaiDisplay).toContain("ตาขวา");
      expect(thaiDisplay).toContain("ตาซ้าย");
    }
  );

  it("keeps a compact period between complete OD and OS doses without splitting the decimal", () => {
    const source = "OD 0.5 drop BID.OS 1 drop QID";
    const parsed = parseSig(source);
    expectSourceBacked(source, parsed);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.dose))
      .toEqual([{ value: 0.5, unit: "drop" }, { value: 1, unit: "drop" }]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.site?.text))
      .toEqual(["right eye", "left eye"]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.schedule?.frequency))
      .toEqual([2, 4]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.route?.text))
      .toEqual(["ophthalmic", "ophthalmic"]);
    for (const rows of projections(parsed)) {
      expect(rows).toHaveLength(2);
      expect(rows.map(row => dose(row))).toMatchObject([
        { value: 0.5, unit: "drop" }, { value: 1, unit: "drop" }
      ]);
      expect(rows.map(row => site(row))).toEqual(["right eye", "left eye"]);
      expect(rows.map(row => repeat(row)?.frequency)).toEqual([2, 4]);
      expect(rows.map(row => repeat(row)?.count)).toEqual([undefined, undefined]);
      expect(rows.map(row => row.route?.text)).toEqual(["ophthalmic", "ophthalmic"]);
    }
    const strict = toFhirR5Dosages(parsed.fhirNext);
    expect(formatSig(strict, "long")).toMatch(/right eye[\s\S]*left eye/iu);
    expect(formatSig(strict, "long", { locale: "th" })).toMatch(/ตาขวา[\s\S]*ตาซ้าย/u);
  });

  it.each([
    ["หยอดตาขวา 1 หยด ทุก 2 ชั่วโมง 7 วัน แล้วลดเหลือวันละ 4 ครั้ง อีก 7 วัน", true],
    ["หยอดตาขวา 1 หยดทุก 2 ชั่วโมง 7 วัน แล้วลดเหลือวันละ 4 ครั้ง", false],
    ["หยอดตาขวา 1 หยดทุก 2 ชั่วโมง 7 วัน แล้วลดเหลือวันละ 4 ครั้ง อีก 7 วัน", true],
    ["หยอดตาขวา 1 หยด ทุก 2 ชั่วโมง 7 วัน แล้วลดเหลือวันละ 4 ครั้ง 7 วัน", true],
    ["หยอดตาขวา 1 หยดทุก 2 ชั่วโมง 7 วัน แล้วลดเหลือวันละ 4 ครั้งเป็นเวลา 7 วัน", true],
    ["OD 1 drop q2h x 7d then QID x7d", true],
    ["หยอดตาขวา 1 หยด ทุก 2 ชั่วโมง 7 วัน แล้ววันละ 4 ครั้ง อีก 7 วัน", true],
    ["หยอดตาขวา 1 หยด ทุก 2 ชั่วโมงเป็นเวลา 7 วัน แล้วลดเหลือวันละ 4 ครั้งอีก 7 วัน", true]
  ] as const)("keeps the q2h course and later QID course as two right-eye phases: %s",
    (source, secondHasCourse) => {
      const parsed = parseSig(source);
      expectSourceBacked(source, parsed);
      expect(parsed.items).toHaveLength(2);
      expect(parsed.fhirNext.step).toHaveLength(2);
      const doses = parsed.items.map(item => item.meta.canonical.clauses[0]?.dose);
      const text = source.indexOf("1 drop") >= 0 ? "1 drop" : "1 หยด";
      const start = source.indexOf(text);
      expect(start).toBeGreaterThanOrEqual(0);
      const expectedDrop = { value: 1, unit: "drop", evidence: [{ lexicalCategory: "dose",
        rule: "hpsg.lex.dose.numeric", spans: [{ start, end: start + text.length, text }] }] };
      expect(doses).toEqual([expectedDrop, expectedDrop]);
      expect(doses[0]?.evidence).not.toBe(doses[1]?.evidence);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.site?.text))
        .toEqual(["right eye", "right eye"]);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.route?.text))
        .toEqual(["ophthalmic", "ophthalmic"]);
      const canonicalSchedules = parsed.items.map(item => item.meta.canonical.clauses[0]?.schedule);
      expect(canonicalSchedules[0]).toMatchObject({
        period: 2, periodUnit: "h", duration: 7, durationUnit: "d"
      });
      expect(canonicalSchedules[0]?.count).toBeUndefined();
      expect(canonicalSchedules[1]).toMatchObject({ frequency: 4, period: 1, periodUnit: "d" });
      expect(canonicalSchedules[1]?.count).toBeUndefined();
      expect(canonicalSchedules[1]?.duration).toBe(secondHasCourse ? 7 : undefined);
      for (const rows of projections(parsed)) {
        expect(rows).toHaveLength(2);
        expect(rows.map(row => dose(row))).toMatchObject([
          { value: 1, unit: "drop" }, { value: 1, unit: "drop" }
        ]);
        expect(rows.map(row => site(row))).toEqual(["right eye", "right eye"]);
        expect(rows.map(row => row.route?.text)).toEqual(["ophthalmic", "ophthalmic"]);
        expect(repeat(rows[0])).toMatchObject({
          period: 2, periodUnit: "h", boundsDuration: { value: 7, code: "d" }
        });
        expect(repeat(rows[0])?.count).toBeUndefined();
        expect(repeat(rows[1])).toMatchObject({ frequency: 4, period: 1, periodUnit: "d" });
        expect(repeat(rows[1])?.count).toBeUndefined();
        expect(repeat(rows[1])?.boundsDuration?.value).toBe(secondHasCourse ? 7 : undefined);
      }
      expect(toFhirR5Dosages(parsed.fhirNext).map(row => row.sequence)).toEqual([1, 2]);
      const strict = toFhirR5Dosages(parsed.fhirNext);
      expect(formatSig(strict, "long")).toMatch(/every 2 hours[\s\S]*four times daily/iu);
      expect(formatSig(strict, "long", { locale: "th" }))
        .toMatch(/ทุก 2 ชั่วโมง[\s\S]*วันละ 4 ครั้ง/u);
    }
  );

  it.each([
    "ทาที่ผื่นวันละ 2 ครั้ง 7 วัน แล้วลดเหลือวันละครั้งอีก 7 วัน",
    "ทาที่ผื่นวันละ 2 ครั้ง 7 วัน แล้วลดเหลือวันละครั้ง อีก 7 วัน",
    "ทาที่ผื่นวันละ 2 ครั้ง 7 วัน แล้วลดเหลือวันละ 1 ครั้ง อีก 7 วัน",
    "ทาที่ผื่นวันละ 2 ครั้งเป็นเวลา 7 วัน แล้วลดเหลือวันละครั้ง อีก 7 วัน",
    "ทาครีมที่ผื่นวันละ 2 ครั้ง 7 วัน แล้ววันละ 1 ครั้งอีก 7 วัน",
    "apply to rash BID for 7 days then QD for 7 days",
    "ทาบริเวณผื่น วันละ 2 ครั้ง นาน 7 วัน จากนั้น วันละ 1 ครั้ง อีก 7 วัน"
  ])("keeps topical BID then QD as two seven-day rash phases: %s", source => {
    const parsed = parseSig(source);
    expectSourceBacked(source, parsed);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.fhirNext.step).toHaveLength(2);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.site?.text))
      .toEqual(["rash", "rash"]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.route?.text))
      .toEqual(["topical", "topical"]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.schedule)).toEqual([
      expect.objectContaining({ frequency: 2, period: 1, periodUnit: "d", duration: 7, durationUnit: "d" }),
      expect.objectContaining({ frequency: 1, period: 1, periodUnit: "d", duration: 7, durationUnit: "d" })
    ]);
    for (const rows of projections(parsed)) {
      expect(rows).toHaveLength(2);
      expect(rows.map(row => site(row))).toEqual(["rash", "rash"]);
      expect(rows.map(row => row.route?.text)).toEqual(["topical", "topical"]);
      expect(rows.map(row => repeat(row)?.frequency)).toEqual([2, 1]);
      expect(rows.map(row => repeat(row)?.boundsDuration?.value)).toEqual([7, 7]);
      expect(rows.map(row => repeat(row)?.count)).toEqual([undefined, undefined]);
    }
    expect(toFhirR5Dosages(parsed.fhirNext).map(row => row.sequence)).toEqual([1, 2]);
    const strict = toFhirR5Dosages(parsed.fhirNext);
    expect(formatSig(strict, "long")).toMatch(/twice daily[\s\S]*once daily/iu);
    expect(formatSig(strict, "long", { locale: "th" }))
      .toMatch(/วันละ 2 ครั้ง[\s\S]*วันละ(?: 1)?ครั้ง/u);
  });

  it("keeps a new measured amount local to its phase and inheritable only afterward", () => {
    const source = "Apply to rash BID for 7 days then 2 mL QD for 7 days then QOD for 4 days";
    const parsed = parseSig(source);
    expectSourceBacked(source, parsed);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.dose?.value)).toEqual([undefined, 2, 2]);
    const serialized = JSON.parse(JSON.stringify(parsed.fhirNext)) as typeof parsed.fhirNext;
    for (const rows of [parsed.items.map(item => JSON.parse(JSON.stringify(item.fhir)) as FhirDosage),
      toFhirR5Dosages(serialized)]) {
      expect(rows.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([undefined, 2, 2]);
      expect(rows.map(row => row.route?.text)).toEqual(["topical", "topical", "topical"]);
      expect(rows.map(row => repeat(row)?.boundsDuration?.value)).toEqual([7, 7, 4]);
    }
  });

  it.each(["another", "next", "the next"])("retains each fronted phase duration with %s through export", connector => {
    const parsed = parseSig("For 2 days take 1 tablet at 08:00. For " + connector +
      " 2 to 3 days, take 2 tablets at 08:00.");
    expect(parsed.meta.leftoverText).toBeFalsy();
    const from = "2027-01-08T00:00:00Z";
    for (const value of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
      const wire = JSON.parse(JSON.stringify(value));
      const administrations = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(administrations.map(row => row.amounts[0]?.quantity?.value)).toEqual([1, 2]);
      expect(administrations.map(row => row.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["08:00:00"]]);
      expect(administrations[0].schedule?.recurrence?.courseLength?.value).toBe(2);
      const range = administrations[1].schedule?.recurrence?.courseLengthRange;
      expect([range?.low?.value, range?.high?.value]).toEqual([2, 3]);
      expect(nextDueDosesDetailed(wire, { from, orderedAt: from, timeZone: "UTC", limit: 3 })
        .map(dose => [dose.time.slice(0, 16), dose.administration.amounts[0]?.quantity?.value]))
        .toEqual([["2027-01-08T08:00", 1], ["2027-01-09T08:00", 1], ["2027-01-10T08:00", 2]]);
    }
  });

  it("keeps each finite phase of an amount-less topical regimen on the same site", () => {
    const source = "Apply to rash BID for 7 days then QD for 7 days then QOD for 4 days";
    const parsed = parseSig(source);
    expectSourceBacked(source, parsed);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.site?.text))
      .toEqual(["rash", "rash", "rash"]);
    const serialized = JSON.parse(JSON.stringify(parsed.fhirNext)) as typeof parsed.fhirNext;
    expect(serialized.step).toHaveLength(3);
    for (const rows of [JSON.parse(JSON.stringify(parsed.items.map(item => item.fhir))) as FhirDosage[],
      toFhirR5Dosages(serialized)]) {
      expect(rows.map(row => row.sequence)).toEqual([1, 2, 3]);
      expect(rows.map(row => row.route?.text)).toEqual(["topical", "topical", "topical"]);
      expect(rows.map(row => row.doseAndRate)).toEqual([undefined, undefined, undefined]);
      expect(rows.map(row => repeat(row)?.period)).toEqual([1, 1, 2]);
      expect(rows.map(row => repeat(row)?.frequency)).toEqual([2, 1, undefined]);
      expect(rows.map(row => repeat(row)?.boundsDuration?.value)).toEqual([7, 7, 4]);
    }
  });

  it.each([
    ["รับประทาน 1 เม็ดตอนเช้า และ 2 เม็ดตอนเย็น", "tab", "by mouth", "Take"],
    ["ฉีด 5 ยูนิตใต้ผิวหนังก่อนอาหารเช้า และ 8 ยูนิตก่อนอาหารเย็น", "U", "subcutaneous", "Inject"]
  ] as const)("inherits an explicit route across a Thai dose-and-daypart conjunction: %s",
    (source, unit, expectedRoute, expectedMethod) => {
    const parsed = parseSig(source);
    expectSourceBacked(source, parsed);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.dose))
      .toEqual([{ value: unit === "tab" ? 1 : 5, unit }, { value: unit === "tab" ? 2 : 8, unit }]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.schedule?.when))
      .toEqual(unit === "tab" ? [["MORN"], ["EVE"]] : [["ACM"], ["ACV"]]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.route?.text))
      .toEqual([expectedRoute, expectedRoute]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.method?.text))
      .toEqual([expectedMethod, expectedMethod]);
    for (const rows of projections(parsed)) {
      expect(rows.map(row => dose(row)?.value)).toEqual(unit === "tab" ? [1, 2] : [5, 8]);
      expect(rows.map(row => repeat(row)?.when))
        .toEqual(unit === "tab" ? [["MORN"], ["EVE"]] : [["ACM"], ["ACV"]]);
      expect(rows.map(row => row.route?.text)).toEqual([expectedRoute, expectedRoute]);
      expect(rows.map(row => row.method?.text)).toEqual([expectedMethod, expectedMethod]);
    }
  });

  it.each([
    ["ฉีดอินซูลิน 5 ยูนิตก่อนอาหารเช้า และ 8 ยูนิตก่อนอาหารเย็น " +
      "งดอาหารเย็นหากน้ำตาลต่ำกว่า 70", "งดอาหารเย็น"],
    ["ฉีดอินซูลิน 5 ยูนิตก่อนอาหารเช้า และ 8 ยูนิตก่อนอาหารเย็น " +
      "งดอาหารมื้อเย็นหากน้ำตาลต่ำกว่า 70", "งดอาหารมื้อเย็น"],
    ["ฉีดอินซูลิน 5 ยูนิตก่อนอาหารเช้า และ 8 ยูนิตก่อนอาหารเย็น " +
      "งดอาหารหากน้ำตาลต่ำกว่า 70", "งดอาหาร"],
    ["ฉีดอินซูลิน 5 ยูนิตก่อนอาหารเช้า และ 8 ยูนิตก่อนอาหารเย็น " +
      "งดน้ำหากน้ำตาลต่ำกว่า 70", "งดน้ำ"],
    ["Inject 5 units before breakfast and 8 units before dinner; " +
      "avoid dinner if glucose below 70", "avoid dinner"]
  ] as const)("does not turn food or water avoidance into a medication guard: %s",
    (source, avoidanceText) => {
      const parsed = parseSig(source);
      expectSourceBacked(source, parsed);
      expect(parsed.items).toHaveLength(2);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.dose))
        .toEqual([{ value: 5, unit: "U" }, { value: 8, unit: "U" }]);
      expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.schedule?.when))
        .toEqual([["ACM"], ["ACV"]]);
      expect(parsed.items[1].meta.canonical.clauses[0]?.rawText).toContain(avoidanceText);
      expect(parsed.items[1].meta.canonical.clauses[0]?.instructionGraph?.actions)
        .toEqual(expect.arrayContaining([
          expect.objectContaining({
            predicate: expect.objectContaining({ semanticClass: "avoidance" })
          })
        ]));
      for (const rows of projections(parsed)) {
        expect(rows).toHaveLength(2);
        expect(rows.map(row => dose(row)?.value)).toEqual([5, 8]);
        expect(rows.map(row => repeat(row)?.when)).toEqual([["ACM"], ["ACV"]]);
        expect(getDosageCondition(rows[0])).toBeUndefined();
        expect(getDosageCondition(rows[1])).toBeUndefined();
      }
    }
  );

  it("binds a Thai dinner-only withholding condition to the before-dinner dose", () => {
    const source = "ฉีดอินซูลิน 5 ยูนิตก่อนอาหารเช้า และ 8 ยูนิตก่อนอาหารเย็น " +
      "งดมื้อเย็นหากน้ำตาลต่ำกว่า 70";
    const parsed = parseSig(source);
    expectSourceBacked(source, parsed);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.dose))
      .toEqual([{ value: 5, unit: "U" }, { value: 8, unit: "U" }]);
    expect(parsed.items.map(item => item.meta.canonical.clauses[0]?.schedule?.when))
      .toEqual([["ACM"], ["ACV"]]);
    expect(parsed.items[0].meta.canonical.clauses[0]?.clinicalAdjuncts?.condition)
      .toBeUndefined();
    expect(parsed.items[1].meta.canonical.clauses[0]?.clinicalAdjuncts?.condition)
      .toMatchObject({
        kind: "not", condition: {
          kind: "measurement", name: "glucose", operation: "lt", value: 70
        }
      });
    for (const rows of projections(parsed)) {
      expect(rows).toHaveLength(2);
      expect(rows.map(row => dose(row)?.value)).toEqual([5, 8]);
      expect(rows.map(row => repeat(row)?.when)).toEqual([["ACM"], ["ACV"]]);
      expect(getDosageCondition(rows[0])).toBeUndefined();
      expect(getDosageCondition(rows[1])).toMatchObject({
        kind: "not", condition: {
          kind: "measurement", name: "glucose", operation: "lt", value: 70
        }
      });
    }
  });
});

describe("final-cleanup independent clinical oracles", () => {
  it.each([
    {
      source: "ฉีดอินซูลิน 5 ยูนิตใต้ผิวหนังที่หน้าท้องหรือต้นขา " +
        "สลับตำแหน่งทุกครั้ง ห้ามฉีดบริเวณที่ช้ำ",
      site: /abdomen.*thigh/iu,
      prohibition: "ห้ามฉีดบริเวณที่ช้ำ",
      excludedSite: /ช้ำ|bruis/iu,
      rotates: true
    },
    {
      source: "ฉีดอินซูลิน 5 ยูนิตใต้ผิวหนังที่หน้าท้อง ห้ามฉีดบริเวณที่เป็นแผล",
      site: /abdomen/iu,
      prohibition: "ห้ามฉีดบริเวณที่เป็นแผล",
      excludedSite: /แผล|wound/iu,
      rotates: false
    }
  ])("retains the complete negated injection-site exclusion: $prohibition", ({
    source, site, prohibition, excludedSite, rotates
  }) => {
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 5, unit: "U" });
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe("34206005");
    expect(parsed.fhir.site?.text).toMatch(site);
    expect(parsed.meta.canonical.clauses[0]?.rawText).toBe(source);

    const actions = parsed.meta.canonical.clauses.flatMap(clause =>
      clause.instructionGraph?.actions ?? []);
    expect(actions).toContainEqual(expect.objectContaining({
      polarity: AdvicePolarity.Negate,
      sourceText: prohibition,
      predicate: expect.objectContaining({ lemma: "inject" })
    }));
    expect(actions.some(action => action.predicate.lemma === "rotate")).toBe(rotates);
    expect(parsed.fhir.additionalInstruction).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: prohibition })
    ]));

    for (const rendered of [
      parsed.longText,
      formatSig(parsed.fhirNext, "long", { locale: "en" })
    ]) {
      expect(rendered).toMatch(excludedSite);
    }

    const strict = toFhirR5Dosages(parsed.fhirNext);
    expect(strict[0]?.additionalInstruction).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: prohibition })
    ]));
    const loaded = fromFhir(toDosageDetails(strict));
    expect(loaded.fhir[0]?.additionalInstruction).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: prohibition })
    ]));
  });

  it("keeps both sequential infusion amounts and their own administration durations", () => {
    const source = "Infuse 50 mL over 30 min, then 25 mL over 60 min; " +
      "do not combine as one rate.";
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity))
      .toMatchObject([{ value: 50, code: "mL" }, { value: 25, code: "mL" }]);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.rateRatio))
      .toMatchObject([
        { numerator: { value: 50, code: "mL" }, denominator: { value: 30, code: "min" } },
        { numerator: { value: 25, code: "mL" }, denominator: { value: 60, code: "min" } }
      ]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat)).toMatchObject([
      { count: 1, duration: 30, durationUnit: "min" },
      { count: 1, duration: 60, durationUnit: "min" }
    ]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.boundsDuration))
      .toEqual([undefined, undefined]);
    expect(parsed.meta.canonical.clauses.map(clause => clause.schedule)).toMatchObject([
      { count: 1, administrationDuration: 30, administrationDurationUnit: "min" },
      { count: 1, administrationDuration: 60, administrationDurationUnit: "min" }
    ]);
    expect(parsed.meta.canonical.clauses.map(clause => clause.schedule?.duration))
      .toEqual([undefined, undefined]);
    expect(parsed.fhir.additionalInstruction?.some(item =>
      /do not combine as one rate/iu.test(item.text ?? "")
    )).toBe(true);

    const strict = toFhirR5Dosages(parsed.fhirNext);
    const loaded = fromFhir(toDosageDetails(strict));
    for (const rows of [strict, loaded.fhir]) {
      expect(rows.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([50, 25]);
      expect(rows.map(row => row.doseAndRate?.[0]?.rateRatio?.denominator?.value))
        .toEqual([30, 60]);
      expect(rows.map(row => row.timing?.repeat?.duration)).toEqual([30, 60]);
      expect(rows.map(row => row.timing?.repeat?.durationUnit)).toEqual(["min", "min"]);
      expect(rows.map(row => row.timing?.repeat?.boundsDuration)).toEqual([undefined, undefined]);
    }
  });

  it("keeps a course duration distinct from a single infusion duration", () => {
    const infusion = parseSig("Infuse 50 mL over 30 minutes IV").fhir.timing?.repeat;
    expect(infusion).toMatchObject({ count: 1, duration: 30, durationUnit: "min" });
    expect(infusion?.boundsDuration).toBeUndefined();

    const course = parseSig("Take 1 tablet daily for 7 days").fhir.timing?.repeat;
    expect(course).toMatchObject({
      frequency: 1,
      period: 1,
      periodUnit: "d",
      boundsDuration: { value: 7, code: "d" }
    });
    expect(course?.duration).toBeUndefined();
  });

  it("keeps an unknown symptom course as ordered source-backed advice, not an executable end", () => {
    const source = "Take one tablet daily until itching resolves, then stop unless rash returns.";
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      frequency: 1, period: 1, periodUnit: "d"
    });
    expect(parsed.fhir.timing?.repeat?.boundsPeriod?.end).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(parsed.fhir.asNeeded).not.toBe(true);
    expect(getDosageCondition(parsed.fhir)).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0]?.rawText).toBe(source);
    const advice = parsed.fhir.additionalInstruction?.map(item => item.text ?? "") ?? [];
    expect(advice.some(text => /until itching resolves/iu.test(text))).toBe(true);
    expect(advice.some(text => /stop unless rash returns/iu.test(text))).toBe(true);

    const strict = toFhirR5Dosages(parsed.fhirNext);
    const loaded = fromFhir(toDosageDetails(strict));
    for (const rendered of [
      parsed.longText,
      formatSig(parsed.fhirNext, "long", { locale: "en" }),
      loaded.longText
    ]) {
      const normalized = rendered.toLowerCase();
      expect(normalized).toContain("until itching resolves");
      expect(normalized).toContain("stop unless rash returns");
      expect(normalized.indexOf("until itching resolves"))
        .toBeLessThan(normalized.indexOf("stop unless rash returns"));
      expect(normalized.match(/rash returns/gu)).toHaveLength(1);
    }
  });
});

describe("HPSG count cardinal semantics", () => {
  it.each([
    ["left eye", "1290031003"],
    ["right eye", "1290032005"],
    ["both eyes", "40638003"]
  ])("keeps the exact coded %s site before a typed maximum-count constituent", (site, code) => {
    const parsed = parseSig(`instill 1 drop in ${site} at most three times`);
    expect(parsed.fhir.site).toMatchObject({
      text: site,
      coding: [{ system: "http://snomed.info/sct", code }]
    });
    expect(parsed.fhir.timing?.repeat?.count).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?._count?.extension).toContainEqual({
      url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
    });
    expect(parsed.fhir.timing?.repeat).toMatchObject({ countMax: 3 });
    expect(parsed.meta.canonical.clauses[0]?.site?.text).toBe(site);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it.each(["at most", "up to", "max", "maximum"])(
    "preserves the typed %s count cap after a PRN reason without absorbing either constituent",
    lead => {
      const parsed = parseSig(`1 tab q4h prn pain ${lead} three times`);
      expect(parsed.fhir.asNeeded).toBe(true);
      expect(parsed.fhir.asNeededFor?.[0]?.text).toBe("pain");
      expect(parsed.fhir.timing?.repeat?.count).toBeUndefined();
      expect(parsed.fhir.timing?.repeat?._count?.extension).toContainEqual({
        url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
      });
      expect(parsed.fhir.timing?.repeat).toMatchObject({ countMax: 3,
        period: 4,
        periodUnit: "h"
      });
      expect(parsed.meta.leftoverText).toBeUndefined();
    }
  );

  it.each([
    "1 tab q6h for 3 doses",
    "1 tab q6h for three doses",
    "1 tab q6h three doses total",
    "1 tab q6h total three doses"
  ])("preserves an exact total count without depending on numeric token values: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      count: 3,
      period: 6,
      periodUnit: "h"
    });
    expect(parsed.meta.canonical.clauses[0]?.schedule?.count).toBe(3);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("preserves spelled maximum and periodic occurrence caps", () => {
    const total = parseSig("1 tab q6h max three doses");
    expect(total.fhir.timing?.repeat?.count).toBeUndefined();
    expect(total.fhir.timing?.repeat?._count?.extension).toContainEqual({
      url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
    });
    expect(total.fhir.timing?.repeat).toMatchObject({ countMax: 3 });
    expect(total.meta.leftoverText).toBeUndefined();

    const daily = parseSig("1 tab q4h prn pain max three doses daily");
    expect(daily.meta.canonical.clauses[0]?.schedule?.occurrenceCap).toEqual({
      max: 3,
      period: 1,
      periodUnit: "d"
    });
    expect(daily.fhir.timing?.repeat?.countMax).toBeUndefined();
  });

  it.each([
    "1 tab q6h for 3-5 doses",
    "1 tab q6h total 3-5 doses"
  ])("keeps the q6h suggestion and recoverable range instead of inventing an exact count: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.timing?.repeat).toMatchObject({ period: 6, periodUnit: "h" });
    expect(parsed.fhir.timing?.repeat?.count).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?.countMax).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0]?.schedule?.count).toBeUndefined();
    expect(parsed.fhir.text).toContain("3-5 doses");
    expect(parsed.meta.leftoverText).toContain("3-5 doses");
    expect(lintSig(source).issues).toContainEqual(expect.objectContaining({
      message: "Unrecognized text",
      text: expect.stringContaining("3-5 doses")
    }));
    expect(nextDueDoses(parsed, {
      from: "2026-10-22T08:00:00+07:00",
      orderedAt: "2026-10-22T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 3
    })).toEqual([
      "2026-10-22T08:00:00+07:00",
      "2026-10-22T14:00:00+07:00",
      "2026-10-22T20:00:00+07:00"
    ]);
  });

  describe.each(["native", "fresh R5", "fresh R6"] as const)(
    "headed occurrence-count range quantity ownership in %s", representation => {
      it.each([
        ["oral compact", "Take 1 tablet for 2-3 doses as needed for pain", "tab", "Take 1 tablet orally as needed for pain", "2-3 doses"],
        ["oral separated", "Take 1 tablet for 2 to 3 doses as needed for pain", "tab", "Take 1 tablet orally as needed for pain", "2 to 3 doses"],
        ["ocular compact", "Instill 1 drop OD for 2-3 doses as needed for pain", "drop", "Instill 1 drop as needed for pain in the right eye", "2-3 doses"],
        ["ocular low one", "Instill 1 drop OD for 1-3 doses as needed for pain", "drop", "Instill 1 drop as needed for pain in the right eye", "1-3 doses"],
        ["total compact", "Take 1 tablet total 2-3 doses as needed for pain", "tab", "Take 1 tablet orally as needed for pain", "2-3 doses"],
        ["total separated", "Take 1 tablet total 2 to 3 doses as needed for pain", "tab", "Take 1 tablet orally as needed for pain", "2 to 3 doses"],
        ["daily", "Take 1 tablet daily for 2-3 doses", "tab", "Take 1 tablet orally once daily", "2-3 doses"],
        ["q6h", "1 tab q6h for 3-5 doses", "tab", "Use 1 tablet every 6 hours", "3-5 doses"]
      ] as const)("preserves the primary amount and unresolved %s count range", (
        _label, source, unit, activeInstruction, countPhrase
      ) => {
        const parsed = parseBatch(source);
        const input = representation === "native" ? parsed.meta.canonical.course! :
          JSON.parse(JSON.stringify(representation === "fresh R5" ? parsed.fhir : parsed.fhirNext));
        const before = JSON.stringify(input);
        const course: CanonicalCourse = representation === "native" ? input : importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toEqual([
          expect.objectContaining({ quantity: expect.objectContaining({ value: 1, unit }) })
        ]);
        expect(members[0].amounts[0].range).toBeUndefined();
        expect(members[0].schedule?.recurrence?.count).toBeUndefined();
        expect(members[0].schedule?.recurrence?.countMax).toBeUndefined();
        expect(parsed.meta.leftoverText).toContain(countPhrase);
        expect(JSON.stringify(input)).toContain(countPhrase);
        // The whole active instruction must contain only the authored dose;
        // unresolved occurrence-count wording may follow as retained directions.
        const preview = formatSig(input, "long", { locale: "en" });
        expect(preview.split(". ", 1)[0]).toBe(activeInstruction);
        expect(preview).toContain(countPhrase);
        expect(JSON.stringify(input)).toBe(before);
      });

      it.each([
        ["scalar count", "Take 1 tablet for 3 doses as needed for pain", "tab", "tablet", null, 3, undefined],
        ["maximum count", "Take 1 tablet for up to 3 doses as needed for pain", "tab", "tablet", null, undefined, 3],
        ["tablet range", "Take 1-2 tablets as needed for pain", "tab", "tablet", 2, undefined, undefined],
        ["drop range", "Instill 1-2 drops OD as needed for pain", "drop", "drop", 2, undefined, undefined],
        ["dose range", "Take 1-2 doses as needed for pain", "dose", "dose", 2, undefined, undefined]
      ] as const)("preserves the opposing %s semantics", (
        _label, source, unit, noun, high, count, countMax
      ) => {
        const parsed = parseBatch(source);
        const input = representation === "native" ? parsed.meta.canonical.course! :
          JSON.parse(JSON.stringify(representation === "fresh R5" ? parsed.fhir : parsed.fhirNext));
        const before = JSON.stringify(input);
        const course: CanonicalCourse = representation === "native" ? input : importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toHaveLength(1);
        const amount = members[0].amounts[0];
        if (high === null) {
          expect(amount.quantity).toMatchObject({ value: 1, unit });
          expect(amount.range).toBeUndefined();
        } else {
          expect(amount.quantity).toBeUndefined();
          expect(amount.range).toMatchObject({ low: { value: 1, unit }, high: { value: high, unit } });
        }
        expect(members[0].schedule?.recurrence?.count).toBe(count);
        expect(members[0].schedule?.recurrence?.countMax).toBe(countMax);
        expect(formatSig(input, "long", { locale: "en" })).toMatch(
          new RegExp(`^(?:Take|Instill|Use) ${high === null ? "1" : `1 to ${high}`} ${noun}${high === null ? "" : "s?"}\\b`, "i")
        );
        expect(JSON.stringify(input)).toBe(before);
      });
    }
  );

  it("keeps an explicit maximum range recoverable beside the q6h suggestion", () => {
    const parsed = parseSig("1 tab q6h max 3-5 doses");
    expect(parsed.fhir.timing?.repeat).toMatchObject({ period: 6, periodUnit: "h" });
    // The typed cadence is already executable; an unresolved 3–5 maximum
    // remains in the exact clinician source rather than being paraphrased
    // into a falsely precise instruction.
    expect(parsed.fhir.timing?.code?.text).toBe("Q6H");
    expect(parsed.fhir.text).toBe("1 tab q6h max 3-5 doses");
    expect(parsed.meta.leftoverText).toContain("max 3-5 doses");
    expect(nextDueDoses(parsed, {
      from: "2026-10-22T08:00:00+07:00",
      orderedAt: "2026-10-22T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 3
    })).toEqual([
      "2026-10-22T08:00:00+07:00",
      "2026-10-22T14:00:00+07:00",
      "2026-10-22T20:00:00+07:00"
    ]);
  });

  it("uses a spelled cadence-first count as frequency, not total administrations", () => {
    const parsed = parseSig("1 tab daily three times");
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      frequency: 3,
      period: 1,
      periodUnit: "d"
    });
    expect(parsed.fhir.timing?.repeat?.count).toBeUndefined();
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("continues to accept word-valued intervals and ranged durations", () => {
    const interval = parseSig("1 tab every three hours");
    expect(interval.fhir.timing?.repeat).toMatchObject({ period: 3, periodUnit: "h" });

    const duration = parseSig("1 tab daily for 7-14 days");
    expect(duration.fhir.timing?.repeat?.boundsRange).toEqual({
      low: { value: 7, unit: "days", code: "d", system: "http://unitsofmeasure.org" },
      high: { value: 14, unit: "days", code: "d", system: "http://unitsofmeasure.org" }
    });
  });
});

describe("HPSG weekly cadence and exact weekday alternatives", () => {
  it("never rewrites an explicitly prescribed once-weekly frequency to twice-weekly", () => {
    const input = "take 1 tab once weekly on Monday and Thursday at 09:00";
    const result = parseSig(input);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].fhir.timing?.repeat)
      .toMatchObject({ frequency: 1, period: 1, periodUnit: "wk", dayOfWeek: ["mon", "thu"] });
    expect(result.items[0].fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.items[0].fhir.text).toBe("Take 1 tablet orally once weekly at 9:00 am on Monday or Thursday.");
    expect(nextDueDoses(result.fhir, {
      from: "2026-10-22T08:00:00+07:00",
      orderedAt: "2026-10-22T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 3
    })).toEqual([
      "2026-10-22T09:00:00+07:00",
      "2026-10-29T09:00:00+07:00",
      "2026-11-05T09:00:00+07:00"
    ]);
  });

  it("uses exact external weekday anchors without deleting the stated frequency", () => {
    const dosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: {
        frequency: 1, period: 1, periodUnit: "wk" as const,
        dayOfWeek: ["mon", "thu"] as ["mon", "thu"],
        timeOfDay: ["09:00"]
      } }
    };
    const from = "2026-10-22T08:00:00+07:00";
    expect(dosage.timing.repeat).toMatchObject({
      frequency: 1, dayOfWeek: ["mon", "thu"], timeOfDay: ["09:00"]
    });
    expect(nextDueDoses(dosage, {
      from, orderedAt: from, timeZone: "Asia/Bangkok", limit: 3
    })).toEqual([
      "2026-10-22T09:00:00+07:00",
      "2026-10-29T09:00:00+07:00",
      "2026-11-05T09:00:00+07:00"
    ]);
    expect(calculateTotalUnits({
      dosage, from, orderedAt: from, timeZone: "Asia/Bangkok",
      durationValue: 14, durationUnit: "d"
    })).toMatchObject({ totalUnits: 2, unit: "tab" });
  });

  it("retains compatible explicit twice-weekly meaning", () => {
    const p = parseSig("take 1 tab twice weekly on Monday and Thursday");
    expect(p.items[0].fhir.timing?.repeat).toMatchObject({
      frequency: 2, period: 1, periodUnit: "wk", dayOfWeek: ["mon", "thu"]
    });
    expect(p.items[0].fhir.text).toContain("Monday and Thursday");
  });
});


describe("clinical composition usability regressions", () => {
  const scheduleOptions = {
    from: "2026-10-23T08:00:00+07:00", orderedAt: "2026-10-23T08:00:00+07:00",
    timeZone: "Asia/Bangkok", limit: 20
  };

  it.each([
    "Apply cream to rash once nightly for 7 days",
    "Take 1 tablet once nightly for 7 days"
  ])("interprets once per daily event rather than once per course: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      frequency: 1, period: 1, periodUnit: "d", when: ["NIGHT"],
      boundsDuration: { value: 7, code: "d" }
    });
    expect(parsed.fhir.timing?.repeat?.count).toBeUndefined();
    expect(nextDueDoses(parsed, scheduleOptions)).toHaveLength(7);
  });

  it.each([
    "Take 1 tab PO Monday-Wednesday-Friday at 10 AM",
    "Take 1 tab PO Mon-Wed-Fri at 10 AM"
  ])("keeps a multi-day enumeration distinct from a weekday range: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir.timing?.repeat?.dayOfWeek).toEqual(["mon", "wed", "fri"]);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const due = nextDueDoses(parsed, { ...scheduleOptions, limit: 4 });
    expect(due.map(value => new Date(value).getUTCDay())).toEqual([5, 1, 3, 5]);
  });
});


describe("administration and procedure event ownership", () => {
  it("keeps an immediate loading dose separate from four subsequent maintenance doses", () => {
    const parsed = parseSig("take 2 tabs now then 1 tab q12h for 4 doses");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([2, 1]);
    const second = parsed.items[1].fhir;
    expect(second.timing?.repeat).toMatchObject({ period: 12, periodUnit: "h", count: 4 });
    expect(second.timing?.repeat?.when ?? []).not.toContain("IMD");
    const due = nextDueDoses(parsed, {
      from: "2026-10-23T08:00:00+07:00", orderedAt: "2026-10-23T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 10
    });
    expect(due).toHaveLength(5);
    expect(due.map(value => (new Date(value).getTime() - new Date(due[0]).getTime()) / 3_600_000))
      .toEqual([0, 12, 24, 36, 48]);
  });

  it("structures both infusion rates as distinct sequential administrations", () => {
    const parsed = parseSig("Infuse 3 mcg/kg/min for 4 hours, then 5 mcg/kg/min");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.rateQuantity))
      .toMatchObject([{ value: 3, code: "ug/kg/min" }, { value: 5, code: "ug/kg/min" }]);
    expect(parsed.items[0].fhir.timing?.repeat).toMatchObject({ duration: 4, durationUnit: "h" });
    expect(parsed.longText).not.toContain("Take then");
  });

  it.each([
    "Rinse mouth after inhaling 2 puffs twice daily",
    "Inhale 2 puffs twice daily then rinse mouth"
  ])("assigns the dose and cadence to inhalation, not rinsing: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 2, unit: "puff" });
    expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(parsed.fhir.method?.coding?.[0]?.code).toBe("740666001");
    const text = parsed.longText.toLowerCase();
    expect(text.indexOf("inhale")).toBeLessThan(text.indexOf("rinse"));
    expect(text).not.toMatch(/after;|; after|then.*then/);
    expect(parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? [])
      .some(action => action.predicate.lemma.startsWith("rinse"))).toBe(true);
  });

  it("keeps the observation interval on the observation event", () => {
    const parsed = parseSig("Give 10 mL by mouth once and observe for 30 minutes");
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 10, unit: "mL" });
    expect(parsed.fhir.timing?.repeat?.count).toBe(1);
    expect(parsed.fhir.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?.duration).toBeUndefined();
    const observe = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? [])
      .find(action => action.predicate.lemma === "observe");
    expect(observe?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Duration, quantity: expect.objectContaining({ value: 30, unit: "min" })
    }));
  });

  it("negates both coordinated actions rather than emitting an affirmative drink command", () => {
    const parsed = parseSig("Do not eat or drink for 30 minutes");
    const actions = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? []);
    const coordinated = actions.filter(action => ["eat", "eat-food", "drink"].includes(action.predicate.lemma));
    expect(coordinated).toHaveLength(2);
    expect(coordinated.every(action => action.polarity === AdvicePolarity.Negate)).toBe(true);
    expect(parsed.longText.toLowerCase()).toContain("do not drink");
    expect(formatSig(parsed.fhir, "long", { locale: "en" }).toLowerCase()).toContain("do not drink");
    expect(parsed.fhir.method?.text?.toLowerCase()).not.toBe("drink");
    const safety = parsed.fhir.additionalInstruction?.map(value => value.text?.toLowerCase()) ?? [];
    expect(safety.some(value => value?.startsWith("do not drink"))).toBe(true);
    expect(safety.every(value => !value?.startsWith("drink"))).toBe(true);
    expect(parsed.meta.canonical.clauses[0]?.additionalInstructions
      ?.find(value => value.frames?.some(frame => frame.predicate.lemma === "drink"))
      ?.i18n?.th).toContain("ห้าม");
  });

  it("retains a spelled-out waiting interval as a structured procedural duration", () => {
    const parsed = parseSig("Wait five minutes between eye drops");
    const action = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? [])
      .find(action => action.predicate.lemma === "wait");
    expect(action?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Duration, quantity: expect.objectContaining({ value: 5, unit: "min" })
    }));
    expect(parsed.longText.toLowerCase()).toContain("5 minutes");
  });
});


it("preserves a genuinely single administration at bedtime", () => {
  const parsed = parseSig("Take 1 tablet once at bedtime");
  expect(parsed.fhir.timing?.repeat?.count).toBe(1);
  const due = nextDueDoses(parsed, {
    from: "2026-10-23T08:00:00+07:00", orderedAt: "2026-10-23T08:00:00+07:00",
    timeZone: "Asia/Bangkok", limit: 10
  });
  expect(due).toHaveLength(1);
});

it("retains a two-endpoint weekday range rather than treating it as two isolated days", () => {
  const parsed = parseSig("Take 1 tablet Mon-Fri at 10 AM");
  expect(parsed.fhir.timing?.repeat?.dayOfWeek).toEqual(["mon", "tue", "wed", "thu", "fri"]);
});


describe("elliptic target administrations with an explicit waiting interval", () => {
  it.each([
    ["Apply 1 drop right eye at 08:00, wait 5 minutes, then left eye", "08:00", "08:05", "5"],
    ["Instill 2 drops left eye at 08:00, wait 10 minutes, then right eye", "08:00", "08:10", "10"]
  ])("retains both administered targets and their dependency: %s", (source, first, second, waitMinutes) => {
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.fhirNext.step).toHaveLength(1);
    expect(parsed.fhirNext.step[0].component).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual(source.includes("2 drops") ? [2, 2] : [1, 1]);
    expect(new Set(parsed.items.map(item => item.fhir.site?.coding?.[0]?.code)).size).toBe(2);
    expect(parsed.longText).not.toContain("Take then");
    const due = nextDueDoses(parsed, {
      from: "2026-10-23T07:00:00+07:00", orderedAt: "2026-10-23T07:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 4
    });
    expect(due.map(value => value.slice(11, 16))).toEqual([first, second, first, second]);
    expect(parsed.longText).toContain(first.replace(/^0/u, "") + " am");
    expect(parsed.longText).toContain(waitMinutes + " minutes later each time");
  });

  it("accepts clinically elliptical exact clock and waiting interval without punctuation", () => {
    const parsed = parseSig("Put 1 drop right eye 23:58 wait 5 min then left eye");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([1, 1]);
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(["right eye", "left eye"]);
    expect(nextDueDoses(parsed, {
      from: "2026-10-23T23:00:00+07:00",
      orderedAt: "2026-10-23T23:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 2
    }).map(value => value.slice(0, 16))).toEqual([
      "2026-10-23T23:58", "2026-10-24T00:03"
    ]);
  });

  it("retains a counted pronoun and explicit repeated verb in the dependent eye administration", () => {
    const source = "Put 1 drop in right eye at 23:58, wait 5 minutes, then put one in left eye; do not touch the tip to either eye";
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity)).toEqual([
      expect.objectContaining({ value: 1, unit: "drop" }),
      expect.objectContaining({ value: 1, unit: "drop" })
    ]);
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(["right eye", "left eye"]);
    expect(nextDueDoses(parsed, {
      from: "2026-10-23T23:00:00+07:00", orderedAt: "2026-10-23T23:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 2
    }).map(value => value.slice(0,16))).toEqual(["2026-10-23T23:58", "2026-10-24T00:03"]);
    expect(parsed.longText.toLowerCase()).toContain("do not touch");
  });

  it("moves the dependent administration across midnight without shifting its predecessor", () => {
    const parsed = parseSig("Apply 1 drop right eye at 23:58, wait 5 minutes, then left eye");
    expect(parsed.items).toHaveLength(2);
    const due = nextDueDoses(parsed, {
      from: "2026-10-23T23:00:00+07:00", orderedAt: "2026-10-23T23:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 2
    });
    expect(due.map(value => value.slice(0, 16))).toEqual(["2026-10-23T23:58", "2026-10-24T00:03"]);
  });
});


describe("course execution agrees across schedule, supply, and FHIR representations", () => {
  const options = {
    from: "2026-10-23T08:00:00+07:00", orderedAt: "2026-10-23T08:00:00+07:00",
    timeZone: "Asia/Bangkok", limit: 10
  };
  it("counts loading and maintenance tablets without moving the course on a later query", () => {
    const parsed = parseSig("take 2 tabs now then 1 tab q12h for 4 doses");
    expect(calculateTotalUnits({
      ...options, dosage: parsed, durationValue: 3, durationUnit: "d"
    })).toMatchObject({ totalUnits: 6, unit: "tab" });
    const from = "2026-10-24T09:00:00+07:00";
    const later = nextDueDoses(parsed, { ...options, from });
    expect(later.map(value => value.slice(0, 16))).toEqual(["2026-10-24T20:00", "2026-10-25T08:00"]);
    expect(calculateTotalUnits({
      ...options, from, dosage: parsed, durationValue: 3, durationUnit: "d"
    })).toMatchObject({ totalUnits: 2, unit: "tab" });
  });
  it("retains dependent eye administrations through native R6 and R5 serialization", () => {
    const parsed = parseSig("Apply 1 drop right eye at 08:00, wait 5 minutes, then left eye");
    const expected = nextDueDoses(parsed, options);
    for (const representation of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(nextDueDoses(representation, options)).toEqual(expected);
    }
    expect(nextDueDoses(parsed, { ...options, from: "2026-10-23T08:02:00+07:00", limit: 1 })[0])
      .toBe("2026-10-23T08:05:00+07:00");
    expect(calculateTotalUnits({
      ...options, dosage: parsed, durationValue: 1, durationUnit: "d"
    })).toMatchObject({ totalUnits: 2, unit: "drop" });
    expect(calculateTotalUnits({
      ...options, from: "2026-10-23T08:02:00+07:00", dosage: parsed,
      durationValue: 10, durationUnit: "min"
    })).toMatchObject({ totalUnits: 1, unit: "drop" });
  });
});


describe("ordinary clinical vocabulary uses the same typed constructions", () => {
  it.each([
    ["Take one tablet each Monday, Wednesday and Friday", ["mon", "wed", "fri"], undefined],
    ["Take 1 tab each evening; do not crush", undefined, ["EVE"]]
  ])("composes a distributive temporal nominal: %s", (source, days, events) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    if (days) expect(parsed.fhir.timing?.repeat?.dayOfWeek).toEqual(days);
    if (events) expect(parsed.fhir.timing?.repeat?.when).toEqual(events);
  });
  it.each(["Give 0.1 mg/kg orally as a single dose", "Give 0.2 mg/kg orally as one dose"])(
    "attaches explicit single-administration cardinality: %s", source => {
      const parsed = parseSig(source);
      expect(parsed.fhir.timing?.repeat?.count).toBe(1);
      expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.unit).toBe("mg/kg");
      expect(parsed.meta.leftoverText).toBeUndefined();
    });
  it("keeps the first-day bounds on the first eye-drop phase", () => {
    const parsed = parseSig("Put 1 drop right eye every hour for first day then every 4 hours");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].fhir.timing?.repeat?.boundsDuration).toMatchObject({ value: 1, code: "d" });
    expect(parsed.items[0].fhir.asNeeded).not.toBe(true);
    expect(parsed.items[1].fhir.timing?.repeat).toMatchObject({ period: 4, periodUnit: "h" });
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
  it("recognizes nebulization as a registered administration head", () => {
    const parsed = parseSig("Nebulize 2.5 mg every 6 hours PRN dyspnea");
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 2.5, unit: "mg" });
    expect(parsed.fhir.method?.text?.toLowerCase()).toBe("nebulize");
    expect(parsed.fhir.timing?.repeat).toMatchObject({ period: 6, periodUnit: "h" });
    expect(parsed.fhir.asNeeded).toBe(true);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
  it.each(["Apply 1 g of cream and cover with dressing daily", "Clean wound, apply 1 g thinly and cover with sterile gauze"])(
    "keeps covering material as an action argument: %s", source => {
      const parsed = parseSig(source);
      const cover = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? [])
        .find(a => a.predicate.lemma === "cover");
      expect(cover?.args.some(a => /dressing|gauze/u.test(a.text ?? ""))).toBe(true);
      expect(parsed.meta.leftoverText).toBeUndefined();
      if (source.endsWith("daily")) {
        expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      } else {
        const clause = parsed.meta.canonical.clauses[0];
        const graph = clause.instructionGraph!;
        expect(clause.dose).toMatchObject({ value: 1, unit: "g" });
        expect(clause.schedule).toBeUndefined();
        expect(graph.sourceText).toBe(source);
        expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["clean", "cover"]);
        expect(graph.primaryAdministrationSpan).toEqual({ start: 13, end: 18 });
        // Clean leads to the omitted primary Apply. It does not lead to Cover.
        const cleanToApply = {
          kind: "then", toActionIndex: 0, administrationTarget: true, implicit: true,
          span: { start: 11, end: 12 }, text: ","
        };
        expect(graph.relations).toEqual([cleanToApply]);
        expect(graph.opaqueSpans).toBeUndefined();
        expect(graph.coverage).toMatchObject({ complete: true, opaqueCharacters: 0 });
        const manner = clause.additionalInstructions?.find(instruction =>
          instruction.coding?.code === "420162004");
        expect(manner?.evidence?.flatMap(evidence => evidence.spans)).toEqual([
          { start: 23, end: 29, text: "thinly" }
        ]);
        const selected = parseInstructionActions(source).find(action => action.predicate.lemma === "apply");
        expect(selected?.args.find(arg => arg.role === AdviceArgumentRole.Manner)?.span)
          .toEqual({ start: 23, end: 29 });
        for (const input of [parsed.meta.canonical.course!,
          JSON.parse(JSON.stringify([parsed.fhir])), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const before = JSON.stringify(input);
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
            .toBe("Clean the wound; then apply 1 g to the wound. Apply thinly. Cover with sterile gauze.");
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
            .toBe("ทำความสะอาดแผล จากนั้นทาบางๆ ครั้งละ 1 g บริเวณแผล และปิดคลุมด้วย sterile gauze.");
          const administration = importCanonicalCourse(input).stages[0].administrations[0];
          expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
          expect(administration.syntax?.instructionGraph?.sourceText).toBe(source);
          const saved = administration.syntax?.instructionGraph;
          expect(saved?.actions.map(action => action.predicate.lemma)).toEqual(["clean", "cover"]);
          expect(saved?.primaryAdministrationSpan).toEqual({ start: 13, end: 18 });
          expect(saved?.relations).toEqual([expect.objectContaining(cleanToApply)]);
          expect(saved?.relations?.[0].fromActionIndex).toBeUndefined();
          expect(saved?.relations?.[0].administrationSource).toBeUndefined();
          expect(JSON.stringify(input)).toBe(before);
        }
      }
    });
  it("keeps a route adjective inside a quantified dosage-form phrase", () => {
    const parsed = parseSig("Insert one vaginal tablet and lie down for 15 minutes");
    expect(parsed.fhir.route?.coding).toContainEqual(expect.objectContaining({ code: RouteCode["Per vagina"] }));
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(parsed.fhir.site?.text).toBe("vagina");
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
  it("keeps non-anatomical temporal preferences out of site coding", () => {
    const parsed = parseSig("inject 10 units subcutaneously once daily at same time; rotate injection sites");
    expect(parsed.items[0]?.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 10, unit: "U" });
    expect(parsed.items[0]?.fhir.timing?.repeat).toMatchObject({
      frequency: 1, period: 1, periodUnit: "d"
    });
    expect(parsed.items[0]?.fhir.site).toBeUndefined();
    // Clock time is deliberately unspecified; preserve the preference for
    // clinical review rather than fabricate an executable timeOfDay.
    expect((parsed.meta.leftoverText ?? "") + " " + parsed.longText).toContain("same time");
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Inject 10 U subcutaneously once daily at the same time. Rotate sites.");
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ฉีดครั้งละ 10 ยูนิต เข้าใต้ผิวหนัง วันละครั้ง เวลาเดิม. สลับตำแหน่ง.");
    }
  });
  it("keeps material complements after their licensed relation just once", () => {
    const parsed = parseSig(
      "shake well before each use, measure 5 mL with oral syringe, take by mouth twice daily"
    );
    const measurement = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? [])
      .find(a => a.predicate.lemma === "measure");
    expect(measurement?.args.some(a => a.role === "material" && a.text === "oral syringe")).toBe(true);
    expect(parsed.longText).toContain("with oral syringe");
    expect(parsed.longText).not.toContain("with with");
  });

  it("does not absorb a following procedure into the anatomical site", () => {
    const parsed = parseSig("Place 1 tab under tongue and let dissolve, do not swallow");
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.site?.text).not.toMatch(/and|let/u);
    expect(parsed.longText).not.toContain("and let.");
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
});


describe("clinical rate durations admit shared number-word morphology", () => {
  it.each([
    ["Infuse 500 mL IV over two hours", 500, 2, "h"],
    ["Administer 250 mL over five minutes IV", 250, 5, "min"],
    ["Infuse 100 mL over thirty minutes IV", 100, 30, "min"],
    ["Give 50 mL IV over fifteen minutes", 50, 15, "min"]
  ] as const)("retains the dose AND ratio for a word-numbered carrier duration: %s",
    (source, amount, duration, unit) => {
      const parsed = parseBatch(source);
      expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
        representation: "dose-with-rate-ratio",
        administrationDuration: { value: duration, unit }
      });
      const query = { from: "2026-01-01T00:00:00Z", orderedAt: "2026-01-01T00:00:00Z",
        timeZone: "UTC", limit: 2 };
      const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir),
        fresh(toFhirR5Dosages(parsed.fhirNext)), fresh(parsed.fhirNext)]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        expect(course.instruction).toBe(source);
        const measured = projectCanonicalCourse(course).fhir.filter(row => row.doseAndRate?.length);
        expect(measured).toHaveLength(1);
        expect(measured[0].route?.coding).toContainEqual(expect.objectContaining({ code: "47625008" }));
        expect(measured[0].doseAndRate?.[0]).toMatchObject({
          doseQuantity: { value: amount, code: "mL" },
          rateRatio: {
            numerator: { value: amount, code: "mL" },
            denominator: { value: duration, code: unit }
          }
        });
        expect(measured[0].timing?.repeat).toMatchObject({ count: 1, duration, durationUnit: unit });
        // An explicit specific infusion method must survive. A generic
        // Administer/Give verb need not take a particular internal slot.
        if (source.startsWith("Infuse")) expect(measured[0].method?.coding)
          .toContainEqual(expect.objectContaining({ code: "764794000" }));
        expect(nextDueDoses(input, query)).toEqual(["2026-01-01T00:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: amount, unit: "mL" });
        expect(JSON.stringify(input)).toBe(before);
      }
    });
  it("keeps active drug quantity separate from the carrier infusion rate", () => {
    const parsed = parseSig("Infuse 20 mg in 500 mL over four hours IV");
    expect(parsed.fhir.doseAndRate?.[0]).toMatchObject({
      doseQuantity: { value: 20, unit: "mg" },
      rateRatio: {
        numerator: { value: 500, code: "mL" },
        denominator: { value: 4, code: "h" }
      }
    });
    expect(parsed.meta.canonical.clauses[0].clinicalQuantity).toMatchObject({
      representation: "dose-with-rate-ratio",
      administrationDuration: { value: 4, unit: "h" }
    });
  });
});

describe("clinical temporal prepositions remain compositional", () => {
  it.each([
    ["Infuse 20 mg/kg over 30 minutes IV once", 20, "mg/kg", 30, "min"],
    ["Administer 250 mL IV over 2 hours once", 250, "mL", 2, "h"]
  ])("attaches the duration to administration without an opaque linker: %s",
    (source, value, unit, duration, durationUnit) => {
      const parsed = parseSig(source);
      expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value, unit });
      expect(parsed.fhir.timing?.repeat).toMatchObject({
        count: 1, duration, durationUnit
      });
      expect(parsed.meta.leftoverText).toBeUndefined();
      expect(parsed.fhir.text).toContain(source);
    });
  it("keeps the same spatial preposition locative when it governs a body site", () => {
    const parsed = parseSig("Apply cream over left elbow at bedtime");
    expect(parsed.fhir.site?.text).toMatch(/elbow/u);
    expect(parsed.fhir.timing?.repeat?.when).toContain("HS");
    expect(parsed.fhir.timing?.repeat?.duration).toBeUndefined();
  });
});


describe("qualitative dosage presentations remain structured without invented measurements", () => {
  it.each([
    "Apply thin ribbon of ointment to left eye at bedtime",
    "Apply a thick strip of ointment to left eye nightly",
    "Apply a thin line of ointment to left eye at bedtime",
    "Apply thick film of ointment to left eye nightly"
  ])("keeps the qualitative amount with the ordinary coded site and cadence: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.site?.coding?.[0]?.code).toBeTruthy();
    expect(parsed.fhir.timing?.repeat?.when?.length || parsed.fhir.timing?.repeat?.frequency).toBeTruthy();
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBeUndefined();
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.longText.toLowerCase()).toMatch(/ribbon|strip|line|film/u);
    // An unmeasured qualitative amount belongs in a typed patient direction,
    // not a fabricated Quantity or a second synthetic oral "take" action.
    expect(parsed.fhir.patientInstruction?.toLowerCase()).toMatch(/ribbon|strip|line|film/u);
    expect(parsed.fhir.text).toBeTruthy();
    const strictR5 = toFhirR5Dosages(toDosageDetails([parsed.fhir]));
    expect(formatSig(strictR5, "long", { locale: "en" }).toLowerCase())
      .toMatch(/ribbon|strip|line|film/u);
    expect(formatSig(strictR5, "long", { locale: "th" })).not.toContain("รับประทาน");
  });
});


describe("cessation conditions own their safety action rather than dosing PRN", () => {
  it.each([
    "Apply thin film once daily; stop when control is achieved; wash hands after application.",
    "Take 1 tablet daily; stop when symptoms improve",
    "Take 1 tablet daily, discontinue if adverse effects occur"
  ])("keeps stop/cessation conditions off medication-as-needed timing: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.asNeeded).not.toBe(true);
    expect(parsed.fhir.asNeededFor).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0]?.instructionGraph?.actions.some(action =>
      ["stop", "discontinue"].includes(action.predicate.lemma)
    )).toBe(true);
    expect(parsed.meta.canonical.course?.instruction).toBe(source);
    if (source.includes("wash hands")) {
      const wash: string[] = [];
      for (const clause of parsed.meta.canonical.clauses) {
        for (const action of clause.instructionGraph?.actions ?? [])
          if (action.predicate.lemma === "wash" && action.sourceText) wash.push(action.sourceText);
      }
      expect(wash).toEqual(["wash hands after application"]);
    }
    expect(parsed.fhir.text?.toLowerCase()).not.toContain("as needed");
  });
  it.each([
    { tail: "stop taking if dizzy", condition: "dizzy", complement: true, cessation: true },
    { tail: "stop taking if black stools occur", condition: "black stools occur", complement: true, cessation: true },
    { tail: "stop if dizzy", condition: "dizzy", complement: false, cessation: true },
    { tail: "do not take if dizzy", condition: "dizzy", complement: false, cessation: false }
  ])("keeps the reported scheduled dose separate from $tail", fixture => {
    const source = "1 tab po bid pc; " + fixture.tail;
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.route?.coding?.[0].code).toBe("26643006");
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", anchors: ["PC"] });
      expect.soft(member.asNeeded).not.toBe(true);
      const rows = toFhirR5Dosages(input);
      expect.soft(rows[0].asNeeded).not.toBe(true);
      expect.soft(rows[0].asNeededFor).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      if (fixture.cessation) {
        const stopIndex = graph?.actions.findIndex(action => action.predicate.lemma === "stop") ?? -1;
        expect(stopIndex).toBeGreaterThanOrEqual(0);
        const stop = graph!.actions[stopIndex];
        if (fixture.complement)
          expect.soft(stop.args).toContainEqual(expect.objectContaining({
            role: AdviceArgumentRole.Activity, text: "taking", conceptId: "medication-administration"
          }));
        const condition = graph?.relations?.find(relation =>
          relation.kind === AdviceRelation.If && relation.toActionIndex === stopIndex);
        expect.soft(condition?.text).toContain(fixture.condition);
        expect.soft(graph?.primaryAdministrationSpan?.start ?? -1).toBeLessThan(source.indexOf(";"));
        expect.soft(member.predicate).toBeUndefined();
      } else {
        expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
      }
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(english).not.toContain("as needed");
      expect.soft(thai).not.toContain("ใช้เมื่อ");
      expect(english).toContain("twice daily after meals");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
  });

  it("retains genuine dose-local conditional PRN triggers", () => {
    const parsed = parseSig("Take 1 tab if pain");
    expect(parsed.fhir.asNeeded).toBe(true);
    expect(parsed.fhir.asNeededFor?.some(reason => /pain/iu.test(reason.text ?? ""))).toBe(true);
  });
});


describe("prescribed but unspecified adjuncts remain editable", () => {
  it("retains as-directed wording without replacing the executable BID dose", () => {
    const source = "Take 1 tab PO BID as directed";
    const parsed = parseBatch(source);
    const query = { from: "2026-01-01T00:00:00Z", orderedAt: "2026-01-01T00:00:00Z",
      timeZone: "UTC", limit: 4 };
    const expectedDue = nextDueDoses(parseBatch("Take 1 tab PO BID").fhirNext, query);
    expect(expectedDue).toHaveLength(4);
    const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir),
      fresh(toFhirR5Dosages(parsed.fhirNext)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/as directed/iu);
      const measured = projectCanonicalCourse(course).fhir.filter(row => row.doseAndRate?.length);
      expect(measured).toHaveLength(1);
      expect(measured[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(measured[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(measured[0].asNeeded).not.toBe(true);
      expect(nextDueDoses(input, query)).toEqual(expectedDue);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("does not mistake 'as needed for pain' for non-executable directions", () => {
    const parsed = parseSig("Take 1 tab BID as needed for pain");
    expect(parsed.fhir.asNeeded).toBe(true);
    expect(parsed.fhir.asNeededFor?.some(value => /pain/iu.test(value.text ?? ""))).toBe(true);
    expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
});


describe("procedure-only medication administration realization", () => {
  it.each([
    ["Rinse mouth with 10 mL for 1 minute then spit after meals", "rinse_mouth"],
    ["Swish 10 mL for 1 minute then spit after meals", "swish"]
  ])("keeps the actual dosed procedure as well as later spit action: %s", (source, predicate) => {
    const parsed = parseSig(source);
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    const primary = graph?.actions.find(action => action.predicate.lemma === predicate);
    expect(primary?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" } }),
      expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 1, unit: "min" } })
    ]));
    expect(graph?.actions.some(action => action.predicate.lemma === "spit")).toBe(true);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 10, unit: "mL" });
    expect(parsed.longText.toLowerCase()).toMatch(/rinse|swish/u);
    expect(parsed.longText.toLowerCase()).toContain("spit");
    expect(parsed.longText).toMatch(/10\s+mL/u);
    expect(parsed.longText).toContain("1 minute");
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
});


describe("object and prohibition coordination cannot invent positive drinking commands", () => {
  it("keeps food and beverages as objects of a wait-before action", () => {
    const parsed = parseSig(
      "take 1 tablet on empty stomach with water; wait 30 minutes before food, drink, or other meds"
    );
    const actions = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? []);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(actions.some(a => a.predicate.lemma === "wait" && a.args.some(arg =>
      arg.role === AdviceArgumentRole.Duration && arg.quantity?.value === 30 &&
      arg.quantity.unit === "min"
    ))).toBe(true);
    expect(actions.some(a => a.predicate.lemma === "drink" && a.polarity !== AdvicePolarity.Negate))
      .toBe(false);
    expect(parsed.longText).not.toMatch(/(?:then\s+)?drink\s*[.;]/iu);
    expect(parsed.longText.toLowerCase()).toContain("wait");
    expect(parsed.longText.toLowerCase()).toContain("food");
  });
  it("realizes both food and water prohibitions without a positive directive", () => {
    const parsed = parseSig(
      "measure 10 mL, swish vigorously for 1 minute then spit out; do not swallow; do not eat or drink for 30 minutes"
    );
    const actions = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? []);
    for (const lemma of ["eat-food", "drink"]) {
      expect(actions.some(a => a.predicate.lemma === lemma &&
        a.polarity === AdvicePolarity.Negate &&
        a.args.some(arg => arg.role === AdviceArgumentRole.Duration &&
          arg.quantity?.value === 30 && arg.quantity.unit === "min")
      )).toBe(true);
    }
    expect(parsed.longText.toLowerCase()).toMatch(/do not eat/u);
    expect(parsed.longText.toLowerCase()).toMatch(/do not drink/u);
    expect(parsed.longText).not.toMatch(/(?:then\s+)?drink\s+the medication/iu);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 10, unit: "mL" });
  });
});


describe("unresolved course-end events remain coded without invented dates", () => {
  it.each([
    ["Take 1 tab daily until next appointment", "1287351008"],
    ["Take 1 tab daily until the next appointment", "1287351008"],
    ["Take 1 tab daily until next visit", "1287351008"],
    ["Take 1 tab daily until symptoms improve", "1287353006"]
  ])("composes a coded non-calendar stopping condition: %s", (source, code) => {
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(parsed.fhir.site).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?.boundsPeriod?.end).toBeUndefined();
    expect(parsed.fhir.asNeeded).not.toBe(true);
    expect(parsed.fhir.additionalInstruction?.some(x => x.coding?.some(c =>
      c.system === "http://snomed.info/sct" && c.code === code
    ))).toBe(true);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const roundtrip = toFhirR5Dosages(toDosageDetails([parsed.fhir]));
    expect(roundtrip[0]?.additionalInstruction?.some(x => x.coding?.some(c => c.code === code)))
      .toBe(true);
  });
  it("does not falsely code an unrecognized worsening condition as improvement", () => {
    const parsed = parseSig("Take 1 tab daily until symptoms worsen");
    expect(parsed.fhir.additionalInstruction?.some(x => x.coding?.some(c =>
      c.code === "1287353006"
    ))).not.toBe(true);
    expect(parsed.fhir.timing?.repeat?.boundsPeriod?.end).toBeUndefined();
  });
  it("keeps a definite end date executable instead of recoding it as a vague appointment", () => {
    const parsed = parseSig("Take 1 tab daily until 2026-11-15", {
      datePolicy: { referenceDate: "2026-10-24" }
    });
    expect(parsed.fhir.timing?.repeat?.boundsPeriod?.end).toBe("2026-11-15");
    expect(parsed.fhir.additionalInstruction?.some(x => x.coding?.some(c =>
      c.code === "1287351008" || c.code === "1287353006"
    ))).not.toBe(true);
  });
});

describe("a whole dosage form is not one dosage form unless counted", () => {
  it.each([
    "Swallow tablets whole, do not chew",
    "Swallow capsules whole",
    "Swallow tablet whole; do not chew",
    "Do not crush or chew extended-release tablets; swallow whole"
  ])("does not invent one tablet/capsule from an adjective: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBeUndefined();
    expect(parsed.meta.canonical.clauses.every(c => c.dose?.value === undefined)).toBe(true);
    expect(parsed.meta.canonical.clauses[0]?.rawText).toBe(source);
    expect(parsed.fhir.text?.toLowerCase()).not.toMatch(/(?:take|swallow) 1 (?:tablet|capsule)/iu);
  });
  it.each([
    ["Swallow 1 tablet whole; do not chew", 1],
    ["Swallow 2 tablets whole; do not chew", 2],
    ["Take 3 capsules whole", 3]
  ])("an explicit numeral, not 'whole', licenses the administered quantity: %s", (source, value) => {
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value });
    expect(parsed.meta.canonical.clauses[0]?.rawText).toBe(source);
    expect(parsed.fhir.text).toBeTruthy();
  });
});


describe("boolean clinical guards preserve actual conjunction and disjunction", () => {
  it.each([
    ["Take 1 tab BID ONLY IF SBP > 160 AND HR >= 60", "all"],
    ["Take 1 tab BID if SBP > 160 and HR >= 60", "all"],
    ["Take 1 tab BID if SBP > 160 or HR >= 60", "any"],
    ["Take 1 tab BID only if SBP>160 AND HR>=60", "all"]
  ])("retains the exact clinical truth function through native R6-in-R5: %s",
    (source, kind) => {
      const parsed = parseSig(source);
      const condition = getDosageCondition(parsed.fhir);
      expect(condition).toMatchObject({ kind, conditions: [
        { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
        { kind: "measurement", name: "hr", operation: "ge", value: 60 }
      ] });
      expect(parsed.fhir.asNeeded).not.toBe(true);
      expect(parsed.fhir.timing?.repeat).toMatchObject({
        frequency: 2, period: 1, periodUnit: "d"
      });
      const r5 = toFhirR5Dosages(toDosageDetails([parsed.fhir]));
      expect(getDosageCondition(r5[0])).toEqual(condition);
      expect(parsed.meta.leftoverText).toBeUndefined();
    });
});


describe("dimensional carrier grammar admits generic medication noun heads", () => {
  it.each([
    "Infuse 20 mg drug in 500 mL over four hours IV",
    "Infuse 20 mg medication in 500 mL over 4 hours IV",
    "Infuse 20mg product in 500mL over four hours IV",
    "Infuse 20 mg in 500 mL over four hours IV"
  ])("preserves active-drug 20 mg AND carrier 500mL/4h: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]).toMatchObject({
      doseQuantity: { value: 20, code: "mg" },
      rateRatio: {
        numerator: { value: 500, code: "mL" },
        denominator: { value: 4, code: "h" }
      }
    });
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe("47625008");
    expect(parsed.meta.canonical.clauses[0]?.clinicalQuantity).toMatchObject({
      representation: "dose-with-rate-ratio",
      projectedDose: { value: 20, unit: "mg" },
      rateNumerator: { value: 500, unit: "mL" },
      administrationDuration: { value: 4, unit: "h" }
    });
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
  it("does not turn carrier volume into active-drug mass without evidence", () => {
    const parsed = parseSig("Infuse 500 mL over four hours IV");
    expect(parsed.fhir.doseAndRate?.[0]).toMatchObject({
      doseQuantity: { value: 500, code: "mL" },
      rateRatio: { numerator: { value: 500, code: "mL" }, denominator: { value: 4, code: "h" } }
    });
  });
});


describe("source-less FHIR weekday exclusions remain visible in dosage text", () => {
  it("shows the excluded weekday in English/Thai for ordinary, short and maximum-dose displays", () => {
    const dosage = parseSig("Take 1 tablet twice daily").fhir;
    delete dosage.text;
    setDosageExcludedWeekdays(dosage, ["sun"]);

    for (const style of ["short", "long"] as const) {
      expect(formatSig(dosage, style)).toContain("except Sunday");
      expect(formatSig(dosage, style, { locale: "th" })).toContain("ยกเว้นวันอาทิตย์");
    }
    expect(fromFhirDosage(dosage).shortText).toContain("except Sunday");
    expect(fromFhirDosage(dosage).longText).toContain("except Sunday");
    expect(fromFhirDosage(dosage, { locale: "th" }).longText).toContain("ยกเว้นวันอาทิตย์");
    expect(getDosageExcludedWeekdays(dosage)).toEqual(["sun"]);

    // Maximum-dose projection takes a different display branch.
    dosage.maxDosePerAdministration = { value: 1, unit: "tab" };
    expect(formatSig(dosage, "long")).toContain("except Sunday");
    expect(fromFhirDosage(dosage).longText).toContain("except Sunday");
  });

  it("preserves inherited weekday exclusions visibly in concurrent dosing", () => {
    const source = "instill 1 drop in left eye and 2 drops in right eye twice daily except Sunday";
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => getDosageExcludedWeekdays(item.fhir))).toEqual([
      ["sun"], ["sun"]
    ]);
    expect(parsed.items[0].meta.canonical.clauses[0].clinicalAdjuncts?.localRanges).toBeUndefined();
    expect(parsed.items[0].longText).toContain("except Sunday");
    expect(parsed.items[0].fhir.text).toContain("except Sunday");
    expect(parsed.items[1].longText).toContain("except Sunday");
  });

  it("keeps exact authored source text instead of adding duplicate exclusions", () => {
    const source = "Take 1 tab twice daily except Sunday";
    const parsed = parseSig(source);
    expect(formatSig(parsed.fhir, "long", { realizationMode: "roundtrip" })).toBe(source);
  });
});

describe("universal weekday exclusion remains a structured contradiction", () => {
  it.each([
    "Take 1 tab daily except all days",
    "Take 1 tab daily except every day",
    "Take 1 tab daily except each day"
  ])("preserves the dose and recurrence while excluding the entire week: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(getDosageExcludedWeekdays(parsed.fhir)).toEqual([
      "mon", "tue", "wed", "thu", "fri", "sat", "sun"
    ]);
    expect(nextDueDoses(parsed, {
      from: "2026-10-24T08:00:00+07:00", orderedAt: "2026-10-24T08:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 5
    })).toEqual([]);
    expect(calculateTotalUnits({
      dosage: parsed,
      from: "2026-10-24T08:00:00+07:00", orderedAt: "2026-10-24T08:00:00+07:00",
      timeZone: "Asia/Bangkok", durationValue: 7, durationUnit: "d"
    })).toMatchObject({ totalUnits: 0, unit: "tab" });
    expect(parsed.meta.canonical.clauses[0]?.rawText).toBe(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
  it("retains an explicit single weekday exception without denying other days", () => {
    const parsed = parseSig("Take 1 tab daily except Sunday");
    expect(getDosageExcludedWeekdays(parsed.fhir)).toEqual(["sun"]);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  });

  it.each([
    "Take 1 tab daily except Sunday for 4 weeks",
    "Take 1 tab daily except on Sundays for 4 weeks"
  ])("bounds a weekday exclusion before an independent trailing course: %s", source => {
    const parsed = parseSig(source);
    expect(getDosageExcludedWeekdays(parsed.fhir)).toEqual(["sun"]);
    expect(parsed.fhir.timing?.repeat?.boundsDuration)
      .toMatchObject({ value: 4, code: "wk" });
    const strictR5 = toFhirR5Dosages(parsed.fhirNext)[0];
    expect(getDosageExcludedWeekdays(strictR5)).toEqual(["sun"]);
    expect(strictR5.timing?.repeat?.boundsDuration)
      .toMatchObject({ value: 4, code: "wk" });
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
});


describe("disjunctive administration methods are alternatives, not overwritten choices", () => {
  function expectNativeMethodAlternatives(
    source: string, plan: ReturnType<typeof createBoundaryPlan>, parsed: ReturnType<typeof parseSig>
  ) {
    // The source view carries the selected chart mother; it does not propose
    // an independent boundary relation or select a branch for execution.
    const utterance = plan.selectedHpsgSign?.synsem.cont.utterance;
    expect(utterance?.kind).toBe("alternative");
    expect(utterance?.links).toHaveLength(1);
    expect(utterance?.links[0]).toMatchObject({ kind: "alternative", from: 0, to: 1 });
    const link = utterance!.links[0];
    expect(source.slice(link.sourceRange.start, link.sourceRange.end).toLowerCase()).toBe("or");
    expect(utterance?.members.map(member => ({
      phase: member.phase, method: member.synsem.head.method?.verb,
      dose: member.synsem.head.dose?.value, unit: member.synsem.head.dose?.unit
    }))).toEqual([
      { phase: 0, method: "inhale", dose: 2, unit: "puff" },
      { phase: 0, method: "nebulize", dose: 2.5, unit: "mg" }
    ]);
    for (const member of utterance!.members) {
      const binding = member.synsem.head.dose?.actionBinding;
      expect(binding).toBeDefined();
      expect(member.synsem.valence.instructionActions).toContain(binding!.frame);
      expect(binding!.frame.args).toContain(binding!.argument);
    }
    const choices = expectSelectedAlternativePair(parsed.items.map(item => item.fhir));
    expect(utterance?.members.map(member => member.choice)).toEqual(choices.map(choice => ({
      groupId: choice.groupId, branchId: choice.branchId
    })));
    const strictR5 = toFhirR5Dosages(parsed.fhirNext);
    expect(strictR5.map(getDosageAlternativeChoice)).toEqual(choices);
    expect(strictR5.map(dosage => dosage.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([2, 2.5]);
    const reopened = toDosageDetails(strictR5);
    expect(reopened.step).toHaveLength(1);
    expect(reopened.step[0].component.map(getDosageAlternativeChoice)).toEqual(choices);
  }

  it.each([
    "Inhale 2 puffs or nebulize 2.5 mg",
    "Inhale two puffs or nebulize 2.5 mg"
  ])("preserves both independent dosed administration methods: %s", source => {
    const plan = createBoundaryPlan(source);
    const parsed = parseSig(source);
    expectNativeMethodAlternatives(source, plan, parsed);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([2, 2.5]);
    expect(parsed.items[0]?.fhir.method?.text?.toLowerCase()).toContain("inhale");
    expect(parsed.items[1]?.fhir.method?.text?.toLowerCase()).toContain("nebulize");
    expect(parsed.items.every(item => item.meta.canonical.clauses[0]?.rawText)).toBe(true);
  });
  it("keeps exclusive either/or administration branches editable, rather than silently selecting one", () => {
    const source = "Either inhale two puffs OR nebulize 2.5 mg, not both";
    const parsed = parseSig(source);
    const plan = createBoundaryPlan(source);
    expectNativeMethodAlternatives(source, plan, parsed);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([2, 2.5]);
    expect(parsed.items[0]?.fhir.method?.text?.toLowerCase()).toContain("inhale");
    expect(parsed.items[1]?.fhir.method?.text?.toLowerCase()).toContain("nebulize");
    expect(parsed.fhirNext.step).toHaveLength(1);
    expect(parsed.meta.canonical.clauses.map(c => c.rawText).join(" ")).toContain("not both");
  });
  it("does not manufacture two dosed administrations from a nondose procedure choice", () => {
    for (const [word, coordination] of [["or", "disjunction"], ["and", "conjunction"]] as const) {
      for (const [leftText, leftLemma, rightText, rightLemma, role, code] of [
        ["Rinse mouth", "rinse_mouth", "wash hands", "wash", "site", "85562004"],
        ["Shampoo", "shampoo", "rinse thoroughly", "rinse", "manner", "769407000"],
        ["Wash", "wash", "rinse thoroughly", "rinse", "manner", "769407000"]
      ] as const) {
        const parsed = parseSig(leftText + " " + word + " " + rightText + ".");
        const samples = [parsed, ...(["en", "th"] as const).map(locale => parseSig(
          formatSig(parsed.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }), { locale }))];
        for (const sample of samples) {
          expect(sample.meta.leftoverText).toBeFalsy();
          for (const src of [sample.meta.canonical.course!, sample.fhir, sample.fhirNext, toFhirR5Dosages(sample.fhirNext)]) {
            const input = structuredClone(src), saved = JSON.stringify(input);
            const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
            expect(rows.some(row => row.amounts?.length)).toBe(false);
            expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
              orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(0);
            // The authored connective must connect these two care Actions,
            // not two medication choices or words from an unrelated clause.
            const owned = rows.some(row => {
              const graph = row.syntax?.instructionGraph;
              return graph?.connectorSpans?.some(link => {
                const endpoints = link.actionEndpoints;
                if (link.coordination !== coordination || !endpoints) return false;
                const left = graph.actions[endpoints.leftActionIndex], right = graph.actions[endpoints.rightActionIndex];
                return left?.predicate.lemma === leftLemma && !left.polarity && !left.args.length &&
                  right?.predicate.lemma === rightLemma && !right.polarity &&
                  right.args.some(arg => arg.role === role && arg.coding?.code === code);
              });
            });
            expect(owned).toBe(true);
            expect(JSON.stringify(input)).toBe(saved);
          }
        }
      }
    }
  });
});

/** Execution uses the selected course-local IDs returned by the public getter. */
function expectSelectedAlternativePair(dosages: Parameters<typeof getDosageAlternativeChoice>[0][]) {
  expect(dosages).toHaveLength(2);
  const choices = dosages.map(getDosageAlternativeChoice);
  expect(choices[0]).toBeDefined();
  expect(choices[1]).toBeDefined();
  const first = choices[0]!, second = choices[1]!;
  expect(first.groupId).toBeTruthy();
  expect(first.branchId).toBeTruthy();
  expect(first.selectionBehavior).toBe("exactly-one");
  expect(second).toMatchObject({ groupId: first.groupId, selectionBehavior: "exactly-one" });
  expect(second.branchId).toBeTruthy();
  expect(second.branchId).not.toBe(first.branchId);
  return [first, second] as const;
}

describe("typed exactly-one medication alternatives through projection and execution", () => {
  const source = "Take 1 tablet daily or take 2 tablets daily";
  const clock = { from: "2026-10-24T00:00:00+07:00", orderedAt: "2026-10-24T00:00:00+07:00",
    timeZone: "Asia/Bangkok", limit: 3 };

  it("preserves OR through sync, async, lint and strict R5/R6 without concurrent implication", async () => {
    const parsed = parseSig(source);
    const asyncParsed = await parseSigAsync(source);
    const linted = lintSig(source);
    const selected = expectSelectedAlternativePair(parsed.items.map(item => item.fhir));
    for (const results of [parsed.items, asyncParsed.items, linted.items.map(item => item.result)]) {
      expect(results).toHaveLength(2);
      const choices = expectSelectedAlternativePair(results.map(item => item.fhir));
      expect(choices).toEqual(selected);
      expect(results.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    }
    const strictR5 = toFhirR5Dosages(parsed.fhirNext);
    expect(strictR5.map(getDosageAlternativeChoice)).toEqual(parsed.items.map(item => getDosageAlternativeChoice(item.fhir)));
    const restored = toDosageDetails(strictR5);
    expect(restored.step[0].component.map(getDosageAlternativeChoice)).toEqual(strictR5.map(getDosageAlternativeChoice));
    const en = formatSig(restored, "long", { locale: "en" });
    const th = formatSig(restored, "long", { locale: "th" });
    expect(en).toContain("Choose one:"); expect(en).toMatch(/ or /u);
    expect(th).toContain("เลือกอย่างใดอย่างหนึ่ง"); expect(th).toContain("หรือ");
    expect(formatSig(strictR5, "long", { locale: "en" })).toContain(" or ");
    expect(fromFhir(restored, { locale: "en" }).longText).toContain(" or ");
    expect(parsed.meta.canonical.clauses.map(c => c.rawText).join(" ")).toContain("2 tablets");
  });

  it("offers an explicit branch selection instead of executing/summing both treatments", () => {
    const parsed = parseSig(source);
    expect(() => nextDueDoses(parsed, clock)).toThrow(/alternativeChoices/u);
    expect(() => calculateTotalUnits({ ...clock, dosage: parsed, durationValue: 3, durationUnit: "d" }))
      .toThrow(/alternativeChoices/u);
    const choices = expectSelectedAlternativePair(parsed.items.map(item => item.fhir));
    for (const [choice, quantity] of [[choices[0], 3], [choices[1], 6]] as const) {
      const selected = { ...clock, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(parsed, selected)).toHaveLength(3);
      expect(calculateTotalUnits({ ...selected, dosage: parsed, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: quantity, unit: "tab" });
      const strict = toFhirR5Dosages(parsed.fhirNext);
      expect(nextDueDoses(strict, selected)).toEqual(nextDueDoses(parsed, selected));
      expect(calculateTotalUnits({ ...selected, dosage: strict, durationValue: 3, durationUnit: "d" }).totalUnits).toBe(quantity);
    }
    expect(parsed.items).toHaveLength(2);
    expect(parsed.fhirNext.step[0].component).toHaveLength(2);
    expect(parsed.items.every(item => getDosageAlternativeChoice(item.fhir))).toBe(true);
    expect(() => nextDueDoses(parsed, { ...clock, alternativeChoices: { [choices[0].groupId]: "missing" } }))
      .toThrow(/branch/u);
  });

  it("keeps branch identities after array reordering and never invents choices for conjunctions", () => {
    const parsed = parseSig(source);
    const native = parsed.items.map(item => item.fhir).reverse();
    const [first] = expectSelectedAlternativePair(parsed.items.map(item => item.fhir));
    const opts = { ...clock, alternativeChoices: { [first.groupId]: first.branchId } };
    expect(calculateTotalUnits({ ...opts, dosage: native, durationValue: 3, durationUnit: "d" }).totalUnits).toBe(3);
    const together = parseSig("Take 1 tablet at 08:00 and 2 tablets at 20:00");
    expect(together.items.every(item => getDosageAlternativeChoice(item.fhir) === undefined)).toBe(true);
    expect(nextDueDoses(together, clock)).toHaveLength(3);
  });

  it("does not interpret a malformed choice modifier as permission to give every option", () => {
    const parsed = parseSig(source);
    const broken = { ...parsed.items[0].fhir, modifierExtension: [{
      url: DOSAGE_ALTERNATIVE_CHOICE_URL,
      extension: [{ url: "groupId", valueString: "choice-1" }]
    }] };
    expect(() => nextDueDoses(broken, clock)).toThrow(/Edit or clear/u);
    expect(broken.modifierExtension[0].extension[0].valueString).toBe("choice-1");
    setDosageAlternativeChoice(broken, undefined);
    expect(nextDueDoses(broken, clock)).toHaveLength(3);
  });
});

describe("event-relative alternatives retain offset and Boolean scope", () => {
  const clocks = { from: "2026-10-24T06:00:00+07:00", orderedAt: "2026-10-24T06:00:00+07:00",
    timeZone: "Asia/Bangkok", eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" }, limit: 3 };
  it.each([
    "Inject 5 units 15 minutes before meals OR immediately after meals",
    "Inject 5 units 15 minutes before meals or after meals immediately",
    "ฉีด 5 ยูนิต ก่อนอาหาร 15 นาที หรือ หลังอาหารทันที"
  ])("retains before15 OR after0 as two explicit options, never a shared offset: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([5, 5]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.when)).toEqual([["AC"], ["PC"]]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.offset)).toEqual([15, 0]);
    const choices = expectSelectedAlternativePair(parsed.items.map(item => item.fhir));
    const first = { ...clocks, alternativeChoices: { [choices[0].groupId]: choices[0].branchId } };
    const second = { ...clocks, alternativeChoices: { [choices[1].groupId]: choices[1].branchId } };
    expect(nextDueDoses(parsed, first).map(value => value.slice(11, 16))).toEqual(["07:45", "11:45", "17:45"]);
    expect(nextDueDoses(parsed, second).map(value => value.slice(11, 16))).toEqual(["08:00", "12:00", "18:00"]);
    const strict = toFhirR5Dosages(toDosageDetails(toFhirR5Dosages(parsed.fhirNext)));
    expect(strict.map(item => item.timing?.repeat?.offset)).toEqual([15, 0]);
    expect(formatSig(strict, "long", { locale: "en" })).toContain(" or ");
    expect(formatSig(strict, "long", { locale: "th" })).toContain("หรือ");
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
  it("keeps independent breakfast and lunch offsets without shifting after lunch to before it", () => {
    const parsed = parseSig("Inject 5 units 15 minutes before breakfast or immediately after lunch");
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.when)).toEqual([["ACM"], ["PCD"]]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.offset)).toEqual([15, 0]);
    const [, second] = expectSelectedAlternativePair(parsed.items.map(item => item.fhir));
    expect(nextDueDoses(parsed, { ...clocks, limit: 1,
      alternativeChoices: { [second.groupId]: second.branchId } })[0]?.slice(11,16)).toBe("12:00");
  });
  it("uses both conjunctive administrations but keeps their offsets local", () => {
    const parsed = parseSig("Inject 5 units 15 minutes before breakfast and immediately after lunch");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.every(item => !getDosageAlternativeChoice(item.fhir))).toBe(true);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.when)).toEqual([["ACM"], ["PCD"]]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.offset)).toEqual([15, 0]);
    expect(nextDueDoses(parsed, { ...clocks, limit: 2 }).map(value => value.slice(11,16))).toEqual(["07:45", "12:00"]);
  });
  it("does not reinterpret an independent stat administration as an event-relative offset", () => {
    const parsed = parseSig("Inject 5 units immediately");
    expect(parsed.fhir.timing?.repeat?.when).toContain("IMD");
    expect(parsed.fhir.timing?.repeat?.offset).toBeUndefined();
    expect(parsed.items).toHaveLength(1);
  });
});

describe("counted additional administrations and rolling quantity windows", () => {
  it.each(["four additional doses", "4 more doses", "four further doses"])(
    "keeps occurrence cardinality separate from symptoms and treatment duration: %s", count => {
      const parsed = parseSig(`Take two tablets now, then one tablet every 12 hours for ${count}; max three tablets in a rolling 24 hours`);
      expect(parsed.items).toHaveLength(2);
      expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([2, 1]);
      expect(parsed.items[0].fhir.timing?.repeat?.when).toContain("IMD");
      expect(parsed.items[1].fhir.timing?.repeat).toMatchObject({ count: 4, period: 12, periodUnit: "h" });
      expect(parsed.items[1].fhir.timing?.repeat?.boundsDuration).toBeUndefined();
      expect(parsed.items[1].fhir.maxDosePerPeriod?.[0]).toMatchObject({
        numerator: { value: 3, unit: "tab" }, denominator: { value: 24, code: "h" }
      });
      expect(parsed.items.every(item => !item.fhir.asNeeded && !item.fhir.site)).toBe(true);
      expect(parsed.meta.leftoverText).toBeUndefined();
      expect(calculateTotalUnits({ dosage: parsed,
        from: "2026-10-24T08:00:00+07:00", orderedAt: "2026-10-24T08:00:00+07:00",
        timeZone: "Asia/Bangkok", durationValue: 3, durationUnit: "d"
      })).toMatchObject({ totalUnits: 6, unit: "tab" });
    });
  it("keeps a decimal medication cap while accepting an ordinary explicit window", () => {
    const parsed = parseSig("Take 1 tablet q12h max 0.5 tablets within 12 hours");
    expect(parsed.fhir.maxDosePerPeriod?.[0]).toMatchObject({
      numerator: { value: 0.5, unit: "tab" }, denominator: { value: 12, code: "h" }
    });
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
});

describe("registered topical spreading keeps administration site and cadence", () => {
  it("composes a qualitative manner, bilateral target and two event anchors", () => {
    const source = "Spread cream thinly over both elbows morning and evening; avoid broken skin";
    const parsed = parseSig(source);
    expect(parsed.fhir.site?.text?.toLowerCase()).toContain("elbow");
    expect(parsed.fhir.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBeUndefined();
    expect(parsed.fhir.additionalInstruction?.some(instruction => instruction.coding?.some(c => c.code === "420162004"))).toBe(true);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.longText.toLowerCase()).toContain("elbow");
    expect(parsed.longText.toLowerCase()).toContain("evening");
    expect(parsed.longText.toLowerCase()).not.toContain("on the morning");
  });
  it("does not convert a prohibition of spreading into a positive administration", () => {
    const parsed = parseSig("Do not spread cream on broken skin");
    expect(parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? [])
      .filter(action => action.predicate.lemma === "spread")
      .every(action => action.polarity === AdvicePolarity.Negate)).toBe(true);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBeUndefined();
  });
});

describe("qualitative application manner does not fabricate positive thinness", () => {
  it("preserves a thick-layer instruction without assigning thin-layer coding or a numerical dose", () => {
    const source = "Apply a thick layer of ointment to the rash twice daily";
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBeUndefined();
    expect(parsed.fhir.additionalInstruction?.some(i => i.coding?.some(c => c.code === "420162004"))).not.toBe(true);
    expect(parsed.fhir.additionalInstruction?.some(i => i.coding?.some(c => c.code === "246703001"))).toBe(true);
    expect(parsed.longText.toLowerCase()).toContain("thick");
    expect(parsed.meta.canonical.clauses[0]?.rawText).toBe(source);
    expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
  it.each(["Do not spread cream thinly on the skin", "Do not apply a thin layer to the skin"])(
    "does not turn a negative application-manner directive into positive thin-layer coding: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.additionalInstruction?.some(i => i.coding?.some(c => c.code === "420162004"))).not.toBe(true);
    const spread = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? [])
      .filter(action => action.predicate.lemma === "spread" || action.predicate.lemma === "apply");
    expect(spread.length).toBeGreaterThan(0);
    expect(spread.every(action => action.polarity === AdvicePolarity.Negate)).toBe(true);
  });
});

describe("device noun complements do not erase an alternative administration", () => {
  it.each(["inhaler", "metered dose inhaler"])("keeps both quantified branches with a %s complement", device => {
    const source = `Either inhale two puffs from ${device} or nebulize 2.5 mg, not both; rinse mouth after whichever is used`;
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([2, 2.5]);
    expectSelectedAlternativePair(parsed.items.map(item => item.fhir));
    expect(parsed.items[0]?.fhir.method?.text?.toLowerCase()).toContain("inhale");
    expect(parsed.items[1]?.fhir.method?.text?.toLowerCase()).toContain("nebulize");
    expect(parsed.longText.toLowerCase()).toContain("inhaler");
    expect(parsed.longText.toLowerCase()).toContain(" or ");
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.meta.canonical.clauses.some(c => c.instructionGraph?.actions.some(a => a.predicate.lemma === "rinse_mouth"))).toBe(true);
  });
});

describe("mixing complement ownership survives unknown terminology and FHIR", () => {
  it.each(["applesauce", "yogurt", "frozzlebloop"])("keeps the source-backed mixing medium %s visible without inventing a dose", medium => {
    const source = `crush tablet and mix with ${medium}, swallow immediately, do not chew`;
    const parsed = parseSig(source);
    const actions = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? []);
    expect(actions.map(a => a.predicate.lemma)).toEqual(expect.arrayContaining(["crush", "mix", "swallow", "chew"]));
    const mix = actions.find(a => a.predicate.lemma === "mix");
    expect(mix?.args.some(a => a.text === medium &&
      [AdviceArgumentRole.Material, AdviceArgumentRole.Substance, AdviceArgumentRole.Object].indexOf(a.role) >= 0)).toBe(true);
    expect(actions.find(a => a.predicate.lemma === "chew")?.polarity).toBe(AdvicePolarity.Negate);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBeUndefined();
    expect(parsed.longText.toLowerCase()).toContain(medium);
    expect(parsed.longText.toLowerCase()).toContain("swallow");
    const r5 = toFhirR5Dosages(toDosageDetails([parsed.fhir]));
    expect(formatSig(r5, "long", { locale: "en" }).toLowerCase()).toContain(medium);
    expect(formatSig(r5, "long", { locale: "th" }).toLowerCase()).toContain(medium);
    if (medium === "frozzlebloop") {
      expect(mix?.args.find(a => a.text === medium)?.coding).toBeUndefined();
    }
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
  it("keeps a mixing instrument visible without coding it as a known liquid", () => {
    const parsed = parseSig("mix with spoon, then swallow");
    const mix = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? []).find(a => a.predicate.lemma === "mix");
    expect(mix?.args.some(a => /spoon/iu.test(a.text))).toBe(true);
    expect(mix?.args.some(a => a.conceptId === "water" || a.conceptId === "clean-water")).toBe(false);
    expect(parsed.longText.toLowerCase()).toContain("spoon");
    expect(parsed.longText.toLowerCase()).toContain("swallow");
  });
});

describe("Boolean condition constituents own their internal coordination boundaries", () => {
  it.each([
    ["Take 1 tab BID only if SBP > 160 and HR >= 60", "all"],
    ["Take 1 tab BID only if SBP > 160 or HR >= 60", "any"]
  ])("does not reparse a typed Boolean connective as two regimens: %s", (source, kind) => {
    const plan = createBoundaryPlan(source, undefined, { trace: true });
    expect(plan.segments).toHaveLength(1);
    expect(plan.metrics.clauseProbes).toBe(1);
    const selected = plan.selectedHpsgSign?.synsem;
    expect(selected?.cont.utterance).toBeUndefined();
    expect(selected?.head.dose?.value).toBe(1);
    expect(selected?.cont.clinicalAdjunct?.condition).toMatchObject({ kind, conditions: [
      { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
      { kind: "measurement", name: "hr", operation: "ge", value: 60 }
    ] });
    const parsed = parseSig(source);
    expect(getDosageCondition(parsed.fhir)).toMatchObject({ kind, conditions: [
      { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
      { kind: "measurement", name: "hr", operation: "ge", value: 60 }
    ] });
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(parsed.fhir.asNeeded).not.toBe(true);
  });
  it("does not consume an actual disjunctive administration outside a condition", () => {
    const parsed = parseSig("Take 1 tablet at 08:00 or 2 tablets at 20:00");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.timeOfDay)).toEqual([["08:00:00"], ["20:00:00"]]);
    expectSelectedAlternativePair(parsed.items.map(item => item.fhir));
  });
});


describe("procedure-local immediacy does not create a medication stat dose", () => {
  it.each([
    "Should not lie down immediately after taking medication",
    "Lie down immediately",
    "Do not drink water immediately after taking medication"
  ])("attaches the adverb to its procedural action, not the regimen: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.timing?.repeat?.when ?? []).not.toContain("IMD");
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0]?.rawText).toBe(source);
    expect(parsed.fhir.text).toBeTruthy();
  });
  it("retains an explicitly immediate medication administration", () => {
    const parsed = parseSig("Take 1 tablet immediately");
    expect(parsed.fhir.timing?.repeat?.when).toContain("IMD");
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({value: 1, unit: "tab"});
  });
});

describe("open-ended patient outcome conditions remain typed without invented calendar dates", () => {
  it.each([
    ["Take one tablet daily until itching resolves, then stop unless rash returns", "Until itching resolves"],
    ["Take one tablet daily until the rash resolves", "Until rash resolves"],
    ["Apply cream daily until redness improves", "Until redness improves"]
  ])("retains the independently unknown clinical course end: %s", (source, expected) => {
    const parsed = parseSig(source);
    expect(parsed.fhir.timing?.repeat?.boundsPeriod?.end).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?.frequency).toBe(1);
    expect(parsed.fhir.additionalInstruction?.some(item =>
      item.text === expected && !(item.coding?.length)
    )).toBe(true);
    expect(parsed.fhir.site?.text).not.toBe("rash");
    expect(parsed.meta.leftoverText).toBeUndefined();
    const strict = toFhirR5Dosages(toDosageDetails([parsed.fhir]));
    expect(strict[0]?.additionalInstruction?.some(item =>
      item.text === expected && !(item.coding?.length)
    )).toBe(true);
    expect(strict[0]?.timing?.repeat?.boundsPeriod?.end).toBeUndefined();
  });
});

describe("clinical execution adversarial source keeps patient intent and dose identity", () => {
  it("never schedules a second evening insulin injection from a HOLD-only daypart object", () => {
    const source = "Inject 5 units before breakfast and 8 units before dinner; " +
      "hold only the evening dose if glucose below 70.";
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([5, 8]);
    expect(parsed.items.map(item => item.fhir.timing?.repeat?.when))
      .toEqual([["ACM"], ["ACV"]]);
    const actual = nextDueDoses(parsed, {
      from: "2026-10-24T06:00:00+07:00",
      orderedAt: "2026-10-24T06:00:00+07:00",
      timeZone: "Asia/Bangkok",
      eventClock: { ACM: "07:30", ACV: "18:30", EVE: "20:00" },
      limit: 4
    });
    expect(actual).toEqual([
      "2026-10-24T07:30:00+07:00",
      "2026-10-24T18:30:00+07:00",
      "2026-10-25T07:30:00+07:00",
      "2026-10-25T18:30:00+07:00"
    ]);
    expect(parsed.items[1].meta.canonical.clauses[0]?.rawText)
      .toContain("hold only the evening dose");
    expect(parsed.items[0].meta.canonical.clauses[0]?.rawText)
      .not.toContain("glucose");
    expect(getDosageCondition(parsed.items[0].fhir)).toBeUndefined();
    expect(getDosageCondition(parsed.items[1].fhir)).toMatchObject({
      kind: "not", condition: {
        kind: "measurement", name: "glucose", operation: "lt", value: 70
      }
    });
    expect(nextDueDoses(parsed.items[1].fhir, {
      from: "2026-10-24T06:00:00+07:00",
      orderedAt: "2026-10-24T06:00:00+07:00",
      timeZone: "Asia/Bangkok", eventClock: { ACV: "18:30" },
      evaluateCondition: () => false, limit: 2
    })).toEqual([]);
    const strict = toFhirR5Dosages(toDosageDetails(parsed.items.map(item => item.fhir)));
    expect(strict.map(row => row.timing?.repeat?.when)).toEqual([["ACM"], ["ACV"]]);
    expect(getDosageCondition(strict[1])).toEqual(getDosageCondition(parsed.items[1].fhir));
  });

  it.each([
    ["hold only the evening dose", "glucose below 70", "lt"],
    ["hold the evening dose", "glucose below 70", "lt"],
    ["hold evening dose", "glucose <70", "lt"],
    ["hold evening dose", "glucose <=70", "le"],
    ["omit evening dose", "glucose below 70", "lt"],
    ["skip evening dose", "glucose below 70", "lt"],
    ["withhold evening dose", "glucose below 70", "lt"]
  ] as const)("composes a typed withholding action as the inverse evening-only guard: %s if %s",
    (verb, measurement, operator) => {
      const parsed = parseSig(
        "Inject 5 units before breakfast and 8 units before dinner; " + verb + " if " + measurement
      );
      expect(parsed.items).toHaveLength(2);
      const [morning, evening] = parsed.items.map(item => item.fhir);
      expect([morning, evening].map(row =>
        row.doseAndRate?.[0]?.doseQuantity?.value
      )).toEqual([5, 8]);
      expect([morning, evening].map(row =>
        row.timing?.repeat?.when
      )).toEqual([["ACM"], ["ACV"]]);
      expect(getDosageCondition(morning)).toBeUndefined();
      const guard = getDosageCondition(evening);
      expect(guard).toMatchObject({
        kind: "not", condition: {
          kind: "measurement", name: "glucose",
          operation: operator, value: 70
        }
      });
      expect(getDosageCondition(
        toFhirR5Dosages(toDosageDetails([morning, evening]))[1]
      )).toEqual(guard);
      const opts = {
        from: "2026-10-24T06:00:00+07:00",
        orderedAt: "2026-10-24T06:00:00+07:00",
        timeZone: "Asia/Bangkok",
        eventClock: { ACV: "18:30" },
        limit: 2
      } as const;
      expect(nextDueDoses(evening, {
        ...opts,
        evaluateCondition: condition =>
          evaluateMedicationCondition(condition, { glucose: 60 })
      })).toEqual([]);
      expect(nextDueDoses(evening, {
        ...opts,
        evaluateCondition: condition =>
          evaluateMedicationCondition(condition, { glucose: 100 })
      })).toHaveLength(2);
    }
  );

  it.each([
    ["Take 1 tablet every morning; hold if fasting blood glucose <70 mg/dL", "fasting blood glucose", "lt", "MORN"],
    ["Give 2 mg IV daily; hold if ANC below 1000", "anc", "lt", undefined],
    ["Take 1 tab BID; omit if blood glucose below 70", "blood glucose", "lt", undefined],
    ["Take 1 tab daily; withhold if glucose below 70", "glucose", "lt", undefined]
  ] as const)("licenses an omitted medication-dose object under HPSG action valence: %s",
    (source, name, operation, daypart) => {
      const parsed = parseSig(source);
      expect(parsed.items).toHaveLength(1);
      const [dosage] = parsed.items.map(item => item.fhir);
      expect(dosage.doseAndRate?.[0]?.doseQuantity?.value).toBeGreaterThan(0);
      if (daypart) expect(dosage.timing?.repeat?.when).toEqual([daypart]);
      const condition = getDosageCondition(dosage);
      expect(condition).toMatchObject({
        kind: "not", condition: {
          kind: "measurement", name, operation
        }
      });
      expect(getDosageCondition(toFhirR5Dosages(toDosageDetails([dosage]))[0]))
        .toEqual(condition);
    }
  );

  it("keeps a physical hold object outside the executable medication guard", () => {
    const parsed = parseSig("Hold your breath if blood pressure below 80");
    expect(parsed.items).toHaveLength(1);
    expect(getDosageCondition(parsed.items[0].fhir)).toBeUndefined();
    expect(parsed.items[0].fhir.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].rawText)
      .toContain("Hold your breath");
  });

  it.each([
    "Take 1 tablet daily; do not withhold the dose if glucose below 70",
    "Take 1 tablet daily; do not hold the dose if glucose below 70",
    "Take 1 tablet daily; keep the dose if glucose below 70",
    "Take 1 tablet daily; hold your breath if pulse below 60",
    "Take 1 tablet daily; hold the inhaler if glucose below 70"
  ])("does not turn negative or physical retention into a medication-withholding guard: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    const row = parsed.items[0].fhir;
    expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(getDosageCondition(row)).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
  });

  it("reuses typed withholding valence for a newly configured action without a surface rule", () => {
    const parsed = parseSig("Take 1 tablet daily; defer if pulse below 55", {
      instructionActionMap: {
        defer: {
          code: "institution-defer-dose",
          semanticClass: "course",
          display: "Defer",
          procedural: true,
          argumentParser: "object-duration",
          realizer: "object-duration",
          argumentParserConfig: { medicationConditionEffect: "withhold" }
        }
      }
    });
    expect(parsed.items).toHaveLength(1);
    const condition = getDosageCondition(parsed.items[0].fhir);
    expect(condition).toMatchObject({
      kind: "not", condition: {
        kind: "measurement", name: "pulse", operation: "lt", value: 55
      }
    });
    expect(getDosageCondition(toFhirR5Dosages(toDosageDetails([parsed.items[0].fhir]))[0]))
      .toEqual(condition);
  });

  it.each([
    ["blood sugar is under 70", "blood sugar", "lt", 70],
    ["pulse is no less than 55", "pulse", "ge", 55],
    ["ANC is no more than 1000", "anc", "le", 1000]
  ] as const)("shares the complete comparison grammar in a conditional withholding action: %s",
    (comparison, name, operation, value) => {
      const parsed = parseSig("Take 1 tablet daily; hold if " + comparison);
      expect(parsed.items).toHaveLength(1);
      const condition = getDosageCondition(parsed.items[0].fhir);
      expect(condition).toMatchObject({
        kind: "not", condition: { kind: "measurement", name, operation, value }
      });
      expect(parsed.items[0].fhir.timing?.repeat)
        .toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  );

  it.each([
    ["not less than", "ge", [false, true, true]],
    ["not below", "ge", [false, true, true]],
    ["not under", "ge", [false, true, true]],
    ["not more than", "le", [true, true, false]],
    ["not greater than", "le", [true, true, false]],
    ["not above", "le", [true, true, false]],
    ["not over", "le", [true, true, false]]
  ] as const)("interprets the full English measurement comparison: SBP %s 100", (wording, operation, expected) => {
    const source = "Take 1 tablet daily only if SBP " + wording + " 100";
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    const condition = getDosageCondition(parsed.items[0].fhir)!;
    expect(condition).toMatchObject({ kind: "measurement", name: "sbp", operation, value: 100 });
    for (const [index, measured] of [90, 100, 110].entries()) {
      expect(evaluateMedicationCondition(condition, { sbp: measured })).toBe(expected[index]);
    }
    const reopened = toFhirR5Dosages(parsed.fhirNext)[0];
    expect(getDosageCondition(reopened)).toEqual(condition);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["hold", "omit", "skip", "withhold"])(
    "composes a fronted conditional with the withholding action daughter: %s", verb => {
      const source = "Take 1 tablet daily; if pulse below 55, " + verb + " the dose";
      const parsed = parseSig(source);
      expect(parsed.items).toHaveLength(1);
      const row = parsed.items[0].fhir;
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(getDosageCondition(row)).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: "pulse", operation: "lt", value: 55 }
      });
    }
  );

  it.each([
    ["hold only the morning dose", [true, false]],
    ["hold only the evening dose", [false, true]],
    ["withhold both doses", [true, true]],
    ["omit all doses", [true, true]]
  ] as const)("binds the withholding condition to its explicit dosage target: %s", (instruction, guarded) => {
    const source = "Inject 5 units before breakfast and 8 units before dinner; " +
      instruction + " if glucose below 70";
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(2);
    const rows = parsed.items.map(item => item.fhir);
    expect(rows.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([5, 8]);
    expect(rows.map(row => row.timing?.repeat?.when)).toEqual([["ACM"], ["ACV"]]);
    expect(rows.map(row => Boolean(getDosageCondition(row)))).toEqual([...guarded]);
    rows.forEach((row, index) => {
      if (guarded[index]) expect(getDosageCondition(row)).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: "glucose", operation: "lt", value: 70 }
      });
    });
    const roundtrip = toFhirR5Dosages(toDosageDetails(rows));
    expect(roundtrip.map(getDosageCondition)).toEqual(rows.map(getDosageCondition));
  });

  it.each([
    ["omit breakfast dose", [true, false]],
    ["skip breakfast dose", [true, false]],
    ["hold breakfast dose", [true, false]],
    ["omit dinner dose", [false, true]],
    ["skip dinner dose", [false, true]]
  ] as const)("binds a meal-named dose slot to its matching insulin administration: %s",
    (instruction, guarded) => {
      const source = "Inject 5 units before breakfast and 8 units before dinner; " +
        instruction + " if glucose below 80";
      const parsed = parseSig(source);
      expect(parsed.items).toHaveLength(2);
      expect(parsed.input).toBe(source);
      expect(parsed.meta.leftoverText).toBeUndefined();
      expect(parsed.warnings).toEqual([]);
      const rows = parsed.items.map(item => item.fhir);
      expect(rows.map(row => row.doseAndRate?.[0]?.doseQuantity))
        .toMatchObject([{ value: 5, unit: "U" }, { value: 8, unit: "U" }]);
      expect(rows.map(row => row.timing?.repeat?.when)).toEqual([["ACM"], ["ACV"]]);
      const conditions = rows.map(getDosageCondition);
      conditions.forEach((condition, index) => {
        if (!guarded[index]) {
          expect(condition).toBeUndefined();
          return;
        }
        expect(condition).toMatchObject({
          kind: "not", condition: {
            kind: "measurement", name: "glucose", operation: "lt", value: 80
          }
        });
      });

      const strictR5 = toFhirR5Dosages(toDosageDetails(rows));
      expect(strictR5.map(getDosageCondition)).toEqual(conditions);
      const r6Components = parsed.fhirNext.step.flatMap(step => step.component);
      expect(r6Components).toHaveLength(2);
      expect(r6Components.map(component => Boolean(component.condition?.length)))
        .toEqual([...guarded]);
      r6Components.forEach((component, index) => {
        if (guarded[index]) expect(component.condition?.[0]?.text).toBe("unless glucose < 80.");
      });
    }
  );

  it.each([
    "Skip breakfast if glucose below 80",
    "Skip breakfast meal if glucose below 80",
    "Omit salt if glucose below 80",
    "Omit dinner reservation if glucose below 80",
    "Hold your breath if glucose below 80"
  ])("does not license a medication-withholding guard for a non-dose object: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.input).toBe(source);
    expect(parsed.items.some(item =>
      getDosageCondition(item.fhir)?.kind === "not"
    )).toBe(false);
    expect(parsed.items.flatMap(item =>
      item.meta.canonical.clauses[0]?.clinicalAdjuncts?.evidence ?? []
    ).some(evidence => evidence.rule === "hpsg.cx.medication-withholding-conditional"))
      .toBe(false);
    const publicParsed = parseBatch(source), saved = JSON.stringify(publicParsed);
    for (const input of [publicParsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(publicParsed.fhir, publicParsed.course))),
      JSON.parse(JSON.stringify(publicParsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      for (const member of course.stages.flatMap(stage => stage.administrations)) {
        expect(member.amounts ?? []).toEqual([]);
        expect(member.schedule?.recurrence).toBeUndefined();
        expect(member.predicate).toBeUndefined();
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(publicParsed)).toBe(saved);
  });

  it("leaves independent PRN and positive administration conditions unchanged", () => {
    const prn = parseSig("Take 1 tablet q6h PRN pain");
    expect(prn.fhir.asNeeded).toBe(true);
    expect(prn.fhir.asNeededFor?.[0]?.text).toMatch(/pain/iu);
    expect(getDosageCondition(prn.fhir)).toBeUndefined();

    const positive = parseSig("Take 1 tablet only if glucose above 80");
    expect(positive.fhir.asNeeded).not.toBe(true);
    expect(getDosageCondition(positive.fhir)).toMatchObject({
      kind: "measurement", name: "glucose", operation: "gt", value: 80
    });
  });

  it("keeps explicit positive-only-if dosing positive instead of reversing it", () => {
    const parsed = parseSig(
      "Inject 5 units before breakfast and 8 units before dinner only if glucose above 70"
    );
    expect(parsed.items).toHaveLength(2);
    expect(getDosageCondition(parsed.items[0].fhir)).toBeUndefined();
    expect(getDosageCondition(parsed.items[1].fhir)).toMatchObject({
      kind: "measurement", name: "glucose", operation: "gt", value: 70
    });
  });

  it("does not silently stop a right-eye q2h taper after 4 doses or lose the subsequent QID stage", () => {
    const source = "หยอดตาขวา 1 หยดทุก 2 ชั่วโมง 7 วัน แล้วลดเหลือวันละ 4 ครั้ง; " +
      "ตาซ้ายหยอด 1 หยดวันละ 2 ครั้ง";
    const parsed = parseSig(source, { locale: "th" });
    expect(parsed.items).toHaveLength(3);
    const [first, second, left] = parsed.items.map(item => item.fhir);
    expect([first.site?.text, second.site?.text, left.site?.text])
      .toEqual(["right eye", "right eye", "left eye"]);
    expect([first, second, left].map(row => row.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([1, 1, 1]);
    expect(first.timing?.repeat).toMatchObject({
      period: 2, periodUnit: "h", boundsDuration: { value: 7, code: "d" }
    });
    expect(first.timing?.repeat?.count).toBeUndefined();
    expect(second.timing?.repeat).toMatchObject({ frequency: 4, period: 1, periodUnit: "d" });
    expect(left.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const strict = toFhirR5Dosages(toDosageDetails([first, second, left]));
    // Whole-course R5 serializes parallel stages in effective stage order:
    // left-eye BID begins concurrently with OD q2h, while OD QID starts
    // later. Assert site/cadence identity, not incidental array ordering.
    expect(strict.filter(row => row.site?.text === "right eye")
      .map(row => row.timing?.repeat?.frequency)).toEqual([undefined, 4]);
    expect(strict.filter(row => row.site?.text === "left eye")
      .map(row => row.timing?.repeat?.frequency)).toEqual([2]);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("does not reinterpret unanchored cycle DAY ORDINALS as additional medication doses", () => {
    for (const source of [
      "1 tablet on days 1, 8 and 15 of every 28-day cycle",
      "Administer 1 tablet on days 1, 8 and 15 of each 28-day cycle; " +
        "hold on day 8 if neutrophils below threshold."
    ]) {
      const parsed = parseSig(source);
      expect(parsed.items).toHaveLength(1);
      expect(parsed.items[0]?.fhir.doseAndRate?.[0]?.doseQuantity)
        .toMatchObject({ value: 1, unit: "tab" });
      expect(parsed.items[0]?.fhir.doseAndRate?.length).toBe(1);
      expect(parsed.items[0]?.fhir.text).toContain("days 1, 8 and 15");
      // Without a supplied cycle anchor these ordinal days are NOT separate
      // executable doses. Preserve the clinically useful original wording.
      expect(parsed.items[0]?.fhir.timing?.repeat?.timeOfDay).toBeUndefined();
      expect(parsed.items[0]?.fhir.additionalInstruction?.some(advice =>
        /days 1, 8 and 15/u.test(advice.text ?? "")
      )).toBe(true);
      expect(parsed.warnings).toEqual(expect.arrayContaining([
        expect.stringContaining("Unresolved schedule: cycle")
      ]));
      const issues = lintSig(source).issues;
      expect(issues?.some(issue => issue.message.startsWith("Unresolved schedule: cycle"))).toBe(true);
    }
  });
});


describe("Parkinson movement-disorder dosing near-neighbors", () => {
  it("keeps a fixed daytime regimen and a separate optional bedtime half-dose", () => {
    const source = "Take 1 tablet at 07:00, 11:00, 15:00 and 19:00; take an extra half tablet at bedtime if symptoms worsen.";
    const parsed = parseSig(source);
    expect(parsed.input).toBe(source);
    const dosages = parsed.items.map(item => item.fhir);
    expect(dosages.some(dosage => {
      const quantity = dosage.doseAndRate?.[0]?.doseQuantity;
      return quantity?.value === 1 && quantity.unit === "tab" &&
        ["07:00:00", "11:00:00", "15:00:00", "19:00:00"]
          .every(clock => dosage.timing?.repeat?.timeOfDay?.includes(clock));
    })).toBe(true);
    expect(dosages.some(dosage => {
      const quantity = dosage.doseAndRate?.[0]?.doseQuantity;
      return quantity?.value === 0.5 && quantity.unit === "tab" &&
        dosage.timing?.repeat?.when?.includes("HS") &&
        (dosage.asNeeded === true || Boolean(getDosageCondition(dosage)));
    })).toBe(true);
  });
});


describe("Parkinson week-phase and real administration execution oracles", () => {
  const orderedAt = "2026-11-02T00:00:00+07:00";
  const base = {
    timeZone: "Asia/Bangkok",
    orderedAt,
    eventClock: {
      WAKE: "06:30", MORN: "08:00", NOON: "12:00",
      EVE: "18:00", HS: "22:00",
      CM: "08:00", CD: "12:30", CV: "18:30"
    },
    // Institution-configured postmeal delays. Event clocks are meal times,
    // not pre-offset administration times; avoid a false 08:00/12:30 oracle.
    mealOffsets: { PCM: 30, PCD: 30, PCV: 30, PC: 30 }
  };
  const dueTimes = (parsed: ReturnType<typeof parseBatch>, date: string): string[] =>
    nextDueDoses(parsed, {
      ...base, from: date + "T00:00:00+07:00", limit: 16
    }).filter(timestamp => timestamp.slice(0, 10) === date)
      .map(timestamp => timestamp.slice(11, 16));
  const total = (parsed: ReturnType<typeof parseBatch>, days: number): number =>
    calculateTotalUnits({
      ...base, from: orderedAt, dosage: parsed,
      durationValue: days, durationUnit: "d"
    }).totalUnits;

  it.each([
    {
      input: "Take 1 tablet at 07:00, 11:00 and 15:00 for week 1; add a 19:00 dose from week 2.",
      first: ["07:00", "11:00", "15:00"],
      later: ["07:00", "11:00", "15:00", "19:00"],
      total21: 77
    },
    {
      input: "Take 1 tablet upon waking and 1 tablet at bedtime for a week, then add a noon dose.",
      first: ["06:30", "22:00"],
      later: ["06:30", "12:00", "22:00"],
      total21: 56
    },
    {
      input: "Take 1 tablet three times daily at 07:00, 13:00 and 19:00, but add half a tablet at 22:00 only from the second week.",
      first: ["07:00", "13:00", "19:00"],
      later: ["07:00", "13:00", "19:00", "22:00"],
      total21: 70
    }
  ])("only activates added Parkinson doses from the prescribed second week: $input", ({
    input, first, later, total21
  }) => {
    const parsed = parseBatch(input);
    expect(parsed.fhirNext.step).toHaveLength(2);
    expect(parsed.input).toBe(input);
    for (const regimen of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const day = (date: string) => nextDueDoses(regimen, { ...base,
        from: date + "T00:00:00+07:00", limit: 16
      }).filter(timestamp => timestamp.startsWith(date))
        .map(timestamp => timestamp.slice(11, 16));
      expect(day("2026-11-02")).toEqual(first);
      expect(day("2026-11-09")).toEqual(later);
      expect(day("2026-11-16")).toEqual(later);
      const total = calculateTotalUnits({
        dosage: regimen, ...base, from: orderedAt,
        durationValue: 21, durationUnit: "d"
      });
      expect(total.totalUnits).toBe(total21);
    }
  });

  it("executes distinct week 1, week 2 and week 3 dose/clock regimens", () => {
    const parsed = parseBatch("Week 1: take half a tablet at 08:00 and 20:00. Week 2: take 1 tablet at 08:00 and 20:00. Week 3 onwards: take 1 tablet at 08:00, 14:00 and 20:00.");
    expect(parsed.fhirNext.step).toHaveLength(3);
    expect(parsed.fhir.map(item => item.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([0.5, 1, 1]);
    expect(dueTimes(parsed, "2026-11-02")).toEqual(["08:00", "20:00"]);
    expect(dueTimes(parsed, "2026-11-09")).toEqual(["08:00", "20:00"]);
    expect(dueTimes(parsed, "2026-11-16")).toEqual(["08:00", "14:00", "20:00"]);
    expect(total(parsed, 21)).toBe(42);
  });

  it("retains the half-tablet bedtime administration on each ordinary day", () => {
    const parsed = parseBatch("Take 1 tablet after breakfast and lunch, then half a tablet at bedtime.");
    expect(parsed.fhir.some(item => item.doseAndRate?.[0]?.doseQuantity?.value === 0.5 &&
      item.timing?.repeat?.when?.includes("HS"))).toBe(true);
    expect(dueTimes(parsed, "2026-11-02")).toEqual(["08:30", "13:00", "22:00"]);
    expect(dueTimes(parsed, "2026-11-09")).toEqual(["08:30", "13:00", "22:00"]);
    expect(total(parsed, 7)).toBe(17.5);
  });

  it("attaches the smaller afternoon dose to the afternoon clock", () => {
    const parsed = parseBatch("Take 1 tablet 30 minutes before breakfast, half a tablet at 15:00 and 1 tablet at bedtime.");
    expect(parsed.fhir.some(item => item.doseAndRate?.[0]?.doseQuantity?.value === 0.5 &&
      item.timing?.repeat?.timeOfDay?.includes("15:00:00"))).toBe(true);
    expect(dueTimes(parsed, "2026-11-02")).toEqual(["07:30", "15:00", "22:00"]);
    expect(total(parsed, 7)).toBe(17.5);
  });

  it("ends both morning and bedtime courses after their two seven-day phases", () => {
    const parsed = parseBatch("Take half a tablet in the morning and one tablet at bedtime for 7 days, then one tablet in the morning and one tablet at bedtime for 7 days.");
    expect(parsed.fhirNext.step).toHaveLength(2);
    expect(dueTimes(parsed, "2026-11-02")).toEqual(["08:00", "22:00"]);
    expect(dueTimes(parsed, "2026-11-09")).toEqual(["08:00", "22:00"]);
    expect(dueTimes(parsed, "2026-11-16")).toEqual([]);
    expect(total(parsed, 21)).toBe(24.5);
  });

  it("keeps a later conditional half-tablet bedtime dose independent of a scheduled waking-hours interval", () => {
    const input = "Take 1 tablet every 4 hours while awake; take an extra half tablet at bedtime only if symptoms persist.";
    const parsed = parseBatch(input);
    expect(parsed.fhirNext.step).toHaveLength(1);
    expect(parsed.fhir).toHaveLength(2);
    const regular = parsed.fhir.find(row => row.doseAndRate?.[0]?.doseQuantity?.value === 1);
    const extra = parsed.fhir.find(row => row.doseAndRate?.[0]?.doseQuantity?.value === 0.5);
    expect(regular?.timing?.repeat).toMatchObject({ period: 4, periodUnit: "h" });
    expect(regular?.timing?.repeat?.extension).toContainEqual(
      expect.objectContaining({ url: expect.stringContaining("urn:ezmedicationinput:StructureDefinition:medication-timing-event-window") })
    );
    expect(regular?.asNeeded).not.toBe(true);
    expect(regular?.timing?.repeat?.when).toBeUndefined();
    expect(extra?.timing?.repeat?.when).toContain("HS");
    expect(extra?.asNeeded === true || Boolean(getDosageCondition(extra!))).toBe(true);
    const expected = ["06:30", "10:30", "14:30", "18:30", "22:00"];
    const strict = toFhirR5Dosages(parsed.fhirNext);
    for (const regimen of [parsed.fhirNext, strict]) {
      expect(nextDueDoses(regimen, { ...base, from: orderedAt, limit: 5 })
        .map(timestamp => timestamp.slice(11, 16))).toEqual(expected);
      const total = calculateTotalUnits({
        dosage: regimen, ...base, from: orderedAt,
        durationValue: 7, durationUnit: "d"
      });
      expect(total.totalUnits).toBe(31.5);
      expect(total.quantityKind).toBe("maximum");
    }
    expect(parsed.input).toBe(input);
  });

  it("round-trips a typed waking-hour interval without turning the window into a single WAKE dose", () => {
    const input = "Take 1 tablet every 3 hours while awake.";
    const parsed = parseBatch(input);
    const direct = parsed.fhir[0];
    expect(direct.timing?.repeat?.when).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0]?.schedule?.eventWindow)
      .toEqual({ start: "WAKE", end: "HS" });
    const windowExtension = direct.timing?.repeat?.extension?.find(part =>
      part.url.endsWith("urn:ezmedicationinput:StructureDefinition:medication-timing-event-window")
    );
    expect(windowExtension?.extension).toEqual([
      { url: "start", valueCode: "WAKE" },
      { url: "end", valueCode: "HS" }
    ]);
    expect(fromFhirDosage(direct).meta.canonical.clauses[0]?.schedule?.eventWindow)
      .toEqual({ start: "WAKE", end: "HS" });
    const strict = toFhirR5Dosages(parsed.fhirNext);
    expect(fromFhirDosage(strict[0]).meta.canonical.clauses[0]?.schedule?.eventWindow)
      .toEqual({ start: "WAKE", end: "HS" });
    expect(dueTimes(parsed, "2026-11-02"))
      .toEqual(["06:30", "09:30", "12:30", "15:30", "18:30", "21:30"]);
    expect(nextDueDoses(strict, { ...base,
      from: "2026-11-02T00:00:00+07:00", limit: 6
    }).map(ts => ts.slice(11, 16))).toEqual([
      "06:30", "09:30", "12:30", "15:30", "18:30", "21:30"
    ]);
    expect(total(parsed, 7)).toBe(42);
    expect(parsed.input).toBe(input);
  });

  it("keeps a punctual waking-time dose distinct from a recurring waking-hours window", () => {
    const parsed = parseBatch("Take 1 tablet on waking.");
    expect(parsed.fhir[0]?.timing?.repeat?.when).toEqual(["WAKE"]);
    expect(parsed.meta.canonical.clauses[0]?.schedule?.eventWindow).toBeUndefined();
    expect(dueTimes(parsed, "2026-11-02")).toEqual(["06:30"]);
  });

  it("keeps an awake-window eye-drop phase separate from a subsequent unrestricted QID phase", () => {
    const parsed = parseBatch("1 drop od q2h while awake x2d then qid x5d");
    const strictR5 = toFhirR5Dosages(parsed.fhirNext);
    expect(parsed.fhirNext.step).toHaveLength(2);
    expect(parsed.fhirNext.step[0]?.component[0]?.timing?.repeat).toMatchObject({
      period: 2, periodUnit: "h"
    });
    expect(parsed.fhirNext.step[0]?.component[0]?.timing?.repeat?.extension)
      .toContainEqual(expect.objectContaining({
        url: expect.stringContaining("urn:ezmedicationinput:StructureDefinition:medication-timing-event-window")
      }));
    expect(parsed.fhirNext.step[1]?.component[0]?.timing?.repeat).toMatchObject({
      frequency: 4, period: 1, periodUnit: "d"
    });
    expect(parsed.fhirNext.step[1]?.component[0]?.timing?.repeat?.extension
      ?.some(item => item.url.endsWith("urn:ezmedicationinput:StructureDefinition:medication-timing-event-window")))
      .not.toBe(true);
    for (const regimen of [parsed.fhirNext, strictR5]) {
      const day = (date: string) => nextDueDoses(regimen, { ...base,
        from: date + "T00:00:00+07:00", limit: 12
      }).filter(time => time.startsWith(date)).map(time => time.slice(11, 16));
      expect(day("2026-11-02")).toEqual([
        "06:30", "08:30", "10:30", "12:30", "14:30", "16:30", "18:30", "20:30"
      ]);
      expect(day("2026-11-04")).toEqual(["08:00", "12:00", "16:00", "20:00"]);
      expect(day("2026-11-09")).toEqual([]);
      expect(calculateTotalUnits({
        dosage: regimen, ...base, from: orderedAt,
        durationValue: 8, durationUnit: "d"
      }).totalUnits).toBe(36);
    }
  });

  it("executes q3h only inside configured waking hours, not overnight", () => {
    const parsed = parseBatch("Take 1 tablet every 3 hours while awake.");
    expect(dueTimes(parsed, "2026-11-02"))
      .toEqual(["06:30", "09:30", "12:30", "15:30", "18:30", "21:30"]);
    expect(total(parsed, 7)).toBe(42);
  });

  it("keeps Thai explicitly labelled weeks distinct without doubling doses", () => {
    const parsed = parseBatch("สัปดาห์ที่ 1 กินครึ่งเม็ดเวลา 07:00 และ 19:00 สัปดาห์ที่ 2 กิน 1 เม็ดเวลา 07:00 และ 19:00");
    expect(parsed.fhirNext.step).toHaveLength(2);
    expect(parsed.fhir.map(item => item.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([0.5, 1]);
    expect(dueTimes(parsed, "2026-11-02")).toEqual(["07:00", "19:00"]);
    expect(dueTimes(parsed, "2026-11-09")).toEqual(["07:00", "19:00"]);
    expect(total(parsed, 14)).toBe(21);
  });

  it("interprets Thai thirty minutes as pre-meal offset, not total course", () => {
    const parsed = parseBatch("รับประทาน 1 เม็ดก่อนอาหารเช้า กลางวัน และเย็น 30 นาที");
    expect(parsed.fhir[0]?.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(dueTimes(parsed, "2026-11-02"))
      .toEqual(["07:30", "12:00", "18:00"]);
  });

  it("keeps independently labelled week-one and week-two fixed-clock plans", () => {
    const parsed = parseBatch("Week 1: take 1 tablet at 07:00, 12:00 and 17:00. Week 2: take 1 tablet at 07:00, 11:00, 15:00 and 19:00.");
    expect(parsed.fhirNext.step).toHaveLength(2);
    expect(dueTimes(parsed, "2026-11-02")).toEqual(["07:00", "12:00", "17:00"]);
    expect(dueTimes(parsed, "2026-11-09")).toEqual(["07:00", "11:00", "15:00", "19:00"]);
  });

  it("preserves the already correct clear numeric weekly taper", () => {
    const parsed = parseBatch("Take 0.5 tablet once daily for 7 days, then 0.5 tablet twice daily for 7 days, then 1 tablet twice daily.");
    expect(dueTimes(parsed, "2026-11-02")).toHaveLength(1);
    expect(dueTimes(parsed, "2026-11-09")).toHaveLength(2);
    expect(dueTimes(parsed, "2026-11-16")).toHaveLength(2);
    expect(total(parsed, 21)).toBe(24.5);
  });
});

describe("Thai sequential first dose cannot silently disappear", () => {
  it.each([
    "ทาน 2 เม็ด หลังจากนั้นทานอีก 1 เม็ดหลังครั้งแรกอย่างน้อย 1 สัปดาห์",
    "ทาน 2 เม็ด แล้วทานอีก 1 เม็ดหลังครั้งแรก 7 วัน"
  ])("preserves both independently stated quantities without inventing a precise minimum-delay date: %s", source => {
    const parsed = parseBatch(source);
    // The first administered amount must remain executable. The additional
    // after-first dose may be a separately structured dosage when executable,
    // or a typed conditional/relative action awaiting clinician review when
    // only a minimum delay is known. Do not manufacture an exact schedule.
    expect(parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity)
      .toMatchObject({ value: 2, unit: "tab" });
    expect(parsed.fhir[0]?.timing?.repeat?.boundsDuration).toBeUndefined();
    const typedSecondDose = parsed.fhir.some(row =>
      row.doseAndRate?.[0]?.doseQuantity?.value === 1
    ) || parsed.meta.canonical.clauses.some(clause =>
      clause.instructionGraph?.actions.some(action =>
        action.predicate.lemma === "take" &&
        action.args.some(arg => arg.role === "amount" && arg.quantity?.value === 1)
      )
    );
    expect(typedSecondDose).toBe(true);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(toFhirR5Dosages(parsed.fhirNext)[0]?.doseAndRate?.[0]?.doseQuantity)
      .toMatchObject({ value: 2, unit: "tab" });
    expect(parsed.input).toBe(source);
  });
});


describe("round52 live site and partial-direction previews", () => {
  it.each(["local-first", "preferred-first", "local-only"] as const)(
    "keeps the preferred site and every supplied coding for %s", (order) => {
      const local = { system: "https://example.org/site", code: "SITE-OD", id: "local-coding", version: "2026" };
      const right = { system: "http://snomed.info/sct", code: "1290032005", id: "right-coding", version: "2026" };
      const coding = order === "local-only" ? [local] : order === "local-first" ? [local, right] : [right, local];
      const r6: ReturnType<typeof toDosageDetails> = { step: [{ component: [{
        site: { concept: { coding } }, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: "d" } }
      }] }] };
      const expected = JSON.parse(JSON.stringify(r6));
      const rows = toFhirR5Dosages(r6);
      const cold = JSON.parse(JSON.stringify(rows));
      for (const input of [r6, cold]) {
        const before = JSON.parse(JSON.stringify(input));
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toMatch(/(?:^|[^0-9.])1 drop\b/u);
        expect(en).toContain(order === "local-only" ? "SITE-OD" : "right eye");
        if (order === "local-only") {
          expect(en).not.toMatch(/\b(?:right|left|both)\b|\beyes?\b/iu);
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(th).toContain("SITE-OD");
          expect(th).not.toMatch(/ตาขวา|ตาซ้าย|ตาทั้งสอง|ทั้งสองข้าง/u);
        } else {
          expect(en).not.toContain("SITE-OD");
          expect(en).not.toMatch(/left eye|both eyes|each eye|bilateral/iu);
          expect(en.match(/\b1 drop\b/gu)).toHaveLength(1);
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(th).toContain("ตาขวา");
          expect(th).not.toMatch(/ตาซ้าย|ตาทั้งสอง|ทั้งสองข้าง|ตาแต่ละข้าง/u);
          expect(th.match(/(?:^|[^\p{N}.])1 หยด(?=$|[\s.,;])/gu)).toHaveLength(1);
        }
        expect(input).toEqual(before);
      }
      expect(toDosageDetails(cold).step?.[0].component?.[0].site?.concept?.coding).toEqual(expected.step[0].component[0].site.concept.coding);
      expect(r6).toEqual(expected);
    }
  );

  it.each([false, true])("retains the live skin restriction with omitted label=%s", (omitLabel) => {
    const r6 = JSON.parse(JSON.stringify(parseBatch("Apply 1 g to skin where skin is red daily max 2 g/day").fhirNext)) as ReturnType<typeof toDosageDetails>;
    const site = r6.step![0].component![0].site!.concept!;
    if (omitLabel) delete site.text;
    const expectedSite = JSON.parse(JSON.stringify(site));
    const expected = JSON.parse(JSON.stringify(r6));
    const rows = JSON.parse(JSON.stringify(toFhirR5Dosages(r6)));
    for (const input of [r6, rows]) for (const locale of ["en", "th"] as const) {
      const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(preview).toContain("where skin is red");
      expect(preview).toMatch(locale === "en" ? /^Apply 1 g(?=\s)/u : /^ทาครั้งละ 1 g(?=\s)/u);
      expect(preview).toMatch(locale === "en"
        ? /(?:^|;\s*)maximum: 2 g per 1 day(?:$|[.;])/u
        : /(?:^|;\s*)สูงสุด 2 gต่อ 1 วัน(?:$|[.;])/u);
    }
    expect(toDosageDetails(rows).step?.[0].component?.[0].site?.concept).toEqual(expectedSite);
    expect(r6).toEqual(expected);
  });

  it.each([false, true])("keeps the condition and authored directions with live dose=%s", (liveDose) => {
    const authored = "Swallow 1 tablet whole";
    const currentDirections = (preview: string, locale: "en" | "th") => {
      const prefix = locale === "en" ? "Current: " : "ปัจจุบัน: ";
      if (!preview.startsWith(prefix)) return preview;
      const parts = preview.slice(prefix.length).split(locale === "en"
        ? "; original directions: " : "; ข้อความเดิม: ");
      expect(parts).toHaveLength(2);
      expect(parts[1]).toBe(authored);
      return parts[0];
    };
    const completeThreshold = /\bSBP > 160(?!\d|\.\d)/u;
    const positiveThreshold = {
      en: /only if SBP > 160(?!\d|\.\d)/u,
      th: /เฉพาะเมื่อ SBP > 160(?!\d|\.\d)/u,
    };
    expect("unless SBP > 160").not.toMatch(positiveThreshold.en);
    expect("เว้นแต่ SBP > 160").not.toMatch(positiveThreshold.th);
    for (const changed of ["SBP > 1600", "SBP > 160.5"])
      expect(changed).not.toMatch(completeThreshold);
    const condition = { kind: "measurement", name: "sbp", operation: "gt", value: 160, text: "SBP > 160" } as const;
    const sourceNote = { url: "urn:round54:B17-source-note", valueString: "retain authored annotation" };
    const row: Parameters<typeof setDosageCondition>[0] = { text: authored, extension: [sourceNote] };
    setDosageCondition(row, condition);
    if (liveDose) row.doseAndRate = [{ doseQuantity: { value: 2, unit: "tab" } }];
    const expected = JSON.parse(JSON.stringify(row));
    const r6 = toDosageDetails([row]);
    const reopened = JSON.parse(JSON.stringify(toFhirR5Dosages(r6)));
    for (const input of [[row], r6, reopened]) {
      const before = JSON.parse(JSON.stringify(input));
      for (const locale of ["en", "th"] as const) for (const mode of ["normalized", "roundtrip"] as const) for (const style of ["short", "long"] as const) {
        const preview = formatSig(input, style, { locale, realizationMode: mode });
        const current = currentDirections(preview, locale);
        expect(current).toMatch(positiveThreshold[locale]);
        if (liveDose) {
          const exactAmount = locale === "en" ? /^(?:(?:Use|Swallow) )?2 (?:tablets|tab)(?: PO| whole)?(?: orally)? only if SBP > 160[.]?$/u
            : /^(?:(?:ใช้ครั้งละ|ใช้|กลืน)\s*)?2 เม็ด(?: PO| ?ทั้งเม็ด)?(?: ทางปาก)? เฉพาะเมื่อ SBP > 160[.]?$/u;
          expect(locale === "en" ? "Use 12 tablets" : "ใช้ครั้งละ 12 เม็ด").not.toMatch(exactAmount);
          expect(locale === "en" ? "Use 1–2 tablets" : "ใช้ครั้งละ 1–2 เม็ด").not.toMatch(exactAmount);
          expect(locale === "en" ? "Use 2 tablets or 3 tablets only if SBP > 160."
            : "ใช้ครั้งละ 2 เม็ด หรือ 3 เม็ด เฉพาะเมื่อ SBP > 160.").not.toMatch(exactAmount);
          expect(current).toMatch(exactAmount);
          expect(current).not.toContain("1 tablet");
          expect(current).not.toContain("1 เม็ด");
        } else {
          expect(current).toBe(authored + (locale === "en"
            ? " only if SBP > 160." : " เฉพาะเมื่อ SBP > 160."));
          expect(preview).toBe(current);
        }
      }
      expect(input).toEqual(before);
    }
    expect(getDosageCondition(reopened[0])).toEqual(condition);
    expect(JSON.stringify(r6)).toContain(authored);
    expect(row).toEqual(expected);
    expect(r6.step?.[0].component?.[0].text).toBe(authored);
    expect(reopened[0].text).toBe(authored);
    expect(r6.step?.[0].component?.[0].extension).toEqual(expect.arrayContaining([sourceNote]));
    expect(reopened[0].extension).toEqual(expect.arrayContaining([sourceNote]));

    if (liveDose) {
      // An independently typed manner remains active beside the updated dose.
      // Conflicting unparsed source text above stays exact as source provenance.
      const typed: Parameters<typeof setDosageCondition>[0] = JSON.parse(JSON.stringify(
        toFhirR5Dosages(parseSig(authored).fhirNext)[0]
      ));
      setDosageCondition(typed, condition);
      typed.doseAndRate = [{ doseQuantity: { value: 2, unit: "tab" } }];
      typed.extension = [...(typed.extension ?? []), structuredClone(sourceNote)];
      const typedExpected = structuredClone(typed);
      const graph = structuredClone(typed.extension.find(extension =>
        extension.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph"));
      expect(graph).toBeDefined();
      const typedR6 = toDosageDetails([typed]);
      const typedReopened = JSON.parse(JSON.stringify(toFhirR5Dosages(typedR6)));
      for (const input of [[typed], typedR6, typedReopened]) {
        const before = structuredClone(input);
        for (const locale of ["en", "th"] as const) for (const mode of ["normalized", "roundtrip"] as const) for (const style of ["short", "long"] as const) {
          const preview = formatSig(input, style, { locale, realizationMode: mode });
          const current = currentDirections(preview, locale);
          expect(current).toMatch(positiveThreshold[locale]);
          const exactAmount = locale === "en" ? /^(?:(?:Use|Swallow) )?2 (?:tablets|tab)(?: PO| whole)?(?: orally)? only if SBP > 160[.]?$/u
            : /^(?:(?:ใช้ครั้งละ|ใช้|กลืน)\s*)?2 เม็ด(?: PO| ?ทั้งเม็ด)?(?: ทางปาก)? เฉพาะเมื่อ SBP > 160[.]?$/u;
          expect(locale === "en" ? "Use 12 tablets" : "ใช้ครั้งละ 12 เม็ด").not.toMatch(exactAmount);
          expect(locale === "en" ? "Use 1–2 tablets" : "ใช้ครั้งละ 1–2 เม็ด").not.toMatch(exactAmount);
          expect(locale === "en" ? "Use 2 tablets or 3 tablets only if SBP > 160."
            : "ใช้ครั้งละ 2 เม็ด หรือ 3 เม็ด เฉพาะเมื่อ SBP > 160.").not.toMatch(exactAmount);
          expect(current).toMatch(exactAmount);
          expect(current).not.toContain("1 tablet");
          expect(current).not.toContain("1 เม็ด");
          if (style === "long") expect(current).toContain(locale === "en" ? "whole" : "ทั้งเม็ด");
        }
        expect(input).toEqual(before);
      }
      expect(typed).toEqual(typedExpected);
      expect(typedR6.step?.[0].component?.[0].extension).toEqual(expect.arrayContaining([graph, sourceNote]));
      const savedSource = typedR6.extension?.find(extension =>
        extension.url === "urn:ezmedicationinput:StructureDefinition:medication-course-reconciliation-source");
      expect(savedSource).toBeDefined();
      const savedComponent = savedSource?.extension?.find(extension =>
        extension.url === "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details")
        ?.extension?.find(extension => extension.url === "component");
      expect(savedComponent?.extension).toContainEqual({ url: "text", valueString: typedExpected.text });
      expect(toDosageDetails(typedReopened).extension).toEqual(expect.arrayContaining([savedSource]));
      expect(typedReopened[0].extension).toEqual(expect.arrayContaining([graph, sourceNote]));
      expect(getDosageCondition(typedReopened[0])).toEqual(condition);
    }
  });
});


describe("round52 source-only and repeated-window preview ownership", () => {
  it("keeps an ordinary text-only R5 direction through the native preview route", () => {
    const row = { text: "Swallow 1 tablet whole", id: "authored-only", extension: [{ url: "https://example.org/annotation", valueString: "keep" }] };
    const before = JSON.parse(JSON.stringify(row));
    const r6 = toDosageDetails([row]);
    const reopened = JSON.parse(JSON.stringify(toFhirR5Dosages(r6)));
    for (const input of [[row], r6, reopened]) for (const locale of ["en", "th"] as const)
      for (const mode of ["normalized", "roundtrip"] as const)
        expect(formatSig(input, "long", { locale, realizationMode: mode })).toContain("Swallow 1 tablet whole");
    expect(row).toEqual(before);
    expect(reopened[0].text).toBe(before.text);
    expect(reopened[0].id).toBe(before.id);
    expect(reopened[0].extension).toEqual(expect.arrayContaining(before.extension));
  });

  it.each(["implicit-followup", "explicit-followup", "implicit-first"] as const)(
    "does not promise an unproved no-dose window for %s", (variant) => {
      const boundary = (value: number) => ({ contextCode: { coding: [{
        system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start"
      }] }, offsetDuration: { value, unit: "d", system: "http://unitsofmeasure.org", code: "d" } });
      const component = () => [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: "d", timeOfDay: ["12:30:00"] } } }];
      const first = variant === "implicit-first";
      const r6: ReturnType<typeof toDosageDetails> = { step: first ? [
        { count: 2, end: boundary(2), component: component() },
        { start: boundary(5), end: boundary(6), component: component() }
      ] : [
        { end: boundary(1), component: component() },
        { count: 2, ...(variant === "explicit-followup" ? { start: boundary(1) } : {}), end: boundary(2), component: component() },
        { start: boundary(4), end: boundary(5), component: component() }
      ] };
      const expected = JSON.parse(JSON.stringify(r6));
      const rows = JSON.parse(JSON.stringify(toFhirR5Dosages(r6)));
      for (const input of [r6, rows]) {
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(preview).toContain("Perform this phase 2 times");
        if (variant === "implicit-followup") expect(preview).not.toContain("No doses");
        else expect(preview).toContain(first
          ? "No doses from 4 days after treatment start until 5 days after treatment start"
          : "No doses from 3 days after treatment start until 4 days after treatment start");
        const context = { orderedAt: "2026-10-30T12:00:00-04:00", from: "2026-10-30T12:00:00-04:00", timeZone: "America/New_York" };
        const expectedDates = ["2026-10-30T12:30:00-04:00", "2026-10-31T12:30:00-04:00", "2026-11-01T12:30:00-05:00"];
        if (variant !== "explicit-followup") expectedDates.push("2026-11-02T12:30:00-05:00");
        expectedDates.push(first ? "2026-11-04T12:30:00-05:00" : "2026-11-03T12:30:00-05:00");
        expect(nextDueDoses(input, { ...context, limit: 12 })).toEqual(expectedDates);
        expect(calculateTotalUnits({ ...context, dosage: input, durationValue: first ? 6 : 5, durationUnit: "d" }).totalUnits)
          .toBe(variant === "explicit-followup" ? 4 : 5);
      }
      expect(toDosageDetails(rows).step?.map(step => ({ count: step.count, start: step.start, end: step.end })))
        .toEqual(expected.step.map((step: NonNullable<typeof r6.step>[number]) => ({ count: step.count, start: step.start, end: step.end })));
      expect(r6).toEqual(expected);
    }
  );
});

describe("round79 current clinical preview ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const boundary = (days: number) => ({
    contextCode: { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] },
    offsetDuration: { value: days, unit: "d", system: "http://unitsofmeasure.org", code: "d" }
  });
  const component = (value: number) => ({
    doseAndRate: [{ doseQuantity: { value, unit: "mg" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } }
  });

  it.each([false, true])("keeps the unresolved predecessor before an event end (explicit start=%s)", explicit => {
    const raw: FhirR6DosageInstruction = { step: [
      { component: [{ ...component(1), timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, count: 2 } } }] },
      { ...(explicit ? { start: boundary(2) } : {}),
        end: { contextCode: { coding: [{ system: "https://clinic.example/events", code: "follow-up" }] } },
        component: [component(2)] }
    ] };
    const before = fresh(raw);
    for (const input of [fresh(raw), fresh(toFhirR5Dosages(raw))]) {
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const predecessor = locale === "en" ? "After the previous phase" : "หลังขั้นตอนก่อนหน้า";
        expect(text).toContain("follow-up");
        expect(text.includes(predecessor)).toBe(!explicit);
        if (!explicit) expect(text).toContain(locale === "en"
          ? "After the previous phase; Timing requires review: Until follow-up: Use 2 mg once daily."
          : "หลังขั้นตอนก่อนหน้า; ต้องตรวจสอบช่วงเวลา: จนถึงfollow-up: ใช้ครั้งละ 2 มิลลิกรัม วันละครั้ง.");
        else expect(text).toContain(locale === "en"
          ? "From 2 days after treatment start until follow-up: Use 2 mg once daily."
          : "ตั้งแต่2 วันหลังเริ่มการรักษาจนถึงfollow-up: ใช้ครั้งละ 2 มิลลิกรัม วันละครั้ง.");
      }
    }
    expect(raw).toEqual(before);
  });

  it("keeps the applicable stage cap in each standalone saved row", () => {
    const raw: FhirR6DosageInstruction = { step: [
      { end: boundary(2), safety: { doseLimit: [{ scope: "administration", valueQuantity: { value: 8, unit: "mg" } }] },
        component: [component(5)] },
      { start: boundary(2), component: [component(3)] }
    ] };
    const rows = fresh(toFhirR5Dosages(raw)), before = fresh(rows);
    for (const locale of ["en", "th"] as const) {
      const first = fromFhirDosage(fresh(rows[0]), { locale, realizationMode: "normalized" });
      const second = fromFhirDosage(fresh(rows[1]), { locale, realizationMode: "normalized" });
      for (const [style, text] of [["short", first.shortText], ["long", first.longText]] as const) {
        expect(text).toContain(locale === "en" ? "Within this stage: " : "ในขั้นตอนนี้: ");
        expect(text).toContain(locale === "en" ? "maximum per administration: 8 mg"
          : style === "short" ? "สูงสุดต่อครั้ง: 8 มก." : "สูงสุดต่อครั้ง: 8 มิลลิกรัม");
      }
      for (const text of [second.shortText, second.longText])
        expect(text).not.toMatch(/8 (?:mg|มก\.|มิลลิกรัม)/u);
    }
    expect(rows).toEqual(before);
  });

  it.each([false, true])("displays saved inactive draft bounds without inventing an administration (bounded=%s)", bounded => {
    const saved: FhirR6DosageInstruction = { step: [] };
    retainDraftSteps(saved, [{ index: 0, step: bounded ? { start: boundary(2), end: boundary(5) } : {} }]);
    const before = fresh(saved), rows = fresh(toFhirR5Dosages(saved));
    for (const input of [fresh(saved), rows]) {
      const course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toEqual([]);
      for (const locale of ["en", "th"] as const) {
        const options = { locale, realizationMode: "normalized" as const };
        const previews = [formatSig(input, "long", options)];
        if (!Array.isArray(input))
          previews.push(formatParseBatch(fromFhir(input, options), "long", options));
        for (const text of previews) {
          if (bounded) {
            expect(text).toContain(locale === "en" ? "2 days after treatment start" : "2 วันหลังเริ่มการรักษา");
            expect(text).toContain(locale === "en" ? "5 days after treatment start" : "5 วันหลังเริ่มการรักษา");
            expect(text).not.toMatch(/(?:tablet|\bmg\b|เม็ด|รับประทาน)/u);
          } else expect(text).toBe("");
        }
      }
    }
    expect(saved).toEqual(before);
  });

  it.each([EventTiming.Morning, EventTiming["Before Sleep"], undefined] as const)("lets current event timing own a retained BED code (%s)", when => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BED" }] };
    const raw: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 5, unit: "mg" } }],
      timing: { code, ...(when ? { repeat: { when: [when] } } : {}) }
    }] }] };
    for (const input of [fresh(raw), fresh(toFhirR5Dosages(raw))]) {
      for (const locale of ["en", "th"] as const) {
        const short = formatSig(input, "short", { locale, realizationMode: "normalized" });
        if (when === EventTiming.Morning) {
          expect(short).not.toContain("BED");
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
            .toContain(locale === "en" ? "morning" : "เช้า");
        } else expect(short).toContain("BED");
      }
    }
    expect(toDosageDetails(fresh(toFhirR5Dosages(raw))).step[0].component[0].timing?.code).toEqual(code);
  });

  it.each([false, true])("retains literal timing beside an independent graph warning (timing=%s)", timed => {
    const source = "Do not crush";
    const marker = buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: parseInstructionActions(source) })!;
    const raw: FhirR6DosageInstruction = { step: [{ component: [{
      extension: [marker],
      ...(timed ? { timing: { code: { coding: [{ system: "https://clinic.example/timing", code: "dialysis-after", display: "after dialysis" }] } } } : {})
    }] }] };
    for (const input of [fresh(raw), fresh(toFhirR5Dosages(raw))]) for (const locale of ["en", "th"] as const) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text).toContain(locale === "en" ? "Do not crush" : "ห้ามบด");
      expect(text.includes("after dialysis")).toBe(timed);
      if (!timed) expect(text).toBe(locale === "en" ? "Do not crush." : "ห้ามบด.");
      else expect(text).toBe(locale === "en"
        ? "Use the medication after dialysis. Do not crush."
        : "ใช้ยา after dialysis. ห้ามบด.");
    }
  });

  it.each(["doseExpression", "rateExpression"] as const)("retains authored dose beside an annotation-only %s", field => {
    const expression = { id: "unavailable-dose", language: "text/fhirpath",
      _expression: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] } };
    const raw: FhirR6DosageInstruction = { step: [{ component: [{
      text: "Take 5 mg daily", doseAndRate: [{ [field]: expression }],
      ...(field === "rateExpression" ? { timing: { repeat: { duration: 1, durationUnit: FhirPeriodUnit.Hour } } } : {})
    }] }] };
    for (const input of [fresh(raw), fresh(toFhirR5Dosages(raw))]) for (const locale of ["en", "th"] as const)
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("Take 5 mg daily");
    expect(toDosageDetails(fresh(toFhirR5Dosages(raw))).step[0].component[0].doseAndRate?.[0]?.[field]).toEqual(expression);
  });
});


describe("independent coded timing previews", () => {
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  it("keeps free PM evening shorthand out of the standard afternoon coding", () => {
    const source = "Take 1 tablet pm";
    const parsed = parseBatch(source);
    for (const timing of [parsed.fhir[0].timing, parsed.fhirNext.step?.[0]?.component[0].timing,
      parsed.items[0].fhir.timing]) {
      expect(timing?.repeat?.when).toEqual([EventTiming.Evening]);
      expect(timing?.code).toEqual({ text: "PM" });
    }
    expect(parsed.longText).toBe("Take 1 tablet orally in the evening.");
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([
    ["am", { when: [EventTiming.Morning] }, "AM", "in the morning"],
    ["bid", { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day }, "BID", "twice daily"],
    ["in the evening", { when: [EventTiming.Evening] }, undefined, "in the evening"],
    ["in the afternoon", { when: [EventTiming.Afternoon] }, undefined, "in the afternoon"],
  ] as const)("retains the parsed %s timing facts and coding identity", (wording, repeat, code, preview) => {
    const source = `Take 1 tablet ${wording}`;
    const parsed = parseBatch(source);
    for (const timing of [parsed.fhir[0].timing, parsed.fhirNext.step?.[0]?.component[0].timing,
      parsed.items[0].fhir.timing]) {
      expect(timing?.repeat).toEqual(repeat);
      expect(timing?.code).toEqual(code ? { coding: [{ system: gts, code }], text: code } : undefined);
    }
    expect(parsed.longText).toBe(`Take 1 tablet orally ${preview}.`);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([
    ["unknown shorthand", { code: "AFT" }, undefined, "09:00:00", 1],
    ["unknown standard coding", { system: gts, code: "AFT" }, undefined, "09:00:00", 1],
    ["morning preview alias", { code: "QAM" }, undefined, "09:00:00", 1],
    ["evening preview alias", { code: "QPM" }, undefined, "09:00:00", 1],
    ["configured preview alias", { code: "QAM" }, "06:30", "06:30:00", 0],
    ["configured unknown code", { code: "AFT" }, "16:30", "16:30:00", 0],
    ["configured foreign code", { system: "urn:clinic:timing", code: "MORNING" }, "07:45", "07:45:00", 0]
  ] as const)("keeps numeric cadence independent of %s", (_label, coding, configured, clock, morningTotal) => {
    const row = { text: "Use one tablet with the current daily cadence and supplied timing code.",
      extension: [{ url: "urn:clinic:timing-note", valueString: "retain the authored timing coding" }],
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [coding] },
        repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    const r6: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 2,
      ...(configured ? { frequencyDefaults: { byCode: { [coding.code]: [configured] } } } : {}) };
    for (const input of [row, r6, importCanonicalCourse(row)]) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, options)).toEqual([
        "2027-01-01T" + clock + "+00:00", "2027-01-02T" + clock + "+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-01T08:30:00Z",
        durationValue: 1, durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(morningTotal);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.code).toEqual(row.timing.code);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.text).toBe(row.text);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    ["AM", "once daily in the morning", "วันละครั้ง ตอนเช้า"],
    ["PM", "once daily in the afternoon", "วันละครั้ง ตอนบ่าย"],
    ["BED", "at bedtime", "ก่อนนอน"],
    ["bed", "at bedtime", "ก่อนนอน"],
  ])("retains the event in code-only %s long previews", (value, english, thai) => {
    const code = { coding: [{ code: value, ...(value === value.toUpperCase() ? { system: gts } : {}) }] };
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { code } };
    const r6: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    for (const input of [row, r6]) {
      expect(formatSig(input, "long", { locale: "en" })).toBe(`Use 1 tablet ${english}.`);
      expect(formatSig(input, "long", { locale: "th" })).toBe(`ใช้ครั้งละ 1 เม็ด ${thai}.`);
    }
    expect(toFhirR5Dosages(r6)[0].timing?.code).toEqual(code);
    expect(toDosageDetails([row]).step[0].component[0].timing?.code).toEqual(code);
  });

  it.each([
    [{ code: "PM" }, "in the evening", "ตอนเย็น"],
    [{ system: "urn:clinic:timing", code: "PM" }, "PM", "PM"]
  ] as const)("keeps free and foreign PM interpretations separate from standard coding", (coding, english, thai) => {
    const timing = { code: { coding: [coding] } };
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing };
    const r6: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    for (const input of [row, r6]) {
      expect(formatSig(input, "long", { locale: "en" })).toBe(`Use 1 tablet ${english}.`);
      expect(formatSig(input, "long", { locale: "th" })).toBe(`ใช้ครั้งละ 1 เม็ด ${thai}.`);
    }
    expect(toFhirR5Dosages(r6)[0].timing).toEqual(timing);
  });

  it.each([
    [EventTiming.Afternoon, "in the afternoon", "ตอนบ่าย"],
    [EventTiming.Evening, "in the evening", "ตอนเย็น"]
  ] as const)("keeps explicit %s authoritative beside standard PM", (when, english, thai) => {
    const timing = { code: { coding: [{ system: gts, code: "PM" }] }, repeat: { when: [when] } };
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing };
    const r6: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    for (const input of [row, r6]) {
      expect(formatSig(input, "long", { locale: "en" })).toBe(`Use 1 tablet ${english}.`);
      expect(formatSig(input, "long", { locale: "th" })).toBe(`ใช้ครั้งละ 1 เม็ด ${thai}.`);
    }
    expect(toFhirR5Dosages(r6)[0].timing).toEqual(timing);
  });

  it("uses the standard afternoon clock while retaining free PM and configured clock ownership", () => {
    const component = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ system: gts, code: "PM" }] } } };
    const native: FhirR6DosageInstruction = { step: [{ component: [component] }] };
    const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const source of [component, native]) {
      const before = JSON.stringify(source);
      expect(nextDueDoses(source, options)).toEqual([
        "2027-01-01T15:00:00+00:00", "2027-01-02T15:00:00+00:00"
      ]);
      expect(nextDueDoses(source, { ...options,
        frequencyDefaults: { byCode: { PM: ["16:30"] } } })).toEqual([
        "2027-01-01T16:30:00+00:00", "2027-01-02T16:30:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: source, from: "2027-01-01T14:00:00Z",
        durationValue: 2, durationUnit: FhirPeriodUnit.Hour, orderedAt: options.orderedAt, timeZone: "UTC" }).totalUnits).toBe(1);
      expect(JSON.stringify(source)).toBe(before);
    }
    const free = { doseAndRate: component.doseAndRate, timing: { code: { coding: [{ code: "PM" }] } } };
    expect(nextDueDoses(free, options)).toEqual([
      "2027-01-01T20:00:00+00:00", "2027-01-02T20:00:00+00:00"
    ]);
    for (const coding of [{ code: "AFT" }, { system: gts, code: "AFT" }]) {
      const unrecognized = { doseAndRate: component.doseAndRate, timing: { code: { coding: [coding] } } };
      expect(nextDueDoses(unrecognized, options)).toEqual([]);
    }
    const explicit = { doseAndRate: component.doseAndRate, timing: { ...component.timing,
      repeat: { when: [EventTiming.Evening] } } };
    expect(nextDueDoses(explicit, options)).toEqual([
      "2027-01-01T19:00:00+00:00", "2027-01-02T19:00:00+00:00"
    ]);
  });

  it.each([
    ["bid", "twice daily"], ["tid", "three times daily"], ["qid", "four times daily"],
    ["qd", "once daily"], ["qod", "every other day"], ["wk", "once weekly"], ["mo", "once monthly"],
  ])("renders the recognized systemless %s cadence without changing its spelling", (value, phrase) => {
    const code = { coding: [{ code: value }] };
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { code } };
    const r6: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    for (const input of [row, r6])
      expect(formatSig(input, "long", { locale: "en" })).toBe(`Use 1 tablet ${phrase}.`);
    expect(toFhirR5Dosages(r6)[0].timing?.code).toEqual(code);
  });

  it("keeps explicit event and clock previews without duplicating a code anchor", () => {
    const doseAndRate = [{ doseQuantity: { value: 1, unit: "tab" } }];
    const code = { coding: [{ system: gts, code: "AM" }] };
    const event = { doseAndRate, timing: { code, repeat: { when: [EventTiming.Morning] } } };
    const clock = { doseAndRate, timing: { code, repeat: { timeOfDay: ["08:00:00"] } } };
    expect(formatSig(event, "long", { locale: "en" })).toBe("Use 1 tablet in the morning.");
    expect(formatSig(event, "long", { locale: "th" })).toBe("ใช้ครั้งละ 1 เม็ด ตอนเช้า.");
    expect(formatSig(clock, "long", { locale: "en" })).toBe("Use 1 tablet at 8:00 am.");
    expect(formatSig(clock, "long", { locale: "th" })).toBe("ใช้ครั้งละ 1 เม็ด เวลา 08:00.");
  });

  it.each([false, true])("retains compact interval meaning with a frequency-only repeat (complete=%s)", complete => {
    const code = { coding: [{ code: "q4-6h", display: "every 4 to 6 hours" }] };
    const repeat = { frequency: 1, ...(complete ? { period: 4, periodMax: 6, periodUnit: FhirPeriodUnit.Hour } : {}) };
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { code, repeat } };
    const r6: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    for (const input of [row, r6]) {
      expect(formatSig(input, "long", { locale: "en" })).toBe(complete
        ? "Use 1 tablet once every 4 to 6 hours." : "Use 1 tablet once q4-6h.");
      expect(formatSig(input, "long", { locale: "th" })).toBe(complete
        ? "ใช้ครั้งละ 1 เม็ด 1 ครั้ง ทุก 4 ถึง 6 ชั่วโมง." : "ใช้ครั้งละ 1 เม็ด 1 ครั้ง q4-6h.");
    }
    expect(toFhirR5Dosages(r6)[0].timing?.code).toEqual(code);
  });
});


describe("independent cadence display ownership", () => {
  const doseAndRate = [{ doseQuantity: { value: 1, unit: "tab" } }];
  it.each([false, true])("renders an existing two-week code without losing its interval (repeat=%s)", complete => {
    const code = { coding: [{ code: "Q2WK" }] };
    const row = { doseAndRate, timing: { code, ...(complete
      ? { repeat: { frequency: 1, period: 2, periodUnit: FhirPeriodUnit.Week } } : {}) } };
    const raw: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    for (const input of [row, raw]) {
      expect(formatSig(input, "long", { locale: "en" })).toBe("Use 1 tablet every 2 weeks.");
      expect(formatSig(input, "long", { locale: "th" })).toBe("ใช้ครั้งละ 1 เม็ด ทุก 2 สัปดาห์.");
    }
    expect(toFhirR5Dosages(raw)[0].timing?.code).toEqual(code);
  });

  it.each([false, true])("prefers a recognized bedtime preview in either coding order (localFirst=%s)", localFirst => {
    const local = { system: "https://clinic.example/timing", code: "BEDTIME" };
    const known = { code: "QHS" };
    const code = { coding: localFirst ? [local, known] : [known, local] };
    const row = { doseAndRate, timing: { code } };
    const raw: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    for (const input of [row, raw]) {
      expect(formatSig(input, "long", { locale: "en" })).toBe("Use 1 tablet at bedtime.");
      expect(formatSig(input, "long", { locale: "th" })).toBe("ใช้ครั้งละ 1 เม็ด ก่อนนอน.");
    }
    expect(toFhirR5Dosages(raw)[0].timing?.code).toEqual(code);
    expect(toDosageDetails([row]).step[0].component[0].timing?.code).toEqual(code);
  });

  it.each([{ frequency: 1 }, { frequencyMax: 3 }, { period: 1 }])(
    "retains the authored daily period when the numeric repeat lacks its unit: %j", repeat => {
      const code = { text: "once daily" };
      const row = { doseAndRate, timing: { code, repeat } };
      const raw: FhirR6DosageInstruction = { step: [{ component: [row] }] };
      for (const input of [row, raw]) {
        expect(formatSig(input, "long", { locale: "en" })).toContain("once daily");
        expect(formatSig(input, "long", { locale: "th" })).toContain("once daily");
        expect(formatSig(input, "long", { locale: "th" })).not.toContain("ครั้งเดียว");
        if ("frequencyMax" in repeat) {
          expect(formatSig(input, "long", { locale: "en" }))
            .toBe("Current: Use 1 tablet up to 3 times; original directions: once daily.");
          expect(formatSig(input, "long", { locale: "th" }))
            .toBe("ปัจจุบัน: ใช้ครั้งละ 1 เม็ด ไม่เกิน 3 ครั้ง; ข้อความเดิม: once daily.");
        }
      }
      const projected = toFhirR5Dosages(raw)[0].timing;
      expect(projected?.code).toEqual(code);
      expect(projected?.repeat).toEqual(repeat);
      expect(projected?.repeat?.periodUnit).toBeUndefined();
    });
});


describe("reviewed coded aggregate and afternoon preview cadence", () => {
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const note = { url: "urn:clinic:timing-preview-note", valueString: "retained" };
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 3 };

  it.each([
    { label: "coded aggregate", coding: { system: gts, code: "QOD" }, frequency: 7, period: 14, alternate: true },
    { label: "coded literal", coding: { system: gts, code: "QOD" }, frequency: 1, period: 2, alternate: true },
    { label: "uncoded aggregate", coding: undefined, frequency: 7, period: 14, alternate: false },
    { label: "foreign aggregate", coding: { system: "urn:clinic:timing", code: "QOD" }, frequency: 7, period: 14, alternate: false },
    { label: "incompatible aggregate", coding: { system: gts, code: "QOD" }, frequency: 3, period: 14, alternate: false },
    { label: "explicit clock aggregate", coding: { system: gts, code: "QOD" }, frequency: 7, period: 14,
      alternate: false, clocks: ["08:00:00"] }
  ])("selects the owned cadence for $label", ({ coding, frequency, period, alternate, ...fixture }) => {
    const row = { extension: [note], doseAndRate: [{ doseQuantity: { value: 1, unit: "tab", extension: [note] } }],
      timing: { ...(coding ? { code: { coding: [{ ...coding, extension: [note] }] } } : {}),
        repeat: { frequency, period, periodUnit: FhirPeriodUnit.Day,
          ...("clocks" in fixture ? { timeOfDay: fixture.clocks } : {}) } } };
    const native = importCanonicalCourse(row), projection = projectCanonicalCourse(native);
    for (const input of [native, fresh(projection.fhir), fresh(projection.fhirNext)]) {
      const before = fresh(input), current = importCanonicalCourse(input).stages[0].administrations[0];
      const enShort = formatSig(input, "short", { locale: "en", realizationMode: "normalized" });
      const enLong = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thShort = formatSig(input, "short", { locale: "th", realizationMode: "normalized" });
      const thLong = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (alternate) {
        expect(enShort).toBe("1 tab QOD");
        expect(enLong).toBe("Use 1 tablet every other day.");
        expect(thShort).toBe("1 เม็ด วันเว้นวัน");
        expect(thLong).toBe("ใช้ครั้งละ 1 เม็ด วันเว้นวัน.");
        expect(nextDueDoses(input, query)).toEqual([
          "2027-01-01T09:00:00+00:00", "2027-01-03T09:00:00+00:00", "2027-01-05T09:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      } else {
        expect(enShort).toContain(frequency + "x/" + period + "d");
        expect(enLong).toContain(frequency + " times every " + period + " days");
        expect(thLong).toContain(frequency + " ครั้ง ทุก " + period + " วัน");
        expect(enLong).not.toContain("every other day");
        expect(thShort).not.toContain("วันเว้นวัน");
      }
      expect(current.schedule?.recurrence).toMatchObject({ frequency, period, periodUnit: "d" });
      expect(current.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab", extension: [note] });
      const wire = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(wire.timing).toEqual(row.timing);
      expect(wire.extension).toContainEqual(note);
      expect(input).toEqual(before);
    }
    const authored = { ...row, text: "One tablet according to the supplied timing." };
    const saved = projectCanonicalCourse(importCanonicalCourse(authored));
    expect(saved.fhir[0].text).toBe(authored.text);
    expect(saved.fhir[0].timing).toEqual(row.timing);
    expect(projectCanonicalCourse(importCanonicalCourse(fresh(saved.fhirNext))).fhir[0].text).toBe(authored.text);
  });

  it("retains both daily cadence and afternoon for current standard PM without inventing repeat fields", () => {
    const row = { extension: [note], doseAndRate: [{ doseQuantity: { value: 1, unit: "tab", extension: [note] } }],
      timing: { code: { coding: [{ system: gts, code: "PM", extension: [note] }] } } };
    const native = importCanonicalCourse(row), projection = projectCanonicalCourse(native);
    for (const input of [native, fresh(projection.fhir), fresh(projection.fhirNext)]) {
      const before = fresh(input), current = importCanonicalCourse(input).stages[0].administrations[0];
      expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" })).toBe("1 tab QD AFT");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Use 1 tablet once daily in the afternoon.");
      expect(formatSig(input, "short", { locale: "th", realizationMode: "normalized" })).toBe("1 เม็ด วันละครั้ง ตอนบ่าย");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง ตอนบ่าย.");
      expect(current.schedule?.recurrence).toBeUndefined();
      expect(current.schedule?.code).toEqual(row.timing.code);
      expect(nextDueDoses(input, query)).toEqual([
        "2027-01-01T15:00:00+00:00", "2027-01-02T15:00:00+00:00", "2027-01-03T15:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      const wire = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(wire.timing).toEqual(row.timing);
      expect(wire.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab", extension: [note] });
      expect(wire.extension).toContainEqual(note);
      expect(input).toEqual(before);
    }
    const authored = { ...row, text: "One tablet every afternoon." };
    const saved = projectCanonicalCourse(importCanonicalCourse(authored));
    expect(saved.fhir[0].text).toBe(authored.text);
    expect(saved.fhir[0].timing).toEqual(row.timing);
    expect(projectCanonicalCourse(importCanonicalCourse(fresh(saved.fhirNext))).fhir[0].text).toBe(authored.text);
    const bare = parseBatch("Take 1 tablet PM");
    expect(formatSig(bare.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("in the evening");
    expect(bare.meta.canonical.course?.stages[0].administrations[0].schedule?.recurrence?.anchors)
      .toEqual([EventTiming.Evening]);
  });
});


describe("QOD preview preserves civil versus elapsed cadence across DST", () => {
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const note = { url: "urn:clinic:qod-interval-note", valueString: "Keep the authored interval" };
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const origin = "2027-03-13T06:20:00-05:00";
  const query = { orderedAt: origin, from: origin, timeZone: "America/New_York", limit: 3 };
  it.each([
    { label: "48 elapsed hours", frequency: 1, period: 48, periodUnit: FhirPeriodUnit.Hour,
      elapsed: true, enShort: "Q48H", enLong: "every 48 hours", th: "ทุก 48 ชั่วโมง" },
    { label: "2880 elapsed minutes", frequency: 1, period: 2880, periodUnit: FhirPeriodUnit.Minute,
      elapsed: true, enShort: "Q2880MIN", enLong: "every 2880 minutes", th: "ทุก 2880 นาที" },
    { label: "172800 elapsed seconds", frequency: 1, period: 172800, periodUnit: FhirPeriodUnit.Second,
      elapsed: true, enShort: "Q172800S", enLong: "every 172800 seconds", th: "ทุก 172800 วินาที" },
    { label: "two civil days", frequency: 1, period: 2, periodUnit: FhirPeriodUnit.Day,
      elapsed: false, enShort: "QOD", enLong: "every other day", th: "วันเว้นวัน" },
    { label: "aggregate civil days", frequency: 5, period: 10, periodUnit: FhirPeriodUnit.Day,
      elapsed: false, enShort: "QOD", enLong: "every other day", th: "วันเว้นวัน" },
    { label: "aggregate civil weeks", frequency: 7, period: 2, periodUnit: FhirPeriodUnit.Week,
      elapsed: false, enShort: "QOD", enLong: "every other day", th: "วันเว้นวัน" }
  ])("retains $label in all current input forms", ({ frequency, period, periodUnit, elapsed, enShort, enLong, th }) => {
    const repeat = { frequency, period, periodUnit };
    const amount = { value: 2, unit: "tab", _value: { id: "authored-dose" }, extension: [note] };
    const row = { doseAndRate: [{ doseQuantity: amount }], extension: [note],
      timing: { code: { coding: [{ system: gts, code: "QOD", _code: { id: "authored-code" }, extension: [note] }] }, repeat } };
    const native = importCanonicalCourse(row), projection = projectCanonicalCourse(native);
    for (const input of [row, native, fresh(projection.fhir), fresh(projection.fhirNext)]) {
      const before = structuredClone(input);
      expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" })).toBe(`2 tab ${enShort}`);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(`Use 2 tablets ${enLong}.`);
      expect(formatSig(input, "short", { locale: "th", realizationMode: "normalized" })).toBe(`2 เม็ด ${th}`);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(`ใช้ครั้งละ 2 เม็ด ${th}.`);
      expect(nextDueDoses(input, query)).toEqual(elapsed ? [
        "2027-03-13T06:20:00-05:00", "2027-03-15T07:20:00-04:00", "2027-03-17T07:20:00-04:00"
      ] : [
        "2027-03-13T09:00:00-05:00", "2027-03-15T09:00:00-04:00", "2027-03-17T09:00:00-04:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 5, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
      const current = importCanonicalCourse(input);
      expect(current.stages[0].administrations[0].schedule?.recurrence).toMatchObject(repeat);
      const saved = projectCanonicalCourse(current);
      for (const wire of [saved.fhir[0], saved.fhirNext.step![0].component![0]]) {
        expect(wire.timing).toEqual(row.timing);
        expect(wire.doseAndRate?.[0].doseQuantity).toEqual(amount);
        expect(wire.extension).toEqual([note]);
      }
      expect(input).toEqual(before);
    }
    const authored = { ...row, text: "Use 2 tablets following the authored interval." };
    const saved = projectCanonicalCourse(importCanonicalCourse(authored));
    expect(saved.fhir[0].text).toBe(authored.text);
    expect(projectCanonicalCourse(importCanonicalCourse(fresh(saved.fhirNext))).fhir[0].text).toBe(authored.text);
    expect(saved.fhir[0].timing).toEqual(row.timing);
  });
});


describe("reviewed current preview timing and header ownership", () => {
  const note = { url: "https://example.test/current-preview-note", valueString: "retain current metadata" };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  const views = (current: FhirR6DosageInstruction) => [importCanonicalCourse(current),
    JSON.parse(JSON.stringify(toFhirR5Dosages(current))), JSON.parse(JSON.stringify(current))];

  it.each(["display", "text"] as const)("retains independent timing %s with a period-end offset", labelKind => {
    const current: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], extension: [note],
      timing: { repeat: { frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Week,
        endOffset: { value: 1, unit: "d" } }, code: labelKind === "display"
          ? { coding: [{ display: "after dialysis" }] } : { text: "after dialysis" } }
    }] }] };
    for (const input of views(current)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.stages[0].administrations[0].schedule?.recurrence).toMatchObject({
        frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Week, endOffset: { value: 1, unit: "d" }
      });
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale, realizationMode: "normalized" });
        expect(text).toContain("after dialysis");
        expect(text).toContain(locale === "en" ? "3 administrations per 1 week" : "ให้ยา 3 ครั้งต่อช่วง 1 สัปดาห์");
        expect(text).toContain(locale === "en" ? "final 1 day" : "1 วันสุดท้าย");
      }
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir[0].timing?.code).toEqual(current.step![0].component![0].timing!.code);
      expect(projected.fhir[0].extension).toContainEqual(note);
      expect(projected.fhirNext.step![0].component![0].extension).toContainEqual(note);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("uses the current translated text-only course header in both batch and item previews", () => {
    const source = "Call the clinic for directions", thai = "โทรหาคลินิกเพื่อขอคำแนะนำ";
    const primitive = { id: "current-header", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
        { url: "lang", valueCode: "th" }, { url: "content", valueString: thai }
      ] }, note
    ] };
    const current: FhirR6DosageInstruction = { renderedInstruction: source,
      _renderedInstruction: primitive, step: [] };
    for (const input of views(current)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toEqual([]);
      expect(course.instruction).toBe(source);
      const projected = projectCanonicalCourse(course);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(projected.fhirNext._renderedInstruction).toEqual(primitive);
      for (const locale of ["en", "th"]) {
        const expected = locale === "th" ? thai : source;
        for (const style of ["short", "long"] as const)
          expect(formatSig(input, style, { locale, realizationMode: "normalized" })).toBe(expected);
        const batch = fromFhir(projected.fhirNext, { locale });
        expect(batch.shortText).toBe(expected); expect(batch.longText).toBe(expected);
        expect(batch.items).toHaveLength(1);
        expect(batch.items[0].shortText).toBe(expected); expect(batch.items[0].longText).toBe(expected);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { days: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], frequency: undefined,
      en: "every 1 month on Monday and Thursday", th: "ทุก 1 เดือน ในวันจันทร์ และ วันพฤหัสบดี",
      due: ["2027-01-04T00:00:00+00:00", "2027-02-01T00:00:00+00:00"], total: 1 },
    { days: [FhirDayOfWeek.Monday], frequency: undefined,
      en: "once monthly on Monday", th: "เดือนละครั้ง ในวันจันทร์",
      due: ["2027-01-04T00:00:00+00:00", "2027-02-01T00:00:00+00:00"], total: 1 },
    { days: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], frequency: 2,
      en: "twice monthly on Monday and Thursday", th: "เดือนละ 2 ครั้ง ในวันจันทร์ และ วันพฤหัสบดี",
      due: ["2027-01-04T00:00:00+00:00", "2027-01-07T00:00:00+00:00"], total: 2 }
  ])("keeps monthly weekday positions separate from an authored frequency: $days/$frequency", fixture => {
    const current: FhirR6DosageInstruction = { step: [{ component: [{ extension: [note],
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { period: 1, periodUnit: FhirPeriodUnit.Month,
        dayOfWeek: fixture.days, ...(fixture.frequency === undefined ? {} : { frequency: fixture.frequency }) } }
    }] }] };
    for (const input of views(current)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.frequency).toBe(fixture.frequency);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(fixture.en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(fixture.th);
      expect(nextDueDoses(input, query)).toEqual(fixture.due);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.total, unit: "tab" });
      expect(projectCanonicalCourse(course).fhirNext.step![0].component![0].extension).toContainEqual(note);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains once-monthly wording for one selected month day", () => {
    const native: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { period: 1, periodUnit: FhirPeriodUnit.Month, monthDays: [5] } }
    }] }] };
    const projected = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("once monthly");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เดือนละครั้ง");
      expect(nextDueDoses(input, query)).toEqual(["2027-01-05T00:00:00+00:00", "2027-02-05T00:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { label: "while awake", hours: undefined, expectedHours: 36, short: "1 tab Q36H while awake" },
    { label: undefined, hours: undefined, expectedHours: 36, short: "1 tab Q36H" },
    { label: "while awake", hours: 12, expectedHours: 12, short: "1 tab Q12H while awake" }
  ])("retains dynamic elapsed cadence alongside independent wording: $short", fixture => {
    const current: FhirR6DosageInstruction = { step: [{ component: [{ extension: [note],
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: {
        code: { coding: [{ code: "Q36H" }], ...(fixture.label ? { text: fixture.label } : {}) },
        ...(fixture.hours ? { repeat: { frequency: 1, period: fixture.hours, periodUnit: FhirPeriodUnit.Hour } } : {})
      }
    }] }] };
    for (const input of views(current)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" })).toBe(fixture.short);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(`every ${fixture.expectedHours} hours`);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(`ทุก ${fixture.expectedHours} ชั่วโมง`);
      if (fixture.label) for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(fixture.label);
      if (fixture.hours) {
        expect(course.stages[0].administrations[0].schedule?.recurrence)
          .toMatchObject({ frequency: 1, period: 12, periodUnit: FhirPeriodUnit.Hour });
        expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00", "2027-01-01T12:00:00+00:00"]);
      } else expect(course.stages[0].administrations[0].schedule?.recurrence).toBeUndefined();
      const output = projectCanonicalCourse(course);
      expect(output.fhir[0].timing?.code).toEqual(current.step![0].component![0].timing!.code);
      expect(output.fhirNext.step![0].component![0].extension).toContainEqual(note);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("current preview bounds and authored headers", () => {
  const note = { url: "urn:clinic:current-preview-note", valueString: "Keep the supplied annotation" };
  const query = { from: "2026-12-07T00:00:00Z", orderedAt: "2026-12-07T00:00:00Z",
    timeZone: "UTC", limit: 4 };
  function currentViews(current: FhirR6DosageInstruction) {
    const native = importCanonicalCourse(current), projected = projectCanonicalCourse(native);
    return [current, native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))];
  }

  it.each([
    { name: "maximum-only QOD", maximum: true, code: true },
    { name: "maximum-only uncoded", maximum: true, code: false },
    { name: "exact QOD", maximum: false, code: true },
    { name: "code-only QOD", maximum: false, code: true, codeOnly: true }
  ])("retains $name period meaning without replacing the authored bound", fixture => {
    const source = fixture.maximum ? "Take 1 tablet at an interval of up to 2 days." : "Take 1 tablet every other day.";
    const current: FhirR6DosageInstruction = { renderedInstruction: source, step: [{ component: [{
      text: source, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], extension: [note],
      timing: {
        ...(fixture.code ? { code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QOD" }] } } : {}),
        ...(!fixture.codeOnly ? { repeat: { frequency: 1, periodUnit: FhirPeriodUnit.Day,
          ...(fixture.maximum ? { periodMax: 2 } : { period: 2 }) } } : {})
      }
    }] }] };
    const initial = JSON.stringify(current);
    for (const input of currentViews(current)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const administration = course.stages[0].administrations[0], recurrence = administration.schedule?.recurrence;
      expect(administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      if (fixture.maximum) {
        expect(recurrence).toMatchObject({ frequency: 1, periodMax: 2, periodUnit: FhirPeriodUnit.Day });
        expect(recurrence?.period).toBeUndefined();
      } else if (fixture.codeOnly) expect(recurrence).toBeUndefined();
      else expect(recurrence).toMatchObject({ frequency: 1, period: 2, periodUnit: FhirPeriodUnit.Day });
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const)
        for (const realizationMode of ["normalized", "roundtrip"] as const) {
          const preview = formatSig(input, style, { locale, realizationMode });
          const body = preview.split(locale === "en" ? "; original directions:" : "; ข้อความเดิม:")[0];
          if (fixture.maximum) {
            expect(body).toContain(locale === "en" ? "once every up to 2 days" : "1 ครั้ง ทุกไม่เกิน 2 วัน");
            expect(body).not.toMatch(/every other day|วันเว้นวัน|QOD/u);
          } else expect(body).toContain(locale === "th" ? "วันเว้นวัน" : style === "short" ? "QOD" : "every other day");
          expect(preview).toContain(source);
        }
      const supply = () => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
      // An upper-only interval does not bound maximum supply. A compatible
      // timing code independently supplies its exact cadence; the uncoded
      // constraint remains useful for preview without inventing a minimum.
      if (fixture.maximum && !fixture.code)
        expect(supply).toThrow(expect.objectContaining({ code: "timing-required" }));
      else expect(supply()).toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: fixture.maximum ? "maximum" : "scheduled" });
      if (fixture.code) expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Hour }))
        .toMatchObject({ totalUnits: 0, unit: "tab", quantityKind: fixture.maximum ? "maximum" : "scheduled" });
      if (fixture.code) expect(nextDueDoses(input, query)).toEqual([
        "2026-12-07T09:00:00+00:00", "2026-12-09T09:00:00+00:00",
        "2026-12-11T09:00:00+00:00", "2026-12-13T09:00:00+00:00"
      ]);
      const suppliedRepeat = current.step![0].component[0].timing?.repeat;
      const projectedRepeat = projected.fhirNext.step![0].component[0].timing?.repeat;
      if (suppliedRepeat) expect(projectedRepeat).toMatchObject(suppliedRepeat);
      else expect(projectedRepeat).toBeUndefined();
      if (fixture.maximum) {
        expect(projectedRepeat?.period).toBeUndefined();
        expect(projectedRepeat?._period?.extension).toContainEqual({
          url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
        });
      }
      expect(projected.fhirNext.step![0].component[0].extension).toContainEqual(note);
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(current)).toBe(initial);
  });

  it.each([false, true])("selects zero-step primitive wording with a base value=%s", base => {
    const thai = "กลืนทั้งเม็ดพร้อมน้ำ", source = "Swallow whole with water";
    const primitive = { id: "authored-header", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
        { url: "lang", valueCode: "th" }, { url: "content", valueString: thai }
      ] }, note
    ] };
    for (const capped of [false, true]) {
      const current: FhirR6DosageInstruction = {
        ...(base ? { renderedInstruction: source } : {}), _renderedInstruction: primitive, step: [],
        ...(capped ? { safety: { doseLimit: [{ scope: "period", valueQuantity: { value: 2, unit: "tab" },
          period: { value: 1, unit: "d" } }] } } : {})
      };
      const initial = JSON.stringify(current);
      for (const input of currentViews(current)) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
        expect(course.stages).toHaveLength(0);
        expect(course.instruction).toBe(base ? source : undefined);
        for (const style of ["short", "long"] as const) for (const realizationMode of ["normalized", "roundtrip"] as const) {
          for (const locale of ["th", "th-TH"]) {
            const text = formatSig(input, style, { locale, realizationMode });
            expect(text).toContain(thai);
            if (capped && (realizationMode === "normalized" || !base))
              expect(text).toContain(style === "long" ? "สูงสุด 2 เม็ดต่อ 1 วัน" : "สูงสุด 2 เม็ด / 1 วัน");
            if (!capped) expect(text).toBe(thai);
            expect(text).not.toContain(source);
          }
          const english = formatSig(input, style, { locale: "en", realizationMode });
          if (base) expect(english).toContain(source);
          else expect(english).not.toContain(thai);
          if (capped && (realizationMode === "normalized" || !base))
            expect(english).toContain(style === "long" ? "maximum: 2 tablets per 1 day" : "maximum: 2 tab / 1 day");
        }
        expect(projected.fhirNext.renderedInstruction).toBe(base ? source : undefined);
        expect(projected.fhirNext._renderedInstruction).toEqual(primitive);
        if (capped) expect(projected.fhirNext.safety?.doseLimit).toEqual(current.safety!.doseLimit);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(current)).toBe(initial);
    }
  });
});


describe("short timing labels retain selected event ownership", () => {
  const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const note = { url: "https://example.test/current-event-note", valueString: "Keep current timing annotation" };
  const options = {
    orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 2,
    eventClock: { MORN: "07:15", AFT: "14:45", EVE: "19:45", HS: "22:00" },
    frequencyDefaults: { byCode: { AM: ["10:15"], PM: ["15:30"] } }
  };
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const cases: Array<{
    name: string; code?: string; textOnly?: boolean;
    repeat?: NonNullable<import("../src").FhirDosage["timing"]>["repeat"];
    clock: string; period?: number; en: string; th: string;
  }> = [
    { name: "AM with explicit morning", code: "AM", repeat: { when: [EventTiming.Morning] },
      clock: "07:15", en: "1 tab MORN", th: "1 เม็ด ตอนเช้า" },
    { name: "PM with explicit afternoon", code: "PM", repeat: { when: [EventTiming.Afternoon] },
      clock: "14:45", en: "1 tab AFT", th: "1 เม็ด ตอนบ่าย" },
    { name: "authored daily morning", code: "AM",
      repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when: [EventTiming.Morning] },
      clock: "07:15", en: "1 tab 1x/d MORN", th: "1 เม็ด วันละครั้ง ตอนเช้า" },
    { name: "offset morning", code: "AM", repeat: { when: [EventTiming.Morning], offset: 30 },
      clock: "07:45", en: "1 tab QD 30 minutes after the scheduled morning time", th: "1 เม็ด วันละครั้ง หลังเวลาเช้า 30 นาที" },
    { name: "code-only AM", code: "AM", clock: "10:15", en: "1 tab QD MORN", th: "1 เม็ด วันละครั้ง ตอนเช้า" },
    { name: "code-only PM", code: "PM", clock: "15:30", en: "1 tab QD AFT", th: "1 เม็ด วันละครั้ง ตอนบ่าย" },
    { name: "PM with independent evening", code: "PM", repeat: { when: [EventTiming.Evening] },
      clock: "19:45", en: "1 tab EVE", th: "1 เม็ด ตอนเย็น" },
    { name: "morning event alone", repeat: { when: [EventTiming.Morning] },
      clock: "07:15", en: "1 tab MORN", th: "1 เม็ด ตอนเช้า" },
    { name: "explicit clock", code: "AM", repeat: { timeOfDay: ["09:20:00"] },
      clock: "09:20", en: "1 tab 09:20", th: "1 เม็ด 09:20" },
    { name: "authored QAM daily", code: "QAM", textOnly: true,
      repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when: [EventTiming.Morning] },
      clock: "07:15", en: "1 tab QAM MORN", th: "1 เม็ด วันละครั้ง ตอนเช้า" },
    { name: "authored QAM every two days", code: "QAM", textOnly: true,
      repeat: { frequency: 1, period: 2, periodUnit: FhirPeriodUnit.Day, when: [EventTiming.Morning] },
      clock: "07:15", period: 2, en: "1 tab Q2D MORN", th: "1 เม็ด วันเว้นวัน ตอนเช้า" },
    { name: "offset event alone", repeat: { when: [EventTiming.Morning], offset: 30 },
      clock: "07:45", en: "1 tab 30 minutes after the scheduled morning time", th: "1 เม็ด หลังเวลาเช้า 30 นาที" },
    { name: "unshifted bedtime shorthand", code: "BED", repeat: { when: [EventTiming["Before Sleep"]] },
      clock: "22:00", en: "1 tab BED HS", th: "1 เม็ด BED ก่อนนอน" },
    { name: "shifted bedtime shorthand", code: "BED", repeat: { when: [EventTiming["Before Sleep"]], offset: 30 },
      clock: "21:30", en: "1 tab 30 minutes before bedtime", th: "1 เม็ด ก่อนนอน 30 นาที" },
    { name: "shifted bedtime with independent daily cadence", code: "BED",
      repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when: [EventTiming["Before Sleep"]], offset: 30 },
      clock: "21:30", en: "1 tab 1x/d 30 minutes before bedtime", th: "1 เม็ด วันละครั้ง ก่อนนอน 30 นาที" }
  ];

  it.each(cases)("keeps the complete timing and event for $name", fixture => {
    const code = fixture.code
      ? fixture.textOnly ? { text: fixture.code } : { coding: [{ system, code: fixture.code, extension: [note] }] }
      : undefined;
    const timing = { ...(code ? { code } : {}), ...(fixture.repeat ? { repeat: fixture.repeat } : {}), extension: [note] };
    const quantity = { value: 1, unit: "tab", extension: [note] };
    const row = { timing, doseAndRate: [{ doseQuantity: quantity }], extension: [note] };
    const r6: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    const initial = structuredClone({ row, r6 }), native = importCanonicalCourse(row), wire = projectCanonicalCourse(native);
    const dates = [5, 5 + (fixture.period ?? 1)].map(day =>
      "2026-01-" + String(day).padStart(2, "0") + "T" + fixture.clock + ":00+00:00");
    for (const input of [row, r6, native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
      const before = structuredClone(input), current = importCanonicalCourse(input);
      const member = current.stages[0].administrations[0], projected = projectCanonicalCourse(current);
      expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" })).toBe(fixture.en);
      expect(formatSig(input, "short", { locale: "th", realizationMode: "normalized" })).toBe(fixture.th);
      expect(member.amounts?.[0].quantity).toEqual(quantity);
      expect(member.schedule?.code).toEqual(code);
      expect(member.schedule?.recurrence?.anchors ?? []).toEqual(fixture.repeat?.when ?? []);
      expect(member.schedule?.recurrence?.clocks ?? []).toEqual(fixture.repeat?.timeOfDay ?? []);
      expect(member.schedule?.recurrence?.frequency).toBe(fixture.repeat?.frequency);
      expect(member.schedule?.recurrence?.period).toBe(fixture.repeat?.period);
      expect(member.schedule?.recurrence?.periodUnit).toBe(fixture.repeat?.periodUnit);
      expect(member.schedule?.recurrence?.offset).toBe(fixture.repeat?.offset);
      expect(projected.fhir[0].timing).toEqual(timing);
      expect(projected.fhirNext.step![0].component[0].timing).toEqual(timing);
      expect(projected.fhir[0].doseAndRate?.[0].doseQuantity).toEqual(quantity);
      expect(projected.fhir[0].extension).toContainEqual(note);
      expect(nextDueDoses(input, options)).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.period === 2 ? 2 : 4, unit: "tab" });
      expect(input).toStrictEqual(before);
    }
    expect({ row, r6 }).toStrictEqual(initial);
  });


  it.each([
    { source: "1 po am", event: EventTiming.Morning, clock: "07:15",
      batch: "1 tab PO AM MORN", en: "1 tab PO MORN", th: "1 เม็ด PO ตอนเช้า", code: { coding: [{ system, code: "AM" }], text: "AM" } },
    { source: "1 po pm", event: EventTiming.Evening, clock: "19:45",
      batch: "1 tab PO PM EVE", en: "1 tab PO PM EVE", th: "1 เม็ด PO PM ตอนเย็น", code: { text: "PM" } }
  ])("keeps parsed $source source and event meaning through fresh views", fixture => {
    const parsed = parseBatch(fixture.source, { context: { dosageForm: "tab" } }), saved = structuredClone(parsed);
    expect(formatParseBatch(parsed, "short")).toBe(fixture.batch);
    const native = importCanonicalCourse(parsed), wire = projectCanonicalCourse(native);
    for (const input of [native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      for (const [locale, expected] of [["en", fixture.en], ["th", fixture.th]] as const) {
        const text = formatSig(input, "short", { locale, realizationMode: "normalized" });
        const header = locale === "en" ? "Current: " : "ปัจจุบัน: ";
        const sourceLead = locale === "en" ? "; original directions:" : "; ข้อความเดิม:";
        const current = text.startsWith(header) ? text.slice(header.length).split(sourceLead)[0] : text;
        expect(current).toBe(expected);
      }
      const member = course.stages[0].administrations[0];
      expect(member.schedule?.recurrence?.anchors).toEqual([fixture.event]);
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.period).toBeUndefined();
      expect(projected.fhir[0].timing?.code).toEqual(fixture.code);
      expect(projected.fhirNext.step![0].component[0].timing?.code).toEqual(fixture.code);
      expect(course.instruction).toBe(fixture.source);
      expect(projected.fhirNext.renderedInstruction).toBe(fixture.source);
      expect(nextDueDoses(input, options)).toEqual([5, 6].map(day => "2026-01-0" + day + "T" + fixture.clock + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(fixture.source);
    expect(parsed).toStrictEqual(saved);
  });

  it.each(["en", "th"] as const)("keeps the complete %s short override and current defaults", locale => {
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ system, code: "AM" }] }, repeat: { when: [EventTiming.Morning] } } };
    const native = importCanonicalCourse(row), projected = projectCanonicalCourse(native);
    for (const input of [row, native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      let calls = 0;
      const expected = locale === "en" ? "1 tab MORN" : "1 เม็ด ตอนเช้า";
      const text = formatSig(input, "short", { locale, realizationMode: "normalized", i18n: {
        formatShort: context => {
          calls++;
          expect(context.clause.schedule?.when).toEqual([EventTiming.Morning]);
          expect(context.defaultText).toBe(expected);
          expect(context.formatDefault("short")).toBe(expected);
          expect(context.formatDefault("short")).toBe(expected);
          expect(context.formatDefault("long")).toBe(locale === "en"
            ? "Use 1 tablet in the morning." : "ใช้ครั้งละ 1 เม็ด ตอนเช้า.");
          return "Clinic owns this complete short text?!";
        }
      } });
      expect(text).toBe("Clinic owns this complete short text?!");
      expect(calls).toBe(1);
      expect(input).toStrictEqual(before);
    }
  });
});


describe("translated independent course directions with structured doses", () => {
  it.each([
    { base: false, componentText: false },
    { base: true, componentText: false },
    { base: true, componentText: true }
  ])("keeps selected header wording with base=$base, componentText=$componentText", ({ base, componentText }) => {
    const english = "Call the clinic before the first dose";
    const thai = "โทรหาคลินิกก่อนรับประทานยาครั้งแรก";
    const primitive = { id: "clinic-header", extension: [{
      url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
        { url: "lang", valueCode: "th" }, { url: "content", valueString: thai }
      ]
    }, { url: "urn:clinic:header-note", valueString: "retain current directions" }] };
    const dose = { value: 1, unit: "tab" };
    const current: FhirR6DosageInstruction = {
      ...(base ? { renderedInstruction: english } : {}), _renderedInstruction: primitive,
      step: [{ component: [{ ...(componentText ? { text: english } : {}), doseAndRate: [{ doseQuantity: dose }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["09:00:00"] } } }] }]
    };
    const before = JSON.stringify(current), native = importCanonicalCourse(current), projected = projectCanonicalCourse(native);
    for (const input of [current, native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const snapshot = JSON.stringify(input);
      for (const locale of ["th", "th-TH"]) for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale, realizationMode: "normalized" });
        expect(text).toContain(thai);
        expect(text).not.toContain(english);
        expect(text).toMatch(/(?:^|\s)1 (?:เม็ด|tab)(?=\s|[.;]|$)/u);
      }
      const output = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext;
      expect(output.renderedInstruction).toBe(base ? english : undefined);
      expect(output._renderedInstruction).toEqual(primitive);
      expect(output.step![0].component[0].doseAndRate![0].doseQuantity).toEqual(dose);
      expect(JSON.stringify(input)).toBe(snapshot);
    }
    const batch = fromFhir(current, { locale: "th" });
    expect(formatParseBatch(batch, "long")).toContain(thai);
    expect(JSON.stringify(current)).toBe(before);
  });
});


describe("review3f authored sparse R5 sequences", () => {
  it("keeps public repetition metadata keyed to the emitted authored sequence", () => {
    const rows: FhirDosage[] = [{ sequence: 10, text: "Take the supplied dose twice.",
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { count: 1, timeOfDay: ["09:00:00"] } } }];
    const metadata = { step: [{ sequence: 10, count: 2 }] };
    const before = structuredClone({ rows, metadata });
    const native = toDosageDetails(rows, undefined, metadata), batch = fromFhir(native);
    expect(batch.fhir[0].sequence).toBe(10);
    expect(batch.course?.step).toMatchObject([{ sequence: 10, count: 2 }]);
    const restored = toDosageDetails(batch.fhir, undefined, batch.course);
    expect(restored.step).toHaveLength(1);
    expect(restored.step![0].count).toBe(2);
    expect(restored.step![0].component).toHaveLength(1);
    expect(restored.step![0].component[0].text).toBe(rows[0].text);
    expect(nextDueDoses(restored, { orderedAt: "2026-01-01T00:00:00Z",
      from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 3 }))
      .toEqual(["2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00"]);
    expect({ rows, metadata }).toEqual(before);
  });
  it.each([false, true])("preserves external labels and dense stage semantics (concurrent %s)", concurrent => {
    const note = { url: "urn:clinic:sequence-note", valueString: "authored ordering" };
    const rows = (concurrent ? [
      { sequence: 10, value: 1, clock: "09:00:00" },
      { sequence: 10, value: 2, clock: "20:00:00" },
      { sequence: 20, value: 3, clock: "10:00:00" }
    ] : [{ sequence: 10, value: 2, clock: "09:00:00" }]).map((row, index) => ({
      sequence: row.sequence, _sequence: { id: "sequence-" + index, extension: [note] },
      id: "authored-dose-" + index, text: "Use the supplied dose and timing.", extension: [note],
      doseAndRate: [{ doseQuantity: { value: row.value, unit: "tab" } }],
      timing: { repeat: { count: 1, timeOfDay: [row.clock] } }
    }));
    const original = JSON.stringify(rows), course = importCanonicalCourse(rows), projected = projectCanonicalCourse(course);
    const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 5 };
    for (const input of [rows, course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(input), retained = importCanonicalCourse(input);
      expect(retained.stages.map(stage => stage.administrations.length)).toEqual(concurrent ? [2, 1] : [1]);
      const exported = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(exported.map(row => row.sequence)).toEqual(concurrent ? [10, 10, 20] : [10]);
      exported.forEach((row, index) => {
        expect(row._sequence).toEqual(rows[index]._sequence);
        expect(row.id).toBe(rows[index].id);
        expect(row.text).toBe(rows[index].text);
        expect(row.extension).toContainEqual(note);
        expect(row.doseAndRate).toEqual(rows[index].doseAndRate);
      });
      expect(nextDueDoses(input, query)).toEqual(concurrent ? [
        "2026-01-01T09:00:00+00:00", "2026-01-01T20:00:00+00:00", "2026-01-02T10:00:00+00:00"
      ] : ["2026-01-01T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 5, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: concurrent ? 6 : 2, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(rows)).toBe(original);
  });
});

describe("review3f conditional advisory timing ownership", () => {
  it.each([
    "If it causes nausea, you may take it with food.",
    "If it causes nausea, take it with food.",
    "If nausea occurs, you may take it with food."
  ])("retains conditional counsel without changing the standing schedule: %s", advice => {
    const source = "Take 1 tablet daily at 09:00. " + advice;
    const parsed = parseBatch(source), course = importCanonicalCourse(parsed), projected = projectCanonicalCourse(course);
    for (const input of [course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["09:00:00"] });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(member.predicate).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      if (advice.includes("may")) {
        // A local Action row need not repeat its separately selected condition.
        // Both wire versions must retain that condition on the optional Take.
        const graph = member.syntax?.instructionGraph;
        const conditional = graph?.relations?.find(relation =>
          relation.kind === AdviceRelation.If && relation.condition?.text?.includes("nausea"));
        expect(conditional?.toActionIndex).toBeDefined();
        const recipient = conditional?.toActionIndex;
        expect(recipient === undefined ? undefined : graph?.actions[recipient]).toMatchObject({
          modality: "may", predicate: { lemma: "take" }
        });
        expect(member.patientInstruction).toBe(advice.replace(/\.$/u, ""));
        expect(rows[0].additionalInstruction?.some(item => item.text?.includes("food"))).toBe(true);
      }
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toContain(advice.replace(/\.$/u, ""));
      expect(preview).not.toContain("you, you");
      expect(importCanonicalCourse(input).instruction).toBe(source);
      const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      expect(nextDueDoses(input, query)).toEqual(["2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.instructionGraph?.relations?.some(relation => relation.kind === "if" && relation.text?.includes("nausea"))).toBe(true);
    expect(clause.instructionGraph?.actions.some(action => action.predicate.semanticClass === "effect")).toBe(false);
    expect(clause.rawText).toBe(source);
  });
});


describe("requested course-header translation locale", () => {
  it.each([["en-GB", "Contact the surgery before the first dose"], ["en-AU", "Call the clinic before the first dose"]])(
    "selects the supplied %s wording while using the base formatter", (locale, expected) => {
    const header = { id: "clinic-header", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
        { url: "lang", valueCode: "en" }, { url: "content", valueString: "Call the clinic before the first dose" }
      ] },
      { url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
        { url: "lang", valueCode: "en-GB" }, { url: "content", valueString: "Contact the surgery before the first dose" }
      ] }
    ] };
    const source: FhirR6DosageInstruction = { _renderedInstruction: header, step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } }
    }] }] };
    const native = importCanonicalCourse(source), projected = projectCanonicalCourse(native);
    for (const input of [source, native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = structuredClone(input);
      for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale, realizationMode: "normalized" });
        expect(text).toContain(expected);
        expect(text.split(expected)).toHaveLength(2);
        expect(text).toMatch(/\b1 (?:tablet|tab)\b/u);
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext._renderedInstruction).toStrictEqual(header);
      expect(input).toStrictEqual(before);
    }
    expect(formatParseBatch(fromFhir(source, { locale }), "long")).toContain(expected);
  });
});


describe("whole-course R5 sequence restoration", () => {
  it.each([
    { labels: [0, 1, undefined], active: [1, 2, 2], groups: [[1], [2, 3]] },
    { labels: [1, 2, undefined], active: [1, 1, 2], groups: [[1, 3], [2]] },
    { labels: [10, 10, 20], active: [10, 10, 20], groups: [[1, 2], [3]] }
  ])("keeps strict consumers aligned with native stages for $labels", ({ labels, active, groups }) => {
    const note = { url: "urn:clinic:sequence-note", valueString: "authored ordering" };
    const rows = labels.map((sequence, index) => ({ id: "source-" + index,
      ...(sequence !== undefined ? { sequence, _sequence: { id: "sequence-" + index, extension: [note] } } : {}),
      text: "Use the supplied dose and timing.", extension: [note],
      doseAndRate: [{ doseQuantity: { value: index + 1, unit: "tab" } }],
      timing: { repeat: { count: 1, timeOfDay: ["09:00:00"] } } }));
    const source = structuredClone(rows), native = importCanonicalCourse(rows), wire = projectCanonicalCourse(native);
    for (const input of [rows, native, structuredClone(wire.fhir), structuredClone(wire.fhirNext)]) {
      const before = structuredClone(input), projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhir.map(row => row.sequence)).toEqual(active);
      // An independent strict consumer groups only the active sequence fields.
      const strict = toFhirR5Dosages(projected.fhirNext);
      expect(strict.map(row => row.sequence)).toEqual(active);
      for (const rows of [projected.fhir, strict]) {
        const plain = rows.map(row => ({ sequence: row.sequence, doseAndRate: row.doseAndRate }));
        expect(importCanonicalCourse(plain).stages.map(stage => stage.administrations.map(a => a.amounts![0].quantity!.value))).toEqual(groups);
      }
      for (const row of projected.fhir) {
        const original = rows.find(value => value.id === row.id)!;
        expect(row.text).toBe(original.text);
        expect(row.extension).toContainEqual(note);
        expect(row.doseAndRate).toEqual(original.doseAndRate);
        if (original.sequence !== undefined && row.sequence !== original.sequence) {
          const sources = row.extension?.flatMap(item => item.url === DOSAGE_RECONCILIATION_SOURCE_URL
            ? item.extension ?? [] : [item]);
          expect(sources).toContainEqual({ url: DOSAGE_RETAINED_R5_SEQUENCE_URL,
            valueDecimal: original.sequence, _valueDecimal: original._sequence });
        }
      }
      expect(input).toEqual(before);
    }
    expect(rows).toEqual(source);
  });
});


describe("review language event offset direction", () => {
  it.each([
    [EventTiming.Morning, "after the scheduled morning time", "หลังเวลาเช้า"],
    [EventTiming.Afternoon, "after the scheduled afternoon time", "หลังเวลาบ่าย"],
    [EventTiming.Noon, "after noon", "หลังเที่ยง"],
    [EventTiming.Evening, "after the scheduled evening time", "หลังเวลาเย็น"],
    [EventTiming.Night, "after the scheduled night time", "หลังเวลากลางคืน"],
    [EventTiming["Before Breakfast"], "before breakfast", "ก่อนอาหารเช้า"],
    [EventTiming["After Breakfast"], "after breakfast", "หลังอาหารเช้า"],
    [EventTiming.Wake, "after waking", "หลังตื่นนอน"],
    [EventTiming["Before Sleep"], "before bedtime", "ก่อนนอน"]
  ] as const)("states the direction for a selected %s event", (event, english, thai) => {
    const r6: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { when: [event], offset: 30 } }
    }] }] };
    for (const view of [r6, importCanonicalCourse(r6), toFhirR5Dosages(r6)]) {
      const before = JSON.stringify(view);
      for (const style of ["short", "long"] as const) {
        expect(formatSig(view, style, { locale: "en", realizationMode: "normalized" })).toContain("30 minutes " + english);
        expect(formatSig(view, style, { locale: "th", realizationMode: "normalized" })).toContain(thai + " 30 นาที");
      }
      expect(JSON.stringify(view)).toBe(before);
    }
  });
});


describe("independent guarded alternative scopes", () => {
  const choice = "Take 2 tablets at bedtime only if systolic BP > 100; otherwise take 1 tablet at bedtime";
  const independent = "Take 1 tablet in the morning only if systolic BP > 120";
  const numericChoice = "If systolic BP > 100, take 2 tablets at bedtime; otherwise take 1 tablet at bedtime";
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
    durationValue: 1, durationUnit: "d", timeZone: "UTC" } as const;
  it.each([
    { name: "single choice", source: choice, selected: 0, fallback: 1 },
    { name: "numeric guard before explicit postposed", source: numericChoice + "; " + independent,
      selected: 0, fallback: 1, independent: 2 },
    { name: "numeric guard before explicit fronted", source: numericChoice + "; Only if systolic BP > 120, take 1 tablet in the morning",
      selected: 0, fallback: 1, independent: 2 },
    { name: "postposed numeric guard before explicit", source: "Take 2 tablets at bedtime if systolic BP > 100; otherwise take 1 tablet at bedtime; " + independent,
      selected: 0, fallback: 1, independent: 2 },
    { name: "explicit guard before numeric", source: choice + "; If systolic BP > 120, take 1 tablet in the morning",
      selected: 0, fallback: 1, independent: 2 },
    { name: "earlier guard", source: independent + "; " + choice, selected: 1, fallback: 2, independent: 0 },
    { name: "earlier fronted guard", source: "Only if systolic BP > 120, take 1 tablet in the morning; " + choice,
      selected: 1, fallback: 2, independent: 0 },
    { name: "two fronted guards before fallback", source: "Only if systolic BP > 120, take 1 tablet in the morning; " +
      "Only if systolic BP > 100, take 2 tablets at bedtime; otherwise take 1 tablet at bedtime",
      selected: 1, fallback: 2, independent: 0 },
    ...["hold", "skip", "do not take"].map(verb => ({
      name: "earlier " + verb, source: independent + "; otherwise " + verb + "; " + choice,
      selected: 1, fallback: 2, independent: 0
    })),
    { name: "later hold", source: choice + "; " + independent + "; otherwise hold", selected: 0, fallback: 1, independent: 2 },
    { name: "fronted after hold", source: independent + "; otherwise hold; Only if systolic BP > 100, take 2 tablets at bedtime; otherwise take 1 tablet at bedtime",
      selected: 1, fallback: 2, independent: 0 }
  ])("retains the local fallback after $name", item => {
    const parsed = parseBatch(item.source);
    for (const input of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(item.independent === undefined ? 2 : 3);
      const selected = members[item.selected], fallback = members[item.fallback];
      expect(selected.predicate).toMatchObject({ kind: "measurement", operation: "gt", value: 100 });
      expect(fallback.predicate).toEqual({ kind: "not", condition: selected.predicate });
      expect(selected.choice?.groupId).toBeTruthy();
      expect(fallback.choice?.groupId).toBe(selected.choice!.groupId);
      expect(fallback.choice?.branchId).not.toBe(selected.choice!.branchId);
      if (item.independent !== undefined) {
        expect(members[item.independent].choice).toBeUndefined();
        expect(members[item.independent].predicate).toMatchObject({ kind: "measurement", operation: "gt", value: 120 });
      }
      // Assert each imported admission's own time independently of the
      // clinical truth table below; no unbounded search for a withheld dose.
      const timedMembers: Array<[typeof selected, string]> = [[selected, "22:00"], [fallback, "22:00"]];
      if (item.independent !== undefined) timedMembers.push([members[item.independent], "08:00"]);
      for (const [member, clock] of timedMembers) {
        expect(nextDueDoses({ kind: "course", stages: [{ administrations: [member] }] }, {
          ...query, limit: 1, eventClock: { MORN: "08:00", HS: "22:00" },
          alternativeChoices: member.choice ? { [member.choice.groupId]: member.choice.branchId } : undefined
        })).toEqual([`2027-01-01T${clock}:00+00:00`]);
      }
      for (const bp of [90, 100, 110, 130, undefined]) {
        const observations = bp === undefined ? {} : { "systolic bp": bp };
        const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, observations);
        expect(() => calculateTotalUnits({ dosage: input, ...query, evaluateCondition })).toThrow(/alternativeChoices/u);
        const independentAmount = item.independent !== undefined && bp !== undefined && bp > 120 ? 1 : 0;
        for (const [member, amount] of [
          [selected, bp !== undefined && bp > 100 ? 2 : 0],
          [fallback, bp !== undefined && bp <= 100 ? 1 : 0]
        ] as const) {
          expect(calculateTotalUnits({ dosage: input, ...query, evaluateCondition,
            alternativeChoices: { [member.choice!.groupId]: member.choice!.branchId } }).totalUnits)
            .toBe(independentAmount + amount);

        }
      }
      expect(input).toEqual(before);
    }
  });

  it("keeps two explicit choices independent across an intervening withholding guard", () => {
    const source = choice + "; Take 1 tablet at noon only if systolic BP > 120; otherwise hold; " +
      "Only if glucose > 180, take 3 tablets in the morning; otherwise take 1 tablet in the morning";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(5);
      const [first, firstFallback, independent, second, secondFallback] = members;
      expect(independent.choice).toBeUndefined();
      expect(first.choice?.groupId).toBeTruthy();
      expect(second.choice?.groupId).toBeTruthy();
      expect(first.choice!.groupId).not.toBe(second.choice!.groupId);
      expect(firstFallback.predicate).toEqual({ kind: "not", condition: first.predicate });
      expect(secondFallback.predicate).toEqual({ kind: "not", condition: second.predicate });
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { "systolic bp": 110, glucose: 170 });
      expect(() => calculateTotalUnits({ dosage: input, ...query, evaluateCondition,
        alternativeChoices: { [first.choice!.groupId]: first.choice!.branchId } })).toThrow(/alternativeChoices/u);
      expect(calculateTotalUnits({ dosage: input, ...query, evaluateCondition, alternativeChoices: {
        [first.choice!.groupId]: first.choice!.branchId,
        [secondFallback.choice!.groupId]: secondFallback.choice!.branchId
      } }).totalUnits).toBe(3);
      expect(input).toEqual(before);
    }
  });

  it("keeps a withholding-only clause out of the explicit choice contract", () => {
    const parsed = parseBatch(independent + "; otherwise hold");
    for (const input of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      expect(importCanonicalCourse(input).stages.flatMap(stage => stage.administrations).every(member => !member.choice)).toBe(true);
      for (const bp of [110, 130]) {
        expect(calculateTotalUnits({ dosage: input, ...query,
          evaluateCondition: condition => evaluateMedicationCondition(condition, { "systolic bp": bp }) }).totalUnits).toBe(bp > 120 ? 1 : 0);
      }
    }
  });
});


describe("weight-normalized maximum quantity ownership", () => {
  const query = { orderedAt: "2027-01-01T09:00:00Z", from: "2027-01-01T12:00:00Z",
    durationValue: 1, durationUnit: "d", timeZone: "UTC" } as const;
  const limits = [
    { text: "maximum 1 mg/kg/day", scope: "period" },
    { text: "maximum 1 mg/kg per day", scope: "period" },
    { text: "maximum 1 mg per kg per day", scope: "period" },
    { text: "max 1 mg/kg/day", scope: "period" },
    { text: "maximum 1 mg/kg per dose", scope: "administration" },
    { text: "maximum 1 mg per kg per dose", scope: "administration" }
  ];
  for (const clocked of [false, true]) it.each(limits)(
    "retains $text with clocked=" + clocked, ({ text, scope }) => {
      const source = "Take 1–2 mg/kg once" + (clocked ? " at 14:00" : "") + " as needed, " + text;
      const parsed = parseBatch(source);
      for (const dosage of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext), structuredClone(parsed.items[0].fhir)]) {
        const before = structuredClone(dosage);
        const administration = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(administration.amounts?.[0].range).toMatchObject({ low: { value: 1, unit: "mg/kg" }, high: { value: 2, unit: "mg/kg" } });
        expect(administration.limits).toMatchObject([{ scope, amount: { value: 1, unit: "mg/kg" },
          ...(scope === "period" ? { period: { value: 1, unit: "d" } } : {}) }]);
        for (const patientWeightKg of [undefined, 20]) {
          expect(calculateTotalUnits({ dosage, ...query, patientWeightKg })).toMatchObject({
            totalUnits: patientWeightKg ?? 1, unit: patientWeightKg === undefined ? "mg/kg" : "mg"
          });
        }
        expect(dosage).toEqual(before);
      }
      expect(parsed.meta.canonical.course.instruction).toBe(source);
    }
  );
  it.each([
    { maximum: "maximum 1 mg/kg per dose", expected: 40 },
    { maximum: "maximum 1 mg/kg per day", expected: 20 },
    { maximum: "maximum 20 mg per day", expected: 20 }
  ])("keeps the authored scope for $maximum across two daily opportunities", ({ maximum, expected }) => {
    const parsed = parseBatch("Take 1–2 mg/kg at 08:00 and 20:00, " + maximum);
    for (const dosage of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      expect(calculateTotalUnits({ dosage, ...query, orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", patientWeightKg: 20 }).totalUnits).toBe(expected);
    }
  });
  it("retains both normalized and absolute per-dose maxima through independent projections", () => {
    const parsed = parseBatch("Take 1–2 mg/kg at 08:00 and 20:00, maximum 1.5 mg/kg per dose, maximum 20 mg per dose");
    for (const dosage of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext), structuredClone(parsed.items[0].fhir)]) {
      const before = structuredClone(dosage);
      const administration = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(administration.limits).toHaveLength(2);
      expect(administration.limits).toEqual(expect.arrayContaining([
        expect.objectContaining({ scope: "administration", amount: expect.objectContaining({ value: 1.5, unit: "mg/kg" }) }),
        expect.objectContaining({ scope: "administration", amount: expect.objectContaining({ value: 20, unit: "mg" }) })
      ]));
      expect(calculateTotalUnits({ dosage, ...query, orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", patientWeightKg: 20 }).totalUnits).toBe(40);
      expect(dosage).toEqual(before);
    }
  });
  it("keeps a per-dose maximum on its own independent administration", () => {
    const parsed = parseBatch("Take 1–2 mg/kg in the morning, maximum 1 mg/kg per dose; Take 3 mg at bedtime");
    for (const dosage of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].limits).toMatchObject([{ scope: "administration", amount: { value: 1, unit: "mg/kg" } }]);
      expect(members[1].limits).toBeUndefined();
      expect(calculateTotalUnits({ dosage, ...query, orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", patientWeightKg: 20 }).totalUnits).toBe(23);
    }
  });
  it.each([["per dose", "administration"], ["per day", "period"]])(
    "keeps a local ceiling %s without dropping either measured command", (anchor, scope) => {
      const source = "Take 1 tablet in the morning, maximum 1 tablet " + anchor + "; Take 3 mg at bedtime";
      const parsed = parseBatch(source);
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
        const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
        expect(rows.map(row => [row.amounts?.[0]?.quantity?.value, row.amounts?.[0]?.quantity?.unit]))
          .toEqual([[1, "tab"], [3, "mg"]]);
        expect(rows[0].limits).toMatchObject([{ scope, amount: { value: 1, unit: "tab" } }]);
        expect(rows[1].limits).toBeUndefined();
        expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
      }
    });
  it("preserves an ordinary weight-based dose and its required weight context", () => {
    const parsed = parseBatch("Take 1–2 mg/kg once as needed");
    expect(parsed.meta.canonical.course.stages[0].administrations[0].limits).toBeUndefined();
    expect(calculateTotalUnits({ dosage: parsed.meta.canonical.course, ...query, patientWeightKg: 20 }).totalUnits).toBe(40);
    expect(calculateTotalUnits({ dosage: parsed.meta.canonical.course, ...query }).unit).toBe("mg/kg");
  });
});

describe("independent fronted guard scopes without alternatives", () => {
  const p1 = "Take 1 tablet in the morning only if systolic BP > 120";
  const f1 = "Only if systolic BP > 120, take 1 tablet in the morning";
  const p2 = "Take 2 tablets at bedtime only if systolic BP > 100";
  const f2 = "Only if systolic BP > 100, take 2 tablets at bedtime";
  it.each([
    { name: "two postposed", source: p1 + "; " + p2, amounts: [1, 2], expected: [0, 0, 2, 2, 3, 3, 3, 0] },
    { name: "later fronted", source: p1 + "; " + f2, amounts: [1, 2], expected: [0, 0, 2, 2, 3, 3, 3, 0] },
    { name: "earlier fronted", source: f1 + "; " + p2, amounts: [1, 2], expected: [0, 0, 2, 2, 3, 3, 3, 0] },
    { name: "two fronted", source: f1 + "; " + f2, amounts: [1, 2], expected: [0, 0, 2, 2, 3, 3, 3, 0] },
    { name: "later compound fronted", source: p1 + "; Only if systolic BP > 100 and systolic BP < 140, take 2 tablets at bedtime",
      amounts: [1, 2], expected: [0, 0, 2, 2, 3, 1, 1, 0] },
    { name: "three fronted", source: f1 + "; " + f2 + "; Only if systolic BP > 140, take 0.5 tablet at noon",
      amounts: [1, 2, 0.5], expected: [0, 0, 2, 2, 3, 3, 3.5, 0] },
    { name: "single fronted", source: f2, amounts: [2], expected: [0, 0, 2, 2, 2, 2, 2, 0] },
    { name: "after withholding", source: p1 + "; otherwise hold; " + f2, hold: true,
      amounts: [1, 2], expected: [0, 0, 2, 2, 3, 3, 3, 0] },
    { name: "unguarded continuation after withholding", source: p1 + "; otherwise hold; Take 2 tablets at bedtime",
      amounts: [1, 2], hold: true, unguarded: 1, expected: [2, 2, 2, 2, 3, 3, 3, 2] },
    { name: "unconditional prefix", source: "Take 1 tablet in the morning; " + f2,
      amounts: [1, 2], unguarded: 0, expected: [1, 1, 3, 3, 3, 3, 3, 1] }
  ])("keeps every independent predicate for $name", ({ source, amounts, expected, unguarded, hold }) => {
    const parsed = parseBatch(source);
    for (const dosage of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(dosage);
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual(amounts);
      if (hold) for (let index = 0; index < members.length; index++) {
        const syntax = members[index].syntax;
        const graph = syntax?.instructionGraph;
        const withholding = graph?.actions.filter(action => action.predicate.semanticClass === "withhold-administration") ?? [];
        expect(withholding).toHaveLength(index === 0 ? 1 : 0);
        if (index === 0) {
          expect(source.slice(withholding[0].span.start, withholding[0].span.end)).toBe("hold");
          const target = graph!.actions.indexOf(withholding[0]);
          expect(graph!.relations?.find(edge => edge.toActionIndex === target && edge.kind === AdviceRelation.Unless)
            ?.condition?.measurement).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 120 });
        }
        expect(syntax?.leftovers ?? []).toHaveLength(0);
      }
      for (const [index, member] of members.entries()) {
        expect(member.choice).toBeUndefined();
        expect(Boolean(member.predicate)).toBe(index !== unguarded);
      }
      for (const [index, bp] of [90, 100, 110, 120, 130, 140, 150, undefined].entries()) {
        expect(calculateTotalUnits({ dosage, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          durationValue: 1, durationUnit: "d", timeZone: "UTC",
          evaluateCondition: condition => evaluateMedicationCondition(condition, bp === undefined ? {} : { "systolic bp": bp })
        }).totalUnits).toBe(expected[index]);
      }
      expect(dosage).toEqual(before);
    }
  });
});


describe("review2623 excluded ranged event possibilities", () => {
  const fixtures: { id: string; clock: string; from: string; minutes: number; excluded: string[]; expected: number | string; exact?: boolean; delay?: number }[] = [
 {id:'whole-range-excluded',clock:'08:00',from:'2027-01-01T00:00:00Z',minutes:1440,excluded:['2027-01-01'],expected:0},
 {id:'whole-range-eligible',clock:'08:00',from:'2027-01-01T00:00:00Z',minutes:1440,excluded:[],expected:'timing-required'},
 {id:'another-date-excluded',clock:'08:00',from:'2027-01-01T00:00:00Z',minutes:1440,excluded:['2027-01-02'],expected:'timing-required'},
 {id:'cross-midnight-one-date-eligible',clock:'00:45',from:'2026-12-31T23:30:00Z',minutes:60,excluded:['2027-01-01'],expected:'timing-required'},
 {id:'cross-midnight-both-dates-excluded',clock:'00:45',from:'2026-12-31T23:30:00Z',minutes:60,excluded:['2026-12-31','2027-01-01'],expected:0},
 {id:'cross-midnight-only-excluded-query-overlap',clock:'00:45',from:'2027-01-01T00:00:00Z',minutes:60,excluded:['2027-01-01'],expected:0},
 {id:'exact-offset-excluded',clock:'08:00',from:'2027-01-01T00:00:00Z',minutes:1440,excluded:['2027-01-01'],exact:true,expected:0},
 {id:'range-outside-query',clock:'08:00',from:'2027-01-01T09:00:00Z',minutes:60,excluded:[],expected:0}
];

  fixtures.push(
    { id: "delayed-range-second-date-eligible", clock: "08:00", from: "2027-01-01T00:00:00Z", minutes: 2880, excluded: ["2027-01-01"], delay: 1005, expected: "timing-required" },
    { id: "delayed-range-first-date-eligible", clock: "08:00", from: "2027-01-01T00:00:00Z", minutes: 2880, excluded: ["2027-01-02"], delay: 1005, expected: "timing-required" },
    { id: "delayed-range-only-excluded-query-overlap", clock: "08:00", from: "2027-01-02T00:00:00Z", minutes: 60, excluded: ["2027-01-02"], delay: 1005, expected: 0 }
  );
  it.each(fixtures)("$id retains uncertainty only on eligible possible dates", fixture => {
    const native: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      ...(fixture.delay !== undefined ? { delayMinutes: fixture.delay } : {}),
      ...(fixture.excluded.length ? { excludedDates: fixture.excluded } : {}),
      schedule: { explicitEvents: ["2027-01-01"], recurrence: {
        anchors: [EventTiming["Before Breakfast"]],
        ...(fixture.exact ? { offset: 30 } : { offsetMin: 30, offsetMax: 60 })
      } }
    }] }] };
    const projected = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(toFhirR5Dosages(projected.fhir))), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const saved = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.explicitEvents).toEqual(["2027-01-01"]);
      expect(member.schedule?.recurrence?.anchors).toEqual(["ACM"]);
      expect(member.schedule?.recurrence).toMatchObject(fixture.exact ? { offset: 30 } : { offsetMin: 30, offsetMax: 60 });
      expect(member.excludedDates ?? []).toEqual(fixture.excluded);
      expect(member.delayMinutes).toBe(fixture.delay);
      const calculate = () => calculateTotalUnits({ dosage: input, orderedAt: "2026-12-31T00:00:00Z", from: fixture.from,
        timeZone: "UTC", eventClock: { CM: fixture.clock }, durationValue: fixture.minutes, durationUnit: "min" });
      if (typeof fixture.expected === "number") expect(calculate()).toMatchObject({ totalUnits: fixture.expected, unit: "tab" });
      else expect(calculate).toThrowError(expect.objectContaining({ code: fixture.expected }));
      expect(input).toEqual(saved);
    }
  });
});


describe("calendar frequency across eligible weekdays", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const days = [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday];
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  const views = (repeat: NonNullable<FhirDosage["timing"]>["repeat"]) => {
    const r5: FhirDosage[] = [{
      extension: [{ url: "urn:clinic:calendar-frequency-note", valueString: "retain" }],
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat }
    }];
    const native = importCanonicalCourse(fresh(r5));
    return [native, fresh(r5), fresh(projectCanonicalCourse(native).fhirNext)];
  };
  const nativeViews = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const cases: Array<{ label: string; unit: FhirPeriodUnit; frequency?: number;
    days?: FhirDayOfWeek[]; clock?: string; due: string[]; total: number }> = [
    { label: "monthly omitted frequency", unit: FhirPeriodUnit.Month,
      due: ["2027-01-04", "2027-02-01"], total: 1 },
    { label: "monthly explicit once", unit: FhirPeriodUnit.Month, frequency: 1,
      due: ["2027-01-04", "2027-02-01"], total: 1 },
    { label: "monthly explicit twice", unit: FhirPeriodUnit.Month, frequency: 2,
      due: ["2027-01-04", "2027-01-07"], total: 2 },
    { label: "monthly single weekday", unit: FhirPeriodUnit.Month, days: [FhirDayOfWeek.Monday],
      due: ["2027-01-04", "2027-02-01"], total: 1 },
    { label: "weekly omitted frequency", unit: FhirPeriodUnit.Week,
      due: ["2027-01-04", "2027-01-11"], total: 1 },
    { label: "weekly explicit once", unit: FhirPeriodUnit.Week, frequency: 1,
      due: ["2027-01-04", "2027-01-11"], total: 1 },
    { label: "weekly explicit twice", unit: FhirPeriodUnit.Week, frequency: 2,
      due: ["2027-01-04", "2027-01-07"], total: 2 },
    { label: "daily omitted frequency", unit: FhirPeriodUnit.Day,
      due: ["2027-01-04", "2027-01-07"], total: 2 },
    { label: "daily explicit once", unit: FhirPeriodUnit.Day, frequency: 1,
      due: ["2027-01-04", "2027-01-07"], total: 2 },
    { label: "monthly clocked once", unit: FhirPeriodUnit.Month, frequency: 1, clock: "08:00:00",
      due: ["2027-01-04", "2027-02-01"], total: 1 },
    { label: "monthly clocked twice", unit: FhirPeriodUnit.Month, frequency: 2, clock: "08:00:00",
      due: ["2027-01-04", "2027-01-07"], total: 2 },
    { label: "annual once", unit: FhirPeriodUnit.Year, frequency: 1,
      due: ["2027-01-04", "2028-01-03"], total: 1 },
    { label: "annual twice", unit: FhirPeriodUnit.Year, frequency: 2,
      due: ["2027-01-04", "2027-01-07"], total: 2 },
    { label: "annual clocked once", unit: FhirPeriodUnit.Year, frequency: 1, clock: "08:00:00",
      due: ["2027-01-04", "2028-01-03"], total: 1 },
    { label: "weekly clocked omitted frequency", unit: FhirPeriodUnit.Week, clock: "08:00:00",
      due: ["2027-01-04", "2027-01-11"], total: 1 }
  ];
  it.each(cases)("uses the authored period cardinality for $label in native, R5, and R6", fixture => {
    for (const input of views({ period: 1, periodUnit: fixture.unit, dayOfWeek: fixture.days ?? days,
      ...(fixture.frequency === undefined ? {} : { frequency: fixture.frequency }),
      ...(fixture.clock ? { timeOfDay: [fixture.clock] } : {}),
      boundsPeriod: { start: "2027-01-01", end: fixture.unit === FhirPeriodUnit.Year ? "2028-12-31" : "2027-02-28" }
    })) {
      const before = JSON.stringify(input), recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!;
      expect(recurrence.frequency).toBe(fixture.frequency);
      expect(recurrence).toMatchObject({ period: 1, periodUnit: fixture.unit, dayOfWeek: fixture.days ?? days });
      const due = nextDueDoses(input, query);
      expect(due.map(at => at.slice(0, 10))).toEqual(fixture.due);
      if (fixture.clock) expect(due.every(at => at.slice(11, 19) === fixture.clock)).toBe(true);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.total, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([false, true])("keeps every selected weekday when no period was authored (clocked: %s)", clocked => {
    for (const input of views({ dayOfWeek: days, ...(clocked ? { timeOfDay: ["08:00:00"] } : {}) })) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, query).map(at => at.slice(0, 10))).toEqual(["2027-01-04", "2027-01-07"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(2);
      const repeat = importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!;
      expect(repeat.period).toBeUndefined(); expect(repeat.frequency).toBeUndefined();
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { frequency: undefined, clocked: false }, { frequency: 1, clocked: false },
    { frequency: undefined, clocked: true }, { frequency: 1, clocked: true }
  ])("keeps a monthly allowance anchored to its source month on later queries ($frequency/$clocked)", fixture => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { period: 1, periodUnit: FhirPeriodUnit.Month, dayOfWeek: days, count: 2,
        ...(fixture.frequency === undefined ? {} : { frequency: fixture.frequency }),
        ...(fixture.clocked ? { clocks: ["08:00:00"] } : {}),
        calendarWindow: { start: "2027-01-15" }, weekdayOrdinal: 1 } }
    }] }] };
    for (const input of nativeViews(course)) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!.weekdayOrdinal).toBe(1);
      const before = JSON.stringify(input), context = { ...query, orderedAt: "2027-01-15T00:00:00Z" };
      // January's first weekdays predate the order. The next selected period
      // starts on Feb 1, not the Feb 15 anniversary of the treatment start.
      expect(nextDueDoses(input, { ...context, from: "2027-02-01T00:00:00Z" }).map(at => at.slice(0, 10)))
        .toEqual(["2027-02-01", "2027-03-01"]);
      expect(nextDueDoses(input, { ...context, from: "2027-02-20T00:00:00Z" }).map(at => at.slice(0, 10)))
        .toEqual(["2027-03-01"]);
      expect(calculateTotalUnits({ dosage: input, ...context, from: "2027-02-01T00:00:00Z",
        durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
      expect(calculateTotalUnits({ dosage: input, ...context, from: "2027-02-20T00:00:00Z",
        durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(0);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains the origin-derived weekday position when no ordinal was authored", () => {
    for (const input of views({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Month,
      dayOfWeek: days, timeOfDay: ["08:00:00"], boundsPeriod: { start: "2027-01-15" }
    })) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, { ...query, orderedAt: "2027-01-15T00:00:00Z", from: "2027-02-01T00:00:00Z" })
        .map(at => at.slice(0, 10))).toEqual(["2027-02-15", "2027-03-15"]);
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!.weekdayOrdinal).toBeUndefined();
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("uses actual monthly administrations in the existing constrained course replay", () => {
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 2, unit: FhirPeriodUnit.Month }, cycleCount: 1,
      stages: [{ administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Month,
          dayOfWeek: days, clocks: ["08:00:00", "20:00:00"], calendarWindow: { start: "2027-01-01" } } },
        limits: [{ scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 1, unit: FhirPeriodUnit.Day } }]
      }] }] };
    for (const input of nativeViews(course)) {
      const before = JSON.stringify(input), later = { ...query, from: "2027-01-06T00:00:00Z" };
      const recorded = { ...later, priorDoseTimes: ["2027-01-04T10:00:00Z"] };
      expect(nextDueDoses(input, later)).toEqual(["2027-02-01T08:00:00+00:00", "2027-02-01T20:00:00+00:00"]);
      expect(nextDueDoses(input, recorded)).toEqual(["2027-01-07T08:00:00+00:00", "2027-02-01T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...later, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(0);
      expect(calculateTotalUnits({ dosage: input, ...recorded, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
      expect(nextDueDoses(input, { ...recorded, priorDoseTimes: ["2027-01-04T09:00:00Z", "2027-01-04T20:00:00Z"] }))
        .toEqual(["2027-02-01T08:00:00+00:00", "2027-02-01T20:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([undefined, 1])("spends monthly ranged supply allowance after the quantity cap admits a dose (%s)", frequency => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }],
      schedule: { recurrence: { period: 1, periodUnit: FhirPeriodUnit.Month, dayOfWeek: days,
        ...(frequency === undefined ? {} : { frequency }), clocks: ["08:00:00", "20:00:00"],
        calendarWindow: { start: "2027-01-04" } } },
      limits: [{ scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 24, unit: FhirPeriodUnit.Hour } }]
    }] }] };
    for (const input of nativeViews(course)) {
      const before = JSON.stringify(input), context = { ...query,
        orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        priorDoseTimes: ["2027-01-03T20:00:00Z"] };
      // A prior two-tablet administration blocks the first clock until 20:00.
      // Rejection at 08:00 cannot consume this month's one administration.
      expect(nextDueDoses(input, context)).toEqual(["2027-01-04T20:00:00+00:00", "2027-02-01T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...context, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("continuing administration caps across unrelated stage cuts", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  type Kind = "rolling" | "lifetime";
  type Shape = "single" | "split" | "reverse" | "independent";
  const fixture = (kind: Kind, shape: Shape) => {
    const cap = kind === "rolling" ? " max 1 drop per 48 hours" : "";
    const cut = kind === "rolling" ? 1 : 2;
    const right = "Instill 1 drop OD at 08:00 daily for 5 days" + cap;
    const left = `instill 1 drop OS at 20:00 daily for ${cut} days then 2 drops OS at 20:00 daily for ${5 - cut} days`;
    const source = shape === "single" ? right : shape === "independent"
      ? `Instill 1 drop OD at 08:00 daily for ${cut} days${cap} then instill 1 drop OD at 08:00 daily for ${5 - cut} days${cap}`
      : shape === "reverse" ? left + "; " + right : right + "; " + left;
    const native = structuredClone(parseBatch(source).meta.canonical.course!);
    // A supported typed lifetime limit; no English lifetime-maximum grammar is assumed.
    if (kind === "lifetime") for (const stage of native.stages) for (const member of stage.administrations)
      if (member.target?.coding?.some(code => code.code === "1290032005"))
        member.limits = [{ scope: "lifetime", amount: { value: 3, unit: "drop" } }];
    const projected = projectCanonicalCourse(native);
    return { native, "fresh R5": fresh(toFhirR5Dosages(projected.fhir)), "fresh R6": fresh(projected.fhirNext) };
  };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  const instant = (day: number, hour: string) => `2027-01-0${day}T${hour}:00:00.000Z`;
  const cases: Array<{ kind: Kind; shape: Shape; totals: number[] }> = [
    { kind: "rolling", shape: "single", totals: [1, 2, 3, 2] },
    { kind: "rolling", shape: "split", totals: [4, 9, 12, 10] },
    { kind: "rolling", shape: "reverse", totals: [4, 9, 12, 10] },
    { kind: "rolling", shape: "independent", totals: [2, 3, 3, 2] },
    { kind: "lifetime", shape: "single", totals: [2, 3, 3, 3] },
    { kind: "lifetime", shape: "split", totals: [4, 9, 11, 10] },
    { kind: "lifetime", shape: "reverse", totals: [4, 9, 11, 10] },
    { kind: "lifetime", shape: "independent", totals: [2, 4, 5, 4] }
  ];
  describe.each(["native", "fresh R5", "fresh R6"] as const)("in %s", form => {
    it.each(cases)("preserves the $kind cap owner through $shape windows", ({ kind, shape, totals }) => {
      const input = fixture(kind, shape)[form], before = structuredClone(input);
      const parallel = shape === "split" || shape === "reverse";
      const right = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .filter(member => member.target?.coding?.some(code => code.code === "1290032005"));
      expect(right).toHaveLength(shape === "single" ? 1 : 2);
      for (const member of right) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(member.limits).toContainEqual(expect.objectContaining({
          scope: kind === "rolling" ? "period" : "lifetime",
          amount: expect.objectContaining({ value: kind === "rolling" ? 1 : 3, unit: "drop" })
        }));
      }
      if (kind === "rolling") {
        const rightDays = shape === "independent" ? [1, 2, 4] : [1, 3, 5];
        const expected = [...rightDays.map(day => instant(day, "08")),
          ...(parallel ? [1, 2, 3, 4, 5].map(day => instant(day, "20")) : [])].sort();
        expect(nextDueDoses(input, { ...query, limit: 20 }).map(at => new Date(at).toISOString())).toEqual(expected);
        // Querying later without actual history must not invent an earlier administration.
        const lateExpected = [...[2, 4].map(day => instant(day, "08")),
          ...(parallel ? [2, 3, 4, 5].map(day => instant(day, "20")) : [])].sort();
        expect(nextDueDoses(input, { ...query, from: "2027-01-02T00:00:00Z", limit: 20 })
          .map(at => new Date(at).toISOString())).toEqual(lateExpected);
      }
      for (const [index, durationValue] of [2, 4, 5].entries())
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue, durationUnit: "d" }))
          .toMatchObject({ totalUnits: totals[index], unit: "drop" });
      expect(calculateTotalUnits({ dosage: input, ...query, from: "2027-01-02T00:00:00Z",
        durationValue: 4, durationUnit: "d" })).toMatchObject({ totalUnits: totals[3], unit: "drop" });
      expect(input).toEqual(before);
    });

    it.each([
      { kind: "rolling" as const, shape: "split" as const, total: 10 },
      { kind: "rolling" as const, shape: "reverse" as const, total: 10 },
      { kind: "lifetime" as const, shape: "split" as const, total: 9 },
      { kind: "lifetime" as const, shape: "reverse" as const, total: 9 }
    ])("combines actual prior use with accepted future $kind use across $shape cuts", ({ kind, shape, total }) => {
      const input = fixture(kind, shape)[form], before = structuredClone(input);
      const context = { ...query, from: "2027-01-02T00:00:00Z", priorDoseTimes: ["2027-01-01T08:00:00Z"] };
      if (kind === "rolling") {
        const expected = [...[3, 5].map(day => instant(day, "08")), ...[2, 3, 4, 5].map(day => instant(day, "20"))].sort();
        expect(nextDueDoses(input, { ...context, limit: 20 }).map(at => new Date(at).toISOString())).toEqual(expected);
      }
      // Lifetime limits constrain supply only; no lifetime scheduling oracle is introduced.
      expect(calculateTotalUnits({ dosage: input, ...context, durationValue: 4, durationUnit: "d" }))
        .toMatchObject({ totalUnits: total, unit: "drop" });
      expect(input).toEqual(before);
    });
  });
});


describe("fractional-week cadence beside an omitted frequency", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  it.each([
    { name: "one seventh of a week", period: 1 / 7, periodUnit: FhirPeriodUnit.Week,
      due: ["2027-01-04T08:00:00+00:00", "2027-01-07T08:00:00+00:00"], total: 2 },
    { name: "equivalent one day", period: 1, periodUnit: FhirPeriodUnit.Day,
      due: ["2027-01-04T08:00:00+00:00", "2027-01-07T08:00:00+00:00"], total: 2 },
    { name: "integral one week", period: 1, periodUnit: FhirPeriodUnit.Week,
      due: ["2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00"], total: 1 }
  ])("preserves the existing $name alignment", ({ period, periodUnit, due, total }) => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { period, periodUnit, dayOfWeek: ["mon", "thu"], clocks: ["08:00:00"] } }
    }] }] };
    const before = structuredClone(course);
    expect(nextDueDoses(course, query)).toEqual(due);
    expect(calculateTotalUnits({ dosage: course, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: total, unit: "tab" });
    expect(course.stages[0].administrations[0].schedule!.recurrence!.frequency).toBeUndefined();
    expect(course).toEqual(before);
  });
});


describe("a8e review quantity periods and calendar coding", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    ["in any 24 hours", 24, FhirPeriodUnit.Hour, 9],
    ["in any day", undefined, undefined, 12, true],
    ["in 24 hours", 24, FhirPeriodUnit.Hour, 9],
    ["", undefined, undefined, 3]
  ] as const)("retains the clinical maximum period %s", (periodText, period, periodUnit, total, rollingCivil) => {
    const source = "Take 1 tablet every 6 hours for 3 days, maximum 3 doses" + (periodText ? " " + periodText : "");
    const parsed = parseBatch(source);
    expect(parsed.items[0].meta.canonical.clauses[0].rawText).toBe(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const coding = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].timing?.code?.coding;
      const constrainedSystem = "urn:ezmedicationinput:CodeSystem:timing-shorthand";
      const ordinarySystem = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
      expect(coding).toContainEqual({ system: rollingCivil ? ordinarySystem : constrainedSystem, code: "Q6H" });
      expect(coding).not.toContainEqual({ system: rollingCivil ? constrainedSystem : ordinarySystem, code: "Q6H" });
      if (rollingCivil) {
        expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
        expect(member.schedule?.recurrence?.countMax).toBeUndefined();
        expect(member.limits).toContainEqual(expect.objectContaining({ count: 3, scope: "period", text: "maximum 3 doses in any day" }));
      } else if (period !== undefined) {
        expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 3, period, periodUnit });
        expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      } else {
        expect(member.schedule?.recurrence?.countMax).toBe(3);
        expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      }
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", durationValue: 3, durationUnit: FhirPeriodUnit.Day,
        timeZone: "UTC" }).totalUnits).toBe(total);
      expect(input).toEqual(before);
    }
  });

  it.each([
    ["Take 1 tablet on the first Monday of every month", "MO", true, 1],
    ["Take 1 tablet every month", "MO", false, undefined],
    ["Take 1 tablet every week on Monday", "WK", true, undefined],
    ["Take 1 tablet every week", "WK", false, undefined],
    ["Take 1 tablet every 6 hours", "Q6H", false, undefined]
  ] as const)("keeps the exact timing-code meaning for %s", (source, code, restricted, ordinal) => {
    const parsed = parseBatch(source, { datePolicy: { referenceDate: "2027-01-01" } });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const output = projectCanonicalCourse(course), member = course.stages[0].administrations[0];
      const expectedSystem = restricted ? "urn:ezmedicationinput:CodeSystem:timing-shorthand"
        : "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
      expect(output.fhir[0].timing?.code?.coding).toContainEqual({ system: expectedSystem, code });
      if (restricted) expect(member.schedule?.recurrence?.dayOfWeek).toEqual(["mon"]);
      expect(member.schedule?.recurrence?.weekdayOrdinal).toBe(ordinal);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      if (ordinal === 1) expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("first Monday");
      expect(input).toEqual(before);
    }
  });
});


describe("a8e review selected calendar phase endpoints", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-03T00:00:00Z", timeZone: "UTC" };
  it.each([false, true])("retains an inherited month start without promising continuation (final=%s)", final => {
    const boundary = (value: number) => ({
      contextCode: { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] },
      offsetDuration: { value, unit: "mo", code: "mo", system: "http://unitsofmeasure.org" }
    });
    const component = (value: number) => [{
      doseAndRate: [{ doseQuantity: { value, unit: "mg" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
    }];
    const raw: FhirR6DosageInstruction = { step: [
      { end: boundary(1), component: component(3) },
      { component: component(2) },
      ...(!final ? [{ start: boundary(2), component: component(1) }] : [])
    ] };
    for (const input of [fresh(raw), fresh(toFhirR5Dosages(raw)), importCanonicalCourse(raw)]) {
      const before = structuredClone(input), preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (final) expect(preview).toContain("From 1 month after treatment start onward: Use 2 mg");
      else {
        expect(preview).toContain("1 month after treatment start: Use 2 mg");
        expect(preview).not.toContain("From 1 month after treatment start onward");
        expect(preview).toContain("From 2 months after treatment start onward: Use 1 mg");
      }
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-02-28T00:00:00Z", durationValue: 2, durationUnit: FhirPeriodUnit.Day, timeZone: "UTC" }).totalUnits)
        .toBe(final ? 4 : 3);
      expect(importCanonicalCourse(input).stages.map(stage => stage.administrations[0].amounts?.[0].quantity?.value))
        .toEqual(final ? [3, 2] : [3, 2, 1]);
      expect(input).toEqual(before);
    }
  });

  it.each([
    { selector: "on day 15 of each month", expectedDays: ["2027-01-03T09:00:00+00:00", "2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"], total: 16 },
    { selector: "on Mondays", expectedDays: ["2027-01-03T09:00:00+00:00", "2027-01-04T00:00:00+00:00", "2027-01-11T00:00:00+00:00"], total: 7 },
    { selector: "daily at 20:00", expectedDays: ["2027-01-03T09:00:00+00:00", "2027-01-03T20:00:00+00:00", "2027-01-04T20:00:00+00:00"], total: 29 },
    { selector: "daily", expectedDays: ["2027-01-03T09:00:00+00:00", "2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"], total: 28 }
  ])("ends the prior daily phase at the selected successor $selector", ({ selector, expectedDays, total }) => {
    const source = "1 drop OD daily from 2027-01-01 then 2 drops OD " + selector + " from 2027-01-03";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(expectedDays);
      expect(calculateTotalUnits({ dosage: input, ...query, from: "2027-01-01T00:00:00Z",
        durationValue: 15, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(total);
      expect(course.stages.map(stage => stage.administrations[0].amounts?.[0].quantity?.value)).toEqual([1, 2]);
      if (selector === "on day 15 of each month")
        expect(course.stages[1].administrations[0].schedule?.recurrence?.monthDays).toEqual([15]);
      expect(input).toEqual(before);
    }
  });

  it("preserves a precise timestamp cutoff before a selected month day", () => {
    const component = (value: number, start: string, monthDays?: number[]) => ({
      kind: "administration" as const, amounts: [{ quantity: { value, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
        clocks: ["09:00:00"], calendarWindow: { start }, ...(monthDays ? { monthDays } : {}) } }
    });
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [component(1, "2027-01-01")] },
      { administrations: [component(2, "2027-01-03T12:00:00Z", [15])] }
    ] };
    const projection = projectCanonicalCourse(course);
    for (const input of [course, fresh(projection.fhir), fresh(projection.fhirNext)]) {
      const before = structuredClone(input);
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2027-01-03T09:00:00+00:00", "2027-01-15T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, from: "2027-01-01T00:00:00Z",
        durationValue: 15, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(5);
      expect(input).toEqual(before);
    }
  });

  it.each(["as needed for pain", "if pain is present"])("retains optional-use admission for month days %s", guard => {
    const source = "Take 2 tablets on day 15 of each month from 2027-01-03 " + guard;
    const parsed = parseBatch(source);
    const member = parsed.meta.canonical.course!.stages[0].administrations[0];
    expect(member.schedule?.recurrence?.monthDays).toEqual([15]);
    // These supported pain-trigger synonyms express optional use. Do not let
    // an unrelated condition or PRN flag without its indication pass the oracle.
    expect(member.asNeeded).toBe(true);
    for (const row of [parsed.fhir[0], parsed.fhirNext.step![0].component[0]])
      expect(row.asNeededFor?.some(reason => reason.coding?.some(coding =>
        coding.system === "http://snomed.info/sct" && coding.code === "22253000"))).toBe(true);
    expect(administrationHasDatedSelectedStart(member)).toBe(false);
  });
});


describe("review e082 conditional scope families", () => {
  it("keeps sequence-separated guards independent", () => {
    const p = parseBatch("Take 1 tablet only if glucose > 120 then take 2 tablets only if glucose > 200");
    expect(p.fhir.map(dosage => dosage.sequence)).toEqual([1, 2]);
    expect(p.fhirNext.step?.map(step => step.component.length)).toEqual([1, 1]);
    for (const input of [p.meta.canonical.course, p.fhir, p.fhirNext]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
      const members = stages.flatMap(stage => stage.administrations);
      expect(members.map(a => a.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(a => a.predicate)).toMatchObject([
        { kind: "measurement", name: "glucose", operation: "gt", value: 120 },
        { kind: "measurement", name: "glucose", operation: "gt", value: 200 }
      ]);
    }
  });
  it.each(["morning and evening", "08:00 and evening", "evening and 08:00"])(
    "holds selected morning and evening doses while retaining the afternoon: %s", target => {
    const p = parseBatch("Take 1 tablet at 08:00, 14:00 and 20:00; hold the " + target + " doses if dizzy");
    expect(p.warnings).not.toContain("Unresolved medication-condition target: confirm which administration the instruction refers to.");
    for (const input of [p.meta.canonical.course, p.fhir, p.fhirNext]) {
      const q = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };
      expect(nextDueDoses(input, { ...q, evaluateCondition: condition =>
        evaluateMedicationCondition(condition, { dizzy: true }) }))
        .toEqual(["2027-01-01T14:00:00+00:00", "2027-01-02T14:00:00+00:00", "2027-01-03T14:00:00+00:00"]);
      expect(nextDueDoses(input, { ...q, evaluateCondition: condition =>
        evaluateMedicationCondition(condition, { dizzy: false }) }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T14:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
    }
  });
  it.each([["it is a dialysis day", true], ["glucose > 120", false]] as const)(
    "retains the selected calendar-day domain on ELSE: %s", (guard, dayConstant) => {
      const p = parseBatch("Take 1 tablet daily only if " + guard + "; otherwise take 2 tablets daily");
      for (const input of [p.meta.canonical.course, p.fhir, p.fhirNext]) {
        const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
        expect(members.map(a => a.amounts?.[0].quantity?.value)).toEqual([1, 2]);
        const expected = dayConstant ? { kind: "text", text: "it is a dialysis day" }
          : { kind: "measurement", name: "glucose", operation: "gt", value: 120 };
        expect(members[0].predicate).toMatchObject(expected);
        expect(members[1].predicate).toMatchObject({ kind: "not", condition: expected });
        expect(members.map(a => Boolean(a.calendarPredicate))).toEqual([dayConstant, dayConstant]);
        if (dayConstant) for (const a of members) expect(a.calendarPredicate).toEqual(a.predicate);
      }
    });
});

describe("review47c shared lexical and guard owners", () => {
  it.each(["08:00", "8 AM", "8am"])("keeps an explicitly guarded dose-less clock: %s", clock => {
    const parsed = parseBatch("Only if your doctor approves take at " + clock);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
    expect(getDosageCondition(parsed.fhir[0])).toMatchObject({ kind: "text", text: "your doctor approves" });
    expect(parsed.fhir[0].doseAndRate).toBeUndefined();
    const ordinary = parseBatch("Take 1 tablet at " + clock);
    expect(ordinary.fhir[0].site).toBeUndefined();
    expect(ordinary.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
    const approximate = parseBatch("Take 1 tablet tonight, then about 2 at " + clock);
    expect(approximate.fhir).toHaveLength(2);
    expect(approximate.fhir[1].doseAndRate?.[0].doseQuantity?.value).toBe(2);
    expect(approximate.fhir[1].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
  });

  it("does not turn an unqualified hour numeral into a clock", () => {
    const parsed = parseBatch("Only if your doctor approves take at 8");
    expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toBeUndefined();
  });

  it.each(["one and two", "1 and 2"])("retains both endpoints of an authored BETWEEN range: %s", range => {
    const parsed = parseBatch("Take between " + range + " tablets daily");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0].doseRange).toMatchObject({
      low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" }
    });
    expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  });

  it.each([undefined, "tab"] as const)("keeps timed omitted-unit amounts with dosage-form context %s", dosageForm => {
    const parsed = parseBatch("Take 1 tablet at 08:00, then 2 at 20:00",
      dosageForm ? { context: { dosageForm } } : undefined);
    expect(parsed.fhir.map(row => row.doseAndRate?.[0].doseQuantity)).toMatchObject([
      { value: 1, unit: "tab" }, { value: 2, unit: "tab" }
    ]);
    expect(parsed.fhir.map(row => row.timing?.repeat?.timeOfDay)).toEqual([["08:00:00"], ["20:00:00"]]);
  });

  it.each([["two", 120], ["2", 120], ["0", 0]] as const)(
    "keeps a registered event-offset quantity %s", (quantity, minutes) => {
    const parsed = parseBatch("Take 1 tablet " + quantity + " hours before breakfast");
    expect(parsed.fhir[0].timing?.repeat).toMatchObject({ when: ["ACM"], offset: minutes });
    expect(parsed.fhir[0].timing?.repeat?.frequency).toBeUndefined();
  });

  it.each([
    "Causes drowsiness if taken with alcohol.",
    "If taken with alcohol, causes drowsiness.",
    "If taken with alcohol, may cause drowsiness."
  ])("retains an incoming condition in the exported warning: %s", warning => {
    const parsed = parseBatch("Take 1 tablet daily. " + warning);
    const instructions = parsed.fhir.flatMap(row => row.additionalInstruction ?? []);
    expect(instructions.some(row => /if taken with alcohol/i.test(row.text ?? "") &&
      /drowsiness/i.test(row.text ?? ""))).toBe(true);
    expect(instructions.flatMap(row => row.coding?.map(coding => coding.code) ?? [])).not.toContain("418639000");
    expect(instructions.some(row => /^(?:may )?causes? drowsiness$/i.test(row.text ?? ""))).toBe(false);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.predicate).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      const instructions = projectCanonicalCourse(course).fhir.flatMap(row => row.additionalInstruction ?? []);
      expect(instructions.some(row => /if taken with alcohol/i.test(row.text ?? "") &&
        /drowsiness/i.test(row.text ?? ""))).toBe(true);
      expect(instructions.flatMap(row => row.coding?.map(coding => coding.code) ?? [])).not.toContain("418639000");
      expect(instructions.some(row => /^(?:may )?causes? drowsiness$/i.test(row.text ?? ""))).toBe(false);
      expect(instructions.some(row => /^take with alcohol$/i.test(row.text ?? ""))).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("preserves the existing unconditional coded warning", () => {
    const parsed = parseBatch("Take 1 tablet daily. Causes drowsiness.");
    expect(parsed.fhir.flatMap(row => row.additionalInstruction?.flatMap(instruction =>
      instruction.coding?.map(coding => coding.code) ?? []) ?? [])).toContain("418639000");
  });

  it.each([
    "Take 1 tablet at 06:30 early morning and at bedtime",
    "Take 1 tablet early morning at 06:30 and at bedtime"
  ])("qualifies only the matching daypart in a mixed event phrase: %s", source => {
    const parsed = parseBatch(source);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].timing?.repeat?.when).toEqual(["HS"]);
    expect(getTimingClocks(parsed.fhir[0].timing?.repeat)).toEqual(["06:30:00"]);
    expect(parsed.meta.canonical.clauses[0].schedule?.timeOfDay).toEqual(["06:30:00"]);
  });

  it("keeps a later fronted numeric guard off the morning dose", () => {
    const parsed = parseBatch("Take 1 tablet every morning; if systolic BP > 140, take at bedtime");
    expect(parsed.fhir).toHaveLength(2);
    expect(parsed.fhir.map(row => row.timing?.repeat?.when)).toEqual([[EventTiming.Morning], ["HS"]]);
    expect(getDosageCondition(parsed.fhir[0])).toBeUndefined();
    expect(getDosageCondition(parsed.fhir[1])).toMatchObject({
      kind: "measurement", name: "sbp", operation: "gt", value: 140
    });
    expect(parsed.fhir[1].doseAndRate).toBeUndefined();
  });
});


describe("coordinated guard marker ownership", () => {
  it.each(["or", "and"])("keeps a repeated if out of a coordinated %s state name", connector => {
    const source = `Take 1 tablet only if temperature > 38 C ${connector} if the patient has chills`;
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const predicate = importCanonicalCourse(input).stages[0].administrations[0].predicate!;
      expect(predicate).toMatchObject({ kind: connector === "or" ? "any" : "all", conditions: [
        { kind: "measurement", name: "temperature", operation: "gt", value: 38 },
        { kind: "state", name: "chills", expected: true }
      ] });
      for (const [temperature, chills] of [[37, false], [37, true], [39, false], [39, true]] as const)
        expect(evaluateMedicationCondition(predicate, { temperature, chills }))
          .toBe(connector === "or" ? temperature > 38 || chills : temperature > 38 && chills);
    }
    expect(parseMedicationGuard("Take 1 tablet if chills")).toBeUndefined();
  });
  it.each([",", ";", "."])("retains a fronted guard after %s and", punctuation => {
    const source = `Take 1 tablet now${punctuation} and only if glucose > 180 take 2 tablets`;
    const guard = parseMedicationGuard(source)!;
    expect(guard.condition).toMatchObject({ kind: "measurement", name: "glucose", operation: "gt", value: 180 });
    expect(guard.administrationStart).toBe(source.indexOf("take 2 tablets"));
    const members = parseBatch(source).meta.canonical.course.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(members[0].predicate).toBeUndefined();
    expect(members[1].predicate).toEqual(guard.condition);
  });
});


describe("quantified medication target identity", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1 };
  function expectMatchedWithholding(parsed: ReturnType<typeof parseBatch>, value: number, unit: string) {
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts[0].quantity).toMatchObject({ value, unit });
      expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "nauseated" } });
      for (const nauseated of [true, false]) {
        const evaluateCondition: NonNullable<Parameters<typeof nextDueDoses>[1]>["evaluateCondition"] =
          predicate => evaluateMedicationCondition(predicate, { nauseated });
        expect(nextDueDoses(input, { ...query, evaluateCondition }))
          .toEqual(nauseated ? [] : ["2027-01-01T09:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d",
          evaluateCondition }).totalUnits).toBe(nauseated ? 0 : value);
      }
    }
  }
  it.each(["hold 2 tablets", "hold the 2 tablets"])("retains the complete quantified medication nominal: %s", instruction => {
    const parsed = parseBatch(`Take 2 tablets daily. If nauseated, ${instruction}.`);
    expectMatchedWithholding(parsed, 2, "tab");
  });
  it.each(["coffee", "water", "tea"])("keeps a measured %s warning independent of medication supply", beverage => {
    const parsed = parseBatch(`Take 250 mL daily. If nauseated, do not drink 250 mL of ${beverage}.`);
    for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        durationValue: 1, durationUnit: "d", timeZone: "UTC",
        evaluateCondition: condition => evaluateMedicationCondition(condition, { nauseated: true }) }).totalUnits).toBe(250);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toMatch(new RegExp("if nauseated[^.]*do not drink[^.]*" + beverage, "iu"));
    }
  });
  it.each(["do not drink 250 mL", "do not drink 250 mL of medicine", "do not take 250 mL with coffee", "hold the 250 mL"])(
    "retains an actual medication withholding target: %s", instruction => {
      const parsed = parseBatch(`Take 250 mL daily. If nauseated, ${instruction}.`);
      expectMatchedWithholding(parsed, 250, "mL");
    });
  it("keeps an unequal counted target unresolved without converting it into an executable guard", () => {
    const parsed = parseBatch("Take 1 tablet daily. If nauseated, hold 2 tablets.");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toBeUndefined();
      expect(member.conditionTarget?.dose).toMatchObject({ value: 2, unit: "tab" });
      expect(member.conditionAllocationUnresolved).toBe(true);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d",
        evaluateCondition: condition => evaluateMedicationCondition(condition, { nauseated: true }) }))
        .toThrow(/no allocation to the conditionally selected target/);
    }
  });
});


describe("independent wash phase ownership", () => {
  it.each(["the scalp", "the left arm"])("retains the wash phase before application to %s", site => {
    const parsed = parseBatch(`Wash the scalp daily for 7 days; then apply 1 mL to ${site} at bedtime`);
    const expected = [1, 2, 3, 4, 5, 6, 7].map(day => `2027-01-0${day}T08:00:00+00:00`)
      .concat("2027-01-08T22:00:00+00:00");
    for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages[0].administrations[0].method?.text?.toLowerCase()).toContain("wash");
      expect(course.stages[0].administrations[0].target?.coding?.[0]?.code).toBe("41695006");
      expect(course.stages[1].administrations[0].target?.coding?.[0]?.code)
        .toBe(site === "the scalp" ? "41695006" : "53120007:272741003=7771000");
      expect(course.stages[1].administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "mL" });
      expect(nextDueDoses(input, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 8, eventClock: { HS: "22:00" }, frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } }))
        .toEqual(expected);
    }
  });
  it.each([
    ["Clean wound then apply 1 g daily", "wound"],
    ["Wash affected area then apply 1 g daily", "affected area"]
  ] as const)("shares the preparatory site with an application that omits its recipient: %s", (source, site) => {
    const parsed = parseBatch(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      expect(members[0].target?.text).toBe(site);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("apply 1 g once daily to the " + site);
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 2, unit: "g" });
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });
  it("retains an immediately sequenced wash as preparation for a different site", () => {
    const parsed = parseBatch("Wash hands then apply 1 g to the left arm daily");
    const members = parsed.meta.canonical.course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].method?.text?.toLowerCase()).toContain("apply");
    expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
    expect(formatSig(parsed.meta.canonical.course, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Wash hands; then apply 1 g once daily to the left arm.");
  });
});


describe("registered guard boundaries and fractional endpoints", () => {

  it("keeps a standalone compound clinical guard on Contact, not on a dose", () => {
    const source = "ถ้าชีพจรต่ำกว่า 60 หรือความดันตัวบนต่ำกว่า 100 ให้ติดต่อคลินิก";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax?.instructionGraph;
      expect(member.amounts ?? []).toHaveLength(0);
      expect(member.predicate).toBeUndefined();
      expect(member.asNeeded).toBeFalsy();
      expect(member.syntax?.leftovers ?? []).toHaveLength(0);
      expect(graph?.actions).toHaveLength(1);
      expect(graph?.actions[0].predicate.lemma).toBe("contact");
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: 0 }));
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
    }
  });

  it.each(["ยกเว้นกรณี", "ยกเว้น กรณี", "ยกเว้นกรณีที่", "ยกเว้น กรณีที่"])("preserves the negated measurement selected by %s", marker => {
    const parsed = parseBatch(`กิน 1 เม็ด ทุกวัน ${marker} SBP > 160`);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "measurement", name: "sbp", operation: "gt", value: 160 } });
      expect(evaluateMedicationCondition(member.predicate!, { sbp: 160 })).toBe(true);
      expect(evaluateMedicationCondition(member.predicate!, { sbp: 161 })).toBe(false);
    }
  });
  it.each([
    ["half and one", "tablet", "tab", 0.5, 1], ["quarter and half", "tablet", "tab", 0.25, 0.5],
    ["one and two", "tablets", "tab", 1, 2], ["0.5 and 1", "tablet", "tab", 0.5, 1], ["half and one", "mL", "mL", 0.5, 1]
  ] as const)("keeps both registered fractional endpoints in between %s %s", (endpoints, noun, unit, low, high) => {
    const parsed = parseBatch(`Take between ${endpoints} ${noun} daily`);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(course.stages[0].administrations[0].target).toBeUndefined();
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0]?.doseRange).toMatchObject({ low: { value: low, unit }, high: { value: high, unit } });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });
  it.each([" then take", " then you take", " then you should take", ", then take"])("ends a fronted measurement before the registered consequent %s", consequent => {
    const source = "If SBP > 160" + consequent + " 1 tablet", guard = parseMedicationGuard(source)!;
    expect(guard.condition).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
    expect(guard.administrationStart).toBe(source.indexOf("take"));
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
      expect(evaluateMedicationCondition(member.predicate!, { sbp: 160 })).toBe(false);
      expect(evaluateMedicationCondition(member.predicate!, { sbp: 161 })).toBe(true);
    }
  });
  it.each(["if needed", "if pain"])("keeps %s independent of the later measurement guard", prn => {
    const parsed = parseBatch(`Take 1 tablet daily ${prn} only if BP is at least 100 mmHg`);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "measurement", name: "bp", operation: "ge", value: 100, unit: "mmHg" });
      expect(evaluateMedicationCondition(member.predicate!, { bp: 100 })).toBe(true);
      expect(evaluateMedicationCondition(member.predicate!, { bp: 99 })).toBe(false);
      expect(projectCanonicalCourse(course).fhir[0].asNeeded).toBe(true);
    }
  });
  it("keeps an earlier numeric guard that owns its own comparison", () => {
    const source = "Take 1 tablet if glucose > 80; take 2 tablets only if BP > 100";
    expect(parseMedicationGuard(source)?.condition).toMatchObject({ kind: "measurement", name: "glucose", operation: "gt", value: 80 });
    const members = parseBatch(source).meta.canonical.course.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(members.map(member => member.predicate)).toMatchObject([
      { kind: "measurement", name: "glucose", operation: "gt", value: 80 }, { kind: "measurement", name: "bp", operation: "gt", value: 100 }
    ]);
  });
});


describe("reviewd1 dose nominal selectors", () => {
  it.each([AdviceArgumentRole.Object, AdviceArgumentRole.Theme].flatMap(role => [
    { role, target: "morning", selected: "08:00:00", remaining: "20:00:00" },
    { role, target: "evening", selected: "20:00:00", remaining: "08:00:00" },
    { role, target: "08:00", selected: "08:00:00", remaining: "20:00:00" },
    { role, target: "20:00", selected: "20:00:00", remaining: "08:00:00" },
  ]))("keeps $role $target withholding on its named dose", ({ role, target, selected, remaining }) => {
    const source = "Take 1 tablet at 08:00 and 20:00 daily for 2 days; avoid the " + target + " dose if dizzy";
    const parsed = parseBatch(source, role === AdviceArgumentRole.Theme ? { instructionConceptMap: {
      [target + " dose"]: { code: "medication-dose", role, display: target + " dose" },
    } } : undefined);
    const actions = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? []);
    expect(actions.some(action => action.args.some(arg => arg.role === role && arg.text.includes(target)))).toBe(true);
    const query = { from: "2026-01-01T00:00:00Z", orderedAt: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.filter(member => member.predicate).flatMap(member => member.schedule?.recurrence?.clocks ?? []))
        .toEqual([selected]);
      for (const dizzy of [true, false]) {
        const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy }) };
        expect(nextDueDoses(input, options)).toEqual(dizzy
          ? ["2026-01-01T" + remaining + "+00:00", "2026-01-02T" + remaining + "+00:00"]
          : ["2026-01-01T08:00:00+00:00", "2026-01-01T20:00:00+00:00",
            "2026-01-02T08:00:00+00:00", "2026-01-02T20:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: dizzy ? 2 : 4, unit: "tab" });
      }
    }
  });
});


describe("review73ba unresolved rolling civil occurrence limits", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    durationValue: 3, durationUnit: FhirPeriodUnit.Day, timeZone: "UTC" };
  it.each([
    ["in any day", 1, 12],
    ["in any 7 days", 1, 12],
    ["in any day", 2, 24],
  ] as const)("qualifies %s without inventing a period or converting a count to quantity (%s tablets)",
    (period, dose, total) => {
      const authoredLimit = "maximum 3 doses " + period;
      const source = `Take ${dose} tablets every 6 hours for 3 days, ${authoredLimit}`;
      const parsed = parseBatch(source), clause = parsed.items[0].meta.canonical.clauses[0];
      expect(clause.rawText).toBe(source);
      expect(clause.additionalInstructions?.find(item => item.text === authoredLimit))
        .toMatchObject({ unresolvedMaximum: { count: 3, scope: "period" } });
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
        fresh(canonicalToFhir(clause))]) {
        const before = JSON.stringify(input);
        const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: dose, unit: "tab" });
        expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
        expect(member.schedule?.recurrence?.countMax).toBeUndefined();
        expect(member.limits).toContainEqual(expect.objectContaining({ count: 3, scope: "period", text: authoredLimit }));
        const maximum = member.limits!.find(item => item.count === 3)!;
        expect(maximum.amount).toBeUndefined();
        expect(maximum.period).toBeUndefined();
        expect(member.safety?.requiresReview).toBe(true);
        expect(calculateTotalUnits({ dosage: input, ...query }))
          .toMatchObject({ totalUnits: total, unit: "tab", quantityKind: "maximum",
            explanation: expect.stringContaining("retained but not evaluated") });
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(preview.split(authoredLimit)).toHaveLength(2);
        const wire = projectCanonicalCourse(course).fhirNext.step[0].component[0].safety?.doseLimit;
        expect(wire).toContainEqual(expect.objectContaining({ valueInteger: 3, scope: "period", text: authoredLimit }));
        expect(wire?.find(item => item.valueInteger === 3)?.period).toBeUndefined();
        expect(JSON.stringify(input)).toBe(before);
      }
    });
  it("keeps the supported elapsed 24-hour count cap executable", () => {
    const parsed = parseBatch("Take 1 tablet every 6 hours for 3 days, maximum 3 doses in any 24 hours");
    const clause = parsed.items[0].meta.canonical.clauses[0];
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(canonicalToFhir(clause))]) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.occurrenceCap)
        .toEqual({ max: 3, period: 24, periodUnit: FhirPeriodUnit.Hour });
      const result = calculateTotalUnits({ dosage: input, ...query });
      expect(result).toMatchObject({ totalUnits: 9, unit: "tab" });
      expect(result.quantityKind ?? "scheduled").toBe("scheduled");
      expect(result.explanation ?? "").not.toContain("not evaluated");
    }
  });
});


describe("inclusive shared measurement heads", () => {
  it.each([
    ["greater than 2 and no greater than 3", "gt", 2, "le", 3],
    ["less than 3 and no less than 2", "lt", 3, "ge", 2]
  ] as const)("binds both comparisons to INR in %s", (predicate, first, a, second, b) => {
    const parsed = parseBatch(`Take 1 tablet only if INR is ${predicate}`);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "all", conditions: [
        { kind: "measurement", name: "inr", operation: first, value: a },
        { kind: "measurement", name: "inr", operation: second, value: b }
      ] });
      expect(evaluateMedicationCondition(member.predicate!, { inr: 2.5 })).toBe(true);
      expect(evaluateMedicationCondition(member.predicate!, { inr: 1 })).toBe(false);
      expect(evaluateMedicationCondition(member.predicate!, { inr: 4 })).toBe(false);
    }
  });
  it("retains a named inclusive measurement", () => {
    const parsed = parseBatch("Take 1 tablet only if INR is no greater than 3");
    expect(parsed.meta.canonical.course.stages[0].administrations[0].predicate).toMatchObject({ kind: "measurement", name: "inr", operation: "le", value: 3 });
  });
});

describe("negated registered meal compounds", () => {
  it.each([" or ", " and ", ", "])("keeps a light meal and breakfast under WITHOUT with %s", connector => {
    const parsed = parseBatch(`Take 1 tablet daily without a light meal${connector}breakfast`);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).not.toMatch(/with breakfast/iu);
      expect(preview).toMatch(/without.*light meal.*breakfast/iu);
    }
  });
});


describe("negated meal compound current conjunct", () => {
  it.each([
    "breakfast or a light meal",
    "breakfast and a light meal",
    "breakfast, light meal",
    "breakfast, a light meal, or dinner",
    "a light meal or breakfast or a light meal"
  ])("preserves WITHOUT over %s", list => {
    const parsed = parseBatch("Take 1 tablet daily without " + list);
    for (const input of [parsed.meta.canonical.course,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toMatch(/without.*light meal/iu);
      for (const meal of ["breakfast", "light meal", "dinner"]) {
        if (list.includes(meal)) expect(preview).toMatch(new RegExp("without[^.]*" + meal, "iu"));
      }
      expect(preview).not.toMatch(/with (?:breakfast|a light meal|dinner)/iu);
    }
  });
});

describe("typed alternate consequent condition scope", () => {
  const primary = "Take 3 tablets at 12:00 only if SBP > 100; otherwise ";
  const alternate = "take 1 tablet at 08:00 and take 2 tablets at 20:00";
  function inputs(source: string) {
    const parsed = parseBatch(source);
    expect(parsed.input).toBe(source);
    return [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  }
  function courses(source: string): CanonicalCourse[] {
    return inputs(source).map(input => importCanonicalCourse(input));
  }
  function members(course: CanonicalCourse) {
    const result: CanonicalCourse["stages"][number]["administrations"] = [];
    for (const stage of course.stages) result.push(...stage.administrations);
    return result;
  }
  function allowed(course: CanonicalCourse, observations: { sbp: number; hr?: number }) {
    return members(course).map(member => member.predicate
      ? evaluateMedicationCondition(member.predicate, observations) : true);
  }

  it.each([
    alternate,
    "take 1 tablet at 08:00 and 2 tablets at 20:00",
    "1 tablet at 08:00 and 2 tablets at 20:00",
  ])("binds every licensed alternate daughter with explicit or omitted heads: %s", tail => {
    for (const course of courses(primary + tail)) {
      const administrations = members(course);
      expect(administrations.map(member => member.amounts[0].quantity?.value)).toEqual([3, 1, 2]);
      expect(administrations[2].choice).toEqual(administrations[1].choice);
      expect(administrations[1].choice?.branchId).not.toBe(administrations[0].choice?.branchId);
      expect(administrations.map(member => member.schedule?.recurrence?.clocks))
        .toEqual([["12:00:00"], ["08:00:00"], ["20:00:00"]]);
      expect(administrations[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 100 });
      for (const member of administrations.slice(1)) expect(member.predicate)
        .toMatchObject({ kind: "not", condition: { kind: "measurement", name: "sbp", operation: "gt", value: 100 } });
      expect(allowed(course, { sbp: 90 })).toEqual([false, true, true]);
      expect(allowed(course, { sbp: 110 })).toEqual([true, false, false]);
    }
  });

  it("carries the branch predicate through every daughter without copying a local guard", () => {
    const source = primary + "take 1 tablet at 08:00 only if HR > 60, and take 2 tablets at 20:00 and take 4 tablets at 22:00";
    for (const course of courses(source)) {
      expect(members(course).map(member => member.amounts[0].quantity?.value)).toEqual([3, 1, 2, 4]);
      expect(allowed(course, { sbp: 90, hr: 50 })).toEqual([false, false, true, true]);
      expect(allowed(course, { sbp: 90, hr: 70 })).toEqual([false, true, true, true]);
      expect(allowed(course, { sbp: 110, hr: 70 })).toEqual([true, false, false, false]);
    }
  });

  it("composes a daughter-local guard with the alternate complement", () => {
    for (const course of courses(primary + alternate + " only if HR > 60")) {
      expect(allowed(course, { sbp: 90, hr: 50 })).toEqual([false, true, false]);
      expect(allowed(course, { sbp: 90, hr: 70 })).toEqual([false, true, true]);
      expect(allowed(course, { sbp: 110, hr: 70 })).toEqual([true, false, false]);
    }
  });

  it.each([
    ". Take 4 tablets at 22:00",
    "; then take 4 tablets at 22:00",
    " for 1 day; then take 4 tablets at 22:00 daily"
  ])("stops the alternate consequent at an independent or sequence boundary: %s", suffix => {
    for (const course of courses(primary + alternate + suffix)) {
      expect(members(course).map(member => member.amounts[0].quantity?.value)).toEqual([3, 1, 2, 4]);
      expect(members(course)[3].predicate).toBeUndefined();
      expect(allowed(course, { sbp: 90 })).toEqual([false, true, true, true]);
      expect(allowed(course, { sbp: 110 })).toEqual([true, false, false, true]);
    }
  });

  it("starts a new alternate predicate independently of the earlier branch", () => {
    const source = primary + alternate +
      ". Take 4 tablets at 22:00 only if HR > 60; otherwise take 5 tablets at 23:00 and take 6 tablets at 06:00";
    for (const course of courses(source)) {
      expect(members(course).map(member => member.amounts[0].quantity?.value)).toEqual([3, 1, 2, 4, 5, 6]);
      expect(allowed(course, { sbp: 90, hr: 50 })).toEqual([false, true, true, false, true, true]);
      expect(allowed(course, { sbp: 110, hr: 50 })).toEqual([true, false, false, false, true, true]);
      expect(allowed(course, { sbp: 90, hr: 70 })).toEqual([false, true, true, true, false, false]);
    }
  });

  it("does not propagate an ordinary postposed guard through a conjunction", () => {
    for (const course of courses("Take 1 tablet at 08:00 only if SBP > 100, and take 2 tablets at 20:00")) {
      expect(members(course)).toHaveLength(2);
      expect(members(course)[1].predicate).toBeUndefined();
      expect(allowed(course, { sbp: 90 })).toEqual([false, true]);
      expect(allowed(course, { sbp: 110 })).toEqual([true, true]);
    }
  });

  it("retains ordinary OR shared cadence without an OTHERWISE complement", () => {
    for (const course of courses("Take 1 tablet or take 2 tablets at 20:00")) {
      expect(members(course).map(member => member.amounts[0].quantity?.value)).toEqual([1, 2]);
      expect(members(course).map(member => member.schedule?.recurrence?.clocks))
        .toEqual([["20:00:00"], ["20:00:00"]]);
      expect(members(course).every(member => !member.predicate)).toBe(true);
      const choices = members(course).map(member => member.choice);
      expect(choices[0]?.groupId).toBeTruthy();
      expect(choices[1]?.groupId).toBe(choices[0]!.groupId);
      expect(choices[0]?.branchId).toBeTruthy();
      expect(choices[1]?.branchId).toBeTruthy();
      expect(choices[1]!.branchId).not.toBe(choices[0]!.branchId);
    }
  });


  it.each([
    "take 1 tablet at 08:00, 1 tablet at 14:00, and 2 tablets at 20:00",
    "take 1 tablet at 08:00, take 1 tablet at 14:00, and take 2 tablets at 20:00",
  ])("binds the selected comma-coordination consequent as one branch: %s", tail => {
    const source = primary + tail;
    const selected = parseClauseSign(source)?.synsem.cont.utterance;
    expect(selected?.links.map(link => [link.kind, link.from, link.to]))
      .toEqual([["alternative", 0, 1], ["coordination", 1, 2], ["coordination", 2, 3]]);
    const condition = selected!.links[0].condition!;
    expect(source.slice(condition.sourceStart, condition.sourceEnd)).toBe("otherwise");
    expect(source.slice(condition.antecedent!.sourceStart, condition.antecedent!.sourceEnd))
      .toBe("only if SBP > 100");
    expect(selected!.members.slice(1).map(member => member.synsem.cont.clinicalAdjunct?.condition))
      .toEqual([condition.clinicalCondition, condition.clinicalCondition, condition.clinicalCondition]);
    for (const input of inputs(source)) {
      const course = importCanonicalCourse(input), administrations = members(course);
      expect(administrations.map(member => member.amounts[0].quantity?.value)).toEqual([3, 1, 1, 2]);
      expect(allowed(course, { sbp: 90 })).toEqual([false, true, true, true]);
      expect(allowed(course, { sbp: 110 })).toEqual([true, false, false, false]);
      const query = { from: "2026-10-24T00:00:00+07:00", orderedAt: "2026-10-24T00:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 3 };
      for (const [sbp, index, total] of [[90, 1, 4], [110, 0, 3], [90, 0, 0], [110, 1, 0]] as const) {
        const choice = administrations[index].choice!;
        const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { sbp }) };
        const due = nextDueDoses(input, options);
        expect(due.filter(at => at.startsWith("2026-10-24"))).toEqual(total === 4
          ? ["2026-10-24T08:00:00+07:00", "2026-10-24T14:00:00+07:00", "2026-10-24T20:00:00+07:00"]
          : total === 3 ? ["2026-10-24T12:00:00+07:00"] : []);
        expect(calculateTotalUnits({ ...options, dosage: input,
          durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(total);
      }
    }
  });

  it.each([
    ["take 1 tablet at 08:00 or take 2 tablets at 20:00", 2],
    ["take 1 tablet at 08:00 or 2 tablets at 20:00", 2],
    ["take 1 tablet at 08:00 or at 20:00", 1],
  ] as const)("binds every selected disjunctive consequent without replacing its choice: %s", (tail, dose) => {
    for (const input of inputs(primary + tail)) {
      const course = importCanonicalCourse(input), administrations = members(course);
      expect(administrations.map(member => member.amounts[0].quantity?.value)).toEqual([3, 1, dose]);
      expect(new Set(administrations.map(member => member.choice?.groupId)).size).toBe(1);
      expect(new Set(administrations.map(member => member.choice?.branchId)).size).toBe(3);
      expect(allowed(course, { sbp: 90 })).toEqual([false, true, true]);
      expect(allowed(course, { sbp: 110 })).toEqual([true, false, false]);
      const query = { from: "2026-10-24T00:00:00+07:00", orderedAt: "2026-10-24T00:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 1 };
      for (const index of [1, 2]) for (const sbp of [90, 110]) {
        const choice = administrations[index].choice!;
        const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { sbp }) };
        expect(nextDueDoses(input, options)).toEqual(sbp === 110 ? [] :
          [index === 1 ? "2026-10-24T08:00:00+07:00" : "2026-10-24T20:00:00+07:00"]);
        expect(calculateTotalUnits({ ...options, dosage: input,
          durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits)
          .toBe(sbp === 110 ? 0 : index === 1 ? 1 : dose);
      }
    }
  });

  it("keeps an independent administration outside the selected alternate constituent", () => {
    const source = primary + "take 1 tablet at 08:00, 1 tablet at 14:00, and 2 tablets at 20:00. Take 4 tablets at 22:00";
    for (const input of inputs(source)) {
      const administrations = members(importCanonicalCourse(input)), choice = administrations[1].choice!;
      expect(administrations[4].choice).toBeUndefined();
      expect(administrations[4].predicate).toBeUndefined();
      for (const sbp of [90, 110]) {
        const query = { from: "2026-10-24T00:00:00+07:00", orderedAt: "2026-10-24T00:00:00+07:00",
          timeZone: "Asia/Bangkok", limit: 4, alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { sbp }) };
        expect(nextDueDoses(input, query).filter(at => at.startsWith("2026-10-24"))).toEqual(sbp === 90
          ? ["2026-10-24T08:00:00+07:00", "2026-10-24T14:00:00+07:00", "2026-10-24T20:00:00+07:00", "2026-10-24T22:00:00+07:00"]
          : ["2026-10-24T22:00:00+07:00"]);
        expect(calculateTotalUnits({ ...query, dosage: input,
          durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(sbp === 90 ? 8 : 4);
      }
    }
  });

  it("keeps a noon primary free of a clock donated backward across OTHERWISE", () => {
    for (const course of courses("Take 3 tablets at noon only if SBP > 100; otherwise " + alternate)) {
      const administrations = members(course);
      expect(administrations[0].schedule?.recurrence?.anchors).toEqual([EventTiming.Noon]);
      expect(administrations[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(administrations.slice(1).map(member => member.schedule?.recurrence?.clocks))
        .toEqual([["08:00:00"], ["20:00:00"]]);
      expect(allowed(course, { sbp: 90 })).toEqual([false, true, true]);
      expect(allowed(course, { sbp: 110 })).toEqual([true, false, false]);
    }
  });
});


describe("S24 selected fronted primary constituent", () => {
  const fronted = "If SBP > 100, take 2 tablets at 08:00 and 1 tablet at 20:00; otherwise take 1 tablet at 12:00";
  const postposed = "Take 2 tablets at 08:00 and 1 tablet at 20:00 only if SBP > 100; otherwise take 1 tablet at 12:00";
  const sameLocalGuards = "Take 2 tablets at 08:00 only if SBP > 100. Take 1 tablet at 20:00 only if SBP > 100; otherwise take 1 tablet at 12:00";
  const query = { from: "2026-10-24T00:00:00+07:00", orderedAt: "2026-10-24T00:00:00+07:00", timeZone: "Asia/Bangkok", limit: 2 };
  const members = (input: Parameters<typeof importCanonicalCourse>[0]) =>
    importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
  const at = (clock: string) => "2026-10-24T" + clock + ":00+07:00";

  it.each([[true, false], [true, true], [false, false], [false, true]] as const)(
    "keeps the selected clinical branch, fronted=%s async=%s", async (isFronted, asynchronous) => {
      const source = isFronted ? fronted : postposed;
      const parsed = asynchronous ? await parseBatchAsync(source) : parseBatch(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const administrations = members(input);
        expect(administrations.map(member => member.amounts[0].quantity?.value)).toEqual([2, 1, 1]);
        expect(administrations[1].choice).toBeDefined();
        expect(administrations[2].choice).toBeDefined();
        expect(administrations[0].choice).toEqual(isFronted ? administrations[1].choice : undefined);
        expect(administrations[1].choice?.branchId).not.toBe(administrations[2].choice?.branchId);
        expect(administrations.map(member => member.predicate ? evaluateMedicationCondition(member.predicate, { sbp: 110 }) : true)).toEqual([true, true, false]);
        expect(administrations.map(member => member.predicate ? evaluateMedicationCondition(member.predicate, { sbp: 90 }) : true)).toEqual([!isFronted, false, true]);
        for (const selected of [1, 2]) for (const sbp of [90, 110]) {
          const choice = administrations[selected].choice!;
          const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { sbp }) };
          const primary = selected === 1 && sbp === 110, alternate = selected === 2 && sbp === 90;
          const clocks = [...(!isFronted || primary ? ["08:00"] : []), ...(primary ? ["20:00"] : []), ...(alternate ? ["12:00"] : [])].sort();
          const total = (!isFronted || primary ? 2 : 0) + (primary || alternate ? 1 : 0);
          expect(nextDueDoses(input, options).filter(date => date.startsWith("2026-10-24"))).toEqual(clocks.map(at));
          expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(total);
        }
      }
    });

  it.each([["fronted", fronted, true], ["postposed", postposed, false], ["equal local guards", sameLocalGuards, false]] as const)(
    "keeps lint choice ownership for %s", (_name, source, shared) => {
      const linted = lintSig(source), administrations = linted.items.map(item => item.result.meta.canonical.administration!);
      expect(administrations).toHaveLength(3);
      expect(administrations[1].choice).toBeDefined();
      expect(administrations[0].choice).toEqual(shared ? administrations[1].choice : undefined);
      expect(administrations[2].choice?.branchId).not.toBe(administrations[1].choice?.branchId);
      expect(linted.input).toBe(source);
      expect(administrations[0].predicate ? evaluateMedicationCondition(administrations[0].predicate, { sbp: 90 }) : true).toBe(source === postposed);
    });

  it("retains every member of a longer selected fronted constituent", () => {
    const source = "If SBP > 100, take 2 tablets at 08:00 and 0.5 tablet at 14:00 and 1 tablet at 20:00; otherwise take 1 tablet at 12:00";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const administrations = members(input), primary = administrations[2].choice!;
      expect(administrations).toHaveLength(4);
      expect(administrations.slice(0, 3).map(member => member.choice)).toEqual([primary, primary, primary]);
      const options = { ...query, limit: 3, alternativeChoices: { [primary.groupId]: primary.branchId },
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { sbp: 110 }) };
      expect(nextDueDoses(input, options)).toEqual([at("08:00"), at("14:00"), at("20:00")]);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(3.5);
    }
  });
});


describe("scope-preserving instruction boundaries", () => {
  it.each(["do not\nswallow", "do\nnot swallow", "do not\r\nswallow", "do not swallow"])(
    "keeps the selected negative directive across whitespace: %s", source => {
      const advice = parseAdditionalInstructions(source, { start: 0, end: source.length });
      const frames = advice.flatMap(instruction => instruction.frames);
      expect(frames).toHaveLength(1);
      expect(frames[0]).toMatchObject({ polarity: AdvicePolarity.Negate, predicate: { lemma: "swallow" } });
      expect(frames[0].span).toEqual({ start: 0, end: source.length });
    });

  it("keeps an independent action after a completed negative line", () => {
    const source = "do not swallow\nrinse mouth";
    const frames = parseAdditionalInstructions(source, { start: 0, end: source.length }).flatMap(item => item.frames);
    expect(frames.map(frame => frame.predicate.lemma)).toEqual(["swallow", "rinse"]);
    expect(frames[0].polarity).toBe(AdvicePolarity.Negate);
    expect(frames[1].polarity).not.toBe(AdvicePolarity.Negate);
  });

  it("keeps the wrapped warning and measured dose across native and wire previews", () => {
    const parsed = parseBatch("Swish 10 mL, do not\nswallow");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/do not\s+swallow/iu);
    }
  });

  it.each(["Mondays", "on Mondays"])("retains a recurring selected weekday: %s", time => {
    const parsed = parseBatch("Wash out hair " + time);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Mondays");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ทุกวันจันทร์");
    }
  });

  it("keeps a singular selected weekday singular", () => {
    const parsed = parseBatch("Wash out hair Monday");
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" })).toContain("on Monday.");
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("ทุกวันจันทร์");
  });

  it.each(["coffee or breakfast", "water and breakfast", "tea, breakfast", "coffee or tea or breakfast",
    "black coffee or breakfast", "plain water and breakfast", "black coffee or hot tea or breakfast",
    "black coffee, hot tea, or breakfast"])(
    "keeps the full negative accompaniment list outside positive timing: %s", list => {
      const parsed = parseBatch("Take 1 tablet daily without " + list);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(preview).toMatch(/without[^.]*breakfast/iu);
        for (const noun of ["coffee", "water", "tea"]) if (list.includes(noun)) expect(preview).toContain(noun);
      }
    });

  it.each([". Take", " then take"])("keeps a separate breakfast administration outside the negative accompaniment: %s", connector => {
    const parsed = parseBatch("Take 1 tablet without black coffee" + connector + " 2 tablets at breakfast");
    const members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
    expect(members[1].schedule?.recurrence?.anchors).toEqual(["CM"]);
  });


  it.each(["", "Then "])("gives the independent fronted guard its own alternative after %s", prefix => {
    const source = "If glucose > 180, take 2 units at breakfast. " + prefix +
      "if glucose > 200, take 2 units at lunch; otherwise take 1 unit at lunch";
    const guards = parseMedicationGuards(source, lexInput(source));
    expect(guards.map(guard => guard.condition)).toMatchObject([
      { kind: "measurement", name: "glucose", value: 180 },
      { kind: "measurement", name: "glucose", value: 200 }
    ]);
    expect(guards[0].alternative).toBeUndefined();
    expect(guards[1].alternative).toBeDefined();
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([2, 2, 1]);
      expect(members.map(member => evaluateMedicationCondition(member.predicate!, { glucose: 190 })))
        .toEqual([true, false, true]);
      for (const [glucose, expectedTotal, expectedCount] of [[170, 1, 1], [190, 3, 2], [210, 4, 2]] as const) {
        const choice = members[glucose > 200 ? 1 : 2].choice!;
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { glucose }) };
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(expectedTotal);
        expect(nextDueDoses(input, { ...query, limit: 4 }).filter(at => at.startsWith("2027-01-01"))).toHaveLength(expectedCount);
      }
    }
  });

  it("keeps or-if inside one predicate without an independent consequent", () => {
    const source = "If glucose > 180 or if pulse > 100, take 2 units at breakfast";
    expect(parseMedicationGuards(source, lexInput(source))).toHaveLength(1);
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity?.value).toBe(2);
      expect(evaluateMedicationCondition(members[0].predicate!, { glucose: 170, pulse: 90 })).toBe(false);
      expect(evaluateMedicationCondition(members[0].predicate!, { glucose: 190, pulse: 90 })).toBe(true);
      expect(evaluateMedicationCondition(members[0].predicate!, { glucose: 170, pulse: 110 })).toBe(true);
    }
  });

  it("keeps a procedural alternative attached to its instruction owner", () => {
    const parsed = parseBatch("Take 2 tablets in the morning. If pulse < 60, skip the evening dose; otherwise call the doctor");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity?.value).toBe(2);
      expect(members[0].predicate).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("doctor");
    }
  });

  it("gives a complete withholding consequent its own guarded alternative", () => {
    const source = "If pulse > 100, take 2 tablets in the morning. " +
      "If pulse < 60, skip the evening dose; otherwise take 1 tablet at bedtime";
    const guards = parseMedicationGuards(source, lexInput(source));
    expect(guards.map(guard => guard.condition)).toMatchObject([
      { kind: "measurement", name: "pulse", operation: "gt", value: 100 },
      { kind: "measurement", name: "pulse", operation: "lt", value: 60 }
    ]);
    expect(guards[0].alternative).toBeUndefined();
    expect(guards[1].alternative).toBeDefined();
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const bedtime = members.find(member => member.amounts?.[0]?.quantity?.value === 1)!;
      expect(bedtime).toBeDefined();
      expect(bedtime.predicate).toMatchObject({ kind: "not", condition: { kind: "measurement", name: "pulse", value: 60 } });
      expect(evaluateMedicationCondition(bedtime.predicate!, { pulse: 80 })).toBe(true);
      expect(evaluateMedicationCondition(bedtime.predicate!, { pulse: 50 })).toBe(false);
      expect(members.filter(member => member.amounts?.length).map(member => member.amounts?.[0].quantity?.value))
        .toEqual([2, 1]);
      for (const [pulse, expectedTotal, expectedCount] of [[50, 0, 0], [80, 1, 1], [110, 3, 2]] as const) {
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { pulse }) };
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(expectedTotal);
        const due = nextDueDoses(input, { ...query, limit: 4 }).filter(dose => dose.startsWith("2027-01-01"));
        expect(due).toHaveLength(expectedCount);
      }
    }
  });
});


describe("accompaniment boundary interactions", () => {
  it.each(["do not crush", "shake well", "avoid alcohol", "wait 30 minutes before eating", "then rinse mouth", "chew thoroughly"])(
    "keeps a comma-separated instruction outside WITHOUT: %s", tail => {
      const parsed = parseBatch("Take 1 tablet daily without food, " + tail);
      const word = tail.replace(/^(do not|then) /u, "").split(" ")[0];
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toMatch(/without food/iu);
        expect(en.match(new RegExp(word, "giu")) ?? []).toHaveLength(1);
        expect(th).not.toMatch(new RegExp(word, "iu"));
        if (tail === "do not crush") {
          expect(en).toMatch(/do not crush/iu);
          expect(th).toContain("ห้ามบด");
        }
      }
    });
  it.each(["food, milk, or black coffee", "black coffee, milk, or breakfast"])(
    "retains a genuine negative accompaniment list: %s", list => {
      const parsed = parseBatch("Take 1 tablet daily without " + list);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(preview).toMatch(/without[^.]*coffee/iu);
        expect(preview).toContain("milk");
        if (list.includes("breakfast")) expect(preview).toMatch(/without[^.]*breakfast/iu);
      }
    });
});

describe("withholding target boundary interactions", () => {
  const standing = "Take 2 tablets in the morning and 1 tablet in the evening";
  const hold = "If pulse < 60, skip the evening dose";
  const fallback = "; otherwise take 1 tablet at bedtime";
  it.each([
    { name: "no fallback", source: standing + ". " + hold, low: 2, high: 3, bedtime: false },
    { name: "period boundary", source: standing + ". " + hold + fallback, low: 2, high: 4, bedtime: true },
    { name: "semicolon boundary", source: standing + "; " + hold + fallback, low: 2, high: 4, bedtime: true },
    { name: "elided verb after period", source: standing + ". " + hold + "; otherwise 1 tablet at bedtime", low: 2, high: 4, bedtime: true },
    { name: "elided verb after semicolon", source: standing + "; " + hold + "; otherwise 1 tablet at bedtime", low: 2, high: 4, bedtime: true },
    { name: "elided verb with partitioned anchors", source: "Take 1 tablet in the morning and evening. " + hold + "; otherwise 1 tablet at bedtime", low: 1, high: 3, bedtime: true },
    { name: "partitioned anchors", source: "Take 1 tablet in the morning and evening. " + hold + fallback, low: 1, high: 3, bedtime: true }
  ])("retains the evening target with $name", fixture => {
    const parsed = parseBatch(fixture.source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const morning = members.find(m => m.schedule?.recurrence?.anchors?.includes(EventTiming.Morning))!;
      const evening = members.find(m => m.schedule?.recurrence?.anchors?.includes(EventTiming.Evening))!;
      expect(morning).toBeDefined();
      expect(evening).toBeDefined();
      expect(morning.predicate).toBeUndefined();
      expect(evening.predicate).toMatchObject({ kind: "not", condition: { kind: "measurement", name: "pulse", operation: "lt", value: 60 } });
      for (const locale of ["en", "th"] as const) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
          .not.toMatch(/\botherwise[.;]/iu);
      }
      if (fixture.bedtime) {
        const bedtime = members.find(m => m.schedule?.recurrence?.anchors?.includes(EventTiming["Before Sleep"]));
        expect(bedtime).toMatchObject({ amounts: [{ quantity: { value: 1, unit: "tab" } }],
          predicate: { kind: "not", condition: { kind: "measurement", name: "pulse", operation: "lt", value: 60 } } });
      }
      for (const pulse of [50, 80]) {
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          eventClock: { MORN: "08:00", EVE: "18:00", HS: "22:00" },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { pulse }) };
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(pulse === 50 ? fixture.low : fixture.high);
        const due = nextDueDoses(input, { ...query, limit: 4 }).filter(at => at.startsWith("2027-01-01")).map(at => at.slice(11, 16));
        expect(due).toEqual(pulse === 50 ? ["08:00"] : fixture.bedtime ? ["08:00", "18:00", "22:00"] : ["08:00", "18:00"]);
      }
    }
  });
  it.each(["take ", ""])("does not cross an earlier unrelated independent dose with fallback verb %s", verb => {
    const parsed = parseBatch("Take 5 tablets in the evening. " + standing + ". " + hold + "; otherwise " + verb + "1 tablet at bedtime");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const earlier = members.find(m => m.amounts?.[0].quantity?.value === 5)!;
      expect(earlier).toBeDefined();
      expect(earlier.predicate).toBeUndefined();
      for (const pulse of [50, 80]) expect(calculateTotalUnits({
        dosage: input, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        durationValue: 1, durationUnit: "d", eventClock: { MORN: "08:00", EVE: "18:00", HS: "22:00" },
        evaluateCondition: condition => evaluateMedicationCondition(condition, { pulse })
      }).totalUnits).toBe(pulse === 50 ? 7 : 9);
    }
  });
});


describe("withholding alternative boundary families", () => {
  const standing = "Take 2 tablets in the morning and 1 tablet in the evening. ";
  const fronted = "If pulse < 60, hold evening dose", postfix = "Hold evening dose if pulse < 60";
  const thaiStanding = "รับประทาน 2 เม็ด ตอนเช้า และ 1 เม็ด ตอนเย็น ";
  const cases = [
    ...["; otherwise, ", "; else, ", ", otherwise ", ", otherwise, "].flatMap(cue =>
      ["", "take "].map(head => ({ source: standing + fronted + cue + head + "1 tablet at bedtime", name: "pulse" }))),
    ...["; otherwise ", ", otherwise, "].flatMap(cue =>
      ["", "take "].map(head => ({ source: standing + postfix + cue + head + "1 tablet at bedtime", name: "pulse" }))),
    ...["หากชีพจร < 60 งดยามื้อเย็น", "งดยามื้อเย็น หากชีพจร < 60"].flatMap(guard =>
      ["", "รับประทาน "].map(head => ({ source: thaiStanding + guard + " มิฉะนั้น " + head + "1 เม็ด ก่อนนอน", name: "ชีพจร" })))
  ];
  const query = (name: string, pulse: number) => ({
    orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    eventClock: { MORN: "08:00", EVE: "18:00", HS: "22:00" },
    evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
      evaluateMedicationCondition(condition, { [name]: pulse })
  });
  it.each(cases)("retains both guarded administrations without an exclusive choice: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([2, 1, 1]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["HS"]]);
      expect(members.every(member => member.choice === undefined)).toBe(true);
      expect(members[0].predicate).toBeUndefined();
      for (const member of members.slice(1)) expect(member.predicate).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: fixture.name, operation: "lt", value: 60 }
      });
      for (const pulse of [50, 80]) {
        const options = query(fixture.name, pulse);
        expect(nextDueDoses(input, { ...options, limit: 4 }).filter(at => at.startsWith("2027-01-01")))
          .toEqual((pulse < 60 ? ["08:00"] : ["08:00", "18:00", "22:00"]).map(clock => `2027-01-01T${clock}:00+00:00`));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: pulse < 60 ? 2 : 4, unit: "tab" });
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).not.toMatch(/\b(?:otherwise|else)[.,;]/iu);
        expect(text).toMatch(/pulse|ชีพจร/u);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
  it("keeps a prior independent evening track outside the withholding target", () => {
    const parsed = parseBatch("Take 5 tablets in the evening. " + standing + fronted + ", otherwise, 1 tablet at bedtime");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([5, 2, 1, 1]);
      expect(members[0].predicate).toBeUndefined();
      for (const pulse of [50, 80]) expect(calculateTotalUnits({ dosage: input, ...query("pulse", pulse),
        durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(pulse < 60 ? 7 : 9);
    }
  });
  it.each(["; otherwise call doctor", ", otherwise, call doctor"])("keeps a procedural alternative without a fabricated dose: %s", tail => {
    const parsed = parseBatch(standing + fronted + tail);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([2, 1]);
      expect(members.every(member => member.choice === undefined)).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("doctor");
      for (const pulse of [50, 80]) expect(calculateTotalUnits({ dosage: input, ...query("pulse", pulse),
        durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(pulse < 60 ? 2 : 3);
    }
  });
  it("does not repeat a selected positive fallback as free advice", () => {
    const parsed = parseBatch(standing + fronted + "; otherwise take 1 tablet at bedtime");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
        .not.toMatch(/\botherwise\s+take\b/iu);
    }
  });
});

describe("preparatory cleansing and omitted application recipients", () => {
  it.each([
    "Wash hands then apply 1 g daily",
    "Wash hands and dry then apply 1 g daily",
    "Wash the left arm then apply 1 g daily",
    "ล้างมือแล้วทา 1 กรัม วันละครั้ง"
  ])("keeps the preparation site local when application has no recipient: %s", source => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].target).toBeUndefined();
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      const component = projectCanonicalCourse(course).fhirNext.step[0].component[0];
      const graph = parseInstructionGraphExtension(component.extension)!;
      const wash = graph.actions.find(action => action.predicate.lemma === "wash")!;
      expect(wash.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("wash");
      expect(en).toContain("apply 1 g");
      expect(en).not.toMatch(/apply[^.;]*to the hands?/u);
      expect(th).toContain("ล้าง");
      expect(th).not.toContain("บริเวณมือ");
      expect(nextDueDoses(input, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 2, frequencyDefaults: { byCode: { QD: ["08:00"] },
          byFrequency: { "freq:1/d": ["08:00"] } } })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 2, unit: "g" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a qualitative application recipient unspecified after preparation", () => {
    const parsed = parseBatch("Wash hands then apply a thin layer daily");
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.target).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(en).toContain("wash hands");
      expect(en).toContain("apply a thin layer");
      expect(en).not.toContain("to the hands");
    }
  });

  it.each([
    ["Wash hands then apply 1 g to the hands daily", "hands"],
    ["Wash hands then apply 1 g to the left arm daily", "left arm"],
    ["ล้างแผลแล้วทา 1 กรัม วันละครั้ง", "wound"],
    ["Clean wound and dry then apply 1 g daily", "wound"],
    ["Wash lesion then apply 1 g daily", "lesion"],
    ["Clean acne lesion then apply 1 g daily", "acne lesion"]
  ] as const)("preserves the explicit or local treatment target: %s", (source, site) => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.target?.text).toBe(site);
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 2, unit: "g" });
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("registered preparation treatment loci", () => {
  it.each([true, undefined] as const)("uses the provider's declared treatment locus: %s", treatmentLocus => {
    const parsed = parseBatch("Wash clinic region then apply 1 g daily", {
      siteCodeMap: { "clinic region": { text: "clinic region", treatmentLocus,
        routeHint: RouteCode["Topical route"] } }
    });
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.target?.text).toBe(treatmentLocus ? "clinic region" : undefined);
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
    }
  });
});

describe("negated administration and delimited withholding alternatives", () => {
  const standing = "Take 2 tablets in the morning and 1 tablet in the evening. ";
  const thaiStanding = "รับประทาน 2 เม็ด ตอนเช้า และ 1 เม็ด ตอนเย็น ";
  const cases = [
    ...[
      "If pulse < 60, do not take evening dose; otherwise take 1 tablet at bedtime",
      "Do not take evening dose if pulse < 60; otherwise take 1 tablet at bedtime",
      "Do not take evening dose if pulse < 60; otherwise 1 tablet at bedtime",
      "Hold evening dose, if pulse < 60; otherwise take 1 tablet at bedtime",
      "Hold evening dose, if pulse < 60, otherwise 1 tablet at bedtime",
      "If pulse < 60, hold evening dose; otherwise: take 1 tablet at bedtime",
      "If pulse < 60, hold evening dose; otherwise: 1 tablet at bedtime",
      "If pulse < 60, hold evening dose; else: take 1 tablet at bedtime",
      "If pulse < 60, hold evening dose; otherwise : 1 tablet at bedtime"
    ].map(tail => ({ source: standing + tail, name: "pulse" })),
    ...[
      "หากชีพจร < 60 ห้ามรับประทานยามื้อเย็น มิฉะนั้น รับประทาน 1 เม็ด ก่อนนอน",
      "ห้ามรับประทานยามื้อเย็น หากชีพจร < 60 มิฉะนั้น 1 เม็ด ก่อนนอน"
    ].map(tail => ({ source: thaiStanding + tail, name: "ชีพจร" }))
  ];
  it.each(cases)("retains target, independent API results and the complete fallback: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    const views = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
    const expected = [50, 80].map(pulse => ({
      due: (pulse < 60 ? ["08:00"] : ["08:00", "18:00", "22:00"]).map(clock => `2027-01-01T${clock}:00+00:00`),
      total: pulse < 60 ? 2 : 4
    }));
    // Invoke each public API independently so a due error cannot conceal a
    // quantity result; keep the same native and fresh parser-wire observations.
    const observe = <T,>(read: () => T): T | { error: string } => {
      try { return read(); } catch (error) { return { error: String(error) }; }
    };
    const observations = views.map(input => [50, 80].map(pulse => {
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        eventClock: { MORN: "08:00", EVE: "18:00", HS: "22:00" },
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { [fixture.name]: pulse })
      };
      return {
        due: observe(() => nextDueDoses(input, { ...options, limit: 4 }).filter(at => at.startsWith("2027-01-01"))),
        total: observe(() => calculateTotalUnits({ dosage: input, ...options,
          durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits)
      };
    }));
    expect(observations).toEqual(views.map(() => expected));
    for (const input of views) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([2, 1, 1]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["HS"]]);
      expect(members.every(member => member.choice === undefined)).toBe(true);
      expect(members[0].predicate).toBeUndefined();
      for (const member of members.slice(1)) expect(member.predicate).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: fixture.name, operation: "lt", value: 60 }
      });
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
        .not.toMatch(/\b(?:otherwise|else)[\s:.,;]+(?:take)?[.,]?/iu);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("selected anatomical nominal action boundaries", () => {
  it.each([
    "Clean open wound then apply 1 g daily",
    "Clean the open wound then apply 1 g daily",
    "Apply 1 g to the open wound daily",
    "ล้างแผลเปิดแล้วทา 1 กรัม วันละครั้ง"
  ])("keeps the complete registered nominal without recovering a command: %s", source => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].target).toMatchObject({ text: "open wound",
        coding: [expect.objectContaining({ system: "http://snomed.info/sct", code: "59091005" })] });
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      const component = projectCanonicalCourse(course).fhirNext.step[0].component[0];
      const graph = parseInstructionGraphExtension(component.extension);
      expect(graph?.actions.some(action => action.predicate.lemma === "open") ?? false).toBe(false);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("to the open wound");
      expect(en).not.toContain("then open;");
      expect(th).toContain("แผลเปิด");
      expect(th).not.toContain("จากนั้นเปิด");
      expect(nextDueDoses(input, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 2, frequencyDefaults: { byCode: { QD: ["08:00"] },
          byFrequency: { "freq:1/d": ["08:00"] } } })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 2, unit: "g" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a separately authored opening command", () => {
    const parsed = parseBatch("Clean wound then open the bottle and apply 1 g daily");
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.target?.text).toBe("wound");
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      const component = projectCanonicalCourse(course).fhirNext.step[0].component[0];
      expect(parseInstructionGraphExtension(component.extension)?.actions.some(action =>
        action.predicate.lemma === "open")).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("then open");
    }
  });
});

describe("procedural adjuncts beside inherited cadence", () => {
  const frequencyDefaults = { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"],
    QID: ["08:00", "12:00", "16:00", "20:00"] }, byFrequency: {
      "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"],
      "freq:4/d": ["08:00", "12:00", "16:00", "20:00"] } };
  it.each([
    { source: "1 drop OD q2h for 7 days then QID, then wash hands", unit: "drop", site: "1290032005", frequency: 4, total: 92 },
    { source: "Instill 1 drop OD q2h for 7 days then QID, then wash hands", unit: "drop", site: "1290032005", frequency: 4, total: 92 },
    { source: "1 pump to left arm BID for 7 days then daily, then wash hands", unit: "pump", site: "53120007:272741003=7771000", frequency: 1, total: 16 },
    { source: "1 drop OD QID for 7 days then BID and wash hands", unit: "drop", site: "1290032005", frequency: 2, total: 32 },
    { source: "1 หยด ตาขวา วันละ 4 ครั้ง 7 วัน แล้ววันละ 2 ครั้ง แล้วล้างมือ", unit: "drop", site: "1290032005", frequency: 2, total: 32 }
  ])("retains the medication in its cadence-only successor: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    const clocks = fixture.frequency === 4 ? ["08:00", "12:00", "16:00", "20:00"]
      : fixture.frequency === 2 ? ["08:00", "20:00"] : ["08:00"];
    const expected = ["2027-01-08", "2027-01-09"].flatMap(day => clocks.map(clock => day + "T" + clock + ":00+00:00"));
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(2);
      expect(rows[1].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: fixture.unit });
      expect(rows[1].site?.coding?.[0]?.code).toBe(fixture.site);
      expect(rows[1].route?.coding?.[0]?.code).toBe(rows[0].route?.coding?.[0]?.code);
      expect(rows[1].method?.text?.toLowerCase()).not.toBe("wash");
      expect(rows[1].timing?.repeat).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, { from: "2027-01-08T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: expected.length, frequencyDefaults })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, durationValue: 9, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", frequencyDefaults }))
        .toMatchObject({ totalUnits: fixture.total, unit: fixture.unit });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(en).not.toContain("wash 1");
      expect(en).toMatch(/wash (?:the )?hands?/u);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ล้าง");
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains a standalone cleansing administration and its following cadence", () => {
    const parsed = parseBatch("Wash hands BID");
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.method?.text?.toLowerCase()).toBe("wash");
      expect(row.site?.coding?.[0]?.code).toBe("85562004");
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    }
  });
});

describe("typed dose-led events after procedural heads", () => {
  const fixtures = [
    { procedure: "Shake well", relation: "before", verb: "instilling", dose: "1 drop OD BID", unit: "drop", value: 1, frequency: 2, site: "1290032005", route: "54485002", action: "shake" },
    { procedure: "Rinse mouth", relation: "after", verb: "inhaling", dose: "2 puffs BID", unit: "puff", value: 2, frequency: 2, site: undefined, route: "447694001", action: "rinse" },
    { procedure: "Dry hands", relation: "after", verb: "applying", dose: "1 pump to left arm daily", unit: "pump", value: 1, frequency: 1, site: "53120007:272741003=7771000", route: undefined, explicitRoute: "6064005", action: "dry" },
    { procedure: "Wash hands thoroughly", relation: "before", verb: "instilling", dose: "1 drop OD BID", unit: "drop", value: 1, frequency: 2, site: "1290032005", route: "54485002", action: "wash" },
    { procedure: "Wash hands with soap and water", relation: "before", verb: "instilling", dose: "1 drop OD BID", unit: "drop", value: 1, frequency: 2, site: "1290032005", route: "54485002", action: "wash" },
    { procedure: "Wash your hands", relation: "before", verb: "instilling", dose: "1 drop OD BID", unit: "drop", value: 1, frequency: 2, site: "1290032005", route: "54485002", action: "wash" }
  ];
  it.each(fixtures.flatMap(fixture => [false, true].map(explicit => ({ ...fixture, explicit,
    source: fixture.procedure + " " + fixture.relation + " " + (explicit ? fixture.verb + " " : "") + fixture.dose
  }))))("retains complete clinical facts and event order: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    const clocks = fixture.frequency === 2 ? ["08:00", "20:00"] : ["08:00"];
    const expected = ["2027-01-01", "2027-01-02"].flatMap(day => clocks.map(clock => day + "T" + clock + ":00+00:00"));
    const frequencyDefaults = { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } };
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: fixture.value, unit: fixture.unit });
      expect(rows[0].site?.coding?.[0]?.code).toBe(fixture.site);
      expect(rows[0].route?.coding?.[0]?.code).toBe(fixture.explicit ? fixture.explicitRoute ?? fixture.route : fixture.route);
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: expected.length, frequencyDefaults })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", frequencyDefaults }))
        .toMatchObject({ totalUnits: fixture.value * fixture.frequency * 2, unit: fixture.unit });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const action = en.indexOf(fixture.action), primary = en.indexOf(fixture.value + " " + fixture.unit);
      expect(action).toBeGreaterThanOrEqual(0); expect(primary).toBeGreaterThanOrEqual(0);
      expect(fixture.relation === "before" ? action < primary : primary < action).toBe(true);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBeTruthy();
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps measured material local to its existing accompaniment", () => {
    const source = "Wash hands with 5 mL water";
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance,
      quantity: { value: 5, unit: "mL" } }));
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))])
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts ?? []).toHaveLength(0);
  });

  it("keeps an unresolved cleaning object complete across its nominal conjunction", () => {
    const source = "Clean the marked crease and 1 pump";
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    // The complete unknown object has no selected anatomical or amount meaning.
    // A cleaning predicate alone cannot supply either of those missing proofs.
    expect(actions[0].args).toEqual([expect.objectContaining({
      role: AdviceArgumentRole.Object, text: "the marked crease and 1 pump" })]);
    expect(actions[0].args[0].coding).toBeUndefined();
    expect(actions[0].args[0].quantity).toBeUndefined();
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].amounts ?? []).toEqual([]);
      expect(course.stages[0].administrations[0].target).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source + ".");
    }
  });

  it("keeps a numeric duration in its temporal argument", () => {
    const source = "Shake well after 30 seconds";
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0].sourceText).toBe(source);
    expect(actions[0].args.some(argument => argument.role === AdviceArgumentRole.Amount)).toBe(false);
  });
});

describe("local waiting intervals with inherited terminal warnings", () => {
  const query = { from: "2026-10-23T23:57:00+07:00", orderedAt: "2026-10-23T23:00:00+07:00",
    timeZone: "Asia/Bangkok", limit: 2 };
  const warning = "; do not touch the tip to either eye";
  it.each(["", "Instill 2 drops in left eye at 08:00; "])("retains the local wait before shared advice at source origin %s", prefix => {
    const source = prefix + "Put 1 drop in right eye at 23:58, wait 5 minutes, then put one in left eye" + warning;
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members[members.length - 1].delayMinutes).toBe(5);
      expect(nextDueDoses(input, query)).toEqual(["2026-10-23T23:58:00+07:00", "2026-10-24T00:03:00+07:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 10, durationUnit: "min" }))
        .toMatchObject({ totalUnits: 2, unit: "drop" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("do not touch");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps an independently authored recipient clock ahead of a local wait", () => {
    const source = "Put 1 drop in right eye at 08:00, wait 5 minutes, then put 1 drop in left eye at 09:00" + warning;
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members[members.length - 1].delayMinutes).toBeUndefined();
      expect(nextDueDoses(input, { ...query, from: "2026-10-23T07:00:00+07:00", orderedAt: "2026-10-23T07:00:00+07:00" }))
        .toEqual(["2026-10-23T08:00:00+07:00", "2026-10-23T09:00:00+07:00"]);
    }
  });
});

describe("independent administrations between shared warning scopes", () => {
  const cases = [
    { source: "If pulse < 60, do not take; otherwise take 1 tablet daily without chewing", name: "pulse", frequency: 1, warning: "chew" },
    { source: "Do not take if pulse < 60; otherwise take 1 tablet daily without chewing", name: "pulse", frequency: 1, warning: "chew" },
    { source: "If pulse < 60, do not take; otherwise take 1 tablet daily without crushing", name: "pulse", frequency: 1, warning: "crush" },
    { source: "ถ้าชีพจร < 60 ห้ามกิน มิฉะนั้นกิน 1 เม็ด วันละ 2 ครั้ง โดยไม่เคี้ยว", name: "ชีพจร", frequency: 2, warning: "chew" },
    { source: "Do not crush. Take 1 tablet daily without chewing", frequency: 1, warning: "chew" },
    { source: "ห้ามบด รับประทาน 1 เม็ด วันละครั้ง โดยไม่เคี้ยว", frequency: 1, warning: "chew" },
    { source: "If pulse < 60, hold; otherwise take 1 tablet daily without chewing", name: "pulse", frequency: 1, warning: "chew" },
    { source: "If pulse < 60, do not take; otherwise take 1 tablet daily. Do not chew", name: "pulse", frequency: 1, warning: "chew" }
  ];
  it.each(cases)("keeps administration and warning scope independent: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      if (fixture.name) expect(members[0].predicate).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: fixture.name, operation: "lt", value: 60 }
      });
      else expect(members[0].predicate).toBeUndefined();
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      expect(row.route?.coding?.[0]?.code).toBe("26643006");
      expect(row.method?.coding?.[0]?.code).toBe("738990001");
      expect(row.asNeeded).not.toBe(true);
      expect(row.additionalInstruction?.flatMap(item => item.coding?.map(code => code.code) ?? []) ?? [])
        .not.toContain("418991002");
      const graph = members[0].syntax?.instructionGraph;
      const warningIndex = graph?.actions.findIndex(frame => frame.predicate.lemma === fixture.warning);
      const action = warningIndex === undefined ? undefined : graph?.actions[warningIndex];
      expect(action?.polarity).toBe(AdvicePolarity.Negate);
      expect(graph?.relations?.filter(relation => relation.toActionIndex === warningIndex &&
        (relation.kind === AdviceRelation.If || relation.kind === AdviceRelation.Unless)) ?? []).toHaveLength(0);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("do not " + fixture.warning);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain(fixture.warning === "chew" ? "ห้ามเคี้ยว" : "ห้ามบด");
      for (const pulse of [50, 80]) {
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
            byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { [fixture.name ?? "pulse"]: pulse })
        };
        const held = Boolean(fixture.name && pulse < 60);
        const expected = held ? [] : ["2027-01-01", "2027-01-02"].flatMap(day =>
          (fixture.frequency === 1 ? ["08:00"] : ["08:00", "20:00"]).map(clock => day + "T" + clock + ":00+00:00"));
        expect(nextDueDoses(input, { ...options, limit: 2 * fixture.frequency })).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: held ? 0 : 2 * fixture.frequency, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("registered Thai medication withholding heads", () => {
  const cases = [
    "ถ้าชีพจร < 60 งดยา มิฉะนั้น 1 เม็ด วันละ 2 ครั้ง",
    "ถ้าชีพจร < 60 งดยา มิฉะนั้นกิน 1 เม็ด วันละ 2 ครั้ง",
    "งดยาถ้าชีพจร < 60 มิฉะนั้น 1 เม็ด วันละ 2 ครั้ง",
    "งดยาถ้าชีพจร < 60 มิฉะนั้นกิน 1 เม็ด วันละ 2 ครั้ง",
    "ถ้าชีพจร < 60 ห้ามกิน มิฉะนั้น 1 เม็ด วันละ 2 ครั้ง",
    "ถ้าชีพจร < 60 งดให้ยา มิฉะนั้น 1 เม็ด วันละ 2 ครั้ง"
  ];
  it.each(cases)("retains withholding rather than PRN and evaluates the authored measure: %s", source => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    const views = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))];
    const observe = <T,>(read: () => T): T | { error: string } => {
      try { return read(); } catch (error) { return { error: String(error) }; }
    };
    const observed = views.map(input => [50, 80].map(pulse => {
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { "ชีพจร": pulse })
      };
      return {
        due: observe(() => nextDueDoses(input, { ...options, limit: 12 })
          .filter(at => Date.parse(at) < Date.parse("2027-01-03T00:00:00Z")).length),
        total: observe(() => calculateTotalUnits({ dosage: input, ...options,
          durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits)
      };
    }));
    expect(observed).toEqual(views.map(() => [{ due: 0, total: 0 }, { due: 4, total: 4 }]));
    for (const input of views) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1]);
      expect(members[0].predicate).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: "ชีพจร", operation: "lt", value: 60 }
      });
      expect(members[0].choice).toBeUndefined();
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir).toHaveLength(1);
      const row = projected.fhir[0];
      expect(row.asNeeded).not.toBe(true);
      expect(row.asNeededFor).toBeUndefined();
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("unless pulse < 60");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("เว้นแต่ ชีพจร < 60");
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("selected warning conditions and terminal condition adverbs", () => {
  it.each([
    "Take 1 tablet daily; avoid alcohol unless instructed otherwise, and do not drive if affected",
    "Take 1 tablet daily unless instructed otherwise, and take with food",
    "Take 1 tablet daily unless instructed otherwise; take with food"
  ])("keeps a condition's terminal adverb before independent coordination: %s", source => {
    const guard = parseMedicationGuard(source);
    expect(guard?.text).toContain("instructed otherwise");
    expect(guard?.alternative).toBeUndefined();
    expect(guard?.otherwiseHold).toBe(false);
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("unless instructed otherwise");
      expect(en).not.toMatch(/(?:^|[.;])\s*Otherwise\b/u);
      expect(importCanonicalCourse(input).instruction).toBe(source);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("selects a later real alternative after a predicate's terminal adverb", () => {
    const source = "Take 1 tablet daily if fever unless instructed otherwise; otherwise hold";
    const guard = parseMedicationGuard(source);
    expect(guard?.text).toContain("instructed otherwise");
    expect(guard?.otherwiseHold).toBe(true);
    expect(guard?.alternative?.end).toBeLessThan(source.length);
    expect(source.slice(guard!.alternative!.start, guard!.alternative!.end)).toContain("otherwise");
    expect(guard!.alternative!.start).toBeGreaterThan(source.indexOf("otherwise"));
  });

  it.each([
    { source: "Take 1 tablet daily if pulse < 60; otherwise take 2 tablets", held: false },
    { source: "Take 1 tablet daily if pulse < 60; otherwise hold", held: true },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ถ้าชีพจร < 60 มิฉะนั้นงดยา", held: true }
  ])("retains an actual registered alternative: $source", ({ source, held }) => {
    const guard = parseMedicationGuard(source);
    expect(guard?.alternative).toBeDefined();
    expect(guard?.otherwiseHold).toBe(held);
  });

  it.each([
    { tail: "do not drink for 30 minutes unless instructed otherwise", warnings: ["drink"] },
    { tail: "do not eat or drink for 30 minutes unless instructed otherwise", warnings: ["eat-food", "drink"] },
    { tail: "do not eat, drink, or lie down for 30 minutes unless instructed otherwise", warnings: ["eat-food", "drink", "lie-down"] },
    { tail: "should not eat or drink for 30 minutes unless instructed otherwise", warnings: ["eat-food", "drink"] },
    { tail: "do not drink water unless instructed otherwise", warnings: ["drink"] }
  ])("keeps a selected warning exception off the standing medication: $tail", ({ tail, warnings }) => {
    const source = "Take 1 tablet daily; " + tail;
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toBeUndefined();
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const graph = members[0].syntax!.instructionGraph!;
      const selected = graph.actions.filter(frame => warnings.includes(frame.predicate.lemma));
      expect(selected.map(frame => frame.predicate.lemma)).toEqual(warnings);
      for (const frame of selected) {
        expect(frame.polarity).toBe(AdvicePolarity.Negate);
        expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "unless",
          toActionIndex: graph.actions.indexOf(frame), text: "unless instructed otherwise" }));
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase()).not.toContain("only if instructed otherwise");
      expect(en.toLowerCase()).not.toContain("otherwise unless instructed otherwise");
      for (const row of projectCanonicalCourse(course).fhir[0].additionalInstruction ?? [])
        expect((row.text?.match(/unless instructed otherwise/gu) ?? []).length).toBeLessThanOrEqual(1);
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { source: "Do not eat, drink, or lie down for 30 minutes", duration: true, condition: false },
    { source: "Do not eat, drink, or lie down unless instructed otherwise", duration: false, condition: true },
    { source: "Do not eat, drink or lie down for 30 minutes unless instructed otherwise", duration: true, condition: true },
    { source: "Must not eat, drink, or lie down for 30 minutes unless instructed otherwise", duration: true, condition: true,
      modality: AdviceModality.Must },
  ])("retains the actual shared signed list without creating an administration: $source", ({ source, duration, condition, modality }) => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.flatMap(member => member.amounts ?? [])).toHaveLength(0);
      const graph = members.find(member => member.syntax?.instructionGraph?.actions?.length)?.syntax?.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["eat-food", "drink", "lie-down"]);
      for (const action of graph.actions) {
        expect(action.polarity).toBe(AdvicePolarity.Negate);
        expect(action.modality).toBe(modality);
        if (duration) expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "min" }
        }));
        if (condition) expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: "unless", toActionIndex: graph.actions.indexOf(action), text: "unless instructed otherwise"
        }));
      }
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 2 })).toEqual([]);
    }
  });

  it("keeps an explicit daughter directive's condition local", () => {
    const source = "Take 1 tablet daily; do not eat or do not drink for 30 minutes unless instructed otherwise";
    const parsed = parseBatch(source);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    const eat = graph.actions.findIndex(frame => frame.predicate.lemma === "eat-food");
    const drink = graph.actions.findIndex(frame => frame.predicate.lemma === "drink");
    expect(graph.relations?.some(relation => relation.kind === "unless" && relation.toActionIndex === eat)).toBe(false);
    expect(graph.relations?.some(relation => relation.kind === "unless" && relation.toActionIndex === drink)).toBe(true);
  });

  it.each([
    { source: "Take 1 tablet daily unless instructed otherwise", inverted: true },
    { source: "Take 1 tablet daily; do not take unless instructed otherwise", inverted: false }
  ])("retains the medication target's own guard: $source", ({ source, inverted }) => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const predicate = importCanonicalCourse(input).stages[0].administrations[0].predicate;
      expect(predicate).toMatchObject(inverted ? { kind: "not", condition: { kind: "text", text: "instructed otherwise" } }
        : { kind: "text", text: "instructed otherwise" });
    }
  });

  it("preserves the source locale of an uncoded sibling beside a coded prohibition", () => {
    const source = "รับประทาน 1 เม็ด วันละ 1 ครั้ง; ห้ามเคี้ยวหรือสัมผัสปลายหลอดหยด";
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ปลายหลอดหยด");
      expect(th).not.toContain("tube-tip");
      expect(th).not.toContain("drop");
      expect(th.match(/ห้ามเคี้ยว/gu)).toHaveLength(1);
      expect(th.match(/ห้ามสัมผัส/gu)).toHaveLength(1);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("selected instruction wording provider authority", () => {
  it.each(["complete", "finalize"] as const)("preserves a registered %s wording hook with typed selected evidence", hook => {
    const parsed = parseBatch("Take 1 tablet daily; should not eat for 30 minutes");
    const views = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))];
    const original = getAdviceLocaleAdapter("th"), label = "คำแนะนำเฉพาะคลินิก";
    try {
      registerAdviceLocaleAdapter(hook === "complete" ? { ...original, realize(context) {
        return context.frame.predicate.lemma === "eat-food" ? label : original.realize(context);
      } } : { ...original, finalize() { return label; } });
      for (const input of views) {
        const before = JSON.stringify(input);
        const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(text.split(label)).toHaveLength(2);
        expect(JSON.stringify(input)).toBe(before);
      }
    } finally { registerAdviceLocaleAdapter(original); }
  });

  it("keeps an explicitly selected complete translation ahead of registered defaults", () => {
    const source = "Take 1 tablet daily; should not eat for 30 minutes";
    const authored = JSON.parse(JSON.stringify(parseBatch(source).fhir)) as FhirDosage[];
    authored[0].additionalInstruction![0]._text = { extension: [{
      url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
        { url: "lang", valueCode: "th" }, { url: "content", valueString: "คำแนะนำของผู้เขียน" }
      ]
    }] };
    const course = importCanonicalCourse(authored);
    const projected = projectCanonicalCourse(course), original = getAdviceLocaleAdapter("th");
    try {
      registerAdviceLocaleAdapter({ ...original, realize() { return "คำแนะนำจากตัวแปล"; } });
      for (const input of [course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
        const before = JSON.stringify(input), text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(text.split("คำแนะนำของผู้เขียน")).toHaveLength(2);
        expect(text).not.toContain("คำแนะนำจากตัวแปล");
        expect(JSON.stringify(input)).toBe(before);
      }
    } finally { registerAdviceLocaleAdapter(original); }
  });

  it("retains an opaque sibling nominal rather than a partial normalized lookup key", () => {
    const source = "Take 1 tablet daily; do not chew or touch the marked dispenser tip";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("the marked dispenser tip");
    }
  });
});

describe("complete anatomical modifiers beside dose heads", () => {
  it.each([
    { source: "1 g open wound BID", site: "open wound", code: "59091005" },
    { source: "1 g to open wound BID", site: "open wound", code: "59091005" },
    { source: "Apply 1 g to open wound BID", site: "open wound", code: "59091005" },
    { source: "1 g clean skin BID", site: "clean skin", code: "181469002" },
    { source: "1 g to clean skin BID", site: "clean skin", code: "181469002" },
    { source: "Apply 1 g to clean skin BID", site: "clean skin", code: "181469002" },
    { source: "1 g dry skin BID", site: "dry skin", code: "181469002" },
    { source: "1 g to dry skin BID", site: "dry skin", code: "181469002" },
    { source: "Apply 1 g to clean, dry skin BID", site: "clean, dry skin", code: "181469002" },
    { source: "1 g clean, dry skin BID", site: "clean, dry skin", code: "181469002" },
    { source: "Apply 1 g to the clean, dry, intact skin BID", site: "clean, dry, intact skin", code: "181469002" },
    { source: "Apply 1 g to clean, dry, intact skin BID", site: "clean, dry, intact skin", code: "181469002" },
    { source: "1 g clean, dry, intact skin BID", site: "clean, dry, intact skin", code: "181469002" }
  ])("retains complete anatomy without converting modifiers into commands: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site?.text?.replace(/\s*,\s*/gu, ", ")).toBe(fixture.site);
      expect(rows[0].site?.coding).toContainEqual(expect.objectContaining({
        system: "http://snomed.info/sct", code: fixture.code
      }));
      expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const component = projectCanonicalCourse(course).fhirNext.step[0].component[0];
      const graph = parseInstructionGraphExtension(component.extension);
      expect(graph?.actions.filter(action => ["open", "clean", "dry"].includes(action.predicate.lemma)) ?? []).toHaveLength(0);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(en.replace(/\s*,\s*/gu, ", ")).toContain(fixture.site);
      expect(en).not.toMatch(/then (?:open|clean|dry)/u);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toMatch(/จากนั้น(?:เปิด|ทำความสะอาด|ทำให้แห้ง)/u);
      expect(nextDueDoses(input, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 4, frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] },
          byFrequency: { "freq:2/d": ["08:00", "20:00"] } } })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 4, unit: "g" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["Open bottle and apply 1 g to left arm BID", "open"],
    ["Dry hands then apply 1 g to left arm BID", "dry"],
    ["Apply 1 g to left arm BID; then dry hands", "dry"]
  ])("retains an independent anatomical or container action: %s", (source, predicate) => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.site?.coding?.[0]?.code).toBe("53120007:272741003=7771000");
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
      const component = projectCanonicalCourse(course).fhirNext.step[0].component[0];
      expect(parseInstructionGraphExtension(component.extension)?.actions.some(action => action.predicate.lemma === predicate)).toBe(true);
    }
  });

  it("keeps the exact configured anatomy ahead of inherited stock identity", () => {
    const parsed = parseBatch("1 g clean skin BID", { siteCodeMap: {
      "clean skin": { text: "clean skin", coding: { system: "urn:test:anatomy", code: "clean-treatment-site", display: "Clean treatment site" } }
    } });
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const site = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].site;
      expect(site?.coding).toContainEqual(expect.objectContaining({ system: "urn:test:anatomy", code: "clean-treatment-site" }));
      expect(site?.coding?.some(coding => coding.system === "http://snomed.info/sct")).toBe(false);
    }
  });
});

describe("typed procedural quantities beside medication events", () => {
  const frequencyDefaults = { byCode: { BID: ["08:00", "20:00"], QID: ["08:00", "12:00", "16:00", "20:00"] },
    byFrequency: { "freq:2/d": ["08:00", "20:00"], "freq:4/d": ["08:00", "12:00", "16:00", "20:00"] } };
  const forms = (parsed: ReturnType<typeof parseBatch>) => [
    parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))
  ];
  it.each([
    { source: "1 drop OD q2h for 7 days then QID, then wash hands for 20 seconds", frequency: 4, total: 92,
      role: AdviceArgumentRole.Duration, quantity: { value: 20, unit: "s" } },
    { source: "1 หยด ตาขวา วันละ 4 ครั้ง 7 วัน แล้ววันละ 2 ครั้ง แล้วล้างมือเป็นเวลา 20 วินาที", frequency: 2, total: 32,
      role: AdviceArgumentRole.Duration, quantity: { value: 20, unit: "s" } },
    { source: "1 drop OD QID for 7 days then BID, then wash hands with 5 mL water", frequency: 2, total: 32,
      role: AdviceArgumentRole.Substance, quantity: { value: 5, unit: "mL" } }
  ])("keeps the inherited medication beside a quantified procedure: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    const clocks = fixture.frequency === 4 ? ["08:00", "12:00", "16:00", "20:00"] : ["08:00", "20:00"];
    const expected = ["2027-01-08", "2027-01-09"].flatMap(day => clocks.map(clock => day + "T" + clock + ":00+00:00"));
    for (const input of forms(parsed)) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[1];
      expect(row.site?.coding?.[0]?.code).toBe("1290032005");
      expect(row.route?.coding?.[0]?.code).toBe("54485002");
      expect(row.method?.text?.toLowerCase()).not.toBe("wash");
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
      expect(row.timing?.repeat).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, { from: "2027-01-08T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: expected.length, frequencyDefaults })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, durationValue: 9, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", frequencyDefaults }))
        .toMatchObject({ totalUnits: fixture.total, unit: "drop" });
      const component = projectCanonicalCourse(course).fhirNext.step[1].component[0];
      const wash = parseInstructionGraphExtension(component.extension)?.actions.find(action => action.predicate.lemma === "wash");
      expect(wash?.args).toContainEqual(expect.objectContaining({ role: fixture.role, quantity: fixture.quantity }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("wash");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ล้าง");
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["for 20 seconds", "with 5 mL water", "with 5 mL water for 20 seconds"].flatMap(argument =>
    ["before", "then"].flatMap(link => [false, true].map(explicit => ({
      source: "Wash hands " + argument + " " + link + " " + (explicit ? "instilling " : "") + "1 drop OD BID"
    })))))
  ("keeps Duration and Material out of the medication Amount: $source", ({ source }) => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of forms(parsed)) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site?.coding?.[0]?.code).toBe("1290032005");
      expect(rows[0].route?.coding?.[0]?.code).toBe("54485002");
      expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 4, frequencyDefaults })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 4, unit: "drop" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(en.indexOf("wash")).toBeLessThan(en.indexOf("1 drop"));
      expect(en).toContain("hands");
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { source: "Wash hands for 20 seconds, then dry hands for 10 seconds, then 1 drop OD BID", durations: [20, 10] },
    { source: "Wash hands for 20 seconds, then dry hands for 10 seconds, then instill 1 drop OD BID", durations: [20, 10] },
    { source: "Wash hands for 20 seconds, then dry hands for 10 seconds, then clean hands, then 1 drop OD BID", durations: [20, 10, undefined] }
  ])("preserves selected preparation chains before the medication: $source", ({ source, durations }) => {
    const parsed = parseBatch(source);
    for (const input of forms(parsed)) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.site?.coding?.[0]?.code).toBe("1290032005");
      expect(row.route?.coding?.[0]?.code).toBe("54485002");
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const component = projectCanonicalCourse(course).fhirNext.step[0].component[0];
      const actions = parseInstructionGraphExtension(component.extension)?.actions ?? [];
      expect(actions.filter(action => ["wash", "dry", "clean"].includes(action.predicate.lemma)).map(action =>
        action.args.find(argument => argument.role === AdviceArgumentRole.Duration)?.quantity?.value)).toEqual(durations);
    }
  });

  it.each([
    ["ล้างมือด้วยน้ำ 5 มล. เป็นเวลา 20 วินาที ก่อนหยอดตาขวา 1 หยด วันละ 2 ครั้ง", "right eye", "11713004", undefined],
    ["Wash hands with 5 mL wardfluid for 20 seconds before instilling 1 drop OD BID", "right eye", "wardfluid", {
      instructionConceptMap: { wardfluid: { code: "wardfluid", display: "Ward fluid", role: "substance" } }
    }],
    ["Wash hands with 5 mL water for 20 seconds before 1 drop OS BID", "left eye", "11713004", undefined]
  ] as const)("keeps a located procedure's quantified medium and elapsed time in %s", (text, target, code, options) => {
    const parsed = parseBatch(text, options), r6 = JSON.parse(JSON.stringify(parsed.fhirNext));
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, r6, toFhirR5Dosages(r6)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const [dose] = rows;
      expect(dose.target?.text).toBe(target);
      expect(dose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(dose.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const wash = dose.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "wash");
      expect(wash?.args.map(argument => argument.role)).toEqual(["site", "substance", "duration"]);
      expect(wash?.args[1]).toMatchObject({ coding: { code }, quantity: { value: 5, unit: "mL" } });
      expect(wash?.args[2].quantity).toMatchObject({ value: 20, unit: "s" });
    }
  });

  it("retains a standalone timed cleansing instruction and its own cadence", () => {
    const fixtures = [
      { locale: "en", source: "Wash hands for 20 seconds BID", cadence: "BID" },
      { locale: "th", source: "ล้างมือ 20 วินาที วันละ 2 ครั้ง.", cadence: "วันละ 2 ครั้ง" },
      { locale: "en", source: "Wash hands for 20 seconds BID. Take 1 tablet at noon.", cadence: "BID", medication: true },
      { locale: "th", source: "ล้างมือ 20 วินาที วันละ 2 ครั้ง. กิน 1 เม็ด ตอนเที่ยง.",
        cadence: "วันละ 2 ครั้ง", medication: true },
      { locale: "en", source: "Take 1 tablet at noon. Wash hands for 20 seconds BID.", cadence: "BID", medication: true },
      { locale: "th", source: "กิน 1 เม็ด ตอนเที่ยง. ล้างมือ 20 วินาที วันละ 2 ครั้ง.",
        cadence: "วันละ 2 ครั้ง", medication: true },
      { locale: "en", source: "Wash hands for 20 seconds BID, then take 1 tablet at noon.",
        cadence: "BID", medication: true, then: ", then" },
      { locale: "th", source: "ล้างมือ 20 วินาที วันละ 2 ครั้ง แล้วกิน 1 เม็ด ตอนเที่ยง.",
        cadence: "วันละ 2 ครั้ง", medication: true, then: "แล้ว" }
    ] as const;
    const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
      limit: 32, frequencyDefaults, eventClock: { NOON: "12:00" } };
    const noon = [4, 5, 6, 7, 8, 9, 10].map(day =>
      "2027-01-" + (day < 10 ? "0" : "") + day + "T12:00:00+00:00");
    for (const fixture of fixtures) {
      const { locale, source, cadence } = fixture;
      const shouldDose = "medication" in fixture;
      const parsed = parseBatch(source, { locale });
      expect(parsed.meta.leftoverText, source).toBeFalsy();
      const r6 = fresh(parsed.fhirNext);
      for (const input of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
        const course = importCanonicalCourse(input);
        type Administration = (typeof course.stages)[number]["administrations"][number];
        const rows = course.stages.reduce<Administration[]>((all, stage) => {
          all.push(...stage.administrations);
          return all;
        }, []);
        expect(course.instruction).toBe(source);
        const display = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(display).toMatch(locale === "th" ? /wash.*\bhands?\b/iu : /wash.*\bhands\b/iu);
        expect(display).not.toMatch(/use the medication twice daily/iu);
        type WashAction = NonNullable<NonNullable<Administration["syntax"]>["instructionGraph"]>["actions"][number];
        const authoredWashes: { member: Administration; action: WashAction; index: number }[] = [];
        for (const member of rows) {
          const actions = member.syntax?.instructionGraph?.actions ?? [];
          for (let index = 0; index < actions.length; index++) {
            const action = actions[index];
            if (action.predicate.lemma === "wash") authoredWashes.push({ member, action, index });
          }
        }
        expect(authoredWashes).toHaveLength(1);
        const [{ member, action, index }] = authoredWashes;
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Site, coding: expect.objectContaining({ code: "85562004" })
        }));
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 20, unit: "s" }
        }));
        const frequency = action.args.find(arg => arg.role === AdviceArgumentRole.Time && arg.normalized === "BID");
        expect(frequency?.span && source.slice(frequency.span.start, frequency.span.end)).toBe(cadence);
        expect(action.args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
        if ("then" in fixture) {
          const link = member.syntax?.instructionGraph?.relations?.find(rel =>
            rel.kind === AdviceRelation.Then && rel.toActionIndex === index && rel.administrationTarget);
          expect(link?.span && source.slice(link.span.start, link.span.end)).toBe(fixture.then);
        }
        const medicines = rows.filter(row => row.amounts?.length);
        const quantities = [];
        for (const medicine of medicines) for (const amount of medicine.amounts ?? []) quantities.push(amount.quantity);
        expect(quantities).toEqual(shouldDose ? [expect.objectContaining({ value: 1, unit: "tab" })] : []);
        for (const medication of medicines) {
          expect(medication.schedule?.recurrence?.anchors).toEqual(["NOON"]);
          expect(medication.schedule?.recurrence?.frequency).not.toBe(2);
          expect(medication.asNeeded ?? false).toBe(false);
        }
        const due = nextDueDosesDetailed(input, query)
          .filter(dose => dose.time < "2027-01-11" && dose.administration.amounts?.length);
        expect(due.map(dose => dose.time)).toEqual(shouldDose ? noon : []);
        if (shouldDose) {
          expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: 7, unit: "tab" });
        } else {
          let supply;
          try { supply = calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: FhirPeriodUnit.Day }); }
          catch (error) {
            expect(error).toMatchObject({ code: expect.stringMatching(/^(?:missing-dose|timing-required)$/) });
          }
          if (supply !== undefined) expect(supply.totalUnits).toBe(0);
        }
      }
    }
  });

  it("retains a genuine cleansing Amount as the administered dose", () => {
    const parsed = parseBatch("Rinse mouth 5 mL twice daily");
    for (const input of forms(parsed)) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 5, unit: "mL" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 20, unit: "mL" });
    }
  });
});


describe("shared local post-administration terminal action", () => {
  const start = "2026-10-01T00:00:00Z";
  it.each([
    { pause: "STOP for 7 days", warning: "do not crush" },
    { pause: "HOLD for 7 days", warning: "do not drink alcohol", normalizedWarning: "avoid alcoholic drinks" },
    { pause: "HOLD x1wk", warning: "do not chew" }
  ])("retains the selected treatment pause before inherited advice: $pause / $warning", fixture => {
    const source = `1 tab PO at 08:00 and 20:00 x7d, then ${fixture.pause}, then 1 tab PO at 08:00 and 20:00 x7d; ${fixture.warning}`;
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[1].schedule?.treatmentStartOffsetDays).toBe(14);
    const expected = [0, 14].flatMap(phase => Array.from({ length: 7 }, (_, day) =>
      [8, 20].map(hour => new Date(Date.parse(start) + (phase + day) * 86400000 + hour * 3600000).toISOString()))).flat();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(nextDueDoses(input, { from: start, orderedAt: start, timeZone: "UTC", limit: 40 })
        .map(date => new Date(date).toISOString())).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, from: start, orderedAt: start, timeZone: "UTC",
        durationValue: 14, durationUnit: "d" })).toMatchObject({ totalUnits: 14, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, from: start, orderedAt: start, timeZone: "UTC",
        durationValue: 28, durationUnit: "d" })).toMatchObject({ totalUnits: 28, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(fixture.normalizedWarning ?? fixture.warning);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "Wait 5 minutes before 1 drop in right eye at 08:00, then 1 drop in left eye",
    "Wait 5 minutes before 1 drop in right eye at 08:00, then 1 drop in left eye; do not touch the tip to either eye",
    "รอ 5 นาที ก่อน 1 หยด ตาขวา เวลา 08:00 แล้ว 1 หยด ตาซ้าย"
  ])("does not turn a leading preparation into a delay between administrations: %s", source => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    const query = { orderedAt: "2026-10-23T07:00:00+07:00", from: "2026-10-23T07:00:00+07:00", timeZone: "Asia/Bangkok" };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
      expect(members.every(member => member.delayMinutes === undefined)).toBe(true);
      expect(nextDueDoses(input, { ...query, limit: 4 }).filter(date => date.startsWith("2026-10-23")))
        .toEqual(["2026-10-23T08:00:00+07:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "drop", explanation: expect.stringContaining("without a stated cutover") });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["do not wait 5 minutes", "wait 5 minutes, close eyes for 1 minute"])(
    "does not skip the selected negative or non-wait terminal action: %s", terminal => {
      const source = `Put 1 drop in right eye at 08:00, ${terminal}, then put 1 drop in left eye; do not touch the tip to either eye`;
      const parsed = parseBatch(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input);
        expect(course.stages.flatMap(stage => stage.administrations).every(member => member.delayMinutes === undefined)).toBe(true);
        expect(course.instruction).toBe(source);
      }
    });
});

describe("selected anatomy in generic PRN itch coding", () => {
  const snomed = "http://snomed.info/sct";
  function expectReason(parsed: ReturnType<typeof parseBatch>, code: string, system = snomed) {
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const reason = projectCanonicalCourse(course).fhir[0].asNeededFor?.[0];
      expect(reason?.coding).toContainEqual(expect.objectContaining({ system, code }));
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  }

  it.each([
    ["eyebrow", "392262008"], ["left eyebrow", "722011002"], ["right eyebrow", "722012009"],
    ["brow", "392262008"], ["left brow", "722011002"]
  ])("keeps the exact %s anatomy in sync and async resolution", async (site, siteCode) => {
    const source = "Apply 1 g to " + site + " prn itch";
    for (const parsed of [parseBatch(source), await parseBatchAsync(source)]) {
      expect(parsed.fhir[0].route?.coding?.[0]?.code).toBe(RouteCode["Topical route"]);
      expect(parsed.fhir[0].site?.coding?.[0]?.code).toBe(siteCode);
      expectReason(parsed, "418363000:363698007=" + siteCode);
      const en = formatSig(parsed.meta.canonical.course, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(en).toContain("eyebrow");
      expect(en).not.toContain("itching of eye");
    }
  });

  it.each(["sync", "async"])("uses the same selected anatomy for %s lookup suggestions", async mode => {
    const source = "Apply 1 g to left eyebrow prn {itch}";
    const parsed = mode === "async" ? await parseBatchAsync(source) : parseBatch(source);
    expectReason(parsed, "418363000:363698007=722011002");
    const suggestions = parsed.meta.prnReasonLookups?.flatMap(lookup => lookup.suggestions) ?? [];
    expect(suggestions.some(suggestion => suggestion.coding?.code === "418363000:363698007=722011002")).toBe(true);
    // The inferred selected indication leads the lookup. The unchanged
    // vocabulary completions may still offer explicitly authored eye itching.
    expect(suggestions[0]?.coding?.code).toBe("418363000:363698007=722011002");
  });

  it.each(["1 drop to eye prn itch", "1 drop oph prn itch", "Apply 1 g to lesion prn itch"])(
    "preserves declared ocular-route and exact lesion controls: %s", source => {
      expectReason(parseBatch(source), source.includes("lesion") ? "445329008" : "74776002");
    }
  );

  it("keeps the anatomical inference local to its member of a coordinated reason group", async () => {
    const source = "Apply 1 g to left eyebrow prn itch or pain";
    for (const parsed of [parseBatch(source), await parseBatchAsync(source)]) {
      expectReason(parsed, "418363000:363698007=722011002");
      for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const reasons = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor;
        expect(reasons?.map(reason => reason.coding?.[0]?.code)).toEqual([
          "418363000:363698007=722011002", "22253000"
        ]);
      }
    }
  });

  it("keeps explicit symptom and custom reason selection ahead of anatomical inference", () => {
    expectReason(parseBatch("Apply 1 g to eyebrow prn eye itch"), "74776002");
    const options: ParseOptions = { prnReasonMap: {
      itch: { text: "Selected local indication", coding: { system: "urn:test:reason", code: "local-itch" } }
    } };
    expectReason(parseBatch("Apply 1 g to eyebrow prn itch", options), "local-itch", "urn:test:reason");
  });

  it("does not use a selected coding display as anatomical identity", () => {
    const options: ParseOptions = { siteCodeMap: { eyebrow: {
      text: "eyebrow", routeHint: RouteCode["Topical route"],
      coding: { system: snomed, code: "392262008", display: "Eye" }
    } } };
    expectReason(parseBatch("Apply 1 g to eyebrow prn itch", options), "418363000:363698007=392262008");
  });

  it("keeps a foreign namespace collision out of the registered ocular identity", () => {
    const options: ParseOptions = { siteCodeMap: { "eye treatment zone": {
      text: "eye treatment zone", routeHint: RouteCode["Topical route"],
      coding: { system: "urn:test:anatomy", code: "81745001", display: "Eye" }
    } } };
    const parsed = parseBatch("Apply 1 g to eye treatment zone prn itch", options);
    expect(parsed.fhir[0].site?.coding).toContainEqual(expect.objectContaining({
      system: "urn:test:anatomy", code: "81745001"
    }));
    expectReason(parsed, "418363000");
  });

  it("uses the registered selected ocular code despite unrelated provider wording", () => {
    const options: ParseOptions = { siteCodeMap: { "treatment zone": {
      text: "treatment zone", routeHint: RouteCode["Topical route"],
      coding: { system: snomed, code: "81745001", display: "Selected organ" }
    } } };
    expectReason(parseBatch("Apply 1 g to treatment zone prn itch", options), "74776002");
  });
});

describe("typed wording hooks retain selected warning scope", () => {
  const cases = [
    { tail: "do not drive if dizzy", count: 1, pieces: ["ห้ามขับรถ", "ถ้าเวียนศีรษะ"] },
    { tail: "do not drink for 30 minutes unless instructed otherwise", count: 1,
      pieces: ["ห้ามดื่ม", "30 นาที", "เว้นแต่instructed otherwise"] },
    { tail: "do not eat for 30 minutes after taking", count: 1,
      pieces: ["ห้ามรับประทานอาหาร", "30 นาที", "หลังการรับประทานยา"] },
    { tail: "should not eat or drink for 30 minutes", count: 2,
      pieces: ["ไม่ควรรับประทานอาหาร", "ไม่ควรดื่ม", "30 นาที"] },
    { tail: "do not eat or drink for 30 minutes unless instructed otherwise", count: 2,
      pieces: ["ห้ามรับประทานอาหาร", "ห้ามดื่ม", "30 นาที", "เว้นแต่instructed otherwise"] }
  ];
  it.each(cases)("preserves typed temporal and conditional meaning with a hook: $tail", ({ tail, count, pieces }) => {
    const parsed = parseBatch("Take 1 tablet daily; " + tail);
    const views = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))];
    const original = getAdviceLocaleAdapter("th");
    for (const hook of ["realize", "finalize"] as const) {
      try {
        registerAdviceLocaleAdapter(hook === "realize"
          ? { ...original, realize(input) { return "[HOOK] " + original.realize(input); } }
          : { ...original, finalize(text) { return "[HOOK] " + original.finalize(text); } });
        for (const input of views) {
          const before = JSON.stringify(input);
          const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          for (const piece of pieces) expect(text).toContain(piece);
          expect(text.match(/\[HOOK\]/gu)).toHaveLength(count);
          expect(text).not.toContain("for 30 minutes");
          expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeUndefined();
          expect(JSON.stringify(input)).toBe(before);
        }
      } finally { registerAdviceLocaleAdapter(original); }
    }
  });
});

describe("typed wording keeps individual registered hooks", () => {
  it.each(["site", "modality", "join"] as const)("uses the registered %s hook at its typed owner", hook => {
    const source = hook === "join"
      ? "Take 1 tablet daily; do not eat at 08:00 and 12:00 and 20:00"
      : "Take 1 tablet daily; should not touch the affected area";
    const parsed = parseBatch(source), original = getAdviceLocaleAdapter("th");
    try {
      registerAdviceLocaleAdapter(hook === "site" ? { ...original,
        siteArgument(text) { return "[SITE]" + original.siteArgument(text); } }
        : hook === "modality" ? { ...original,
          realizeModality(modality) { return modality ? "[MOD]" : undefined; } }
        : { ...original, joinArguments(texts) {
          return texts.length > 1 ? texts.join(" [JOIN] ") : original.joinArguments(texts);
        } });
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input);
        const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(text).toContain(hook === "site" ? "[SITE]" : hook === "modality" ? "[MOD]" : "[JOIN]");
        if (hook === "join") for (const clock of ["08:00", "12:00", "20:00"]) expect(text).toContain(clock);
        else expect(text).toContain("สัมผัส");
        expect(JSON.stringify(input)).toBe(before);
      }
    } finally { registerAdviceLocaleAdapter(original); }
  });
});


describe("selected finite treatment-pause duration order", () => {
  const start = "2027-01-01T00:00:00Z";
  const options = { from: start, orderedAt: start, timeZone: "UTC", frequencyDefaults: {
    byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] }
  } };
  it.each([
    "1 tab PO at 08:00 x7d, then 7 days off, then 1 tab PO at 08:00 x7d",
    "1 tab PO at 08:00 x7d, then 7 days off, then 1 tab PO at 08:00 x7d; do not crush",
    "1 tab PO at 08:00 x7d, then 1 week off, then 1 tab PO at 08:00 x7d",
    "รับประทาน 1 เม็ด วันละครั้ง 7 วัน แล้วหยุดยา 7 วัน แล้วรับประทาน 1 เม็ด วันละครั้ง 7 วัน"
  ])("keeps the selected seven-day drug-free interval: %s", source => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.treatmentPause?.durationDays).toBe(7);
    expect(parsed.meta.canonical.clauses[1].schedule?.treatmentStartOffsetDays).toBe(14);
    const expected = [0, 14].flatMap(phase => Array.from({ length: 7 }, (_, day) =>
      new Date(Date.parse(start) + (phase + day) * 86400000 + 8 * 3600000).toISOString()));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(nextDueDoses(input, { ...options, limit: 30 }).map(date => new Date(date).toISOString())).toEqual(expected);
      expect(nextDueDoses(input, { ...options, from: "2027-01-08T00:00:00Z", limit: 1 })
        .map(date => new Date(date).toISOString())).toEqual(["2027-01-15T08:00:00.000Z"]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 21, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 14, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/(?:pause use|stop) for (?:7 days|1 week)/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("หยุดใช้");
      if (source.endsWith("do not crush")) expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/do not crush/i);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a day-first rest interval after a twenty-one-day course", () => {
    const source = "Take 1 tablet daily for 21 days, then 7 days off, then 1 tablet daily for 21 days";
    const parsed = parseBatch(source);
    expect(parsed.meta.canonical.clauses[1].schedule?.treatmentStartOffsetDays).toBe(28);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 30, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 23, unit: "tab" });
      expect(nextDueDoses(input, { ...options, from: "2027-01-22T00:00:00Z", limit: 2 })
        .map(date => new Date(date).toISOString())).toEqual(["2027-01-29T08:00:00.000Z", "2027-01-30T08:00:00.000Z"]);
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["do not stop for 7 days", "hold your breath for 7 days", "stop for 7 to 9 days", "stop after 7 days"])(
    "does not turn a nonfinite or non-medication pause into an exact gap: %s", pause => {
      const parsed = parseBatch(`1 tab PO at 08:00 x7d, then ${pause}, then 1 tab PO at 08:00 x7d`);
      expect(parsed.meta.canonical.clauses.some(clause => clause.clinicalAdjuncts?.treatmentPause)).toBe(false);
      expect(parsed.meta.canonical.clauses.some(clause => clause.schedule?.treatmentStartOffsetDays === 14)).toBe(false);
    });
});


describe("registered guard alternative clause boundaries", () => {
  it.each([
    { source: "Take 1 tablet daily unless instructed otherwise, take with food", predicate: "instructed otherwise" },
    { source: "Take 1 tablet daily unless directed otherwise, take with food", predicate: "directed otherwise" },
    { source: "Take 1 tablet daily; avoid alcohol unless instructed otherwise, do not drive", predicate: "instructed otherwise" },
    { source: "Take 1 tablet daily; do not drive unless advised otherwise, avoid alcohol", predicate: "advised otherwise" }
  ])("retains the complete terminal condition before an independent comma clause: $source", ({ source, predicate }) => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("unless " + predicate);
      expect(en).not.toMatch(/(?:^|[.;])\s*otherwise\b/iu);
      expect(th).toContain(predicate);
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    const guard = parseMedicationGuard(source);
    expect(guard?.text).toBe("unless " + predicate);
    expect(guard?.alternative).toBeUndefined();
    expect(guard?.otherwiseHold).toBe(false);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "; otherwise hold",
    " otherwise, hold",
    " otherwise: hold",
    " else, skip",
    "; otherwise, hold",
    ", otherwise, hold",
    "; otherwise: hold",
    "; otherwise,hold",
    "; else : hold",
    "; else, hold",
    "; otherwise, do not take",
    "; else: skip"
  ])("keeps a punctuated no-dose alternative distinct from a physical action: %s", tail => {
    const source = "Take 1 tablet at 08:00 daily for 2 days if pulse < 60" + tail;
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      // These are actual public execution calls, separate from graph wording.
      for (const pulse of [50, 80]) {
        const options = {
          from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { pulse })
        };
        expect(nextDueDoses(input, { ...options, limit: 3 })).toEqual(pulse === 50 ? [
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ] : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: pulse === 50 ? 2 : 0, unit: "tab" });
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).not.toMatch(/\b(?:otherwise|else)\s*\.(?:\s|$)/iu);
      expect(en).not.toMatch(/(?:^|[.;])\s*hold\b/iu);
      expect(th).not.toContain("กลั้น");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parseMedicationGuard(source)?.otherwiseHold).toBe(true);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([" otherwise, take 2 tablets", " else: take 2 tablets"])(
    "retains a registered whitespace-led quantified alternative: %s", tail => {
      const source = "Take 1 tablet daily if pulse < 60" + tail;
      const guard = parseMedicationGuard(source);
      expect(guard?.condition).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
      expect(guard?.alternative).toBeDefined();
      expect(guard?.otherwiseHold).toBe(false);
      const parsed = parseBatch(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
        expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
        expect(members[1].predicate).toMatchObject({
          kind: "not", condition: { kind: "measurement", name: "pulse", operation: "lt", value: 60 }
        });
      }
    }
  );

  it("keeps a later explicit alternative after a rejected terminal cue", () => {
    const source = "Take 1 tablet daily if fever unless instructed otherwise; otherwise, hold";
    const guard = parseMedicationGuard(source);
    expect(guard?.text).toContain("instructed otherwise");
    expect(guard?.otherwiseHold).toBe(true);
    expect(guard!.alternative!.start).toBeGreaterThan(source.indexOf("otherwise"));
    expect(source.slice(guard!.alternative!.start, guard!.alternative!.end)).toBe("; otherwise,");
  });

  it("uses the selected provider cue's boundary provenance without naming its vocabulary", () => {
    const original = getAdviceLocaleAdapter("en");
    try {
      registerAdviceLocaleAdapter({ ...original, medicationConditions: {
        ...original.medicationConditions!,
        boundaries: {
          ...original.medicationConditions!.boundaries,
          alternative: /(?:[,;]\s*|\s+)\balternatively\b(?:\s*[:,])?/iu,
          noDoseConsequent: /(?:[,;]\s*|\s+)\balternatively\b\s*[:,]?\s+hold\b/iu
        }
      } });
      const terminal = parseMedicationGuard("Take 1 tablet daily unless instructed alternatively, take with food");
      expect(terminal?.text).toBe("unless instructed alternatively");
      expect(terminal?.alternative).toBeUndefined();
      const branch = parseMedicationGuard("Take 1 tablet daily if pulse < 60; alternatively, hold");
      expect(branch?.otherwiseHold).toBe(true);
      expect(branch?.condition).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
    } finally {
      registerAdviceLocaleAdapter(original);
    }
  });
});


describe("range and coordinated anatomical modifier ownership", () => {
  const fixtures = [
    { source: "1-2 g open wound BID", site: "open wound", code: "59091005", high: 2 },
    { source: "1 to 2 g open wound BID", site: "open wound", code: "59091005", high: 2 },
    { source: "1-2 g clean skin BID", site: "clean skin", code: "181469002", high: 2 },
    { source: "Apply 1-2 g clean, dry skin BID", site: "clean, dry skin", code: "181469002", high: 2 },
    { source: "Apply 1 to 2 g clean, dry skin BID", site: "clean, dry skin", code: "181469002", high: 2 },
    { source: "Apply 1-2 g to clean, dry skin BID", site: "clean, dry skin", code: "181469002", high: 2 },
    { source: "Apply 1 g to clean and dry skin BID", site: "clean and dry skin", code: "181469002", high: 1 },
    { source: "Apply 1 g clean and dry skin BID", site: "clean and dry skin", code: "181469002", high: 1 },
    { source: "1 g clean, dry, and intact skin BID", site: "clean, dry, and intact skin", code: "181469002", high: 1 },
    { source: "Apply 1 g to clean, dry, and intact skin BID", site: "clean, dry, and intact skin", code: "181469002", high: 1 },
    { source: "Apply 1-2 g to clean and dry skin BID", site: "clean and dry skin", code: "181469002", high: 2 }
  ];
  it.each(fixtures)("keeps the complete registered nominal with its scalar or range dose: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site?.text?.replace(/\s*,\s*/gu, ", ")).toBe(fixture.site);
      expect(rows[0].site?.coding).toContainEqual(expect.objectContaining({
        system: "http://snomed.info/sct", code: fixture.code
      }));
      if (fixture.high === 2) expect(rows[0].doseAndRate?.[0]?.doseRange).toMatchObject({
        low: { value: 1, unit: "g" }, high: { value: 2, unit: "g" }
      });
      else expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions.filter(action => ["open", "clean", "dry"].includes(action.predicate.lemma)) ?? [])
        .toHaveLength(0);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase().replace(/\s*,\s*/gu, ", ")).toContain(fixture.site);
      expect(en).not.toMatch(/then (?:open|clean|dry)/iu);
      expect(th).not.toMatch(/จากนั้น(?:เปิด|ทำความสะอาด|ทำให้แห้ง)/u);
      const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] },
          byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
      expect(nextDueDoses(input, { ...options, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.high * 4, unit: "g" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("already recognizes the complete range before early action selection", () => {
    for (const source of ["1-2 g open wound BID", "Apply 1 to 2 g clean, dry skin BID"]) {
      expect(parseInstructionActions(source).filter(action => ["open", "clean", "dry"].includes(action.predicate.lemma)))
        .toHaveLength(0);
    }
  });

  it("keeps a configured complete modifier nominal ahead of stock inherited anatomy", () => {
    const source = "Apply 1-2 g to clean and dry skin BID";
    const parsed = parseBatch(source, { siteCodeMap: {
      "clean and dry skin": { text: "clean and dry skin",
        coding: { system: "urn:test:skin", code: "qualified", display: "Qualified custom skin" } }
    } });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const site = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].site;
      expect(site?.coding).toContainEqual(expect.objectContaining({ system: "urn:test:skin", code: "qualified" }));
      expect(site?.coding?.some(coding => coding.system === "http://snomed.info/sct")).toBe(false);
    }
  });

  it.each(["clean or dry skin", "clean and skin", "clean and mysterious skin"])(
    "does not turn disjunction or an incomplete modifier list into inherited anatomy: %s", source => {
      const resolved = resolveBodySiteLexeme(source, undefined, { allowTerminalModifierInheritance: true });
      expect(resolved?.coding).toBeUndefined();
    }
  );
});


describe("conditional finite pause ownership", () => {
  const start = "2027-01-01T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 30,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  const expected = Array.from({ length: 14 }, (_, day) =>
    new Date(Date.parse(start) + (day * 24 + 8) * 3600000).toISOString());
  it.each([
    "1 tab PO at 08:00 x7d, then stop for 7 days if dizzy, then 1 tab PO at 08:00 x7d",
    "1 tab PO at 08:00 x7d; if dizzy, stop for 7 days; then 1 tab PO at 08:00 x7d",
    "รับประทาน 1 เม็ด วันละครั้ง 7 วัน; ถ้าเวียนศีรษะให้หยุดยา 7 วัน; แล้วรับประทาน 1 เม็ด วันละครั้ง 7 วัน"
  ])("does not promote a selected conditional Stop to an unconditional phase gap: %s", source => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses.some(clause => clause.clinicalAdjuncts?.treatmentPause)).toBe(false);
    expect(parsed.meta.canonical.clauses.some(clause => clause.schedule?.treatmentStartOffsetDays === 14)).toBe(false);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
      expect(members.every(member => !member.asNeeded)).toBe(true);
      const guardTarget = members.flatMap(member => {
        const graph = member.syntax?.instructionGraph;
        return graph?.relations?.flatMap(relation => {
          const target = graph.actions[relation.toActionIndex];
          return relation.kind === "if" && target?.predicate.semanticClass === "stop" ? [target] : [];
        }) ?? [];
      });
      expect(guardTarget).toHaveLength(1);
      expect(guardTarget[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 7, unit: "d" }
      }));
      expect(nextDueDoses(input, query).map(instant => new Date(instant).toISOString())).toEqual(expected);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("measured preparatory accompaniments beside an independent dose", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] },
      byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  const due = ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
    "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"];
  it.each([
    ["Rinse mouth with 15 mL saline then apply 1 g gel BID", "rinse_mouth", "saline", "g", 1],
    ["Rinse mouth with 15 mL water then apply 1 g gel BID", "rinse_mouth", "water", "g", 1],
    ["Rinse mouth with 15 mL saline, apply 1 g gel BID", "rinse_mouth", "saline", "g", 1],
    ["Rinse mouth with 15 mL water and apply 1 g gel BID", "rinse_mouth", "water", "g", 1],
    ["Rinse mouth with 15 mL water then 1 g topically BID", "rinse_mouth", "water", "g", 1],
    ["Rinse mouth with 15 mL water before inhaling 2 puffs BID", "rinse_mouth", "water", "puff", 2]
  ] as const)("keeps the measured preparation with the selected administration: %s",
    (source, lemma, nominal, unit, value) => {
      const parsed = parseBatch(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        const member = course.stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value, unit });
        const preparation = member.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === lemma);
        expect(preparation?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance,
          normalized: nominal, quantity: { value: 15, unit: "mL" } }));
        for (const locale of ["en", "th"]) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text.match(/15/gu)).toHaveLength(1);
          expect(text).toContain(nominal === "water" && locale === "th" ? "น้ำ" : nominal);
        }
        expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual(due);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: value * 4, unit });
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    });

  it("preserves selected preparation order before a headless administration in native and fresh views", () => {
    const source = "Rinse mouth with 15 mL water then 1 g topically BID";
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const patientInstruction = "Rinse mouth with 15 mL water";
      expect(member.patientInstruction).toBe(patientInstruction);
      const projection = projectCanonicalCourse(course);
      expect(projection.fhir[0].patientInstruction).toBe(patientInstruction);
      expect(projection.fhirNext.step?.[0]?.component?.[0]?.patientInstruction).toBe(patientInstruction);
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth"]);
      expect(graph.primaryOwnership?.administrationActionIndex).toBeUndefined();
      expect(graph.primaryAdministrationSpan).toEqual({ start: 34, end: 37 });
      expect(graph.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.Then,
        toActionIndex: 0, administrationTarget: true, span: { start: 29, end: 33 } }));
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const preparation = text.toLowerCase().indexOf(locale === "en" ? "rinse mouth" : "บ้วนปาก");
        const administration = text.indexOf("1 g");
        expect(preparation).toBeGreaterThanOrEqual(0);
        expect(administration).toBeGreaterThan(preparation);
      }
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual(due);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "g" });
      expect(course.instruction).toBe(source);
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["Rinse mouth with 15 mL water at 08:00", "Gargle with 15 mL water at 08:00"])(
    "preserves the same measured nominal as an independently selected standalone dose: %s", source => {
      const parsed = parseBatch(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
        const frame = course.stages[0].administrations[0].syntax?.instructionGraph?.actions[0];
        expect(frame?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount,
          quantity: { value: 15, unit: "mL" } }));
        expect(frame?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time,
          normalized: "08:00:00" }));
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).match(/15/gu))
          .toHaveLength(1);
      }
    });

  it.each([
    "Gargle with 15 mL water then take 1 tablet BID",
    "Gargle with 15 mL water at 08:00 for 2 days then take 1 tablet BID"
  ])("retains a separately selected dose or independent schedule as its own phase: %s", source => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
      expect(course.stages[1].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    }
  });

  it.each([
    "Gargle with 15 mL water at 08:00 for 2 days then take 1 tablet BID",
    "Gargle with 15 mL water at 08:00 for 2 days. Take 1 tablet BID"
  ])("retains measured material, its clock and elapsed time through its own bilingual labels: %s", source => {
    const parsed = parseBatch(source);
    const views = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)];
    const check = (value: typeof views[number]) => {
      const members = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
      const fluid = members.find(member => member.amounts?.some(amount => amount.quantity.unit === "mL"));
      const tablet = members.find(member => member.amounts?.some(amount => amount.quantity.unit === "tab"));
      expect(members.flatMap(member => member.amounts ?? []).map(amount => ({
        value: amount.quantity.value, unit: amount.quantity.unit
      }))).toEqual([{value:15, unit:"mL"}, {value:1, unit:"tab"}]);
      expect(fluid?.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(tablet?.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const gargle = fluid?.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "gargle");
      expect(gargle?.args.find(argument => argument.role === AdviceArgumentRole.Duration)?.quantity).toEqual({ value: 2, unit: "d" });
      expect(gargle?.args.find(argument => argument.role === AdviceArgumentRole.Substance)?.quantity).toEqual({ value: 15, unit: "mL" });
    };
    for (const input of views) {
      check(input);
      for (const locale of ["en", "th"]) {
        const fresh = parseBatch(formatSig(input, "long", { locale, realizationMode: "normalized" }));
        check(fresh.meta.canonical.course!);
      }
    }
  });

  it("retains the selected opaque measured noun once without inventing a translated concept", () => {
    const source = "Rinse mouth with 15 mL sterile saline at 08:00", parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
      const arg = course.stages[0].administrations[0].syntax?.instructionGraph?.actions[0].args
        .find(argument => argument.role === AdviceArgumentRole.Substance);
      expect(arg).toMatchObject({ normalized: "sterile saline", quantity: { value: 15, unit: "mL" } });
      expect(arg?.conceptId).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(/15/gu)).toHaveLength(1);
        expect(text).toContain("sterile saline");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("selected adjustment phase interval ownership", () => {
  const start = "2027-01-01T00:00:00Z";
  const options = { orderedAt: start, from: start, timeZone: "UTC", frequencyDefaults: {
    byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
  } };
  it.each([
    { source: "Take 1 tablet daily x7d then after 7 days increase to 2 tablets", frequency: 1, onset: 7, days: 14, total: 21 },
    { source: "Take 1 tablet BID x1wk then after 1 week increase to 2 tablets", frequency: 2, onset: 7, days: 14, total: 42 },
    { source: "Take 1 tablet daily then after 7 days increase to 2 tablets", frequency: 1, onset: 7, days: 14, total: 21 },
    { source: "Take 2 tablets BID then after 2 weeks decrease to 1 tablet", frequency: 2, onset: 14, days: 21, total: 70 },
    { source: "Take 1 tablet BID x7d then after 7 days take 2 tablets BID", frequency: 2, onset: 7, days: 14, total: 42 },
    { source: "Take 1 tablet PO at 08:00 daily x7d then after 7 days increase to 2 tablets", frequency: 1, onset: 7, days: 14, total: 21 },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง 7 วัน แล้วหลังจาก 7 วัน เพิ่มเป็น 2 เม็ด", frequency: 2, onset: 7, days: 14, total: 42 }
  ])("keeps a selected continuing phase distinct from a delayed point: $source", row => {
    const parsed = parseBatch(row.source), saved = JSON.stringify(parsed);
    const successor = parsed.meta.canonical.clauses[1].schedule;
    expect(successor?.treatmentStartOffsetDays).toBe(row.onset);
    expect(successor?.administrationOffsetMinutes).toBeUndefined();
    expect(successor?.count).toBeUndefined();
    expect(successor).toMatchObject({ frequency: row.frequency, period: 1, periodUnit: "d" });
    const expected = Array.from({ length: row.days }, (_, day) =>
      (row.frequency === 2 ? [8, 20] : [8]).map(hour =>
        new Date(Date.parse(start) + day * 86400000 + hour * 3600000).toISOString())).flat();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const due = nextDueDoses(input, { ...options, limit: expected.length })
        .map(date => new Date(date).toISOString());
      expect(due).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: row.days, durationUnit: "d" }))
        .toMatchObject({ totalUnits: row.total, unit: "tab" });
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).not.toMatch(/minutes later each time/);
      expect(importCanonicalCourse(input).instruction).toBe(row.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { interval: "30 minutes", minutes: 30 },
    { interval: "7 days", minutes: 10080 }
  ])("retains an actual delayed single administration even for $interval", ({ interval, minutes }) => {
    const parsed = parseBatch(`Take 1 tablet now then after ${interval} take 1 tablet`);
    expect(parsed.meta.canonical.clauses[1].schedule).toMatchObject({ administrationOffsetMinutes: minutes, count: 1 });
    expect(parsed.meta.canonical.clauses[1].schedule?.treatmentStartOffsetDays).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(nextDueDoses(input, { ...options, limit: 4 }).map(date => new Date(date).toISOString())).toEqual([
        new Date(start).toISOString(), new Date(Date.parse(start) + minutes * 60000).toISOString()
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });

  it("retains an explicitly finite administration allowance on the adjustment", () => {
    const parsed = parseBatch("Take 1 tablet daily x7d then after 7 days increase to 2 tablets for 3 doses");
    expect(parsed.meta.canonical.clauses[1].schedule).toMatchObject({ treatmentStartOffsetDays: 7, count: 3, frequency: 1 });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(nextDueDoses(input, { ...options, limit: 20 })).toHaveLength(10);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 13, unit: "tab" });
    }
  });

  it("keeps a civil-day adjustment onset and its explicit clock across DST", () => {
    const parsed = parseBatch("Take 1 tablet at 08:00 daily x7d then after 7 days increase to 2 tablets");
    const dst = { ...options, orderedAt: "2026-03-06T00:00:00-05:00", from: "2026-03-13T00:00:00-04:00", timeZone: "America/New_York" };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(nextDueDoses(input, { ...dst, limit: 2 })).toEqual([
        "2026-03-13T08:00:00-04:00", "2026-03-14T08:00:00-04:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...dst, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });

  it("retains the inherited frequency range without replacing its maximum-supply meaning", () => {
    const parsed = parseBatch("Take 1 tablet 1-2 times daily at 08:00 x7d then after 7 days increase to 2 tablets");
    expect(parsed.meta.canonical.clauses[1].schedule).toMatchObject({
      treatmentStartOffsetDays: 7, frequency: 1, frequencyMax: 2, period: 1, periodUnit: "d", timeOfDay: ["08:00:00"]
    });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(nextDueDoses(input, { ...options, from: "2027-01-08T00:00:00Z", limit: 2 })).toEqual([
        "2027-01-08T08:00:00+00:00", "2027-01-09T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 42, unit: "tab", quantityKind: "maximum" });
    }
  });

  it("preserves the already selected indexed-week adjustment", () => {
    const parsed = parseBatch("Take 1 tablet daily x7d then from week 2 increase to 2 tablets");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 21, unit: "tab" });
    }
  });
});


describe("selected negative action groups retain their dose objects", () => {
  it.each([
    { source: "Take 1 tablet BID; do not crush or chew 1 tablet", frequency: 2 },
    { source: "1 tablet; do not crush or chew 1 tablet", frequency: 0 },
    { source: "1 เม็ด; ห้ามบดหรือเคี้ยว 1 เม็ด", frequency: 0 },
    { source: "Take 1 tablet daily; do not crush 1 tablet or chew 1 tablet", frequency: 1 },
    { source: "1 tablet; do not crush or chew", frequency: 0 }
  ])("retains one medication with the complete warning: $source", ({ source, frequency }) => {
    const plan = createBoundaryPlan(source);
    expect(plan.relations.some(relation => relation.kind === "alternative")).toBe(false);
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.find(action => action.predicate.lemma === "crush")?.polarity).toBe(AdvicePolarity.Negate);
      expect(actions.find(action => action.predicate.lemma === "chew")?.polarity).toBe(AdvicePolarity.Negate);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).not.toContain("Choose one"); expect(th).not.toContain("เลือกอย่างใดอย่างหนึ่ง");
      expect(en).not.toContain("Suck or chew before swallowing");
      expect(course.instruction).toBe(source);
      const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
          byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };
      if (frequency) {
        const clocks = frequency === 2 ? ["08:00:00", "20:00:00"] : ["08:00:00"];
        expect(nextDueDoses(input, { ...options, limit: frequency * 2 })).toEqual(
          ["2027-01-01", "2027-01-02"].flatMap(day => clocks.map(clock => `${day}T${clock}+00:00`)));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: frequency * 2, unit: "tab" });
      } else {
        expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
          .toThrow(/frequency|timing|schedule/i);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps independently affirmative dosage choices selectable", () => {
    const source = "Take 1 tablet daily or chew 2 tablets daily", parsed = parseBatch(source);
    const choices = expectSelectedAlternativePair(parsed.items.map(item => item.fhir));
    expect(expectSelectedAlternativePair(toFhirR5Dosages(parsed.fhirNext))).toEqual(choices);
    const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members.map(member => member.method?.text)).toEqual(["Take", "Chew"]);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(members.map(member => ({ groupId: member.choice?.groupId, branchId: member.choice?.branchId }))).toEqual(choices.map(({ groupId, branchId }) => ({ groupId, branchId })));
      expect(() => nextDueDoses(input, { ...options, limit: 2 })).toThrow(/alternativeChoices/);
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toThrow(/alternativeChoices/);
      for (const [choice, totalUnits] of [[choices[0], 2], [choices[1], 4]] as const) {
        const selected = { ...options, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, { ...selected, limit: 2 })).toEqual([
          "2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits, unit: "tab" });
      }
      expect(input).toEqual(before);
    }
  });
});


describe("registered coordinated anatomical qualifier ownership", () => {
  const fixtures = [
    { source: "Apply 1 g to upper and lower eyelids BID", site: "upper and lower eyelids", high: 1 },
    { source: "Apply 1 g to upper and lower left eyelid BID", site: "upper and lower left eyelid", high: 1 },
    { source: "1 g upper and lower eyelids BID", site: "upper and lower eyelids", high: 1 },
    { source: "Apply 1-2 g to dry and irritated skin BID", site: "dry and irritated skin", high: 2 },
    { source: "Apply 1 g to dry and itchy skin BID", site: "dry and itchy skin", high: 1 },
    { source: "Apply 1 g to dry, irritated, and itchy skin BID", site: "dry, irritated, and itchy skin", high: 1 }
  ];
  it.each(fixtures)("keeps the complete registered qualifier constituent: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site?.text?.replace(/\s*,\s*/gu, ", ")).toBe(fixture.site);
      expect(rows[0].site?.coding).toBeUndefined();
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions.filter(action => ["open", "clean", "dry"].includes(action.predicate.lemma)) ?? [])
        .toHaveLength(0);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase().replace(/\s*,\s*/gu, ", ")).toContain(fixture.site);
      expect(th).not.toMatch(/จากนั้น(?:เปิด|ทำความสะอาด|ทำให้แห้ง)/u);
      const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] },
          byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
      expect(nextDueDoses(input, { ...options, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.high * 4, unit: "g" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps an exact configured qualifier nominal ahead of inherited head meaning", () => {
    const source = "Apply 1 g to dry and itchy skin BID";
    const parsed = parseBatch(source, { siteCodeMap: {
      "dry and itchy skin": { text: "dry and itchy skin",
        coding: { system: "urn:test:site", code: "selected", display: "Selected qualified skin" } }
    } });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].site?.coding)
        .toEqual([expect.objectContaining({ system: "urn:test:site", code: "selected" })]);
    }
  });

  it.each(["upper or lower eyelids", "dry and mysterious skin", "dry, red, and itchy skin"])(
    "does not prove an unregistered or disjunctive whole modifier constituent: %s", source => {
      const resolved = resolveBodySiteLexeme(source, undefined, { allowTerminalModifierInheritance: true });
      expect(resolved?.coding).toBeUndefined();
      expect(resolved?.definition).toBeUndefined();
    }
  );

  it("keeps a genuinely commanded Dry action separate from the medication site", () => {
    const parsed = parseBatch("Apply 1 g to skin BID; dry hands");
    const members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    const doses = members.filter(member => member.amounts?.length);
    expect(doses).toHaveLength(1);
    expect(doses[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(doses[0].target?.text).toBe("skin");
    const dry = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.predicate.lemma === "dry");
    expect(dry).toHaveLength(1);
    expect(dry[0].args).toEqual([expect.objectContaining({ role: "site", text: "hands" })]);
  });
});

describe("typed predicate before non-dose alternative", () => {
  it.each([" otherwise, call clinic", " otherwise: call clinic", " else, call clinic", "; otherwise, call clinic"])(
    "retains a selected measurement before advice: %s", tail => {
      const source = "Take 1 tablet at 08:00 daily for 2 days if pulse < 60" + tail;
      const guard = parseMedicationGuard(source);
      expect(guard?.condition).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
      expect(guard?.alternative).toBeDefined();
      expect(guard?.otherwiseHold).toBe(false);
      const parsed = parseBatch(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
        for (const pulse of [50, 80]) {
          const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { pulse }) };
          expect(nextDueDoses(input, { ...options, limit: 3 })).toEqual(pulse === 50 ? [
            "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
          ] : []);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: pulse === 50 ? 2 : 0, unit: "tab" });
        }
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("call clinic");
        expect(course.instruction).toBe(source);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );
  it.each(["มิฉะนั้น: งดยา", "มิฉะนั้น, หยุดยา", "มิฉะนั้น, งดยา", "มิฉะนั้น: หยุดยา"])("retains the registered Thai no-dose alternative: %s", tail => {
    const source = "รับประทาน 1 เม็ด เฉพาะเมื่อปวด " + tail;
    const guard = parseMedicationGuard(source);
    expect(guard?.condition).toBeDefined();
    expect(guard?.otherwiseHold).toBe(true);
    expect(guard?.otherwise).toBeDefined();
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toEqual(guard!.condition);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(members[0].choice).toBeUndefined();
      expect(members[0].syntax?.leftovers ?? []).toHaveLength(0);
      const type = tail.endsWith("หยุดยา") ? "stop" : "withhold-administration";
      const graph = members[0].syntax?.instructionGraph;
      const action = graph?.actions.findIndex(value => value.predicate.semanticClass === type) ?? -1;
      expect(action).toBeGreaterThanOrEqual(0);
      expect(graph?.relations?.some(value => value.kind === AdviceRelation.Unless && value.toActionIndex === action)).toBe(true);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
  it.each(["directed", "instructed"])("preserves an ordinary terminal condition adverb after %s", verb => {
    const source = "Take 1 tablet daily unless " + verb + " otherwise, call clinic";
    const guard = parseMedicationGuard(source);
    expect(guard?.text).toBe("unless " + verb + " otherwise");
    expect(guard?.alternative).toBeUndefined();
    expect(guard?.otherwiseHold).toBe(false);
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))])
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("unless " + verb + " otherwise");
  });
});


describe("measured cleansing and supplemental fluid ownership", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { source: "Clean wound with 15 mL saline then apply 1 g ointment BID", lemma: "clean", nominal: "saline", value: 1, unit: "g" },
    { source: "Clean wound with 15 mL water then apply 1 g ointment BID", lemma: "clean", nominal: "water", value: 1, unit: "g" },
    { source: "Wash wound with 15 mL water then apply 1 g ointment BID", lemma: "wash", nominal: "water", value: 1, unit: "g" },
    { source: "บ้วนปากด้วยน้ำ 15 มล. ก่อนพ่นยา 2 พัฟ วันละ 2 ครั้ง", lemma: "rinse_mouth", nominal: "water", value: 2, unit: "puff" },
    { source: "บ้วนปากด้วยน้ำ 15 มล ก่อนพ่นยา 2 พัฟ วันละ 2 ครั้ง", lemma: "rinse_mouth", nominal: "water", value: 2, unit: "puff" },
    { source: "บ้วนปากด้วยน้ำ 15 มล. หลังพ่นยา 2 พัฟ วันละ 2 ครั้ง", lemma: "rinse_mouth", nominal: "water", value: 2, unit: "puff" },
    { source: "Rinse mouth with water 15 mL. before inhaling 2 puffs BID", lemma: "rinse_mouth", nominal: "water", value: 2, unit: "puff" }
  ])("retains the preparation measure beside the actual medication: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    const selectedSite = projectCanonicalCourse(parsed.meta.canonical.course!).fhir[0].site?.text;
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)),
      ...(fixture.lemma === "rinse_mouth" ? [] : [JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))])]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: fixture.value, unit: fixture.unit });
      const preparation = member.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === fixture.lemma);
      expect(preparation?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Substance, normalized: fixture.nominal,
        quantity: { value: 15, unit: "mL" }, relation: AdviceRelation.With
      }));
      if (fixture.lemma !== "rinse_mouth") {
        expect(preparation?.args.find(arg => arg.role === AdviceArgumentRole.Site)?.text).toBe("wound");
        // The preparation explicitly targets the wound. The later Apply
        // may continue that treatment locus or leave its own site unstated.
        expect([undefined, "wound"]).toContain(selectedSite);
        expect(projectCanonicalCourse(course).fhir[0].site?.text).toBe(selectedSite);
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(/15/gu)).toHaveLength(1);
      }
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.value * 4, unit: fixture.unit });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["wound", "arm"])("retains the explicitly different or same treatment target %s", site => {
    const parsed = parseBatch("Clean wound with 15 mL saline then apply 1 g ointment to the " + site + " BID");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      const course = importCanonicalCourse(input);
      expect(projectCanonicalCourse(course).fhir[0].site?.text).toBe(site);
      const member = course.stages[0].administrations[0];
      const cleaning = member.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "clean");
      expect(cleaning?.args.find(arg => arg.role === AdviceArgumentRole.Site)?.text).toBe("wound");
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
    }
  });


  it.each(["รับประทาน 1 เม็ด วันละครั้ง ดื่มน้ำตาม 200 มล.", "รับประทาน 1 เม็ด วันละครั้ง ดื่มน้ำ 200 มล."])(
    "renders one selected fluid quantity in both languages: %s", source => {
      const parsed = parseBatch(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "drink")).toHaveLength(1);
        for (const locale of ["en", "th"]) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text.match(/200/gu)).toHaveLength(1);
          expect(text.match(/\bdrink\b|(?<!น้ำ)ดื่ม/giu)).toHaveLength(1);
        }
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
        expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );

  it("retains a measured medicine drink as its own administration", () => {
    const parsed = parseBatch("Drink 5 mL solution BID");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 20, unit: "mL" });
    }
  });
});

describe("independently timed measured fluid administration", () => {
  it.each([
    { source: "Drink 200 mL water at 10:00", total: 400 },
    { source: "Drink 200 mL water BID", total: 800 }
  ])("keeps a separately selected fluid dose and cadence: $source", fixture => {
    const parsed = parseBatch(fixture.source);
    const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0]?.quantity)
        .toMatchObject({ value: 200, unit: "mL" });
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.total, unit: "mL" });
      expect(nextDueDoses(input, { ...options, limit: 2 })).toHaveLength(2);
    }
  });
});

describe("measured fluid with independent medication timing", () => {
  it.each([
    "Take 1 tablet daily; drink 200 mL water at 10:00",
    "Take 1 tablet at 08:00 for 2 days then drink 200 mL water BID"
  ])("keeps an independently timed fluid administration after medication: %s", source => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(2);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 200, unit: "mL" });
      expect(rows[1].timing?.repeat).toBeDefined();
    }
  });
});


describe("punctuated selected regimen boundaries", () => {
  const start = "2027-01-01T00:00:00Z";
  const timing = { orderedAt: start, from: start, timeZone: "UTC", frequencyDefaults: {
    byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] }
  } };
  it.each([
    "Take 1 tablet daily x7d; after 7 days increase to 2 tablets",
    "Take 1 tablet daily x7d. After 7 days increase to 2 tablets",
    "Take 1 tablet daily x7d, after 7 days increase to 2 tablets",
    "Take 1 tablet daily x7d then after 7 days, increase to 2 tablets",
    "Take 1 tablet daily x7d; after 1 week, increase to 2 tablets",
    "รับประทาน 1 เม็ด วันละครั้ง 7 วัน; หลังจาก 7 วัน เพิ่มเป็น 2 เม็ด"
  ])("retains the whole fronted interval and selected adjustment: %s", source => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    expect(parsed.meta.canonical.clauses[1].schedule).toMatchObject({
      treatmentStartOffsetDays: 7, frequency: 1, period: 1, periodUnit: "d"
    });
    expect(parsed.meta.canonical.clauses[1].schedule?.administrationOffsetMinutes).toBeUndefined();
    expect(parsed.meta.canonical.clauses[1].schedule?.count).toBeUndefined();
    const expected = Array.from({ length: 14 }, (_, day) =>
      new Date(Date.parse(start) + day * 86400000 + 8 * 3600000).toISOString());
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages.map(stage => stage.administrations[0].amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(nextDueDoses(input, { ...timing, limit: 14 }).map(date => new Date(date).toISOString())).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 21, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toContain("minutes later each time");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "Take 1 tablet daily; or take 2 tablets daily",
    "Take 1 tablet daily. Or take 2 tablets daily",
    "Take 1 tablet daily; or 2 tablets daily",
    "Take 1 tablet daily; do not crush or chew 1 tablet; or take 2 tablets daily",
    "รับประทาน 1 เม็ด วันละครั้ง; หรือรับประทาน 2 เม็ด วันละครั้ง",
    "รับประทาน 1 เม็ด วันละครั้ง; ห้ามบดหรือเคี้ยว 1 เม็ด; หรือรับประทาน 2 เม็ด วันละครั้ง"
  ])("lets the explicit disjunction own its punctuated boundary: %s", source => {
    const plan = createBoundaryPlan(source), parsed = parseBatch(source), saved = JSON.stringify(parsed);
    const links = plan.selectedHpsgSign?.synsem.cont.utterance?.links ?? [];
    expect(links.filter(relation => relation.kind === "alternative")).toHaveLength(1);
    expect(links.some(relation => relation.kind === "independent")).toBe(false);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      const quantities = members.map(member => member.amounts?.[0]?.quantity);
      expect(quantities.map(quantity => ({ value: quantity?.value, unit: quantity?.unit }))).toEqual([
        { value: 1, unit: "tab" }, { value: 2, unit: "tab" }
      ]);
      const choices = members.map(member => member.choice);
      expect(choices.map(choice => ({ groupId: choice?.groupId, branchId: choice?.branchId }))).toEqual(
        plan.selectedHpsgSign?.synsem.cont.utterance?.members.map(member => ({
          groupId: member.choice?.groupId, branchId: member.choice?.branchId
        }))
      );
      expect(choices.map(choice => choice?.nested)).toEqual([undefined, undefined]);
      if (input !== parsed.meta.canonical.course) {
        for (const quantity of quantities) expect(quantity).toMatchObject({
          system: "http://standardterms.edqm.eu", code: "15054000"
        });
        for (const choice of choices) expect(choice).toMatchObject({ selectionBehavior: "exactly-one" });
      }
      expect(choices[0]?.groupId).toBeTruthy();
      expect(choices[1]?.groupId).toBe(choices[0]?.groupId);
      expect(choices[0]?.branchId).toBeTruthy();
      expect(choices[1]?.branchId).toBeTruthy();
      expect(choices[0]?.branchId).not.toBe(choices[1]?.branchId);
      expect(() => nextDueDoses(input, { ...timing, limit: 2 })).toThrow(/alternativeChoices/);
      expect(() => calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" })).toThrow(/alternativeChoices/);
      for (const [choice, total] of [[choices[0]!, 2], [choices[1]!, 4]] as const) {
        const selected = { ...timing, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, { ...selected, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: total, unit: "tab" });
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Choose one");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { source: "Take 1 tablet daily; take 2 tablets daily", days: 2, relation: "independent" },
    { source: "Take 1 tablet daily; and take 2 tablets daily", days: 2, relation: "coordination" },
    { source: "Take 1 tablet daily x2d; then take 2 tablets daily x2d", days: 4, relation: "sequence" }
  ])("retains independently selected conjunction and sequence: $source", ({ source, days, relation }) => {
    const parsed = parseBatch(source);
    expect(createBoundaryPlan(source).selectedHpsgSign?.synsem.cont.utterance?.links)
      .toContainEqual(expect.objectContaining({ kind: relation }));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: days, durationUnit: "d" })).toMatchObject({ totalUnits: 6, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toContain("Choose one");
    }
  });
});


describe("selected primary beside an unresolved relative secondary dose", () => {
  it("retains the second selected dose through fresh wire without assigning a minimum-delay date", () => {
    const source = "ทาน 2 เม็ด หลังจากนั้นทานอีก 1 เม็ดหลังครั้งแรกอย่างน้อย 1 สัปดาห์";
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.primaryAdministrationSpan).toEqual({ start: 0, end: 3 });
      const second = graph.actions.find(action => action.span.start === source.indexOf("ทานอีก"));
      expect(second?.predicate.lemma).toBe("take");
      expect(second?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" }
      }));
      expect(second?.args).toContainEqual(expect.objectContaining({ conceptId: "after-first-administration" }));
      expect(second?.sourceText).toBe("ทานอีก 1 เม็ดหลังครั้งแรกอย่างน้อย 1 สัปดาห์");
      expect(projectCanonicalCourse(course).fhir[0].timing?.repeat?.boundsDuration).toBeUndefined();
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 })).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("1 tablet");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("fronted and state guards with advice alternatives", () => {
  it.each([
    ...[" otherwise, call clinic", " otherwise: call clinic", " else, call clinic", " otherwise call clinic"].map(tail =>
      ({ source: "If pulse < 60, take 1 tablet at 08:00 daily for 2 days" + tail, name: "pulse", advice: "call clinic" })),
    ...["มิฉะนั้น: พบแพทย์", "มิฉะนั้น, พบแพทย์"].map(tail =>
      ({ source: "ถ้าชีพจร < 60, รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน " + tail, name: "ชีพจร", advice: "พบแพทย์" }))
  ])("keeps the fronted predicate with its sole administration: $source", fixture => {
    const guard = parseMedicationGuard(fixture.source);
    expect(guard?.condition).toMatchObject({ kind: "measurement", name: fixture.name, operation: "lt", value: 60 });
    expect(guard?.administrationStart).toBeDefined();
    expect(guard?.alternative).toBeDefined();
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: fixture.name, operation: "lt", value: 60 });
      for (const value of [50, 80]) {
        const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { [fixture.name]: value }) };
        expect(nextDueDoses(input, { ...options, limit: 3 })).toEqual(value === 50 ? [
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ] : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: value === 50 ? 2 : 0, unit: "tab" });
      }
      for (const locale of ["en", "th"]) {
        const followUp = fixture.advice === "พบแพทย์" ? (locale === "en" ? "consult a doctor" : "ปรึกษาแพทย์") : locale === "th" ? "ติดต่อคลินิก" : fixture.advice;
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase()).toContain(followUp);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["fasting", "symptoms persist", "pain persists"].flatMap(state =>
    [" otherwise, call clinic", " otherwise: call clinic"].map(tail => ({ state, tail }))))(
    "keeps an explicit state separate from its alternative: $state$tail", fixture => {
      const source = "Take 1 tablet at 08:00 daily for 2 days only if " + fixture.state + fixture.tail;
      const guard = parseMedicationGuard(source);
      expect(guard?.condition).toMatchObject({ kind: "state", name: fixture.state, expected: true });
      expect(guard?.alternative).toBeDefined();
      const parsed = parseBatch(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].predicate).toMatchObject({ kind: "state", name: fixture.state, expected: true });
        for (const active of [true, false]) {
          const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
            evaluateCondition: () => active };
          expect(nextDueDoses(input, { ...options, limit: 3 })).toEqual(active ? [
            "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
          ] : []);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: active ? 2 : 0, unit: "tab" });
        }
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        expect(en).toContain("call clinic");
        expect(en).not.toContain("then call clinic");
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );
});

describe("complete coordinated no-dose advice alternatives", () => {
  it.each([
    ...["มิฉะนั้น งดยา และพบแพทย์", "มิฉะนั้น: งดยา และพบแพทย์", "มิฉะนั้น, งดยา และพบแพทย์"].map(tail =>
      ({ source: "รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน เฉพาะเมื่อชีพจร < 60 " + tail,
        name: "ชีพจร", advice: { en: "consult a doctor", th: "ปรึกษาแพทย์" } })),
    ...["otherwise, hold and call clinic", "otherwise: hold and call clinic"].map(tail =>
      ({ source: "Take 1 tablet at 08:00 daily for 2 days if pulse < 60 " + tail,
        name: "pulse", advice: { en: "call clinic", th: "โทรติดต่อคลินิก" } }))
  ])("retains the complete coordinated advice after withholding: $source", fixture => {
    const guard = parseMedicationGuard(fixture.source);
    expect(guard?.otherwiseHold).toBe(true);
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: fixture.name, operation: "lt", value: 60 });
      expect(course.instruction).toBe(fixture.source);
      const graph = members[0].syntax?.instructionGraph;
      const actions = graph?.actions ?? [];
      expect(actions).toHaveLength(2);
      expect(actions[0].predicate.semanticClass).toBe("withhold-administration");
      expect(actions[1].predicate.lemma).toBe(fixture.name === "pulse" ? "call" : "consult");
      expect(actions.every(action => !action.polarity && !action.modality)).toBe(true);
      expect(graph?.relations).toEqual(expect.arrayContaining([0, 1].map(toActionIndex => expect.objectContaining({
        kind: "unless", toActionIndex, condition: expect.objectContaining({
          measurement: expect.objectContaining({ name: fixture.name, operation: "lt", value: 60 })
        })
      }))));
      for (const locale of ["en", "th"] as const)
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase()).toContain(fixture.advice[locale]);
      for (const value of [50, 80]) {
        const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { [fixture.name]: value }) };
        expect(nextDueDoses(input, { ...options, limit: 3 })).toEqual(value === 50 ? [
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ] : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: value === 50 ? 2 : 0, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
  it.each(["en", "th"] as const)("keeps eight independent measured conditions and their two no-dose alternatives in %s", locale => {
    const input = Array.from({ length: 8 }, (_, i) => {
      const clock = String(i + 3).padStart(2, "0") + ":00";
      const quantity = i + 1, pulse = 60 + i;
      return locale === "en"
        ? `Take ${quantity} ${quantity === 1 ? "tablet" : "tablets"} at ${clock} daily for 2 days if pulse < ${pulse} otherwise, hold and call clinic.`
        : `รับประทาน ${quantity} เม็ด เวลา ${clock} น. วันละ 1 ครั้ง นาน 2 วัน เฉพาะเมื่อชีพจร < ${pulse} มิฉะนั้น งดยา และพบแพทย์.`;
    }).join(" ");
    const parsed = parseBatch(input, { locale }), name = locale === "en" ? "pulse" : "ชีพจร";
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course)))]) {
      const course = importCanonicalCourse(view);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(8);
      for (let i = 0; i < members.length; i++) {
        const member = members[i], pulse = 60 + i;
        expect(member.amounts?.map(amount => amount.quantity?.value)).toEqual([i + 1]);
        expect(member.predicate).toMatchObject({ kind: "measurement", name, operation: "lt", value: pulse });
        const graph = member.syntax?.instructionGraph;
        expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(
          locale === "en" ? ["hold", "call"] : ["withhold-administration", "consult"]);
        expect(graph?.relations).toEqual(expect.arrayContaining([0, 1].map(toActionIndex => expect.objectContaining({
          kind: "unless", toActionIndex, condition: expect.objectContaining({
            measurement: expect.objectContaining({ name, operation: "lt", value: pulse })
          })
        }))));
      }
      for (const pulse of [50, 90]) {
        const opts = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
          timeZone: "UTC", limit: 20,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { [name]: pulse }) };
        const due: string[] = [];
        if (pulse === 50)
          for (const day of ["04", "05"])
            for (let i = 0; i < 8; i++)
              due.push(`2027-01-${day}T${String(i + 3).padStart(2, "0")}:00:00+00:00`);
        expect(nextDueDoses(view, opts)).toEqual(due);
        expect(calculateTotalUnits({ dosage: view, ...opts, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: pulse === 50 ? 72 : 0, unit: "tab" });
      }
    }
  });

});


describe("prepared medication cadence after a complete medium", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { source: "Dissolve 1 tablet in water BID", frequency: 2, unit: "tab" },
    { source: "Dissolve 1 tablet in water daily", frequency: 1, unit: "tab" },
    { source: "Dissolve 1 tablet in water twice daily", frequency: 2, unit: "tab" },
    { source: "Dissolve 1 tablet in 100 mL water BID", frequency: 2, unit: "tab" },
    { source: "Dissolve 1 tablet in warm water BID", frequency: 2, unit: "tab" },
    { source: "Dissolve 1 tablet in a small amount of warm water BID", frequency: 2, unit: "tab" },
    { source: "Dissolve 1 tablet in 100 mL saline BID", frequency: 2, unit: "tab" },
    { source: "Dissolve 1 tablet with water BID", frequency: 2, unit: "tab" },
    { source: "ละลาย 1 เม็ดในน้ำ วันละ 2 ครั้ง", frequency: 2, unit: "tab" },
    { source: "Dissolve 1 tablet in water and drink immediately BID", frequency: 2, unit: "tab", drink: true },
    { source: "Dissolve 1 tablet in water then drink immediately BID", frequency: 2, unit: "tab", drink: true },
    { source: "Dissolve 1 tablet in water and drink BID", frequency: 2, unit: "tab", drink: true }
  ])("keeps cadence and one prepared administration: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: fixture.unit });
      expect(row.timing?.repeat).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      expect(row.timing?.repeat?.when ?? []).not.toContain(EventTiming.Immediate);
      const preparation = course.stages[0].administrations[0].syntax?.instructionGraph?.actions
        .find(action => action.predicate.semanticClass === "prepare");
      expect(preparation).toBeDefined();
      const medium = preparation!.args.find(arg =>
        arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material);
      expect(medium).toBeDefined();
      expect(medium?.text).not.toMatch(/bid|daily|วันละ|drink/iu);
      if (fixture.source.includes("100 mL")) expect(medium?.quantity).toMatchObject({ value: 100, unit: "mL" });
      const expected = fixture.frequency === 2 ? [
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ] : ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
      expect(nextDueDoses(input, { ...timing, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.frequency * 2, unit: fixture.unit });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain(fixture.frequency === 2 ? "twice daily" : "once daily");
      if (fixture.drink) {
        expect(en.match(/\bdrink\b/giu)).toHaveLength(1);
        if (fixture.source.includes("immediately")) expect(en.toLowerCase()).toContain("immediately");
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains a scheduled mixing Theme without inventing a medication dose", () => {
    const parsed = parseBatch("Mix 1 packet in water daily");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts).toBeUndefined();
      expect(projectCanonicalCourse(course).fhir[0].timing?.repeat)
        .toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const mix = member.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "mix");
      expect(mix?.args.find(arg => arg.role === AdviceArgumentRole.Theme)?.quantity)
        .toMatchObject({ value: 1, unit: "packet" });
      expect(mix?.args.find(arg => arg.role === AdviceArgumentRole.Substance)?.text).toBe("water");
    }
  });

  it.each(["Take 1 tablet immediately BID", "Drink 5 mL solution immediately BID"])(
    "keeps a primary immediate administration: %s", source => {
      const parsed = parseBatch(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        expect(nextDueDoses(input, { ...timing, limit: 1 })).toEqual(["2027-01-01T00:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: source.startsWith("Drink") ? 25 : 5 });
      }
    }
  );
});


describe("unresolved prohibited groups retain their source scope", () => {
  const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { warning: "do not break or chew 1 tablet", unit: "tablet", canonicalUnit: "tab" },
    { warning: "do not break or chew", unit: "tablet", canonicalUnit: "tab" },
    { warning: "do not crush nor chew 1 tablet", unit: "tablet", canonicalUnit: "tab" },
    { warning: "do not crush nor chew", unit: "tablet", canonicalUnit: "tab" },
    { warning: "do not open nor chew 1 capsule", unit: "capsule", canonicalUnit: "cap" },
    { warning: "must not break or chew 1 tablet if dizzy", unit: "tablet", canonicalUnit: "tab" }
  ])("keeps the unsupported head/link opaque without an affirmative daughter: $warning", ({ warning, unit, canonicalUnit }) => {
    const source = "Take 1 " + unit + " BID; " + warning + "; wash hands";
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    expect(createBoundaryPlan(source).relations.some(relation => relation.kind === "alternative")).toBe(false);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: canonicalUnit });
      expect(members[0].asNeeded).toBeUndefined();
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.opaqueSpans?.map(span => span.text)).toContain(warning);
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["wash"]);
      expect(graph.actions[0].polarity).not.toBe(AdvicePolarity.Negate);
      const rows = projectCanonicalCourse(course).fhir[0].additionalInstruction ?? [];
      const opaque = rows.filter(row => row.text?.replace(/[.!?]+$/u, "").toLowerCase() === warning);
      expect(opaque).toHaveLength(1); expect(opaque[0].coding?.length ?? 0).toBe(0);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview.toLowerCase().split(warning)).toHaveLength(2);
        expect(preview).not.toContain("Chew the medication");
        expect(preview).not.toContain("Suck or chew before swallowing");
      }
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: canonicalUnit });
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps an explicitly independent subsequent administration outside the unknown prohibition", () => {
    const source = "Take 1 tablet BID; do not break or chew 1 tablet. Take 2 tablets at 12:00 daily";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations).map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 8, unit: "tab" });
    }
  });

  it.each([
    { source: "Do not crush nor chew 1 tablet. Take 2 tablets at 12:00 daily", amounts: [2],
      due: ["2027-01-01T12:00:00+00:00", "2027-01-02T12:00:00+00:00"], total: 4,
      warning: "Do not crush nor chew 1 tablet" },
    { source: "Take 1 tablet BID; do not open nor chew; take 2 tablets at 12:00 daily", amounts: [1, 2],
      due: ["2027-01-01T08:00:00+00:00", "2027-01-01T12:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T12:00:00+00:00", "2027-01-02T20:00:00+00:00"],
      total: 8, warning: "do not open nor chew" }
  ])("retains the authored negative-only coordination beside independent doses: $source",
    ({ source, amounts, due, total, warning }) => {
      const parsed = parseBatch(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input);
        expect(course.instruction).toBe(source);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members.flatMap(member => member.amounts ?? []).map(amount => amount.quantity?.value)).toEqual(amounts);
        const graphs = members.map(member => member.syntax?.instructionGraph);
        expect(graphs.flatMap(graph => graph?.opaqueSpans ?? []).map(span => span.text)).toContain(warning);
        expect(graphs.flatMap(graph => graph?.actions ?? []).some(action =>
          ["crush", "chew", "open"].includes(action.predicate.lemma) && action.polarity !== AdvicePolarity.Negate)).toBe(false);
        expect(nextDueDoses(input, { ...timing, limit: due.length })).toEqual(due);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: total, unit: "tab" });
      }
    });

  it("uses caller-registered head meaning instead of an opaque fallback", () => {
    const source = "Take 1 tablet BID; do not break or chew 1 tablet";
    const options: ParseOptions = { instructionActionMap: { break: {
      code: "clinic-break", semanticClass: "manipulate", display: "Break", aliases: ["break"], procedural: true
    } } };
    const parsed = parseBatch(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.opaqueSpans ?? []).toHaveLength(0);
      expect(graph.actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
        ["clinic-break", AdvicePolarity.Negate], ["chew", AdvicePolarity.Negate]
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });
});


describe("guarded withholding with coordinated follow-up", () => {
  it.each([
    ...[
      "หากชีพจร < 60 งดยาและพบแพทย์",
      "หากชีพจร < 60, งดยา และพบแพทย์",
      "ถ้าชีพจร < 60 งดยาและพบแพทย์",
      "หากชีพจร < 60 งดยา"
    ].map(tail => ({ source: "รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน. " + tail,
      name: "ชีพจร", follow: tail.includes("พบแพทย์") ? "พบแพทย์" : undefined })),
    ...[
      "If pulse < 60, hold dose and call clinic.",
      "If pulse < 60 hold dose and call clinic.",
      "If pulse < 60, hold and call clinic.",
      "If pulse < 60, hold medication.",
      "If pulse < 60, withhold medication and notify clinic."
    ].map(tail => ({ source: "Take 1 tablet at 08:00 daily for 2 days. " + tail,
      name: "pulse", follow: tail.includes("call clinic") ? "call clinic"
        : tail.includes("notify clinic") ? "notify clinic" : undefined }))
  ])("keeps the medication target separate from complete follow-up advice: $source", fixture => {
    const parsed = parseBatch(fixture.source), saved = JSON.stringify(parsed);
    const native = parsed.meta.canonical.course!;
    const nativePreview = new Map(["en", "th"].map(locale => [locale,
      formatSig(native, "long", { locale, realizationMode: "normalized" })]));
    for (const input of [native, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toMatchObject({ kind: "not",
        condition: { kind: "measurement", name: fixture.name, operation: "lt", value: 60 } });
      for (const value of [50, 80]) {
        const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { [fixture.name]: value }) };
        expect(nextDueDoses(input, { ...options, limit: 3 })).toEqual(value === 80 ? [
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ] : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: value === 80 ? 2 : 0, unit: "tab" });
      }
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview).toBe(nativePreview.get(locale));
        expect(preview).not.toMatch(/;\s*(?:and|และ)\s*;/u);
        if (fixture.follow) {
          const followUp = fixture.follow === "พบแพทย์" ? (locale === "en" ? "consult a doctor" : "ปรึกษาแพทย์") : locale === "th" ? (fixture.follow === "notify clinic" ? "แจ้งคลินิก" : "ติดต่อคลินิก") : fixture.follow;
          expect(preview.toLowerCase().split(followUp)).toHaveLength(2);
        }
        if (locale === "th") expect(preview).not.toContain("กลั้น");
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["your breath", "the bottle", "the inhaler", "the syringe"])(
    "keeps the physical hold sense and does not withhold the dose: %s", target => {
      const source = "Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, hold " + target + " and call clinic.";
      const parsed = parseBatch(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1); expect(members[0].predicate).toBeUndefined();
        const hold = members[0].syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "hold");
        expect(hold?.predicate.semanticClass).toBe("retain");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("call clinic");
        const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { pulse: 50 }) };
        expect(nextDueDoses(input, { ...options, limit: 3 })).toHaveLength(2);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  );
});


describe("fronted constituents retain their administration boundaries", () => {
  const start = "2027-01-01T00:00:00Z";
  const timing = { orderedAt: start, from: start, timeZone: "UTC", frequencyDefaults: {
    byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
  } };
  const twoDays = ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];

  it.each([
    "Take 1 tablet daily; or if pain is severe, take 2 tablets daily",
    "Take 1 tablet daily. Or if pain is severe, take 2 tablets daily",
    "Take 1 tablet daily or if pain is severe, take 2 tablets daily",
    "รับประทาน 1 เม็ด วันละครั้ง; หรือหากปวดมาก รับประทาน 2 เม็ด วันละครั้ง"
  ])("keeps a fronted reason on the selected alternative daughter: %s", source => {
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    const utterance = createBoundaryPlan(source).selectedHpsgSign?.synsem.cont.utterance;
    expect(utterance?.links).toMatchObject([{ kind: "alternative", from: 0, to: 1 }]);
    expect(utterance?.members.map(member => member.synsem.head.dose?.value)).toEqual([1, 2]);
    expect(utterance?.members.map(member => Boolean(member.synsem.valence.prn?.enabled))).toEqual([false, true]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].asNeeded).not.toBe(true);
      expect(members[1].asNeeded).toBe(true);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(() => nextDueDoses(input, { ...timing, limit: 2 })).toThrow(/alternativeChoices/u);
      expect(() => calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" })).toThrow(/alternativeChoices/u);
      const [standing, conditional] = members.map(member => member.choice!);
      expect(standing.groupId).toBeTruthy();
      expect(conditional.groupId).toBe(standing.groupId);
      expect(standing.branchId).toBeTruthy();
      expect(conditional.branchId).toBeTruthy();
      expect(conditional.branchId).not.toBe(standing.branchId);
      expect(members.map(member => member.choice?.nested)).toEqual([undefined, undefined]);
      expect(members.map(member => [member.choice?.groupId, member.choice?.branchId]))
        .toEqual(utterance?.members.map(member => [member.choice?.groupId, member.choice?.branchId]));
      // An obsolete address must never select a branch or sum the alternatives.
      for (const branch of ["branch-1", "branch-2"]) {
        const options = { ...timing, alternativeChoices: { "choice-1": branch } };
        expect(() => nextDueDoses(input, { ...options, limit: 2 })).toThrow(/alternativeChoices/u);
        expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toThrow(/alternativeChoices/u);
      }
      for (const [choice, total, kind] of [[standing, 2, "scheduled"], [conditional, 4, "maximum"]] as const) {
        const options = { ...timing, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual(twoDays);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: total, unit: "tab", quantityKind: kind });
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Choose one");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "If fasting, take 1 tablet at 08:00 daily for 2 days otherwise, call clinic", prn: true },
    { source: "If fasting, take 1 tablet at 08:00 daily for 2 days otherwise: call clinic", prn: true },
    { source: "If pain persists, take 1 tablet at 08:00 daily for 2 days otherwise, call clinic", prn: true },
    { source: "ถ้าปวด, รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน มิฉะนั้น, พบแพทย์", prn: true },
    { source: "If fasting, take 1 tablet at 08:00 daily for 2 days; otherwise, call clinic", prn: true },
    { source: "Only if fasting, take 1 tablet at 08:00 daily for 2 days otherwise, call clinic", prn: false }
  ])("keeps a fronted adjunct and later procedural alternative in one medication: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    const previews: Array<{ en: string; th: string }> = [];
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].asNeeded === true).toBe(fixture.prn);
      expect(Boolean(members[0].predicate)).toBe(!fixture.prn);
      for (const allowed of [true, false]) {
        const options = { ...timing, evaluateCondition: () => allowed };
        expect(nextDueDoses(input, { ...options, limit: 4 })).toEqual(allowed || fixture.prn ? twoDays : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: allowed || fixture.prn ? 2 : 0, unit: "tab" });
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).not.toContain("Use the medication");
      expect(en).not.toContain("Choose one");
      previews.push({ en, th });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(previews[1]).toEqual(previews[0]); expect(previews[2]).toEqual(previews[0]);
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "รับประทาน 1 เม็ด วันละครั้ง 7 วัน หลัง 7 วัน รับประทาน 2 เม็ด วันละครั้ง 7 วัน", frequency: 1, days: 7 },
    { source: "รับประทาน 1 เม็ด วันละครั้ง 7 วัน หลังจาก 7 วัน รับประทาน 2 เม็ด วันละครั้ง 7 วัน", frequency: 1, days: 7 },
    { source: "Take 1 tablet daily for 7 days; after 7 days, 2 tablets daily for 7 days", frequency: 1, days: 7 },
    { source: "Take 1 tablet daily for 7 days; after 7 days, take 2 tablets daily for 7 days", frequency: 1, days: 7 },
    { source: "Take 1 tablet daily for 7 days, after 7 days take 2 tablets daily for 7 days", frequency: 1, days: 7 },
    { source: "Take 1 tablet daily for 7 days. After 1 week, take 2 tablets BID for 7 days", frequency: 2, days: 7 },
    { source: "รับประทาน 1 เม็ด วันละครั้ง 7 วัน; หลัง 7 วัน, รับประทาน 2 เม็ด วันละครั้ง 7 วัน", frequency: 1, days: 7 },
    { source: "Take 1 tablet daily for 7 days; after 7 days, take 2 tablets daily for 3 doses", frequency: 1, days: 3 }
  ])("keeps the explicitly repeated successor cadence after its fronted civil interval: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    expect(parsed.meta.canonical.clauses[1].schedule).toMatchObject({
      treatmentStartOffsetDays: 7, frequency: fixture.frequency, period: 1, periodUnit: "d"
    });
    expect(parsed.meta.canonical.clauses[1].schedule?.administrationOffsetMinutes).toBeUndefined();
    const expected = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(start) + (i * 24 + 8) * 3600000).toISOString())
      .concat(Array.from({ length: fixture.days }, (_, i) => (fixture.frequency === 2 ? [8, 20] : [8])
        .map(hour => new Date(Date.parse(start) + ((i + 7) * 24 + hour) * 3600000).toISOString())).flat());
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages.map(stage => stage.administrations[0].amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(nextDueDoses(input, { ...timing, limit: 30 }).map(date => new Date(date).toISOString())).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7 + fixture.frequency * fixture.days * 2, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toContain("minutes later each time");
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("prepared dose temporal ownership", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["09:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["09:00"], "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    ["Dissolve 1 tablet in water before meals BID", EventTiming["Before Meal"]],
    ["Dissolve 1 tablet in water after meals BID", EventTiming["After Meal"]],
    ["ละลาย 1 เม็ดในน้ำก่อนอาหาร วันละ 2 ครั้ง", EventTiming["Before Meal"]],
    ["ละลาย 1 เม็ดในน้ำหลังอาหาร วันละ 2 ครั้ง", EventTiming["After Meal"]]
  ])("retains the medication's whole meal relation: %s", (source, event) => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", when: [event] });
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(event === EventTiming["Before Meal"] ? "before food" : "after food");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { source: "Dissolve 1 tablet in water at 8 am daily", clocks: ["08:00:00"], hours: ["08:00"] },
    { source: "Dissolve 1 tablet in water at 8 am and 8 pm daily", clocks: ["08:00:00", "20:00:00"], hours: ["08:00", "20:00"] },
    { source: "ละลาย 1 เม็ดในน้ำ เวลา 08:00 น. วันละ 1 ครั้ง", clocks: ["08:00:00"], hours: ["08:00"] }
  ])("retains the selected clock rather than a frequency default: $source", fixture => {
    const parsed = parseBatch(fixture.source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.timing?.repeat?.timeOfDay).toEqual(fixture.clocks);
      const expected = ["2027-01-01", "2027-01-02"].flatMap(day => fixture.hours.map(hour => day + "T" + hour + ":00+00:00"));
      expect(nextDueDoses(input, { ...timing, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.hours.length * 2, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains an explicit course duration without inventing its absent cadence", () => {
    const parsed = parseBatch("Dissolve 1 tablet in water for 5 days");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 5, code: "d" });
      expect(row.timing?.repeat?.frequency).toBeUndefined();
      expect(() => calculateTotalUnits({ dosage: input, ...timing, durationValue: 5, durationUnit: FhirPeriodUnit.Day })).toThrow();
    }
  });

  it.each([
    "Dissolve 1 tablet in water and drink immediately BID",
    "Dissolve 1 tablet in water and swallow immediately BID",
    "Dissolve 1 tablet in water. Drink immediately BID",
    "Dissolve 1 tablet in water; drink immediately BID",
    "Dissolve 1 tablet in water BID. Drink immediately.",
    "Dissolve 1 tablet in water BID; drink immediately",
    "Dissolve 1 tablet in water, stir well, and drink immediately BID",
    "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที วันละ 2 ครั้ง",
    "ละลาย 1 เม็ดในน้ำ ดื่มทันที วันละ 2 ครั้ง",
    "ละลาย 1 เม็ดในน้ำ วันละ 2 ครั้ง แล้วดื่มทันที",
    "ละลาย 1 เม็ดในน้ำ วันละ 2 ครั้ง ดื่มทันที",
    "ละลาย 1 เม็ดในน้ำ 100 มล. แล้วดื่มทันที วันละ 2 ครั้ง"
  ])("keeps Immediate on the prepared use, without an extra STAT dose: %s", source => {
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat?.when ?? []).not.toContain(EventTiming.Immediate);
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/\bimmediately\b/giu) ?? []).toHaveLength(1);
      expect(th.match(/ทันที/gu) ?? []).toHaveLength(1);
      expect(en).not.toContain("ทันที");
      expect(th.toLowerCase()).not.toContain("immediately");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  // Explicit use selects the measured preparation; its independently measured
  // vehicle remains local. Standalone preparations keep their existing scope.
  it.each([
    { source: "Mix 1 packet in water and drink immediately BID", value: 1, unit: "packet", vehicle: undefined },
    { source: "ผสม 1 ซองในน้ำ แล้วดื่มทันที วันละ 2 ครั้ง", value: 1, unit: "sachet", vehicle: undefined },
    { source: "Dilute 5 mL in 100 mL water and drink immediately BID", value: 5, unit: "mL", vehicle: 100 }
  ])("selects the preparation amount apart from its vehicle and local Immediate: $source", ({ source, value, unit, vehicle }) => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      const row = rows[0], member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value, unit });
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value, unit });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(row.timing?.repeat?.when ?? []).not.toContain(EventTiming.Immediate);
      const graph = member.syntax!.instructionGraph!, owner = graph.primaryOwnership!.dose!;
      expect(graph.actions[owner.actionIndex].args[owner.argumentIndex].quantity).toMatchObject({ value, unit });
      if (vehicle !== undefined) expect(graph.actions[owner.actionIndex].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Destination, relation: "in", conceptId: "water", quantity: { value: vehicle, unit: "mL" }
      }));
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: value * 4, unit });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("immediately");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "Dissolve 1 tablet in water and drink 5 mL solution immediately BID",
    "Dissolve 1 tablet in water then wash hands then drink immediately BID",
    "Dissolve 1 tablet in water daily for 2 days, then take 1 tablet immediately BID"
  ])("keeps an independent or quantified use on its existing Immediate path: %s", source => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows.some(row => row.timing?.repeat?.when?.includes(EventTiming.Immediate))).toBe(true);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps the prepared amount and a later measured consumer amount on their own actions", () => {
    const source = "Dissolve 2 tablets in water and drink 5 mL of the solution immediately twice daily";
    const parsed = parseBatch(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), row = course.stages[0].administrations[0];
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, anchors: [EventTiming.Immediate] });
      const actions = row.syntax?.instructionGraph?.actions;
      expect(actions?.map(action => [action.predicate.lemma,
        action.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity]))
        .toEqual([["dissolve", { value: 2, unit: "tab" }], ["drink", { value: 5, unit: "mL" }]]);
      expect(nextDueDoses(input, { ...timing, limit: 1 })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 25, unit: "mL" });
      expect(course.instruction).toBe(source);
    }
  });

  it("preserves a complete selected provider nominal over its contained Time token", () => {
    const frame = parseInstructionActions("Drink solution immediately", 0, { instructionConceptMap: {
      "solution immediately": { code: "selected-solution", role: AdviceArgumentRole.Substance,
        display: "Selected solution", coding: { system: "https://example.test/material", code: "SI" } }
    } })[0];
    expect(frame.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance,
      text: "solution immediately", conceptId: "selected-solution",
      coding: expect.objectContaining({ system: "https://example.test/material", code: "SI" }) }));
    expect(frame.args.some(arg => arg.role === AdviceArgumentRole.Time)).toBe(false);
  });

  it("keeps a separately timed preparation distinct from its independently timed use", () => {
    const parsed = parseBatch("Dissolve 1 tablet in water at 8 am then drink at 9 am daily");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat?.timeOfDay).toEqual(["09:00:00"]);
      const preparation = course.stages[0].administrations[0].syntax?.instructionGraph?.actions
        .find(frame => frame.predicate.lemma === "dissolve");
      expect(preparation?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, normalized: "08:00:00"
      }));
    }
  });

  it.each(["Take 1 tablet immediately BID", "Drink 5 mL solution immediately BID"])(
    "retains a true primary Immediate exactly once: %s", source => {
      const parsed = parseBatch(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        expect(nextDueDoses(input, { ...timing, limit: 1 })).toEqual(["2027-01-01T00:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: source.startsWith("Drink") ? 25 : 5 });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en.match(/\bimmediately\b/giu) ?? []).toHaveLength(1);
        expect(th.match(/ทันที/gu) ?? []).toHaveLength(1);
        expect(th.toLowerCase()).not.toContain("immediately");
      }
    });
});


describe("selected withholding sense follows complete medication target proof", () => {
  it.each([
    "Inhale 2 puffs BID; hold for 10 seconds.",
    "สูดพ่น 2 กด วันละ 2 ครั้ง กลั้น 10 วินาที",
    "Swish 15 mL and hold for 30 seconds then spit BID.",
    "Inhale 2 puffs BID. Hold for 10 seconds, then exhale.",
    "Instill 1 drop OD BID; close eyes and hold for 1 minute.",
    "Inhale 2 puffs BID; hold your breath for 10 seconds.",
    "สูดพ่น 2 กด วันละ 2 ครั้ง กลั้นหายใจ 10 วินาที"
  ])("keeps an unguarded physical duration action: %s", source => {
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const holds = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.predicate.lemma === "hold");
      expect(holds.length).toBeGreaterThan(0);
      expect(holds.every(action => action.predicate.semanticClass === "retain")).toBe(true);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("งดการให้ยา");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "Take 1 tablet at 08:00 and 20:00 daily for 2 days. If pulse < 60, hold 20:00 and call clinic.", held: 2, normal: 4 },
    { source: "Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, hold 1 tablet and call clinic.", held: 0, normal: 2 },
    { source: "Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, hold and call clinic.", held: 0, normal: 2 },
    { source: "Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, hold medication and call clinic.", held: 0, normal: 2 }
  ])("carries the selected conditional target into clinical wording: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const hold = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .find(action => action.predicate.lemma === "hold");
      expect(hold?.predicate.semanticClass).toBe("withhold-administration");
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain("เว้นแต่");
      expect(thai).not.toContain("กลั้น");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("call clinic");
      for (const [pulse, count] of [[50, fixture.held], [70, fixture.normal]]) {
        const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(condition, { pulse }) };
        const due = nextDueDoses(input, { ...timing, limit: 8 });
        expect(due).toHaveLength(count);
        if (pulse === 50 && count) expect(due.every(date => date.includes("T08:00:00"))).toBe(true);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: count, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { target: "20:00", total: 13, monday: ["2027-01-04T08:00:00+00:00"] },
    { target: "1 tablet", total: 12, monday: [] }
  ])("carries a selected calendar target into clinical wording: $target", fixture => {
    const source = "Take 1 tablet at 08:00 and 20:00 daily for 7 days. Hold " + fixture.target + " on Monday.";
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const hold = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .find(action => action.predicate.lemma === "hold");
      expect(hold?.predicate.semanticClass).toBe("withhold-administration");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("งดการให้ยา");
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" };
      const due = nextDueDoses(input, { ...timing, limit: 20 });
      expect(due).toHaveLength(fixture.total);
      expect(due.filter(date => date.startsWith("2027-01-04"))).toEqual(fixture.monday);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.total, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("selected exact amount before the first-dose anchor", () => {
  it.each([
    "Take 2 tablets once, then take 1 tablet 7 days after the first dose.",
    "Take 2 tablets once. Take another 1 tablet 7 days after the first dose."
  ])("keeps one relative follow-up with no fabricated course for %s", (source) => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 2, unit: "tab" });
      expect(rows[0].timing?.repeat?.boundsDuration).toBeUndefined();
      const second = course.stages[0].administrations[0].syntax?.instructionGraph?.actions
        .find((action) => action.sourceText.includes("7 days after the first dose"));
      expect(second?.args).toEqual([
        expect.objectContaining({
          role: AdviceArgumentRole.Time, conceptId: "after-first-administration",
          text: "7 days after the first dose", quantity: { value: 7, unit: "d" }
        }),
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } })
      ]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/1 tablet 7 days after the first (?:dose|administration)/u);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("หลังครั้งแรก 7 วัน");
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 }))
        .toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps an explicitly authored course duration with a meal anchor", () => {
    const parsed = parseBatch("Take 1 tablet daily for 7 days after breakfast");
    expect(parsed.fhir[0]?.timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
    expect(parsed.fhir[0]?.timing?.repeat?.when).toContain("PCM");
  });

  it("retains the understood lower bound without executing it as an exact follow-up date", () => {
    const source = "Take 2 tablets once. Take another 1 tablet at least 1 week after the first dose.";
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    expect(parsed.input).toBe(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      const followUp = members[0].syntax?.instructionGraph?.actions.find(action =>
        action.args.some(arg => arg.conceptId === "after-first-administration"));
      expect(followUp?.args).toContainEqual(expect.objectContaining({
        role: "amount", quantity: { value: 1, unit: "tab" }
      }));
      expect(followUp?.args).toContainEqual(expect.objectContaining({
        role: "time", conceptId: "after-first-administration", quantity: { value: 1, unit: "wk", comparator: ">=" }
      }));
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(nextDueDoses(input, { ...query, from: "2027-01-08T00:00:00Z" })).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("at least 1 week");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("retained connector provenance follows source placement", () => {
  it.each([
    "Take 1 tablet daily for 2 days then take 2 tablets daily. If pulse < 60, hold and call clinic.",
    "Take 1 tablet daily for 2 days then take 2 tablets daily; swallow whole and drink water.",
    "รับประทาน 1 เม็ด วันละครั้ง 2 วัน แล้วรับประทาน 2 เม็ด วันละครั้ง หากชีพจร < 60 งดยาและพบแพทย์"
  ])("retains exact authored connector coordinates in a later clause: %s", async source => {
    for (const parsed of [parseBatch(source), await parseBatchAsync(source)]) {
      const before = JSON.stringify(parsed);
      const clauses = parsed.meta.canonical.clauses.filter(clause => clause.raw.start > 0);
      const connectors = clauses.flatMap(clause => clause.instructionGraph?.connectorSpans ?? []);
      expect(connectors.length).toBeGreaterThan(0);
      for (const span of connectors) expect(source.slice(span.start, span.end)).toBe(span.text);
      expect(JSON.stringify(parsed)).toBe(before);
    }
  });
});

describe("negated medication withholding and independent follow-up", () => {
  it.each([
    ...["do not take", "do not take dose", "do not take medication", "do not take 1 tablet",
      "do not administer", "do not administer dose"].map(head => ({
        source: `Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, ${head} and call clinic.`, name: "pulse", call: true })),
    ...["ห้ามรับประทาน", "ห้ามรับประทานยา", "ห้ามกินยา", "ห้ามรับประทาน "].map(head => ({
      source: `รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน. หากชีพจร < 60 ${head}และพบแพทย์`, name: "ชีพจร", call: false }))
  ])("preserves the selected withholding condition and affirmative follow-up: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    const previews: Array<{ en: string; th: string }> = [];
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].predicate).toMatchObject({ kind: "not",
        condition: { kind: "measurement", name: fixture.name, operation: "lt", value: 60 } });
      const graph = members[0].syntax!.instructionGraph!;
      if (fixture.call) {
        const call = graph.actions.find(action => action.predicate.lemma === "call");
        expect(call).toBeDefined(); expect(call?.polarity).not.toBe(AdvicePolarity.Negate);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).not.toMatch(/do not call clinic/iu); expect(th).not.toContain("ห้ามติดต่อclinic");
      if (!fixture.call) {
        expect(en.split("consult a doctor")).toHaveLength(2); expect(en).not.toContain("do not consult a doctor");
        expect(th.split("ปรึกษาแพทย์")).toHaveLength(2); expect(th).not.toContain("ห้ามปรึกษาแพทย์");
      }
      previews.push({ en, th });
      for (const value of [50, 80]) {
        const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { [fixture.name]: value }) };
        expect(nextDueDoses(input, { ...timing, limit: 3 })).toEqual(value === 80
          ? ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"] : []);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: value === 80 ? 2 : 0, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(previews[1]).toEqual(previews[0]); expect(previews[2]).toEqual(previews[0]);
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("fronted timing with an independently retained procedural alternative", () => {
  it.each([
    { source: "Before breakfast, take 1 tablet at 08:00 daily for 2 days otherwise, call clinic", anchor: "ACM", clock: true, advice: "call clinic" },
    { source: "In the morning, take 1 tablet daily for 2 days otherwise, call clinic", anchor: "MORN", advice: "call clinic" },
    { source: "After meals, take 1 tablet daily for 2 days otherwise, call clinic", anchor: "PC", advice: "call clinic" },
    { source: "ก่อนอาหารเช้า, รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน มิฉะนั้น, พบแพทย์", anchor: "ACM", clock: true, advice: "พบแพทย์" },
    { source: "Before breakfast, take 1 tablet at 08:00 daily for 2 days; otherwise, call clinic", anchor: "ACM", clock: true, advice: "call clinic" },
    { source: "Before breakfast, take 1 tablet at 08:00 daily for 2 days", anchor: "ACM", clock: true }
  ])("keeps one complete administration and its authored timing: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    let expectedEn: string | undefined, expectedTh: string | undefined, expectedDue: string[] | undefined;
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d",
        anchors: [fixture.anchor], courseLength: { value: 2 } });
      expect(members[0].choice).toBeUndefined(); expect(members[0].predicate).toBeUndefined();
      const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      const due = nextDueDoses(input, { ...timing, limit: 4 });
      expect(due.map(date => date.slice(0, 10))).toEqual(["2027-01-01", "2027-01-02"]);
      if (fixture.clock) expect(due).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 4, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.advice) {
        expect(en.toLocaleLowerCase("en").split(fixture.advice === "พบแพทย์" ? "consult a doctor" : fixture.advice)).toHaveLength(2);
        expect(th.split(fixture.advice === "พบแพทย์" ? "ปรึกษาแพทย์" : "ติดต่อคลินิก")).toHaveLength(2);
      }
      if (expectedEn !== undefined) { expect(en).toBe(expectedEn); expect(th).toBe(expectedTh); expect(due).toEqual(expectedDue); }
      else { expectedEn = en; expectedTh = th; expectedDue = due; }
      expect(course.instruction).toBe(fixture.source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("timed measured fluid keeps one selected display owner", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } },
    eventClock: { HS: "22:00", C: "12:00", PC: "13:00" } };
  it.each([
    { source: "Take 1 tablet daily; drink 250 mL water before bedtime", volume: 250, anchor: "HS", clock: "22:00", members: 2 },
    { source: "Take 1 tablet daily; drink 250 mL water with meals", volume: 250, anchor: "C", clock: "12:00", members: 2 },
    { source: "Take 1 tablet daily; drink 200 mL water after meals", volume: 200, anchor: "PC", clock: "13:00", members: 2 },
    { source: "Drink 250 mL water before bedtime", volume: 250, anchor: "HS", clock: "22:00", members: 1 },
    { source: "Take 1 tablet daily; drink 250 mL water", volume: 250, members: 1 }
  ])("renders the selected fluid occurrence once without changing administrations: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(fixture.members);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/\bdrink\b/giu)).toHaveLength(1);
      expect(en.match(/\bwater\b/giu)).toHaveLength(1);
      expect(th.split("ดื่ม")).toHaveLength(2);
      expect(th).toContain("น้ำ"); expect(th).not.toMatch(/\bwater\b/iu);
      if (fixture.anchor) {
        expect(members[members.length - 1].amounts?.[0]?.quantity).toMatchObject({ value: fixture.volume, unit: "mL" });
        expect(members[members.length - 1].schedule?.recurrence?.anchors).toEqual([fixture.anchor]);
      } else {
        expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      }
      const clocks = fixture.members === 2 ? ["08:00", fixture.clock!] : [fixture.clock ?? "08:00"];
      const expected = ["2027-01-01", "2027-01-02"].flatMap(day => clocks.map(clock => day + "T" + clock + ":00+00:00"));
      expect(nextDueDoses(input, { ...timing, limit: expected.length })).toEqual(expected);
      const supply = () => calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" });
      if (fixture.members === 2) expect(supply).toThrow(/Cannot sum medication supply/iu);
      else expect(supply()).toMatchObject(fixture.anchor
        ? { totalUnits: fixture.volume * 2, unit: "mL" } : { totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("retains caller-selected measured material wording", () => {
    const parsed = parseBatch("Drink 250 mL water before bedtime", { instructionConceptMap: {
      water: { code: "selected-water", role: AdviceArgumentRole.Substance, display: "water", i18n: { th: "น้ำตามแผน" } }
    } });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split("น้ำตามแผน")).toHaveLength(2); expect(th.split("ดื่ม")).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 500, unit: "mL" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps opaque primary ORS and its existing dose frequency", () => {
    const parsed = parseBatch("Drink 200 mL ORS q4h PRN diarrhea");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("ORS"); expect(en.match(/\bdrink\b/giu)).toHaveLength(1);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2400, unit: "mL" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("single-source withholding on partitioned timing", () => {
  const standing = "Take 1 tablet morning and at bedtime on Monday and Wednesday";
  const holdPhrase = "hold the bedtime dose";
  const warning = holdPhrase + " if pulse < 60";

  it.each([
    { source: standing + ", " + warning },
    { source: standing + "; " + warning },
    { source: standing + "; " + warning + "; call the clinic.", call: true },
    { source: standing + "; if pulse < 60, " + holdPhrase + " and call the clinic.", call: true, sharedCondition: true },
    { source: standing + "; " + warning + "; follow clinic protocol.", opaque: true },
    { source: "Dissolve 1 tablet in water and drink in the morning and at bedtime on Monday and Wednesday. " +
        "Hold the bedtime dose if pulse < 60.", prepared: true }
  ])("keeps one authored warning while only bedtime is guarded: $source", ({ source, call, sharedCondition, opaque, prepared }) => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(members.map(member => member.amounts[0]?.quantity)).toMatchObject([
        { value: 1, unit: "tab" }, { value: 1, unit: "tab" }
      ]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
      const [morning, bedtime] = members;
      expect(morning.predicate).toBeUndefined();
      expect(bedtime.predicate).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: "pulse", operation: "lt", value: 60 }
      });
      const graphs = members.map(member => member.syntax?.instructionGraph);
      const holds = graphs.flatMap(graph => graph?.actions ?? []).filter(action => action.predicate.lemma === "hold");
      expect(holds).toHaveLength(1);
      expect(holds[0].predicate.semanticClass).toBe("withhold-administration");
      const bedtimeGraph = graphs[1]!;
      const holdIndex = bedtimeGraph.actions.findIndex(action => action.predicate.lemma === "hold");
      expect(bedtimeGraph.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: holdIndex, text: expect.stringMatching(/^if pulse < 60,?$/iu),
        condition: expect.objectContaining({ measurement: {
          kind: "measurement", name: "pulse", operation: "lt", value: 60, text: "pulse < 60"
        } })
      }));
      expect((morning.patientInstruction ?? "").toLowerCase()).not.toContain(holdPhrase);
      expect(bedtime.patientInstruction?.toLowerCase()).toContain(holdPhrase);
      if (opaque) expect(graphs.flatMap(graph => graph?.opaqueSpans ?? []).map(span => span.text))
        .toEqual(["follow clinic protocol"]);
      if (prepared) {
        // Each administration prepares and drinks the solution. The warning
        // guards the bedtime dose. The full stop cannot order Drink before Hold.
        expect(graphs.map(graph => graph?.actions.map(action => action.predicate.lemma))).toEqual([
          ["dissolve", "drink"], ["dissolve", "drink", "hold"]
        ]);
        expect(graphs[0]?.relations ?? []).toEqual([]);
        expect(bedtimeGraph.relations).toHaveLength(1);
      }
      if (call) {
        const callIndex = bedtimeGraph.actions.findIndex(action => action.predicate.lemma === "call");
        expect(callIndex).toBeGreaterThanOrEqual(0);
        if (!sharedCondition) expect(bedtimeGraph.relations).toContainEqual(expect.objectContaining({
          kind: "then", fromActionIndex: holdIndex, toActionIndex: callIndex, implicit: true
        }));
        expect(Boolean(bedtimeGraph.relations?.some(edge => edge.kind === "if" && edge.toActionIndex === callIndex)))
          .toBe(Boolean(sharedCondition));
        expect(graphs.flatMap(graph => graph?.actions ?? []).filter(action => action.predicate.lemma === "call")).toHaveLength(1);
      }
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(preview).not.toContain(holdPhrase);
        const measurement = locale === "en" ? "pulse < 60" : "ชีพจร < 60";
        const clinic = locale === "en" ? "call the clinic" : "ติดต่อคลินิก";
        expect(preview.split(measurement)).toHaveLength(sharedCondition ? 3 : 2);
        expect(preview).toContain(locale === "en"
          ? "at bedtime on monday and wednesday unless pulse < 60"
          : "ก่อนนอน ในวันจันทร์ และ วันพุธ เว้นแต่ ชีพจร < 60");
        if (sharedCondition) expect(preview).toContain(locale === "en"
          ? "if pulse < 60, call the clinic" : "ถ้าชีพจร < 60 ให้โทรติดต่อคลินิก");
        if (call) expect(preview.split(clinic)).toHaveLength(2);
        if (locale === "th") expect(preview).not.toMatch(/pulse|call the clinic/iu);
        if (opaque) expect(preview.split("follow clinic protocol")).toHaveLength(2);
        expect(preview.match(locale === "en" ? /in the morning/gu : /ตอนเช้า/gu)).toHaveLength(1);
        expect(preview.match(locale === "en" ? /at bedtime/gu : /ก่อนนอน/gu)).toHaveLength(1);
      }
      for (const pulse of [50, 80]) {
        const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
          timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { pulse }) };
        const times = pulse === 50 ? ["08:00"] : ["08:00", "22:00"];
        const due = ["2027-01-04", "2027-01-06"].flatMap(day => times.map(time => day + "T" + time + ":00+00:00"));
        expect(nextDueDoses(input, { ...query, limit: due.length })).toEqual(due);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
          .toMatchObject({ totalUnits: due.length, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("explicit withholding order in normalized previews", () => {
  it("retains the ordered action beside the bound medication guard", () => {
    const source = "Take 1 tablet daily. If pulse < 60, hold the dose, then call the clinic.";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const graph = course.stages.flatMap(stage => stage.administrations)
        .map(member => member.syntax?.instructionGraph).find(value => value?.actions.some(action => action.predicate.lemma === "hold"))!;
      const hold = graph.actions.findIndex(action => action.predicate.lemma === "hold");
      const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
      const edge = graph.relations?.find(relation => relation.kind === "then" &&
        relation.fromActionIndex === hold && relation.toActionIndex === call);
      expect(hold).toBeGreaterThanOrEqual(0);
      expect(call).toBeGreaterThanOrEqual(0);
      expect(edge).toMatchObject({ text: ", then" });
      expect(edge?.implicit).not.toBe(true);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(english).toContain("hold the dose");
      expect(english).toContain("then");
      expect(english).toContain("call the clinic");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("selected withholding target survives independent clinical follow-up", () => {
  it.each([
    { source: "Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, do not take this medication and call clinic.", name: "pulse", action: "call", blocked: [], open: ["08:00"] },
    { source: "Take 1 tablet morning and bedtime for 2 days. If pulse < 60, do not take at bedtime and call clinic.", name: "pulse", action: "call", blocked: ["08:00"], open: ["08:00", "22:00"] },
    { source: "Take 1 tablet morning and evening for 2 days. If pulse < 60, do not take the evening dose and call clinic.", name: "pulse", action: "call", blocked: ["08:00"], open: ["08:00", "20:00"] },
    { source: "Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, do not take and seek medical attention.", name: "pulse", action: "consult", blocked: [], open: ["08:00"] },
    { source: "Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, do not take and consult your doctor.", name: "pulse", action: "consult", blocked: [], open: ["08:00"] },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ เย็น นาน 2 วัน. หากชีพจร < 60 ห้ามรับประทานยามื้อเย็นและแจ้งแพทย์", name: "ชีพจร", action: "notify", blocked: ["08:00"], open: ["08:00", "20:00"] },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน นาน 2 วัน. หากชีพจร < 60 ห้ามรับประทานยาก่อนนอนและแจ้งแพทย์", name: "ชีพจร", action: "notify", blocked: ["08:00"], open: ["08:00", "22:00"] },
    { source: "รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน. หากชีพจร < 60 ห้ามรับประทานยาและปรึกษาแพทย์", name: "ชีพจร", action: "consult", blocked: [], open: ["08:00"] },
    { source: "Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, do not take this medication.", name: "pulse", blocked: [], open: ["08:00"] },
    { source: "Take 1 tablet at 08:00 daily for 2 days. If pulse < 60, do not take and do not call clinic.", name: "pulse", action: "call", negative: true, blocked: [], open: ["08:00"] }
  ])("preserves the inverse dose guard and authored follow-up polarity: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.every(member => member.amounts?.[0]?.quantity?.value === 1)).toBe(true);
      if (fixture.action) {
        const followup = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
          .filter(action => action.predicate.lemma === fixture.action);
        expect(followup.length).toBeGreaterThan(0);
        expect(followup.every(action => fixture.negative ? action.polarity === AdvicePolarity.Negate
          : action.polarity !== AdvicePolarity.Negate)).toBe(true);
      }
      for (const value of [50, 80]) {
        const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
          eventClock: { MORN: "08:00", EVE: "20:00", HS: "22:00" },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { [fixture.name]: value }) };
        const clocks = value === 50 ? fixture.blocked : fixture.open;
        const expected = ["2027-01-01", "2027-01-02"].flatMap(day => clocks.map(clock => day + "T" + clock + ":00+00:00"));
        expect(nextDueDoses(input, { ...timing, limit: 8 })).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      }
      if (!fixture.negative) {
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .not.toMatch(/do not (?:call|notify|consult)/iu);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .not.toMatch(/ห้าม(?:ติดต่อ|แจ้ง|ปรึกษา)/u);
      }
      expect(course.instruction).toBe(fixture.source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("governed preparation boundaries and container nominals", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { source: "Apply 1 g gel BID after cleaning wound with saline for 7 days", qualifier: "cleaning wound with saline" },
    { source: "Apply 1 g gel BID after rinsing mouth with 15 mL water for 7 days", qualifier: /\brins(?:e|ing) (?:the )?mouth with 15 mL water\b/iu },
    { source: "Apply 1 g gel BID for 7 days after cleaning wound with saline", qualifier: "cleaning wound with saline" }
  ])("retains the independent course after a complete preparation: $source", fixture => {
    const parsed = parseBatch(fixture.source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(rows[0].timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 14, unit: "g" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.split(fixture.qualifier)).toHaveLength(2);
      expect(en).not.toMatch(/take with|drink saline/iu);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    "Take 1 tablet BID after cleaning wound with saline max 2 tablets per day",
    "Take 1 tablet before dental procedure max 2 tablets per day"
  ])("retains the existing typed maximum outside governed activity: %s", source => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.maxDosePerPeriod?.[0]).toMatchObject({ numerator: { value: 2, unit: "tab" },
        denominator: { value: 1, code: "d" } });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(
        source.includes("cleaning") ? "cleaning wound with saline" : "dental procedure");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { source: "Apply 1 g gel after cleaning wound with saline BID", qualifier: "cleaning wound with saline", unit: "g" },
    { source: "Apply 1 g gel after rinsing mouth with 15 mL water BID", qualifier: /\brins(?:e|ing) (?:the )?mouth with 15 mL water\b/iu, unit: "g", rinse: true },
    { source: "Apply 1 g gel after cleaning wound with saline to left knee BID", qualifier: "cleaning wound with saline", unit: "g", site: true },
    { source: "ทา 1 กรัม หลังล้างแผลด้วยน้ำเกลือ วันละ 2 ครั้ง นาน 7 วัน", qualifier: "ล้างแผลด้วยน้ำเกลือ", unit: "g" },
    { source: "After cleaning wound with saline, apply 1 g gel BID", qualifier: "cleaning wound with saline", unit: "g" },
    { source: "After rinsing mouth with 15 mL water, apply 1 g gel BID", qualifier: /\brins(?:e|ing) (?:the )?mouth with 15 mL water\b/iu, unit: "g", rinse: true },
    { source: "After washing hands with soap and water, instill 1 drop OD BID", qualifier: "washing hands with soap and water", unit: "drop" },
    { source: "หลังล้างแผลด้วยน้ำเกลือ ทา 1 กรัม วันละ 2 ครั้ง", qualifier: "ล้างแผลด้วยน้ำเกลือ", unit: "g" }
  ])("keeps one administration and the complete local preparation: $source", fixture => {
    const parsed = parseBatch(fixture.source), previews: string[][] = [];
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: fixture.unit });
      if (fixture.site) expect(rows[0].site?.text).toContain("left knee");
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: fixture.unit });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.rinse) {
        // "Rinse ... then apply" and "apply after rinsing ..." express the
        // same order. The relation and its two owners, not one tense, matter.
        const graph = course.stages[0].administrations[0].syntax?.instructionGraph!;
        const rinse = graph.actions.findIndex(a => a.predicate.lemma === "rinse");
        const apply = graph.actions.findIndex(a => a.predicate.lemma === "apply");
        expect(rinse).toBeGreaterThanOrEqual(0);
        expect(apply).toBeGreaterThanOrEqual(0);
        expect(graph.actions[rinse].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Substance, conceptId: "water", quantity: { value: 15, unit: "mL" }
        }));
        expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.After, fromActionIndex: apply, toActionIndex: rinse
        }));
      }
      expect(en.split(fixture.qualifier)).toHaveLength(2);
      expect(en).not.toMatch(/take with/iu);
      expect(th).not.toMatch(/รับประทาน\s*พร้อม/u);
      previews.push([en, th]);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(previews[1]).toEqual(previews[0]);
    expect(previews[2]).toEqual(previews[0]);
    expect(previews[3]).toEqual(previews[0]);
  });

  it.each([
    "Take 1 tablet BID; swallow whole with 1 glass of warm water",
    "Take 1 tablet BID; swallow whole with 1 full glass of warm water",
    "Take 1 tablet BID; swallow whole with a full glass of warm water",
    "Take 1 tablet BID; drink 1 glass of warm water",
    "Rinse mouth with 1 glass of warm water after inhaling 2 puffs BID",
    "Take 1 tablet BID with a glass of warm water",
    "Rinse mouth with warm water after inhaling 2 puffs BID"
  ])("keeps a complete fluid nominal instead of inventing a Warm command: %s", source => {
    const parsed = parseBatch(source), expectedNominal = source.includes("1 full glass") ? "1 full glass of warm water"
      : source.includes("a full glass") ? "a full glass of warm water" : source.includes("1 glass") ? "1 glass of warm water"
      : source.includes("a glass") ? "a glass of warm water" : "warm water";
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const frames = course.stages.flatMap(stage => stage.administrations.flatMap(member => member.syntax?.instructionGraph?.actions ?? []));
      expect(frames.some(frame => frame.predicate.lemma === "warm")).toBe(false);
      if (source.includes("swallow whole") || source.includes("BID with a glass")) {
        const argumentsWithSources: Array<{ text: string; span?: { start: number; end: number } }> = [];
        for (const stage of course.stages) for (const member of stage.administrations) {
          for (const frame of member.syntax?.instructionGraph?.actions ?? [])
            argumentsWithSources.push(...frame.args);
          for (const instruction of member.syntax?.additionalInstructions ?? [])
            for (const frame of instruction.frames ?? []) argumentsWithSources.push(...frame.args);
        }
        expect(argumentsWithSources.some(argument => argument.text === expectedNominal && argument.span &&
          source.slice(argument.span.start, argument.span.end) === expectedNominal)).toBe(true);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(expectedNominal);
      expect(en).not.toMatch(/then warm/iu);
      expect(th).not.toContain("จากนั้นอุ่น");
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: source.startsWith("Rinse") ? 8 : 4, unit: source.startsWith("Rinse") ? "puff" : "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    "Take 1 tablet BID; swallow whole with a full glass of water then warm water",
    "Warm water before use"
  ])("retains a separate explicit Warm instruction: %s", source => {
    expect(parseInstructionActions(source).some(frame => frame.predicate.lemma === "warm")).toBe(true);
  });
});

describe("complete preparation nominals and temporal arguments", () => {
  const timing = { from: "2027-01-01T07:00:00Z", orderedAt: "2027-01-01T07:00:00Z", timeZone: "UTC" };
  it.each([
    "Dissolve 1 sachet in 200 mL water and drink immediately at 08:00",
    "Dissolve 1 sachet in 200 mL water and drink immediately at 08:00 daily",
    "Dissolve 1 tablet in water and drink immediately at 10 am daily"
  ])("keeps the selected clock on one prepared use: %s", source => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const clock = source.includes("10 am") ? "10:00" : "08:00";
      const unit = source.includes("tablet") ? "tab" : "sachet";
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit });
      expect(rows.flatMap(row => row.timing?.repeat?.timeOfDay ?? [])).toContain(clock + ":00");
      expect(rows[0].timing?.repeat?.when ?? []).not.toContain(EventTiming.Immediate);
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T" + clock + ":00+00:00", "2027-01-02T" + clock + ":00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).match(/immediately/giu) ?? [])
        .toHaveLength(1);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "Dissolve 1 sachet in 200 mL water 30 minutes before meals",
    "Dissolve 1 sachet in 200 mL water 30 minutes before breakfast daily"
  ])("keeps a complete offset outside the measured material: %s", source => {
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "sachet" });
      expect(row.timing?.repeat).toMatchObject({ offset: 30,
        when: [source.includes("breakfast") ? EventTiming["Before Breakfast"] : EventTiming["Before Meal"]] });
      const frame = course.stages[0].administrations[0].syntax?.instructionGraph?.actions
        .find(action => action.predicate.lemma === "dissolve");
      expect(frame?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance,
        text: "200 mL water", normalized: "water", quantity: expect.objectContaining({ value: 200, unit: "mL" }) }));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("น้ำ");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains the medication and medium around a local immediate argument", () => {
    const source = "Dissolve 1 sachet immediately in 200 mL water";
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "sachet" });
      const frame = members[0].syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "dissolve");
      expect(frame?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance,
        text: "200 mL water", normalized: "water", quantity: expect.objectContaining({ value: 200, unit: "mL" }) }));
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("200 mL water");
      expect(text).not.toMatch(/nasal/iu);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a Time-like modifier inside an unmeasured fluid nominal", () => {
    const source = "Take 1 tablet BID; drink bedtime milk";
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat?.when ?? []).not.toContain(EventTiming["Before Sleep"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("bedtime milk");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


it("keeps a directly measured qualified fluid nominal with its independent timing", () => {
  const source = "Drink 200 mL warm water after meals";
  const parsed = parseBatch(source), saved = JSON.stringify(parsed);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 200, unit: "mL" });
    expect(members[0].schedule?.recurrence?.anchors).toEqual([EventTiming["After Meal"]]);
    expect(members[0].syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "warm") ?? false)
      .toBe(false);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("warm water");
    expect(JSON.stringify(input)).toBe(before);
  }
  expect(JSON.stringify(parsed)).toBe(saved);
});


describe("civil month intervals on selected continuing phases", () => {
  const defaults = { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } };
  it.each([
    { source: "Take 1 tablet daily; after 1 month, take 2 tablets daily", origin: "2027-01-31", months: 1,
      start: "2027-02-28", next: "2027-03-01", third: "2027-03-02" },
    { source: "Take 1 tablet daily; after 1 month, increase to 2 tablets daily", origin: "2027-01-31", months: 1,
      start: "2027-02-28", next: "2027-03-01", third: "2027-03-02" },
    { source: "Take 1 tablet daily; after 2 months, take 2 tablets daily", origin: "2027-01-31", months: 2,
      start: "2027-03-31", next: "2027-04-01", third: "2027-04-02" },
    { source: "Take 1 tablet daily; after 1 month, take 2 tablets daily", origin: "2028-01-31", months: 1,
      start: "2028-02-29", next: "2028-03-01", third: "2028-03-02" },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง; หลัง 1 เดือน, รับประทาน 2 เม็ด วันละ 1 ครั้ง", origin: "2027-01-31", months: 1,
      start: "2027-02-28", next: "2027-03-01", third: "2027-03-02" },
    { source: "Take 1 tablet daily for 1 month; after 2 months, take 2 tablets daily for 2 days", origin: "2027-01-31", months: 2,
      start: "2027-03-31", next: "2027-04-01", finite: true },
    { source: "Take 1 tablet daily for 2 doses; after 1 month, take 2 tablets daily for 2 days", origin: "2027-01-31", months: 1,
      start: "2027-02-28", next: "2027-03-01", finite: true }
  ])("retains a calendar boundary without converting months to days: $source $origin", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages[1].start).toMatchObject({ anchor: "treatment-start", displacement: { value: fixture.months, unit: "mo" } });
      expect(course.stages.flatMap(stage => stage.administrations).map(member => member.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
      const options = { orderedAt: `${fixture.origin}T00:00:00Z`, from: `${fixture.origin}T00:00:00Z`,
        timeZone: "UTC", frequencyDefaults: defaults };
      expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual([
        `${fixture.origin}T08:00:00+00:00`, `${fixture.origin.slice(0, 4)}-02-01T08:00:00+00:00`
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      const later = [fixture.start, fixture.next, ...(fixture.third ? [fixture.third] : [])];
      expect(nextDueDoses(input, { ...options, from: `${fixture.start}T00:00:00Z`, limit: 3 }))
        .toEqual(later.map(day => `${day}T08:00:00+00:00`));
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview).toContain(String(fixture.months));
        expect(preview).toMatch(locale === "en" ? /month/iu : /เดือน/u);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "Take 1 tablet at 08:00 daily; after 1 month, take 1 tablet at 08:00 daily and 2 tablets at 20:00 daily",
      firstDates: ["2027-01-31T08:00:00+00:00", "2027-02-01T08:00:00+00:00"], earlyTotal: 2,
      laterDates: ["2027-02-28T08:00:00+00:00", "2027-02-28T20:00:00+00:00", "2027-03-01T08:00:00+00:00"] },
    { source: "Take 1 tablet at 08:00 daily; after 1 month, take 2 tablets at 08:00 daily; take 1 tablet at 20:00 daily for 3 days",
      firstDates: ["2027-01-31T08:00:00+00:00", "2027-01-31T20:00:00+00:00", "2027-02-01T08:00:00+00:00", "2027-02-01T20:00:00+00:00"], earlyTotal: 4,
      laterDates: ["2027-02-28T08:00:00+00:00", "2027-03-01T08:00:00+00:00", "2027-03-02T08:00:00+00:00"] }
  ])("keeps selected phase membership and independent finite tracks: $source", fixture => {
    const parsed = parseBatch(fixture.source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const options = { orderedAt: "2027-01-31T00:00:00Z", from: "2027-01-31T00:00:00Z", timeZone: "UTC" };
      expect(nextDueDoses(input, { ...options, limit: fixture.firstDates.length })).toEqual(fixture.firstDates);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.earlyTotal, unit: "tab" });
      expect(nextDueDoses(input, { ...options, from: "2027-02-28T00:00:00Z", limit: 3 })).toEqual(fixture.laterDates);
      expect(importCanonicalCourse(input).instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("uses the existing native civil-month boundary at a month end", () => {
    const administration = (value: number) => ({ kind: "administration" as const,
      amounts: [{ quantity: { value, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d" } } });
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [administration(1)] },
      { start: { anchor: "treatment-start", displacement: { value: 1, unit: "mo", code: "mo", system: "http://unitsofmeasure.org" } },
        administrations: [administration(2)] }
    ] };
    const options = { orderedAt: "2027-01-31T00:00:00Z", from: "2027-01-31T00:00:00Z", timeZone: "UTC", frequencyDefaults: defaults };
    expect(nextDueDoses(course, { ...options, from: "2027-02-28T00:00:00Z", limit: 2 }))
      .toEqual(["2027-02-28T08:00:00+00:00", "2027-03-01T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: course, ...options, durationValue: 2, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  });

  it("does not invent an exact administration for an unselected standalone month interval", () => {
    const source = "After 1 month, take 1 tablet", parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const start = course.stages[0].start ?? course.stages[0].administrations[0].phaseStart;
      expect(start).toMatchObject({ anchor: "unresolved" });
      expect(course.instruction).toBe(source);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/month/iu);
      const options = { orderedAt: "2027-01-31T00:00:00Z", from: "2027-01-31T00:00:00Z", timeZone: "UTC" };
      expect(() => nextDueDoses(input, { ...options, limit: 2 })).toThrow();
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toThrow();
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("first-dose offsets beside separate temporal and material complements", () => {
  it.each([
    { tail: " with food", adjunct: { role: AdviceArgumentRole.Time, normalized: EventTiming.Meal },
      wording: "with food" },
    { tail: " with water", adjunct: { role: AdviceArgumentRole.Substance, conceptId: "water" },
      wording: "with water" },
    { tail: " at bedtime", adjunct: { role: AdviceArgumentRole.Time, normalized: EventTiming["Before Sleep"] },
      wording: "at bedtime" },
    { tail: " after breakfast", adjunct: { role: AdviceArgumentRole.Time, text: "breakfast" },
      wording: "after breakfast" },
    { tail: "", adjunct: undefined, wording: undefined, displacement: "7 to 14 days" },
    { tail: "", adjunct: undefined, wording: undefined, displacement: "7-14 days" }
  ])("keeps the follow-up dose and its offset: $displacement $tail", fixture => {
    const displacement = fixture.displacement ?? "7 days";
    const anchor = displacement + " after the first dose";
    const source = "Take 2 tablets once, then take 1 tablet " + anchor + fixture.tail + ".";
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    const quantity = fixture.displacement
      ? { range: { low: 7, high: 14 }, unit: "d" } : { value: 7, unit: "d" };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "tab" });
      expect(rows[0].timing?.repeat?.boundsDuration).toBeUndefined();
      expect(rows[0].timing?.repeat?.when).toBeUndefined();
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      const secondary = graph?.actions.find(action => action.sourceText.includes(anchor));
      expect(secondary?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" }
      }));
      expect(secondary?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, conceptId: "after-first-administration", text: anchor, quantity,
        span: { start: source.indexOf(anchor), end: source.indexOf(anchor) + anchor.length }
      }));
      if (fixture.adjunct) expect(secondary?.args).toContainEqual(expect.objectContaining(fixture.adjunct));
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toContain("take 1 tablet");
      expect(english).toMatch(/after the first (?:administration|dose)/u);
      expect(thai).toContain("หลังครั้งแรก");
      if (fixture.wording) expect(english).toContain(fixture.wording);
      if (fixture.displacement) {
        expect(english).toContain(fixture.displacement);
        expect(thai).toContain("7-14 วัน");
      }
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 }))
        .toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a Thai bedtime on the follow-up dose after its selected anchor", () => {
    const source = "รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด หลังครั้งแรก 7 วัน ก่อนนอน";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "tab" });
      expect(rows[0].timing?.repeat).toEqual({ count: 1 });
      const followUp = course.stages[0].administrations[0].syntax?.instructionGraph?.actions
        .find(action => action.sourceText.includes("หลังครั้งแรก"));
      expect(followUp?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "after-first-administration",
          quantity: { value: 7, unit: "d" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: EventTiming["Before Sleep"] })
      ]));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/หลังครั้งแรก 7 วัน\s*ก่อนนอน/u);
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 }))
        .toEqual(["2027-01-01T00:00:00+00:00"]);
    }
  });
});

describe("selected temporal relations retain administration timing", () => {
  it.each([
    { source: "Take 1 tablet at 08:00 and 20:00 daily for 7 days", clocks: ["08:00", "20:00"], days: 7 },
    { source: "Take 1 tablet 08:00 and 20:00 daily for 2 days", clocks: ["08:00", "20:00"], days: 2 },
    { source: "Take 1 tablet at 08:00 daily for 2 days", clocks: ["08:00"], days: 2 }
  ])("does not treat unresolved schedule wording as an unmeasured object: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhir[0].timing?.repeat?.timeOfDay).toEqual(fixture.clocks.map(clock => clock + ":00"));
      expect(projected.fhir[0].timing?.repeat).toMatchObject({ frequency: fixture.clocks.length, period: 1, periodUnit: "d" });
      const expected = Array.from({length: fixture.days}, (_, index) => "2027-01-" + String(index + 1).padStart(2, "0"))
        .flatMap(day => fixture.clocks.map(clock => day + "T" + clock + ":00+00:00"));
      const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
      expect(nextDueDoses(input, { ...timing, limit: expected.length + 1 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: fixture.days, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

it("keeps coordinated administration dayparts outside measured nominal fallback", () => {
  const parsed = parseBatch("Take 1 tablet morning and evening for 2 days");
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      eventClock: { MORN: "08:00", EVE: "20:00" } };
    expect(nextDueDoses(input, { ...timing, limit: 8 })).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
      "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 4, unit: "tab" });
  }
});

describe("measured fluid complete selected occurrence and adjuncts", () => {
  const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } },
    eventClock: { MORN: "08:00", AFT: "15:00", EVE: "20:00", HS: "22:00", AC: "12:00", PC: "13:00" } };
  it.each([
    { source: "Drink 250 mL water before bedtime for 7 days", days: 7, anchors: ["HS"], clocks: ["22:00"] },
    { source: "Drink 250 mL water after meals for 5 days", days: 5, anchors: ["PC"], clocks: ["13:00"] },
    { source: "Drink 250 mL water for 7 days", days: 7 },
    { source: "Drink 250 mL water in the morning", anchors: ["MORN"], clocks: ["08:00"] },
    { source: "Drink 250 mL water in the evening", anchors: ["EVE"], clocks: ["20:00"] },
    { source: "Drink 250 mL water in the afternoon", anchors: ["AFT"], clocks: ["15:00"] },
    { source: "Drink 250 mL water in the morning and before bedtime", anchors: ["MORN", "HS"], clocks: ["08:00", "22:00"] },
    { source: "Take 1 tablet daily; drink 250 mL water after meals for 7 days", days: 7, anchors: ["PC"], clocks: ["13:00"], combined: true }
  ])("retains one whole selected fluid instruction: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(fixture.combined ? 2 : 1);
      const fluid = members[members.length - 1];
      expect(fluid.amounts?.[0].quantity).toMatchObject({ value: 250, unit: "mL" });
      if (fixture.anchors) expect(fluid.schedule?.recurrence?.anchors).toEqual(fixture.anchors);
      if (fixture.days) expect(fluid.schedule?.recurrence?.courseLength).toMatchObject({ value: fixture.days });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/\bdrink\b/giu)).toHaveLength(1);
      expect(en.match(/\bwater\b/giu)).toHaveLength(1);
      expect(en.match(/\b250\b/gu)).toHaveLength(1);
      expect(th.split("ดื่ม")).toHaveLength(2);
      expect(th).toContain("น้ำ"); expect(th).not.toMatch(/\bwater\b/iu);
      if (fixture.days) expect(en.split("for " + fixture.days + " days")).toHaveLength(2);
      if (fixture.clocks) {
        const clocks = fixture.combined ? ["08:00", ...fixture.clocks] : fixture.clocks;
        const expected = ["2027-01-01", "2027-01-02"].flatMap(day => clocks.map(clock => day + "T" + clock + ":00+00:00"));
        expect(nextDueDoses(input, { ...timing, limit: expected.length })).toEqual(expected);
        const supply = () => calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" });
        if (fixture.combined) expect(supply).toThrow(/Cannot sum medication supply/iu);
        else expect(supply()).toMatchObject({ totalUnits: 250 * expected.length, unit: "mL" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { tail: "30 minutes before meals", clock: "11:30", amount: "30" },
    { tail: "30 minutes after meals", clock: "13:30", amount: "30" },
    { tail: "1 hour before bedtime", clock: "21:00", amount: "1" },
    { tail: "30-60 minutes before meals", amount: "30" }
  ])("keeps the event offset outside the measured material: $tail", fixture => {
    const source = "Drink 250 mL water " + fixture.tail;
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    const material = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
      .flatMap(frame => frame.args).find(arg => arg.conceptId === "water" && arg.quantity?.value === 250)!;
    expect(material).toBeDefined();
    expect(material.text).toBe("250 mL water");
    expect(material.normalized).toBe("water");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/\bwater\b/giu)).toHaveLength(1);
      expect(en.match(new RegExp("\\b" + fixture.amount + "\\b", "gu"))).toHaveLength(1);
      expect(th).toContain("น้ำ"); expect(th).not.toMatch(/\bwater\b/iu);
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity)
        .toMatchObject({ value: 250, unit: "mL" });
      if (fixture.clock) {
        expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
          "2027-01-01T" + fixture.clock + ":00+00:00", "2027-01-02T" + fixture.clock + ":00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 500, unit: "mL" });
      } else {
        expect(en).toContain(fixture.tail);
        expect(th).toContain(fixture.tail);
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง; ดื่มน้ำ 250 มล. ก่อนนอน", anchor: "HS", clock: "22:00" },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง; ดื่มน้ำ 250 mL ก่อนนอน", anchor: "HS", clock: "22:00" },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง; ดื่มน้ำ 250 มล. หลังอาหาร", anchor: "PC", clock: "13:00" },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง; ดื่มน้ำ 250 mL หลังอาหาร", anchor: "PC", clock: "13:00" },
    { source: "รับประทาน1เม็ดวันละครั้ง;ดื่มน้ำ250มล.ก่อนนอน", anchor: "HS", clock: "22:00" }
  ])("retains timed fluid across its selected unit punctuation: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 250, unit: "mL" });
      expect(members[1].schedule?.recurrence?.anchors).toEqual([fixture.anchor]);
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual(
        ["2027-01-01", "2027-01-02"].flatMap(day => ["08:00", fixture.clock].map(clock => day + "T" + clock + ":00+00:00")));
      expect(() => calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toThrow(/Cannot sum medication supply/iu);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(locale === "en" ? "Drink" : "ดื่ม")).toHaveLength(2);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["ดื่มน้ำ 250 mL ก่อนนอน", "ดื่มน้ำ 250 มล. ก่อนนอน", "Drink 250 mL water before bedtime"])(
    "retains a caller-selected material label across input languages: %s", source => {
      const selected = { code: "selected-water", role: AdviceArgumentRole.Substance, display: "filtered water",
        i18n: { en: "filtered water", th: "น้ำตามแผน" } };
      const options: ParseOptions = { instructionConceptMap: { water: selected, "น้ำ": selected } };
      const optionsBefore = JSON.stringify(options), parsed = parseBatch(source, options), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input);
        for (const locale of ["en", "th"]) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text.split(locale === "en" ? "filtered water" : "น้ำตามแผน")).toHaveLength(2);
        }
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 500, unit: "mL" });
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(original); expect(JSON.stringify(options)).toBe(optionsBefore);
    });

  it.each([
    { source: "Take 1 tablet with warm water daily", count: 2, clocks: ["08:00"] },
    { source: "Take 1 tablet with warm water BID", count: 4, clocks: ["08:00", "20:00"] },
    { source: "Take 1 tablet with 1 glass of warm water daily", count: 2, clocks: ["08:00"] }
  ])("keeps a selected material modifier from becoming an imperative: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    expect(parseInstructionActions(fixture.source).some(frame => frame.predicate.lemma === "warm")).toBe(false);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("warm water");
      expect(nextDueDoses(input, { ...timing, limit: fixture.count })).toEqual(
        ["2027-01-01", "2027-01-02"].flatMap(day => fixture.clocks.map(clock => day + "T" + clock + ":00+00:00")));
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.count, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps a true independent directive after a dotted unit", () => {
    const actions = parseInstructionActions("ดื่มน้ำ 250 มล. ปรึกษาแพทย์");
    expect(actions).toHaveLength(2);
    expect(actions[0].sourceText).not.toContain("ปรึกษา");
    expect(actions[1].predicate.semanticClass).toBe("medical_advice");
    for (const quantity of ["1", "8.00"])
      expect(lexInput("ดื่มน้ำ 250 มล. " + quantity + " เม็ดวันละครั้ง")
        .some(token => token.lower === ".")).toBe(true);
    expect(parseInstructionActions("Warm the water then take 1 tablet daily")
      .some(frame => frame.predicate.lemma === "warm")).toBe(true);
  });
});

describe("complete registered dose-slot nominals", () => {
  const thai = "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ";
  it.each([
    { source: thai + "ก่อนนอน เป็นเวลา 2 วัน หากชีพจร < 60 ให้งดยามื้อก่อนนอน",
      name: "ชีพจร", open: ["08:00", "22:00"], blocked: ["08:00"] },
    { source: thai + "เย็น เป็นเวลา 2 วัน หากชีพจร < 60 ให้งดยามื้อเช้าและมื้อเย็น",
      name: "ชีพจร", open: ["08:00", "20:00"], blocked: [] },
    { source: thai + "ก่อนนอน เป็นเวลา 2 วัน หากชีพจร < 60 ห้ามรับประทานยามื้อก่อนนอน",
      name: "ชีพจร", open: ["08:00", "22:00"], blocked: ["08:00"] },
    { source: "Take 1 tablet morning and evening for 2 days. If pulse < 60, do not take the evening dose.",
      name: "pulse", open: ["08:00", "20:00"], blocked: ["08:00"] },
    { source: thai + "ก่อนนอน เป็นเวลา 2 วัน หากชีพจร < 60 ให้งดยาก่อนนอน",
      name: "ชีพจร", open: ["08:00", "22:00"], blocked: ["08:00"] },
    { source: thai + "เย็น เป็นเวลา 2 วัน หากชีพจร < 60 ให้งดยามื้อเช้า",
      name: "ชีพจร", open: ["08:00", "20:00"], blocked: ["20:00"] },
    { source: thai + "เย็น เป็นเวลา 2 วัน หากชีพจร < 60 ให้หลีกเลี่ยงอาหารมื้อเย็น",
      name: "ชีพจร", open: ["08:00", "20:00"], blocked: ["08:00", "20:00"] }
  ])("keeps the complete selected dose noun and its guard: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(importCanonicalCourse(input).instruction).toBe(fixture.source);
      for (const value of [50, 80]) {
        const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          eventClock: { MORN: "08:00", EVE: "20:00", HS: "22:00" },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { [fixture.name]: value }) };
        const clocks = value === 50 ? fixture.blocked : fixture.open;
        const due = ["2027-01-01", "2027-01-02"].flatMap(day => clocks.map(clock => day + "T" + clock + ":00+00:00"));
        expect(nextDueDoses(input, { ...options, limit: 8 })).toEqual(due);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: due.length, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { slot: "เย็น", clock: "20:00", calendarSeparator: "" },
    { slot: "ก่อนนอน", clock: "22:00", calendarSeparator: " " }
  ])("keeps the weekday outside the complete Thai $slot dose noun", ({ slot, clock: slotClock, calendarSeparator }) => {
    const source = "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ " + slot + " เป็นเวลา 7 วัน งดยามื้อ" + slot + calendarSeparator + "วันจันทร์";
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    const days = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"];
    const expected = days.flatMap((day, index) => (index === 0 ? ["08:00"] : ["08:00", slotClock])
      .map(clock => day + "T" + clock + ":00+00:00"));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
        eventClock: { MORN: "08:00", EVE: "20:00", HS: "22:00" } };
      expect(nextDueDoses(input, { ...options, limit: 16 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 13, unit: "tab" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("prepared use keeps independent timing and governed material", () => {
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    eventClock: { ACM: "08:00" },
    frequencyDefaults: { byCode: { QD: ["09:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["09:00"], "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { source: "Dissolve 1 tablet in water and drink immediately before breakfast daily",
      when: EventTiming["Before Breakfast"], frequency: 1, clocks: ["08:00"] },
    { source: "Dissolve 1 tablet in water and drink immediately before meals daily",
      when: EventTiming["Before Meal"], frequency: 1, clocks: ["09:00"], eventClock: { AC: "09:00" } },
    { source: "Dissolve 1 tablet in water and drink immediately after meals BID",
      when: EventTiming["After Meal"], frequency: 2, clocks: ["08:00", "20:00"],
      eventClock: { CM: "08:00", CV: "20:00" } },
    { source: "Dissolve 1 tablet in water and drink immediately at 08:00 and 20:00",
      frequency: 2, clocks: ["08:00", "20:00"] },
    { source: "Dissolve 1 tablet in water and drink at 10 am immediately daily",
      frequency: 1, clocks: ["10:00"] },
    { source: "Dissolve 1 tablet in water and drink immediately at 10 am daily",
      frequency: 1, clocks: ["10:00"] },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันทีก่อนอาหารเช้า วันละครั้ง",
      when: EventTiming["Before Breakfast"], frequency: 1, clocks: ["08:00"] },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที เวลา 08:00 และ 20:00",
      frequency: 2, clocks: ["08:00", "20:00"] },
    { source: "Dissolve 1 tablet in water and drink immediately 30 minutes before breakfast daily",
      when: EventTiming["Before Breakfast"], offset: 30, frequency: 1, clocks: ["07:30"] },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที 30 นาทีก่อนอาหารเช้า วันละครั้ง",
      when: EventTiming["Before Breakfast"], offset: 30, frequency: 1, clocks: ["07:30"] },
    { source: "Dissolve 1 tablet in water and drink at 08:00 and 20:00 immediately",
      frequency: 2, clocks: ["08:00", "20:00"] },
    { source: "Dissolve 1 tablet in water and drink at 8 am and 8 pm immediately",
      frequency: 2, clocks: ["08:00", "20:00"] },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่มเวลา 08:00 และ 20:00 ทันที",
      frequency: 2, clocks: ["08:00", "20:00"] },
    { source: "Dissolve 1 tablet in water and drink before breakfast immediately daily",
      when: EventTiming["Before Breakfast"], frequency: 1, clocks: ["08:00"] },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่มก่อนอาหารเช้าทันที วันละครั้ง",
      when: EventTiming["Before Breakfast"], frequency: 1, clocks: ["08:00"] },
    { source: "Dissolve 1 tablet in water and drink immediately on an empty stomach daily",
      meal: true, frequency: 1, clocks: ["09:00"] }
  ])("keeps one prepared dose with local Immediate and authored cadence: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    const timing = { ...query, eventClock: fixture.eventClock ?? query.eventClock };
    const expected = ["2027-01-01", "2027-01-02"].flatMap(day =>
      fixture.clocks.map(clock => day + "T" + clock + ":00+00:00"));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.when ?? []).not.toContain(EventTiming.Immediate);
      expect(row.timing?.repeat?.offset).toBe(fixture.offset);
      if (fixture.when) expect(row.timing?.repeat?.when).toContain(fixture.when);
      else if (!fixture.meal) expect(row.timing?.repeat?.timeOfDay).toEqual(fixture.clocks.map(clock => clock + ":00"));
      if (fixture.meal) expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, { ...timing, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.frequency * 2, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/\bimmediately\b/giu) ?? []).toHaveLength(1);
      expect(th.match(/ทันที/gu) ?? []).toHaveLength(1);
      expect(th).not.toMatch(/ก่อนทันที|หลังทันที/u);
      if (fixture.meal) expect(en.toLowerCase()).toContain("empty stomach");
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("retains an actually authored Immediate event qualifier without a preparation", () => {
    const source = "Take 1 tablet immediately before breakfast daily";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.timing?.repeat).toMatchObject({ when: [EventTiming["Before Breakfast"]], offset: 0 });
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { source: "Apply 1 drop after washing with soap to right eye BID", site: "right eye", preparation: "washing with soap" },
    { source: "Apply 1 drop after washing with water to left eye BID", site: "left eye", preparation: "washing with water" },
    { source: "Apply 1 drop after cleaning with saline in left eye BID", site: "left eye", preparation: "cleaning with saline" }
  ])("keeps the governed material separate from the medication target: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "54485002" }));
      expect(row.site?.text?.toLowerCase()).toContain(fixture.site);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "drop" });
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "drop" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase().split(fixture.preparation)).toHaveLength(2);
      expect(en).not.toMatch(/take with|orally/iu);
      expect(th).not.toMatch(/รับประทาน\s*พร้อม/u);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("preserves an uncoded selected target after a governed material complement", () => {
    const source = "Apply 1 pump after washing with soap to both shoulders only daily";
    const parsed = parseBatch(source, { siteCodeMap: {
      shoulders: { text: "shoulders", i18n: { th: "ไหล่ทั้งสองข้าง" } }
    } });
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.site?.text).toContain("shoulders");
      expect(row.site?.coding).toBeUndefined();
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "pump" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase().split("washing with soap")).toHaveLength(2);
      expect(en).not.toMatch(/take with|orally/iu);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ไหล่ทั้งสองข้าง");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("registered Thai active and rest course repetitions", () => {
  const orderedAt = "2026-12-01T00:00:00+07:00";
  const options = { orderedAt, from: "2026-12-20T00:00:00+07:00", timeZone: "Asia/Bangkok", limit: 4 };
  const activeDates = ["20", "21"].map(day => `2026-12-${day}T09:00:00+07:00`);
  const recurringDates = [...activeDates, ...["29", "30"].map(day => `2026-12-${day}T09:00:00+07:00`)];
  it.each([
    { source: "Take 1 tablet daily for 21 days then stop for 7 days then repeat.", repeat: true },
    { source: "กินวันละ 1 เม็ด เป็นเวลา 21 วัน เว้นยา 7 วัน แล้วทำซ้ำ", repeat: true },
    { source: "กินวันละ 1 เม็ด เป็นเวลา 21 วัน เว้น ยา 7 วัน แล้วทำซ้ำ", repeat: true },
    { source: "กินวันละ 1 เม็ด เป็นเวลา 21 วัน เว้นยา 7 วัน", repeat: false },
    { source: "กินวันละ 1 เม็ด เป็นเวลา 21 วัน เว้น ยา 7 วัน", repeat: false },
    { source: "กินวันละ 1 เม็ด เป็นเวลา 21 วัน หยุดยา 7 วัน แล้วทำซ้ำ", repeat: true },
    { source: "กินวันละ 1 เม็ด เป็นเวลา 21 วัน หยุด ยา 7 วัน แล้วทำซ้ำ", repeat: true },
    { source: "กินวันละ 1 เม็ด เป็นเวลา 21 วัน หยุดยา 7 วัน", repeat: false },
    { source: "กินวันละ 1 เม็ด เป็นเวลา 21 วัน หยุด ยา 7 วัน", repeat: false },
    { source: "Take 1 tablet daily for 21 days. Hold your breath for 7 seconds, then repeat.", repeat: false }
  ])("preserves the selected active course and explicit repeat cue: $source", ({ source, repeat }) => {
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, options)).toEqual(repeat ? recurringDates : activeDates);
      expect(calculateTotalUnits({ dosage: input, ...options, from: orderedAt,
        durationValue: 28, durationUnit: "d" })).toMatchObject({ totalUnits: 21, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, ...options, from: orderedAt,
        durationValue: 30, durationUnit: "d" })).toMatchObject({ totalUnits: repeat ? 23 : 21, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (repeat) {
        expect(en).toMatch(/1 tablet orally once daily for 21 days/);
        expect(en).toMatch(/repeat this schedule every 28 days/i);
        expect(th).toContain("ทุก 28 วัน");
      } else {
        expect(en).not.toMatch(/repeat this schedule every 28 days/i);
      }
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("governed procedural material before an independent medication site", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { source: "หยอด 1 หยด หลังล้างด้วยน้ำสบู่ ที่ตาขวา วันละ 2 ครั้ง", site: "right eye", body: "หลังล้างด้วยน้ำสบู่" },
    { source: "หยอด 1 หยด หลังล้างด้วยน้ำเกลือ ที่ตาซ้าย วันละ 2 ครั้ง", site: "left eye", body: "หลังล้างด้วยน้ำเกลือ" },
    { source: "หยอด 1 หยด ก่อนล้างด้วยน้ำสบู่ ที่ตาขวา วันละ 2 ครั้ง", site: "right eye", body: "ก่อนล้างด้วยน้ำสบู่" },
    { source: "หยอด 1 หยด หลังล้างด้วยน้ำยาของคลินิก ที่ตาซ้าย วันละ 2 ครั้ง", site: "left eye", body: "หลังล้างด้วยน้ำยาของคลินิก" },
    { source: "หยอด 1 หยด หลังล้างหน้าด้วยน้ำสบู่ ที่ตาขวา วันละ 2 ครั้ง", site: "right eye", body: "หลังล้างหน้าด้วยน้ำสบู่" },
    { source: "Apply 1 drop after rinsing with saline to right eye BID", site: "right eye", body: "rinsing with saline" }
  ])("keeps the medication target after a complete governed material: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.site?.text?.toLowerCase()).toContain(fixture.site);
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "54485002" }));
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "drop" });
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(preview.split(fixture.body.toLowerCase())).toHaveLength(2);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "Apply 1 g after washing hands BID", body: "washing hands" },
    { source: "Apply 1 drop after rinsing with saline in a cup BID", body: "rinsing with saline in a cup" },
    { source: "หยอด 1 หยด หลังล้างด้วยน้ำสบู่ ที่โต๊ะเตรียมยา วันละ 2 ครั้ง", body: "หลังล้างด้วยน้ำสบู่ ที่โต๊ะเตรียมยา" }
  ])("keeps the preparation's direct target or unknown location: $source", fixture => {
    const parsed = parseBatch(fixture.source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(projectCanonicalCourse(course).fhir[0].site).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain(fixture.body.toLowerCase());
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("independent procedures after unknown governed locations", () => {
  it.each(["; ", ", ", " และ"])("retains the explicit procedure boundary %s", separator => {
    const source = "หยอด 1 หยด วันละ 2 ครั้ง หลังล้างด้วยน้ำสบู่ ที่โต๊ะ" + separator + "เตรียมยา";
    const actions = parseInstructionActions(source);
    expect(actions.filter(frame => frame.predicate.lemma === "prime")).toHaveLength(1);
    expect(actions.find(frame => frame.predicate.lemma === "prime")?.sourceText).toBe("เตรียมยา");
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("prime");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เตรียม");
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("coordinated calendar qualifiers on complete medication dose slots", () => {
  it.each([
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน งดยามื้อก่อนนอนวันจันทร์และวันพุธ", clock: "22:00" },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน งดยามื้อก่อนนอน วันจันทร์และวันพุธ", clock: "22:00" },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ เย็น เป็นเวลา 7 วัน งดยามื้อเย็นวันจันทร์และวันพุธ", clock: "20:00" },
    { source: "Take 1 tablet morning and at bedtime for 7 days; withhold the bedtime dose on Monday and Wednesday", clock: "22:00" }
  ])("withholds only the selected slot on both authored weekdays: $source", ({ source, clock }) => {
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    const days = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"];
    const expected = days.flatMap((day, index) => (index === 0 || index === 2 ? ["08:00"] : ["08:00", clock])
      .map(time => day + "T" + time + ":00+00:00"));
    const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
      eventClock: { MORN: "08:00", EVE: "20:00", HS: "22:00" } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, { ...options, limit: 16 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 12, unit: "tab" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("governed material before complete anatomical tails", () => {
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    eventClock: { HS: "22:00", PC: "12:00" },
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { tail: "to right eye at bedtime BID", missingPosition: true, heads: ["Apply 1 drop", "Apply 1 drop after rinsing with saline"], body: "rinsing with saline" },
    { tail: "to right eye after meals BID", heads: ["Apply 1 drop", "Apply 1 drop after rinsing with saline"], body: "rinsing with saline" },
    { tail: "to right eye and left eye BID", heads: ["Apply 1 drop", "Apply 1 drop after rinsing with saline"], body: "rinsing with saline" },
    ...["OS", "OU", "OD", "OS only"].map(site => ({ tail: "to " + site + " BID",
      heads: ["Apply 1 drop", "Apply 1 drop after rinsing with saline"], body: "rinsing with saline" })),
    ...["ก่อนนอน", "หลังอาหาร"].map(event => ({ missingPosition: event === "ก่อนนอน", tail: "ที่ตาขวา " + event + " วันละ 2 ครั้ง",
      heads: ["หยอด 1 หยด", "หยอด 1 หยด หลังล้างด้วยน้ำสบู่"], body: "หลังล้างด้วยน้ำสบู่" }))
  ])("retains the same medication regimen after preparation: $tail", fixture => {
    const { tail, heads, body } = fixture;
    const missingPosition = "missingPosition" in fixture && fixture.missingPosition;
    const source = heads[1] + " " + tail;
    const reference = parseBatch(heads[0] + " " + tail), parsed = parseBatch(source);
    const selected = (rows: FhirDosage[]) => rows.map(row => ({
      site: row.site, route: row.route, dose: row.doseAndRate, timing: row.timing
    }));
    expect(reference.fhir.every(row => row.site?.text?.toLowerCase().includes("eye"))).toBe(true);
    const expectedDue = nextDueDoses(reference.meta.canonical.course!, { ...query, limit: 4 });
    expect(expectedDue.length).toBeGreaterThan(0);
    // Both regimens retain BID. Bedtime supplies just one known time,
    // so their partial due times agree but a definite total is unavailable.
    const supply = (dosage: CanonicalCourse | FhirDosage[] | FhirR6DosageInstruction) =>
      calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
    const referenceCourse = reference.meta.canonical.course!;
    const expectedSupply = missingPosition ? undefined : supply(referenceCourse);
    if (missingPosition) {
      expect(referenceCourse.stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ frequency: 2, period: 1, periodUnit: "d", anchors: ["HS"] });
      expect(expectedDue).toEqual([1, 2, 3, 4].map(day => "2027-01-0" + day + "T22:00:00+00:00"));
      expect(() => supply(referenceCourse)).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(selected(rows)).toEqual(selected(reference.fhir));
      for (const row of rows) for (const instruction of row.additionalInstruction ?? [])
        expect(instruction.text?.trim()).not.toMatch(/\b(?:to|at)[.!]?$/iu);
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(expectedDue);
      if (expectedSupply)
        expect(supply(input)).toMatchObject({ totalUnits: expectedSupply.totalUnits, unit: expectedSupply.unit });
      else
        expect(() => supply(input)).toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(body.toLowerCase());
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("prepared use retains complete temporal qualifiers", () => {
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    eventClock: { ACM: "08:00", ACV: "20:00", CM: "08:00", CV: "20:00" },
    frequencyDefaults: { byCode: { QD: ["09:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["09:00"], "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { source: "Dissolve 1 tablet in water and drink immediately at 08:00 and 20:00 for 7 days",
      days: 7, clocks: ["08:00", "20:00"], offset: undefined },
    { source: "Dissolve 1 tablet in water and drink at 08:00 and 20:00 immediately for 7 days",
      days: 7, clocks: ["08:00", "20:00"], offset: undefined },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที เวลา 08:00 และ 20:00 เป็นเวลา 7 วัน",
      days: 7, clocks: ["08:00", "20:00"], offset: undefined },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่มเวลา 08:00 และ 20:00 ทันที เป็นเวลา 7 วัน",
      days: 7, clocks: ["08:00", "20:00"], offset: undefined },
    { source: "Dissolve 1 tablet in water and drink 30 minutes before breakfast immediately daily",
      days: 2, clocks: ["07:30"], offset: 30 },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่ม 30 นาทีก่อนอาหารเช้าทันที วันละครั้ง",
      days: 2, clocks: ["07:30"], offset: 30 },
    { source: "Dissolve 1 tablet in water and drink 30 minutes after meals immediately BID",
      days: 2, clocks: ["08:30", "20:30"], offset: 30 },
    { source: "Dissolve 1 tablet in water and drink before breakfast and before dinner immediately",
      days: 2, clocks: ["08:00", "20:00"], offset: undefined },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่มก่อนอาหารเช้าและก่อนอาหารเย็นทันที",
      days: 2, clocks: ["08:00", "20:00"], offset: undefined }
  ])("keeps the preparation and local Immediate without adding a dose: $source", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    const expected = Array.from({ length: fixture.days }, (_, day) =>
      fixture.clocks.map(clock => "2027-01-" + String(day + 1).padStart(2, "0") + "T" + clock + ":00+00:00")).flat();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.when ?? []).not.toContain(EventTiming.Immediate);
      expect(row.timing?.repeat?.offset).toBe(fixture.offset);
      if (fixture.days === 7) expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 7 });
      expect(nextDueDoses(input, { ...query, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: fixture.days, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("dissolve");
      expect(en.toLowerCase()).toContain("water");
      expect(en.match(/\bimmediately\b/giu) ?? []).toHaveLength(1);
      expect(th.match(/ทันที/gu) ?? []).toHaveLength(1);
      expect(th).not.toMatch(/ก่อนทันที|หลังทันที/u);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps an ordinary administration's separately authored zero offset", () => {
    const parsed = parseBatch("Take 1 tablet before breakfast and before dinner immediately");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(2);
      expect(rows.map(row => row.timing?.repeat?.offset)).toEqual([undefined, 0]);
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a negative use as an instruction beside the standing preparation", () => {
    const parsed = parseBatch("Dissolve 1 tablet in water BID; do not drink immediately before breakfast and before dinner");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const drink = members[0].syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "drink");
      expect(drink?.polarity).toBe(AdvicePolarity.Negate);
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("withholding weekday phrase completeness", () => {
  const en = "Take 1 tablet morning and at bedtime for 7 days; ";
  const th = "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน ";
  it.each([
    { source: th + "งดยามื้อก่อนนอนวันจันทร์ วันพุธ และวันศุกร์", days: [0, 2, 4], whole: false },
    { source: th + "งดยามื้อก่อนนอนวันจันทร์, วันพุธ และวันศุกร์", days: [0, 2, 4], whole: false },
    { source: th + "งดยามื้อก่อนนอนทุกวันจันทร์และวันพุธ", days: [0, 2], whole: false },
    { source: en + "withhold the bedtime dose every Monday and Wednesday", days: [0, 2], whole: false },
    { source: th + "งดยาวันจันทร์และวันพุธ", days: [0, 2], whole: true },
    { source: en + "hold medication Monday and Wednesday", days: [0, 2], whole: true },
    { source: th + "งดยาในวันจันทร์และวันพุธ", days: [0, 2], whole: true },
    { source: en + "hold medication on Monday and Wednesday", days: [0, 2], whole: true },
    { source: en + "withhold the bedtime dose on Monday or Wednesday", days: [], whole: false },
    { source: th + "งดยามื้อก่อนนอนวันจันทร์หรือวันพุธ", days: [], whole: false },
    { source: en + "hold your breath on Monday and Wednesday", days: [], whole: false },
    ...["", "at "].flatMap(prefix => ["and", "or"].map(connector => ({
      source: "Take 1 tablet at 08:00 and at 20:00 for 7 days; hold " + prefix + "08:00 " + connector + " 20:00 on Monday",
      days: connector === "and" ? [0] : [], whole: true, clock: "20:00"
    })))
  ])("preserves complete authored calendar and choice scope: $source", ({ source, days: excluded, whole, clock = "22:00" }) => {
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    const days = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"];
    const expected = days.flatMap((day, index) => (excluded.includes(index) ? whole ? [] : ["08:00"] : ["08:00", clock])
      .map(time => day + "T" + time + ":00+00:00"));
    const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
      eventClock: { MORN: "08:00", HS: "22:00" } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, { ...options, limit: 20 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("withholding weekday phrase completeness in selected realization", () => {
  it("keeps one complete calendar daughter and renders every weekday once", () => {
    const parsed = parseBatch("Take 1 tablet morning and at bedtime for 7 days; withhold the bedtime dose on Monday and Wednesday");
    const hold = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
      .find(action => action.predicate.semanticClass === "withhold-administration");
    const calendar = hold?.args.filter(argument => argument.role === AdviceArgumentRole.Time);
    expect(calendar).toHaveLength(1);
    expect(calendar?.[0].text).toBe("Monday and Wednesday");
    // The two projected rows divide the schedule. Only the bedtime row
    // owns this warning, so the morning row must not repeat it.
    expect(parsed.fhir).toHaveLength(2);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const original = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
      expect(members.map(member => member.excludedWeekdays)).toEqual([undefined, ["mon", "wed"]]);
      expect(members.map(member => member.syntax?.instructionGraph?.actions.filter(
        action => action.predicate.semanticClass === "withhold-administration").length ?? 0)).toEqual([0, 1]);
      const text = formatSig(input, "long", { locale: "en" }).toLowerCase();
      const actions = text.match(/withhold[^.;]*/g) ?? [];
      expect(actions).toEqual(["withhold the bedtime dose on monday and wednesday"]);
      for (const action of actions) {
        expect(action.match(/monday/g)).toHaveLength(1);
        expect(action.match(/wednesday/g)).toHaveLength(1);
      }
      expect(JSON.stringify(input)).toBe(original);
    }
  });
});


describe("complete divided-dose count constituents", () => {
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC" };
  it.each([
    { base: "Take 600 mg/day", division: "in 3 equal divided doses", frequency: 3, amount: 200, daily: 600 },
    { base: "Take 600 mg daily", division: "in 3 equal divided doses", frequency: 3, amount: 200, daily: 600 },
    { base: "Take 1000 mg daily", division: "in 2 equal divided doses", frequency: 2, amount: 500, daily: 1000 },
    { base: "Take 600 mg daily", division: "in three equal divided doses", frequency: 3, amount: 200, daily: 600 },
    { base: "Take 600 mg/day", division: "divided into 3 equal doses", frequency: 3, amount: 200, daily: 600 }
  ])("retains the complete scalar division: $base $division", ({ base, division, frequency, amount, daily }) => {
    const source = base + " " + division, parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const original = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: amount, unit: "mg" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(rows[0].route?.coding?.[0].code).toBe("26643006");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: daily * 3, unit: "mg" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(original);
    }
  });
  it.each(["2-3", "2 to 3", "two to three"])("retains an unresolved ranged division without replacing the medication amount: %s", range => {
    const source = "Take 600 mg daily in " + range + " divided doses", parsed = parseBatch(source);
    const reference = parseBatch("Take 600 mg daily").fhir[0];
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const original = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate).toEqual(reference.doseAndRate);
      expect(rows[0].timing).toEqual(reference.timing);
      expect(rows[0].route).toEqual(reference.route);
      expect(formatSig(rows, "long", { locale: "en" }).toLowerCase()).toContain("in " + range + " divided doses");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1800, unit: "mg" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(original);
    }
  });
});


describe("Thai mixed medication amounts", () => {
  it("preserves the same mixed fraction with a non-segmenting Thai provider", () => {
    const saved = listMedicationSurfaceSegmenters().find(provider => provider.locale === "th");
    expect(saved).toBeDefined();
    try {
      registerMedicationSurfaceSegmenter({
        locale: "th", script: /[ก-๙]/u,
        segment: input => [{ segment: input, index: 0 }]
      });
      const source = "กิน ๑ ๑/๒ เม็ด", parsed = parseBatch(source, { locale: "th" });
      expect(parsed.meta.leftoverText).toBeUndefined();
      expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1.5, unit: "tab" });
      expect(parsed.fhirNext.step[0].component[0].doseAndRate?.[0].doseQuantity)
        .toMatchObject({ value: 1.5, unit: "tab" });
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        expect(course.stages[0].administrations[0].amounts[0].quantity).toMatchObject({ value: 1.5, unit: "tab" });
        const repeat = course.stages[0].administrations[0].schedule?.recurrence;
        expect(repeat?.frequency).toBeUndefined();
        expect(repeat?.count).toBeUndefined();
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    } finally {
      if (saved) registerMedicationSurfaceSegmenter(saved);
    }
  });

  it.each([
    ["รับประทาน ๑ ๑/๒ เม็ด วันละครั้ง", 1.5],
    ["กิน๑เม็ดครึ่งวันละครั้ง", 1.5],
    ["รับประทาน 1 เม็ดครึ่ง วันละครั้ง", 1.5],
    ["รับประทาน 2 เม็ดครึ่ง วันละครั้ง", 2.5],
    ["รับประทานหนึ่งเม็ดครึ่งวันละครั้ง", 1.5]
  ] as const)("preserves the whole measured dose and daily supply: %s", (source, amount) => {
    const parsed = parseBatch(source, { locale: "th" }), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: amount, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: amount * 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("registered Thai post-unit fraction constituents", () => {
  it.each([
    { source: "กิน 1 เม็ดครึ่งทุก 6 ชั่วโมง", unit: "tab", repeat: { period: 6, periodUnit: "h" }, supply: 12 },
    { source: "กิน 1 เม็ดครึ่ง ทุก 6 ชั่วโมง", unit: "tab", repeat: { period: 6, periodUnit: "h" }, supply: 12 },
    { source: "กิน 1 ซองครึ่ง วันละ 2 ครั้ง", unit: "sachet", repeat: { frequency: 2, period: 1, periodUnit: "d" }, supply: 6 },
    { source: "กิน 1 ช้อนชาครึ่ง วันละ 3 ครั้ง", unit: "tsp", repeat: { frequency: 3, period: 1, periodUnit: "d" }, supply: 9 },
    { source: "กิน 1 ช้อนโต๊ะครึ่ง วันละ 2 ครั้ง", unit: "tbsp", repeat: { frequency: 2, period: 1, periodUnit: "d" }, supply: 6 }
  ])("retains the measured dose, cadence and supply: $source", ({ source, unit, repeat, supply }) => {
    const parsed = parseBatch(source, { locale: "th" }), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1.5, unit });
      expect(rows[0].timing?.repeat).toMatchObject(repeat);
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: supply, unit });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("1.5");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["นาน", "เป็นเวลา"])("keeps the full fractional dose before the course lead %s", lead => {
    const source = "กิน 1 เม็ดครึ่ง" + lead + " 5 วัน", parsed = parseBatch(source, { locale: "th" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1.5, unit: "tab" });
      expect(rows[0].timing?.repeat?.boundsDuration).toMatchObject({ value: 5, code: "d" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
    }
  });

  it("retains both authored endpoints of a fractional dose range", () => {
    const source = "กิน 1 เม็ดครึ่งถึง 2 เม็ดวันละครั้ง", parsed = parseBatch(source, { locale: "th" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0].doseRange).toMatchObject({
        low: { value: 1.5, unit: "tab" }, high: { value: 2, unit: "tab" }
      });
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
    }
  });

  it("keeps a following half hour as the event offset rather than part of the medication dose", () => {
    const source = "กิน 1 เม็ด ครึ่งชั่วโมงก่อนอาหาร วันละ 2 ครั้ง", parsed = parseBatch(source, { locale: "th" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, when: [EventTiming["Before Meal"]], offset: 30 });
    }
  });
});

describe("complete medication ranges with repeated units", () => {
  it.each([
    ["Take 1 1/2 tablets daily", 1.5, undefined],
    ["Take ≤1 3/4 tablets daily", 1.75, "<="],
    ["Take a 1/2 tablet daily", 0.5, undefined]
  ] as const)("retains one complete scalar fraction before the range construction: %s", (source, value, comparator) => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value, unit: "tab" });
      expect(course.stages[0].administrations[0].amounts?.[0].quantity?.comparator).toBe(comparator);
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
    }
  });

  it.each([
    { source: "Take 1 tablet to 2 tablets daily", low: 1, high: 2, unit: "tab" },
    { source: "Take 1.5 tabs through 2 tablets daily", low: 1.5, high: 2, unit: "tab" },
    { source: "Take half a tablet to one tablet daily", low: 0.5, high: 1, unit: "tab" },
    { source: "Take between 1 tablet and 2 tablets daily", low: 1, high: 2, unit: "tab" },
    { source: "Take 1 mL to 2 milliliters daily", low: 1, high: 2, unit: "mL" },
    { source: "กิน 1.5 เม็ดถึง 2 เม็ดวันละครั้ง", low: 1.5, high: 2, unit: "tab" },
    { source: "กิน 1 ช้อนชาครึ่งถึง 2 ช้อนชา วันละครั้ง", low: 1.5, high: 2, unit: "tsp" },
    { source: "รับประทาน ๑ ๑/๒ ถึง ๒ เม็ด วันละครั้ง", low: 1.5, high: 2, unit: "tab" },
    { source: "รับประทาน ๑ ๑/๒–๒ เม็ด วันละครั้ง", low: 1.5, high: 2, unit: "tab" },
    { source: "รับประทาน ๑ ๑/๒–๒ ๑/๒ เม็ด วันละครั้ง", low: 1.5, high: 2.5, unit: "tab" },
    { source: "รับประทาน ๑ ๑/๒ ถึง ๒ 1/2 เม็ด วันละครั้ง", low: 1.5, high: 2.5, unit: "tab" },
    { source: "Take 1 1/2 to 2 tablets daily", low: 1.5, high: 2, unit: "tab" },
    { source: "Take 1 to 1 1/2 tablets daily", low: 1, high: 1.5, unit: "tab" },
    { source: "Take 1 1/2–2 1/2 tablets daily", low: 1.5, high: 2.5, unit: "tab" },
    { source: "Take 1 1/2 tablets to 2 1/2 tablets daily", low: 1.5, high: 2.5, unit: "tab" },
    { source: "Take one and a half to two tablets daily", low: 1.5, high: 2, unit: "tab" },
    { source: "Take one to one and a half tablets daily", low: 1, high: 1.5, unit: "tab" },
    { source: "Take half a tablet to one and a half tablets daily", low: 0.5, high: 1.5, unit: "tab" },
    { source: "Take between one and a half and two tablets daily", low: 1.5, high: 2, unit: "tab" },
    { source: "กิน 1 ถึง 1 เม็ดครึ่ง วันละครั้ง", low: 1, high: 1.5, unit: "tab" }
  ])("shares one complete range across medication and selected Amount readers: $source", ({ source, low, high, unit }) => {
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    const selected = parseInstructionActions(source)[0]?.args.find(argument => argument.role === AdviceArgumentRole.Amount);
    expect(selected?.quantity).toMatchObject({ range: { low, high }, unit });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseRange).toMatchObject({
        low: { value: low, unit }, high: { value: high, unit }
      });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: high * 2, unit });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["Take 1 mg to 2 g daily", "Take 1 tablet to 2 mL daily", "Take 1 clinic-unit to 2 clinic-unit daily",
    "Take 1 tablet and 2 tablets daily"])(
    "does not invent a shared medication unit for unresolved endpoints: %s", source => {
      const parsed = parseBatch(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
        expect(rows.every(row => !row.doseAndRate?.some(component => component.doseRange))).toBe(true);
        expect(course.instruction).toBe(source);
      }
    });

  it("keeps the complete range inside its authored phase", () => {
    const source = "Take 1 tablet to 2 tablets daily for 7 days then 3 tablets daily for 2 days";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(2);
      expect(rows[0].doseAndRate?.[0].doseRange).toMatchObject({
        low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" }
      });
      expect(rows[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 3, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", durationValue: 9, durationUnit: "d" })).toMatchObject({ totalUnits: 20, unit: "tab" });
    }
  });

  it("retains independently supplied unequal endpoint units without rewriting their values", () => {
    const rows = [{ timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseRange: { low: { value: 1, unit: "mg" }, high: { value: 2, unit: "g" } } }] }];
    const original = JSON.stringify(rows);
    const course = importCanonicalCourse(rows);
    for (const input of [rows, course, JSON.parse(JSON.stringify(projectCanonicalCourse(course).fhirNext))]) {
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].doseAndRate?.[0].doseRange).toMatchObject({
        low: { value: 1, unit: "mg" }, high: { value: 2, unit: "g" }
      });
    }
    expect(JSON.stringify(rows)).toBe(original);
  });
});

describe("complete fronted and ranged withholding calendars", () => {
  const en = "Take 1 tablet morning and at bedtime for 7 days; ";
  const th = "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน ";
  it.each([
    { source: en + "on Monday and Wednesday, hold the bedtime dose", days: [0, 2], whole: false },
    { source: en + "on Monday and Wednesday, hold medication", days: [0, 2], whole: true },
    { source: en + "on Monday or Wednesday, hold the bedtime dose", days: [], whole: false },
    { source: en + "on Monday or Wednesday, hold medication", days: [], whole: true },
    { source: th + "วันจันทร์และวันพุธ งดยามื้อก่อนนอน", days: [0, 2], whole: false },
    { source: th + "วันจันทร์หรือวันพุธ งดยามื้อก่อนนอน", days: [], whole: false },
    { source: en + "hold the bedtime dose on Monday to Wednesday", days: [0, 1, 2], whole: false },
    { source: en + "hold the bedtime dose Monday to Wednesday", days: [0, 1, 2], whole: false },
    { source: en + "do not take the bedtime dose on Monday and Wednesday", days: [0, 2], whole: false },
    { source: "Take 1 tablet at 08:00 and at 20:00 for 7 days; hold at 20:00 on Monday and Wednesday",
      days: [0, 2], whole: false, clock: "20:00" }
  ])("keeps the complete directive local to its administration target: $source", ({ source, days: excluded, whole, clock = "22:00" }) => {
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    const dates = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"];
    const expected = dates.flatMap((day, index) => (excluded.includes(index) ? whole ? [] : ["08:00"] : ["08:00", clock])
      .map(time => day + "T" + time + ":00+00:00"));
    const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
      eventClock: { MORN: "08:00", HS: "22:00" } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, { ...query, limit: 20 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
  it.each([
    { source: "Take 1 tablet at 08:00 and at 20:00 for 7 days; hold at 20:00 on Monday and Wednesday", action: /hold at[^.;]*/gi, clock: true },
    { source: en + "do not take the bedtime dose on Monday and Wednesday", action: /do not take[^.;]*/gi, clock: false }
  ])("keeps one complete calendar occurrence in selected frames and wording: $source", ({ source, action, clock }) => {
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    const hold = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
      .find(frame => frame.predicate.semanticClass === "withhold-administration" || frame.polarity === AdvicePolarity.Negate);
    const calendar = hold?.args.filter(argument => argument.role === AdviceArgumentRole.Time && /Monday|Wednesday/.test(argument.text ?? ""));
    expect(calendar?.map(argument => argument.text).join(" and ")).toBe("Monday and Wednesday");
    expect(hold?.sourceText).toBe(source.slice(source.indexOf(";") + 2));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const occurrences = text.match(action) ?? [];
      expect(occurrences).toHaveLength(1);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(2);
      let targetedRows = 0;
      for (const row of rows) {
        const rowBefore = JSON.stringify(row), repeat = row.timing?.repeat;
        const ownsTarget = clock ? repeat?.timeOfDay?.[0] === "20:00:00" : repeat?.when?.[0] === "HS";
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
        const rowOccurrences = formatSig([row], "long", { locale: "en", realizationMode: "normalized" }).match(action) ?? [];
        if (ownsTarget) {
          targetedRows++;
          expect(repeat?.dayOfWeek).toEqual(["tue", "thu", "fri", "sat", "sun"]);
          expect(row.additionalInstruction).toHaveLength(1);
          expect(rowOccurrences).toHaveLength(1);
        } else {
          expect(repeat).toMatchObject(clock ? { timeOfDay: ["08:00:00"] } : { when: ["MORN"] });
          expect(repeat?.dayOfWeek).toBeUndefined();
          expect(row.additionalInstruction ?? []).toHaveLength(0);
          expect(rowOccurrences).toHaveLength(0);
        }
        expect(JSON.stringify(row)).toBe(rowBefore);
      }
      expect(targetedRows).toBe(1);
      for (const occurrence of occurrences) {
        expect(occurrence.match(/monday/gi)).toHaveLength(1);
        expect(occurrence.match(/wednesday/gi)).toHaveLength(1);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("complete cadence after governed preparation materials", () => {
  it.each([
    { cadence: "3 times daily", frequency: 3 },
    { cadence: "four times a day", frequency: 4 },
    { cadence: "3 times per day", frequency: 3 },
    { cadence: "4x/day", frequency: 4 }
  ])("preserves the anatomical target, medication cadence and supply: $cadence", ({ cadence, frequency }) => {
    const source = "Apply 1 drop after rinsing with saline to the right eye " + cadence + " for 7 days";
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site?.text?.toLowerCase()).toContain("right eye");
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "drop" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", durationValue: 7, durationUnit: "d" })).toMatchObject({ totalUnits: frequency * 7, unit: "drop" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
  it.each([
    { source: "Apply a thin layer after washing with saline to the left cheek twice daily",
      reference: "Apply a thin layer to the left cheek twice daily" },
    { source: "Apply a thin film after washing with saline to the left cheek twice daily",
      reference: "Apply a thin film to the left cheek twice daily" },
    { source: "Apply a thin coat after washing with saline to the left cheek twice daily",
      reference: "Apply a thin coat to the left cheek twice daily" },
    { source: "Apply sparingly after washing with saline to the left cheek twice daily",
      reference: "Apply sparingly to the left cheek twice daily" },
    { source: "ทาบางๆ หลังล้างด้วยน้ำเกลือ บริเวณแก้มซ้าย วันละ 2 ครั้ง",
      reference: "ทาบางๆ บริเวณแก้มซ้าย วันละ 2 ครั้ง" }
  ])("keeps a declared qualitative administration and its target around preparation: $source", ({ source, reference }) => {
    const parsed = parseBatch(source), control = parseBatch(reference), original = JSON.stringify(parsed);
    expect(control.fhir).toHaveLength(1);
    expect(control.fhir[0].site).toBeDefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site).toEqual(control.fhir[0].site);
      expect(rows[0].route).toEqual(control.fhir[0].route);
      expect(rows[0].method).toEqual(control.fhir[0].method);
      expect(rows[0].doseAndRate).toEqual(control.fhir[0].doseAndRate);
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("registered administration predicates and nominal prohibitions", () => {
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 1 };
  it.each([
    ["If you cannot swallow, inject 1 mg IM at 08:00.", "you cannot swallow", 1, "mg", "08:00"],
    ["Use 5 mL by mouth daily if you can't swallow tablets.", "you can't swallow tablets", 5, "mL", "09:00"],
    ["If you can not swallow, inject 1 mg IM at 08:00.", "you can not swallow", 1, "mg", "08:00"],
    ["If unable to swallow the capsule, use 5 mL by mouth daily.", "unable to swallow the capsule", 5, "mL", "09:00"],
    ["Use 5 mL by mouth daily if unable to swallow the capsule.", "unable to swallow the capsule", 5, "mL", "09:00"],
    ["Take 1 tablet daily; if you can't swallow the tablet, consult a doctor.", undefined, 1, "tab", "09:00"]
  ] as const)("retains the selected medication guard: %s", (source, predicate, value, unit, clock) => {
    const parsed = parseBatch(source);
    const freshR6 = JSON.parse(JSON.stringify(parsed.fhirNext)) as FhirR6DosageInstruction;
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      freshR6, JSON.parse(JSON.stringify(toFhirR5Dosages(freshR6)))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const medications = members.filter(member => member.amounts.length > 0);
      expect(medications).toHaveLength(1);
      const [member] = medications;
      for (const { start, end, text } of members.flatMap(candidate => candidate.syntax?.leftovers ?? [])) {
        // A standalone final sentence mark is not leftover medical content.
        expect({ start, end, text }).toEqual({ start: source.length - 1, end: source.length, text: "." });
        expect(source.slice(start, end)).toBe(".");
      }
      expect(member.amounts[0].quantity).toMatchObject({ value, unit });
      expect(member.asNeeded).not.toBe(true);
      const graphs = members.flatMap(candidate => candidate.syntax?.instructionGraph ? [candidate.syntax.instructionGraph] : []);
      expect(graphs.some(graph => graph.actions.some(action => action.predicate.lemma === "swallow"))).toBe(false);
      if (predicate) expect(member.predicate).toEqual({ kind: "state", name: predicate, text: predicate, expected: true });
      else {
        expect(member.predicate).toBeUndefined();
        const [graph] = graphs.filter(candidate => candidate.actions.length > 0);
        expect(graphs.flatMap(candidate => candidate.actions.map(action => action.predicate.lemma))).toEqual(["consult"]);
        expect(graph?.relations?.[0]).toMatchObject({ kind: "if", toActionIndex: 0,
          text: "if you can't swallow the tablet,", condition: { text: "you can't swallow the tablet" } });
        for (const acceptsCondition of [false, true]) {
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
            evaluateCondition: () => acceptsCondition })).toMatchObject({ totalUnits: 2, unit: "tab" });
        }
      }
      const due = [`2027-01-04T${clock}:00+00:00`];
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual(due);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual(predicate ? [] : due);
    }
  });
  it.each([
    ["gargle 15 mL for 30 seconds then spit; no food for 30 min", "food", 30],
    ["Use 1 spray twice daily; no water for 15 minutes", "water", 15]
  ] as const)("keeps the elapsed time on the named substance prohibition: %s", (source, substance, minutes) => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], actions = member.syntax?.instructionGraph?.actions ?? [];
      const warning = actions.find(action => action.predicate.lemma === "avoid");
      expect(warning?.sourceText).toBe(source.slice(source.indexOf("no ")));
      expect(warning?.args).toMatchObject([
        { role: AdviceArgumentRole.Substance, text: substance },
        { role: AdviceArgumentRole.Duration, quantity: { value: minutes, unit: "min" } }
      ]);
      if (substance === "food") {
        expect(member.amounts[0].quantity).toMatchObject({ value: 15, unit: "mL" });
        expect(member.schedule?.recurrence).toBeUndefined();
        expect(actions.map(action => action.predicate.lemma)).toEqual(["gargle", "spit", "avoid"]);
        expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
          .toMatchObject({ value: 30, unit: "s" });
      } else {
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "spray" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(4);
      }
    }
  });
  it.each([
    "Take 1 tablet daily; no eating for 30 minutes.",
    "Take 1 tablet daily; no eating or drinking for 30 minutes.",
    "Take 1 tablet daily; no eating for 30 minutes; call your doctor if nauseated."
  ])("keeps the negative activity and independent standing schedule: %s", source => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], actions = member.syntax?.instructionGraph?.actions ?? [];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toBeUndefined();
      const food = actions.filter(action => action.predicate.lemma === "eat-food" || action.predicate.lemma === "drink");
      expect(food.length).toBe(source.includes("or drinking") ? 2 : 1);
      for (const action of food) expect(action.polarity).toBe(AdvicePolarity.Negate);
      expect(food.some(action => action.args.some(argument => argument.role === AdviceArgumentRole.Duration &&
        argument.quantity?.value === 30 && argument.quantity.unit === "min"))).toBe(true);
      if (source.includes("call")) {
        const call = actions.find(action => action.predicate.lemma === "call");
        expect(call).toBeDefined();
        expect(call!.polarity).not.toBe(AdvicePolarity.Negate);
      }
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual(["2027-01-04T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
    }
  });
});

describe("selected whole manner in translated negative instructions", () => {
  it.each([
    ["Take 1 tablet daily; do not swallow the tablet whole.", "ทั้งเม็ด"],
    ["Take 1 capsule daily; do not swallow the capsule whole.", "ทั้งแคปซูล"],
    ["Take 1 tablet daily; do not swallow the tablet whole before breakfast.", "ทั้งเม็ด"],
    ["รับประทานยา 1 เม็ด วันละครั้ง; ห้ามกลืนยาเม็ดทั้งเม็ด", "ทั้งเม็ด"]
  ])("retains authored manner and negative action in both locales: %s", (source, thaiManner) => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const actions = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const swallow = actions.find(action => action.predicate.lemma === "swallow");
      expect(swallow?.polarity).toBe(AdvicePolarity.Negate);
      expect(swallow?.args.some(argument => argument.role === AdviceArgumentRole.Manner && argument.conceptId === "whole")).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("whole");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(thaiManner);
    }
  });
});


describe("registered English administration activity concerns", () => {
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  const daily = ["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"];

  it.each([
    ["If you have difficulty swallowing tablets, use 5 mL by mouth daily.", "you have difficulty swallowing tablets"],
    ["Use 5 mL by mouth daily if you have trouble swallowing tablets.", "you have trouble swallowing tablets"]
  ] as const)("attaches the complete concern to the measured schedule: %s", (source, predicate) => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.route?.coding?.[0].code).toBe(RouteCode["Oral route"]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toEqual({ kind: "state", name: predicate, text: predicate, expected: true });
      expect(member.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "swallow")).not.toBe(true);
      for (const enabled of [false, true]) {
        const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { [predicate]: enabled }) };
        expect(nextDueDoses(input, options)).toEqual(enabled ? daily : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: enabled ? 10 : 0, unit: "mL" });
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("only if " + predicate);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เฉพาะเมื่อ " + predicate);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a concern attached to Call when the standing dose is independent", () => {
    const source = "Take 1 tablet daily; if you have trouble swallowing tablets, call your doctor.";
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["call"]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0,
        text: "if you have trouble swallowing tablets," }));
      const options = { ...query, evaluateCondition: () => false };
      expect(nextDueDoses(input, options)).toEqual(daily);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });
});

describe("registered Thai administration activity guards", () => {
  it.each([
    ["หากกลืนยาลำบาก ให้รับประทาน 5 มล. วันละครั้ง", "กลืนยาลำบาก", 1],
    ["รับประทาน 5 มล. วันละครั้ง หากกลืนยาลำบาก", "กลืนยาลำบาก", 1],
    ["รับประทาน 5 mL วันละครั้ง หากกลืนยาลำบาก", "กลืนยาลำบาก", 1],
    ["รับประทาน 5 มล. วันละ 2 ครั้ง หากกลืนยาลำบาก", "กลืนยาลำบาก", 2],
    ["ถ้ากลืนยาไม่ได้ ให้รับประทาน 5 มล. วันละครั้ง", "กลืนยาไม่ได้", 1],
    ["หากกลืนยาเม็ดลำบาก ให้รับประทาน 5 มล. วันละครั้ง", "กลืนยาเม็ดลำบาก", 1],
    ["หากสูดยาลำบาก ให้รับประทาน 5 มล. วันละครั้ง", "สูดยาลำบาก", 1]
  ] as const)("keeps the selected complete activity as a medication predicate: %s", (source, predicate, frequency) => {
    const parsed = parseBatch(source);
    const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(members[0].asNeeded).not.toBe(true);
      expect(members[0].predicate).toEqual({ kind: "state", name: predicate, expected: true, text: predicate });
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual([]);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual(frequency === 1
        ? ["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]
        : ["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("only if " + predicate);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เฉพาะเมื่อ " + predicate);
    }
  });
  it.each([
    "รับประทาน 5 มล. วันละครั้ง. หากกลืนยาลำบาก ให้ปรึกษาแพทย์",
    "รับประทานยา 1 เม็ด วันละครั้ง หากกลืนยาลำบาก ให้ปรึกษาแพทย์"
  ])("leaves a separate clinical follow-up outside the standing dose guard: %s", source => {
    const parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      expect(member.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "consult")).toBe(true);
      expect(nextDueDoses(input, { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", limit: 1, evaluateCondition: () => false })).toEqual(["2027-01-04T09:00:00+00:00"]);
    }
  });
});

describe("fronted conditions with an unresolved selected consequent", () => {
  function expectGuardedWarning(graph: import("../src/types").CanonicalInstructionGraph | undefined,
    source: string, warning: string, rinse: boolean) {
    const thai = warning.startsWith("หาก");
    const when = warning.startsWith("When");
    const kind = when ? "when" : warning.startsWith("unless") ? "unless" : "if";
    const text = thai ? "หากมีอาการคลื่นไส้" : warning.slice(0, warning.indexOf(",") + 1);
    const condition = when ? { operator: "any", operands: [{ text: "nauseated" }, { text: "dizzy" }] }
      : thai ? { text: "มีอาการคลื่นไส้", coding: { code: "422587007" } }
      : { text: warning.includes("fever") ? "fever after dinner" : "nauseated" };
    expect(graph?.sourceText).toBe(source);
    expect(graph?.opaqueSpans ?? []).toEqual([]);
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(
      rinse ? ["take", "eat-food", "rinse_mouth"] : ["take", "eat-food"]);
    const [take, eat, rinseAction] = graph!.actions;
    const duration = { role: "duration", relation: "for", quantity: { value: 30, unit: "min" } };
    expect(take).toMatchObject({ polarity: "negate", args: [
      { role: "object", text: thai ? "สารเสริมคลินิก" : "unlisted adjunct" }, duration
    ] });
    expect(take.args[0].relation).toBeUndefined();
    expect(take.args[0].coding).toBeUndefined();
    expect(take.args[0].codings ?? []).toEqual([]);
    expect(eat).toMatchObject({ polarity: "negate", polaritySource: "shared", args: [duration] });
    expect(graph?.connectorSpans).toMatchObject([{
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }]);
    expect(graph?.relations).toMatchObject([0, 1].map(toActionIndex => ({ kind, text, condition, toActionIndex })));
    expect(source.slice(graph!.relations![0].span!.start, eat.span.end)).toBe(warning);
    if (rinse) expect(rinseAction.polarity).not.toBe("negate");
  }
  const end = "do not take unlisted adjunct or eat for 30 minutes";
  it.each([
    ["Take 1 tablet daily; ", "if nauseated, " + end, "", "en"],
    ["Take 1 tablet daily; ", "unless nauseated, " + end, "", "en"],
    ["Take 1 tablet daily. ", "When nauseated or dizzy, " + end, ". Rinse your mouth", "en"],
    ["Take 1 tablet daily; ", "if fever after dinner, " + end, "", "en"],
    ["รับประทาน 1 เม็ด วันละครั้ง ", "หากมีอาการคลื่นไส้ ห้ามรับประทาน สารเสริมคลินิก หรือ รับประทานอาหาร เป็นเวลา 30 นาที", "", "th"]
  ] as const)("keeps the whole unresolved warning and standing medication cadence: %s%s", (standing, warning, suffix, locale) => {
    const source = standing + warning + suffix, parsed = parseBatch(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax?.instructionGraph;
      expect(member.amounts[0].quantity.value).toBe(1);
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expectGuardedWarning(graph, source, warning, !!suffix);
      const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC" };
      expect(nextDueDoses(input, { ...query, limit: 1, evaluateCondition: () => false })).toEqual(["2027-01-04T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
      const output = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
      const expected = locale === "th"
        ? "รับประทานครั้งละ 1 เม็ด วันละครั้ง. หากมีอาการคลื่นไส้ห้ามรับประทานสารเสริมคลินิกเป็นเวลา 30 นาที และห้ามรับประทานอาหารเป็นเวลา 30 นาที."
        : "take 1 tablet orally once daily. " + warning.slice(0, warning.indexOf(",") + 1).toLowerCase() +
          " do not take unlisted adjunct for 30 minutes and do not eat food for 30 minutes" +
          (suffix ? "; rinse mouth." : ".");
      expect(output).toBe(expected);
    }
  });
  it.each(["", "; if nauseated, do not take unlisted adjunct or eat for 30 minutes"])(
    "retains independently selected activity timing and treatment-day onset: %s", suffix => {
      const source = "Take 1 tablet 30 minutes before exercise for 7 days, then 2 tablets 45 minutes before exercise from day 8" + suffix;
      const parsed = parseBatch(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const stages = importCanonicalCourse(input).stages;
        expect(stages).toHaveLength(2);
        const first = stages[0].administrations[0], second = stages[1].administrations[0];
        expect(first.amounts[0].quantity.value).toBe(1);
        expect(second.amounts[0].quantity.value).toBe(2);
        expect(first.schedule?.recurrence?.activityTiming?.[0].offset).toBe(30);
        expect(second.schedule?.recurrence?.activityTiming?.[0].offset).toBe(45);
        expect(first.schedule?.recurrence?.courseLength?.value).toBe(7);
        expect(stages[1].start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 7 } });
        expect(second.asNeeded).not.toBe(true);
        if (suffix) {
          expect(second.predicate).toBeUndefined();
          expectGuardedWarning(second.syntax?.instructionGraph, source, suffix.slice(2), false);
        }
      }
    });
});


describe("registered procedural condition families", () => {
  type Condition = import("../src/types").CanonicalInstructionCondition;
  const leaves = (condition: Condition | undefined): Array<Extract<Condition, { text: string }>> =>
    !condition ? [] : "operator" in condition ? condition.operands.flatMap(leaves) : [condition];
  const inputs = (source: string) => {
    const parsed = parseBatch(source);
    return [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))];
  };
  it.each([
    ["vomiting occurs", ["Vomiting"], ["อาเจียน"]],
    ["nausea persists or vomiting occurs", ["Nausea", "Vomiting"], ["คลื่นไส้", "อาเจียน"]],
    ["abdominal pain or dizziness occurs", ["Abdominal pain", "Dizziness"], ["ปวดท้อง", "เวียนศีรษะ"]]
  ])("retains known onset predicates and their coordination: %s", (body, names, thai) => {
    const source = "1 tab po daily; call your doctor if " + body;
    for (const input of inputs(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const edge = member.syntax?.instructionGraph?.relations.find(edge => edge.kind === "if");
      expect(leaves(edge?.condition).map(leaf => leaf.normalized)).toEqual(names);
      expect(leaves(edge?.condition).every(leaf => Boolean(leaf.coding?.code))).toBe(true);
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      for (const term of thai) expect(text).toContain(term);
      expect(text).not.toMatch(/vomiting|nausea|abdominal pain|dizziness|occurs/iu);
      expect(member.predicate).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([
    ["rash and swelling persist", ["persists", "persists"]],
    ["rash persists and swelling persists", ["persists", "persists"]],
    ["rash and swelling", [undefined, undefined]]
  ])("retains the selected persistence scope: %s", (body, aspects) => {
    const source = "1 tab po daily; stop if " + body;
    for (const input of inputs(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const edge = member.syntax?.instructionGraph?.relations.find(edge => edge.kind === "if");
      expect(edge?.condition).toMatchObject({ operator: "all" });
      expect(leaves(edge?.condition).map(leaf => leaf.aspect)).toEqual(aspects);
      expect(member.predicate).toBeUndefined();
      expect(member.schedule?.recurrence?.frequency).toBe(1);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([
    { body: "spotting and abdominal pain persist", firstConcept: "spotting-unspecified-site",
      aspects: ["persists", "persists"], thai: "ยังมีเลือดออกกะปริดกะปรอย" },
    { body: "spotting persists and abdominal pain persists", firstConcept: "spotting-unspecified-site",
      aspects: ["persists", "persists"], thai: "ยังมีเลือดออกกะปริดกะปรอย" },
    { body: "menstrual bleeding continues and abdominal pain persists", firstConcept: "menstruation-continuing",
      aspects: [undefined, "persists"], thai: "ยังมีประจำเดือนอยู่" }
  ])("preserves registered nominal and finite aspect scope: $body", ({ body, firstConcept, aspects, thai }) => {
    const source = "1 tab po daily; stop if " + body;
    for (const input of inputs(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const condition = member.syntax?.instructionGraph?.relations.find(edge => edge.kind === "if")?.condition;
      const parts = leaves(condition);
      expect(condition).toMatchObject({ operator: "all" });
      expect(parts.map(leaf => leaf.aspect)).toEqual(aspects);
      expect(parts[0].conceptId).toBe(firstConcept);
      // The aspect belongs to the selected symptom, not a cognitive finding.
      for (const part of parts) {
        expect(part.components?.some(component => component.coding?.code === "130965009") ?? false).toBe(false);
      }
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1 });
      expect(member.predicate).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(thai); expect(text).toContain("ยังปวดท้อง");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("retains a known predicate beside the existing opaque source control", () => {
    const source = "1 tab po daily; call your doctor if nausea persists or amber signal";
    for (const input of inputs(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const edge = course.stages[0].administrations[0].syntax?.instructionGraph?.relations.find(edge => edge.kind === "if");
      expect(edge?.condition).toMatchObject({ operator: "any" });
      const parts = leaves(edge?.condition);
      expect(parts[0]).toMatchObject({ normalized: "Nausea", aspect: "persists" });
      expect(parts[1]).toMatchObject({ text: "amber signal" });
      expect(parts[1].coding).toBeUndefined();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("คลื่นไส้"); expect(th).toContain("amber signal");
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([
    ["systolic blood pressure", "sbp", "mmHg"], ["SBP", "sbp", "mmHg"],
    ["BP", "bp", "mmHg"], ["glucose", "glucose", "mg/dL"]
  ])("preserves registered observation identity without guessing a subtype: %s", (name, expected, unit) => {
    const source = "1 tab po daily; do not take if " + name + " is below 90 " + unit;
    for (const input of inputs(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const predicate = course.stages[0].administrations[0].predicate;
      expect(predicate).toMatchObject({ kind: "not", condition: {
        kind: "measurement", name: expected, operation: "lt", value: 90, unit
      } });
      if (expected === "sbp") expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("SBP < 90 mmHg");
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
  });
});

// Retained original witnesses from owner22683/22684, with independent dose/guard/Call oracles.
describe("bounded bedtime medication references and phone follow-up", () => {
  const fixtures = [
  {
    "id": "en-control",
    "source": "Take 1 tablet in the morning and 2 tablets at bedtime for 2 days.",
    "rule": "none",
    "followUp": null
  },
  {
    "id": "en-or",
    "source": "Take 1 tablet in the morning and 2 tablets at bedtime for 2 days. If pulse is below 60 or systolic BP is below 100, do not take the bedtime dose and call the clinic.",
    "rule": "or",
    "followUp": "call"
  },
  {
    "id": "en-and",
    "source": "Take 1 tablet in the morning and 2 tablets at bedtime for 2 days. If pulse is below 60 and systolic BP is below 100, do not take the bedtime dose and call the clinic.",
    "rule": "and",
    "followUp": "call"
  },
  {
    "id": "th-control",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน",
    "rule": "none",
    "followUp": null
  },
  {
    "id": "th-or",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน ถ้าชีพจรต่ำกว่า 60 หรือความดันตัวบนต่ำกว่า 100 ให้งดยาก่อนนอนและโทรติดต่อคลินิก",
    "rule": "or",
    "followUp": "call"
  },
  {
    "id": "th-and",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน ถ้าชีพจรต่ำกว่า 60 และความดันตัวบนต่ำกว่า 100 ให้งดยาก่อนนอนและโทรติดต่อคลินิก",
    "rule": "and",
    "followUp": "call"
  },
  {
    "id": "en-or-at-bedtime",
    "source": "Take 1 tablet in the morning and 2 tablets at bedtime for 2 days. If pulse is below 60 or systolic BP is below 100, do not take it at bedtime and call the clinic.",
    "rule": "or",
    "followUp": "call"
  },
  {
    "id": "th-or-contact",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน ถ้าชีพจรต่ำกว่า 60 หรือความดันตัวบนต่ำกว่า 100 ให้งดยาก่อนนอนและติดต่อคลินิก",
    "rule": "or",
    "followUp": "contact"
  },
  {
    "id": "th-or-phone",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน ถ้าชีพจรต่ำกว่า 60 หรือความดันตัวบนต่ำกว่า 100 ให้งดยาก่อนนอนและโทรหาคลินิก",
    "rule": "or",
    "followUp": "call"
  },
  {
    "id": "th-or-no-call",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน ถ้าชีพจรต่ำกว่า 60 หรือความดันตัวบนต่ำกว่า 100 ให้งดยาก่อนนอน",
    "rule": "or",
    "followUp": null
  },
  {
    "id": "en-or-omitted-object",
    "source": "Take 1 tablet in the morning and 2 tablets at bedtime for 2 days. If pulse is below 60 or systolic BP is below 100, do not take at bedtime and call the clinic.",
    "rule": "or",
    "followUp": "call"
  },
  {
    "id": "en-or-product-object",
    "source": "Take 1 tablet in the morning and 2 tablets at bedtime for 2 days. If pulse is below 60 or systolic BP is below 100, do not take the medication at bedtime and call the clinic.",
    "rule": "or",
    "followUp": "call"
  },
  {
    "id": "en-or-pronoun-no-call",
    "source": "Take 1 tablet in the morning and 2 tablets at bedtime for 2 days. If pulse is below 60 or systolic BP is below 100, do not take it at bedtime.",
    "rule": "or",
    "followUp": null
  },
  {
    "id": "en-or-call-first",
    "source": "Take 1 tablet in the morning and 2 tablets at bedtime for 2 days. If pulse is below 60 or systolic BP is below 100, call the clinic and do not take it at bedtime.",
    "rule": "or",
    "followUp": "call"
  },
  {
    "id": "th-or-call-first",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน ถ้าชีพจรต่ำกว่า 60 หรือความดันตัวบนต่ำกว่า 100 ให้โทรติดต่อคลินิกและงดยาก่อนนอน",
    "rule": "or",
    "followUp": "call",
    "followUpFirst": true
  }
];
  it.each(fixtures)("retains the selected bedtime guard and separate follow-up: $id", fixture => {
    const parsed = parseBatch(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => ({ value: member.amounts?.[0]?.quantity?.value,
        unit: member.amounts?.[0]?.quantity?.unit }))).toEqual([
        { value: 1, unit: "tab" }, { value: 2, unit: "tab" }
      ]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([
        [EventTiming.Morning], [EventTiming["Before Sleep"]]
      ]);
      expect(members.every(member => member.route?.coding?.[0]?.code === "26643006")).toBe(true);
      expect(members.every(member => member.schedule?.recurrence?.courseLength?.value === 2)).toBe(true);
      expect(members[0].predicate).toBeUndefined();
      if (fixture.rule === "none") expect(members[1].predicate).toBeUndefined();
      else expect(members[1].predicate).toMatchObject({
        kind: "not", condition: { kind: fixture.rule === "and" ? "all" : "any" }
      });
      const graphs = members.map(member => member.syntax?.instructionGraph).filter(Boolean);
      const followUps = graphs.flatMap(graph => graph!.actions
        .map((action, index) => ({ action, relations: graph!.relations.filter(relation => relation.toActionIndex === index) }))
        .filter(value => ["call", "contact"].includes(value.action.predicate.lemma)));
      if (fixture.followUpFirst) {
        expect(followUps).toHaveLength(1);
        const held = graphs.flatMap(graph => graph!.actions)
          .find(action => action.predicate.semanticClass === "withhold-administration");
        expect(held).toBeDefined();
        expect(followUps[0].action.span.end).toBeLessThan(held!.span.start);
        expect(members.flatMap(member => member.syntax?.leftovers ?? [])).toHaveLength(0);
      }
      if (fixture.followUp) {
        expect(followUps.length).toBeGreaterThan(0);
        for (const { action, relations } of followUps) {
          expect(action.predicate.lemma).toBe(fixture.followUp);
          expect(action.predicate.codings?.some(coding => coding.system === "http://snomed.info/sct" &&
            coding.code === "420942008") ?? false).toBe(fixture.followUp === "call");
          expect(action.polarity).not.toBe(AdvicePolarity.Negate);
          expect(action.args.some(argument => argument.conceptId === "clinic")).toBe(true);
          expect(relations.some(relation => relation.kind === "if")).toBe(true);
          expect(relations.some(relation => relation.kind === "then")).toBe(false);
        }
      } else expect(followUps).toEqual([]);
      for (const [pulse, sbp] of [[60, 100], [59, 100], [60, 99], [59, 99], [61, 101]]) {
        const hold = fixture.rule === "or" ? pulse < 60 || sbp < 100
          : fixture.rule === "and" ? pulse < 60 && sbp < 100 : false;
        const options = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z",
          timeZone: "UTC", limit: 12, eventClock: { MORN: "08:00", HS: "22:00" },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { pulse, sbp, "ชีพจร": pulse, "ความดันตัวบน": sbp }) };
        const expected = ["2026-01-05", "2026-01-06"].flatMap(day =>
          (hold ? ["08:00"] : ["08:00", "22:00"]).map(clock => day + "T" + clock + ":00+00:00"));
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 3, durationUnit: "d" }))
          .toMatchObject({ totalUnits: hold ? 2 : 6, unit: "tab" });
      }
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        if (fixture.source.includes("the bedtime dose")) {
          expect(text).toContain(locale === "en" ? "the bedtime dose" : "ยามื้อก่อนนอน");
          if (locale === "th") expect(text).not.toContain("the bedtime dose");
        }
        if (fixture.source.includes("take it at bedtime")) {
          expect(text).toContain(locale === "en" ? "take it at bedtime" : "รับประทานยานี้ก่อนนอน");
          expect(text).not.toMatch(/take on it|บนit|\bit\b(?=.*ก่อนนอน)/u);
          const reference = graphs.flatMap(graph => graph!.actions)
            .find(action => action.polarity === AdvicePolarity.Negate)?.args
            .find(argument => argument.text === "it");
          expect(reference).toMatchObject({ text: "it", normalized: "it", i18n: { en: "it", th: "ยานี้" } });
          expect(reference?.conceptId).toBeUndefined();
          expect(reference?.coding).toBeUndefined();
        }
        if (fixture.id === "en-or-product-object")
          expect(text).not.toMatch(/take on product|บนผลิตภัณฑ์/u);
        if (fixture.followUp) {
          expect(text.toLowerCase()).toContain(locale === "en" ? fixture.followUp : "ติดต่อ");
          expect(text).not.toMatch(/do not (?:call|contact)|ห้ามติดต่อ/iu);
        }
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("registered guard boundaries and fractional endpoints", () => {

it.each([
    { source: "If SBP > 160 do call your doctor", administration: false,
      condition: { kind: "measurement", name: "sbp", operation: "gt", value: 160 } },
    { source: "If SBP > 160 please give 5 mL", administration: true,
      condition: { kind: "measurement", name: "sbp", operation: "gt", value: 160 } },
    { source: "If SBP > 160 do give 5 mL", administration: true,
      condition: { kind: "measurement", name: "sbp", operation: "gt", value: 160 } },
    { source: "If temperature is over 38 C please call your doctor", administration: false,
      condition: { kind: "measurement", name: "temperature", operation: "gt", value: 38, unit: "C" } },
    { source: "If temperature is over 38 C please give 5 mL", administration: true,
      condition: { kind: "measurement", name: "temperature", operation: "gt", value: 38, unit: "C" } }
  ])("separates a procedural consequent from an administration: $source", ({ source, administration, condition }) => {
    const parsed = parseBatch(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.asNeeded).toBeFalsy();
      expect(member.schedule?.recurrence?.anchors ?? []).toHaveLength(0);
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      if (administration) {
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
        expect(member.predicate).toMatchObject(condition);
        expect(() => calculateTotalUnits({
          dosage: input, durationValue: 2, durationUnit: "d",
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC"
        })).toThrow(/no executable frequency or dosing time/u);
      } else {
        expect(member.amounts ?? []).toHaveLength(0);
        expect(member.predicate).toBeUndefined();
        expect(member.syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
          predicate: expect.objectContaining({ lemma: "call" })
        }));
        expect(member.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: 0,
          condition: expect.objectContaining({ measurement: expect.objectContaining(condition) })
        }));
      }
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("directional bedtime withholding target ownership", () => {
  it.each(["after", "at"] as const)("keeps the authored %s bedtime limit distinct from the selected dose", relation => {
    const source = "Take 1 tablet at bedtime. If dizzy, do not take it " + relation + " bedtime.";
    const parsed = parseBatch(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.anchors).toEqual([EventTiming["Before Sleep"]]);
      expect(members[0].route?.coding?.[0]?.code).toBe("26643006");
      if (relation === "after") expect(members[0].predicate).toBeUndefined();
      else expect(members[0].predicate).toMatchObject({
        kind: "not", condition: { kind: "state", name: "dizzy", expected: true }
      });
      const graph = members[0].syntax!.instructionGraph!;
      const action = graph.actions.find(frame => frame.polarity === AdvicePolarity.Negate)!;
      expect(action.predicate.lemma).toBe("take");
      expect(action.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, normalized: "HS",
        relation: relation === "after" ? AdviceRelation.After : AdviceRelation.On
      }));
      expect(graph.relations?.some(edge => edge.kind === AdviceRelation.If)).toBe(true);
      for (const dizzy of [false, true]) {
        const options = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z",
          timeZone: "UTC", limit: 2, eventClock: { HS: "22:00" },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy }) };
        const withheld = relation === "at" && dizzy;
        expect(nextDueDoses(input, options)).toEqual(withheld ? [] :
          ["2026-01-05T22:00:00+00:00", "2026-01-06T22:00:00+00:00"]);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: withheld ? 0 : 2, unit: "tab" });
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("If dizzy, do not take it " + relation + " bedtime");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (relation === "after") {
        expect(th).toContain("ห้ามรับประทาน"); expect(th).toContain("หลังนอน");
        // An unbound target retains its authored reference rather than gaining
        // the medication label that belongs to a complete dose-target binding.
        const reference = action.args.find(argument => argument.text === "it")!;
        expect(reference.coding).toBeUndefined(); expect(reference.i18n).toBeUndefined();
      } else expect(th).toContain("ห้ามรับประทานยานี้ก่อนนอน");
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("object and result state under a retention directive", () => {
  it.each(["Do not ever", "Don’t ever", "Never ever", "Must not ever"])(
    "keeps open inside the prohibition for %s", async prefix => {
      const source = prefix + " leave the cap open";
      const options: ParseOptions = { locale: "en" };
      for (const parsed of [parseBatch(source, options), await parseBatchAsync(source, options)]) {
        for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
          const input = JSON.parse(JSON.stringify(value)), before = JSON.stringify(input);
          const member = importCanonicalCourse(input).stages[0].administrations[0];
          const graph = member.syntax!.instructionGraph!;
          expect(graph.sourceText).toBe(source);
          expect(graph.actions).toMatchObject([{
            predicate: { lemma: "leave" }, polarity: AdvicePolarity.Negate, force: "warning",
            args: [{ role: AdviceArgumentRole.Object, text: "the cap" },
              { role: AdviceArgumentRole.Result, text: "open", span: { start: source.length - 4, end: source.length } }]
          }]);
          const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          if (prefix === "Must not ever") expect(english).toMatch(/^Must not(?: ever)? leave the cap open[.]$/u);
          else expect(english).toBe(source + ".");
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
            .toMatch(/^ห้าม[^;]*the capเปิดอยู่[.]$/u);
          expect(member.amounts).toBeUndefined();
          expect(member.schedule).toBeUndefined();
          expect(nextDueDoses(input, { orderedAt: "2026-01-02T00:00:00Z", from: "2026-01-02T00:00:00Z",
            timeZone: "UTC", limit: 2 })).toEqual([]);
          expect(JSON.stringify(input)).toBe(before);
        }
      }
    }
  );

  it("keeps the duration on the prohibited state", () => {
    const source = "Do not leave the cap open for 10 minutes";
    const parsed = parseBatch(source);
    for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(value));
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.actions).toMatchObject([{
        predicate: { lemma: "leave" }, polarity: AdvicePolarity.Negate,
        args: [{ role: AdviceArgumentRole.Object, text: "the cap" }, { role: AdviceArgumentRole.Result, text: "open" },
          { role: AdviceArgumentRole.Duration, quantity: { value: 10, unit: "min" } }]
      }]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source + ".");
    }
  });

  it("preserves a separate affirmative opening command", () => {
    const parsed = parseBatch("Do not leave the cap open. Open the bottle.");
    for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(value));
      const actions = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["leave", "open"]);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[0].args[1]).toMatchObject({ role: AdviceArgumentRole.Result, text: "open" });
      expect(actions[1].polarity).toBeUndefined();
      expect(actions[1].args[0]).toMatchObject({ role: AdviceArgumentRole.Container, text: "the bottle" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not leave the cap open; open the bottle.");
    }
  });
});

describe("displaced activity followed by an independent finite course", () => {
  it.each([
    ["Take 1 tablet 30 minutes before exercise for 7 days", 1, 30, 7, "d"],
    ["Take 1 capsule 15 minutes after exercise for 2 weeks", 1, 15, 2, "wk"],
    ["Inhale 2 puffs 15 minutes before exercise for 3 days", 2, 15, 3, "d"],
  ] as const)("preserves the actual amount, event offset and course: %s", (source, amount, offset, duration, unit) => {
    const parsed = parseBatch(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const value of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const stages = importCanonicalCourse(value).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const member = stages[0].administrations[0];
      expect(member.amounts[0].quantity.value).toBe(amount);
      expect(member.schedule?.recurrence?.activityTiming?.[0].offset).toBe(offset);
      const course = member.schedule?.recurrence?.courseLength;
      expect(course?.value).toBe(duration);
      expect(course?.code ?? course?.unit).toBe(unit);
    }
  });
});

describe("registered event offsets before an independent finite course", () => {
  it.each([
    ["Take 1 tablet 30 minutes before dinner for 7 days", "ACV", 30, 7, "d"],
    ["Take 1 capsule 15 minutes after breakfast for 2 weeks", "PCM", 15, 2, "wk"],
  ] as const)("preserves the amount and both distinct timing arguments: %s", (source, anchor, offset, duration, unit) => {
    const parsed = parseBatch(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const value of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const stages = importCanonicalCourse(value).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(1);
      const member = stages[0].administrations[0];
      expect(member.amounts[0].quantity.value).toBe(1);
      expect(member.schedule?.recurrence).toMatchObject({ anchors: [anchor], offset });
      const course = member.schedule?.recurrence?.courseLength;
      expect(course?.value).toBe(duration);
      expect(course?.code ?? course?.unit).toBe(unit);
    }
  });
});

describe("independent measured sentences with bound event offsets", () => {
  it("retains all written amounts and the separate Course on each clause", () => {
    const amounts = [1, 2, 3, 4, 5, 6, 7, 8];
    const source = amounts.map(amount =>
      `Take ${amount} ${amount === 1 ? "tablet" : "tablets"} 30 minutes before dinner for 7 days`).join(". ");
    const parsed = parseBatch(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(administrations.map(member => member.amounts[0].quantity.value)).toEqual(amounts);
      for (const member of administrations) {
        const recurrence = member.schedule?.recurrence;
        expect(recurrence).toMatchObject({ anchors: ["ACV"], offset: 30 });
        expect(recurrence?.courseLength?.value).toBe(7);
        expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("d");
      }
    }
  });
});
