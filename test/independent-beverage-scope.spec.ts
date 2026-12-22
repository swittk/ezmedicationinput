import { describe, expect, it } from "vitest";
import { getTimingClocks } from "../src/fhir";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, calculateTotalUnits, formatSig, getMedicationInstructionAction, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src/index";

const timing = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  eventClock: { MORN: "08:00", HS: "22:00" },
  frequencyDefaults: {
    byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
  }
};
const morningDue = ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
const dayAndNightDue = [
  "2027-01-01T08:00:00+00:00", "2027-01-01T22:00:00+00:00",
  "2027-01-02T08:00:00+00:00", "2027-01-02T22:00:00+00:00"
];

function freshViews(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("independent unmeasured ingestion timing ownership", () => {
  it.each([
    { source: "Take 1 tablet every morning. Drink milk at bedtime.",
      control: "Take 1 tablet every morning", object: "milk", localTime: "HS" },
    { source: "กินยา 1 เม็ดทุกเช้า ดื่มนมก่อนนอน",
      control: "กินยา 1 เม็ดทุกเช้า", object: "นม", localTime: "HS" },
    { source: "Take 1 tablet at 08:00 daily; drink milk at bedtime",
      control: "Take 1 tablet at 08:00 daily", object: "milk", localTime: "HS" },
    { source: "Drink milk at bedtime. Take 1 tablet at 08:00 daily",
      control: "Take 1 tablet at 08:00 daily", object: "milk", localTime: "HS" },
    { source: "Take 1 tablet at 08:00 daily; drink the clinic beverage at bedtime",
      control: "Take 1 tablet at 08:00 daily", object: "the clinic beverage", localTime: "HS" },
    { source: "Take 1 tablet at 08:00 daily; drink slowly flavoured milk at bedtime",
      control: "Take 1 tablet at 08:00 daily", object: "slowly flavoured milk", localTime: "HS" },
    { source: "Take 1 tablet at 08:00 daily; drink milk at 22:00",
      control: "Take 1 tablet at 08:00 daily", object: "milk", localTime: "22:00:00" },
    { source: "กินยา 1 เม็ดทุกเช้า; ดื่มนมเวลา 22:00",
      control: "กินยา 1 เม็ดทุกเช้า", object: "นม", localTime: "22:00:00" },
    { source: "Take 1 tablet at 08:00 daily and drink milk at bedtime",
      control: "Take 1 tablet at 08:00 daily", object: "milk", localTime: "HS" },
    { source: "Take 1 tablet at 08:00 daily; drink 1 glass of milk at bedtime",
      control: "Take 1 tablet at 08:00 daily", object: "1 glass of milk", localTime: "HS" }
  ])("keeps the selected local Time outside the tablet: $source", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed);
    const control = projectCanonicalCourse(parseSig(fixture.control).meta.canonical.course!).fhir[0];
    for (const input of freshViews(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      for (const key of ["doseAndRate", "method", "route", "timing"] as const)
        expect(rows[0][key]).toEqual(control[key]);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const actions = members[0].syntax?.instructionGraph?.actions ?? [];
      const drinks = actions.filter(action => action.predicate.lemma === "drink");
      expect(drinks).toHaveLength(1);
      const typedMilk = fixture.object === "milk" || fixture.object === "นม";
      const object = drinks[0].args.find(arg => arg.role ===
        (typedMilk ? AdviceArgumentRole.Substance : AdviceArgumentRole.Object))!;
      expect(object.text).toBe(fixture.object);
      expect(object.quantity).toBeUndefined();
      if (typedMilk) {
        expect(object.conceptId).toBe("milk");
        expect(object.coding).toMatchObject({ system: "http://snomed.info/sct", code: "70813002" });
      } else {
        expect(object.conceptId).toBeUndefined();
        expect(object.coding).toBeUndefined();
      }
      expect(drinks[0].args.find(arg => arg.role === AdviceArgumentRole.Time)?.normalized)
        .toBe(fixture.localTime);
      expect(drinks[0].args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(morningDue);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(/\bdrink\b|ดื่ม/giu)).toHaveLength(1);
        const renderedObject = typedMilk ? locale === "th" ? "นม" : "milk" : fixture.object;
        expect(text.split(renderedObject)).toHaveLength(2);
        const reparsed = parseSig(text, { locale });
        expect(nextDueDoses(reparsed.meta.canonical.course!, { ...timing, limit: 2 })).toEqual(morningDue);
        expect(calculateTotalUnits({ dosage: reparsed.meta.canonical.course!, ...timing,
          durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["Drink milk at bedtime", "ดื่มนมก่อนนอน"])(
    "keeps an undosed standalone instruction without inventing a medication event: %s", source => {
      const parsed = parseSig(source);
      for (const input of freshViews(parsed)) {
        const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
        expect(rows[0].doseAndRate).toBeUndefined();
        expect(rows[0].timing?.repeat?.when).toBeUndefined();
        expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([]);
        const drinks = course.stages.flatMap(stage => stage.administrations)
          .flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
          .filter(action => action.predicate.lemma === "drink");
        expect(drinks).toHaveLength(1);
        expect(drinks[0].args.find(arg => arg.role === AdviceArgumentRole.Time)?.normalized).toBe("HS");
        expect(course.instruction).toBe(source);
      }
    });

  it("keeps a provider-typed undosed consumption nominal local and a medication nominal executable", () => {
    const source = "Take 1 tablet every morning; drink clinic beverage at bedtime";
    const parsed = parseSig(source, { instructionConceptMap: {
      "clinic beverage": { code: "clinic-beverage", role: AdviceArgumentRole.Substance,
        display: "clinic beverage", i18n: { th: "เครื่องดื่มของคลินิก" } }
    } });
    for (const input of freshViews(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.when).toEqual(["MORN"]);
      const drink = members[0].syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "drink")!;
      expect(drink.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Substance, conceptId: "clinic-beverage"
      }));
      expect(drink.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "HS" }));
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(morningDue);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    const medicine = parseSig("Drink medication at bedtime");
    for (const input of freshViews(medicine)) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.timing?.repeat?.when).toEqual(["HS"]);
    }
  });

  it.each([
    { object: "200 mL of water", value: 200 },
    { object: "5 mL solution", value: 5 },
    { object: "200 mL of milk", value: 200 }
  ])("preserves the separately measured fluid administration: $object", fixture => {
    const source = "Take 1 tablet at 08:00 daily; drink " + fixture.object + " at bedtime";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of freshViews(parsed)) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(2);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
      expect(rows[0].timing?.repeat?.when).toBeUndefined();
      expect(rows[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: fixture.value, unit: "mL" });
      expect(rows[1].timing?.repeat?.when).toEqual(["HS"]);
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual(dayAndNightDue);
      expect(calculateTotalUnits({ dosage: [rows[0]], ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
      expect(calculateTotalUnits({ dosage: [rows[1]], ...timing, durationValue: 2, durationUnit: "d" }).totalUnits)
        .toBe(fixture.value * 2);
      expect(course.instruction).toBe(source);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "po 10 ml twice daily, drink slowly", total: 40,
      due: ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"] }
  ])("retains the medication method beside complete registered style advice: $source", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of freshViews(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].method?.text).toBe("Drink");
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 10, unit: "mL" });
      expect(rows[0].additionalInstruction?.filter(instruction =>
        instruction.coding?.some(coding => coding.code === "419443000"))).toHaveLength(1);
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(fixture.due);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.total, unit: "mL" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain("ดื่ม");
      expect(thai).toContain("ช้า");
      expect(thai).not.toMatch(/drink|slowly/iu);
      const roundtrip = parseSig(formatSig(input, "long", { locale: "th", realizationMode: "roundtrip" }));
      expect(nextDueDoses(roundtrip.meta.canonical.course!, { ...timing, limit: 2 }))
        .toEqual(fixture.due);
      expect(calculateTotalUnits({ dosage: roundtrip.meta.canonical.course!, ...timing,
        durationValue: 2, durationUnit: "d" }).totalUnits).toBe(fixture.total);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "Take 1 tablet daily; drink slowly", method: "Take", value: 1, unit: "tab",
      total: 2, due: morningDue, primaryEnd: 4 },
    { source: "Take 1 tablet daily, drink slowly", method: "Take", value: 1, unit: "tab",
      total: 2, due: morningDue, primaryEnd: 4 },
    { source: "Drink 10 mL twice daily; drink slowly", method: "Drink", value: 10, unit: "mL",
      total: 40, due: ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"], primaryEnd: 5 }
  ])("keeps one coded manner occurrence on its independent selected action: $source", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of freshViews(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.reduce((all, stage) => all.concat(stage.administrations),
        [] as typeof course.stages[number]["administrations"]);
      expect(members).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.method?.text).toBe(fixture.method);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: fixture.value, unit: fixture.unit });
      const graph = members[0].syntax?.instructionGraph!;
      expect(graph.primaryAdministrationSpan).toEqual({ start: 0, end: fixture.primaryEnd });
      expect(graph.actions).toHaveLength(1);
      const action = graph.actions[0];
      expect(action.predicate.lemma).toBe("drink");
      expect(action.sourceText).toBe("drink slowly");
      expect(action.args).toHaveLength(1);
      expect(action.args[0]).toMatchObject({
        role: AdviceArgumentRole.Manner, text: "slowly", conceptId: "slowly",
        coding: { system: "http://snomed.info/sct", code: "419443000" },
        i18n: { th: "ช้าๆ" }
      });
      expect(action.args[0].span).toEqual({ start: action.span.end - 6, end: action.span.end });
      expect(members[0].syntax?.additionalInstructions).toHaveLength(1);
      expect(members[0].syntax?.additionalInstructions?.[0].frames?.[0].predicate.lemma).toBe("drink");
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(fixture.due);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.total, unit: fixture.unit });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/\bdrink slowly\b/giu)).toHaveLength(1);
      expect(en).not.toMatch(/\btake slowly\b|\bdrink\./iu);
      expect(th.match(/ดื่มช้าๆ/gu)).toHaveLength(1);
      expect(th).not.toMatch(/รับประทานช้า|drink|slowly/iu);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps the selected beverage and registered manner at the same authored owner", () => {
    const source = "Take 1 tablet daily; drink water slowly";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of freshViews(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const actions = course.stages[0].administrations[0].syntax?.instructionGraph?.actions ?? [];
      expect(actions).toHaveLength(1);
      expect(actions[0].predicate.lemma).toBe("drink");
      expect(actions[0].args).toHaveLength(2);
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Substance, text: "water", conceptId: "water",
        coding: expect.objectContaining({ code: "11713004" })
      }));
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Manner, text: "slowly",
        coding: expect.objectContaining({ code: "419443000" }),
        i18n: expect.objectContaining({ th: "ช้าๆ" })
      }));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ช้าๆ");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/\bdrink water slowly\b/giu)).toHaveLength(1);
      expect(en).not.toMatch(/\btake slowly\b/iu);
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(morningDue);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  function expectPositionedMedicationAndReference(source: string, clocks: string[], lemma: "swallow") {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const r6 = structuredClone(parsed.fhirNext);
    for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir),
      r6, structuredClone(toFhirR5Dosages(r6))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? []));
      const advice = actions.find(action => action.predicate.lemma === lemma &&
        action.span.start > source.indexOf(";"));
      expect(advice?.sourceText).toBe(source.slice(source.indexOf(";") + 1).trim());
      expect(advice?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, normalized: "HS"
      }));
      expect(advice?.args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
      expect(advice?.args).toContainEqual(lemma === "drink" ? expect.objectContaining({
        role: AdviceArgumentRole.Theme, text: "the medicine", conceptId: "product"
      }) : expect.objectContaining({ role: AdviceArgumentRole.Object, text: "it" }));

      // An actual medication reference can supply timing to an unpositioned
      // Amount. Here it cannot silently add another tablet to resolved Times.
      const due = nextDueDosesDetailed(input, { ...timing, limit: 16 })
        .filter(event => event.time < "2027-01-03" && event.administration.amounts?.length);
      expect(due.map(event => [event.time, event.administration.amounts?.[0].quantity.value]))
        .toEqual(["01", "02"].flatMap(day => clocks.map(clock => ["2027-01-" + day + "T" + clock + "+00:00", 1])));
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2 * clocks.length, unit: "tab" });
      const measured = projectCanonicalCourse(course).fhir.filter(row => row.doseAndRate?.[0]?.doseQuantity);
      expect(measured.flatMap(row => getTimingClocks(row.timing?.repeat) ?? []).sort()).toEqual(clocks);
      expect(measured.every(row => !(row.timing?.repeat?.when ?? []).includes("HS"))).toBe(true);

      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toMatch(/bedtime|before sleep/iu);
      expect(thai).toMatch(/ก่อนนอน|เวลาเข้านอน|Swallow it at bedtime/iu);
      for (const label of [english, thai]) {
        expect(label.match(/\b(?:08:00|8:00\s*am)(?!\d)/giu)).toHaveLength(1);
        if (clocks.length === 2)
          expect(label.match(/\b(?:20:00|8:00\s*pm)(?!\d)/giu)).toHaveLength(1);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  }

  it.each([
    { source: "Take 1 tablet at 08:00 daily; swallow it at bedtime", clocks: ["08:00:00"] },
    { source: "Take 1 tablet at 08:00 and 20:00 daily; swallow it at bedtime", clocks: ["08:00:00", "20:00:00"] }
  ])("renders each dose-owned clock once before the reference administration: $source", fixture => {
    expectPositionedMedicationAndReference(fixture.source, fixture.clocks, "swallow");
  });

  it("preserves a registered medication Theme and its administration event", () => {
    const source = "Take 1 tablet at 08:00 daily; drink the medicine at bedtime";
    const parsed = parseSig(source);
    for (const input of freshViews(parsed)) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].timing?.repeat?.when).toEqual(["HS"]);
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual(dayAndNightDue);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(4);
      expect(course.instruction).toBe(source);
    }
  });

  it.each([
    "Take 1 tablet daily; drink the tablet at bedtime",
    "Take 1 tablet daily; swallow the tablet at bedtime",
    "Take 1 tablet daily; orodisperse the tablet at bedtime",
    "Take 1 tablet daily; swallow it at bedtime"
  ])("preserves registered medication nominals and other ingestion heads: %s", source => {
    const parsed = parseSig(source);
    for (const input of freshViews(parsed)) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.when).toEqual(["HS"]);
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
      expect(course.instruction).toBe(source);
    }
  });

  it("preserves a standalone measured medication drink and its cadence", () => {
    const parsed = parseSig("Drink 5 mL solution BID");
    for (const input of freshViews(parsed)) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 5, unit: "mL" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(20);
    }
  });

  it("keeps the medication event when milk accompanies the same quantified action", () => {
    const parsed = parseSig("Take 1 tablet with milk at bedtime");
    for (const input of freshViews(parsed)) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.timing?.repeat?.when).toEqual(["HS"]);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
    }
  });

  it("keeps a manner between a measured dose and a recurring morning event", () => {
    const parsed = parseSig("Measure 5 mL of water; then drink 5 mL slowly every morning.");
    for (const input of freshViews(parsed)) {
      const dose = importCanonicalCourse(input).stages[0].administrations[0];
      expect(dose.amounts).toMatchObject([{ quantity: { value: 5, unit: "mL" } }]);
      expect(dose.additionalInstructions?.some(row => row.coding?.some(c => c.code === "419443000"))).toBe(true);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/drink 5 mL.*morning/i);
      expect(en.match(/\bslowly\b/gi)).toHaveLength(1);
      expect(th).toContain("ตอนเช้า");
      expect(th).toContain("ช้าๆ");
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(morningDue);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(10);
    }
  });
});

