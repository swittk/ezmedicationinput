import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirDayOfWeek, FhirPeriodUnit,
  calculateTotalUnits, formatSig, getInstructionActionLocaleAdapter, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse, registerInstructionActionLocaleAdapter,
  type CanonicalCourse,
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

function expectPositiveWeekdays(en: string, th: string, style: "short" | "long") {
  const [days] = en.split(/\bexcept\b/iu), [thaiDays] = th.split("ยกเว้น");
  for (const day of style === "short" ? ["Mon", "Tue", "Wed", "Thu", "Fri"]
    : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) expect(days).toContain(day);
  for (const day of ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์"]) expect(thaiDays).toContain(day);
  expect(days).not.toMatch(/\b(?:sat(?:urday)?|sun(?:day)?)s?\b/iu);
  expect(thaiDays).not.toMatch(/เสาร์|อาทิตย์/u);
}

function expectWeekendExclusion(en: string, th: string) {
  expect(en.split(/\bexcept\b/iu).slice(1)).toEqual([expect.stringMatching(/^\s*Saturday and Sunday\.?$/u)]);
  expect(th.split("ยกเว้น").slice(1)).toEqual([expect.stringMatching(/^\s*วันเสาร์\s*และ\s*วันอาทิตย์\.?$/u)]);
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
      if (source.includes("granules")) {
        expect(en).toContain("granules");
        expect(th).toMatch(nominal === "cup" ? /ยาแกรนูล[^.;]*(?:เข้าไปใน|ลงใน|ใน)ถ้วย/u : /ยาแกรนูล[^.;]*applesauce/u);
        expect(action.args.some(argument => argument.role === AdviceArgumentRole.Theme)).toBe(true);
      }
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
        expectPositiveWeekdays(en, th, style);
        expect(en).toContain("except"); expect(th).toContain("ยกเว้น");
        expectWeekendExclusion(en, th);
        if (style === "long") {
          expect(en).toContain(frequency === undefined ? "Thursday or Friday" : "Thursday and Friday");
          expect(th).toContain(frequency === undefined ? "วันพฤหัสบดี หรือ วันศุกร์" : "วันพฤหัสบดี และ วันศุกร์");
          if (frequency === undefined) {
            expect(en).toMatch(/Monday, Tuesday, Wednesday, Thursday,? or Friday/iu);
            expect(th).toMatch(/วันจันทร์[\s,]+วันอังคาร[\s,]+วันพุธ[\s,]+วันพฤหัสบดี\s+หรือ วันศุกร์/u);
          }
          if (frequency === 5) {
            expect(en).toMatch(/Monday, Tuesday, Wednesday, Thursday,? and Friday/iu);
            expect(th).toMatch(/วันจันทร์[\s,]+วันอังคาร[\s,]+วันพุธ[\s,]+วันพฤหัสบดี\s+และ วันศุกร์/u);
          }
        }
        if (frequency === undefined) {
          expect(en).toContain(style === "short" ? "Q1WK" : "once weekly");
          expect(th).toContain("สัปดาห์ละครั้ง");
        } else {
          expect(en).toContain(style === "short" ? "5x/1wk" : "5 times weekly");
          expect(en.match(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?\b/giu))
            .toEqual([style === "short" ? "08:00" : "8:00 am"]);
          expect(th).toMatch(/สัปดาห์ละ\s*5\s*ครั้ง/u);
          expect(th.match(/\d{1,2}:\d{2}(?::\d{2})?/gu)).toEqual(["08:00"]);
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
      expect(en).toContain("daily"); expect(en).not.toContain("Monday");
      expect(th).toContain("วันละครั้ง"); expect(th).not.toContain("จันทร์");
      expectWeekendExclusion(en, th);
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
        expect(en.match(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?\b/giu))
          .toEqual([style === "short" ? "08:00" : "8:00 am"]);
        expect(th.match(/\d{1,2}:\d{2}(?::\d{2})?/gu)).toEqual(["08:00"]);
        expectPositiveWeekdays(en, th, style);
        expectWeekendExclusion(en, th);
      }
      expect(input).toStrictEqual(before);
    }
  });
});


import { evaluateMedicationCondition as q623425Evaluate, type CanonicalInstructionGraph as Q623425Graph } from "../src/index";

function q623425ParsedViews(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
}

function q623425ConditionRow(kind: "text-separate" | "text-contained" | "activity-stock" | "activity-translated" | "activity-cleaning"): FhirDosage {
  const activity = kind.startsWith("activity"), cleaning = kind === "activity-cleaning";
  const timingText = activity ? "30 minutes after " + (cleaning ? "cleaning" : "breakfast") : "after breakfast";
  const source = "If dizziness " + timingText + ", call the clinic.";
  const timingStart = source.indexOf(timingText), actionStart = source.indexOf("call");
  const contained = kind === "text-contained";
  const graph: Q623425Graph = {
    sourceText: source, sourceLocale: "en",
    actions: [{ force: AdviceForce.Instruction,
      predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }],
      span: { start: actionStart, end: source.length - 1 }, sourceText: "call the clinic" }],
    relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
      span: { start: 0, end: contained ? source.indexOf(",") : 12 },
      ...(activity ? { condition: { role: AdviceArgumentRole.Condition, text: "dizziness", normalized: "dizziness",
        coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
        i18n: { en: "dizziness", th: "เวียนศีรษะ" } } } : { text: contained ? source.slice(0, source.indexOf(",")) : "If dizziness" }),
      conditionTiming: {
        role: activity ? AdviceArgumentRole.Activity : AdviceArgumentRole.Time,
        text: cleaning ? "cleaning" : "breakfast", normalized: cleaning ? "cleaning" : "CM",
        relation: AdviceRelation.After, ...(activity ? { quantity: { value: 30, unit: "min" } } : {}),
        ...(kind === "activity-translated" ? { i18n: { en: "the morning meal", th: "มื้อเช้า" } } :
          cleaning ? { i18n: { en: "cleaning", th: "ทำความสะอาด" } } : {}),
        sourceId: "q623425-condition-time",
        sourceExtensions: [{ url: "urn:clinic:condition-time-note", valueString: "complete original timing" }],
        span: { start: timingStart, end: source.indexOf(",") }
      } }]
  };
  const extension = buildInstructionGraphExtension(graph)!;
  const timing = extension.extension?.find(field => field.url === "graphRelation")
    ?.extension?.find(field => field.url === "conditionTiming");
  expect(timing?.extension).toContainEqual({ url: "urn:clinic:condition-time-note", valueString: "complete original timing" });
  return { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    extension: [extension] };
}

describe("FULL623425 selected timing ownership", () => {
  it.each([
    ["08:00:30.5", "08:00:30.500"],
    ["08:00:30.500", "08:00:30.5"]
  ])("I02 matches equivalent fractional clocks %s and %s", (first, selected) => {
    const source = "Take 2 tablets at " + first + " and 20:00 for 3 days, then reduce the " +
      selected + " dose to 1 tablet for 2 days";
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of q623425ParsedViews(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      expect(course.stages[1].administrations).toHaveLength(2);
      const due = nextDueDosesDetailed(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2
      });
      expect(due.map(item => ({ at: Date.parse(item.time), amount: item.administration.amounts[0].quantity?.value })))
        .toEqual([{ at: Date.parse("2027-01-04T08:00:30.500Z"), amount: 1 },
          { at: Date.parse("2027-01-04T20:00:00Z"), amount: 2 }]);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it.each(["text-separate", "text-contained"] as const)("I05 retains text-only condition timing: %s", kind => {
    const row = q623425ConditionRow(kind), saved = structuredClone(row);
    for (const input of wireViews(row)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const relation = course.stages[0].administrations[0].syntax!.instructionGraph!.relations![0];
      expect(relation.condition).toBeUndefined();
      expect(relation.conditionTiming).toMatchObject({
        role: AdviceArgumentRole.Time, normalized: "CM", relation: AdviceRelation.After,
        sourceId: "q623425-condition-time",
        sourceExtensions: expect.arrayContaining([{ url: "urn:clinic:condition-time-note", valueString: "complete original timing" }])
      });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("after breakfast"); expect(en.match(/breakfast/gu)).toHaveLength(1);
      if (kind === "text-separate") {
        expect(en).toMatch(/if dizziness after breakfast,\s*call the clinic/iu);
        expect(th).toMatch(/ถ้าเวียนศีรษะ\s*หลังอาหารเช้า\s*ให้โทรติดต่อคลินิก/u);
        expect(th.match(/อาหารเช้า/gu)).toHaveLength(1);
      } else {
        expect(th).toMatch(/If dizziness after breakfast\s*ให้โทรติดต่อคลินิก/iu);
        expect(th.match(/breakfast/gu)).toHaveLength(1);
      }
      expect(nextDueDoses(input, { ...query, limit: 2, eventClock: { CM: "08:00" },
        frequencyDefaults: { byFrequency: { "freq:1/d": ["11:00"] } }
      })).toStrictEqual(["2027-01-04T11:00:00+00:00", "2027-01-05T11:00:00+00:00"]);
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(saved);
  });

  it.each(["activity-stock", "activity-translated", "activity-cleaning"] as const)(
    "B06 retains the measured Activity anchor: %s", kind => {
      const row = q623425ConditionRow(kind), saved = structuredClone(row);
      const enAnchor = kind === "activity-translated" ? "the morning meal" : kind === "activity-cleaning" ? "cleaning" : "breakfast";
      const thAnchor = kind === "activity-translated" ? "มื้อเช้า" : kind === "activity-cleaning" ? "ทำความสะอาด" : "อาหารเช้า";
      for (const input of wireViews(row)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages[0].administrations[0].syntax!.instructionGraph!.relations![0].conditionTiming)
          .toMatchObject({ role: AdviceArgumentRole.Activity, quantity: { value: 30, unit: "min" },
            relation: AdviceRelation.After, sourceId: "q623425-condition-time",
            sourceExtensions: expect.arrayContaining([{ url: "urn:clinic:condition-time-note", valueString: "complete original timing" }]) });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("30 minutes after " + enAnchor); expect(en).not.toMatch(/\bCM\b/u);
        expect(th).toContain("30 นาทีหลัง" + thAnchor); expect(th).not.toMatch(/\bCM\b/u);
        expect(en.split(enAnchor)).toHaveLength(2); expect(th.split(thAnchor)).toHaveLength(2);
        const enCondition = en.match(/\bif\s+([^.!?;]*?),\s*(?:then\s+)?call the clinic\b/iu)?.[1];
        expect(enCondition).toMatch(/\bdizz(?:iness|y)\b/iu);
        expect(enCondition).toContain("30 minutes after " + enAnchor);
        const thCondition = th.match(/(?:ถ้า|หาก|เมื่อ)([^.!?;]*?)(?:[,，]\s*)?ให้โทรติดต่อคลินิก/u)?.[1];
        expect(thCondition).toContain("เวียนศีรษะ");
        expect(thCondition).toContain("30 นาทีหลัง" + thAnchor);
        expect(nextDueDoses(input, { ...query, limit: 2, eventClock: { CM: "08:00" },
          frequencyDefaults: { byFrequency: { "freq:1/d": ["11:00"] } }
        })).toStrictEqual(["2027-01-04T11:00:00+00:00", "2027-01-05T11:00:00+00:00"]);
        expect(input).toStrictEqual(before);
      }
      expect(row).toStrictEqual(saved);
    });

  it.each(["bedtime", "breakfast"] as const)("B03 retains both authored relations at %s", event => {
    const source = "Take 1 tablet before or after " + event, parsed = parseSig(source);
    const original = structuredClone(parsed);
    for (const input of q623425ParsedViews(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(event === "bedtime" ? 1 : 2);
      for (const member of members)
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (event === "bedtime") {
        expect(en).toMatch(/before or after bedtime/iu);
        expect(members.every(member => !member.choice && !member.schedule?.recurrence?.anchors?.length)).toBe(true);
      } else {
        expect(members.filter(member => member.choice).map(member => member.schedule?.recurrence?.anchors))
          .toEqual([["ACM"], ["PCM"]]);
        expect(en).toMatch(/before.*or.*after.*breakfast/iu);
      }
      expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("B04 binds the complete every-morning-meal recurrence after a dotted dose", () => {
    const source = "Take 5 mL. every morning meal if systolic BP is over 100";
    const parsed = parseSig(source), original = structuredClone(parsed);
    const at = (pressure: number) => (condition: Parameters<typeof q623425Evaluate>[0]) =>
      q623425Evaluate(condition, { "systolic bp": pressure });
    for (const input of q623425ParsedViews(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d", anchors: ["CM"] });
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 100 });
      const options = { ...query, limit: 2, eventClock: { CM: "08:00" } };
      expect(nextDueDoses(input, { ...options, evaluateCondition: at(100) })).toEqual([]);
      expect(nextDueDoses(input, { ...options, evaluateCondition: at(110) }))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...options, evaluateCondition: at(110),
        durationValue: 2, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 10, unit: "mL" });
      expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("O01 preserves breakfast and choice correlation while replacing the dinner dose", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, then increase only the dinner dose to 2 tablets for 7 days";
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of q623425ParsedViews(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const first = course.stages[0].administrations.filter(member => member.choice);
      const next = course.stages[1].administrations.filter(member => member.choice);
      expect(first).toHaveLength(2); expect(next).toHaveLength(4);
      expect(next.map(member => member.choice)).toEqual([first[0].choice, first[1].choice, first[0].choice, first[1].choice]);
      expect(next.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"], ["ACV"], ["PCV"]]);
      expect(next.map(member => member.amounts[0].quantity?.value)).toEqual([1, 1, 2, 2]);
      for (const [index, member] of first.entries()) {
        const choice = member.choice!;
        const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
          timeZone: "UTC", limit: 2, eventClock: { CM: "08:00", CV: "18:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const due = nextDueDosesDetailed(input, options);
        expect(due.map(item => ({ clock: item.time.slice(11, 16), amount: item.administration.amounts[0].quantity?.value })))
          .toEqual([{ clock: index ? "09:00" : "07:30", amount: 1 },
            { clock: index ? "19:00" : "17:30", amount: 2 }]);
        expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-01T00:00:00Z",
          durationValue: 14, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 35, unit: "tab" });
      }
      expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});


// FULL623589 regression siblings preserve every earlier source and assertion.
import { evaluateMedicationCondition as q589Evaluate, EventTiming as q589Event } from "../src/index";
import { lexInput as q589LexInput } from "../src/lexer/lex";
import { cadenceNominalEnd as q589CadenceEnd } from "../src/hpsg/rules/timing-rules";
import { tokenize as q589Tokenize } from "../src/parser";

const q589Views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];
const q589Query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2, eventClock: { CM: "08:00" } };

describe("FULL623589 selected temporal boundaries", () => {
  it.each([15, 30, 45, 60, 75])("I05 holds only the event-first 30-to-60-minute target at %s minutes", minutes => {
    const source = "กิน 1 เม็ด " + minutes + " นาที ก่อนอาหารเช้า. ถ้าเวียนหัว ให้งดยาก่อนอาหารเช้า 30 ถึง 60 นาที";
    const parsed = parseSig(source, { locale: "th" }), saved = structuredClone(parsed);
    const held = minutes >= 30 && minutes <= 60;
    const clock = String(Math.floor((480 - minutes) / 60)).padStart(2, "0") + ":" + String((480 - minutes) % 60).padStart(2, "0");
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offset: minutes });
      if (held) expect(members[0].predicate).toMatchObject({
        kind: "not", condition: { kind: "state", name: "เวียนหัว", expected: true }
      });
      else expect(members[0].predicate).toBeUndefined();
      const frame = members[0].syntax?.instructionGraph?.actions.find(action =>
        action.predicate.lemma === "withhold-administration");
      const targetTime = frame?.args.find(argument => argument.role === AdviceArgumentRole.Time);
      expect(targetTime).toMatchObject({ relation: AdviceRelation.Before, normalized: "CM",
        text: "ก่อนอาหารเช้า 30 ถึง 60 นาที", quantity: { range: { low: 30, high: 60 }, unit: "min" } });
      if (!targetTime?.span) throw new Error("Expected the complete source-owned measured Time");
      expect(source.slice(targetTime.span.start, targetTime.span.end)).toBe(targetTime.text);
      for (const locale of ["en", "th"] as const) {
        const rendered = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const action = rendered.match(locale === "en" ? /withhold[^.]*\.?$/iu : /งด[^.]*\.?$/u)?.[0];
        if (!held) expect(action).toBeDefined();
        if (action) {
          expect(action).toMatch(/before|ก่อน/iu);
          expect(action).toMatch(/30(?:-|–| to | ถึง )60/u);
        }
      }
      for (const dizzy of [false, true]) {
        const options = { ...q589Query, evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) =>
          q589Evaluate(condition, { "เวียนหัว": dizzy }) };
        const omitted = held && dizzy;
        expect(nextDueDoses(input, options)).toEqual(omitted ? [] : [
          "2027-01-01T" + clock + ":00+00:00", "2027-01-02T" + clock + ":00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: omitted ? 0 : 2, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it.each([
    ["week", "ไม่เกิน 4 เม็ด ต่อ สัปดาห์", "weekly", "wk"],
    ["week-la", "ไม่เกิน 4 เม็ด ต่อ สัปดาห์ ละ", "weekly", "wk"],
    ["month", "ไม่เกิน 4 เม็ด ต่อ เดือน", "monthly", "mo"],
    ["month-la", "ไม่เกิน 4 เม็ด ต่อ เดือน ละ", "monthly", "mo"]
  ] as const)("I07 retains the explicit Thai %s denominator without a standing dose", (_id, source, canonical, unit) => {
    const options = { locale: "th" }, parsed = parseSig(source, options), saved = structuredClone(parsed);
    const token = q589LexInput(source, options).find(value => value.canonical === canonical)!;
    expect(token.unitDenominator).toBe(true);
    expect(source.slice(token.sourceStart, token.sourceEnd)).toBe(token.original);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
      expect(members[0].limits).toMatchObject([{ scope: "period",
        amount: { value: 4, unit: "tab" }, period: { value: 1, unit } }]);
      expect(nextDueDoses(input, q589Query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...q589Query, durationValue: 2, durationUnit: "d" }))
        .toThrow("prescribed quantity per administration is missing");
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it.each([
    ["week", "รับประทาน 1 เม็ด ทุก สัปดาห์", "weekly", "wk"],
    ["month", "รับประทาน 1 เม็ด ทุก เดือน", "monthly", "mo"]
  ] as const)("I07 preserves ordinary Thai every-%s recurrence", (_id, source, canonical, unit) => {
    const options = { locale: "th" }, parsed = parseSig(source, options), saved = structuredClone(parsed);
    const token = q589LexInput(source, options).find(value => value.canonical === canonical)!;
    expect(token.unitDenominator).not.toBe(true);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ period: 1, periodUnit: unit });
      expect(members[0].limits).toBeUndefined();
      expect(nextDueDoses(input, q589Query).map(value => value.slice(0, 10)))
        .toEqual(["2027-01-01", unit === "wk" ? "2027-01-08" : "2027-02-01"]);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it.each([
    ["suffix", "กิน 1 เม็ด เวลา 8 นาฬิกา - 2 เม็ด เวลา 20 นาฬิกา"],
    ["colon", "กิน 1 เม็ด เวลา 08:00 - 2 เม็ด เวลา 20:00"]
  ] as const)("O01 retains both doses around the %s-clock dash", (_id, source) => {
    const parsed = parseSig(source, { locale: "th" }), saved = structuredClone(parsed);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 1, unit: "tab" }, { value: 2, unit: "tab" }
      ]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(nextDueDoses(input, q589Query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...q589Query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it("O01 leaves a dose range without a clock as one administration", () => {
    const source = "Take 1-2 tablets daily", parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].range).toMatchObject({ low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } });
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(nextDueDoses(input, q589Query)).toHaveLength(2);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it.each([
    ["every breakfast", true], ["every 8 hours", true], ["at breakfast", false]
  ] as const)("B03 recognizes only explicit complete recurrence in %s", (source, complete) => {
    const tokens = q589Tokenize(source), before = structuredClone(tokens);
    expect(q589CadenceEnd({ tokens }, 0)).toBe(complete ? tokens.length : undefined);
    expect(tokens).toStrictEqual(before);
  });

  it("B03 keeps the standing guard across every breakfast before a qualified follow-up", () => {
    const source = "Take 2 tablets every breakfast if pulse < 60, then take 1 tablet 7 days after the first dose for severe pain.";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
      expect(member.predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
      expect(member.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d", anchors: ["CM"] });
      const followUp = member.syntax?.instructionGraph?.actions.find(action =>
        action.args.some(arg => arg.conceptId === "after-first-administration"));
      expect(followUp?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "after-first-administration",
          quantity: { value: 7, unit: "d" } })
      ]));
      const options = { ...q589Query, from: "2027-01-03T00:00:00Z" };
      expect(nextDueDoses(input, { ...options, evaluateCondition: () => false })).toEqual([]);
      expect(nextDueDoses(input, { ...options, evaluateCondition: () => true })).toHaveLength(2);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it("B18 retains all eight first-phase and successor occurrences", () => {
    const source = "Take 1 tablet once every 8 hours for 2 days then take 2 tablets once every other night as needed for pain";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    const options = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z",
      timeZone: "UTC", eventClock: { [q589Event.Night]: "22:15" }, limit: 8 };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages[0].administrations[0].amounts?.[0].quantity.value).toBe(1);
      expect(stages[0].administrations[0].asNeeded).toBeFalsy();
      expect(stages[0].administrations[0].schedule?.recurrence).toMatchObject({
        frequency: 1, period: 8, periodUnit: "h", courseLength: { value: 2 }
      });
      expect(stages[1].administrations[0].amounts?.[0].quantity.value).toBe(2);
      expect(stages[1].administrations[0].asNeeded).toBe(true);
      expect(stages[1].administrations[0].syntax?.prn?.reason?.coding?.code).toBe("22253000");
      expect(stages[1].administrations[0].schedule?.recurrence).toMatchObject({
        frequency: 1, period: 2, periodUnit: "d", anchors: [q589Event.Night]
      });
      expect(nextDueDoses(input, options)).toEqual([
        "2026-12-01T00:00:00+00:00", "2026-12-01T08:00:00+00:00", "2026-12-01T16:00:00+00:00",
        "2026-12-02T00:00:00+00:00", "2026-12-02T08:00:00+00:00", "2026-12-02T16:00:00+00:00",
        "2026-12-03T22:15:00+00:00", "2026-12-05T22:15:00+00:00"
      ]);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


// FULL623865 additive owner regressions; every prior byte and identity is retained.
import { instructionLexicalRule as q865InstructionRule } from "../src/hpsg/rules/instruction-rules";
import { ParserState as Q865ParserState } from "../src/parser-state";
import type { HpsgClauseContext as Q865Context } from "../src/hpsg/rule-context";

interface Q865Expected { kind: string; minutes?: number; value?: number; comparator?: string | null; held?: boolean; timeText?: string; anchors?: string[]; independent?: boolean; last?: string; periodUnit?: string; canonical?: string; clock?: string; name?: string; unit?: string; }
const q865Cases: Array<{ id: string; source: string; parseOptions: { locale: string }; expected: Q865Expected }> = [
  {
    "id": "I08-approx-15",
    "source": "กิน 1 เม็ด 15 นาที ก่อนอาหารเช้า. ถ้าเวียนหัว ให้งดยาก่อนอาหารเช้า ประมาณ 45 นาที",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "hold",
      "minutes": 15,
      "value": 45,
      "comparator": "~",
      "held": false,
      "timeText": "ก่อนอาหารเช้า ประมาณ 45 นาที"
    }
  },
  {
    "id": "I08-approx-45",
    "source": "กิน 1 เม็ด 45 นาที ก่อนอาหารเช้า. ถ้าเวียนหัว ให้งดยาก่อนอาหารเช้า ประมาณ 45 นาที",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "hold",
      "minutes": 45,
      "value": 45,
      "comparator": "~",
      "held": false,
      "timeText": "ก่อนอาหารเช้า ประมาณ 45 นาที"
    }
  },
  {
    "id": "I08-exact-45",
    "source": "กิน 1 เม็ด 45 นาที ก่อนอาหารเช้า. ถ้าเวียนหัว ให้งดยาก่อนอาหารเช้า 45 นาที",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "hold",
      "minutes": 45,
      "value": 45,
      "comparator": null,
      "held": true,
      "timeText": "ก่อนอาหารเช้า 45 นาที"
    }
  },
  {
    "id": "I08-strict-lower-edge",
    "source": "กิน 1 เม็ด 30 นาที ก่อนอาหารเช้า. ถ้าเวียนหัว ให้งดยาก่อนอาหารเช้า มากกว่า 30 นาที",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "hold",
      "minutes": 30,
      "value": 30,
      "comparator": ">",
      "held": false,
      "timeText": "ก่อนอาหารเช้า มากกว่า 30 นาที"
    }
  },
  {
    "id": "I08-strict-lower-inside",
    "source": "กิน 1 เม็ด 45 นาที ก่อนอาหารเช้า. ถ้าเวียนหัว ให้งดยาก่อนอาหารเช้า มากกว่า 30 นาที",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "hold",
      "minutes": 45,
      "value": 30,
      "comparator": ">",
      "held": true,
      "timeText": "ก่อนอาหารเช้า มากกว่า 30 นาที"
    }
  },
  {
    "id": "I08-strict-upper-inside",
    "source": "กิน 1 เม็ด 45 นาที ก่อนอาหารเช้า. ถ้าเวียนหัว ให้งดยาก่อนอาหารเช้า น้อยกว่า 60 นาที",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "hold",
      "minutes": 45,
      "value": 60,
      "comparator": "<",
      "held": true,
      "timeText": "ก่อนอาหารเช้า น้อยกว่า 60 นาที"
    }
  },
  {
    "id": "I08-strict-upper-edge",
    "source": "กิน 1 เม็ด 60 นาที ก่อนอาหารเช้า. ถ้าเวียนหัว ให้งดยาก่อนอาหารเช้า น้อยกว่า 60 นาที",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "hold",
      "minutes": 60,
      "value": 60,
      "comparator": "<",
      "held": false,
      "timeText": "ก่อนอาหารเช้า น้อยกว่า 60 นาที"
    }
  },
  {
    "id": "I12-named-meals",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner. Hold both the breakfast and dinner doses if dizzy.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "namedPair",
      "anchors": [
        "ACM",
        "PCM",
        "ACV",
        "PCV"
      ],
      "independent": false
    }
  },
  {
    "id": "I12-named-independent",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime. Hold both the breakfast and bedtime doses if dizzy.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "namedPair",
      "anchors": [
        "ACM",
        "PCM",
        "HS"
      ],
      "independent": true
    }
  },
  {
    "id": "I13-dinner-then-breakfast",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, then increase only the dinner dose to 2 tablets for 7 days, then increase only the breakfast dose to 3 tablets for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "last": "breakfast"
    }
  },
  {
    "id": "I13-breakfast-then-dinner",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, then increase only the breakfast dose to 2 tablets for 7 days, then increase only the dinner dose to 3 tablets for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "last": "dinner"
    }
  },
  {
    "id": "I14-week",
    "source": "ไม่เกิน 4 เม็ด สัปดาห์ ละ",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "cap",
      "periodUnit": "wk",
      "canonical": "weekly"
    }
  },
  {
    "id": "I14-month",
    "source": "ไม่เกิน 4 เม็ด เดือน ละ",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "cap",
      "periodUnit": "mo",
      "canonical": "monthly"
    }
  },
  {
    "id": "B02-8p.m.",
    "source": "Take 1 tablet at 8p.m.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "clock",
      "clock": "20:00:00"
    }
  },
  {
    "id": "B02-8a.m.",
    "source": "Take 1 tablet at 8a.m.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "clock",
      "clock": "08:00:00"
    }
  },
  {
    "id": "B02-12a.m.",
    "source": "Take 1 tablet at 12a.m.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "clock",
      "clock": "00:00:00"
    }
  },
  {
    "id": "B02-12p.m.",
    "source": "Take 1 tablet at 12p.m.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "clock",
      "clock": "12:00:00"
    }
  },
  {
    "id": "B02-8:15p.m.",
    "source": "Take 1 tablet at 8:15p.m.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "clock",
      "clock": "20:15:00"
    }
  },
  {
    "id": "B03-procedure-activity",
    "source": "Take 1 tablet daily, after swimming call your doctor",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "procedureActivity"
    }
  },
  {
    "id": "B11-en",
    "source": "Give 5 mL every 6 hours if temperature is over 38 C for the next 2 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "comparisonPreview",
      "name": "temperature",
      "unit": "C"
    }
  },
  {
    "id": "B11-th",
    "source": "รับประทาน 5 มล. ทุก 6 ชั่วโมง ถ้าไข้สูงกว่า 38 องศา ต่ออีก 2 วัน",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "comparisonPreview",
      "name": "ไข้",
      "unit": "องศา"
    }
  },
  {
    "id": "B19-full-phase-date",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, then increase only the dinner dose to 2 tablets for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "secondPhase"
    }
  }
];
const q865Query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
  eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" } };
