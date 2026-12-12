import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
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

const daily = "Take 2 tablets daily";
const morning = "take 1 tablet every morning";
const repeat = lead + "repeat 2 tablets daily";
const defined = { instructionActionMap: { retake: { ...retake, definesDose: true } } };

it.each([
  ["Take 1 tablet daily. As needed, then " + morning, [1, 1], 8],
  ["Take 1 tablet daily. PRN then " + morning, [1, 1], 8],
  [daily + ". As needed, then " + morning, [2, 1], 12],
  [daily + ". PRN then " + morning, [2, 1], 12],
  [daily + ". PRN for pain, then " + morning, [2, 1], 12],
  [repeat + ". As needed, then " + morning, [1, 2, 1], 13],
  [repeat + ". PRN then " + morning, [1, 2, 1], 13],
  [lead + "retake 2 tablets daily. As needed, then " + morning, [1, 2, 1], 13],
  ["กิน 2 เม็ด วันละครั้ง. PRN แล้วกิน 1 เม็ด ทุกเช้า", [2, 1], 12],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละครั้ง. PRN แล้วกิน 1 เม็ด ทุกเช้า", [1, 2, 1], 13]
] as const)("keeps every earlier administration when the new sentence opens with PRN in %s", (source, amounts, total) => {
  for (const dosage of views(source, source.includes("retake") ? defined : undefined)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual(amounts);
    const scheduled = rows[rows.length - 2], indicated = rows[rows.length - 1];
    expect(rows[0].asNeeded).toBeFalsy();
    expect(scheduled.asNeeded).toBeFalsy();
    expect(scheduled.schedule?.recurrence?.frequency).toBe(1);
    expect(indicated.asNeeded).toBe(true);
    expect(indicated.schedule?.recurrence?.anchors).toEqual(["MORN"]);
    const times = nextDueDosesDetailed(dosage, query);
    const start = rows.length === 3 ? 1 : 0;
    if (start) expect(times[0]).toMatchObject({ time: "2027-01-01T00:00:00+00:00", asNeeded: false });
    expect(times[start]).toMatchObject({ time: "2027-01-01T08:00:00+00:00", asNeeded: true });
    expect(times[start + 1]).toMatchObject({ time: "2027-01-01T09:00:00+00:00", asNeeded: false });
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.match(/as needed/giu)).toHaveLength(1);
    if (source.includes("pain")) expect(en).toContain("as needed for pain");
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(th.match(/เมื่อจำเป็น|เมื่อปวด/gu)).toHaveLength(1);
  }
});

it("keeps a postfix PRN before an ordinary sequence on the earlier dose", () => {
  for (const dosage of views(daily + " PRN then " + morning)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    expect(stages[0].administrations[0].asNeeded).toBe(true);
    expect(stages[1].administrations[0].asNeeded).toBeFalsy();
  }
});
