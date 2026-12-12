import { describe, expect, it } from "vitest";
import {
  AdvicePolarity, AdviceRelation, FhirDayOfWeek, FhirPeriodUnit,
  areDosagesEquivalent, calculateTotalUnits, compareDosages, evaluateMedicationCondition,
  formatSig, fromFhirDosage, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toDosageDetails,
  toFhirR5Dosages, type FhirDosage, type FhirExtension, type FormatOptions, type FhirR6DosageInstruction
} from "../src";

const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext
] as const;
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" },
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

describe("FULL6292439675 guarded instructions and comparison status", () => {
  it("B12 gives the positive gargle instruction with the pain indication in Thai", () => {
    const parsed = parseSig("Gargle 10 mL BID for 30 seconds if pain");
    const original = structuredClone(parsed), native = parsed.meta.canonical.course!;
    const projected = projectCanonicalCourse(native);
    for (const input of [native, toFhirR5Dosages(projected.fhirNext), projected.fhirNext]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.asNeeded).toBe(true);
      expect(member.syntax?.prn?.reason?.coding).toMatchObject({ system: "http://snomed.info/sct", code: "22253000" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toMatch(/^(?:ปัจจุบัน:\s*)?กลั้วคอ\s*10\s*มิลลิลิตร[^.;\n]*ใช้เมื่อปวด(?=[.;]|$)/u);
      expect(th).not.toMatch(/ห้าม|ไม่ใช้|งด|เว้นแต่/u);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  const fresh = <T>(value: unknown): T => structuredClone(value) as T;
  const wireViews = (row: FhirDosage) => [
    importCanonicalCourse([structuredClone(row)]), [structuredClone(row)], toDosageDetails([structuredClone(row)])
  ];
  const base = (): FhirDosage => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
  });
  const weekdayRow = (): FhirDosage => ({
    ...base(), maxDosePerAdministration: { value: 2, unit: "tab" },
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"],
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday, FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday] } },
    extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
      extension: [{ url: "day", valueCode: "sat" }, { url: "day", valueCode: "sun" }] }],
    modifierExtension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-conditional-dose",
      extension: [{ url: "predicate", extension: [
        { url: "kind", valueCode: "measurement" }, { url: "name", valueString: "sbp" },
        { url: "operation", valueCode: "gt" }, { url: "value", valueDecimal: 100 },
        { url: "text", valueString: "SBP > 100" }
      ] }] }]
  });

  // Compact defaults state the dose without a verb. Long defaults must direct its use.
  function expectAffirmativeDose(text: string, locale: "en" | "th", style: "short" | "long") {
    if (locale === "en") {
      expect(text).toMatch(style === "long" ? /^(?:use|take)\s+1\s+tablet\b/iu : /^1\s+tab\b/iu);
      expect(text).not.toMatch(/\b(?:no|not|hold|omit|skip|avoid|unless|never|withhold)\b|n['’]t\b/iu);
    } else {
      expect(text).toMatch(style === "long" ? /^(?:ใช้|รับประทาน)(?:ครั้งละ)?\s*1\s*เม็ด/u : /^1\s*เม็ด/u);
      expect(text).not.toMatch(/ไม่|งด|ห้าม|เว้นแต่|อย่า/u);
    }
  }

  it.each(["en", "th"] as const)("B13 keeps the affirmative dose and pressure guard in %s callback defaults", locale => {
    const guard = locale === "en"
      ? /\b(?:if|when)\s+(?:systolic\s+(?:BP|blood pressure)|SBP)\s*(?:is\s+)?(?:>|over|above|greater\s+than)\s*100(?=\s*(?:except Saturday and Sunday\s*)?(?:[;.]|$)(?!\d))/iu
      : /(?:เมื่อ|ถ้า)\s*(?:SBP|ความดัน(?:โลหิต)?(?:ตัวบน|ซิสโตลิก))\s*(?:>|มากกว่า)\s*100(?=\s*(?:ยกเว้นวันเสาร์\s*และ\s*วันอาทิตย์\s*)?(?:[;.]|$)(?!\d))/u;
    const positive = locale === "en" ? "if SBP > 100" : "เมื่อ SBP > 100";
    expect(positive).toMatch(guard);
    expect(positive.replace("100", "1000")).not.toMatch(guard);
    expect(positive + (locale === "en" ? " and below 150" : " และต่ำกว่า 150")).not.toMatch(guard);
    expect(locale === "en" ? "if SBP is not over 100" : "เมื่อ SBP ไม่มากกว่า 100").not.toMatch(guard);
    for (const input of wireViews(weekdayRow())) {
      const before = structuredClone(input); let calls = 0;
      const result = formatSig(input, "long", { locale, realizationMode: "roundtrip",
        i18n: { formatLong(context) {
          calls++;
          const defaults = [context.defaultText, context.formatDefault("long"), context.formatDefault("short")];
          for (const [index, text] of defaults.entries()) {
            expectAffirmativeDose(text, locale, index === 2 ? "short" : "long");
            expect(text).toMatch(guard);
            expect(text).toContain(locale === "en" ? "Saturday" : "เสาร์");
            expect(text).toContain(locale === "en" ? "Sunday" : "อาทิตย์");
            expect(text).toMatch(locale === "en"
              ? /maximum per administration:\s*2\s+(?:tab|tablets?)(?:\s|[.;]|$)/iu
              : /สูงสุดต่อครั้ง:\s*2\s*เม็ด(?:\s|[.;]|$)/u);
          }
          return context.formatDefault("short");
        } } });
      expect(calls).toBe(1); expect(result).toMatch(guard);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["en", "th"] as const)("B13 keeps both default styles complete and caller results exact in %s", locale => {
    for (const capped of [true, false]) {
      const original = weekdayRow();
      const row: FhirDosage = {
        ...original,
        maxDosePerAdministration: capped ? original.maxDosePerAdministration : undefined,
        modifierExtension: [...original.modifierExtension!, {
          url: "urn:ezmedicationinput:StructureDefinition:medication-excluded-calendar-dates",
          extension: [{ url: "date", valueDate: "2027-02-03" }]
        }]
      };
      const before = structuredClone(row);
      const options = { locale, realizationMode: "roundtrip" as const };
      const short = formatSig(row, "short", options), long = formatSig(row, "long", options);
      for (const text of [short, long]) {
        expect(text.match(/SBP > 100/gu)).toHaveLength(1);
        expect(text.match(/2027-02-03/gu)).toHaveLength(1);
        expect(text.match(locale === "en" ? /Saturday and Sunday/gu : /เสาร์\s*และ\s*วันอาทิตย์/gu)).toHaveLength(1);
        expect(text.includes(locale === "en" ? "maximum per administration" : "สูงสุดต่อครั้ง")).toBe(capped);
      }
      for (const result of [undefined, "", "Clinic-selected wording."]) {
        const calls: string[] = [];
        const callback: FormatOptions = { ...options, i18n: {
          formatShort(context) {
            calls.push(context.style);
            expect(context.defaultText).toBe(short);
            expect(context.formatDefault("long")).toBe(long);
            return result ?? context.formatDefault("long");
          },
          formatLong(context) {
            calls.push(context.style);
            expect(context.defaultText).toBe(long);
            expect(context.formatDefault("short")).toBe(short);
            return result ?? context.formatDefault("short");
          }
        } };
        expect(formatSig(row, "short", callback)).toBe(result ?? long);
        expect(formatSig(row, "long", callback)).toBe(result ?? short);
        const imported = fromFhirDosage(row, callback);
        expect(imported.shortText).toBe(result ?? long);
        expect(imported.longText).toBe(result ?? short);
        expect(calls).toEqual(["short", "long", "short", "long"]);
        expect(row).toStrictEqual(before);
      }
    }
  });

  type Field = FhirExtension;
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const dose = () => ({ timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });
  const independent = (fields: Field[]): FhirR6DosageInstruction => fresh({ step: [{ component: [{
    ...dose(), condition: [{ text: "Monitoring", extension: [
      group("urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic", group("predicate", ...fields))
    ] }]
  }] }] });
  function compare(left: FhirR6DosageInstruction, right: FhirR6DosageInstruction,
    expected: "equivalent" | "different" | "indeterminate") {
    const before = structuredClone([left, right]);
    for (const input of [left, right])
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeDefined();
    for (const [a, b] of [[left, right], [right, left]]) {
      const comparison = compareDosages(a, b);
      expect(comparison.differences.some(difference => difference.reason === "input")).toBe(false);
      expect(comparison.status).toBe(expected);
      expect(areDosagesEquivalent(a, b)).toBe(expected === "equivalent");
    }
    expect([left, right]).toStrictEqual(before);
  }

  it("B14 distinguishes a changed threshold from unresolved annotation", () => {
    function measured(reordered: boolean, threshold = 90, annotated = false) {
      const value: Field = { url: "value", valueDecimal: threshold, ...(annotated ? { id: "clinic-reading" } : {}) };
      const unit = str("unit", "mmHg"), label = "low systolic pressure";
      return independent([code("kind", "state"), str("name", label), str("text", label),
        { url: "expected", valueBoolean: true }, group("wording", code("role", "condition"), str("text", label),
          group("measurement", str("name", "sbp"), code("operation", "lt"),
            reordered ? unit : value, str("text", label), reordered ? value : unit))]);
    }
    compare(measured(false), measured(false, 95), "different");
    compare(measured(false), measured(true, 90, true), "indeterminate");
    compare(measured(false), measured(true), "equivalent");
  });

  it("B14 distinguishes all from any even when fields move", () => {
    const operand = (name: string) => group("conditions", code("kind", "state"), str("name", name),
      str("text", name), { url: "expected", valueBoolean: true });
    const a = operand("dizziness"), b = operand("nausea");
    compare(independent([code("kind", "all"), a, b]), independent([a, b, code("kind", "all")]), "equivalent");
    compare(independent([code("kind", "all"), a, b]), independent([a, b, code("kind", "any")]), "different");
  });

  it.each([
    { target: "at least 45 minutes", held: 60 },
    { target: "at most 45 minutes", held: 30 },
    { target: "1 hour", held: 60 }
  ])("B15 withholds the selected breakfast option only if dizzy for $target", ({ target, held }) => {
    const source = "Take 1 tablet 30 minutes or 1 hour before breakfast. If dizzy, hold the dose " + target + " before breakfast.";
    const parsed = parseSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      for (const member of members) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const offset = member.schedule!.recurrence!.offset!, choice = member.choice!;
        if (offset === held) expect(member.predicate).toMatchObject({
          kind: "not", condition: { kind: "state", name: "dizzy", expected: true }
        });
        else expect(member.predicate).toBeUndefined();
        for (const dizzy of [false, true]) {
          const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { dizzy }) };
          const omitted = dizzy && offset === held, clock = offset === 30 ? "07:30" : "07:00";
          expect(nextDueDoses(input, options)).toEqual(omitted ? [] :
            ["01", "02", "03", "04"].map(day => "2027-01-" + day + "T" + clock + ":00+00:00"));
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
            .toMatchObject({ totalUnits: omitted ? 0 : 2, unit: "tab" });
        }
      }
      // The withholding instruction belongs only to the selected meal option.
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const prefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
        expect(text.split(prefix)).toHaveLength(2);
        expect(text.startsWith(prefix)).toBe(true);
        const branches = text.slice(prefix.length).split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
        expect(branches).toHaveLength(2);
        // Only the held option contains two clauses. Require a single balanced
        // group and leave its polarity and conditional wording intact.
        const alternatives = branches.map((branch, index) => {
          if ((index ? 60 : 30) !== held) {
            expect(branch).not.toMatch(/[()]/u);
            return branch;
          }
          const group = (index ? /^\(([^()]+)\)\.$/u : /^\(([^()]+)\)$/u).exec(branch);
          expect(group).not.toBeNull();
          return group![1];
        });
        expect(alternatives).toHaveLength(2);
        expect(alternatives[0]).toMatch(locale === "en" ? /30\s+minutes?\b/iu : /30\s*นาที/u);
        expect(alternatives[1]).toMatch(locale === "en" ? /(?:1\s+hour|60\s+minutes?)\b/iu : /(?:1\s*ชั่วโมง|60\s*นาที)/u);
        for (const [index, option] of alternatives.entries()) {
          const dizziness = locale === "en" ? /\bdizz(?:y|iness)\b/iu : /เวียนศีรษะ/u;
          if ((index ? 60 : 30) === held) {
            expect(option).toMatch(dizziness);
            expect(option).toMatch(locale === "en" ? /\b(?:unless|hold|omit|skip)\b|only if\s+not/iu : /เว้นแต่|งด|ห้าม|เฉพาะเมื่อไม่/u);
            if (locale === "en") {
              const holdIfDizzy = /(?:^|[.;])\s*(?:hold|omit|skip)\b[^.;\n]*\b(?:if|when)\s+(?:you\s+(?:are|feel|have)\s+)?dizz(?:y|iness)\s*(?=[.;]|$)/iu;
              const takeUnlessDizzy = /(?:^|[.;])\s*(?:take|use)\s+1\s+tablet\b[^.;\n]*\b(?:unless|only if\s+not)\s+dizz(?:y|iness)\s*(?=[.;]|$)/iu;
              expect("Hold the dose 1 hour before breakfast if dizzy.").toMatch(holdIfDizzy);
              expect("Hold the dose 1 hour before breakfast if not dizzy.").not.toMatch(holdIfDizzy);
              expect("Do not take 1 tablet unless dizzy.").not.toMatch(takeUnlessDizzy);
              expect(holdIfDizzy.test(option) || takeUnlessDizzy.test(option)).toBe(true);
              expect(option).not.toMatch(/\b(?:hold|omit|skip)\b[^.;\n]*\b(?:if|when)\s+not\s+dizz(?:y|iness)\b/iu);
            } else expect(option).toMatch(
              /(?:(?:งด|ห้าม|อย่า|ไม่)รับประทาน[^.;\n]*(?:ถ้า|หาก|เมื่อ)|รับประทาน[^.;\n]*(?:เว้นแต่|เฉพาะเมื่อไม่))[^.;\n]*เวียนศีรษะ/u);
            expect(option).not.toMatch(locale === "en"
              ? /\b(?:hold|omit|skip)\b[^.;\n]*\bunless\b[^.;\n]*\bdizz(?:y|iness)\b/iu
              : /(?:งด|ห้าม|อย่า|ไม่)รับประทาน[^.;\n]*เว้นแต่[^.;\n]*เวียนศีรษะ/u);
          } else expect(option).not.toMatch(dizziness);
        }
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  for (const tail of [", otherwise please call your doctor", ", call your doctor"]) {
    it("B17 preserves the affirmative call" + tail, () => {
      const alternative = tail.includes("otherwise");
      const source = "Rinse 10 mL twice daily for 30 seconds if sore throat" + tail;
      for (const input of views(parseSig(source))) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        const graph = member.syntax!.instructionGraph!;
        const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
        expect(call).toBeGreaterThanOrEqual(0);
        expect(graph.actions[call].polarity).not.toBe(AdvicePolarity.Negate);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        const positiveCall = graph.relations?.some(relation =>
          relation.kind === AdviceRelation.If && relation.toActionIndex === call &&
          relation.condition && !("operator" in relation.condition) && relation.condition.text === "sore throat");
        expect(Boolean(positiveCall)).toBe(!alternative);
        if (alternative) {
          expect(member.asNeeded).toBe(true);
          const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          expect(english).toMatch(/\botherwise\s*[,;:]?\s*(?:please\s+)?call\s+your\s+doctor\b/iu);
        } else expect(member.asNeeded).not.toBe(true);
        expect(input).toStrictEqual(before);
      }
    });
  }
});