describe("FULL623865 complete selected timing owners", () => {
  for (const row of q865Cases) it(row.id, () => {
    const parsed = parseSig(row.source, row.parseOptions), parsedBefore = structuredClone(parsed), expected = row.expected;
    if (expected.kind === "procedureActivity") {
      const tokens = q589Tokenize(row.source), context = { state: new Q865ParserState(row.source, tokens),
        tokens, limit: tokens.length, dateSpans: [], clinicalCache: {}, deps: {} } as Q865Context;
      const signs = tokens.flatMap((_, index) => q865InstructionRule().match(context, index));
      expect(signs.some(sign => sign.synsem.head.schedule?.activityTiming?.length)).toBe(false);
    }
    if (expected.kind === "cap") {
      const token = q589LexInput(row.source, row.parseOptions).find(value => value.canonical === expected.canonical)!;
      expect(token.unitDenominator).toBe(true);
      expect(row.source.slice(token.sourceStart, token.sourceEnd)).toBe(token.original);
    }
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      if (expected.kind === "hold") {
        expect(members).toHaveLength(1);
        const member = members[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offset: expected.minutes });
        if (expected.held) expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "เวียนหัว", expected: true } });
        else expect(member.predicate).toBeUndefined();
        const action = member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "withhold-administration");
        const time = action?.args.find(argument => argument.role === AdviceArgumentRole.Time);
        expect(time).toMatchObject({ relation: AdviceRelation.Before, normalized: "CM", text: expected.timeText,
          quantity: { value: expected.value, unit: "min" } });
        if (expected.comparator) expect(time?.quantity?.comparator).toBe(expected.comparator);
        if (!time?.span) throw new Error("Expected the complete measured target source span");
        expect(row.source.slice(time.span.start, time.span.end)).toBe(expected.timeText);
        if (!expected.held) for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toContain(locale === "en" ? "withhold administration" : "งดการให้ยา");
          expect(text).toContain(expected.timeText!);
          expect(text).toContain(String(expected.value));
          if (expected.comparator === "~") expect(text).toContain("ประมาณ");
        }
        const totalMinutes = 480 - expected.minutes!, clock = String(Math.floor(totalMinutes / 60)).padStart(2, "0") + ":" + String(totalMinutes % 60).padStart(2, "0");
        for (const dizzy of [false, true]) {
          const options = { ...q865Query, evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { "เวียนหัว": dizzy }) };
          const omitted = expected.held && dizzy;
          expect(nextDueDoses(input, options)).toEqual(omitted ? [] : [1, 2].map(day => `2027-01-0${day}T${clock}:00+00:00`));
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: omitted ? 0 : 2, unit: "tab" });
        }
      } else if (expected.kind === "namedPair") {
        expect(members).toHaveLength(expected.independent ? 3 : 2);
        expect(members.flatMap(member => member.schedule?.recurrence?.anchors ?? []).sort()).toEqual([...expected.anchors!].sort());
        expect(members.every(member => member.amounts?.[0].quantity?.value === 1)).toBe(true);
        for (const member of members) expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy", expected: true } });
        const selected = members.filter(member => member.choice);
        expect(selected).toHaveLength(2); expect(selected[0].choice!.groupId).toBe(selected[1].choice!.groupId);
        for (const [branch, member] of selected.entries()) for (const dizzy of [false, true]) {
          const choice = member.choice!, options = { ...q865Query, limit: 4, alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { dizzy }) };
          const clocks = expected.independent ? [branch ? "09:00" : "07:30", "22:00"] : branch ? ["09:00", "19:00"] : ["07:30", "17:30"];
          expect(nextDueDoses(input, options)).toEqual(dizzy ? [] : [1, 2].flatMap(day => clocks.map(clock => `2027-01-0${day}T${clock}:00+00:00`)));
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: dizzy ? 0 : 4, unit: "tab" });
        }
      } else if (expected.kind === "replacement" || expected.kind === "secondPhase") {
        const finalIndex = expected.kind === "replacement" ? 2 : 1;
        expect(course.stages).toHaveLength(finalIndex + 1);
        const final = course.stages[finalIndex].administrations, first = course.stages[0].administrations;
        expect(final).toHaveLength(4);
        expect(final.map(member => member.schedule?.recurrence?.anchors)).toEqual(
          expected.kind === "replacement" && expected.last === "breakfast"
            ? [["ACV"], ["PCV"], ["ACM"], ["PCM"]] : [["ACM"], ["PCM"], ["ACV"], ["PCV"]]);
        expect(final.map(member => member.choice)).toEqual([first[0].choice, first[1].choice, first[0].choice, first[1].choice]);
        const amounts = expected.kind === "secondPhase" ? [1, 2] : expected.last === "breakfast" ? [3, 2] : [2, 3];
        expect(final.map(member => member.amounts?.[0].quantity?.value)).toEqual(
          expected.kind === "secondPhase" ? [1, 1, 2, 2] : [2, 2, 3, 3]);
        for (let branch = 0; branch < 2; branch++) {
          const choice = first[branch].choice!, day = finalIndex === 2 ? "15" : "08";
          const options = { ...q865Query, from: `2027-01-${day}T00:00:00Z`, alternativeChoices: { [choice.groupId]: choice.branchId } };
          expect(nextDueDosesDetailed(input, options).map(item => ({ time: item.time, amount: item.administration.amounts?.[0].quantity?.value })))
            .toEqual((branch ? ["09:00", "19:00"] : ["07:30", "17:30"]).map((clock, i) => ({ time: `2027-01-${day}T${clock}:00+00:00`, amount: amounts[i] })));
          if (expected.kind === "replacement") {
            const middleAmounts = expected.last === "breakfast" ? [1, 2] : [2, 1];
            const middle = { ...options, from: "2027-01-08T00:00:00Z" };
            expect(nextDueDosesDetailed(input, middle).map(item => ({
              time: item.time, amount: item.administration.amounts?.[0].quantity?.value
            }))).toEqual((branch ? ["09:00", "19:00"] : ["07:30", "17:30"]).map((clock, i) => ({
              time: "2027-01-08T" + clock + ":00+00:00", amount: middleAmounts[i]
            })));
          }
          expect(calculateTotalUnits({ dosage: input, ...options, from: q865Query.from, durationValue: finalIndex === 2 ? 21 : 14, durationUnit: "d" }))
            .toMatchObject({ totalUnits: finalIndex === 2 ? 70 : 35, unit: "tab" });
        }
      } else if (expected.kind === "cap") {
        expect(members).toHaveLength(1); expect(members[0].amounts).toBeUndefined();
        expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
        expect(members[0].limits).toMatchObject([{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: expected.periodUnit } }]);
        expect(nextDueDoses(input, q865Query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...q865Query, durationValue: 2, durationUnit: "d" })).toThrow("prescribed quantity per administration is missing");
      } else if (expected.kind === "clock") {
        expect(members).toHaveLength(1); expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence?.clocks).toEqual([expected.clock]);
        expect(nextDueDoses(input, q865Query)).toEqual([1, 2].map(day => `2027-01-0${day}T${expected.clock}+00:00`));
        expect(calculateTotalUnits({ dosage: input, ...q865Query, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 2, unit: "tab" });
      } else if (expected.kind === "procedureActivity") {
        expect(members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []).some(action => action.predicate.lemma === "call")).toBe(true);
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(text).toMatch(/(?:^|[.;]\s*)take 1 tablet(?: orally)? once daily(?=[.;]|$)/iu);
        expect(text).toMatch(/(?:^|[.;]\s*)(?:after swimming,?\s+call your doctor|call your doctor after swimming)(?=[.;]|$)/iu);
      } else if (expected.kind === "comparisonPreview") {
        expect(members).toHaveLength(1); expect(members[0].predicate).toMatchObject({ kind: "measurement", name: expected.name, operation: "gt", value: 38, unit: expected.unit });
        const text = formatSig(input, "long", { locale: row.parseOptions.locale, realizationMode: "normalized" });
        expect(text).toContain(`${expected.name} > 38 ${expected.unit}`);
        const at = (value: number) => (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { [expected.name!]: value });
        const options = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 12 };
        expect(nextDueDoses(input, { ...options, evaluateCondition: at(38) })).toEqual([]);
        expect(nextDueDoses(input, { ...options, evaluateCondition: at(39) })).toEqual(["01", "02"].flatMap(day => ["00", "06", "12", "18"].map(hour => `2026-12-${day}T${hour}:00:00+00:00`)));
        expect(calculateTotalUnits({ dosage: input, ...options, evaluateCondition: at(39), durationValue: 4, durationUnit: "d" })).toMatchObject({ totalUnits: 40, unit: "mL" });
      }
      expect(course.instruction).toBe(row.source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(parsedBefore);
  });
});


