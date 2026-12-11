import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { parseClauseSign } from "../src/parser";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 7,
  durationUnit: FhirPeriodUnit.Day, eventClock: { HS: "22:00", MORN: "08:00" }, limit: 16 };

function forms(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Hold 1 tablet on Monday.", "1 tablet", "Monday"],
  ["Skip 2 tablets on Monday.", "2 tablets", "Monday"],
  ["Hold 1 tablet at 08:00.", "1 tablet", "08:00"],
  ["Withhold 5 mg at 08:00.", "5 mg", "08:00"],
  ["งดยา 1 เม็ด เวลา 08:00.", "1 เม็ด", "08:00"],
  ["Hold the bedtime dose on Monday and Wednesday.", "the bedtime dose", "Monday and Wednesday"],
  ["งดยามื้อก่อนนอนวันจันทร์และวันพุธ.", "มื้อก่อนนอน", "วันจันทร์และวันพุธ"],
  ["Hold the dose on Monday or Wednesday.", "the dose", "Monday or Wednesday"],
  ["Hold dose on Monday and zorbix.", "dose", "Monday and zorbix"]
])("closes only the selected withholding instruction in %s", (source, object, time) => {
  const sign = parseClauseSign(source)!;
  expect(sign.span.start).toBe(0);
  expect(sign.tokens[sign.tokens.length - 1].sourceEnd).toBe(source.length);
  expect(sign.synsem.head.dose).toBeUndefined();
  if (time === "Monday or Wednesday") {
    // The selected Action retains the authored choice. Neither alternative
    // can authorize a concrete exclusion by itself.
    expect(sign.synsem.valence.instructionActions?.[0].predicate.semanticClass).toBe("withhold-administration");
    expect(sign.synsem.valence.instructionWithholding).toBeUndefined();
    expect(sign.synsem.cont.clinicalAdjunct?.conditionTarget).toBeUndefined();
  } else {
    expect(sign.synsem.valence.instructionWithholding?.[0].frame.predicate.semanticClass)
      .toBe("withhold-administration");
  }
  for (const input of forms(source)) {
    const before = JSON.stringify(input);
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts ?? []).toEqual([]);
    expect(member.syntax?.instructionGraph?.actions).toMatchObject([{
      args: [{ role: "object", text: object }, { role: "time", text: time }]
    }]);
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  ["Hold the bedtime dose on Monday and Wednesday.", "th", "งดการให้ยามื้อก่อนนอนเมื่อวันจันทร์ และ วันพุธ."],
  ["งดยามื้อก่อนนอนวันจันทร์และวันพุธ.", "en", "Withhold the bedtime dose on Monday and Wednesday."]
])("owns the terminal source without leaving untranslated punctuation in %s", (source, locale, label) => {
  for (const input of forms(source)) {
    expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(label);
    expect(hasUntranslatedText(input, locale)).toBe(false);
  }
});

it("still prescribes a positive weekly amount and applies a later restriction to its own time", () => {
  for (const input of forms("Take 1 tablet on Monday.")) {
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(1);
  }
  const s = "Take 1 tablet in the morning and at bedtime. Hold the bedtime dose on Monday and Wednesday.";
  for (const input of forms(s)) {
    const times = nextDueDoses(input, query);
    expect(times.slice(0, 3)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00",
      "2027-01-05T22:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(12);
  }
});
