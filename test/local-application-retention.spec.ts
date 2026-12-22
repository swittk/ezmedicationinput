import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "21:00", MORN: "08:00" }, limit: 4,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day };

function dosageViews(text: string) {
  const p = parseSig(text);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

const topical = "Apply 1 g to web spaces before sleep, leave overnight, then wash thoroughly in the morning.";
it.each([
  [topical, "interdigital spaces"],
  ["ทายา 1 กรัมที่หัวเข่าซ้ายก่อนนอน, ทิ้งไว้ข้ามคืน แล้วล้างให้ทั่วในตอนเช้า", "หัวเข่าซ้าย"]
])("retains measured application and its undosed cleanup: %s", (text, target) => {
  for (const dosage of dosageViews(text)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    const [row] = rows.filter(s => s.amounts?.length);
    expect(row?.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(row?.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(row?.target?.text).toBe(target);
    const graph = row?.syntax?.instructionGraph;
    expect(graph?.actions.find(a => a.predicate.lemma === "leave")?.args).toMatchObject([
      { role: "duration", conceptId: "overnight" }
    ]);
    expect(graph?.actions.find(a => a.predicate.lemma === "wash")?.args).toMatchObject([
      { role: "manner", conceptId: "thoroughly" }, { role: "time", conceptId: "morning" }
    ]);
    expect(nextDueDosesDetailed(dosage, query).map(d => [d.time.slice(11, 16), d.administration.amounts?.[0].quantity.value]))
      .toEqual([["21:00", 1], ["21:00", 1], ["21:00", 1], ["21:00", 1]]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(2);
  }
});

it("retains a separately authored medication clock after complete topical aftercare", () => {
  for (const dosage of dosageViews(topical + " Take 2 capsules at 22:00.")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    const cap = rows.find(s => s.schedule?.recurrence?.clocks?.includes("22:00:00"));
    expect(cap?.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
    expect(cap?.syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
    expect(nextDueDosesDetailed(dosage, query).map(d => [d.time.slice(11, 16), d.administration.amounts?.[0].quantity.value]))
      .toEqual([["21:00", 1], ["22:00", 2], ["21:00", 1], ["22:00", 2]]);
  }
});

it("does not convert a signed cleanup into a morning dose", () => {
  for (const dosage of dosageViews("Apply 1 g to web spaces before sleep, leave overnight, then do not wash in the morning.")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.flatMap(s => s.syntax?.instructionGraph?.actions ?? []).find(a => a.predicate.lemma === "wash"))
      .toMatchObject({ polarity: "negate" });
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(["21:00", "21:00", "21:00", "21:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(2);
  }
});

it("keeps an independently measured morning rinse out of the aftercare projection", () => {
  for (const dosage of dosageViews("Apply 1 g to web spaces before sleep, leave overnight, then rinse 5 mL in the morning.")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    const rinse = rows.find(s => s.schedule?.recurrence?.anchors?.includes("MORN"));
    expect(rinse?.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(nextDueDosesDetailed(dosage, query).map(d => [d.time.slice(11, 16), d.administration.amounts?.[0].quantity.value]))
      .toEqual([["08:00", 5], ["21:00", 1], ["08:00", 5], ["21:00", 1]]);
  }
});
