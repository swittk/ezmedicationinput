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

  it.each([
    ["08:00", "at 8 a.m.", "8 a.m."],
    ["08:00", "@ 08:00", "08:00"],
    ["08:00:30", "at 08:00:30", "08:00:30"]
  ] as const)("retains the measured offset before the complete point-time label %s / %s", (normalized, label, anchor) => {
    const time = { role: AdviceArgumentRole.Time, text: normalized, normalized,
      relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" }, i18n: { en: label, th: normalized } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" }, span: { start: 0, end: 0 }, sourceText: "",
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }, time] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject(time);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic 15 minutes before " + anchor + (anchor.endsWith(".") ? "" : "."));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("โทรติดต่อคลินิก15 นาทีก่อน" + normalized + ".");
      expect(nextDueDoses(input, query)).toEqual([]); expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" })).toThrow();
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

});


describe("FULL621388 imported clock precision and supplied-Time controls", () => {
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };

  it.each([
    ["08:00", "08:00:00", "08:00:00", false],
    ["08:00", "08:00:00.000", "08:00:00.000", false],
    ["08:00:00.5", "08:00:00.500", "08:00:00.500", false],
    ["08:00:30.125", "08:00:30.125", "08:00:30.125", false],
    ["08:00:30", "08:00", "08:00", true, "15 minutes before 08:00:30", "15 นาทีก่อน08:00:30"],
    ["08:00:00.5", "08:00:00.125", "08:00:00.125", true],
    ["08:00:00", "08:00", "08:00", false],
    ["08:00:30", "08:00:30", "08:00:30", false],
    ["08:00", "15 minutes before 8 a.m.", "15 นาทีก่อน08:00", true],
    ["CM", "Breakfast", "อาหารเช้า", false],
    ["CM", "breakfast", "อาหารเช้า", false],
    ["CM", "15 minutes before breakfast", "15 นาทีก่อนอาหารเช้า", true]
  ] as const)("preserves the offset with %s and supplied label %s", (normalized, en, th, complete, expectedEn, expectedTh) => {
    const time = { role: AdviceArgumentRole.Time, text: normalized, normalized,
      relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" }, i18n: { en, th } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
      span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic",
          i18n: { en: "the clinic", th: "คลินิก" } }, time
      ] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!] };
    for (const input of [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject(time);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic " + (expectedEn ?? (complete ? en : "15 minutes before " + en)) + (en.endsWith(".") ? "" : "."));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("โทรติดต่อคลินิก" + (expectedTh ?? (complete ? th : "15 นาทีก่อน" + th)) + ".");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toThrow(/prescribed quantity per administration is missing/);
      expect(input).toStrictEqual(before);
    }
  });

});
