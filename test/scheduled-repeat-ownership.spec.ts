import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { source: "Take 1 tablet now then repeat 2 tablets every 6 hours", interval: true },
  { source: "1 tablet now then repeat 2 tablets every 6 hours", interval: true },
  { source: "กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดทุก 6 ชั่วโมง", interval: true },
  { source: "Take 1 tablet now then repeat 2 tablets daily for 3 days", course: true },
  { source: "กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดวันละครั้ง 3 วัน", course: true },
  { source: "Take 1 tablet now then repeat 2 tablets if needed at bedtime", prn: true },
  { source: "Take 1 tablet now, repeat 2 tablets if needed at bedtime", prn: true },
  { source: "กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดถ้าจำเป็นก่อนนอน", prn: true }
])("expresses the scheduled follow-up once in $source", ({ source, interval, course, prn }) => {
  for (const [index, input] of views(source).entries()) {
    const stages = importCanonicalCourse(input).stages;
    const amounts = [];
    for (const stage of stages) for (const row of stage.administrations) amounts.push(row.amounts?.[0].quantity?.value);
    expect(amounts).toEqual([1, 2]);
    const rows = stages[stages.length - 1].administrations, follow = rows[rows.length - 1];
    expect(follow.syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
    expect(!!follow.asNeeded).toBe(!!prn);
    if (course) expect(follow.schedule?.recurrence?.courseLength).toMatchObject(index === 0
      ? { value: 3, unit: "d" }
      : { value: 3, unit: "days", code: "d", system: "http://unitsofmeasure.org" });
    if (interval) expect(nextDueDosesDetailed(input, query).map(hit => hit.time.slice(11, 16)))
      .toEqual(["00:00", "06:00", "12:00", "18:00"]);
    if (prn) expect(nextDueDosesDetailed(input, { ...query, limit: 2 }).map(hit => [hit.time.slice(11, 16), hit.asNeeded]))
      .toEqual([["00:00", false], ["22:00", true]]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({
      totalUnits: interval ? 7 : 3, quantityKind: prn ? "maximum" : "scheduled"
    });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split("2 tablets")).toHaveLength(2);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split("2 เม็ด")).toHaveLength(2);
  }
});

it("keeps a registered object that occupies the same text as a measure", () => {
  const options = { instructionConceptMap: {
    "2 tablets": { code: "whole", role: AdviceArgumentRole.Object, display: "whole" }
  } };
  for (const input of views("Take 1 tablet now then repeat 2 tablets daily for 3 days", options)) {
    const row = importCanonicalCourse(input).stages[1].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args[0].coding?.code).toBe("whole");
  }
});

it("keeps an object-only provider's selected action", () => {
  const options = { instructionActionMap: { retake: { code: "retry", display: "Retake", semanticClass: "repeat",
    procedural: true, realizer: "relation-duration" as const, acceptsAmount: false } } };
  for (const input of views("Take 1 tablet now then retake 2 tablets daily for 3 days", options)) {
    const row = importCanonicalCourse(input).stages[1].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("retry");
  }
});
