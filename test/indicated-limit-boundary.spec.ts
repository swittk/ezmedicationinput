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

it.each([false, true])("keeps every occurrence limit local across independent commands (postfix first: %s)", reverse => {
  const own = reverse ? "Up to 3 doses every 4 hours, if clinic shimmer" : "If clinic shimmer, up to 3 doses every 4 hours";
  const other = reverse ? "If fever, up to 4 doses every 8 hours" : "Up to 4 doses every 8 hours, if fever";
  const parsed = parseSig(own + "; " + other, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    for (let i = 0; i < rows.length; i++) {
      expect(rows[i].amounts?.length ?? 0).toBe(0);
      expect(rows[i].schedule?.recurrence).toMatchObject({ countMax: 3 + i, period: i ? 8 : 4, periodUnit: "h" });
      expect(rows[i].syntax?.prn?.reason?.coding?.code).toBe(i ? "386661006" : "shimmer");
    }
  }
});

it("does not lend the preceding tablet's Method to an independent occurrence ceiling", () => {
  const parsed = parseSig("Take 1 tablet daily; Up to 4 doses every 8 hours, if clinic shimmer", options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].asNeeded).not.toBe(true);
    expect(rows[1].amounts?.length ?? 0).toBe(0);
    expect(rows[1].schedule?.recurrence).toMatchObject({ countMax: 4, period: 8, periodUnit: "h" });
    expect(rows[1].syntax?.prn?.reason?.coding).toMatchObject(coding);
  }
});

it("retains each locally bound indication and its own allowance through repeated independent scopes", () => {
  const commands: string[] = [];
  for (let i = 0; i < 8; i++) {
    const limit = "up to " + (3 + i) + " doses every " + (i % 2 ? 8 : 4) + " hours";
    commands.push(i % 2 ? limit + ", if fever" : "If clinic shimmer, " + limit);
  }
  const parsed = parseSig(commands.join("; "), options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(commands.length);
    for (let i = 0; i < rows.length; i++) {
      expect(rows[i].amounts?.length ?? 0).toBe(0);
      expect(rows[i].asNeeded).toBe(true);
      expect(rows[i].syntax?.prn?.reason?.coding?.code).toBe(i % 2 ? "386661006" : "shimmer");
      expect(rows[i].schedule?.recurrence).toMatchObject({ countMax: 3 + i, period: i % 2 ? 8 : 4, periodUnit: "h" });
    }
  }
});
