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
  return { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    extension: [buildInstructionGraphExtension(graph)!] };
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
        sourceId: "q623425-condition-time"
      });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("after breakfast"); expect(en.match(/breakfast/gu)).toHaveLength(1);
      if (kind === "text-separate") {
        expect(th).toContain("หลังอาหารเช้า"); expect(th.match(/อาหารเช้า/gu)).toHaveLength(1);
        expect(th).toContain("เวียนศีรษะ");
      } else {
        expect(th).toContain("If dizziness after breakfast"); expect(th.match(/breakfast/gu)).toHaveLength(1);
      }
      expect(nextDueDoses(input, { ...query, limit: 2 })).toHaveLength(2);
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
            relation: AdviceRelation.After, sourceId: "q623425-condition-time" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("30 minutes after " + enAnchor); expect(en).not.toMatch(/\bCM\b/u);
        expect(th).toContain("30 นาทีหลัง" + thAnchor); expect(th).not.toMatch(/\bCM\b/u);
        expect(en.split(enAnchor)).toHaveLength(2); expect(th.split(thAnchor)).toHaveLength(2);
        expect(nextDueDoses(input, { ...query, limit: 2 })).toHaveLength(2);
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
      expect(members.every(member => member.amounts[0].quantity?.value === 1)).toBe(true);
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
