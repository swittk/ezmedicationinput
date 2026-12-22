import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages,
} from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 2 };

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhirNext)].map(view => structuredClone(view));
}

describe("an explicit sublingual route on a prepared tablet", () => {
  it.each([
    ["Dissolve 1 tab SL PRN chest pain", true],
    ["Dissolve 1 tablet sublingually as needed for chest pain.", true],
    ["Dissolve 1 tablet sublingual", false],
  ] as const)("retains the measured local procedure without inventing timing: %s", (source, asNeeded) => {
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeUndefined();
    const assertOwned = (dosage: ReturnType<typeof views>[number]) => {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const measured = members.flatMap(member => member.amounts?.map(amount => [member, amount] as const) ?? []);
      expect(measured.map(([, amount]) => [amount.quantity?.value, amount.quantity?.unit])).toEqual([[1, "tab"]]);
      const owner = measured[0][0];
      expect(owner.route?.coding).toContainEqual(expect.objectContaining({ code: "37839007" }));
      expect(owner.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["dissolve"]);
      expect(!!owner.asNeeded).toBe(asNeeded);
      if (asNeeded) expect(owner.syntax?.prn?.reasons ?? [owner.syntax?.prn?.reason]).toContainEqual(
        expect.objectContaining({ coding: expect.objectContaining({ code: "29857009" }) }),
      );
      expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    };
    for (const dosage of views(parsed)) {
      assertOwned(dosage);
      const preview = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const generated = parseSig(preview, { locale: "en" });
      expect(generated.meta.leftoverText).toBeUndefined();
      for (const generatedView of views(generated)) assertOwned(generatedView);
    }
  });

  it("does not transfer a local guard or route to an independent measured prescription", () => {
    const source = "Dissolve 1 tablet sublingual if pulse is below 60. Take 2 tablets daily at noon.";
    for (const dosage of views(parseSig(source, { locale: "en" }))) {
      const due = nextDueDosesDetailed(dosage, { ...query, evaluateCondition: () => false });
      expect(due.map(visit => [
        visit.time.slice(11, 16), visit.administration.amounts?.[0].quantity?.value,
        visit.administration.route?.coding?.[0]?.code,
      ])).toEqual([["12:00", 2, "26643006"], ["12:00", 2, "26643006"]]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
        evaluateCondition: () => false })).toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });
});