describe("local recurrence on a selected unmeasured substance", () => {
  it.each([
    ["Take 1 tablet. Drink water daily", "water", "QD"],
    ["Take 1 tablet. Drink milk twice daily", "milk", "BID"],
    ["Take 1 tablet. Drink water every six hours", "water", "Q6H"],
    ["Take 1 tablet; drink the clinic nectar BID", "clinic-nectar", "BID"],
    ["กินยา 1 เม็ด; ดื่มนมวันละครั้ง", "milk", "QD"]
  ])("keeps the second action's cadence off the tablet: %s", (source, object, frequency) => {
    const parsed = parseSig(source, { instructionConceptMap: {
      "clinic nectar": { code: "clinic-nectar", display: "clinic nectar", role: AdviceArgumentRole.Substance }
    } });
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(view), rows = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
      const [drink] = rows[0].syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "drink") ?? [];
      expect(drink?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance, conceptId: object }));
      expect(drink?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: frequency }));
      expect(nextDueDoses(view, { ...timing, limit: 2 })).toEqual([]);
    }
  });

  it("keeps different frequencies on an already-timed tablet and its following instruction", () => {
    const parsed = parseSig("Take 1 tablet daily. Drink milk BID");
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const [tablet] = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(tablet.schedule?.recurrence?.frequency).toBe(1);
      expect(tablet.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "drink")?.args)
        .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "BID" }));
      expect(nextDueDoses(view, { ...timing, limit: 2 })).toEqual(morningDue);
    }
  });

  it("keeps an independently measured fluid and its recurrence executable", () => {
    const parsed = parseSig("Take 1 tablet. Drink 5 mL solution BID");
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const [tablet, fluid] = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(tablet.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(tablet.schedule?.recurrence?.frequency).toBeUndefined();
      expect(fluid.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(fluid.schedule?.recurrence?.frequency).toBe(2);
      expect(nextDueDoses(view, { ...timing, limit: 2 }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
    }
  });

  it.each(["Drink water daily", "Drink the water daily"])("keeps the provider's complete substance: %s", clause => {
    const parsed = parseSig("Take 1 tablet. " + clause, { instructionConceptMap: {
      "water daily": { code: "water-daily-product", display: "water daily", role: AdviceArgumentRole.Substance }
    } });
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const [tablet] = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      const drink = tablet.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "drink");
      expect(drink?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance, conceptId: "water-daily-product" }));
      expect(drink?.args.some(a => a.role === AdviceArgumentRole.Time)).toBe(false);
      expect(nextDueDoses(view, { ...timing, limit: 2 })).toEqual([]);
    }
  });
});

