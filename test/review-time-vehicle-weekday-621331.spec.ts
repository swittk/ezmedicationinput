import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirDayOfWeek, FhirPeriodUnit,
  calculateTotalUnits, formatSig, getInstructionActionLocaleAdapter, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, registerInstructionActionLocaleAdapter,
  toDosageDetails, toFhirR5Dosages, type AdviceFrame, type FhirDosage
} from "../src/index";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 7 };

function clockOrEventRow(normalized: string, en?: string, th?: string): FhirDosage {
  const time = { role: AdviceArgumentRole.Time, text: normalized, normalized,
    relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" },
    ...(en === undefined && th === undefined ? {} : { i18n: { ...(en === undefined ? {} : { en }), ...(th === undefined ? {} : { th }) } }) };
  const frame: AdviceFrame = { force: AdviceForce.Sequence,
    predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
    span: { start: 0, end: 0 }, sourceText: "", args: [
      { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }, time
    ] };
  return { extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
}

function wireViews(row: FhirDosage) {
  return [importCanonicalCourse(fresh([row])), fresh([row]), fresh(toDosageDetails([fresh(row)]))];
}

describe("FULL621331 registered Time, locative Container and weekday positions", () => {
  it.each([
    ["the evening meal", "อาหารเย็น", false],
    ["evening meal", "อาหารเย็น", false],
    ["The Evening Meal", "อาหารเย็น", false],
    ["15 minutes before the evening meal", "15 นาทีก่อนอาหารเย็น", true],
    ["the evening meal at home", "อาหารเย็นที่บ้าน", false]
  ] as const)("retains complete measured Time for the supplied event label %s", (en, th, complete) => {
    const row = clockOrEventRow("CV", en, th);
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject({
        role: AdviceArgumentRole.Time, normalized: "CV", relation: AdviceRelation.Before,
        quantity: { value: 15, unit: "min" }, i18n: { en, th }
      });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic " + (complete ? en : "15 minutes before " + en) + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("โทรติดต่อคลินิก" + (complete ? th : "15 นาทีก่อน" + th) + ".");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toThrow(/prescribed quantity per administration is missing/);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["declined", "omitted", "complete", "accepted"] as const)(
    "keeps the measured clock when directTime is %s", mode => {
      for (const locale of ["en", "th"] as const) {
        const original = getInstructionActionLocaleAdapter(locale);
        const supplied = mode === "complete";
        const expected = mode === "accepted" ? locale === "en" ? "provider-selected time" : "เวลาที่ผู้ให้บริการเลือก"
          : locale === "en" ? "15 minutes before 08:00" : "15 นาทีก่อน08:00";
        registerInstructionActionLocaleAdapter({ ...original, directTime: mode === "omitted" ? undefined :
          () => mode === "accepted" ? expected : undefined });
        try {
          const row = clockOrEventRow("08:00", supplied ? "15 minutes before 08:00" : undefined,
            supplied ? "15 นาทีก่อน08:00" : undefined);
          for (const input of wireViews(row)) {
            const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
            expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject({
              relation: AdviceRelation.Before, normalized: "08:00", quantity: { value: 15, unit: "min" }
            });
            expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
              .toBe((locale === "en" ? "Call the clinic " : "โทรติดต่อคลินิก") + expected + ".");
            expect(nextDueDoses(input, query)).toEqual([]);
            expect(input).toStrictEqual(before);
          }
        } finally { registerInstructionActionLocaleAdapter(original); }
      }
    });

  it.each([
    ["Sprinkle the granules into a cup", AdviceArgumentRole.Container, "cup"],
    ["Sprinkle into a cup", AdviceArgumentRole.Container, "cup"],
    ["Sprinkle the granules into applesauce", AdviceArgumentRole.Material, "applesauce"]
  ] as const)("retains the complete selected locative companion: %s", (source, role, nominal) => {
    const options = { instructionConceptMap: {
      "the granules": { code: "clinic-granules", role: AdviceArgumentRole.Theme, display: "granules", i18n: { en: "granules", th: "ยาแกรนูล" } },
      "a cup": { code: "clinic-cup", role: AdviceArgumentRole.Container, display: "a cup", i18n: { en: "a cup", th: "ถ้วย" } }
    } };
    const optionsBefore = structuredClone(options), parsed = parseSig(source, options), parsedBefore = structuredClone(parsed);
    expect(options).toStrictEqual(optionsBefore);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      const action = member.syntax!.instructionGraph!.actions.find(frame => frame.predicate.lemma === "sprinkle")!;
      const target = action.args.find(argument => argument.role === role)!;
      expect(target).toMatchObject({ role, relation: AdviceRelation.Into });
      expect(target.text).toContain(nominal);
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(nominal === "cup" ? /into (?:a )?cup/i : /into applesauce/i);
      expect(en.match(new RegExp(nominal, "g"))).toHaveLength(1);
      if (nominal === "cup") {
        expect(th).toMatch(/(?:เข้าไปใน|ลงใน|ใน)ถ้วย/u);
        expect(th.match(/ถ้วย/gu)).toHaveLength(1);
      } else { expect(th).toContain("applesauce"); expect(th.match(/applesauce/g)).toHaveLength(1); }
      if (source.includes("granules")) { expect(en).toContain("granules"); expect(action.args.some(argument => argument.role === AdviceArgumentRole.Theme)).toBe(true); }
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(parsedBefore);
  });

  it.each([undefined, 5] as const)("keeps weekly Monday-Friday positions with frequency %s", frequency => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { ...(frequency === undefined ? {} : { frequency }), period: 1, periodUnit: FhirPeriodUnit.Week,
        dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday, FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday],
        timeOfDay: ["08:00:00"] } },
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
        extension: [{ url: "day", valueCode: "sat" }, { url: "day", valueCode: "sun" }] }]
    };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "wk", dayOfWeek: ["mon", "tue", "wed", "thu", "fri"] });
      expect(member.schedule?.recurrence?.frequency).toBe(frequency);
      expect(member.excludedWeekdays).toEqual(["sat", "sun"]);
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        for (const day of style === "short" ? ["Mon", "Tue", "Wed", "Thu", "Fri"]
          : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) expect(en).toContain(day);
        for (const day of ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์"]) expect(th).toContain(day);
        expect(en).toContain("except"); expect(th).toContain("ยกเว้น");
        expect(en).toContain("except Saturday and Sunday");
        expect(th).toMatch(/ยกเว้นวันเสาร์\s*และ\s*วันอาทิตย์/u);
        if (frequency === 5) {
          expect(en).toContain(style === "short" ? "5x/1wk" : "5 times weekly");
          expect(en).toMatch(style === "short" ? /08:00/u : /8:00 am/u);
          expect(th).toMatch(/สัปดาห์ละ\s*5\s*ครั้ง/u);
          expect(th).toContain("08:00");
          expect(en).not.toMatch(/(?:5|five) (?:times|doses) (?:daily|(?:each|per) day)|5x\/d/iu);
          expect(th).not.toMatch(/วันละ\s*5\s*ครั้ง/u);
        }
      }
      expect(input).toStrictEqual(before);
    }
  });

  it("keeps the ordinary daily complement wording", () => {
    const source = "Take 1 tablet daily except Saturday and Sunday", parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("daily"); expect(en).toContain("except Saturday and Sunday"); expect(en).not.toContain("Monday");
      expect(th).toContain("วันละครั้ง"); expect(th).toMatch(/ยกเว้นวันเสาร์\s*และ\s*วันอาทิตย์/u); expect(th).not.toContain("จันทร์");
      expect(input).toStrictEqual(before);
    }
  });
});


describe("FULL622901 weekly clock observation", () => {
  it("B11 retains the weekly weekday clock without an authored frequency", () => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { period: 1, periodUnit: FhirPeriodUnit.Week,
        dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday, FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday],
        timeOfDay: ["08:00:00"] } },
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
        extension: [{ url: "day", valueCode: "sat" }, { url: "day", valueCode: "sun" }] }]
    };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({
        period: 1, periodUnit: "wk", clocks: ["08:00:00"], dayOfWeek: ["mon", "tue", "wed", "thu", "fri"]
      });
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.excludedWeekdays).toEqual(["sat", "sun"]);
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(en).toMatch(style === "short" ? /08:00/u : /8:00 am/u);
        expect(th).toContain("08:00");
        for (const day of style === "short" ? ["Mon", "Tue", "Wed", "Thu", "Fri"]
          : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) expect(en).toContain(day);
        for (const day of ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์"]) expect(th).toContain(day);
        expect(en).toContain("except Saturday and Sunday");
        expect(th).toMatch(/ยกเว้นวันเสาร์\s*และ\s*วันอาทิตย์/u);
      }
      expect(input).toStrictEqual(before);
    }
  });
});
