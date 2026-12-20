import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

describe("a measured total of occurrences", () => {
  it.each([
    "Take 1 tablet daily for a total of 14 doses",
    "Take 1 tablet daily for total of 14 doses",
    "Take 1 tablet twice daily total of 14 doses"
  ])("is a course count, not an indication: %s", input => {
    const { fhir, meta } = parseSig(input).items[0];
    expect(fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(fhir.timing?.repeat?.count).toBe(14);
    expect(fhir.asNeededFor).toBeUndefined();
    expect(meta.leftoverText).toBeUndefined();
  });

  it("keeps the authored PRN reason beside the count", () => {
    const { fhir, meta } = parseSig("Take 1 tablet every 6 hours as needed for pain for a total of 14 doses").items[0];
    expect(fhir.timing?.repeat?.count).toBe(14);
    expect(fhir.asNeededFor?.map(reason => reason.text)).toEqual(["pain"]);
    expect(meta.leftoverText).toBeUndefined();
  });
});

it("keeps a provider-coded recipient and the method's own amount before a separate upper bound", () => {
  const code = { system: "urn:clinic:example", code: "target-17" };
  const parsed = parseSig("Instill 1 drop in clinicarm for up to three doses", {
    siteCodeMap: { clinicarm: { text: "clinicarm", coding: code } }
  });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.method?.text).toBe("Instill");
    expect(member.target?.coding).toContainEqual(expect.objectContaining(code));
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
    expect(member.schedule?.recurrence?.count).toBeUndefined();
    expect(member.schedule?.recurrence?.countMax).toBe(3);
  }
});

it.each([
  ["Take 1 tablet OD for 1-3 doses as needed for pain", "tab", true],
  ["Instill 1 drop in clinicarm for 1-3 doses as needed for pain", "drop", false]
] as const)("keeps the selected medication and indication alongside an uncoded range: %s", (source, unit, daily) => {
  const code = { system: "urn:clinic:example", code: "target-17" };
  const parsed = parseSig(source, { siteCodeMap: { clinicarm: { text: "clinicarm", coding: code } } });
  expect(parsed.meta.leftoverText).toBe("for 1-3 doses");
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0], schedule = row.schedule?.recurrence;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
    expect(row.asNeeded).toBe(true);
    expect(schedule?.count).toBeUndefined();
    expect(schedule?.countMax).toBeUndefined();
    if (daily) {
      expect(row.target).toBeUndefined();
      expect(schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    } else {
      expect(row.target?.coding).toContainEqual(expect.objectContaining(code));
      expect(schedule?.frequency).toBeUndefined();
    }
  }
});