const q624627Cases = [
  {
    "id": "I05-choice-minimum",
    "source": "Take 1 tablet 30 minutes or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets at least 2 hours after dinner for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": true,
      "policy": "minimum"
    }
  },
  {
    "id": "I05-choice-maximum",
    "source": "Take 1 tablet 30 minutes or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets at most 2 hours after dinner for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": true,
      "policy": "maximum"
    }
  },
  {
    "id": "I05-choice-zero",
    "source": "Take 1 tablet 30 minutes or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets immediately after dinner for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": true,
      "policy": "zero"
    }
  },
  {
    "id": "I05-choice-inherited",
    "source": "Take 1 tablet 30 minutes or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": true,
      "policy": "inherited"
    }
  },
  {
    "id": "I05-exact-minimum",
    "source": "Take 1 tablet 30 minutes after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets at least 2 hours after dinner for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": false,
      "policy": "minimum"
    }
  },
  {
    "id": "I05-exact-inherited",
    "source": "Take 1 tablet 30 minutes after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": false,
      "policy": "inherited"
    }
  },
  {
    "id": "I06-distributive-daily-cap",
    "source": "ไม่เกิน 4 เม็ด วัน ละ",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "cap",
      "canonical": "daily"
    }
  },
  {
    "id": "I06-per-day-cap-control",
    "source": "ไม่เกิน 4 เม็ด ต่อ วัน",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "cap",
      "canonical": "daily"
    }
  },
  {
    "id": "I06-every-day-cadence-control",
    "source": "รับประทาน 1 เม็ด ทุก วัน เวลา 08:00",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "cadence",
      "canonical": "daily"
    }
  },
  {
    "id": "I06-once-daily-longer-phrase-control",
    "source": "รับประทาน 1 เม็ด วัน ละ ครั้ง เวลา 08:00",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "cadence",
      "canonical": "daily"
    }
  },
  {
    "id": "B08-standing-clock-1",
    "source": "Take 1 tablet at 08:00 daily for 2 days. Hold 08:00:00.0 if dizzy.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "standingClock",
      "matched": true,
      "clock": "08:00:00"
    }
  },
  {
    "id": "B08-standing-clock-2",
    "source": "Take 1 tablet at 08:00:00.5 daily for 2 days. Hold 08:00:00.500 if dizzy.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "standingClock",
      "matched": true,
      "clock": "08:00:00.500"
    }
  },
  {
    "id": "B08-standing-clock-3",
    "source": "Take 1 tablet at 08:00:00.5 daily for 2 days. Hold 08:00:00.125 if dizzy.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "standingClock",
      "matched": false,
      "clock": "08:00:00.500"
    }
  },
  {
    "id": "B08-standing-clock-4",
    "source": "Take 1 tablet at 08:00 daily for 2 days. Hold 08:00:30 if dizzy.",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "standingClock",
      "matched": false,
      "clock": "08:00:00"
    }
  },
  {
    "id": "B10-swimming-belongs-to-call",
    "source": "Take 1 tablet daily, after swimming call your doctor",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "procedureActivity"
    }
  },
  {
    "id": "B13-no-affirmative-dose-271939006",
    "source": "Take 1 tablet daily; do not take if you have vaginal discharge",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "negativeCondition",
      "code": "271939006",
      "english": "vaginal discharge",
      "thai": "ตกขาว"
    }
  },
  {
    "id": "B13-no-affirmative-dose-34363003",
    "source": "Take 1 tablet daily; do not take if you have vaginal itching",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "negativeCondition",
      "code": "34363003",
      "english": "vaginal itching",
      "thai": "คันช่องคลอด"
    }
  },
  {
    "id": "B13-no-affirmative-dose-301822002",
    "source": "Take 1 tablet daily; do not take if you have abnormal vaginal bleeding",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "negativeCondition",
      "code": "301822002",
      "english": "abnormal vaginal bleeding",
      "thai": "เลือดออกผิดปกติทางช่องคลอด"
    }
  }
] as const;
const q624627Query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2, eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" } };
function q624627TimingRequired(operation: () => unknown) {
  let failure: unknown;
  try { operation(); } catch (error) { failure = error; }
  expect(failure).toMatchObject({ code: "timing-required" });
}
describe("FULL624627 clinical offset, denominator and wording boundaries", () => {
  for (const row of q624627Cases) it(row.id, () => {
    const parsed = parseSig(row.source, row.parseOptions), parsedBefore = structuredClone(parsed);
    const expected = row.expected;
    if (expected.kind === "cap" || expected.kind === "cadence") {
      const token = q589LexInput(row.source, row.parseOptions).find(value => value.canonical === expected.canonical)!;
      expect(token).toBeDefined();
      expect(token.unitDenominator === true).toBe(expected.kind === "cap");
      expect(row.source.slice(token.sourceStart, token.sourceEnd)).toBe(token.original);
    }
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input), courseBefore = structuredClone(course);
      const members = course.stages.flatMap(stage => stage.administrations);
      if (expected.kind === "replacement") {
        expect(course.stages).toHaveLength(2);
        const first = course.stages[0].administrations, final = course.stages[1].administrations;
        expect(first).toHaveLength(expected.choice ? 2 : 1);
        expect(final).toHaveLength(expected.choice ? 4 : 2);
        expect(first.map(member => member.schedule?.recurrence?.offset)).toEqual(expected.choice ? [30, 60] : [30]);
        for (const member of first) {
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(member.schedule?.recurrence?.anchors).toEqual(["PCM", "PCV"]);
        }
        const breakfast = final.filter(member => member.schedule?.recurrence?.anchors?.some(anchor => anchor === "PCM"));
        const dinner = final.filter(member => member.schedule?.recurrence?.anchors?.some(anchor => anchor === "PCV"));
        expect(breakfast).toHaveLength(expected.choice ? 2 : 1);
        expect(dinner).toHaveLength(expected.choice ? 2 : 1);
        for (const [index, original] of first.entries()) {
          const selectedBreakfast = expected.choice ? breakfast.find(member => member.choice?.branchId === original.choice?.branchId) : breakfast[0];
          const selectedDinner = expected.choice ? dinner.find(member => member.choice?.branchId === original.choice?.branchId) : dinner[0];
          expect(selectedBreakfast).toBeDefined(); expect(selectedDinner).toBeDefined();
          const morning = selectedBreakfast!, evening = selectedDinner!, recurrence = evening.schedule?.recurrence;
          expect(morning.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(evening.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
          expect(morning.schedule?.recurrence).toMatchObject({ anchors: ["PCM"], offset: index ? 60 : 30 });
          expect(recurrence?.anchors).toEqual(["PCV"]);
          if (expected.choice) {
            expect(original.choice).toBeDefined();
            expect(morning.choice).toStrictEqual(original.choice);
            expect(evening.choice).toStrictEqual(original.choice);
          } else {
            expect(morning.choice).toBeUndefined(); expect(evening.choice).toBeUndefined();
          }
          if (expected.policy === "minimum" || expected.policy === "maximum") {
            expect(recurrence?.offset).toBeUndefined();
            expect(recurrence?.offsetMin).toBe(expected.policy === "minimum" ? 120 : undefined);
            expect(recurrence?.offsetMax).toBe(expected.policy === "maximum" ? 120 : undefined);
          } else {
            expect(recurrence?.offset).toBe(expected.policy === "zero" ? 0 : index ? 60 : 30);
            expect(recurrence?.offsetMin).toBeUndefined(); expect(recurrence?.offsetMax).toBeUndefined();
          }
          const options = { ...q624627Query, from: "2027-01-08T00:00:00Z",
            ...(original.choice ? { alternativeChoices: { [original.choice.groupId]: original.choice.branchId } } : {}) };
          if (expected.policy === "minimum" || expected.policy === "maximum") {
            q624627TimingRequired(() => nextDueDoses(input, options));
            q624627TimingRequired(() => nextDueDosesDetailed(input, options));
            q624627TimingRequired(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }));
          } else {
            const clocks = [index ? "09:00" : "08:30", expected.policy === "zero" ? "18:00" : index ? "19:00" : "18:30"];
            const times = clocks.map(clock => "2027-01-08T" + clock + ":00+00:00");
            expect(nextDueDoses(input, options)).toEqual(times);
            expect(nextDueDosesDetailed(input, options).map(value => ({ time: value.time, amount: value.administration.amounts?.[0].quantity?.value })))
              .toEqual(times.map((time, i) => ({ time, amount: i ? 2 : 1 })));
            expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }))
              .toMatchObject({ totalUnits: 21, unit: "tab" });
          }
        }
      } else if (expected.kind === "cap") {
        expect(members).toHaveLength(1); expect(members[0].amounts).toBeUndefined();
        expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
        expect(members[0].limits).toMatchObject([{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } }]);
        expect(nextDueDoses(input, q624627Query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...q624627Query, durationValue: 2, durationUnit: "d" }))
          .toThrow("prescribed quantity per administration is missing");
      } else if (expected.kind === "cadence") {
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] });
        expect(members[0].limits?.length ?? 0).toBe(0);
        expect(nextDueDoses(input, q624627Query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...q624627Query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      } else if (expected.kind === "standingClock") {
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(Boolean(members[0].predicate)).toBe(expected.matched);
        for (const dizzy of [false, true]) {
          const options = { ...q624627Query,
            evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { dizzy }) };
          const times = expected.matched && dizzy ? [] : [1, 2].map(day => "2027-01-0" + day + "T" + expected.clock + "+00:00");
          expect(nextDueDoses(input, options)).toEqual(times);
          expect(nextDueDosesDetailed(input, options).map(value => value.time)).toEqual(times);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
            .toMatchObject({ totalUnits: expected.matched && dizzy ? 0 : 2, unit: "tab" });
        }
      } else if (expected.kind === "procedureActivity") {
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence?.activityTiming).toBeUndefined();
        expect(members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []).some(action => action.predicate.lemma === "call")).toBe(true);
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(text).toMatch(/(?:^|[.;]\s*)take 1 tablet(?: orally)? once daily(?=[.;]|$)/iu);
        const clauses = text.split(/[.;\n]+/u);
        const call = clauses.filter(clause => /\bcall your doctor\b/iu.test(clause));
        const administration = clauses.filter(clause => /\btake\b[^.;\n]*\btablet\b/iu.test(clause));
        expect(call).toHaveLength(1); expect(administration).toHaveLength(1);
        expect(call[0].trim()).toMatch(/^(?:after swimming,?\s+call your doctor|call your doctor after swimming)$/iu);
        expect(administration[0]).not.toMatch(/\bswimming\b/iu);
      } else if (expected.kind === "negativeCondition") {
        expect(members).toHaveLength(1);
        const member = members[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(member.predicate).toMatchObject({ kind: "not", condition: {
          kind: "state", expected: true, finding: { system: "http://snomed.info/sct", code: expected.code }
        } });
        const observation = "you have " + expected.english;
        expect(q589Evaluate(member.predicate!, { [observation]: true })).toBe(false);
        expect(q589Evaluate(member.predicate!, { [observation]: false })).toBe(true);
        expect(member.asNeeded).not.toBe(true);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).not.toMatch(new RegExp(
          "(?:^|[.;\\n])\\s*Take\\b(?:(?!\\b(?:not|unless)\\b)[^.;\\n])*\\b(?:if|when)\\b[^.;\\n]*" + expected.english, "iu"));
        expect(en).not.toMatch(new RegExp(
          "(?:^|[.;\\n])\\s*(?:If|When)\\b[^.;\\n]*" + expected.english +
          "(?:(?!\\b(?:not|unless)\\b)[^.;\\n])*\\bTake\\b", "iu"));
        expect(en.match(/\b\d+(?:\.\d+)?\s*tablets?\b/giu)?.every(value => /^1\s*tablet/iu.test(value))).toBe(true);
        expect(th.match(/\d+(?:\.\d+)?\s*เม็ด/gu)?.every(value => /^1\s*เม็ด/u.test(value))).toBe(true);
        expect(en.toLowerCase()).toContain(expected.english); expect(th).toContain(expected.thai);
        expect(en).toMatch(/(?:^|[.;\n])\s*Take\b[^.;\n]*\b1\s+tablets?\b[^.;\n]*\b(?:once daily|daily|once a day)\b/iu);
        expect(th).toMatch(/(?:^|[.;\n])\s*รับประทาน(?:(?!ห้าม|อย่า|งด|ไม่|[.;\n]).)*?(?<![\d.])1\s*เม็ด(?:(?![.;\n]).)*?(?:วันละครั้ง|วันละ\s*1\s*ครั้ง)/u);
        expect(en).toMatch(new RegExp(
          "(?:^|[.;\\n])\\s*(?:Take\\b[^.;\\n]*\\bunless|Do not take\\b[^.;\\n]*\\bif)\\s+(?:you have )?" +
          expected.english + "\\s*(?:[.;\\n]|$)", "iu"));
        expect(en).not.toMatch(new RegExp("\\bdo not take\\b[^.;\\n]*\\bunless\\b[^.;\\n]*" + expected.english, "iu"));
        expect(th).toMatch(new RegExp(
          "(?:^|[.;\\n])\\s*(?:รับประทาน(?:(?!ห้าม|อย่า|งด|ไม่)[^.;\\n])*เว้นแต่|ห้าม[^.;\\n]*(?:ถ้า|หาก))" +
          "\\s*(?:มี(?:อาการ)?\\s*)?" + expected.thai, "u"));
        expect(th).not.toMatch(new RegExp("ห้าม[^.;\\n]*เว้นแต่[^.;\\n]*" + expected.thai, "u"));
        expect(th).not.toMatch(new RegExp(
          "(?:^|[.;\\n])\\s*รับประทาน(?:(?!ห้าม|อย่า|งด|ไม่|เว้นแต่)[^.;\\n])*(?:ถ้า|หาก)\\s*(?:มี(?:อาการ)?\\s*)?" + expected.thai, "u"));
        expect(th).not.toMatch(new RegExp(
          "(?:^|[.;\\n])\\s*(?:ถ้า|หาก)\\s*(?:มี(?:อาการ)?\\s*)?" + expected.thai +
          "(?:(?!ห้าม|อย่า|งด|ไม่|เว้นแต่)[^.;\\n])*รับประทาน", "u"));
        expect(th).not.toContain("you have"); expect(th.toLowerCase()).not.toContain(expected.english);
      }
      expect(course.instruction).toBe(row.source);
      expect(input).toStrictEqual(before); expect(course).toStrictEqual(courseBefore);
    }
    expect(parsed).toStrictEqual(parsedBefore);
  });
});


// FULL625031 mixed event-alternative replacement keeps original branch identity.
const q625031ReplacementCases = [
  {
    "id": "I01 retains the unmatched before branch beside an after-dinner minimum",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets at least 2 hours after dinner for 7 days",
    "selected": 1,
    "policy": "minimum",
    "offset": 120,
    "anchors": [
      [
        "ACM",
        "ACV"
      ],
      [
        "PCM"
      ],
      [
        "PCV"
      ]
    ],
    "clocks": [
      [
        "07:30",
        "17:30"
      ],
      null
    ]
  },
  {
    "id": "I01 retains the unmatched after branch beside an exact before-dinner replacement",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days",
    "selected": 0,
    "policy": "exact",
    "offset": 45,
    "anchors": [
      [
        "ACM"
      ],
      [
        "PCM",
        "PCV"
      ],
      [
        "ACV"
      ]
    ],
    "clocks": [
      [
        "07:30",
        "17:15"
      ],
      [
        "09:00",
        "19:00"
      ]
    ]
  },
  {
    "id": "I01 inherits only the selected after-dinner offset while preserving the before branch",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets for 7 days",
    "selected": 1,
    "policy": "inherited",
    "offset": 60,
    "anchors": [
      [
        "ACM",
        "ACV"
      ],
      [
        "PCM"
      ],
      [
        "PCV"
      ]
    ],
    "clocks": [
      [
        "07:30",
        "17:30"
      ],
      [
        "09:00",
        "19:00"
      ]
    ]
  }
] as const;
describe("FULL625031 partial event-alternative replacements", () => {
  for (const row of q625031ReplacementCases) it(row.id, () => {
    const parsed = parseSig(row.source), parsedBefore = structuredClone(parsed);
    for (const input of q589Views(parsed)) {
      const inputBefore = structuredClone(input), course = importCanonicalCourse(input);
      const courseBefore = structuredClone(course);
      expect(course.stages).toHaveLength(2);
      const first = course.stages[0].administrations, next = course.stages[1].administrations;
      expect(first).toHaveLength(2); expect(next).toHaveLength(3);
      expect(first.map(member => member.schedule?.recurrence?.anchors))
        .toStrictEqual([["ACM", "ACV"], ["PCM", "PCV"]]);
      expect(first.map(member => member.schedule?.recurrence?.offset)).toStrictEqual([30, 60]);
      expect(next.map(member => member.schedule?.recurrence?.anchors)).toStrictEqual(row.anchors);
      expect(next.map(member => member.amounts?.[0].quantity?.value)).toStrictEqual([1, 1, 2]);
      expect(first.every(member => member.choice !== undefined)).toBe(true);
      expect(first[0].choice!.groupId).toBe(first[1].choice!.groupId);
      expect(first[0].choice!.branchId).not.toBe(first[1].choice!.branchId);
      expect(next.map(member => member.choice))
        .toStrictEqual([first[0].choice, first[1].choice, first[row.selected].choice]);
      for (const index of [0, 1]) {
        expect(next[index].amounts).toStrictEqual(first[index].amounts);
        expect(next[index].schedule?.recurrence?.offset).toBe(index ? 60 : 30);
        expect(next[index].schedule?.recurrence?.offsetMin).toBeUndefined();
        expect(next[index].schedule?.recurrence?.offsetMax).toBeUndefined();
      }
      const replacement = next[2].schedule?.recurrence;
      expect(next[2].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(replacement?.offset).toBe(row.policy === "minimum" ? undefined : row.offset);
      expect(replacement?.offsetMin).toBe(row.policy === "minimum" ? row.offset : undefined);
      expect(replacement?.offsetMax).toBeUndefined();
      for (const index of [0, 1]) {
        const choice = first[index].choice!;
        const options = { ...q624627Query, from: "2027-01-08T00:00:00Z",
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        if (row.policy === "minimum" && index === row.selected) {
          q624627TimingRequired(() => nextDueDoses(input, options));
          q624627TimingRequired(() => nextDueDosesDetailed(input, options));
          q624627TimingRequired(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }));
        } else {
          const times = row.clocks[index]!.map(clock => "2027-01-08T" + clock + ":00+00:00");
          expect(nextDueDoses(input, options)).toStrictEqual(times);
          expect(nextDueDosesDetailed(input, options).map(dose => ({
            time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value,
            choice: dose.administration.choice
          }))).toStrictEqual(times.map((time, position) => ({
            time, amount: index === row.selected && position === 1 ? 2 : 1, choice
          })));
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }))
            .toMatchObject({ totalUnits: index === row.selected ? 21 : 14, unit: "tab" });
        }
      }
      expect(course.instruction).toBe(row.source);
      expect(input).toStrictEqual(inputBefore); expect(course).toStrictEqual(courseBefore);
    }
    expect(parsed).toStrictEqual(parsedBefore);
  });
});


describe("FULL625273 projected replacement branch ownership", () => {
  it("I04 retains the after branch through a second exact dinner replacement", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets for 7 days, then increase only the after-dinner dose to 3 tablets for 7 days";
    const parsed = parseSig(source), parsedBefore = structuredClone(parsed);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(3);
      const first = course.stages[0].administrations, final = course.stages[2].administrations;
      expect(first).toHaveLength(2); expect(final).toHaveLength(3);
      expect(first.map(member => member.schedule?.recurrence?.anchors))
        .toStrictEqual([["ACM", "ACV"], ["PCM", "PCV"]]);
      expect(final.map(member => member.schedule?.recurrence?.anchors))
        .toStrictEqual([["ACM", "ACV"], ["PCM"], ["PCV"]]);
      expect(final.map(member => member.amounts?.[0].quantity?.value)).toStrictEqual([1, 1, 3]);
      expect(first.every(member => member.choice !== undefined)).toBe(true);
      expect(first[0].choice!.groupId).toBe(first[1].choice!.groupId);
      expect(first[0].choice!.branchId).not.toBe(first[1].choice!.branchId);
      expect(final.map(member => member.choice))
        .toStrictEqual([first[0].choice, first[1].choice, first[1].choice]);
      expect(final.map(member => member.schedule?.recurrence?.offset)).toStrictEqual([30, 60, 60]);
      for (const branch of [0, 1]) {
        const choice = first[branch].choice!;
        const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 2, eventClock: { CM: "08:00", CV: "18:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        for (const [day, dinnerAmount] of [["08", 2], ["15", 3]] as const) {
          const times = (branch ? ["09:00", "19:00"] : ["07:30", "17:30"])
            .map(clock => "2027-01-" + day + "T" + clock + ":00+00:00");
          const selected = { ...options, from: "2027-01-" + day + "T00:00:00Z" };
          expect(nextDueDoses(input, selected)).toStrictEqual(times);
          expect(nextDueDosesDetailed(input, selected).map(dose => ({
            time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value,
            choice: dose.administration.choice
          }))).toStrictEqual(times.map((time, position) => ({
            time, amount: branch && position === 1 ? dinnerAmount : 1, choice
          })));
        }
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 21, durationUnit: "d" }))
          .toMatchObject({ totalUnits: branch ? 63 : 42, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(parsedBefore);
  });
});


describe("FULL625273 projected same-times inheritance", () => {
  it("I06 retains both original timing choices after a selected hold", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast for 7 days; hold the before-breakfast dose if dizzy; then take 2 tablets at the same times for 7 days";
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages.map(stage => stage.administrations.length)).toStrictEqual([2, 2]);
      const first = course.stages[0].administrations, next = course.stages[1].administrations;
      expect(next.map(member => member.amounts?.[0].quantity?.value)).toStrictEqual([2, 2]);
      expect(next.map(member => member.schedule?.recurrence?.anchors)).toStrictEqual([["ACM"], ["PCM"]]);
      expect(next.map(member => member.schedule?.recurrence?.offset)).toStrictEqual([30, 60]);
      expect(next.map(member => member.schedule?.recurrence?.courseLength?.value)).toStrictEqual([7, 7]);
      expect(next.map(member => member.choice)).toStrictEqual(first.map(member => member.choice));
      expect(first.every(member => member.choice !== undefined)).toBe(true);
      for (const [branch, member] of first.entries()) {
        const choice = member.choice!, clock = branch ? "09:00" : "07:30";
        const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
          timeZone: "UTC", limit: 2, eventClock: { CM: "08:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected = ["08", "09"].map(day => "2027-01-" + day + "T" + clock + ":00+00:00");
        expect(nextDueDoses(input, options)).toStrictEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value,
          choice: dose.administration.choice
        }))).toStrictEqual(expected.map(time => ({ time, amount: 2, choice })));
        for (const dizzy of [false, true]) {
          const phaseOne = { ...options, from: "2027-01-01T00:00:00Z",
            evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { dizzy }) };
          const firstDay = branch === 0 && dizzy ? [] : ["2027-01-01T" + clock + ":00+00:00"];
          expect(nextDueDoses(input, phaseOne).filter(time => time.startsWith("2027-01-01T")))
            .toStrictEqual(firstDay);
          expect(nextDueDosesDetailed(input, phaseOne).filter(dose => dose.time.startsWith("2027-01-01T"))
            .map(dose => ({ time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value,
              choice: dose.administration.choice })))
            .toStrictEqual(firstDay.map(time => ({ time, amount: 1, choice })));
          expect(calculateTotalUnits({ dosage: input, ...phaseOne, durationValue: 1, durationUnit: "d" }))
            .toStrictEqual({ totalUnits: firstDay.length, unit: "tab", quantityKind: "scheduled" });
        }
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});


const q429Fixtures = [
  {
    "id": "I04 retains the dotted Thai hold clock",
    "finding": "I04",
    "source": "รับประทาน 1 เม็ด เวลา 8 น. และ 20 น. ถ้าเวียนหัว ให้งดยาเวลา 8 น.",
    "parseOptions": {
      "locale": "th"
    }
  },
  {
    "id": "I04 retains the complete-word Thai hold clock control",
    "finding": "I04",
    "control": true,
    "source": "รับประทาน 1 เม็ด เวลา 8 น. และ 20 น. ถ้าเวียนหัว ให้งดยาเวลา 8 นาฬิกา",
    "parseOptions": {
      "locale": "th"
    }
  },
  {
    "id": "I05 inherits both meal positions after a selective before-breakfast hold",
    "finding": "I05",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days; hold the before-breakfast dose if dizzy; then take 2 tablets at the same times for 7 days",
    "parseOptions": {
      "locale": "en"
    }
  },
  {
    "id": "I06 leaves the continued breakfast uncapped in the replacement phase",
    "finding": "I06",
    "source": "Take 1 tablet the next day 30 minutes before or 1 hour after breakfast and dinner, then increase only the dinner dose to 2 tablets for 7 days",
    "parseOptions": {
      "locale": "en"
    }
  },
  {
    "id": "B05 retains the Thai hourly maximum without a standing dose",
    "finding": "B05",
    "source": "ไม่เกิน 4 เม็ด ชั่วโมง ละ",
    "parseOptions": {
      "locale": "th"
    }
  },
  {
    "id": "B05 retains ordinary Thai hourly cadence",
    "finding": "B05",
    "control": true,
    "source": "รับประทาน 1 เม็ด ชั่วโมง ละ",
    "parseOptions": {
      "locale": "th"
    }
  },
  {
    "id": "B18 keeps the complete qualified every-meal nominal",
    "finding": "B18",
    "source": "Take 1 tablet every morning meal with milk",
    "parseOptions": {
      "locale": "en",
      "instructionConceptMap": {
        "morning meal with milk": {
          "code": "morning-meal-with-milk",
          "display": "morning meal with milk",
          "role": AdviceArgumentRole.MealState
        }
      }
    }
  },
  {
    "id": "B18 keeps the unqualified every-meal recurrence",
    "finding": "B18",
    "control": true,
    "source": "Take 1 tablet every morning meal",
    "parseOptions": {
      "locale": "en",
      "instructionConceptMap": {
        "morning meal with milk": {
          "code": "morning-meal-with-milk",
          "display": "morning meal with milk",
          "role": AdviceArgumentRole.MealState
        }
      }
    }
  }
] as const;

