import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

it.each([
  ["repeat 2 tablets if needed every 6 hours before meals", "meals", "needed"],
  ["repeat 2 tablets if dizzy every 6 hours before exercise", "exercise", "dizzy"],
  ["repeat 2 tablets if vomiting every 6 hours before meals", "meals", "vomiting"],
  ["repeat 2 tablets if needed every 6 hours after breakfast", "breakfast", "needed"],
  ["repeat the dose if needed every 6 hours before exercise", "exercise", "needed"],
  ["repeat 2 tablets if needed every 4 to 6 hours before meals", "meals", "needed"],
  ["repeat 2 tablets if needed every 6 hours 30 minutes before breakfast", "30 minutes before breakfast", "needed"]
])("keeps the recurrence and the offset distinct on %s", (tail, event, predicate) => {
  for (const dosage of views(lead + tail)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.offset).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { text: predicate }
    });
    const args = graph?.actions[0].args;
    const range = tail.includes("4 to 6");
    expect(args?.[1]).toMatchObject({ role: "time", text: range ? "every 4 to 6 hours" : "every 6 hours" });
    expect(args?.[2]).toMatchObject({ role: event === "exercise" ? "activity" : "time", text: event });
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain(range ? "every 4-6 hours" : "every 6 hours");
    if (event.startsWith("30")) expect(label).toContain(event);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["ก่อนอาหาร", "หลังอาหาร", "ก่อนออกกำลังกาย"])
("keeps the Thai measured cadence on Repeat before %s", event => {
  const source = "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ถ้าจำเป็น ทุก 6 ชั่วโมง " + event;
  for (const dosage of views(source)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions[0].args[1]).toMatchObject({ role: "time", text: "ทุก 6 ชั่วโมง" });
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ conceptId: "needed" });
    const label = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    for (const phrase of [event, "ทุก 6 ชั่วโมง", "ถ้าจำเป็น"]) expect(label.split(phrase)).toHaveLength(2);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("does not supply tablets for an indicated blood test", () => {
  for (const dosage of views(lead + "repeat 2 blood tests if needed every 6 hours before exercise")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object" }, { role: "time", text: "every 6 hours" }, { role: "activity", text: "exercise" }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it("keeps an independent offset on the measured administration", () => {
  for (const dosage of views("Take 1 tablet every 6 hours 30 minutes before meals")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", anchors: ["AC"], offset: 30 });
  }
});
