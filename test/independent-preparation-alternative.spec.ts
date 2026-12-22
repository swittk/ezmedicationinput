import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceRelation, calculateTotalUnits, formatSig, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [fresh(result.meta.canonical.course!), fresh(result.fhir), fresh(result.fhirNext),
    fresh(toFhirR5Dosages(result.fhir, result.course))];
}

function checkAlternative(source: string, amount: number, unit: string, time: string, route?: string, coded = false) {
  for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    const [prep, dose] = members;
    expect(prep.amounts).toBeUndefined();
    expect(prep.schedule).toBeUndefined();
    expect(prep.route).toBeUndefined();
    expect(prep.syntax!.instructionGraph!.actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "time", text: time })
    ]));
    expect(dose.amounts).toMatchObject([{ quantity: { value: amount, unit } }]);
    expect(dose.schedule!.recurrence).toMatchObject({ frequency: 1 });
    if (route) expect(dose.route!.coding).toEqual(expect.arrayContaining([expect.objectContaining({ code: route })]));
    const p = prep.choice!, q = dose.choice!;
    expect(p.groupId).toBe(q.groupId);
    expect(p.branchId).not.toBe(q.branchId);
    const unresolved = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(unresolved);
    expect(() => nextDueDoses(input, week)).toThrowError(unresolved);
    const first = { ...week, alternativeChoices: { [p.groupId]: p.branchId } };
    expect(nextDueDoses(input, first)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...first })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
    const selected = { ...week, alternativeChoices: { [q.groupId]: q.branchId } };
    expect(calculateTotalUnits({ dosage: input, ...selected })).toMatchObject({ totalUnits: 7 * amount, unit });
    // A coded QD uses the clinic's code table before the frequency fallback.
    if (coded) expect(nextDueDoses(input, selected)).toEqual(
      ["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]);
    const clinic = coded ?
      { ...selected, frequencyDefaults: { ...week.frequencyDefaults, byCode: { QD: ["08:00"] } } } : selected;
    expect(nextDueDoses(input, clinic)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
  }
}

it("keeps an oral alternative to twice daily mixing conditional on the chosen branch", () => {
  checkAlternative("Mix 1 sachet twice daily in 30 mL water or take 5 mL by mouth once daily", 5, "mL", "twice daily", "26643006", true);
});

it("leaves an explicit nasal spray on its own branch after a measured vehicle", () => {
  checkAlternative("Mix 1 sachet twice daily in 30 mL water or 1 spray IN daily", 1, "spray", "twice daily", "46713006");
});

it("preserves a Thai postnominal vehicle amount and independently scheduled alternative", () => {
  checkAlternative("ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มิลลิลิตร หรือ 5 มิลลิลิตร วันละครั้ง", 5, "mL", "วันละ 2 ครั้ง");
});

it("recognizes a selected medication marker on a measured Thai tablet alternative", () => {
  checkAlternative("ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มิลลิลิตร หรือยา 1 เม็ด วันละครั้ง", 1, "tab", "วันละ 2 ครั้ง");
});

it("keeps both repeated governed media with the sachet without creating a nasal dose", () => {
  for (const input of views(parseSig("Mix 1 sachet twice daily in 30 mL water or in 30 mL milk then drink"))) {
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 14, unit: "sachet" });
    const [dose] = importCanonicalCourse(input).stages[0].administrations;
    expect(dose.syntax!.instructionGraph!.actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "substance", text: "30 mL water or in 30 mL milk" })
    ]));
  }
});

it("keeps the registered multiword medium before a separate drink instruction", () => {
  const result = parseSig("Mix 1 sachet twice daily in 30 mL water or sports drink then drink", {
    instructionConceptMap: { "sports drink": {
      role: AdviceArgumentRole.Substance, display: "Registered sports drink", code: "mfr-1", i18n: { th: "ระบุ 1" }
    } }
  });
  for (const input of views(result)) {
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 14, unit: "sachet" });
    const [dose] = importCanonicalCourse(input).stages[0].administrations;
    const actions = dose.syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.predicate.lemma)).toEqual(["mix", "drink"]);
    expect(actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "substance", text: "30 mL water or sports drink" })
    ]));
  }
});

