import { describe, expect, it } from "vitest";
import {
  parseSig, parseSigAsync, lintSig, importCanonicalCourse, nextDueDosesDetailed,
  calculateTotalUnits, formatSig, toFhirR5Dosages, FhirPeriodUnit
} from "../src";
import { setDosageAlternativeChoice } from "../src/dosage-course";
import type { FhirR6DosageInstruction } from "../src/types";

const source = "Instill 1 drop in the left eye and 2 drops in the right eye 30 minutes before or 60 minutes after breakfast";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2
};

describe("one authored trailing event choice across eye doses", () => {
  it.each(["native", "r5", "r6"] as const)("selects both eyes together in %s", view => {
    const parsed = parseSig(source), savedParsed = JSON.stringify(parsed);
    const input = view === "native" ? parsed.meta.canonical.course!
      : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const savedInput = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts[0].quantity?.value)).toEqual([1, 1, 2, 2]);
    expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
    expect(members.every(member => member.choice && !member.choice.nested)).toBe(true);
    expect(members[0].choice).toEqual(members[2].choice);
    expect(members[1].choice).toEqual(members[3].choice);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    for (const [index, clock] of ["07:30", "09:00"].entries()) {
      const choice = members[index].choice!;
      const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const due = nextDueDosesDetailed(input, selected);
      expect(due.map(dose => dose.time)).toEqual(Array(2).fill("2027-01-01T" + clock + ":00+00:00"));
      expect(due.map(dose => dose.administration.amounts[0].quantity?.value).sort()).toEqual([1, 2]);
      expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "drop" });
    }
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/Choose one:/g)).toHaveLength(1);
    expect(th.match(/เลือกอย่างใดอย่างหนึ่ง:/g)).toHaveLength(1);
    expect(JSON.stringify(input)).toBe(savedInput);
    expect(JSON.stringify(parsed)).toBe(savedParsed);
  });

  it("keeps independently authored identical choices independent", () => {
    const parsed = parseSig("Instill 1 drop in the left eye 30 minutes before or 60 minutes after breakfast; instill 2 drops in the right eye 30 minutes before or 60 minutes after breakfast");
    const course = parsed.meta.canonical.course!;
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(4);
    expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(2);
    const first = members[0].choice!, second = members[3].choice!;
    const due = nextDueDosesDetailed(course, { ...query,
      alternativeChoices: { [first.groupId]: first.branchId, [second.groupId]: second.branchId } });
    expect(due.map(dose => dose.time)).toEqual(["2027-01-01T07:30:00+00:00", "2027-01-01T09:00:00+00:00"]);
  });

  it("keeps the same shared source choice through async parsing and lint", async () => {
    const async = await parseSigAsync(source);
    const members = async.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
    const linted = lintSig(source);
    expect(linted.items).toHaveLength(4);
    expect(new Set(linted.items.map(row => row.result.meta.canonical.administration?.choice?.groupId)).size).toBe(1);
  });
});

function independentNestedWire(singleStage = false): FhirR6DosageInstruction {
  const member = (id: string, amount: number, branch: string, nested?: string) => {
    const row = { id, method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: amount, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    setDosageAlternativeChoice(row, { groupId: "dose-plan", branchId: branch,
      nested: nested ? { groupId: "start-plan", branchId: nested } : undefined });
    return row;
  };
  const standard = member("standard", 1, "standard");
  const loading = member("early", 2, "loading", "early");
  const delayed = member("delayed", 2, "loading", "delayed");
  return { step: singleStage
    ? [{ component: [standard, loading, delayed] }]
    : [{ component: [standard, loading] }, { component: [delayed] }] };
}

describe("nested choices supplied in independent FHIR stages", () => {
  it.each(["r5", "r6"] as const)("keeps one course-wide nested selection in %s", view => {
    const wire = independentNestedWire();
    const input = view === "r5" ? fresh(toFhirR5Dosages(wire)) : fresh(wire);
    const saved = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.choice?.nested?.branchId)).toEqual([undefined, "early", "delayed"]);
    for (const locale of ["en", "th"] as const) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text.match(locale === "en" ? /Choose one:/g : /เลือกอย่างใดอย่างหนึ่ง:/g)).toHaveLength(2);
      expect(text).toContain("(3)");
      expect(text).toContain("(4)");
    }
    expect(JSON.stringify(input)).toBe(saved);
  });

  it("retains ordinary single-stage nested wording", () => {
    const wire = independentNestedWire(true);
    const en = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(wire, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/Choose one:/g)).toHaveLength(2);
    expect(th.match(/เลือกอย่างใดอย่างหนึ่ง:/g)).toHaveLength(2);
    expect(en).not.toContain("(3)");
  });
});
