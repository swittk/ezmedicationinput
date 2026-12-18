import { expect, test } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
test.each([
  { text: "Take 1 tablet 30 minutes before breakfast, lunch and dinner.", anchors: ["ACM", "ACD", "ACV"], offset: 30, duration: undefined },
  { text: "รับประทาน 1 เม็ด หลังอาหาร เช้า-เย็น x7d", anchors: ["PCM", "PCV"], offset: undefined, duration: 7 },
])("retains every Event for one selected dose: $text", ({text, anchors, offset, duration}) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(anchors);
    expect(rows[0].schedule?.recurrence?.offset ?? undefined).toBe(offset);
    expect(rows[0].schedule?.recurrence?.courseLength?.value).toBe(duration);
  }
});