describe("FULL6254296665 hold, continuation and qualified timing ownership", () => {
  const at = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 4, eventClock: { CM: "08:00", CV: "18:00" } };

  it("I04 scopes dotted Thai hold clocks to the selected administration", () => {
    for (const fixture of [q429Fixtures[0], q429Fixtures[1]]) {
      const parsed = parseSig(fixture.source, fixture.parseOptions), original = structuredClone(parsed);
      for (const input of q589Views(parsed)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages[0].administrations;
        expect(members).toHaveLength(2);
        const morning = members.find(member => member.schedule?.recurrence?.clocks?.includes("08:00:00"))!;
        const evening = members.find(member => member.schedule?.recurrence?.clocks?.includes("20:00:00"))!;
        expect(morning).toBeDefined(); expect(evening).toBeDefined();
        expect(morning.schedule?.recurrence?.clocks).toStrictEqual(["08:00:00"]);
        expect(evening.schedule?.recurrence?.clocks).toStrictEqual(["20:00:00"]);
        expect(morning.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(evening.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(morning.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "เวียนหัว" } });
        expect(evening.predicate).toBeUndefined();
        for (const dizzy of [false, true]) {
          const options = { ...at, limit: 2,
            evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { "เวียนหัว": dizzy }) };
          const expected = dizzy ? ["2027-01-01T20:00:00+00:00", "2027-01-02T20:00:00+00:00"]
            : ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"];
          expect(nextDueDoses(input, options)).toStrictEqual(expected);
          expect(nextDueDosesDetailed(input, options).map(dose => ({
            time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value
          }))).toStrictEqual(expected.map(time => ({ time, amount: 1 })));
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
            .toStrictEqual({ totalUnits: dizzy ? 2 : 4, unit: "tab", quantityKind: "scheduled" });
        }
        expect(course.instruction).toBe(fixture.source);
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
  });

  it("I05 inherits complete current meal choices after a selective hold", () => {
    const fixture = q429Fixtures[2], parsed = parseSig(fixture.source, fixture.parseOptions);
    const original = structuredClone(parsed);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages.map(stage => stage.administrations.length)).toStrictEqual([3, 2]);
      const first = course.stages[0].administrations, next = course.stages[1].administrations;
      expect(first.map(member => member.schedule?.recurrence?.anchors)).toStrictEqual([["ACV"], ["ACM"], ["PCM", "PCV"]]);
      expect(first[0].choice).toStrictEqual(first[1].choice);
      expect(first[0].choice?.branchId).not.toBe(first[2].choice?.branchId);
      expect(next.map(member => member.amounts?.[0].quantity?.value)).toStrictEqual([2, 2]);
      expect(next.map(member => [...(member.schedule?.recurrence?.anchors ?? [])].sort()))
        .toStrictEqual([["ACM", "ACV"], ["PCM", "PCV"]]);
      expect(next.map(member => member.schedule?.recurrence?.offset)).toStrictEqual([30, 60]);
      expect(next.map(member => member.schedule?.recurrence?.courseLength?.value)).toStrictEqual([7, 7]);
      expect(next.map(member => member.choice)).toStrictEqual([first[0].choice, first[2].choice]);
      for (const [branch, member] of [first[0], first[2]].entries()) {
        const choice = member.choice!;
        expect(choice).toBeDefined();
        const options = { ...at, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const clocks = branch ? ["09:00", "19:00"] : ["07:30", "17:30"];
        const expected = ["08", "09"].flatMap(day => clocks.map(clock => "2027-01-" + day + "T" + clock + ":00+00:00"));
        const later = { ...options, from: "2027-01-08T00:00:00Z" };
        expect(nextDueDoses(input, later)).toStrictEqual(expected);
        expect(nextDueDosesDetailed(input, later).map(dose => ({
          time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value, choice: dose.administration.choice
        }))).toStrictEqual(expected.map(time => ({ time, amount: 2, choice })));
        for (const dizzy of [false, true]) {
          const continued = { ...later,
            evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { dizzy }) };
          expect(nextDueDoses(input, continued)).toStrictEqual(expected);
          expect(nextDueDosesDetailed(input, continued).map(dose => ({
            time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value, choice: dose.administration.choice
          }))).toStrictEqual(expected.map(time => ({ time, amount: 2, choice })));
          const selected = { ...options, limit: 2,
            evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { dizzy }) };
          const phaseOne = !branch && dizzy
            ? ["2027-01-01T17:30:00+00:00", "2027-01-02T17:30:00+00:00"]
            : clocks.map(clock => "2027-01-01T" + clock + ":00+00:00");
          expect(nextDueDoses(input, selected)).toStrictEqual(phaseOne);
          expect(nextDueDosesDetailed(input, selected).map(dose => ({
            time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value
          }))).toStrictEqual(phaseOne.map(time => ({ time, amount: 1 })));
        }
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: "d",
          evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { dizzy: false }) }))
          .toStrictEqual({ totalUnits: 42, unit: "tab", quantityKind: "scheduled" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("I06 confines the counted event allowance to its authored phase", () => {
    const fixture = q429Fixtures[3], parsed = parseSig(fixture.source, fixture.parseOptions);
    const original = structuredClone(parsed);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages.map(stage => stage.administrations.length)).toStrictEqual([2, 4]);
      const first = course.stages[0].administrations, next = course.stages[1].administrations;
      expect(first.map(member => member.schedule?.recurrence?.count)).toStrictEqual([2, 2]);
      expect(next.map(member => member.schedule?.recurrence?.count)).toStrictEqual([undefined, undefined, undefined, undefined]);
      expect(next.map(member => member.schedule?.recurrence?.anchors)).toStrictEqual([["ACM"], ["PCM"], ["ACV"], ["PCV"]]);
      expect(next.map(member => member.schedule?.recurrence?.offset)).toStrictEqual([30, 60, 30, 60]);
      expect(next.map(member => member.schedule?.recurrence?.courseLength?.value)).toStrictEqual([7, 7, 7, 7]);
      expect(next.map(member => member.amounts?.[0].quantity?.value)).toStrictEqual([1, 1, 2, 2]);
      expect(next.map(member => member.choice)).toStrictEqual([first[0].choice, first[1].choice, first[0].choice, first[1].choice]);
      for (const [branch, member] of first.entries()) {
        const choice = member.choice!;
        expect(choice).toBeDefined();
        const options = { ...at, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const clocks = branch ? ["09:00", "19:00"] : ["07:30", "17:30"];
        expect(nextDueDoses(input, { ...options, limit: 2 }))
          .toStrictEqual(clocks.map(clock => "2027-01-02T" + clock + ":00+00:00"));
        for (const day of ["03", "07"] as const) {
          const nextDay = day === "03" ? "04" : "08";
          const expected = [day, nextDay].flatMap(date => clocks.map(clock => "2027-01-" + date + "T" + clock + ":00+00:00"));
          const selected = { ...options, from: "2027-01-" + day + "T00:00:00Z" };
          expect(nextDueDoses(input, selected)).toStrictEqual(expected);
          expect(nextDueDosesDetailed(input, selected).map(dose => ({
            time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value, choice: dose.administration.choice
          }))).toStrictEqual(expected.map((time, position) => ({ time, amount: position % 2 ? 2 : 1, choice })));
        }
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 10, durationUnit: "d" }))
          .toStrictEqual({ totalUnits: 23, unit: "tab", quantityKind: "scheduled" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("B05 assigns the Thai hourly denominator to the cumulative maximum", () => {
    const fixture = q429Fixtures[4], parsed = parseSig(fixture.source, fixture.parseOptions);
    const original = structuredClone(parsed);
    const token = q589LexInput(fixture.source, fixture.parseOptions).find(value => value.canonical === "hourly")!;
    expect(token).toBeDefined(); expect(token.unitDenominator).toBe(true);
    expect(fixture.source.slice(token.sourceStart, token.sourceEnd)).toBe("ชั่วโมง ละ");
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
      expect(members[0].limits).toMatchObject([{ scope: "period",
        amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "h" } }]);
      expect(nextDueDoses(input, at)).toStrictEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...at, durationValue: 2, durationUnit: "h" }))
        .toThrow("prescribed quantity per administration is missing");
      expect(course.instruction).toBe(fixture.source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
    // The existing ordinary input is retained without adding bare-hourly
    // cadence admission to this maximum-period correction.
    const control = q429Fixtures[5], ordinary = parseSig(control.source, control.parseOptions);
    const ordinaryBefore = structuredClone(ordinary);
    for (const input of q589Views(ordinary)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.limits).toBeUndefined();
      expect(course.instruction).toBe(control.source);
      expect(input).toStrictEqual(before);
    }
    expect(ordinary).toStrictEqual(ordinaryBefore);
  });

  it("B18 retains a qualified every-meal nominal without a bare event schedule", () => {
    for (const [position, fixture] of [q429Fixtures[6], q429Fixtures[7]].entries()) {
      const parsed = parseSig(fixture.source, fixture.parseOptions), original = structuredClone(parsed);
      for (const input of q589Views(parsed)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1); expect(course.stages[0].administrations).toHaveLength(1);
        const member = course.stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const options = { ...at, limit: 2, frequencyDefaults: { byFrequency: { "freq:1/d": ["12:00"] } } };
        if (position === 0) {
          expect(member.schedule?.recurrence?.anchors).toBeUndefined();
          expect(member.schedule?.recurrence?.period).toBeUndefined();
          expect(nextDueDoses(input, options)).toStrictEqual([]);
          expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
            .toThrow("no executable frequency or dosing time");
          for (const locale of ["en", "th"] as const) {
            const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
            expect(text).toMatch(/\b1\s*(?:tablet|เม็ด)/iu);
            expect(text.replace(/\s+/gu, "").toLowerCase()).toContain("everymorningmealwithmilk");
            expect(text).not.toMatch(/breakfast|อาหารเช้า/iu);
          }
        } else {
          expect(member.schedule?.recurrence).toMatchObject({ anchors: ["CM"], period: 1, periodUnit: "d" });
          expect(nextDueDoses(input, options)).toStrictEqual([
            "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
            .toStrictEqual({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
        }
        expect(course.instruction).toBe(fixture.source);
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
  });
});


describe("FULL626347 complete continuation and fractional reference", () => {
  it("I08 retains the independent bedtime dose alongside the original breakfast choices after a selective hold", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime for 7 days; hold the before-breakfast dose if dizzy; then take 2 tablets at the same times for 7 days.";
    const parsed = parseSig(source), original = structuredClone(parsed);
    expect(parsed.warnings).toStrictEqual([]);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages.map(stage => stage.administrations.length)).toStrictEqual([3, 3]);
      const first = course.stages[0].administrations, next = course.stages[1].administrations;
      expect(first.map(member => member.schedule?.recurrence?.anchors)).toStrictEqual([["HS"], ["ACM"], ["PCM"]]);
      expect(next.map(member => member.schedule?.recurrence?.anchors)).toStrictEqual([["HS"], ["ACM"], ["PCM"]]);
      expect(next.map(member => member.schedule?.recurrence?.offset)).toStrictEqual([undefined, 30, 60]);
      expect(next.map(member => member.schedule?.recurrence?.courseLength?.value)).toStrictEqual([7, 7, 7]);
      expect(next.map(member => member.amounts?.[0].quantity?.value)).toStrictEqual([2, 2, 2]);
      expect(first[0].choice).toBeUndefined();
      expect(next[0].choice).toBeUndefined();
      expect(next.slice(1).map(member => member.choice)).toStrictEqual(first.slice(1).map(member => member.choice));
      expect(first[1].choice).toBeDefined();
      expect(first[2].choice).toBeDefined();
      expect(first[1].choice!.groupId).toBe(first[2].choice!.groupId);
      expect(first[1].choice!.branchId).not.toBe(first[2].choice!.branchId);
      expect(first[0].predicate).toBeUndefined();
      expect(first[1].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy", expected: true } });
      expect(first[2].predicate).toBeUndefined();
      for (const [branch, member] of first.slice(1).entries()) {
        const choice = member.choice!, breakfast = branch ? "09:00" : "07:30";
        const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
          timeZone: "UTC", limit: 4, eventClock: { CM: "08:00", HS: "22:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected = ["08", "09"].flatMap(day =>
          [breakfast, "22:00"].map(clock => "2027-01-" + day + "T" + clock + ":00+00:00"));
        expect(nextDueDoses(input, options)).toStrictEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value,
          choice: dose.administration.choice
        }))).toStrictEqual(expected.map((time, index) => ({ time, amount: 2, choice: index % 2 ? next[0].choice : choice })));
        for (const dizzy of [false, true]) {
          const phaseTwo = { ...options,
            evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { dizzy }) };
          expect(nextDueDoses(input, phaseTwo)).toStrictEqual(expected);
          expect(nextDueDosesDetailed(input, phaseTwo).map(dose => ({
            time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value,
            choice: dose.administration.choice
          }))).toStrictEqual(expected.map((time, index) => ({ time, amount: 2, choice: index % 2 ? next[0].choice : choice })));
          const phaseOne = { ...options, from: "2027-01-01T00:00:00Z",
            evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { dizzy }) };
          const clocks = !branch && dizzy ? ["22:00"] : [breakfast, "22:00"];
          const dayOne = clocks.map(clock => "2027-01-01T" + clock + ":00+00:00");
          expect(nextDueDoses(input, phaseOne).filter(time => time.startsWith("2027-01-01T"))).toStrictEqual(dayOne);
          expect(nextDueDosesDetailed(input, phaseOne).filter(dose => dose.time.startsWith("2027-01-01T"))
            .map(dose => ({ time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value })))
            .toStrictEqual(dayOne.map(time => ({ time, amount: 1 })));
          expect(calculateTotalUnits({ dosage: input, ...phaseOne, durationValue: 1, durationUnit: "d" }))
            .toStrictEqual({ totalUnits: clocks.length, unit: "tab", quantityKind: "scheduled" });
        }
        expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-01T00:00:00Z",
          durationValue: 14, durationUnit: "d",
          evaluateCondition: (condition: Parameters<typeof q589Evaluate>[0]) => q589Evaluate(condition, { dizzy: false }) }))
          .toStrictEqual({ totalUnits: 42, unit: "tab", quantityKind: "scheduled" });
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("B03 retains the complete fractional range through an of-unit complement", () => {
    const rows = [
      { source: "Reinsert the ring breakfast with juice minus a quarter to 0.5 of an hour",
        quantity: { range: { low: 0.25, high: 0.5 }, unit: "h" } },
      { source: "Reinsert the ring breakfast with juice minus a quarter to half an hour",
        quantity: { range: { low: 0.25, high: 0.5 }, unit: "h" } },
      { source: "Reinsert the ring breakfast with juice minus 0.5 of an hour",
        quantity: { value: 0.5, unit: "h" } }
    ];
    for (const row of rows) {
      const parsed = parseSig(row.source), original = structuredClone(parsed);
      expect(parsed.warnings).toStrictEqual([]);
      for (const input of q589Views(parsed)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        const member = course.stages[0].administrations[0], actions = member.syntax?.instructionGraph?.actions;
        expect(actions).toHaveLength(1);
        expect(actions![0].predicate.lemma).toBe("reinsert");
        const objects = actions![0].args.filter(argument => argument.role === AdviceArgumentRole.Object);
        expect(objects).toHaveLength(1);
        expect(objects[0].text).toBe("the ring");
        const times = actions![0].args.filter(argument => argument.role === AdviceArgumentRole.Time);
        expect(times).toHaveLength(1);
        expect(times[0]).toMatchObject({ relation: AdviceRelation.Before, normalized: "CM" });
        expect({ value: times[0].quantity?.value, range: times[0].quantity?.range, unit: times[0].quantity?.unit })
          .toStrictEqual({ value: undefined, range: undefined, ...row.quantity });
        expect(times[0].text).toBe(row.source.slice(row.source.indexOf("breakfast")));
        expect(times[0].span).toBeDefined();
        expect(row.source.slice(times[0].span!.start, times[0].span!.end)).toBe(times[0].text);
        expect(member.schedule?.recurrence?.anchors).toBeUndefined();
        expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        expect(member.amounts).toBeUndefined();
        for (const locale of ["en", "th"] as const)
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(row.source + ".");
        expect(nextDueDoses(input, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 4 })).toStrictEqual([]);
        expect(course.instruction).toBe(row.source);
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
  });
});


import {
  getMedicationLexerLocalePack as pack628888, registerMedicationLexerLocalePack as register628888
} from "../src/index";
import { splitMedicationScriptRuns as runs628888 } from "../src/lexer/surface-segmenter";

describe("FULL6288888445 registered clock and script boundaries", () => {
  it("I09 keeps both clocks and source spans across a slash touching a multiword suffix", () => {
    const previous = pack628888("en")!;
    register628888({
      ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours", "local"]],
      apply(tokens, input) {
        const base = previous.apply(tokens, input);
        return base.map((token, index) => {
          const hour = base[index - 1], end = base[index + 1];
          if (hour?.kind !== "NUMBER" || token.lower !== "hours" || end?.lower !== "local") return token;
          expect(input.slice(hour.sourceStart, end.sourceEnd)).toBe(hour.original + " hours local");
          return { ...token, clockSuffixLength: 2 };
        });
      }
    });
    try {
      for (const slash of ["/", "/ ", " /", " / "]) {
        const source = "Take 1 tablet at 8 hours local" + slash + "20 hours local";
        const tokens = q589LexInput(source, { locale: "en" });
        const left = source.indexOf("8"), right = source.indexOf("20"), divider = source.indexOf("/");
        expect(tokens.filter(t => t.sourceStart >= left).map(t => [
          t.original, t.sourceStart, t.sourceEnd, source.slice(t.sourceStart, t.sourceEnd)
        ])).toEqual([
          ["8", left, left + 1, "8"], ["hours", left + 2, left + 7, "hours"],
          ["local", left + 8, left + 13, "local"], ["/", divider, divider + 1, "/"],
          ["20", right, right + 2, "20"], ["hours", right + 3, right + 8, "hours"],
          ["local", right + 9, right + 14, "local"]
        ]);
        expect(tokens.filter(t => t.lower === "hours").map(t => t.clockSuffixLength)).toEqual([2, 2]);
        const parsed = parseSig(source, { locale: "en" });
        expect(parsed.input).toBe(source);
        for (const input of q589Views(parsed)) {
          const saved = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
          expect(members).toHaveLength(1);
          expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
          expect(nextDueDoses(input, { ...q589Query, limit: 4 })).toEqual([
            "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
            "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage: input, ...q589Query, durationValue: 2, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 4, unit: "tab" });
          expect(input).toStrictEqual(saved);
        }
      }
      const fraction = parseSig("Take 1/2 tablet at 20 hours local", { locale: "en" });
      for (const input of q589Views(fraction)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 0.5, unit: "tab" });
        expect(member.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      }
      const incomplete = q589LexInput("Take 1 tablet at 8 hours other/20 hours local", { locale: "en" });
      expect(incomplete.map(t => t.original)).toContain("other/20");
    } finally {
      register628888(previous);
    }
  });

  it("B10 restores the Thai pack without a temporary boundary while partial overrides inherit", () => {
    const saved = pack628888("th")!;
    const split = () => runs628888("BIDμ").map(run => [run.text, run.offset]);
    expect(saved.scriptBoundary).toBeUndefined();
    expect(split()).toEqual([["BIDμ", 0]]);
    try {
      register628888({ ...saved, scriptBoundary: /μ/u });
      expect(split()).toEqual([["BID", 0], ["μ", 3]]);
      register628888({ locale: saved.locale, apply: saved.apply });
      expect(split()).toEqual([["BID", 0], ["μ", 3]]);
      register628888(saved);
      expect(split()).toEqual([["BIDμ", 0]]);
      expect(pack628888("th")!.scriptBoundary).toBeUndefined();
      expect(pack628888("th")!.apply).toBe(saved.apply);
      expect(pack628888("th")!.clockSuffixSequences).toStrictEqual(saved.clockSuffixSequences);
    } finally {
      register628888({ ...saved, scriptBoundary: saved.scriptBoundary });
    }
  });
});

describe("finite track openings and independently proved phase completion", () => {
  const completionViews = (native: CanonicalCourse) => {
    const before = structuredClone(native), projected = projectCanonicalCourse(native);
    expect(native).toStrictEqual(before);
    return [structuredClone(native), structuredClone(projected.fhir), structuredClone(projected.fhirNext)];
  };

  for (const shared of [false, true]) for (const cycles of [1, 2]) {
    it("keeps " + cycles + " finite cycle(s) after a calendar prelude with " + (shared ? "shared" : "ordinary") + " counts", () => {
      const native: CanonicalCourse = {
        kind: "course", trackCycles: [{ members: [1], interval: { value: 14, unit: "d" }, count: cycles }],
        stages: [
          { administrations: [{
            kind: "administration", sourceMember: 0, amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
              clocks: ["08:00:00"], dayOfWeek: [FhirDayOfWeek.Monday], count: 2,
              calendarWindow: { end: cycles === 1 ? "2027-01-11" : "2027-01-25" } } }
          }] },
          { administrations: [{
            kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 2, unit: "tab" } }],
            schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
              clocks: ["08:00:00"], ...(shared
                ? { sharedCount: { groupId: "finite-track-dose", count: 1 } } : { count: 1 }) } }
          }] }
        ]
      };
      const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 10 };
      // The Mondays are January 4/11 and January 18/25. A same-clock successor
      // follows the final accepted Monday, while the last track owns no next opening.
      const expected = ["2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00",
        "2027-01-12T08:00:00+00:00", ...(cycles === 2 ? ["2027-01-26T08:00:00+00:00"] : [])];
      const values = [1, 1, 2, ...(cycles === 2 ? [2] : [])];
      for (const input of completionViews(native)) {
        const before = structuredClone(input), optionsBefore = structuredClone(options);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0].quantity?.value
        }))).toEqual(expected.map((time, index) => ({ time, value: values[index] })));
        expect(nextDueDoses(input, { ...options, from: "2027-02-01T00:00:00Z" })).toEqual([]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 35, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: cycles === 1 ? 4 : 6, unit: "tab" });
        expect(input).toStrictEqual(before); expect(options).toStrictEqual(optionsBefore);
      }
    });
  }

  const phaseCases: Array<{
    id: string; comparator?: "~" | "<="; count: number; infusion?: "exact" | "range";
    expected: { due: string[]; values: number[]; late: string[]; totalUnits?: number; supplyError?: string };
  }> = [
  {
    "id": "I02-approximate-incomplete",
    "comparator": "~",
    "count": 2,
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00"
      ],
      "values": [
        1
      ],
      "late": [],
      "totalUnits": 1
    }
  },
  {
    "id": "I02-upper-qualified-incomplete",
    "comparator": "<=",
    "count": 2,
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00"
      ],
      "values": [
        1
      ],
      "late": [],
      "totalUnits": 1
    }
  },
  {
    "id": "I02-exact-authored-end",
    "count": 2,
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-03T09:00:00+00:00"
      ],
      "values": [
        1,
        2
      ],
      "late": [],
      "totalUnits": 3
    }
  },
  {
    "id": "I02-approximate-completed-count",
    "comparator": "~",
    "count": 1,
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-03T09:00:00+00:00"
      ],
      "values": [
        1,
        2
      ],
      "late": [],
      "totalUnits": 3
    }
  },
  {
    "id": "I02-accepted-infusion-past-qualified-fence",
    "comparator": "~",
    "count": 1,
    "infusion": "exact",
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-04T09:00:00+00:00"
      ],
      "values": [
        250,
        500
      ],
      "late": [],
      "totalUnits": 750
    }
  },
  {
    "id": "I02-unresolved-infusion-qualified-fence",
    "comparator": "~",
    "count": 1,
    "infusion": "range",
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00"
      ],
      "values": [
        250
      ],
      "late": [],
      "supplyError": "course-duration-unresolved"
    }
  },
  {
    "id": "I02-unresolved-infusion-exact-authored-end",
    "count": 1,
    "infusion": "range",
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-03T09:00:00+00:00"
      ],
      "values": [
        250,
        500
      ],
      "late": [],
      "totalUnits": 750
    }
  }
];

  for (const fixture of phaseCases) it(fixture.id + " keeps the owned completion rather than a search fence", () => {
    const unit = fixture.infusion ? "mL" : "tab";
    const native: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", sourceMember: 0, amounts: [{ quantity: { value: fixture.infusion ? 250 : 1, unit } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
          clocks: ["08:00:00"], sharedCount: { groupId: "shared-first-phase", count: fixture.count },
          courseLength: { value: 1, unit: "d", ...(fixture.comparator ? { comparator: fixture.comparator } : {}) },
          ...(fixture.infusion ? { occurrenceDuration: 24, occurrenceDurationUnit: FhirPeriodUnit.Hour,
            ...(fixture.infusion === "range" ? { occurrenceDurationMax: 48 } : {}) } : {}) } }
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: fixture.infusion ? 500 : 2, unit } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const options = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 10 };
    for (const input of completionViews(native)) {
      const before = structuredClone(input), optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toEqual(fixture.expected.due);
      expect(nextDueDosesDetailed(input, options).map(dose => ({
        time: dose.time, value: dose.administration.amounts?.[0].quantity?.value
      }))).toEqual(fixture.expected.due.map((time, index) => ({ time, value: fixture.expected.values[index] })));
      expect(nextDueDoses(input, { ...options, from: "2027-01-06T00:00:00Z" })).toEqual(fixture.expected.late);
      const total = () => calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: FhirPeriodUnit.Day });
      if (fixture.expected.supplyError)
        expect(total).toThrow(expect.objectContaining({ code: fixture.expected.supplyError }));
      else expect(total()).toMatchObject({ totalUnits: fixture.expected.totalUnits, unit });
      expect(input).toStrictEqual(before); expect(options).toStrictEqual(optionsBefore);
    }
  });
});


