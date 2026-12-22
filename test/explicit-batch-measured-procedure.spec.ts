import { describe, expect, it } from "vitest";
import {
  AdviceRelation, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages,
} from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 2 };

describe("explicit batch boundaries between measured prescriptions", () => {
  it.each([
    "Take 2 tablets at noon | Wash hands before instill 1 drop in the right eye at 08:00",
    "กิน 2 เม็ด ตอนเที่ยง | ล้างมือก่อนหยอดตาขวา 1 หยด เวลา 8:00",
  ])("retains a preceding amount and the local timed procedure: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const dosage = structuredClone(original);
      const course = importCanonicalCourse(dosage);
      expect(course.instruction).toBe(source);
      const members = course.stages.flatMap(stage => stage.administrations);
      const amounts = members.flatMap(member => member.amounts?.map(amount => amount.quantity) ?? []);
      expect(amounts.map(amount => [amount?.value, amount?.unit])).toEqual([[2, "tab"], [1, "drop"]]);
      const eye = members.find(member => member.amounts?.some(amount => amount.quantity?.unit === "drop"));
      expect(eye?.target?.coding).toContainEqual(expect.objectContaining({ code: "1290032005" }));
      const graph = eye?.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["wash", "instill"]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 1,
      }));
      expect(graph?.primaryAdministrationSpan?.start).toBeGreaterThan(source.indexOf("|"));
      const due = nextDueDosesDetailed(dosage, query);
      expect(due.map(visit => [visit.time.slice(11, 16), visit.administration.amounts?.[0].quantity?.value,
        visit.administration.amounts?.[0].quantity?.unit, visit.asNeeded])).toEqual([
        ["08:00", 1, "drop", false], ["12:00", 2, "tab", false],
      ]);
      expect(() => calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  });
});
