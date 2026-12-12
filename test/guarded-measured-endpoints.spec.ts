import { ParserState } from "../src/parser-state";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { doseLexicalRule, methodLexicalRule, selectedDoseArgumentBinding } from "../src/hpsg/rules/core-rules";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";
import type { MedicationCondition } from "../src";

const pressure = "ถ้าความดันตัวบนต่ำกว่า 90";
const morning = pressure + " ให้กิน 1 เม็ดทุกเช้า 7 วัน";
const evening = "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน";
const from = "2027-01-04T00:00:00Z";
const query = {
  from, orderedAt: from, timeZone: "UTC", limit: 4, eventClock: { MORN: "08:00", EVE: "18:00" },
  durationValue: 1, durationUnit: FhirPeriodUnit.Day, evaluateCondition: () => true
};

function views(text: string, locale = "th") {
  const result = parseSig(text, { locale });
  const full = toFhirR5Dosages(result.fhir, result.course);
  return [result.meta.canonical.course, result.fhir, result.fhirNext, full].map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["กิน 3 เม็ดก่อนนอน", "จะดีขึ้นหรือกิน 3 เม็ด"],
  ["กิน 2 เม็ดทุกเย็น", "จะดีขึ้นหรือกิน 2 เม็ดทุกเย็น"]
])("keeps the competing Until extents bound to their own Method and Amount before choosing %s",
  (next, longResult) => {
    const source = morning + "หรือจนกว่าจะดีขึ้นหรือ" + next;
    const options = { locale: "th" };
    const tokens = tokenize(source, options);
    const context: HpsgClauseContext = {
      state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source, options), options,
      limit: tokens.length, dateSpans: [], clinicalCache: {},
      deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
    };
    const index = (text: string) => tokens.findIndex(t => t.sourceStart === source.indexOf(text));
    const methods = methodLexicalRule().match(context, index("กิน"));
    const amounts = doseLexicalRule().match(context, index("1 เม็ด"));
    const results = proceduralActionLexicalRule().match(context, index("จนกว่า"));
    for (const text of ["จะดีขึ้น", longResult]) {
      const result = results.find(s => s.synsem.valence.instructionActions?.some(a =>
        a.args.some(arg => arg.role === "result" && arg.relation === "until" && arg.text === text)));
      const action = result?.synsem.valence.instructionActions?.[0];
      expect(action).toBeDefined();
      expect(methods.some(s => s.synsem.valence.instructionActions?.[0] === action)).toBe(true);
      const owner = prepareInstructionCandidates(context).actions.find(a => a.frame === action);
      expect(owner).toBeDefined();
      expect(amounts.some(s => selectedDoseArgumentBinding(context, s.synsem.head.dose,
        s.tokens[0].sourceStart, s.tokens[s.tokens.length - 1].sourceEnd, s.span.start, owner
      )?.actionBinding?.frame === action)).toBe(true);
    }
  });

it.each([
  ["th", morning, "หรือจนกว่าจะดีขึ้น", evening],
  ["en", "If SBP < 90, take 1 tablet every morning for 7 days", "or until symptoms improve",
    "If pulse < 60, take 2 tablets every evening for 3 days"]
])("places an alternative Until criterion on its own measured administration in %s", (locale, first, end, next) => {
  const guarded = first + (locale === "th" ? "" : " ") + end;
  for (const dosage of views(guarded + "; " + next, locale)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      predicate: { kind: "measurement", operation: "lt", value: 90 },
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      phaseEnd: { anchor: "unresolved", description: end }
    });
    expect(rows[1]).toMatchObject({
      predicate: { kind: "measurement", operation: "lt", value: 60 },
      amounts: [{ quantity: { value: 2, unit: "tab" } }]
    });
    expect(rows[1].phaseEnd).toBeUndefined();
    for (const row of rows) expect(row.choice).toBeUndefined();
    expect(() => nextDueDoses(dosage, query)).toThrow(/RelativeTime/);
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(/RelativeTime/);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/RelativeTime/);
  }
});