describe("FULL626347 accepted completion and bounded calendar execution", () => {
  // Each literal is frozen before the first installed4f7 observation. Expected
  // dates/quantities follow the authored count, duration and actual hold date.
  const cases = [
    {"id":"I01-ordinary-approximate-infusion","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":1}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I01-ordinary-upper-infusion","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"<="},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":1}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I01-ordinary-exact-end","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d"},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":1}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I01-ordinary-qualified-range","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationMax":48,"occurrenceDurationUnit":"h","count":1}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00"],"values":[250],"late":[],"supplyError":"course-duration-unresolved"}},
    {"id":"I01-ordinary-exact-range","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d"},"occurrenceDuration":24,"occurrenceDurationMax":48,"occurrenceDurationUnit":"h","count":1}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I01-ordinary-independent-phase-end","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":1}},"phaseEnd":{"anchor":"treatment-start","displacement":{"value":1,"unit":"d"}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I01-ordinary-incomplete-count","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":2}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00"],"values":[250],"late":[],"totalUnits":250}},
    {"id":"I02-ordinary-bounded","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"totalUnits":4}},
    {"id":"I02-ordinary-valid-later-control","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-25"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"totalUnits":4}},
    {"id":"I02-ordinary-later-relevant-control","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":15,"lateFrom":"2027-02-01T00:00:00Z","expected":{"supplyError":"invalid-stage-order"}},
    {"id":"I02-shared-bounded","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"totalUnits":4}},
    {"id":"I02-shared-valid-later-control","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-25"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"totalUnits":4}},
    {"id":"I02-shared-later-relevant-control","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":15,"lateFrom":"2027-02-01T00:00:00Z","expected":{"supplyError":"invalid-stage-order"}},
    {"id":"I02-negative-absolute-lead-control","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"explicitEvents":["2027-01-18T08:00:00Z"],"recurrence":{"count":1}},"delayMinutes":-10080}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"supplyError":"invalid-stage-order"}},
    {"id":"B01-monday-known-first","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:30:00+00:00"],"values":[1],"late":[]}},
    {"id":"B01-sunday-withheld","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-03T00:00:00Z","from":"2027-01-03T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[]}},
    {"id":"B01-saturday-displaced-into-sunday","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-02T23:45:00Z","from":"2027-01-02T23:45:00Z","timeZone":"UTC","limit":10},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[]}},
    {"id":"B01-sunday-displaced-into-monday","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-03T23:45:00Z","from":"2027-01-03T23:45:00Z","timeZone":"UTC","limit":10},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:15:00+00:00"],"values":[1],"late":[]}},
    {"id":"B01-no-hold-control","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:30:00+00:00"],"values":[1],"late":[]}},
  ];
  for (const fixture of cases) it(fixture.id + " preserves the authored executable meaning", () => {
    const native = fixture.native as CanonicalCourse;
    const projected = projectCanonicalCourse(native);
    const expected: { due?: string[]; values?: number[]; late?: string[];
      totalUnits?: number; supplyError?: string } = fixture.expected;
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const optionsBefore = structuredClone(options);
      if (expected.due) {
        expect(nextDueDoses(input, options)).toEqual(expected.due);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0]?.quantity?.value
        }))).toEqual(expected.due.map((time, index) => ({ time, value: expected.values![index] })));
      }
      if (expected.late)
        expect(nextDueDoses(input, { ...options, from: fixture.lateFrom })).toEqual(expected.late);
      if (expected.supplyError || expected.totalUnits !== undefined) {
        const total = () => calculateTotalUnits({ dosage: input, ...options,
          durationValue: fixture.supplyDays, durationUnit: FhirPeriodUnit.Day });
        if (expected.supplyError) expect(total).toThrow(expect.objectContaining({ code: expected.supplyError }));
        else expect(total()).toMatchObject({ totalUnits: expected.totalUnits,
          unit: native.stages[0].administrations[0].amounts?.[0]?.quantity?.unit });
      }
      expect(input).toStrictEqual(before);
      expect(options).toStrictEqual(optionsBefore);
    }
  });
});

describe("FULL626717 accepted completion and bounded due queries", () => {
  const cases = [
    {"id":"I05-explicit-approximate","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-upper","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"<="},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-exact","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d"},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-qualified-duration-range","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationMax":48,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00"],"values":[250],"late":[],"supplyError":"course-duration-unresolved"}},
    {"id":"I05-explicit-exact-course-duration-range","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d"},"occurrenceDuration":24,"occurrenceDurationMax":48,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-independent-hard-end","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]},"phaseEnd":{"anchor":"treatment-start","displacement":{"value":1,"unit":"d"}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-count-one-control","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":1},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-later-start-excluded","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z","2027-01-03T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-cutoff-start-excluded","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-03T00:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[],"totalUnits":0}},
    {"id":"I06-ordinary-first-only","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":1},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"due":["2027-01-12T08:00:00+00:00"],"values":[2]}},
    {"id":"I06-ordinary-later-required","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":2},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"dueError":"invalid-stage-order"}},
    {"id":"I06-ordinary-valid-later","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-25"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":2},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"due":["2027-01-12T08:00:00+00:00","2027-01-26T08:00:00+00:00"],"values":[2,2]}},
    {"id":"I06-shared-first-only","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":1},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"due":["2027-01-12T08:00:00+00:00"],"values":[2]}},
    {"id":"I06-shared-later-required","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":2},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"dueError":"invalid-stage-order"}},
    {"id":"I06-shared-valid-later","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-25"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":2},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"due":["2027-01-12T08:00:00+00:00","2027-01-26T08:00:00+00:00"],"values":[2,2]}},
    {"id":"I06-negative-lead-required","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"explicitEvents":["2027-01-18T08:00:00Z"],"recurrence":{"count":1}},"delayMinutes":-10080}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":1},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"dueError":"invalid-stage-order"}},
    {"id":"I07-unused","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorCount":0},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:30:00+00:00"],"values":[1],"late":[]}},
    {"id":"I07-used-one","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorCount":1},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[]}},
    {"id":"I07-all-used","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorCount":3},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[]}},
    {"id":"I07-no-exclusion-control","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorCount":1},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[]}},
    {"id":"I07-early-actual-history","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorDoseTimes":["2027-01-04T00:20:00Z"]},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:30:00+00:00"],"values":[1],"late":[]}},
    {"id":"I07-explicit-zero-authoritative","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorCount":0,"priorDoseTimes":["2027-01-04T00:20:00Z"]},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:30:00+00:00"],"values":[1],"late":[]}},
  ];
  for (const fixture of cases) it(fixture.id + " preserves the independent clinical contract", () => {
    const native = fixture.native as CanonicalCourse;
    const projected = projectCanonicalCourse(native);
    const expected: { due?: string[]; values?: number[]; late?: string[]; dueError?: string;
      totalUnits?: number; supplyError?: string } = fixture.expected;
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const optionsBefore = structuredClone(options);
      if (expected.dueError) {
        expect(() => nextDueDoses(input, options)).toThrow(expect.objectContaining({ code: expected.dueError }));
        expect(() => nextDueDosesDetailed(input, options)).toThrow(expect.objectContaining({ code: expected.dueError }));
      } else if (expected.due) {
        expect(nextDueDoses(input, options)).toStrictEqual(expected.due);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0]?.quantity?.value
        }))).toStrictEqual(expected.due.map((time, index) => ({ time, value: expected.values![index] })));
      }
      if (expected.late)
        expect(nextDueDoses(input, { ...options, from: fixture.lateFrom })).toStrictEqual(expected.late);
      if (expected.supplyError || expected.totalUnits !== undefined) {
        const total = () => calculateTotalUnits({ dosage: input, ...options,
          durationValue: fixture.supplyDays, durationUnit: FhirPeriodUnit.Day });
        if (expected.supplyError) expect(total).toThrow(expect.objectContaining({ code: expected.supplyError }));
        else expect(total()).toMatchObject({ totalUnits: expected.totalUnits,
          unit: native.stages[0].administrations[0].amounts?.[0]?.quantity?.unit });
      }
      expect(input).toStrictEqual(before);
      expect(options).toStrictEqual(optionsBefore);
    }
  });
});

