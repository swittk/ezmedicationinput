import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages } from "../src";

const lead = "Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the ";
const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "08:00", HS: "22:00", AFT: "14:00", EVE: "18:00" } };

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)];
}

it.each([
  ["Monday and Wednesday mornings", "MORN", "04T08:00", "06T08:00"],
  ["Tuesday and Friday afternoons", "AFT", "05T14:00", "08T14:00"],
  ["Monday and Thursday evenings", "EVE", "04T18:00", "07T18:00"]
] as const)("retains the treatment site and both daypart anchors on %s", (days, anchor, first, second) => {
  const source = lead + "arm on " + days + ".";
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(member.schedule?.recurrence?.anchors).toEqual([anchor]);
    const graph = member.syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "apply"]);
    expect(graph.actions[1].args.some(a => a.text === "the palm")).toBe(true);
    expect(graph.actions[3].args.some(a => a.text === "the arm")).toBe(true);
    expect(nextDueDoses(dosage, { ...week, limit: 2 })).toEqual([first, second].map(t => "2027-01-" + t + ":00+00:00"));
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 4, unit: "mL" });
  }
});

it.each([
  ["arm in the morning or at bedtime on Tuesdays and Thursdays", ["MORN", "HS"], [4, 4]],
  ["wound in the morning or at bedtime, hold the morning dose on Tuesday", ["MORN", "HS"], [12, 14]],
  ["wound at bedtime or in the morning, hold the morning dose on Friday", ["HS", "MORN"], [14, 12]]
] as const)("projects just the chosen event onto the receiving Action for %s", (tail, anchors, expected) => {
  const source = lead + tail + ".";
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = [];
    for (const stage of importCanonicalCourse(dosage).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    for (const [i, member] of members.entries()) {
      const graph = member.syntax!.instructionGraph!;
      expect(graph.primaryOwnership).toMatchObject({ dose: { actionIndex: 1 }, administrationActionIndex: 3 });
      expect(graph.actions[3].predicate.lemma).toBe("apply");
      const times = graph.actions[3].args.filter(a => a.role === "time");
      expect(times).toHaveLength(1);
      expect(times[0].normalized).toBe(anchors[i]);
      expect(source.slice(times[0].span!.start, times[0].span!.end)).toBe(times[0].text);
      expect(member.schedule?.recurrence?.anchors).toEqual([anchors[i]]);
      const choice = member.choice!;
      expect(calculateTotalUnits({ ...week, dosage, alternativeChoices: { [choice.groupId]: choice.branchId } }))
        .toMatchObject({ totalUnits: expected[i], unit: "mL" });
    }
    for (const locale of ["en", "th"]) {
      const text = formatSig(dosage, "long", { locale, realizationMode: "normalized" }).toLowerCase();
      expect(text).not.toContain("the morning or at bedtime");
      expect(text).not.toContain("bedtime or in the morning");
      expect(text.split(locale === "en" ? "in the morning" : "ตอนเช้า")).toHaveLength(2);
      expect(text.split(locale === "en" ? "at bedtime" : "ก่อนนอน")).toHaveLength(2);
    }
  }
});