describe("a qualified recurrence stays on its direct material action", () => {
  const provider = {
    instructionActionMap: { glossip: { ...getMedicationInstructionAction("drink")!, code: "glossip",
      display: "glossip", aliases: ["glossip"], i18n: { en: "glossip" } } },
    instructionConceptMap: { "clinic nectar": { code: "clinic-nectar", display: "clinic nectar",
      role: AdviceArgumentRole.Substance } }
  };
  const duration = (value: number, unit: string) => ({ role: AdviceArgumentRole.Duration,
    relation: AdviceRelation.For, quantity: { value, unit } });
  const time = (normalized: string, relation?: AdviceRelation) => ({
    role: AdviceArgumentRole.Time, normalized, ...(relation ? { relation } : {})
  });
  it.each([
    { source: "Take 1 tablet. Drink water daily for 3 days", adjuncts: [time("QD"), duration(3, "d")] },
    { source: "Take 1 tablet. Drink water every six hours for a week", adjuncts: [time("Q6H"), duration(1, "wk")] },
    { source: "กินยา 1 เม็ด; ดื่มนมวันละครั้งนาน 3 วัน", substance: "milk", adjuncts: [time("QD"), duration(3, "d")] },
    { source: "Take 1 tablet. Glossip the clinic nectar BID for 3 days", verb: "glossip", substance: "clinic-nectar",
      adjuncts: [time("BID"), duration(3, "d")] },
    { source: "Take 1 tablet. Drink water daily after meals", adjuncts: [time("QD"), time("C", AdviceRelation.After)] },
    { source: "Take 1 tablet. Drink water daily before exercise", adjuncts: [time("QD"),
      { role: AdviceArgumentRole.Activity, conceptId: "exercise", relation: AdviceRelation.Before }] },
    { source: "Take 1 tablet. Drink water daily at 08:00 for 3 days",
      adjuncts: [time("QD"), time("08:00:00", AdviceRelation.On), duration(3, "d")] },
    { source: "Take 1 tablet. Drink water daily for 3 days at 08:00",
      adjuncts: [time("QD"), time("08:00:00", AdviceRelation.On), duration(3, "d")] },
    { source: "Take 1 tablet. Drink water daily at 08:00 and 20:00",
      adjuncts: [time("QD"), time("08:00:00", AdviceRelation.On), time("20:00:00", AdviceRelation.On)] },
    { source: "Take 1 tablet. Drink water daily at 08:00 or 20:00",
      adjuncts: [time("QD"), { role: AdviceArgumentRole.Time, text: "08:00 or 20:00", relation: AdviceRelation.On }] }
  ])("retains the actual modifiers and does not schedule the medication: $source", fixture => {
    const parsed = parseSig(fixture.source, provider);
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const [tablet] = rows;
      expect(tablet.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(tablet.schedule?.recurrence).toBeUndefined();
      expect(tablet.provisionalSchedule?.recurrence).toBeUndefined();
      const actions = tablet.syntax?.instructionGraph?.actions;
      expect(actions).toHaveLength(1);
      expect(actions?.[0].predicate.lemma).toBe(fixture.verb ?? "drink");
      expect(actions?.[0].args).toMatchObject([{ role: AdviceArgumentRole.Substance, conceptId: fixture.substance ?? "water" },
        ...fixture.adjuncts]);
      expect(nextDueDoses(view, { ...timing, limit: 2 })).toEqual([]);
    }
  });
  it.each(["water daily", "the water daily"])("does not split the registered product %s before its actual course", name => {
    const parsed = parseSig("Take 1 tablet. Drink " + name + " for 3 days", { instructionConceptMap: {
      "water daily": { code: "compound-water-product", display: "water daily", role: AdviceArgumentRole.Substance }
    } });
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const [tablet] = importCanonicalCourse(view).stages[0].administrations;
      expect(tablet.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(tablet.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: AdviceArgumentRole.Substance, conceptId: "compound-water-product" }, duration(3, "d")
      ]);
      expect(nextDueDoses(view, { ...timing, limit: 2 })).toEqual([]);
    }
  });
  it("leaves the explicitly prescribed fluid course on its own measured dose", () => {
    const parsed = parseSig("Take 1 tablet. Drink 5 mL solution BID for 3 days");
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].schedule?.recurrence).toBeUndefined();
      expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      const cadence = rows[1].schedule?.recurrence;
      expect(cadence).toMatchObject({ frequency: 2, courseLength: { value: 3 } });
      expect(cadence?.courseLength?.code ?? cadence?.courseLength?.unit).toBe("d");
      expect(nextDueDoses(view, { ...timing, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
    }
  });
});