describe("FULL6271593562 known delayed first-point ownership", () => {
  const cases: any[] = [
    {
      "id": "I05 leaves an unanchored delayed count unlocated",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [],
      "values": [],
      "lateFrom": "2027-01-02T11:00:00Z",
      "scalar": true
    },
    {
      "id": "I05 retains the first point located by the order time",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "orderedAt": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T10:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T11:00:00Z"
    },
    {
      "id": "I05 retains the first point located by a calendar start",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3,
                    "calendarWindow": {
                      "start": "2027-01-02T10:00:00Z"
                    }
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T10:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T11:00:00Z"
    },
    {
      "id": "I05 does not promote an unanchored course fallback to an order time",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          },
          {
            "start": {
              "anchor": "previous-phase-next-day"
            },
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 2,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "count": 1,
                    "clocks": [
                      "08:00:00"
                    ]
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [],
      "values": [],
      "lateFrom": "2027-01-02T11:00:00Z"
    },
    {
      "id": "I05 retains the first point after a genuinely completed predecessor",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 2,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "explicitEvents": [
                    "2027-01-02T09:00:00Z"
                  ],
                  "recurrence": {
                    "count": 1
                  }
                }
              }
            ]
          },
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T08:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T09:00:00+00:00",
        "2027-01-02T09:30:00+00:00"
      ],
      "values": [
        2,
        1
      ],
      "lateFrom": "2027-01-02T11:00:00Z"
    },
    {
      "id": "I05 does not locate a treatment-relative stage from the query alone",
      "native": {
        "kind": "course",
        "stages": [
          {
            "start": {
              "anchor": "treatment-start",
              "displacement": {
                "value": 1,
                "unit": "h"
              }
            },
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [],
      "values": [],
      "lateFrom": "2027-01-02T12:00:00Z"
    },
    {
      "id": "I05 preserves an ordered member's phaseOrigin before displacement",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                },
                "phaseOrigin": {
                  "value": 1,
                  "unit": "h"
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10,
        "orderedAt": "2027-01-02T10:00:00Z"
      },
      "due": [
        "2027-01-02T11:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T12:00:00Z"
    },
    {
      "id": "I05 preserves an ordered member's phaseStart before displacement",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                },
                "phaseStart": {
                  "anchor": "treatment-start",
                  "displacement": {
                    "value": 1,
                    "unit": "h"
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10,
        "orderedAt": "2027-01-02T10:00:00Z"
      },
      "due": [
        "2027-01-02T11:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T12:00:00Z"
    },
    {
      "id": "I05 keeps a sibling calendar origin local with dated member first",
      "expectedSource": { "stageIndex": 0, "administrationIndex": 0 },
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3,
                    "calendarWindow": {
                      "start": "2027-01-02T10:00:00Z"
                    }
                  }
                }
              },
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T10:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T11:00:00Z"
    },
    {
      "id": "I05 keeps a sibling calendar origin local with undated member first",
      "expectedSource": { "stageIndex": 0, "administrationIndex": 1 },
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              },
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3,
                    "calendarWindow": {
                      "start": "2027-01-02T10:00:00Z"
                    }
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T10:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T11:00:00Z"
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const native = fixture.native as CanonicalCourse, original = structuredClone(native);
    const projected = projectCanonicalCourse(native);
    type Administration = CanonicalCourse["stages"][number]["administrations"][number];
    const inputs: (CanonicalCourse | Administration | typeof projected.fhir | typeof projected.fhirNext)[] = [
      structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)
    ];
    if (fixture.scalar) inputs.push(structuredClone(native.stages[0].administrations[0]));
    for (const input of inputs) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toStrictEqual(fixture.due);
      const detailed = nextDueDosesDetailed(input, options);
      expect(detailed.map(dose => ({
        time: dose.time, value: dose.administration.amounts![0].quantity?.value
      }))).toStrictEqual(fixture.due.map((time: string, index: number) => ({
        time, value: fixture.values[index]
      })));
      if (fixture.expectedSource) expect(detailed.map(dose => ({
        stageIndex: dose.source?.stageIndex, administrationIndex: dose.source?.administrationIndex
      }))).toStrictEqual([fixture.expectedSource]);
      expect(nextDueDoses(input, { ...options, from: fixture.lateFrom })).toStrictEqual([]);
      expect(nextDueDosesDetailed(input, { ...options, from: fixture.lateFrom })).toStrictEqual([]);
      const administrations = "kind" in input && input.kind === "administration"
        ? [input] : importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const delayed = administrations.find(member => member.delayMinutes === 30)!;
      expect(delayed).toBeDefined();
      expect(delayed.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(delayed.schedule?.recurrence?.count).toBe(3);
      expect(delayed.schedule?.recurrence?.frequency).toBeUndefined();
      expect(delayed.schedule?.recurrence?.clocks).toBeUndefined();
      expect(input).toStrictEqual(before); expect(options).toStrictEqual(optionsBefore);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6271593562 admitted explicit infusion completion", () => {
  const cases: any[] = [
    {
      "id": "I06 uses only the infusion admitted under its rolling cap",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "sourceMember": 0,
                "amounts": [
                  {
                    "quantity": {
                      "value": 250,
                      "unit": "mL"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "courseLength": {
                      "value": 1,
                      "unit": "d",
                      "comparator": "~"
                    },
                    "occurrenceDuration": 12,
                    "occurrenceDurationUnit": "h"
                  },
                  "explicitEvents": [
                    "2027-01-02T08:00:00Z",
                    "2027-01-02T20:00:00Z"
                  ]
                },
                "limits": [
                  {
                    "scope": "period",
                    "amount": {
                      "value": 250,
                      "unit": "mL"
                    },
                    "period": {
                      "value": 24,
                      "unit": "h"
                    }
                  }
                ]
              }
            ]
          },
          {
            "start": {
              "anchor": "previous-phase-next-day"
            },
            "administrations": [
              {
                "kind": "administration",
                "sourceMember": 1,
                "amounts": [
                  {
                    "quantity": {
                      "value": 500,
                      "unit": "mL"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "09:00:00"
                    ],
                    "count": 1
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "orderedAt": "2027-01-02T00:00:00Z",
        "from": "2027-01-02T00:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-03T09:00:00+00:00"
      ],
      "values": [
        250,
        500
      ],
      "dayThreeUnits": 500,
      "wholeUnits": 750
    },
    {
      "id": "I06 retains the later accepted infusion when no rolling cap withholds it",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "sourceMember": 0,
                "amounts": [
                  {
                    "quantity": {
                      "value": 250,
                      "unit": "mL"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "courseLength": {
                      "value": 1,
                      "unit": "d",
                      "comparator": "~"
                    },
                    "occurrenceDuration": 12,
                    "occurrenceDurationUnit": "h"
                  },
                  "explicitEvents": [
                    "2027-01-02T08:00:00Z",
                    "2027-01-02T20:00:00Z"
                  ]
                }
              }
            ]
          },
          {
            "start": {
              "anchor": "previous-phase-next-day"
            },
            "administrations": [
              {
                "kind": "administration",
                "sourceMember": 1,
                "amounts": [
                  {
                    "quantity": {
                      "value": 500,
                      "unit": "mL"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "09:00:00"
                    ],
                    "count": 1
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "orderedAt": "2027-01-02T00:00:00Z",
        "from": "2027-01-02T00:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-02T20:00:00+00:00",
        "2027-01-04T09:00:00+00:00"
      ],
      "values": [
        250,
        250,
        500
      ],
      "dayThreeUnits": 0,
      "wholeUnits": 1000
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const native = fixture.native as CanonicalCourse, original = structuredClone(native);
    const projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toStrictEqual(fixture.due);
      expect(nextDueDosesDetailed(input, options).map(dose => ({
        time: dose.time, value: dose.administration.amounts![0].quantity?.value
      }))).toStrictEqual(fixture.due.map((time: string, index: number) => ({
        time, value: fixture.values[index]
      })));
      expect(calculateTotalUnits({
        dosage: input, ...options, from: "2027-01-03T00:00:00Z",
        durationValue: 1, durationUnit: FhirPeriodUnit.Day
      })).toMatchObject({
        totalUnits: fixture.dayThreeUnits,
        ...(fixture.dayThreeUnits > 0 ? { unit: "mL" } : {})
      });
      expect(calculateTotalUnits({
        dosage: input, ...options, durationValue: 7, durationUnit: FhirPeriodUnit.Day
      })).toMatchObject({ totalUnits: fixture.wholeUnits, unit: "mL" });
      const first = importCanonicalCourse(input).stages[0].administrations[0];
      expect(first.amounts![0].quantity).toMatchObject({ value: 250, unit: "mL" });
      expect(first.schedule?.recurrence?.courseLength).toMatchObject({ value: 1, comparator: "~" });
      expect(first.schedule?.recurrence?.occurrenceDuration).toBe(12);
      expect(first.schedule?.explicitEvents).toEqual([
        "2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"
      ]);
      expect(input).toStrictEqual(before); expect(options).toStrictEqual(optionsBefore);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6271593562 count eligibility and prelude ownership", () => {
  const cases = [
    {
      id: "I07 recomputes a moved anonymous Monday allowance",
      sourceMember: undefined,
      expectedSecond: "2027-01-26T08:00:00+00:00"
    },
    {
      id: "I07 retains the original named source allowance across a stage cut",
      sourceMember: 0,
      expectedSecond: "2027-01-18T08:00:00+00:00"
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const native: CanonicalCourse = {
      kind: "course",
      trackCycles: [{ members: [1], interval: { value: 14, unit: "d" }, count: 2 }],
      stages: [
        {
          start: { anchor: "treatment-start", displacement: { value: 0, unit: FhirPeriodUnit.Day } },
          administrations: [{
            kind: "administration",
            ...(fixture.sourceMember === undefined ? {} : { sourceMember: fixture.sourceMember }),
            amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: { recurrence: {
              frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
              clocks: ["08:00:00"], dayOfWeek: [FhirDayOfWeek.Monday], count: 2,
              calendarWindow: { start: "2027-01-04T00:00:00Z" }
            } }
          }]
        },
        {
          start: { anchor: "previous-phase-next-day" },
          administrations: [{
            kind: "administration", sourceMember: 1,
            amounts: [{ quantity: { value: 2, unit: "tab" } }],
            schedule: { recurrence: {
              frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
              clocks: ["08:00:00"], count: 1
            } }
          }]
        }
      ]
    };
    const options = {
      orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
      timeZone: "UTC", limit: 10
    };
    // Jan 4/11 are the original Mondays. With no persistent source identity,
    // the shifted Jan 18 floor admits Jan 18/25; NEXT therefore opens Jan 26.
    // A named original allowance remains spent across the unrelated stage cut.
    const expected = [
      "2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00",
      "2027-01-12T08:00:00+00:00", fixture.expectedSecond
    ];
    const original = structuredClone(native), projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toStrictEqual(expected);
      expect(nextDueDosesDetailed(input, options).map(dose => ({
        time: dose.time, value: dose.administration.amounts![0].quantity?.value
      }))).toStrictEqual(expected.map((time, index) => ({ time, value: index < 2 ? 1 : 2 })));
      expect(nextDueDoses(input, { ...options, from: "2027-02-01T00:00:00Z" })).toStrictEqual([]);
      expect(calculateTotalUnits({
        dosage: input, ...options, durationValue: 35, durationUnit: FhirPeriodUnit.Day
      })).toMatchObject({ totalUnits: 6, unit: "tab" });
      const retained = importCanonicalCourse(input).stages[0].administrations[0];
      expect(retained.schedule?.recurrence).toMatchObject({
        count: 2, clocks: ["08:00:00"], dayOfWeek: [FhirDayOfWeek.Monday],
        calendarWindow: { start: "2027-01-04T00:00:00Z" }
      });
      expect(retained.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(input).toStrictEqual(before); expect(options).toStrictEqual(optionsBefore);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6274849664 admitted dated infusions", () => {
  const cases = [
    {
      id: "I03 repeated scalar completion uses the last admitted infusion",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                sourceMember: 0,
                amounts: [{ quantity: { value: 250, unit: "mL" } }],
                schedule: {
                  recurrence: {
                    courseLength: { value: 1, unit: "d", comparator: "~" },
                    occurrenceDuration: 12,
                    occurrenceDurationUnit: "h"
                  },
                  explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
                },
                limits: [{ scope: "period", amount: { value: 250, unit: "mL" }, period: { value: 24, unit: "h" } }]
              }
            ]
          },
          {
            start: { anchor: "previous-phase-next-day" },
            administrations: [
              {
                kind: "administration",
                sourceMember: 1,
                amounts: [{ quantity: { value: 500, unit: "mL" } }],
                schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["09:00:00"], count: 1 } }
              }
            ]
          }
        ],
        cycleInterval: { value: 7, unit: "d" },
        cycleCount: 2
      } as CanonicalCourse,
      due: ["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],
      detailed: [{"time":"2027-01-02T08:00:00+00:00","value":250},{"time":"2027-01-03T09:00:00+00:00","value":500}],
      duration: 12, countMax: undefined, rolling: true,
      totals: [500,750,750]
    },
    {
      id: "I03 repeated uncapped control retains the later infusion",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                sourceMember: 0,
                amounts: [{ quantity: { value: 250, unit: "mL" } }],
                schedule: {
                  recurrence: {
                    courseLength: { value: 1, unit: "d", comparator: "~" },
                    occurrenceDuration: 12,
                    occurrenceDurationUnit: "h"
                  },
                  explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
                }
              }
            ]
          },
          {
            start: { anchor: "previous-phase-next-day" },
            administrations: [
              {
                kind: "administration",
                sourceMember: 1,
                amounts: [{ quantity: { value: 500, unit: "mL" } }],
                schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["09:00:00"], count: 1 } }
              }
            ]
          }
        ],
        cycleInterval: { value: 7, unit: "d" },
        cycleCount: 2
      } as CanonicalCourse,
      due: ["2027-01-02T08:00:00+00:00","2027-01-02T20:00:00+00:00","2027-01-04T09:00:00+00:00"],
      detailed: [{"time":"2027-01-02T08:00:00+00:00","value":250},{"time":"2027-01-02T20:00:00+00:00","value":250},{"time":"2027-01-04T09:00:00+00:00","value":500}],
      duration: 12, countMax: undefined, rolling: false,
      totals: [0,500,1000]
    },
    {
      id: "I03 short infusion opens its same-day dependent before an independent noon dose",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                sourceMember: 0,
                amounts: [{ quantity: { value: 250, unit: "mL" } }],
                schedule: {
                  recurrence: {
                    courseLength: { value: 1, unit: "d", comparator: "~" },
                    occurrenceDuration: 1,
                    occurrenceDurationUnit: "h"
                  },
                  explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
                },
                limits: [{ scope: "period", amount: { value: 250, unit: "mL" }, period: { value: 24, unit: "h" } }]
              },
              {
                kind: "administration",
                sourceMember: 1,
                amounts: [{ quantity: { value: 500, unit: "mL" } }],
                schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["10:00:00"], count: 1 } },
                phasePredecessors: [0]
              },
              {
                kind: "administration",
                sourceMember: 2,
                amounts: [{ quantity: { value: 100, unit: "mL" } }],
                schedule: { explicitEvents: ["2027-01-02T12:00:00Z"] }
              }
            ]
          }
        ],
        cycleInterval: { value: 7, unit: "d" },
        cycleCount: 2
      } as CanonicalCourse,
      due: ["2027-01-02T08:00:00+00:00","2027-01-02T10:00:00+00:00","2027-01-02T12:00:00+00:00"],
      detailed: [{"time":"2027-01-02T08:00:00+00:00","value":250},{"time":"2027-01-02T10:00:00+00:00","value":500},{"time":"2027-01-02T12:00:00+00:00","value":100}],
      duration: 1, countMax: undefined, rolling: true,
      totals: [0,850,850]
    },
    {
      id: "I05 local explicit completion honors countMax one",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                sourceMember: 0,
                amounts: [{ quantity: { value: 250, unit: "mL" } }],
                schedule: {
                  recurrence: {
                    courseLength: { value: 1, unit: "d", comparator: "~" },
                    occurrenceDuration: 12,
                    occurrenceDurationUnit: "h",
                    countMax: 1
                  },
                  explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
                }
              }
            ]
          },
          {
            start: { anchor: "previous-phase-next-day" },
            administrations: [
              {
                kind: "administration",
                sourceMember: 1,
                amounts: [{ quantity: { value: 500, unit: "mL" } }],
                schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["09:00:00"], count: 1 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      due: ["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],
      detailed: [{"time":"2027-01-02T08:00:00+00:00","value":250},{"time":"2027-01-03T09:00:00+00:00","value":500}],
      duration: 12, countMax: 1, rolling: false,
      totals: [500,750,750]
    },
    {
      id: "I05 local explicit control retains both allowed infusions",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                sourceMember: 0,
                amounts: [{ quantity: { value: 250, unit: "mL" } }],
                schedule: {
                  recurrence: {
                    courseLength: { value: 1, unit: "d", comparator: "~" },
                    occurrenceDuration: 12,
                    occurrenceDurationUnit: "h",
                    countMax: 2
                  },
                  explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
                }
              }
            ]
          },
          {
            start: { anchor: "previous-phase-next-day" },
            administrations: [
              {
                kind: "administration",
                sourceMember: 1,
                amounts: [{ quantity: { value: 500, unit: "mL" } }],
                schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["09:00:00"], count: 1 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      due: ["2027-01-02T08:00:00+00:00","2027-01-02T20:00:00+00:00","2027-01-04T09:00:00+00:00"],
      detailed: [{"time":"2027-01-02T08:00:00+00:00","value":250},{"time":"2027-01-02T20:00:00+00:00","value":250},{"time":"2027-01-04T09:00:00+00:00","value":500}],
      duration: 12, countMax: 2, rolling: false,
      totals: [0,500,1000]
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const { native } = fixture, original = structuredClone(native);
    const projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      const options = {"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10};
      const optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toStrictEqual(fixture.due);
      expect(nextDueDosesDetailed(input, options).map(dose => ({
        time: dose.time, value: dose.administration.amounts![0].quantity?.value
      }))).toStrictEqual(fixture.detailed);
      for (const [index, durationValue] of [1, 2, 7].entries()) {
        const request = { dosage: input, ...options, durationValue, durationUnit: FhirPeriodUnit.Day,
          from: index === 0 ? "2027-01-03T00:00:00Z" : options.from };
        const savedRequest = structuredClone(request);
        const total = calculateTotalUnits(request);
        expect(total.totalUnits).toBe(fixture.totals[index]);
        if (fixture.totals[index]) expect(total.unit).toBe("mL");
        expect(request).toStrictEqual(savedRequest);
      }
      const course = importCanonicalCourse(input), first = course.stages[0].administrations[0];
      expect(first.amounts![0].quantity).toMatchObject({ value: 250, unit: "mL" });
      expect(first.schedule?.recurrence?.courseLength).toMatchObject({ value: 1, comparator: "~" });
      expect(first.schedule?.recurrence?.occurrenceDuration).toBe(fixture.duration);
      expect(first.schedule?.recurrence?.countMax).toBe(fixture.countMax);
      expect(first.schedule?.explicitEvents).toStrictEqual(["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]);
      if (fixture.rolling) expect(first.limits).toContainEqual(expect.objectContaining({
        scope: "period", amount: expect.objectContaining({ value: 250, unit: "mL" }),
        period: expect.objectContaining({ value: 24 })
      }));
      if (native.cycleInterval) {
        expect(course.cycleInterval?.value).toBe(7);
        expect(course.cycleCount).toBe(2);
      }
      if (native.stages.length === 1) {
        const [, dependent, independent] = course.stages[0].administrations;
        expect(dependent.phasePredecessors).toEqual([0]);
        expect(dependent.amounts![0].quantity).toMatchObject({ value: 500, unit: "mL" });
        expect(independent.amounts![0].quantity).toMatchObject({ value: 100, unit: "mL" });
        expect(independent.schedule?.explicitEvents).toEqual(["2027-01-02T12:00:00Z"]);
      }
      expect(options).toStrictEqual(optionsBefore);
      expect(input).toStrictEqual(before);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6274849664 repeated delayed counts", () => {
  const cases = [
    {
      id: "I04 repeated delayed count does not acquire a query-derived opening",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                delayMinutes: 30,
                schedule: { recurrence: { count: 3 } }
              }
            ]
          }
        ],
        cycleInterval: { value: 7, unit: "d" },
        cycleCount: 2
      } as CanonicalCourse,
      queries: [
        { options: {"from":"2027-01-02T08:00:00Z","timeZone":"UTC","limit":10}, due: [], details: [] },
        { options: {"from":"2027-01-02T09:00:00Z","timeZone":"UTC","limit":10}, due: [], details: [] }
      ]
    },
    {
      id: "I04 repeated delayed count preserves its authored opening",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                delayMinutes: 30,
                schedule: { recurrence: { count: 3 } }
              }
            ]
          }
        ],
        cycleInterval: { value: 7, unit: "d" },
        cycleCount: 2
      } as CanonicalCourse,
      queries: [
        { options: {"from":"2027-01-02T08:00:00Z","orderedAt":"2027-01-02T08:00:00Z","timeZone":"UTC","limit":10}, due: ["2027-01-02T08:30:00+00:00","2027-01-09T08:30:00+00:00"], details: [{"time":"2027-01-02T08:30:00+00:00","value":1},{"time":"2027-01-09T08:30:00+00:00","value":1}] },
        { options: {"from":"2027-01-02T09:00:00Z","orderedAt":"2027-01-02T08:00:00Z","timeZone":"UTC","limit":10}, due: ["2027-01-09T08:30:00+00:00"], details: [{"time":"2027-01-09T08:30:00+00:00","value":1}] }
      ]
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const { native } = fixture, original = structuredClone(native);
    const projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.delayMinutes).toBe(30);
      expect(member.schedule?.recurrence?.count).toBe(3);
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.schedule?.recurrence?.calendarWindow).toBeUndefined();
      expect(course.cycleInterval?.value).toBe(7);
      expect(course.cycleCount).toBe(2);
      for (const { options, due, details } of fixture.queries) {
        const saved = structuredClone(options);
        expect(nextDueDoses(input, options)).toStrictEqual(due);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts![0].quantity?.value
        }))).toStrictEqual(details);
        expect(options).toStrictEqual(saved);
      }
      expect(input).toStrictEqual(before);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6274849664 possible explicit dates at offset boundaries", () => {
  const cases = [
    {
      id: "B06 disjoint configured-clock year does not imply a dose",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                schedule: { explicitEvents: ["2026"], recurrence: { anchors: ["PCM"], offsetMin: 30, offsetMax: 60 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      options: {"from":"2027-01-02T00:00:00Z","orderedAt":"2026-01-01T00:00:00Z","timeZone":"UTC","eventClock":{"CM":"08:00"},"limit":3},
      event: "2026", anchor: "PCM",
      durationUnit: FhirPeriodUnit.Day, unresolved: false
    },
    {
      id: "B06 overlapping configured-clock year retains uncertainty",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                schedule: { explicitEvents: ["2026"], recurrence: { anchors: ["PCM"], offsetMin: 30, offsetMax: 60 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      options: {"from":"2026-06-01T00:00:00Z","orderedAt":"2026-01-01T00:00:00Z","timeZone":"UTC","eventClock":{"CM":"08:00"},"limit":3},
      event: "2026", anchor: "PCM",
      durationUnit: FhirPeriodUnit.Day, unresolved: true
    },
    {
      id: "B06 positive meal offset can overlap the next year",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                schedule: { explicitEvents: ["2026"], recurrence: { anchors: ["PCM"], offsetMin: 30, offsetMax: 60 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      options: {"from":"2027-01-01T00:00:00Z","orderedAt":"2026-01-01T00:00:00Z","timeZone":"UTC","eventClock":{"CM":"23:30"},"limit":3},
      event: "2026", anchor: "PCM",
      durationUnit: FhirPeriodUnit.Hour, unresolved: true
    },
    {
      id: "B06 negative meal offset can overlap the preceding year",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                schedule: { explicitEvents: ["2027"], recurrence: { anchors: ["ACM"], offsetMin: 30, offsetMax: 60 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      options: {"from":"2026-12-31T23:30:00Z","orderedAt":"2026-01-01T00:00:00Z","timeZone":"UTC","eventClock":{"CM":"00:30"},"limit":3},
      event: "2027", anchor: "ACM",
      durationUnit: FhirPeriodUnit.Hour, unresolved: true
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const { native, options } = fixture;
    const original = structuredClone(native), originalOptions = structuredClone(options);
    const projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.explicitEvents).toEqual([fixture.event]);
      expect(member.schedule?.recurrence).toMatchObject({
        anchors: [fixture.anchor], offsetMin: 30, offsetMax: 60
      });
      const request = { dosage: input, ...options, durationValue: 1, durationUnit: fixture.durationUnit };
      const savedRequest = structuredClone(request);
      if (fixture.unresolved) {
        const unresolved = expect.objectContaining({ code: "timing-required" });
        expect(() => nextDueDoses(input, options)).toThrowError(unresolved);
        expect(() => nextDueDosesDetailed(input, options)).toThrowError(unresolved);
        expect(() => calculateTotalUnits(request)).toThrowError(unresolved);
      } else {
        expect(nextDueDoses(input, options)).toStrictEqual([]);
        expect(nextDueDosesDetailed(input, options)).toStrictEqual([]);
        expect(calculateTotalUnits(request).totalUnits).toBe(0);
      }
      expect(request).toStrictEqual(savedRequest);
      expect(options).toStrictEqual(originalOptions);
      expect(input).toStrictEqual(before);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6277018727 independent timing and supply boundaries", () => {
  const cases = [
    {"key":"I06","id":"I06 admits the dated successor while retaining the approximate first window","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"}}}}]},{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"explicitEvents":["2027-01-04T09:00:00Z"]}}]}]}},
    {"key":"I07","id":"I07 offers the delayed first point under a rolling cap only at a clinical cycle opening","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"count":3}},"delayMinutes":30,"limits":[{"scope":"period","amount":{"value":1,"unit":"tab"},"period":{"value":24,"unit":"h"}}]}]}],"cycleInterval":{"value":7,"unit":"d"},"cycleCount":2}},
    {"key":"I08","id":"I08 reports unresolved successor supply after the earlier clipped window","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"},"count":2}}}]},{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}],"start":{"anchor":"previous-phase-next-day"}}]}},
    {"key":"B01","id":"B01 keeps both offset edges when bounding the source days of a partial year","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"explicitEvents":["2027"],"recurrence":{"anchors":["PCM"],"offsetMin":30,"offsetMax":60}}}]}]}}
  ];
  const early = { from: "2027-01-02T00:00:00Z", orderedAt: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 10 };
  for (const fixture of cases) it(fixture.id, () => {
    const native = fixture.native as CanonicalCourse, original = structuredClone(native);
    const projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = structuredClone(input);
      const course = importCanonicalCourse(input), first = course.stages[0].administrations[0];
      expect(first.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const due = (options: { from: string; orderedAt?: string; timeZone: string; limit: number },
                   points: [string, number][]) => {
        const before = structuredClone(options);
        expect(nextDueDoses(input, options)).toStrictEqual(points.map(([time]) => time));
        expect(nextDueDosesDetailed(input, options).map(item => ({
          time: item.time, value: item.administration.amounts![0].quantity?.value,
          unit: item.administration.amounts![0].quantity?.unit
        }))).toStrictEqual(points.map(([time, value]) => ({ time, value, unit: "tab" })));
        expect(options).toStrictEqual(before);
      };
      if (fixture.key === "I07") {
        const orderedAt = "2027-01-02T08:00:00Z";
        const options = { ...early, from: orderedAt, orderedAt };
        const one: [string, number] = ["2027-01-02T08:30:00+00:00", 1];
        const two: [string, number] = ["2027-01-09T08:30:00+00:00", 1];
        expect(first.schedule?.recurrence?.count).toBe(3);
        expect(first.schedule?.recurrence?.frequency).toBeUndefined();
        expect(first.schedule?.recurrence?.clocks).toBeUndefined();
        expect(first.delayMinutes).toBe(30);
        expect(course.cycleInterval?.value).toBe(7);
        expect(course.cycleCount).toBe(2);
        expect(first.limits).toContainEqual(expect.objectContaining({
          scope: "period", amount: expect.objectContaining({ value: 1, unit: "tab" }),
          period: expect.objectContaining({ value: 24 })
        }));
        due({ ...options, limit: 1 }, [one]);
        due(options, [one, two]);
        due({ ...options, from: "2027-01-02T09:00:00Z" }, [two]);
        due({ from: orderedAt, timeZone: "UTC", limit: 10 }, []);
      } else if (fixture.key === "B01") {
        expect(first.schedule?.explicitEvents).toEqual(["2027"]);
        expect(first.schedule?.recurrence).toMatchObject({ anchors: ["PCM"], offsetMin: 30, offsetMax: 60 });
        for (const [clock, possible] of [
          ["08:00", false], ["08:15", false], ["08:45", true], ["09:00", true], ["09:01", false]
        ] as const) {
          const request = { dosage: input, from: "2027-01-01T" + clock + ":00Z",
            orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", eventClock: { CM: "08:00" },
            durationValue: 15, durationUnit: FhirPeriodUnit.Minute };
          const before = structuredClone(request);
          if (possible) expect(() => calculateTotalUnits(request))
            .toThrowError(expect.objectContaining({ code: "timing-required" }));
          else expect(calculateTotalUnits(request).totalUnits).toBe(0);
          expect(request).toStrictEqual(before);
        }
      } else {
        expect(first.schedule?.recurrence?.courseLength).toMatchObject({ value: 1, comparator: "~" });
        const second = course.stages[1].administrations[0];
        expect(second.amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
        const initial: [string, number] = ["2027-01-02T08:00:00+00:00", 1];
        const supply = (from: string, durationValue: number) => calculateTotalUnits({
          dosage: input, ...early, from, durationValue, durationUnit: FhirPeriodUnit.Day
        });
        if (fixture.key === "I06") {
          expect(second.schedule?.explicitEvents).toEqual(["2027-01-04T09:00:00Z"]);
          const later: [string, number] = ["2027-01-04T09:00:00+00:00", 2];
          due(early, [initial, later]);
          due({ ...early, from: "2027-01-04T00:00:00Z" }, [later]);
          expect(supply(early.from, 3)).toMatchObject({ totalUnits: 3, unit: "tab" });
          expect(supply("2027-01-04T00:00:00Z", 1)).toMatchObject({ totalUnits: 2, unit: "tab" });
        } else {
          expect(first.schedule?.recurrence?.count).toBe(2);
          expect(first.schedule?.recurrence?.sharedCount).toBeUndefined();
          expect(course.stages[1].start?.anchor).toBe("previous-phase-next-day");
          due(early, [initial]);
          due({ ...early, from: "2027-01-03T00:00:00Z" }, []);
          const total = supply(early.from, 2);
          expect(total).toMatchObject({ totalUnits: 1, unit: "tab" });
          expect(total.explanation).toContain("Later stages were not counted");
          expect(() => supply("2027-01-03T00:00:00Z", 1))
            .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
          expect(calculateTotalUnits({ dosage: input, ...early, durationValue: 1, durationUnit: FhirPeriodUnit.Hour })
            .totalUnits).toBe(0);
        }
      }
      expect(input).toStrictEqual(saved);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("independent visits and daily dose limits", () => {
  const from = "2027-01-02T00:00:00Z";
  const request = { from, orderedAt: from, timeZone: "UTC", limit: 2 };
  const oneDay = { durationValue: 1, durationUnit: FhirPeriodUnit.Day };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };

  it("reserves prior use against code-only BID without losing the later PRN round", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] };
    for (const timing of [{ code }, { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }]) {
      for (const dosage of wireViews({ ...tablet, asNeeded: true, timing })) {
        const options = { ...request, from: "2027-01-02T07:00:00Z" };
        const earlier = "2027-01-02T06:00:00Z";
        const supply = (priorDoseTimes: string[]) => calculateTotalUnits({ ...options, dosage, priorDoseTimes,
          durationValue: 17, durationUnit: FhirPeriodUnit.Hour }).totalUnits;
        expect(nextDueDoses(dosage, options)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
        expect(supply([])).toBe(2);
        const used = { ...options, priorDoseTimes: [earlier] };
        const remaining = ["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"];
        expect(nextDueDoses(dosage, used)).toEqual(remaining);
        expect(nextDueDosesDetailed(dosage, used).map(row => row.time)).toEqual(remaining);
        expect(supply([earlier])).toBe(1);
        expect(supply([earlier, "2027-01-02T06:30:00Z"])).toBe(0);
        expect(nextDueDoses(dosage, { ...used, from: "2027-01-02T12:00:00Z" })[0]).toBe("2027-01-02T20:00:00+00:00");
      }
    }
  });

  it("keeps an independently dated visit when the infusion end leaves a sibling uncertain", () => {
    type Row = CanonicalCourse["stages"][number]["administrations"][number];
    const volume = (value: number) => [{ quantity: { value, unit: "mL" } }];
    const once = { count: 1, frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
    const infusion: Row = { kind: "administration", amounts: volume(250), schedule: { recurrence: {
      ...once, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" },
      occurrenceDuration: 12, occurrenceDurationMax: 36, occurrenceDurationUnit: FhirPeriodUnit.Hour
    } } };
    const visit: Row = { kind: "administration", amounts: volume(500),
      schedule: { explicitEvents: ["2027-01-04T10:00:00Z"] } };
    const dependent: Row = { kind: "administration", amounts: volume(100),
      schedule: { recurrence: { ...once, clocks: ["09:00:00"] } } };
    for (const administrations of [[visit, dependent], [dependent, visit], [dependent]]) {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [infusion] }, { administrations }] };
      const projection = projectCanonicalCourse(course);
      for (const dosage of [course, fresh(projection.fhir), fresh(projection.fhirNext)]) {
        const options = { ...request, from: "2027-01-03T00:00:00Z" };
        const supply = () => calculateTotalUnits({ ...options, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
        if (administrations.length === 1) {
          expect(supply).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
          continue;
        }
        expect(nextDueDoses(dosage, options)).toEqual(["2027-01-04T10:00:00+00:00"]);
        expect(supply()).toMatchObject({ totalUnits: 500, unit: "mL", explanation: expect.stringMatching(/not counted/i) });
      }
    }
  });

  it("counts a named meal at its fallback clock and rejects a third distinct position", () => {
    const row: FhirDosage = { ...tablet, timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
      timeOfDay: ["07:30:00", "20:00:00"], when: [q589Event["Before Breakfast"]] } } };
    for (const dosage of wireViews(row)) {
      const expected = ["2027-01-02T07:30:00+00:00", "2027-01-02T20:00:00+00:00"];
      for (const options of [request, { ...request, eventClock: { ACM: "07:30" } }]) {
        expect(nextDueDoses(dosage, options)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, options).map(row => row.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...options, ...oneDay }).totalUnits).toBe(2);
      }
      const separate = { ...request, eventClock: { ACM: "08:00" } };
      const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
      expect(() => nextDueDoses(dosage, separate)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, separate)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...separate, ...oneDay })).toThrowError(conflict);
    }
  });
});

