import { selectedActionOrigin } from "../src/action-origin";
import { expect, it } from "vitest";
import { parseSig, formatSig, importCanonicalCourse, calculateTotalUnits, nextDueDoses, toFhirR5Dosages } from "../src/index";
import { FhirPeriodUnit } from "../src/types";
import { parseClauseSign } from "../src/parser";

it.each([
  ["Hold 3 tablets on Monday and take 2 tablets daily at bedtime or 3 tablets daily at bedtime.", 3, [2, 3], "mon"],
  ["Hold 2 tablets on Friday and take 2 tablets daily at bedtime or take 3 tablets daily at bedtime.", 2, [2, 3], "fri"],
  ["Hold 2 tablets on Friday and take 2 tablets every morning or 3 tablets every evening", 2, [2, 3], "fri"],
  ["Hold 1 tablet on Friday and take 2 tablets daily or 1 tablet daily or 3 tablets daily", 1, [2, 1, 3], "fri"]
] as const)("binds the weekday to its measured recipient in %s", (source, target, doses, day) => {
  const u = parseClauseSign(source)!.synsem.cont.utterance!;
  expect(u.pending).toBeUndefined();
  expect(u.members.map(m => m.synsem.head.dose?.value)).toEqual(doses);
  expect(new Set(u.members.map(m => m.choice!.groupId)).size).toBe(1);
  expect(new Set(u.members.map(m => m.choice!.branchId)).size).toBe(doses.length);
  expect(u.links.map(l => source.slice(l.sourceRange.start, l.sourceRange.end))).toEqual(doses.slice(1).map(() => "or"));
  const recipient = u.members[doses.findIndex(value => value === target)];
  const withholding = recipient.synsem.valence.instructionWithholding!.find(h => h.target.dose?.value === target)!;
  for (const member of u.members) if (member !== recipient) expect(member.synsem.valence.instructionWithholding?.some(
    h => selectedActionOrigin(h.frame) === selectedActionOrigin(withholding.frame))).not.toBe(true);
  const owner = selectedActionOrigin(withholding.frame);
  expect(owner.span).toEqual({ start: 0, end: source.indexOf(" and ") });
  expect(withholding.target.dose).toMatchObject({ value: target, unit: "tab" });
  for (const [i, member] of u.members.entries()) {
    const { head, cont } = member.synsem;
    const schedule = head.schedule!;
    if (source.includes("every")) expect(schedule).toMatchObject({ period: 1, periodUnit: "d", when: [i ? "EVE" : "MORN"] });
    else expect(schedule.frequency).toBe(1);
    expect(cont.clinicalAdjunct?.excludedWeekdays).toEqual(doses[i] === target ? [day] : undefined);
    if (doses[i] === target) {
      expect(schedule.dayOfWeek).toHaveLength(6);
      expect(schedule.dayOfWeek).not.toContain(day);
    } else expect(schedule.dayOfWeek).toBeUndefined();
    const ranges = schedule.sourceRanges!;
    expect(ranges.map(r => source.slice(r.start, r.end))).toEqual(
      source.includes("every") ? [i ? "every evening" : "every morning"] : source.includes("bedtime") ? ["daily", "at bedtime"] : ["daily"]);
    if (i) expect(ranges[0].start).toBeGreaterThan(u.links[i - 1].sourceRange.end);
  }
  const parsed = parseSig(source), course = parsed.meta.canonical.course!;
  for (const own of [parsed, ...["en", "th"].map(locale =>
    parseSig(formatSig(course, "long", { locale, realizationMode: "normalized" }), { locale }))]) {
    expect(own.meta.leftoverText).toBeFalsy();
    for (const view of [own.meta.canonical.course, own.fhir, own.fhirNext, toFhirR5Dosages(own.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
      expect(rows.map(r => r.amounts?.[0]?.quantity.value)).toEqual(doses);
      for (const row of rows) {
        const n = row.amounts![0].quantity.value, choice = row.choice!;
        const q = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
          durationUnit: FhirPeriodUnit.Day, durationValue: 7, timeZone: "UTC", limit: 7,
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(n! * (n === target ? 6 : 7));
        const due = nextDueDoses(dosage, q).map(iso => iso.slice(0, 10));
        expect(due.includes(day === "fri" ? "2027-01-08" : "2027-01-04")).toBe(n !== target);
      }
    }
  }
});
