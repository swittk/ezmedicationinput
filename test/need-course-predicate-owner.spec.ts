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

const prohibition = lead + "do not take more than 2 tablets daily if needed for 3 days";
it.each([" or wash hands", " then take 1 tablet daily"])("keeps a prohibition off the dose schedule before %s", tail => {
  for (const dosage of views(prohibition + tail)) {
    const stages = importCanonicalCourse(dosage).stages;
    const first = stages[0].administrations[0];
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.asNeeded).toBeFalsy();
    for (const stage of stages) for (const row of stage.administrations)
      expect(row.amounts?.[0].quantity?.value).toBe(1);
    const action = first.syntax?.instructionGraph?.actions[0];
    expect(action?.polarity).toBe("negate");
    expect(action?.args[0].quantity).toMatchObject({ value: 2, comparator: ">", unit: "tab" });
    const due = nextDueDoses(dosage, query);
    expect(due[0]).toBe(immediate);
    if (tail.includes("wash")) expect(due).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(tail.includes("wash") ? 1 : 5);
  }
});

it.each(["every 6 hours at bedtime", "daily"])("preserves the immediate dose before a prospective course %s", timing => {
  const source = lead + "repeat 2 tablets " + timing + " if needed for the next 3 days";
  for (const dosage of views(source)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("3 days");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["needed for 3 days", "needed 3 days"])("keeps the complete selected reason on Repeat for %s", text => {
  const resolution = { text, coding: { system: "urn:clinic", code: "exact" },
    i18n: { en: "Clinic condition", th: "อาการคลินิก" } };
  const source = lead + "repeat 2 tablets daily at bedtime if " + text;
  const providers: ParseOptions[] = [
    { prnReasonMap: { [text]: resolution } },
    { prnReasonSelections: { text, resolution } }
  ];
  for (const options of providers) for (const dosage of views(source, options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const graph = row.syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ text });
    expect(graph?.actions[0].args.some(a => a.role === "duration")).toBe(false);
    expect(row.asNeeded).toBeFalsy();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  [prohibition + " then take 1 tablet daily", 1],
  [prohibition + " then take 2 tablets daily", 2],
  [lead + "do not take 2 tablets daily if needed for 3 days then take 1 tablet at 9 am", 1],
  ["กิน 1 เม็ดทันที ห้ามกินเกิน 2 เม็ดทุกวันเมื่อจำเป็น 3 วัน แล้วกิน 1 เม็ดทุกวัน", 1]
] as const)("keeps the measured prohibition's indication and bounds before the explicit successor in %s", (source, amount) => {
  for (const dosage of views(source)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(2);
    const [first, second] = stages.map(s => s.administrations[0]);
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.asNeeded).toBeFalsy();
    expect(first.syntax?.instructionGraph?.actions[0].polarity).toBe("negate");
    expect(second.amounts?.[0].quantity?.value).toBe(amount);
    expect(second.asNeeded).toBeFalsy();
    expect(nextDueDoses(dosage, query)[4]).toBe("2027-01-04T09:00:00+00:00");
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({
      totalUnits: 1 + 4 * amount, quantityKind: "scheduled"
    });
  }
});

it.each([
  [prohibition + " then take 1 tablet daily if pain", 1],
  [prohibition + " then take 2 tablets daily if dizzy", 2],
  [lead + "do not take 2 tablets daily if needed for 3 days then take 1 tablet daily if needed", 1],
  ["รับประทาน 1 เม็ดทันที, ห้ามรับประทานเกิน 2 เม็ด วันละครั้ง เมื่อจำเป็น นาน 3 วัน แล้วรับประทาน 1 เม็ดทุกวัน ถ้าปวด", 1]
] as const)("keeps separate guards on the prohibition and the later measured dose in %s", (source, amount) => {
  for (const dosage of views(source)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const [first, next] = stages.map(stage => stage.administrations[0]);
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.asNeeded).toBeFalsy();
    expect(first.syntax?.instructionGraph?.actions[0].polarity).toBe("negate");
    expect(next.amounts?.[0].quantity?.value).toBe(amount);
    expect(next.asNeeded).toBe(true);
    expect(next.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({
      totalUnits: 1 + 4 * amount, quantityKind: "maximum"
    });
  }
});

it("selects only the later indication for the clinic PRN lookup", () => {
  const source = prohibition + " then take 1 tablet daily if pain";
  const clinic = (text: string) => ({ text, coding: { system: "urn:clinic", code: text } });
  for (const dosage of views(source, { prnReasonMap: { pain: clinic("pain"), needed: clinic("needed") } })) {
    const [first, next] = importCanonicalCourse(dosage).stages.map(stage => stage.administrations[0]);
    const graph = first.syntax?.instructionGraph;
    expect(graph?.actions[0].args[0].quantity).toMatchObject({ comparator: ">", value: 2 });
    expect(graph?.relations?.find(link => link.kind === "if")?.condition).toMatchObject({ text: "needed for 3 days" });
    expect(next.syntax?.prn?.reason?.coding).toMatchObject(clinic("pain").coding);
    expect(next.syntax?.prn?.reasons?.map(reason => reason.coding?.code)).toEqual(["pain"]);
  }
});

it.each(["canonical", "range"] as const)("retains the complete Repeat condition selected by %s", selector => {
  for (const text of ["needed for 3 days", "needed 3 days"]) {
    const source = lead + "repeat 2 tablets daily at bedtime if " + text;
    const resolution = { text, coding: { system: "urn:clinic", code: "exact" } };
    const selection = selector === "canonical" ? { canonical: text, resolution } :
      { range: { start: source.lastIndexOf(text), end: source.length }, resolution };
    for (const dosage of views(source, { prnReasonSelections: selection })) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(1);
      const row = rows[0], graph = row.syntax?.instructionGraph;
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(row.asNeeded).toBeFalsy();
      expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ text });
      expect(graph?.actions[0].args.some(a => a.role === "duration")).toBe(false);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it.each(["head", "other range"] as const)("keeps the Repeat course separate from a selection of %s", selector => {
  const source = lead + "repeat 2 tablets daily at bedtime if needed for 3 days";
  const resolution = { text: "needed", coding: { system: "urn:clinic", code: "head" } };
  const selection = selector === "head" ? { text: "needed", resolution } :
    { range: { start: 0, end: 4 }, resolution };
  for (const dosage of views(source, { prnReasonSelections: selection })) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const graph = row.syntax?.instructionGraph;
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ text: "needed" });
    expect(graph?.actions[0].args.filter(a => a.role === "duration")).toMatchObject([
      { relation: "for", quantity: { value: 3, unit: "d" } }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
