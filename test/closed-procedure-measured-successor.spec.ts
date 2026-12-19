import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7,
  durationUnit: FhirPeriodUnit.Day, everyDayClocks: ["08:00", "20:00"], limit: 3 };

it.each([
  "Rinse mouth with 15 mL saline, apply 1 g gel BID",
  "Rinse mouth with 15 mL saline then apply 1 g gel BID",
  "Clean wound with 15 mL warm saline then apply 1 g ointment BID",
])("keeps the measured material local to the procedure in %s", source => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.meta.canonical.clauses.filter(clause => clause.dose?.value != null).map(clause =>
    [clause.dose?.value, clause.dose?.unit, clause.schedule?.frequency])).toEqual([[1, "g", 2]]);
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(wire));
    const course = importCanonicalCourse(dosage);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.flatMap(member => member.amounts ?? []).map(amount => amount.quantity?.value)).toEqual([1]);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual([
      source.startsWith("Rinse") ? "rinse_mouth" : "clean", "apply"
    ]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({
      role: "substance", relation: "with", quantity: { value: 15, unit: "mL" }
    }));
    expect(nextDueDosesDetailed(dosage, query).map(due => due.administration.amounts[0].quantity?.value))
      .toEqual([1, 1, 1]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 14, unit: "g" });
  }
});

it("keeps a conditional rinse distinct from the subsequent application without inventing administrations or supply", () => {
  const parsed = parseSig("Rinse mouth with 15 mL saline only if needed then apply 1 g gel BID");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(wire));
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const rinse = members.find(member => member.syntax?.instructionGraph?.actions.some(action =>
      action.predicate.lemma === "rinse_mouth"));
    expect(rinse?.predicate).toMatchObject({ kind: "state", name: "needed" });
    const rinseAction = rinse!.syntax!.instructionGraph!.actions.find(action => action.predicate.lemma === "rinse_mouth")!;
    expect(rinseAction.args).toContainEqual(expect.objectContaining({
      role: "substance", relation: "with", quantity: { value: 15, unit: "mL" }
    }));
    const apply = members.find(member => member.syntax?.instructionGraph?.actions.some(action =>
      action.predicate.lemma === "apply"));
    expect(apply?.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(apply?.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(apply?.predicate).toBeUndefined();
    expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["en", "Clean skin then take 1 tablet daily or take 2 tablets on Friday", "clean"],
  ["th", "ล้างผิวหนัง แล้ว กิน 1 เม็ด ทุกวัน หรือ กิน 2 เม็ด วันศุกร์", "wash"]
])("the preparation stays on its own measured alternative in %s", (locale, input, action) => {
  const result = parseSig(input, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(2);
    const [first, second] = members;
    expect(first.amounts?.[0].quantity?.value).toBe(1);
    expect(first.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(first.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual([action]);
    expect(second.amounts?.[0].quantity?.value).toBe(2);
    expect(second.schedule?.recurrence?.dayOfWeek).toEqual(["fri"]);
    expect(second.syntax?.instructionGraph?.actions.length ?? 0).toBe(0);
    expect(first.choice?.groupId).toBeTruthy();
    if (wire !== result.meta.canonical.course) expect(first.choice?.selectionBehavior).toBe("exactly-one");
    expect(second.choice?.groupId).toBe(first.choice!.groupId);
    expect(second.choice?.branchId).not.toBe(first.choice!.branchId);
  }
});

it("keeps a PRN cap and a measured guard on the recipient, not on its preparations", () => {
  const start = "Clean skin then clean wrist then apply 1 g ";
  for (const tail of ["if needed up to 2 times daily", "only if SBP > 140"]) {
    const parsed = parseSig(start + tail, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(member.syntax?.instructionGraph?.actions.map(a => a.args[0].text)).toEqual(["skin", "wrist"]);
      if (tail.startsWith("if needed")) {
        expect(member.asNeeded).toBe(true);
        expect(member.schedule?.recurrence?.occurrenceCap).toMatchObject({ max: 2, period: 1, periodUnit: "d" });
      } else {
        expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 140 });
        expect(member.asNeeded).not.toBe(true);
      }
    }
  }
});
