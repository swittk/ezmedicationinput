import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true };
const provider = { instructionActionMap: { retake: { ...retake, definesDose: false } } };
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(initial);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

const immediate = "2027-01-01T00:00:00+00:00";

it.each([
  ["repeat 2 blood tests daily if needed at bedtime", "bedtime", "needed"],
  ["repeat 2 blood tests if needed daily at bedtime", "bedtime", "needed"],
  ["repeat 2 blood tests every 6 hours if needed before meals", "meals", "needed"],
  ["repeat 2 blood tests daily if needed at 08:00", "08:00", "needed"],
  ["repeat 2 blood tests if pain persists daily at bedtime", "bedtime", "pain"],
  ["repeat 2 blood tests daily at bedtime if needed", "bedtime", "needed"]
])("keeps the condition on the occurrence that acquired the Event in %s", (tail, point, reason) => {
  for (const dosage of views("Take 1 tablet now, " + tail)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions[0].args).toMatchObject([
      { role: "object" }, { role: "time" }, { role: "time", text: point }
    ]);
    const guard = graph?.relations?.find(r => r.kind === "if");
    expect(guard?.toActionIndex).toBe(0);
    expect(guard?.condition).toMatchObject(reason === "needed" ? { conceptId: "needed" } :
      { coding: { code: "22253000" }, aspect: "persists" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each(["daily at bedtime PRN", "daily PRN at bedtime", "at bedtime daily PRN", "PRN daily at bedtime"])
("gives the selected PRN and Event a single owner for %s", tail => {
  for (const dosage of views("Take 1 tablet now, repeat 2 blood tests " + tail)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    const args = row.syntax?.instructionGraph?.actions[0].args;
    expect(args).toContainEqual(expect.objectContaining({ role: "manner", text: "PRN" }));
    const wording = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(wording).toContain("repeat 2 blood tests as needed once daily at bedtime");
    expect(wording.match(/bedtime/giu)).toHaveLength(1);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});

it.each(["วันละครั้ง ถ้าจำเป็น ก่อนนอน", "ถ้าจำเป็น วันละครั้ง ก่อนนอน", "วันละครั้ง ถ้าจำเป็น เวลา 08:00"])
("retains the Thai predicate through the point restriction in %s", tail => {
  for (const dosage of views("กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ " + tail)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("ถ้าจำเป็น");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});

it.each(["repeat 2 tablets", "retake 2 tablets", "repeat the dose", "repeat 2 tablets of Koryl"])
("selects a course on the guarded action in %s", head => {
  for (const dosage of views("Take 1 tablet now, " + head + " daily if needed at bedtime for 3 days", provider)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions[0].args).toMatchObject([
      {}, { role: "time", text: "daily" }, { role: "time", text: "bedtime" },
      { role: "duration", quantity: { value: 3, unit: "d" } }
    ]);
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ conceptId: "needed" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps independent provider timing and indication together", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views("Take 1 tablet now, retake 2 tablets daily if needed at bedtime", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 9, quantityKind: "maximum" });
  }
});

it("keeps the modal interval and its meal complement together", () => {
  for (const dosage of views("Take 1 tablet now, may repeat as needed every 6 hours with food")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.unresolvedFollowUpDose).toBe(true);
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("May repeat as needed every 6 hours with food");
    expect(label.match(/with food/gi)).toHaveLength(1);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});

it.each([
  ["every 6 hours at bedtime if needed", "every 6 hours", "bedtime"],
  ["every 6 hours if needed at bedtime", "every 6 hours", "bedtime"],
  ["at bedtime every 6 hours if needed", "every 6 hours", "bedtime"],
  ["daily before meals if needed", "daily", "meals"],
  ["daily with food if needed", "daily", "food"],
  ["every 6 hours before exercise if needed", "every 6 hours", "exercise"],
  ["every 6 hours at 08:00 if needed", "every 6 hours", "08:00"],
  ["at 08:00 daily if needed", "daily", "08:00"],
  ["every 6 hours at bedtime for 3 days if needed", "every 6 hours", "bedtime", "3"],
  ["every 6 hours for 3 days at bedtime if needed", "every 6 hours", "bedtime", "3"]
])("keeps both Times with the guarded measured Repeat in %s", (tail, cadence, point, days?: string) => {
  for (const dosage of views("Take 1 tablet now, repeat 2 tablets " + tail)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    const graph = row.syntax?.instructionGraph, args = graph?.actions[0].args;
    expect(args?.[0]).toMatchObject({ role: "amount", quantity: { value: 2 } });
    expect(args?.[1]).toMatchObject({ role: "time", text: cadence });
    expect(args?.[2]).toMatchObject({ role: point === "exercise" ? "activity" : "time", text: point });
    if (days) expect(args?.[3]).toMatchObject({ role: "duration", quantity: { value: Number(days), unit: "d" } });
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain(cadence === "daily" ? "once daily" : cadence);
    expect(label).not.toContain("on Q");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["ทุก 6 ชั่วโมง ก่อนนอน", "ก่อนนอน ทุก 6 ชั่วโมง", "วันละครั้ง เวลา 08:00"])
("keeps both Times on Thai conditional Repeat in %s", tail => {
  for (const dosage of views("กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด " + tail + " ถ้าจำเป็น")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions[0].args).toMatchObject([{ role: "amount" }, { role: "time" }, { role: "time" }]);
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
