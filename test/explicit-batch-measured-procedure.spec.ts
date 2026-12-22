import { describe, expect, it } from "vitest";
import {
  AdviceRelation, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages,
} from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 2 };

describe("explicit batch boundaries between measured prescriptions", () => {
  it.each([
    ["Take 2 tablets at noon | Wash hands before instill 1 drop in the right eye at 08:00", "en"],
    ["กิน 2 เม็ด ตอนเที่ยง | ล้างมือก่อนหยอดตาขวา 1 หยด เวลา 8:00", "th"],
  ] as const)("retains a preceding amount and the local timed procedure: %s", (source, locale) => {
    const parsed = parseSig(source, { locale });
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
      const preview = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      const generated = parseSig(preview, { locale });
      expect(generated.meta.leftoverText).toBeUndefined();
      const restored = importCanonicalCourse(structuredClone(generated.fhirNext));
      const current = restored.stages.flatMap(stage => stage.administrations);
      expect(current.flatMap(member => member.amounts?.map(amount => [amount.quantity?.value, amount.quantity?.unit]) ?? []))
        .toEqual([[2, "tab"], [1, "drop"]]);
      const eyeAgain = current.find(member => member.amounts?.some(amount => amount.quantity?.unit === "drop"));
      expect(eyeAgain?.target?.coding).toContainEqual(expect.objectContaining({ code: "1290032005" }));
      expect(eyeAgain?.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["wash", "instill"]);
      expect(eyeAgain?.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 1,
      }));
      expect(nextDueDosesDetailed(restored, query).map(visit => [visit.time.slice(11, 16),
        visit.administration.amounts?.[0].quantity?.value, visit.administration.amounts?.[0].quantity?.unit, visit.asNeeded]))
        .toEqual([["08:00", 1, "drop", false], ["12:00", 2, "tab", false]]);
      expect(() => calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  });
});
