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

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: false };

const en = lead + "repeat 2 tablets daily if needed";
const th = "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละครั้ง ก่อนนอน ถ้าจำเป็น";
const custom = lead + "retake 2 tablets daily at bedtime if needed";
const next = " then take 1 tablet daily";

it.each([en + next, en + ";" + next, custom + next, custom + ";" + next,
  th + " จากนั้นกิน 1 เม็ด วันละครั้ง", th + " แล้วกิน 1 เม็ด วันละครั้ง"])
("closes the daily indication before the ordered successor in %s", source => {
  for (const dosage of views(source, source.startsWith(custom) ? { instructionActionMap: { retake } } : undefined)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const first = stages[0].administrations[0], last = stages[1].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const graph = first.syntax?.instructionGraph;
    expect(graph?.actions[0].args.find(a => a.role === "time")?.coding?.code).toBe("QD");
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(last.asNeeded).toBeFalsy();
    expect(last.schedule?.recurrence?.frequency).toBe(1);
    expect(last.schedule?.recurrence?.anchors).toBeUndefined();
    for (const style of ["short", "long"] as const) {
      const label = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      expect(label.split("if needed")).toHaveLength(2);
      expect(label.indexOf("once daily")).toBeGreaterThan(0);
      expect(label.indexOf("once daily")).toBeLessThan(label.indexOf("if needed"));
      expect(formatSig(dosage, style, { locale: "th", realizationMode: "normalized" }).split("ถ้าจำเป็น")).toHaveLength(2);
    }
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([en, th])("does not defer the initial dose without a dependent phase in %s", source => {
  for (const dosage of views(source)) {
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([custom + next, custom + ";" + next])("preserves independent Repeat valence in %s", source => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([2, 1]);
    expect(stages[0].administrations[1].asNeeded).toBe(true);
    expect(stages[1].administrations[0].asNeeded).toBeFalsy();
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});

it("does not use the immediate tablet to close a recurring procedure", () => {
  const procedure = lead + "repeat 2 blood tests daily at bedtime if needed";
  for (const dosage of views(procedure)) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  for (const dosage of views(procedure + next)) {
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([". If needed,", "; if needed"])("keeps a new sentence's indication on its own administration after %s", boundary => {
  const source = lead + "repeat 2 tablets daily" + boundary + " then take 1 tablet every morning";
  for (const dosage of views(source)) {
    const { stages } = importCanonicalCourse(dosage);
    const first = stages[0].administrations[0];
    const tail = stages[stages.length - 1].administrations;
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.asNeeded).toBeFalsy();
    expect(tail[tail.length - 1].asNeeded).toBe(true);
  }
});