it.each(["ทางปาก", "เฉพาะ"])("keeps independent measured schedules through %s", modifier => {
  const text = morning.replace("ทุก", modifier + "ทุก") + "; " + evening;
  for (const dosage of views(text)) {
    for (const [sbp, pulse, expected] of [[89, 59, 3], [90, 59, 2], [89, 60, 1], [90, 60, 0]]) {
      const evaluateCondition = (predicate: MedicationCondition) => predicate.kind === "measurement" &&
        predicate.operation === "lt" && (predicate.name === "sbp" ? sbp : pulse) < predicate.value;
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition }).totalUnits).toBe(expected);
    }
  }
});

it.each([["en", "If SBP < 90"], ["th", pressure], ["th", morning.replace("ทุก", "xxyzทุก")]])(
  "never makes a clinical scalar the dose of an incomplete %s guard", (locale, text) => {
    for (const dosage of views(text, locale)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      for (const row of rows) {
        expect(row.amounts?.length ?? 0).toBe(0);
        expect(row.target).toBeUndefined();
      }
      expect(nextDueDoses(dosage, query)).toEqual([]);
    }
  });

it("does not lend the incomplete first command's morning or duration to its independent successor", () => {
  for (const dosage of views(morning.replace("ทุก", "xxyzทุก") + "; " + evening)) {
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-04T18:00:00+00:00", "2027-01-05T18:00:00+00:00", "2027-01-06T18:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(2);
    expect(nextDueDoses(dosage, { ...query, evaluateCondition: () => false })).toEqual([]);
  }
});

it("keeps a separately authored amount even when equal to a predicate or duration value", () => {
  for (const value of [90, 7]) {
    const parsed = parseSig(morning.replace("1 เม็ด", value + " เม็ด"), { locale: "th" });
    expect(parsed.fhir[0]).toMatchObject({
      condition: [{ valueQuantity: { value: 90 } }],
      doseAndRate: [{ doseQuantity: { value } }],
      timing: { repeat: { boundsDuration: { value: 7 } } }
    });
  }
});

it.each([
  ["หรือกิน 3 เม็ดก่อนนอน", "HS", 3, false],
  ["หรือกิน 2 เม็ดทุกเย็น", "EVE", 2, false],
  ["หรือกิน 3 เม็ดก่อนนอน", "HS", 3, true],
  ["หรือกิน 3 เม็ดทุกเช้า", "MORN", 3, true]
] as const)("keeps %s as a measured alternative after the Until result (%s, %i, separate guard %s)",
  (other, anchor, amount, separate) => {
    const criterion = "หรือจนกว่าจะดีขึ้น";
    const text = morning + criterion + other + (separate ? "; " + evening : "");
    for (const dosage of views(text)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(separate ? 3 : 2);
      const [first, second, independent] = rows;
      expect(first).toMatchObject({
        predicate: { kind: "measurement", name: "sbp", operation: "lt", value: 90 },
        amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { anchors: ["MORN"], courseLength: { value: 7 } } },
        phaseEnd: { anchor: "unresolved", description: criterion }
      });
      expect(second).toMatchObject({
        predicate: { kind: "measurement", name: "sbp", operation: "lt", value: 90 },
        amounts: [{ quantity: { value: amount, unit: "tab" } }],
        schedule: { recurrence: { anchors: [anchor] } }
      });
      expect(second.phaseEnd).toBeUndefined();
      expect(second.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(first.choice!.groupId).toEqual(second.choice!.groupId);
      expect(first.choice!.branchId).not.toEqual(second.choice!.branchId);
      if (separate) {
        expect(independent).toMatchObject({
          predicate: { kind: "measurement", operation: "lt", value: 60 },
          amounts: [{ quantity: { value: 2, unit: "tab" } }],
          schedule: { recurrence: { anchors: ["EVE"], courseLength: { value: 3 } } }
        });
        expect(independent.choice).toBeUndefined();
      }
      const clocks = { ...query.eventClock, HS: "22:00" };
      const choice = second.choice!;
      const selected = { ...query, eventClock: clocks, limit: separate ? 2 : 1,
        alternativeChoices: { [choice.groupId]: choice.branchId } };
      const due = nextDueDoses(dosage, selected);
      const expected = separate ? (anchor === "MORN" ? ["08:00", "18:00"] : ["18:00", "22:00"])
        : [anchor === "HS" ? "22:00" : "18:00"];
      expect(due).toEqual(expected.map(time => "2027-01-04T" + time + ":00+00:00"));
      expect(calculateTotalUnits({ ...selected, dosage }).totalUnits).toBe(amount + (separate ? 2 : 0));
      expect(() => nextDueDoses(dosage, { ...selected,
        alternativeChoices: { [choice.groupId]: first.choice!.branchId } })).toThrow(/RelativeTime/);
    }
  });

