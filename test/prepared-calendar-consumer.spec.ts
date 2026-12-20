import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, importCanonicalCourse, RouteCode,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const schedule = " in the morning and at bedtime on Monday and Wednesday. ";
const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

it.each([
  { lead: "Dissolve 1 tablet in water and drink", amount: 1 },
  { lead: "Dissolve 2 tablets in water then drink", amount: 2 }
])("binds the entire prepared dose before selecting the weekday exception for $lead", ({ lead, amount }) => {
  for (const input of views(lead + schedule + "Hold the bedtime dose on Monday.")) {
    const before = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.amounts?.[0]?.quantity)).toMatchObject([
      { value: amount, unit: "tab" }, { value: amount, unit: "tab" }
    ]);
    expect(members.map(m => m.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma))).toEqual([
      ["dissolve", "drink"], ["dissolve", "drink", "hold"]
    ]);
    expect(members.map(m => m.excludedWeekdays)).toEqual([undefined, ["mon"]]);
    expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-06T08:00:00+00:00", "2027-01-06T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 3 * amount, unit: "tab" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("retains one follow-up with the bedtime guard and the full preparation at both times", () => {
  const source = "Dissolve 1 tablet in water and drink" + schedule + "Hold the bedtime dose if pulse < 60. Call the clinic.";
  for (const input of views(source)) {
    const before = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma))).toEqual([
      ["dissolve", "drink"], ["dissolve", "drink", "hold", "call"]
    ]);
    for (const locale of ["en", "th"]) {
      const label = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
      expect(label.split(locale === "en" ? "dissolve" : "ละลาย")).toHaveLength(3);
      expect(label.split(locale === "en" ? "call the clinic" : "ติดต่อคลินิก")).toHaveLength(2);
    }
    for (const pulse of [50, 80]) {
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { pulse });
      const times = pulse === 50 ? ["08:00"] : ["08:00", "22:00"];
      const due: string[] = [];
      for (const day of ["2027-01-04", "2027-01-06"]) {
        for (const time of times) due.push(day + "T" + time + ":00+00:00");
      }
      expect(nextDueDoses(input, { ...query, evaluateCondition, limit: due.length })).toEqual(due);
      expect(calculateTotalUnits({ ...query, evaluateCondition, dosage: input })).toMatchObject({
        totalUnits: due.length, unit: "tab"
      });
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  ["in the morning or at bedtime", "morning", 0, "22:00"],
  ["at bedtime or in the morning", "morning", 1, "22:00"],
  ["at bedtime or in the morning", "bedtime", 0, "08:00"]
] as const)("attaches the %s choice's %s hold to its selected dose", (times, target, held, retained) => {
  const source = "Dissolve 1 tablet in water then drink " + times + ", hold the " + target + " dose if pulse < 55.";
  for (const input of views(source)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    for (let index = 0; index < members.length; index++) {
      const member = members[index], choice = member.choice!;
      expect(member.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(
        index === held ? ["dissolve", "drink", "hold"] : ["dissolve", "drink"]);
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { pulse: 50 });
      const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId }, evaluateCondition };
      expect(nextDueDoses(input, { ...selected, limit: 1 })).toEqual(
        index === held ? [] : ["2027-01-04T" + retained + ":00+00:00"]);
      expect(calculateTotalUnits({ ...selected, dosage: input }).totalUnits).toBe(index === held ? 0 : 7);
    }
  }
});

it("projects one Time per prepared alternative and keeps the conditional hold on the middle one", () => {
  const source = "Dissolve 1 tablet in water then drink in the morning or in the afternoon or at bedtime, " +
    "hold the afternoon dose if pulse < 50.";
  const eventClock = { ...query.eventClock, AFT: "14:00" };
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(3);
    const group = rows[0].choice!.groupId;
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["AFT"], ["HS"]]);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], choice = row.choice!, actions = row.syntax!.instructionGraph!.actions;
      expect(choice.groupId).toBe(group);
      expect(actions.map(a => a.predicate.lemma)).toEqual(i === 1 ? ["dissolve", "drink", "hold"] : ["dissolve", "drink"]);
      expect(actions[1].args.filter(a => a.role === "time").map(a => a.text)).toEqual(
        [["the morning"], ["the afternoon"], ["bedtime"]][i]);
      for (const pulse of [49, 50]) {
        const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { pulse });
        const selected = { ...query, eventClock, alternativeChoices: { [group]: choice.branchId }, evaluateCondition };
        const held = i === 1 && pulse < 50;
        expect(nextDueDoses(input, { ...selected, limit: 1 })).toEqual(
          held ? [] : ["2027-01-04T" + ["08", "14", "22"][i] + ":00:00+00:00"]);
        expect(calculateTotalUnits({ ...selected, dosage: input }).totalUnits).toBe(held ? 0 : 7);
      }
    }
  }
});

it.each(["", " 5 mL"])("keeps the selected consumer's local times and amount in sipx%s", amount => {
  const parsed = parseSig("Dissolve 1 tablet in water and sipx" + amount +
    " in the morning except on Mondays and at bedtime except on Wednesdays for 7 days.", {
    instructionActionMap: { sipx: {
      code: "sipx", display: "Sipx", semanticClass: "ingest", procedural: false,
      acceptsAmount: true, definesDose: true, verbRouteHint: RouteCode["Oral route"],
      administrationMethod: { system: "urn:local", code: "sipx", display: "Sipx" }
    } }
  });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(amount ? [1, 5, 5] : [1, 1]);
    const timed = rows.slice(-2);
    expect(timed.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    expect(timed.map(row => row.excludedWeekdays)).toEqual([["mon"], ["wed"]]);
    for (const row of timed)
      expect(row.amounts?.[0]?.quantity?.unit).toBe(amount ? "mL" : "tab");
    if (!amount) {
      for (const row of timed)
        expect(row.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["dissolve", "sipx"]);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(12);
    }
  }
});