describe("Dated admissions and resolved daily positions", () => {
  const orderedAt = "2027-01-02T00:00:00Z";
  const options = { from: orderedAt, orderedAt, timeZone: "UTC", limit: 2 };
  const day = { durationValue: 1, durationUnit: FhirPeriodUnit.Day };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const daily = { period: 1, periodUnit: FhirPeriodUnit.Day };

  it("clips dated rounds at an inclusive end without opening an undated sibling", () => {
    type Row = CanonicalCourse["stages"][number]["administrations"][number];
    const dose = (value: number) => [{ quantity: { value, unit: "tab" } }];
    const induction: Row = { kind: "administration", amounts: dose(1),
      schedule: { recurrence: { ...daily, frequency: 1, clocks: ["08:00:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" } } } };
    const appointment: Row = { kind: "administration", amounts: dose(2),
      schedule: { explicitEvents: ["2027-01-04", "2027-01-05"],
        recurrence: { clocks: ["09:00:00"], calendarWindow: { end: "2027-01-04" } } } };
    const dependent: Row = { kind: "administration", amounts: dose(3),
      schedule: { recurrence: { ...daily, frequency: 1, clocks: ["11:00:00"] } } };
    for (const administrations of [[appointment], [appointment, dependent], [dependent, appointment]]) {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [induction] }, { administrations }] };
      const projected = projectCanonicalCourse(course);
      const query = { ...options, from: "2027-01-04T00:00:00Z" };
      for (const dosage of [course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
        const expected = ["2027-01-04T09:00:00+00:00"];
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(item => item.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...query, ...day, durationValue: 2 }).totalUnits).toBe(2);
      }
    }
  });

  it("charges prior use against a daily code that completes a partial repeat", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    for (const repeat of [daily, { ...daily, frequency: 1 }]) {
      for (const dosage of wireViews({ ...tablet, asNeeded: true, timing: { code, repeat } })) {
        const query = { ...options, from: "2027-01-02T08:00:00Z", limit: 1 };
        const used = { ...query, priorDoseTimes: ["2027-01-02T07:00:00Z"] };
        expect(nextDueDoses(dosage, query)).toEqual(["2027-01-02T09:00:00+00:00"]);
        const remaining = ["2027-01-03T09:00:00+00:00"];
        expect(nextDueDoses(dosage, used)).toEqual(remaining);
        expect(nextDueDosesDetailed(dosage, used).map(row => row.time)).toEqual(remaining);
        const interval = { dosage, durationValue: 16, durationUnit: FhirPeriodUnit.Hour };
        expect(calculateTotalUnits({ ...query, ...interval }).totalUnits).toBe(1);
        expect(calculateTotalUnits({ ...used, ...interval }).totalUnits).toBe(0);
      }
    }
  });

  it("respects a standard daily code when the period omits its frequency", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    const events = { when: [q589Event.Noon, q589Event["Before Lunch"]] };
    const clocks = { timeOfDay: ["07:00:00", "19:00:00"] };
    const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
    const split = { ...options, eventClock: { ACD: "11:30" } };
    for (const positions of [events, clocks]) {
      const repeat = { ...daily, ...positions };
      for (const dosage of wireViews({ ...tablet, timing: { code, repeat } })) {
        expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.code?.coding)
          .toContainEqual(expect.objectContaining(code.coding[0]));
        if (positions === events) {
          expect(nextDueDoses(dosage, options)).toEqual([
            "2027-01-02T12:00:00+00:00", "2027-01-03T12:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage, ...options, ...day }).totalUnits).toBe(1);
        }
        expect(() => nextDueDoses(dosage, split)).toThrowError(conflict);
        expect(() => nextDueDosesDetailed(dosage, split)).toThrowError(conflict);
        expect(() => calculateTotalUnits({ dosage, ...split, ...day })).toThrowError(conflict);
      }
    }
  });

  it("checks required clocks independently of the order of standard codings", () => {
    const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
    const repeat = { ...daily, timeOfDay: ["06:00:00", "10:00:00", "14:00:00", "18:00:00"] };
    for (const [left, right, error] of [
      ["TID", "Q8H", "frequency-clock-count-conflict"],
      ["QD", "BID", "timing-code-repeat-conflict"]
    ]) {
      for (const codes of [[left, right], [right, left]]) {
        const code = { coding: codes.map(value => ({ system, code: value })) };
        for (const dosage of wireViews({ ...tablet, timing: { code, repeat } })) {
          const conflict = expect.objectContaining({ code: error });
          expect(() => nextDueDoses(dosage, options)).toThrowError(conflict);
          expect(() => calculateTotalUnits({ dosage, ...options, ...day })).toThrowError(conflict);
        }
      }
    }
  });

  it("keeps both meal opportunities under one QD allowance with an explicit daily period", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    const repeat = { ...daily, when: [q589Event.Breakfast, q589Event.Dinner] };
    const query = { ...options, eventClock: { CM: "08:00", CV: "18:00" } };
    for (const dosage of wireViews({ ...tablet, asNeeded: true, timing: { code, repeat } })) {
      const expected = ["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"];
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, query).map(row => row.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query, ...day }).totalUnits).toBe(1);
      const later = { ...query, from: "2027-01-02T12:00:00Z", limit: 1 };
      expect(nextDueDoses(dosage, later)).toEqual(["2027-01-02T18:00:00+00:00"]);
      const used = { ...later, priorDoseTimes: ["2027-01-02T08:00:00Z"] };
      expect(nextDueDoses(dosage, used)).toEqual(["2027-01-03T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...used, durationValue: 12, durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(0);
    }
  });

  it("admits an exact appointment beside an unclocked date after a clipped induction", () => {
    type Row = CanonicalCourse["stages"][number]["administrations"][number];
    const dose = (value: number) => [{ quantity: { value, unit: "tab" } }];
    const induction: Row = { kind: "administration", amounts: dose(1),
      schedule: { recurrence: { ...daily, frequency: 1, clocks: ["08:00:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" } } } };
    const visit: Row = { kind: "administration", amounts: dose(2),
      schedule: { explicitEvents: ["2027-01-04", "2027-01-05T09:00:00Z"] } };
    const dependent: Row = { kind: "administration", amounts: dose(3),
      schedule: { recurrence: { ...daily, frequency: 1, clocks: ["11:00:00"] } } };
    for (const administrations of [[visit], [dependent, visit]]) {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [induction] }, { administrations }] };
      const projected = projectCanonicalCourse(course);
      const query = { ...options, from: "2027-01-05T00:00:00Z" };
      for (const dosage of [course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
        const expected = ["2027-01-05T09:00:00+00:00"];
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(row => row.time)).toEqual(expected);
        expect(nextDueDoses(dosage, { ...query, from: "2027-01-04T00:00:00Z" })).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...query, ...day }).totalUnits).toBe(2);
      }
    }
  });

  it("uses the same before-lunch fallback as the occurrence reader at noon", () => {
    const when = [q589Event.Noon, q589Event["Before Lunch"]];
    for (const dosage of wireViews({ ...tablet, timing: { repeat: { ...daily, frequency: 1, when } } })) {
      for (const query of [options, { ...options, eventClock: { ACD: "12:00" } }]) {
        const expected = ["2027-01-02T12:00:00+00:00", "2027-01-03T12:00:00+00:00"];
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(item => item.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...query, ...day }).totalUnits).toBe(1);
      }
      const separate = { ...options, eventClock: { ACD: "11:30" } };
      const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
      expect(() => nextDueDoses(dosage, separate)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, separate)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...separate, ...day })).toThrowError(conflict);
    }
  });
});

describe("Independent rinse rounds and shared clock windows", () => {
  const before = AdviceRelation.Before, after = AdviceRelation.After;
  const at = (relation: AdviceRelation.Before | AdviceRelation.After, time: string, minutes?: number) =>
    ({ role: AdviceArgumentRole.Time, text: time, normalized: time, relation,
      quantity: minutes === undefined ? undefined : { value: minutes, unit: "min" } });
  function check(args: AdviceFrame["args"], rounds: string[], valid: boolean) {
    const sourceText = "Rinse 10 mL twice daily";
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en",
        primaryOwnership: { administrationActionIndex: 0 }, actions: [{
          force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" },
          sourceText, span: { start: 0, end: sourceText.length }, args
        }] })!]
    };
    const options = { ...query, limit: 2, frequencyDefaults: { byFrequency: { "freq:2/d": rounds } } };
    for (const dosage of wireViews(row)) {
      const supply = () => calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day });
      if (valid) {
        const expected = rounds.map(time => "2027-01-04T" + time + ":00+00:00");
        expect(nextDueDoses(dosage, options)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, options).map(item => item.time)).toEqual(expected);
        expect(supply()).toMatchObject({ totalUnits: 20, unit: "mL" });
      } else {
        const unresolved = expect.objectContaining({ code: "timing-required" });
        expect(() => nextDueDoses(dosage, options)).toThrowError(unresolved);
        expect(() => nextDueDosesDetailed(dosage, options)).toThrowError(unresolved);
        expect(supply).toThrowError(unresolved);
      }
    }
  }

  it("checks the alternate-day clinic clock against a typed before limit", () => {
    const sourceText = "Rinse 10 mL every other day before 08:00";
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QOD" }] } },
      extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en",
        primaryOwnership: { administrationActionIndex: 0 }, actions: [{
          force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" },
          sourceText, span: { start: 0, end: sourceText.length }, args: [at(before, "08:00:00")]
        }] })!]
    };
    const early = { ...query, limit: 2, frequencyDefaults: { byCode: { QOD: ["07:30"] } } };
    const duration = { durationValue: 4, durationUnit: FhirPeriodUnit.Day };
    const unresolved = expect.objectContaining({ code: "timing-required" });
    for (const dosage of wireViews(row)) {
      expect(() => nextDueDoses(dosage, query)).toThrowError(unresolved);
      expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ dosage, ...query, ...duration })).toThrowError(unresolved);
      const expected = ["2027-01-04T07:30:00+00:00", "2027-01-06T07:30:00+00:00"];
      const late = { ...early, frequencyDefaults: { byCode: { QOD: ["08:30"] } } };
      expect(() => nextDueDoses(dosage, late)).toThrowError(unresolved);
      expect(() => nextDueDosesDetailed(dosage, late)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ dosage, ...late, ...duration })).toThrowError(unresolved);
      expect(nextDueDoses(dosage, early)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, early).map(item => item.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...early, ...duration })).toMatchObject({ totalUnits: 20, unit: "mL" });
    }
  });

  it("pairs independent measured limits by the displaced round", () => {
    const limits = [at(before, "09:00:00", 30), at(after, "08:45:00", 30)];
    check(limits, ["08:30", "09:15"], true);
    check(limits, ["08:30", "09:00"], false);
    check([at(before, "10:00:00", 15), at(after, "08:45:00", 30)], ["09:15", "09:45"], true);
    check([at(before, "09:00:00", 10), at(before, "09:30:00", 60)], ["08:30", "08:50"], true);
  });

  it("keeps overlapping bounds and explicit window conjunctions shared", () => {
    const window = [at(before, "09:00:00"), at(after, "08:00:00")];
    check(window, ["08:15", "08:45"], true);
    check(window, ["07:45", "09:15"], false);
    const quantity = { value: 30, unit: "min" };
    check([{ role: AdviceArgumentRole.Time, text: "", clockAlternatives: [
      { relation: before, time: "09:00:00", quantity, and: [{ relation: after, time: "08:45:00", quantity }] }
    ] }], ["08:30", "09:15"], false);
  });
});

import { hasUntranslatedText as labelGap, withPrimitiveTranslation as translatedLabel } from "../src/index";

describe("independent clinical labels on course boundaries and indications", () => {
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } };
  const english = { locale: "en-GB", realizationMode: "normalized" } as const;
  const treatment = { system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" };

  it("keeps the induction label and executable treatment anchor through both dose formats", () => {
    const label = { text: "Start of induction", i18n: { th: "เริ่มช่วงนำ" } };
    const course: CanonicalCourse = { kind: "course", stages: [{
      start: { anchor: "treatment-start", contextCode: label },
      administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["08:00:00"] } } }]
    }] };
    const projection = projectCanonicalCourse(course);
    for (const input of [fresh(projection.fhir), fresh(projection.fhirNext)]) {
      expect(importCanonicalCourse(input).stages[0].start).toMatchObject({
        anchor: "treatment-start", contextCode: { ...label, coding: [treatment] }
      });
      expect(formatSig(input, "long", { locale: "th" })).toContain(label.i18n.th);
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    }
    // A label alone does not establish a numeric treatment offset.
    const scheduled = projectCanonicalCourse({ ...course, stages: [{ ...course.stages[0],
      start: { ...course.stages[0].start!, displacement: { value: 0, unit: "d" } }
    }] });
    for (const input of [fresh(scheduled.fhir), fresh(scheduled.fhirNext)]) {
      const start = "2027-01-01T00:00:00Z";
      const due = nextDueDosesDetailed(input, { orderedAt: start, from: start, timeZone: "UTC", limit: 1 });
      expect(due.map(item => item.time)).toEqual(["2027-01-01T08:00:00+00:00"]);
      expect(due[0].administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    }
  });

  it("distinguishes a qualified headache from equivalent presence wording", () => {
    const coding = [{ system: "http://snomed.info/sct", code: "25064002", display: "Headache" }];
    for (const severe of [true, false]) {
      const th = severe ? "มีอาการปวดศีรษะรุนแรง" : "มีอาการปวดศีรษะ";
      const row = { asNeeded: true, asNeededFor: [{ text: "Headache", coding,
        _text: translatedLabel(undefined, "th", th) }] };
      for (const input of [fresh([row]), fresh({ step: [{ component: [row] }] })]) {
        const en = formatSig(input, "long", { locale: "en" });
        if (severe) expect(en).toContain(th);
        else expect(en).toMatch(/headache/i);
        expect(labelGap(input, "en")).toBe(severe);
        expect(formatSig(input, "long", { locale: "th" })).toContain(severe ? th : "ปวดศีรษะ");
      }
    }
  });

  it("does not infer completed medication use from a broad coded endpoint", () => {
    const coding = [{ system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
      code: "C200475", display: "Exhausted" }];
    for (const text of [undefined, "all medication is taken"]) {
      const wire = { step: [{ end: { contextCode: { coding, text } }, component: [tablet] }] };
      const native = importCanonicalCourse(wire);
      expect(native.stages[0].end?.contextCode?.coding).toMatchObject(coding);
      for (const input of [wire, native]) {
        const en = formatSig(input, "long", english);
        if (text) {
          expect(en.toLowerCase()).toContain(text);
          expect(formatSig(input, "long", { locale: "th" })).toContain("ยาหมด");
        } else {
          expect(en).toMatch(/exhausted/i);
          expect(en).not.toMatch(/all medication is taken/i);
        }
      }
    }
  });

  it("keeps the regional range units before the next stage", () => {
    const hours = (value: number) => ({ value, unit: "h", code: "h", system: "http://unitsofmeasure.org",
      _unit: translatedLabel(undefined, "en-GB", "elapsed hours") });
    const start = { contextCode: { coding: [treatment] }, offsetRange: { low: hours(2), high: hours(4) } };
    const wire = { step: [{ start, component: [tablet] },
      { component: [{ ...tablet, doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }] }] }] };
    for (const input of [wire, importCanonicalCourse(wire)]) {
      const en = formatSig(input, "long", english);
      expect(en).toMatch(/\b2 elapsed hours\b[\s\S]*\b4 elapsed hours\b[\s\S]*\b1 tablet\b[\s\S]*\b2 tablets\b/u);
      expect(en.match(/\belapsed hours\b/gu)).toHaveLength(2);
      expect(en.slice(en.indexOf("1 tablet"))).not.toContain("elapsed hours");
    }
  });
});

