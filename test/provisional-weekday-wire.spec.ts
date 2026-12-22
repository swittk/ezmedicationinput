import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

it.each([
  "Apply 1 g within 30 minutes of waking to left knee BID",
  "Take 1 tablet within 1-2 hours before unlisted care BID",
  "Take 1-2 tablets 30-60 minutes before meals BID for 5 days",
  "Take 1 tablet twice daily"
])("omits absent weekday elements without rewriting recurrence from %s", source => {
  const result = parseSig(source);
  const r5 = structuredClone(result.fhir), r6 = structuredClone(result.fhirNext);
  const restored = toFhirR5Dosages(r6);
  for (const day of r6.step ?? []) for (const part of day.component ?? [])
    expect(part.timing?.repeat?.dayOfWeek).toBeUndefined();
  for (const input of [r5, r6, restored]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
    expect(rows[0].timing?.repeat?.frequency).toBe(2);
    for (const row of rows) expect(row.timing?.repeat?.dayOfWeek).toBeUndefined();
  }
});

it("keeps actual Monday and Friday through the same FHIR routes", () => {
  const result = parseSig("Take 1 tablet at 08:00 on Monday and Friday");
  const r5 = structuredClone(result.fhir), r6 = structuredClone(result.fhirNext);
  for (const input of [r5, r6, toFhirR5Dosages(r6)]) {
    const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
    expect(row.timing?.repeat?.dayOfWeek).toEqual(["mon", "fri"]);
    expect(row.timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
  }
});
