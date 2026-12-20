import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const inspect: ParseOptions = { instructionActionMap: { inspect: {
  code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
  realizer: "object-duration", argumentParser: "object-duration"
} } };

it.each([
  ["Check blood pressure daily at 08:00, take 2 tablets as needed", undefined, "blood pressure", "daily"],
  ["Check blood pressure at 08:00 every day, take 2 tablets as needed", undefined, "blood pressure", "every day"],
  ["Check blood pressure at 08:00 every day; take 2 tablets as needed", undefined, "blood pressure", "every day"],
  ["Inspect temperature at 08:00 once daily, take 2 tablets as needed", inspect, "temperature", "once daily"],
  ["ตรวจความดันโลหิต เวลา 08:00 วันละครั้ง, กิน 2 เม็ด เมื่อจำเป็น", undefined, "ความดันโลหิต", "วันละครั้ง"],
  ["ตรวจความดันโลหิต วันละครั้ง เวลา 08:00, กิน 2 เม็ด เมื่อจำเป็น", undefined, "ความดันโลหิต", "วันละครั้ง"]
] as const)("leaves both selected times on the procedure in %s", (text, options, target, cadence) => {
  const result = parseSig(text, options);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const course = importCanonicalCourse(structuredClone(wire));
    const rows = course.stages.flatMap(stage => stage.administrations);
    const measured = rows.filter(row => row.amounts?.length);
    expect(measured).toHaveLength(1);
    expect(measured[0].amounts![0].quantity?.value).toBe(2);
    expect(measured[0].asNeeded).toBe(true);
    expect(measured[0].schedule?.recurrence).toBeUndefined();
    const frames = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(frames).toContainEqual(expect.objectContaining({ args: expect.arrayContaining([
      expect.objectContaining({ role: "object", text: target }), expect.objectContaining({ role: "time", text: cadence }),
      expect.objectContaining({ role: "time", text: "08:00" })
    ]) }));
    expect(nextDueDoses(course, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" })).toEqual([]);
  }
});

it("keeps the measured evening clock independent of the following procedure's morning clock", () => {
  const result = parseSig("Take 2 tablets at 21:00, check blood pressure at 08:00 every day");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const course = importCanonicalCourse(structuredClone(wire));
    const rows = course.stages.flatMap(stage => stage.administrations);
    const measured = rows.filter(row => row.amounts?.length);
    expect(measured).toHaveLength(1);
    expect(measured[0].amounts![0].quantity?.value).toBe(2);
    expect(measured[0].schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])).toContainEqual(
      expect.objectContaining({ args: expect.arrayContaining([
        expect.objectContaining({ role: "object", text: "blood pressure" }),
        expect.objectContaining({ role: "time", text: "every day" }), expect.objectContaining({ role: "time", text: "08:00" })
      ]) }));
  }
});
