import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const coding = { system: "urn:clinic", code: "shimmer" };
const options = { prnReasonMap: { "clinic shimmer": { text: "Clinic shimmer", coding } } };

it.each([
  ["If clinic shimmer, up to 3 doses every 4 hours", true],
  ["Up to 3 doses every 4 hours, if clinic shimmer", true],
  ["If clinic shimmer, up to 3 tablets every 4 hours", false]
] as const)("distinguishes a limit on administrations from a limit on their amount: %s", (source, occurrence) => {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const dose = rows[0];
    expect(dose.asNeeded).toBe(true);
    expect(dose.syntax?.prn?.reason?.coding).toMatchObject(coding);
    expect(dose.schedule?.recurrence).toMatchObject({ period: 4, periodUnit: "h" });
    if (occurrence) {
      expect(dose.schedule?.recurrence?.countMax).toBe(3);
      expect(dose.amounts?.[0]).toBeUndefined();
    } else {
      expect(dose.schedule?.recurrence?.countMax).toBeUndefined();
      expect(dose.amounts?.[0].quantity).toMatchObject({ value: 3, comparator: "<=" });
    }
  }
});