it.each([
  { source: "Mix 1 sachet twice daily in 30 mL water or in 30 mL milk then drink", nominal: "30 mL water or in 30 mL milk" },
  { source: "Mix 1 sachet twice daily in 30 mL water and in 30 mL milk then drink", nominal: "30 mL water and in 30 mL milk" },
  { source: "Mix 1 sachet twice daily in 30 mL water or sports drink then drink",
    nominal: "30 mL water or sports drink", provider: true }
])("retains the measured product and its coordinated medium after normalized interchange: $source",
  ({ source, nominal, provider }) => {
    const options = provider ? { instructionConceptMap: { "sports drink": {
      role: AdviceArgumentRole.Substance, display: "Registered sports drink", code: "mfr-1", i18n: { th: "ระบุ 1" }
    } } } : undefined;
    for (const locale of ["en", "th"] as const) {
      let result = parseSig(source, options);
      for (let generation = 0; generation < 3; generation++) {
        const detached = JSON.parse(JSON.stringify(result.fhirNext)) as typeof result.fhirNext;
        for (const input of [result.meta.canonical.course!, result.fhir, detached, toFhirR5Dosages(detached)]) {
          const fresh = JSON.parse(JSON.stringify(input)) as typeof input;
          const members = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(1);
          expect(members[0].choice).toBeUndefined();
          expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "sachet" } }]);
          const graph = members[0].syntax?.instructionGraph;
          expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["mix", "drink"]);
          expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
            expect.objectContaining({ role: AdviceArgumentRole.Substance, text: nominal,
              components: expect.arrayContaining([expect.objectContaining({ role: "head", text: "water" })]) })
          ]));
          expect(graph?.relations).toEqual(expect.arrayContaining([expect.objectContaining({ kind: AdviceRelation.Then })]));
          expect(nextDueDoses(fresh, week)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage: fresh, ...week })).toMatchObject({ totalUnits: 14, unit: "sachet" });
        }
        if (generation < 2) result = parseSig(formatSig(result.meta.canonical.course!, "long",
          { locale, realizationMode: "normalized" }), options);
      }
    }
  });

it("does not supply an unselected nasal administration for an unresolved second noun", () => {
  for (const input of views(parseSig("Mix 1 sachet twice daily in 30 mL water and sports drink"))) {
    const [prep] = importCanonicalCourse(input).stages[0].administrations;
    expect(prep.route).toBeUndefined();
    expect(prep.amounts).toBeUndefined();
    expect(nextDueDoses(input, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "missing-dose" }));
  }
});

it.each([
  { source: "Mix 1 sachet or take 1 tablet at 8 am or 8 pm.", hours: ["08", "20"] },
  { source: "Mix 1 sachet in water or take 1 tablet at 8 am or 8 pm.", hours: ["08", "20"] },
  { source: "ผสมยา 1 ซอง ในน้ำ หรือ รับประทานยา 1 เม็ด เวลา 08:00 หรือ 20:00", hours: ["08", "20"] },
  { source: "Mix 1 sachet in water or take 1 tablet at 8 am or 1 pm or 8 pm.", hours: ["08", "13", "20"] },
  { source: "ผสมยา 1 ซอง ในน้ำ หรือ รับประทานยา 1 เม็ด เวลา 08:00 หรือ 13:00 หรือ 20:00", hours: ["08", "13", "20"] }
])("keeps the clocks on the measured alternative in $source", ({ source, hours }) => {
  for (const input of views(parseSig(source))) {
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(hours.length + 1);
    const [prep, ...branches] = rows;
    expect(prep.amounts).toBeUndefined();
    expect(prep.schedule).toBeUndefined();
    expect(prep.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["mix"]);
    const group = prep.choice!.groupId;
    expect(rows.every(row => row.choice?.groupId === group)).toBe(true);
    expect(new Set(rows.map(row => row.choice!.branchId)).size).toBe(rows.length);
    const branch = (row: typeof prep) => ({ ...week, alternativeChoices: { [group]: row.choice!.branchId } });
    expect(() => nextDueDoses(input, week)).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
    expect(nextDueDoses(input, branch(prep))).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...branch(prep) })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
    for (let i = 0; i < branches.length; i++) {
      const row = branches[i], hour = hours[i];
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(nextDueDoses(input, branch(row))).toEqual([
        "2027-01-04T" + hour + ":00:00+00:00", "2027-01-05T" + hour + ":00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...branch(row) })).toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  }
});
