import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 14, durationUnit: "d" as const, limit: 2 };

it.each([
  ["Pour 2 mL into a cup and apply to the wound at 08:30 on Friday if needed for itching.", 2, "wound"],
  ["Pour 3 mL into your palm and rub onto your scalp at 08:30 on Friday if needed for itching.", 3, "scalp"]
] as const)("keeps the indication only on the actual prepared dose in %s", (source, amount, site) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const members = importCanonicalCourse(form).stages[0].administrations;
    expect(members).toHaveLength(1);
    const due = nextDueDosesDetailed(form, query);
    expect(due.map(x => [x.time, x.administration.target?.text, x.administration.amounts?.[0].quantity?.value, !!x.asNeeded]))
      .toEqual(["2027-01-08", "2027-01-15"].map(day => [day + "T08:30:00+00:00", site, amount, true]));
    expect(calculateTotalUnits({ ...query, dosage: form })).toMatchObject({
      totalUnits: 2 * amount, unit: "mL", quantityKind: "maximum"
    });
  }
});

it("does not drop a preparation when the recipient’s clock and day have no duration or indication", () => {
  const p = parseSig("Pour 4 mL into your palm and rub onto your scalp at 07:15 on Tuesday.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const members = importCanonicalCourse(form).stages[0].administrations;
    expect(members).toHaveLength(1);
    const due = nextDueDosesDetailed(form, query);
    expect(due.map(x => [x.time, x.administration.target?.text, x.administration.amounts?.[0].quantity?.value, !!x.asNeeded]))
      .toEqual(["2027-01-05", "2027-01-12"].map(day => [day + "T07:15:00+00:00", "scalp", 4, false]));
    expect(calculateTotalUnits({ ...query, dosage: form })).toMatchObject({
      totalUnits: 8, unit: "mL", quantityKind: "scheduled"
    });
  }
});
