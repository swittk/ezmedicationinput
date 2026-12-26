import { expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, nextDueDoses, parseSig, projectCanonicalCourse, type CanonicalCourse } from "../src";

const orderedAt = "2027-01-02T00:00:00Z";
const appointment = (date: number): CanonicalCourse["stages"][number]["administrations"][number] => ({
  kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
  schedule: { explicitEvents: ["2027-01-0" + date + "T09:00:00Z"] }
});

it("selects a shared appointment group only under an active plan", () => {
  const early = { groupId: "slot", branchId: "early" };
  const late = { groupId: "slot", branchId: "late" };
  const course: CanonicalCourse = { kind: "course", stages: [
    { administrations: [{ ...appointment(3), choice: early }] },
    { administrations: [
      { ...appointment(4), choice: { groupId: "plan", branchId: "standard" } },
      { ...appointment(5), choice: { groupId: "plan", branchId: "appointment", nested: late } }
    ] }
  ] };
  const projected = projectCanonicalCourse(course);
  for (const input of [course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
    const run = (plan: string, slot: string) => nextDueDoses(input, {
      orderedAt, from: orderedAt, timeZone: "UTC", alternativeChoices: { plan, slot }
    });
    expect(run("appointment", "late")).toEqual(["2027-01-05T09:00:00+00:00"]);
    expect(run("appointment", "early")).toEqual(["2027-01-03T09:00:00+00:00"]);
    expect(run("standard", "early")).toEqual(["2027-01-03T09:00:00+00:00", "2027-01-04T09:00:00+00:00"]);
    expect(() => run("standard", "late")).toThrow(/slot/);
  }
});

it("locates both inherited preparation spans on the one authored action", () => {
  const source = "Dissolve 1 tablet in water then drink at 7 AM or 9 PM.";
  const result = parseSig(source);
  const clauses = result.meta.canonical.clauses;
  expect(clauses).toHaveLength(2);
  for (const clause of clauses) {
    const action = clause.instructionGraph!.actions[0];
    expect(source.slice(action.span.start, action.span.end)).toBe("Dissolve 1 tablet in water");
    const amount = action.args.find(arg => arg.role === AdviceArgumentRole.Amount)!;
    expect(amount.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(source.slice(amount.span!.start, amount.span!.end)).toBe("1 tablet");
  }
  expect(formatSig(result.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" })
    .match(/Dissolve/gu)).toHaveLength(2);
});

it("distinguishes a route-neutral medication event from taking medication", () => {
  for (const display of ["Administration of medication", "taking medication"]) {
    const course: CanonicalCourse = { kind: "course", stages: [{
      start: { anchor: "coded-event", contextCode: { coding: [{ system: "http://snomed.info/sct", code: "18629005", display }] } },
      administrations: [appointment(3)]
    }] };
    const text = formatSig(course, "long", { locale: "th", realizationMode: "normalized" });
    const oral = display === "taking medication";
    expect(text).toContain(oral ? "การรับประทานยา" : "การให้ยา");
    expect(text).not.toContain(oral ? "การให้ยา" : "การรับประทานยา");
  }
});