describe("Daily PRN opportunities and overnight successor openings", () => {
  const day = FhirPeriodUnit.Day, daily = { frequency: 1, period: 1, periodUnit: day };
  const start = "2027-01-02T00:00:00Z";
  const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 2 };
  const amount = (value: number) => [{ quantity: { value, unit: "tab" } }];

  it("gives each independent breakfast cycle its own daily allowance", () => {
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 2, unit: "d" }, cycleCount: 2,
      stages: [{ administrations: [{ kind: "administration", amounts: amount(1), asNeeded: true,
        schedule: { recurrence: { ...daily, anchors: [q589Event.Breakfast], courseLength: { value: 3, unit: "d" } } } }] }] };
    const projected = projectCanonicalCourse(course);
    const times = ["02", "03", "04", "04", "05", "06"].map(n => "2027-01-" + n + "T08:00:00+00:00");
    for (const dosage of [course, projected.fhir, projected.fhirNext]) {
      const query = { ...options, eventClock: { CM: "08:00" }, limit: 8 };
      expect(nextDueDoses(dosage, query)).toEqual(times);
      expect(nextDueDosesDetailed(dosage, query).map(row => row.time)).toEqual(times);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 6, durationUnit: day }).totalUnits).toBe(6);
      const used = { ...query, from: "2027-01-04T07:00:00Z", priorDoseTimes: ["2027-01-04T06:00:00Z"] };
      expect(nextDueDoses(dosage, used)).toEqual(times.slice(3));
    }
  });

  it("spends the selected PRN range across meal opportunities", () => {
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true,
      timing: { repeat: { ...daily, frequencyMax: 2, when: [q589Event["After Meal"]] } } };
    const query = { ...options, eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" }, mealOffsets: { after: 0 }, limit: 3 };
    for (const dosage of wireViews(row)) {
      const due = nextDueDoses(dosage, query);
      expect(due).toEqual(["02", "03", "04"].map(n => "2027-01-" + n + "T08:00:00+00:00"));
      expect(nextDueDosesDetailed(dosage, query).map(row => row.time)).toEqual(due);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day }).totalUnits).toBe(2);
      const late = { ...query, from: "2027-01-02T10:00:00Z" };
      expect(nextDueDoses(dosage, late)[0]).toBe("2027-01-02T12:00:00+00:00");
      expect(nextDueDoses(dosage, { ...late, priorDoseTimes: [due[0]] })[0]).toBe("2027-01-03T08:00:00+00:00");
    }
  });

  it("uses the printed daily PRN allowance for both clocks on a text-only QD", () => {
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true,
      timing: { code: { text: "QD" }, repeat: { timeOfDay: ["08:00:00", "20:00:00"] } } };
    for (const dosage of wireViews(row)) {
      const late = { ...options, from: "2027-01-02T12:00:00Z" };
      expect(nextDueDoses(dosage, late)[0]).toBe("2027-01-02T20:00:00+00:00");
      const used = { ...late, priorDoseTimes: ["2027-01-02T08:00:00Z"] };
      expect(nextDueDoses(dosage, used)[0]).toBe("2027-01-03T08:00:00+00:00");
      expect(nextDueDosesDetailed(dosage, used)[0].time).toBe("2027-01-03T08:00:00+00:00");
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
    }
  });

  it("distinguishes a bare morning event from a registered qualifier on the explicit clock", () => {
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { ...daily, when: [q589Event.Morning], timeOfDay: ["07:00:00"] } } };
    const query = { ...options, eventClock: { MORN: "08:00" } };
    const times = ["2027-01-02T07:00:00+00:00", "2027-01-03T07:00:00+00:00"];
    const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
    for (const dosage of wireViews(row)) {
      expect(() => nextDueDoses(dosage, query)).toThrow(conflict);
      expect(() => nextDueDosesDetailed(dosage, query)).toThrow(conflict);
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day })).toThrow(conflict);
      expect(nextDueDoses(dosage, { ...options, eventClock: { MORN: "07:00" } })).toEqual(times);
    }
    const qualified = { ...row, additionalInstruction: [{ text: "morning", coding: [{
      system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept", code: "morning", display: "morning"
    }] }] };
    for (const dosage of wireViews(qualified)) {
      expect(nextDueDoses(dosage, query)).toEqual(times);
      expect(nextDueDosesDetailed(dosage, query).map(row => row.time)).toEqual(times);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
    }
  });

  it("presents a coded weekly allowance across alternative weekdays and clocks", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "WK" }] };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code, repeat: { dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Wednesday], timeOfDay: ["08:00:00", "20:00:00"] } } };
    for (const dosage of wireViews(row)) {
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/8:00 am or 8:00 pm/i);
      expect(en).toMatch(/Monday or Wednesday/);
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("08:00 หรือ 20:00");
      expect(th).toContain("วันจันทร์ หรือ วันพุธ");
      expect(nextDueDoses(dosage, options)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00"]);
    }
  });

  it("spends each actual use once across deliberately overlapping daily PRN courses", () => {
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" }, cycleCount: 2,
      stages: [{ administrations: [{ kind: "administration", amounts: amount(1), asNeeded: true,
        schedule: { recurrence: { ...daily, clocks: ["08:00:00"], courseLength: { value: 3, unit: "d" } } } }] }] };
    const projected = projectCanonicalCourse(course);
    for (const dosage of [course, projected.fhir, projected.fhirNext]) {
      for (const priorDoseTimes of [[], ["2026-12-26T07:00:00Z"], ["2027-01-02T08:00:00Z"],
        ["2027-01-03T05:00:00Z"], ["2027-01-03T05:00:00Z", "2027-01-03T06:00:00Z"]]) {
        const query = { ...options, from: "2027-01-03T07:00:00Z", priorDoseTimes };
        const left = 2 - priorDoseTimes.filter(stamp => stamp.startsWith("2027-01-03")).length;
        const third = "2027-01-03T08:00:00+00:00", fourth = "2027-01-04T08:00:00+00:00";
        const expected = [third, third, fourth, fourth].slice(2 - left, 4 - left);
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(row => row.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 17, durationUnit: FhirPeriodUnit.Hour }).totalUnits)
          .toBe(left);
      }
    }
  });

  it("offers breakfast and an independent evening clock within a single daily PRN allowance", () => {
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { ...daily, when: [q589Event.Breakfast], timeOfDay: ["20:00:00"] } } };
    const evening = "2027-01-02T20:00:00+00:00", morning = "2027-01-02T08:00:00+00:00";
    const query = { ...options, eventClock: { CM: "08:00" }, limit: 1 };
    for (const dosage of wireViews({ ...row, asNeeded: true })) {
      expect(nextDueDoses(dosage, query)).toEqual([morning]);
      expect(nextDueDosesDetailed(dosage, query).map(d => d.time)).toEqual([morning]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
      const noon = { ...query, from: "2027-01-02T12:00:00Z" };
      expect(nextDueDoses(dosage, noon)).toEqual([evening]);
      expect(nextDueDoses(dosage, { ...noon, priorDoseTimes: [morning] })).toEqual(["2027-01-03T08:00:00+00:00"]);
      expect(nextDueDoses(dosage, { ...query, eventClock: { CM: "20:00" }, limit: 2 }))
        .toEqual([evening, "2027-01-03T20:00:00+00:00"]);
    }
    for (const dosage of wireViews(row)) expect(nextDueDoses(dosage, query)).toEqual([evening]);
  });

  it("admits a known successor clock only when the entire overnight gap excludes the missing afternoon", () => {
    const missing = expect.objectContaining({ code: "timing-required" });
    for (const at of ["22:00:00", "14:00:00"]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ kind: "administration", amounts: amount(1),
          schedule: { recurrence: { ...daily, clocks: [at], count: 1 } } }] },
        { administrations: [{ kind: "administration", amounts: amount(2),
          schedule: { recurrence: { ...daily, frequency: 2, clocks: ["08:00:00"], anchors: [q589Event.Afternoon],
            courseLength: { value: 2, unit: "d" } } } }] }
      ] };
      const projected = projectCanonicalCourse(course);
      for (const dosage of [course, projected.fhir, projected.fhirNext]) {
        if (at === "22:00:00") {
          const expected = ["2027-01-02T22:00:00+00:00", "2027-01-03T08:00:00+00:00"];
          expect(nextDueDoses(dosage, options)).toEqual(expected);
          const due = nextDueDosesDetailed(dosage, options);
          expect(due.map(d => d.time)).toEqual(expected);
          expect(due.map(d => d.administration.amounts?.[0].quantity?.value)).toEqual([1, 2]);
        } else {
          expect(() => nextDueDoses(dosage, options)).toThrowError(missing);
          expect(() => nextDueDosesDetailed(dosage, options)).toThrowError(missing);
        }
        expect(() => calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: day })).toThrowError(missing);
      }
    }
  });
});

import { AdvicePolarity as ClockWarningPolarity } from "../src/index";

describe("Qualified Call anchors and persistent timed Drive warnings", () => {
  const preview = (input: ReturnType<typeof wireViews>[number]) =>
    formatSig(input, "long", { locale: "en", realizationMode: "normalized" });

  it("lets a registered clinic phrase realize a retained dialysis clock without replacing a complete lead", () => {
    const saved = getInstructionActionLocaleAdapter("en");
    const anchor = "08:00 on dialysis days", full = "15 minutes before " + anchor;
    for (const accept of [false, true]) {
      registerInstructionActionLocaleAdapter({ ...saved,
        directTime: (time, selected, relation) =>
          accept && selected && relation === AdviceRelation.Before
            ? time + " prior to " + selected.text : undefined
      });
      try {
        for (const text of [full, anchor]) {
          const call: AdviceFrame = {
            force: AdviceForce.Sequence, predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
            span: { start: 0, end: 0 }, sourceText: "", args: [
              { role: AdviceArgumentRole.Object, text: "the clinic" },
              { role: AdviceArgumentRole.Time, text, normalized: "08:00", relation: AdviceRelation.Before,
                quantity: { value: 15, unit: "min" } }
            ]
          };
          const extension = buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [call] })!;
          const phrase = accept && text === anchor ? "15 minutes prior to " + anchor : full;
          for (const input of wireViews({ extension: [extension] }))
            expect(preview(input)).toBe("Call the clinic " + phrase + ".");
        }
      } finally { registerInstructionActionLocaleAdapter(saved); }
    }
  });

  function expectDriveWarning(en: string) {
    const graph: Q623425Graph = {
      sourceText: "Do not drive if dizziness", sourceLocale: "en",
      actions: [{
        force: AdviceForce.Warning, polarity: ClockWarningPolarity.Negate,
        predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" },
        span: { start: 0, end: 12 }, sourceText: "Do not drive",
        args: [{ role: AdviceArgumentRole.Condition, text: "dizziness", i18n: { en }, relation: AdviceRelation.If }]
      }],
      relations: [{
        kind: AdviceRelation.If, toActionIndex: 0, text: "If dizziness",
        condition: { role: AdviceArgumentRole.Condition, text: "dizziness", aspect: "persists" },
        conditionTiming: { role: AdviceArgumentRole.Time, text: "breakfast", normalized: "CM", relation: AdviceRelation.After }
      }]
    };
    for (const input of wireViews({ extension: [buildInstructionGraphExtension(graph)!] }))
      expect(preview(input)).toBe("Do not drive if dizziness persists after breakfast.");
  }

  it("states persistence once before the selected breakfast timing of a Drive warning", () => {
    for (const en of ["dizziness", "dizziness persists", "dizziness persists after breakfast"])
      expectDriveWarning(en);
  });

  it("inserts a missing aspect before a retained inline Time", () => {
    expectDriveWarning("dizziness after breakfast");
  });
});

it("keeps a pump warning outside a guarded loading rate with an unspecified volume", () => {
  const label = "For the first infusion", directions = "Use a dedicated lumen";
  const advice = "Call the nurse if the pump stops";
  const condition = projectCanonicalCourse({ kind: "course", stages: [{ administrations: [{
    kind: "administration", predicate: { kind: "state", name: "fever", text: "fever", expected: true }
  }] }] }).fhirNext.step?.[0].component?.[0].condition;
  const packet = { step: [{ component: [{
    text: directions, condition, additionalInstruction: [{ text: advice }],
    doseAndRate: [{ type: { text: label }, doseQuantity: { unit: "mL" }, rateQuantity: { value: 30, unit: "mL/h" } }]
  }] }] };
  for (const input of [packet, importCanonicalCourse(packet), toFhirR5Dosages(packet)]) {
    for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text.split(label)).toHaveLength(2);
      expect(text.split(directions)).toHaveLength(2);
      expect(text.split(advice)).toHaveLength(2);
      const end = text.indexOf(")", text.indexOf(label));
      expect(text.slice(text.indexOf(label), end)).toMatch(/(?<![\d.,])30 mL\/h\b/u);
      expect(text.slice(text.indexOf(label), end)).toContain(locale === "en" ? "unspecified mL" : "ไม่ระบุค่า mL");
      expect(end).toBeGreaterThan(0);
      expect(text.indexOf(advice)).toBeGreaterThan(end);
      expect(text.slice(text.indexOf(label), end)).toContain(locale === "en" ? "only if fever" : "เฉพาะเมื่อ fever");
      expect(text.slice(end + 1)).toMatch(/(?:^|[.;]\s*)Call the nurse if the pump stops(?=[.;]|$)/u);
    }
  }
});

describe("Selected Call and Drive qualifiers across instruction views", () => {
  const preview = (input: ReturnType<typeof wireViews>[number], locale = "en") =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });

  function drive(arg: AdviceFrame["args"][number]) {
    const graph: Q623425Graph = {
      sourceText: "Do not drive", sourceLocale: "en",
      actions: [{ force: AdviceForce.Warning, polarity: ClockWarningPolarity.Negate,
        predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" },
        span: { start: 0, end: 12 }, sourceText: "Do not drive", args: [arg] }]
    };
    return wireViews({ extension: [buildInstructionGraphExtension(graph)!] });
  }

  it("keeps a measured Call lead exactly once before a compact interval", () => {
    for (const input of wireViews(clockOrEventRow("08:00", "08:00 Mondays and Thursdays")))
      expect(preview(input)).toBe("Call the clinic 15 minutes before 08:00 Mondays and Thursdays.");
    for (const text of ["08:00 daily except Sundays", "15 minutes before 08:00 daily except Sundays"])
      for (const input of wireViews(clockOrEventRow("08:00", text)))
        expect.soft(preview(input)).toBe("Call the clinic 15 minutes before 08:00 daily except Sundays.");
    for (const text of ["08:00 q48h", "15 minutes before 08:00 q48h"])
      for (const input of wireViews(clockOrEventRow("08:00", text)))
        expect.soft(preview(input)).toBe("Call the clinic 15 minutes before 08:00 q48h.");
  });

  it("pairs the comma-separated bounds within each alternative gargle window", () => {
    const after = AdviceRelation.After, before = AdviceRelation.Before;
    const prefix = "Gargle 10 mL for 30 seconds twice daily ";
    for (const [wording, windows] of [
      ["before 8 am or before 8 pm", [
        { relation: before, time: "08:00:00" }, { relation: before, time: "20:00:00" }
      ]],
      ["before 8 am, after 12 pm and before 2 pm, or after 8 pm", [
        { relation: before, time: "08:00:00" },
        { relation: after, time: "12:00:00", and: [{ relation: before, time: "14:00:00" }] },
        { relation: after, time: "20:00:00" }
      ]],
      ["after 8 am, before 11 am, or after 8 pm, before 10 pm", [
        { relation: after, time: "08:00:00", and: [{ relation: before, time: "11:00:00" }] },
        { relation: after, time: "20:00:00", and: [{ relation: before, time: "22:00:00" }] }
      ]],
      ["after 8 am, before noon, or after 8 pm, before 10 pm", [
        { relation: after, time: "08:00:00", and: [{ relation: before, time: "12:00:00" }] },
        { relation: after, time: "20:00:00", and: [{ relation: before, time: "22:00:00" }] }
      ]]
    ] as const) {
      for (const input of q623425ParsedViews(parseSig(prefix + wording))) {
        const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        const action = graph.actions.find(item => item.predicate.lemma === "gargle");
        expect.soft(action?.args.find(arg => arg.clockAlternatives)?.clockAlternatives, wording).toEqual(windows);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day });
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(text).toContain("Gargle 10 mL for 30 seconds");
        expect(text).toContain(wording);
        expect(text).toContain("twice daily");
      }
    }
  });

  it("keeps both limits beside the daily Drive restriction without changing a plain cadence", () => {
    const coding = { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" };
    for (const input of drive({ role: AdviceArgumentRole.Time, text: "", coding }))
      expect.soft(preview(input)).toBe("Do not drive once daily.");
    for (const input of drive({ role: AdviceArgumentRole.Time, text: "", coding, clockAlternatives: [
      { relation: AdviceRelation.Before, time: "08:00" }, { relation: AdviceRelation.After, time: "17:00" }
    ] })) {
      const text = preview(input);
      expect.soft(text).toMatch(/Do not drive once daily.*before 08:00 or after 17:00/u);
      expect.soft(text.match(/once daily/gu)).toHaveLength(1);
    }
  });

  it("composes a window-only label with its code and preserves a complete label once", () => {
    const coding = { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" };
    const windows = "before 08:00 or after 17:00";
    for (const label of [windows, "once daily " + windows, windows + " once daily"]) {
      for (const input of drive({ role: AdviceArgumentRole.Time, text: label, coding, clockAlternatives: [
        { relation: AdviceRelation.Before, time: "08:00" }, { relation: AdviceRelation.After, time: "17:00" }
      ] })) {
        const text = preview(input);
        expect.soft(text).toContain(label);
        expect.soft(text.match(/once daily/gu) ?? [], text).toHaveLength(1);
        expect.soft(text.match(/before 08:00 or after 17:00/gu) ?? [], text).toHaveLength(1);
      }
    }
  });

  it("uses an inline clinic Coding translation only when the Drive trigger has no explicit label", () => {
    const coding = { system: "urn:clinic:findings", code: "postural" };
    const condition = { role: AdviceArgumentRole.Condition, relation: AdviceRelation.If, text: "" };
    const translated = { ...coding, i18n: { en: "dizziness on standing" } };
    for (const input of drive({ ...condition, coding }))
      expect.soft(preview(input)).toBe("Do not drive if unspecified.");
    for (const input of drive({ ...condition, coding: translated, i18n: { en: "lightheaded when standing" } }))
      expect.soft(preview(input)).toBe("Do not drive if lightheaded when standing.");
    for (const input of drive({ ...condition, coding: translated }))
      expect.soft(preview(input)).toBe("Do not drive if dizziness on standing.");
  });

  it("retains the clinic Call translation and restores only a missing Thai trigger", () => {
    const sourceText = "Call the clinic if dizzy", call = "โทรหาคลินิก", trigger = "ถ้าเวียนศีรษะ";
    const graph: Q623425Graph = { sourceText, sourceLocale: "en", actions: [{
      force: AdviceForce.Instruction, span: { start: 0, end: 15 }, sourceText: "Call the clinic",
      predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทร" } },
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }]
    }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if dizzy",
      span: { start: 16, end: sourceText.length },
      condition: { role: AdviceArgumentRole.Condition, text: "dizzy", i18n: { th: "เวียนศีรษะ" } }
    }] };
    for (const label of [call + trigger, call]) {
      const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!],
        additionalInstruction: [{ text: sourceText, _text: { extension: [{
          url: "http://hl7.org/fhir/StructureDefinition/translation",
          extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString: label }]
        }] } }] };
      for (const input of wireViews(row)) {
        const text = preview(input, "th");
        expect.soft(text, label).toContain(label);
        expect.soft(text, label).toContain(trigger);
        expect.soft(text.match(/เวียนศีรษะ/gu)).toHaveLength(1);
        expect.soft([call + trigger + ".", call + " (" + trigger + ")."]).toContain(text);
      }
    }
  });
});

describe("Relative clock limits in dosage alternatives", () => {
  const mixed = [
    ["before 08:00", "after 17:00", "", ""],
    ["after 17:00", "before 08:00", "", ""],
    ["before 08:00", "at 17:00", "", "17:00"],
    ["at 08:00", "after 17:00", "08:00", ""],
    ["after 17:00", "at 08:00", "", "08:00"],
    ["at 17:00", "before 08:00", "17:00", ""],
    ["at 08:00", "at 17:00", "08:00", "17:00"]
  ] as const;
  it.each(mixed)("distinguishes one tablet %s from two tablets %s", (left, right, first, second) => {
    const result = parseSig("Take 1 tablet " + left + " or 2 tablets " + right);
    if (!second) {
      const instruction = "2 tablets " + right;
      expect(result.fhir[1].patientInstruction).toBe(instruction);
      expect(result.fhirNext.step?.[0].component?.[1].patientInstruction).toBe(instruction);
    }
    for (const dosage of q623425ParsedViews(result)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
      expect(rows[0].choice?.branchId).not.toEqual(rows[1].choice?.branchId);
      const labels = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).split(" or ");
      for (const [i, time] of [first, second].entries()) {
        const selected = rows[i].choice!;
        const options = { ...query, limit: 2, alternativeChoices: { [selected.groupId]: selected.branchId } };
        const quantity = () => calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
        expect(labels[i]).toMatch(new RegExp("\\b" + (i + 1) + " tablets?\\b"));
        if (time) {
          expect(labels[i]).toMatch(time === "08:00" ? /\bat\s+(?:08:00|8:00 am)\b/i : /\bat\s+(?:17:00|5:00 pm)\b/i);
          expect(nextDueDoses(dosage, options).map(due => due.slice(11, 16))).toEqual([time, time]);
          expect(quantity()).toMatchObject({ totalUnits: (i + 1) * 2, unit: "tab" });
        } else {
          expect(labels[i]).toContain(i ? right : left);
          expect(rows[i].schedule?.recurrence?.clocks).toBeUndefined();
          expect(nextDueDoses(dosage, options)).toEqual([]);
          expect(quantity).toThrow(/no executable frequency or dosing time/);
        }
      }
    }
  });

  it.each(["2 tablets", "take 2 tablets"])("checks configured daily positions for the alternative %s", branch => {
    const result = parseSig("Take 1 tablet daily before 08:00 or " + branch + " daily after 17:00.");
    if (branch === "2 tablets") {
      expect(result.fhir[1].patientInstruction).toBe("2 tablets daily after 17:00");
      expect(result.fhirNext.step?.[0].component?.[1].patientInstruction).toBe("2 tablets daily after 17:00");
    }
    for (const dosage of q623425ParsedViews(result)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(2);
      for (const [i, row] of rows.entries()) {
        const { groupId, branchId } = row.choice!;
        const options = (clock: string) => ({ ...query, limit: 1, alternativeChoices: { [groupId]: branchId },
          frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } } });
        const valid = i ? "18:00" : "07:00", boundary = i ? "17:00" : "08:00";
        expect(nextDueDoses(dosage, options(valid)).map(due => due.slice(11, 16))).toEqual([valid]);
        const quantity = (at: string) => calculateTotalUnits({ dosage, ...options(at), durationValue: 2, durationUnit: FhirPeriodUnit.Day });
        expect(quantity(valid)).toMatchObject({ totalUnits: (i + 1) * 2, unit: "tab" });
        for (const invalid of [boundary, i ? "16:00" : "09:00"]) {
          expect(() => nextDueDoses(dosage, options(invalid))).toThrow(/time limits/);
          expect(() => quantity(invalid)).toThrow(/time limits/);
        }
      }
    }
  });
});