it.each(["กิน 3 เม็ดได้", "กิน 3 เม็ดไม่ได้", "กินยา 3 เม็ดได้"])(
  "retains a measured ability predicate in the unresolved endpoint (%s)", ability => {
    const criterion = "หรือจนกว่าจะดีขึ้นหรือ" + ability;
    for (const dosage of views(morning + criterion)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        predicate: { kind: "measurement", operation: "lt", value: 90 },
        amounts: [{ quantity: { value: 1, unit: "tab" } }],
        phaseEnd: { anchor: "unresolved", description: criterion }
      });
      expect(rows[0].choice).toBeUndefined();
      expect(() => nextDueDoses(dosage, query)).toThrow(/RelativeTime/);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/RelativeTime/);
    }
  });

it.each([
  ["th", morning, evening, "หรือกิน 3 เม็ดทุกเช้า", "08:00"],
  ["th", morning, evening, "หรือกิน 3 เม็ดก่อนนอน", "22:00"],
  ["en", "If SBP < 90, take 1 tablet every morning for 7 days",
    "If pulse < 60, take 2 tablets every evening for 3 days", " or take 3 tablets every morning", "08:00"]
])("keeps both measured choices independent, even at the same clock (%s %s, %s, %s)",
  (locale, first, second, option, time) => {
    for (const dosage of views(first + option + "; " + second + option, locale)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 3, 2, 3]);
      expect(rows.map(r => r.schedule?.recurrence?.courseLength?.value)).toEqual([7, undefined, 3, undefined]);
      const [a, b, c, d] = rows.map(row => row.choice!);
      expect(a.groupId).toEqual(b.groupId);
      expect(c.groupId).toEqual(d.groupId);
      expect(a.groupId).not.toEqual(c.groupId);
      for (const [pressureChoice, pressureUnits] of [[a, 1], [b, 3]] as const) {
        for (const [pulseChoice, pulseUnits] of [[c, 2], [d, 3]] as const) {
          const selected = { ...query, dosage, limit: 2, eventClock: { ...query.eventClock, HS: "22:00" },
            alternativeChoices: { [a.groupId]: pressureChoice.branchId, [c.groupId]: pulseChoice.branchId } };
          const clocks = [pressureUnits === 1 ? "08:00" : time, pulseUnits === 2 ? "18:00" : time];
          expect(nextDueDoses(dosage, selected)).toEqual(
            clocks.sort().map(clock => from.slice(0, 11) + clock + ":00+00:00"));
          for (const [sbp, pulse] of [[89, 59], [90, 59], [89, 60], [90, 60]]) {
            const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" &&
              p.operation === "lt" && (p.name === "sbp" ? sbp : pulse) < p.value;
            const units = (sbp < 90 ? pressureUnits : 0) + (pulse < 60 ? pulseUnits : 0);
            expect(calculateTotalUnits({ ...selected, evaluateCondition }).totalUnits).toBe(units);
          }
        }
      }
    }
  });
