import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const first = (input: string) => parseSig(input).items[0];

describe("Thai stated course length", () => {
  it.each([
    "กิน 1 เม็ด จนครบ 7 วัน",
    "กินครั้งละ 1 เม็ด จนครบ 7 วัน",
    "กินครั้งละ 1 เม็ด นาน 7 วัน",
    "รับประทานครั้งละ 1 เม็ด เป็นเวลา 7 วัน",
    "ฉีดครั้งละ 1 ยูนิต นาน 7 วัน"
  ])("keeps the dose and the course: %s", input => {
    const parsed = parseSig(input);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0]?.quantity?.value).toBe(1);
      expect(projectCanonicalCourse(course).fhir[0].timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
    }
  });

  it("keeps the cadence beside the completed course", () => {
    const { fhir, meta } = first("กินครั้งละ 1 เม็ด วันละ 3 ครั้ง หลังอาหาร จนครบ 5 วัน");
    expect(fhir.timing?.repeat).toMatchObject({ frequency: 3, boundsDuration: { value: 5, code: "d" } });
    expect(meta.leftoverText).toBeUndefined();
  });

  it.each(["กิน 1 เม็ด จนครบคอร์ส", "กิน 1 เม็ด จนครบ 14 เม็ด"])(
    "does not invent a period: %s", input => {
      const { fhir } = first(input);
      expect(fhir.timing?.repeat?.boundsDuration).toBeUndefined();
      expect(fhir.text).toContain("ครบ");
    });
});


it("keeps a course bound beside bedtime and food", () => {
  const parsed = parseSig("Take 1 tablet at bedtime with food for 7 days");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(projectCanonicalCourse(course).fhir[0].timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
    expect(rows[0].schedule?.recurrence?.anchors).toContain("HS");
  }
});
