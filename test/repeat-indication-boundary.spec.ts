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

const repeat = lead + "repeat 2 blood tests ";
const retest = lead + "retake 2 tablets ";
const then = " then take 1 tablet every morning";
const pending = expect.objectContaining({ code: "timing-required" });

it.each([
  repeat + "daily as needed" + then, retest + "daily as needed" + then,
  repeat + "daily PRN for pain" + then, retest + "daily PRN for pain" + then,
  repeat + "daily at bedtime PRN" + then, retest + "daily at bedtime as needed" + then,
  repeat + "daily as needed;" + then, repeat + "daily as needed," + then,
  repeat + "daily as needed then take 1 tablet", repeat + "daily at 08:00 PRN then take 1 tablet at 20:00",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ วันละครั้ง PRN แล้วกิน 1 เม็ด ทุกเช้า"
])("keeps the local indication before the next measured head in %s", source => {
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const first = stages[0].administrations[0], next = stages[1].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const action = first.syntax?.instructionGraph?.actions[0];
    const manner = action?.args.find(arg => arg.role === "manner");
    expect(manner?.text).toBe(source.includes("for pain") ? "PRN for pain" : source.includes("PRN") ? "PRN" : "as needed");
    expect(next.asNeeded).toBeFalsy();
    expect(next.amounts?.[0].quantity?.value).toBe(1);
    expect(() => nextDueDoses(dosage, query)).toThrowError(pending);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
    if (source.charCodeAt(0) > 127)
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("2 รายการเมื่อจำเป็นวันละครั้ง");
  }
});

it.each(["and", "or"])("keeps the procedure indication on its own side of %s", connector => {
  const source = repeat + "daily as needed " + connector + " take 1 tablet every morning";
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].syntax?.instructionGraph?.actions[0].args).toContainEqual(
      expect.objectContaining({ role: "manner", text: "as needed" }));
    expect(rows[1].asNeeded).toBeFalsy();
    if (connector === "or") {
      const choice = expect.objectContaining({ code: "alternative-choice-required" });
      expect(() => nextDueDoses(dosage, query)).toThrowError(choice);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(choice);
    } else {
      expect(nextDueDoses(dosage, query)[0]).toBe(immediate);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(5);
    }
  }
});

it.each(["daily then take 1 tablet as needed every morning", "daily then take 1 tablet every morning as needed",
  "daily. As needed, then take 1 tablet every morning"])("preserves the next dose's own indication after %s", suffix => {
  for (const dosage of views(repeat + suffix)) {
    const { stages } = importCanonicalCourse(dosage);
    const final = stages[stages.length - 1].administrations;
    expect(stages[0].administrations[0].asNeeded).toBeFalsy();
    expect(final[final.length - 1].asNeeded).toBe(true);
  }
});
