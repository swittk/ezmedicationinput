import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  expect(result.meta.leftoverText).toBeUndefined();
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

function administrations(source: string) {
  return views(source).flatMap(dosage =>
    importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations));
}

it.each([
  ["Instill 1 drop OS BID", "1290031003"],
  ["Instill 1 drop OU BID", "40638003"],
  ["Instill 1 drop OD BID", "1290032005"],
  ["Instill OS 1 drop BID", "1290031003"],
  ["1 drop OS BID", "1290031003"],
  ["Instill 1 drop in the left eye BID", "1290031003"]
])("keeps the abbreviated eye site and BID in %s", (source, code) => {
  for (const administration of administrations(source)) {
    expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
    expect(administration.target?.coding?.[0].code).toBe(code);
    expect(administration.schedule?.recurrence?.frequency).toBe(2);
  }
});

it("keeps a bare OS site without inventing a cadence", () => {
  for (const administration of administrations("Instill 1 drop OS")) {
    expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
    expect(administration.target?.coding?.[0].code).toBe("1290031003");
    expect(administration.schedule?.recurrence?.frequency).toBeUndefined();
  }
});

it.each([
  "Take 1 tablet OD",
  "Take 1 tablet OD daily"
])("keeps oral OD as once daily with no eye site in %s", source => {
  // OD is doubly annotated (eye site candidate + QD timing abbreviation).
  // On an oral order the timing reading owns the token; the site fallback
  // must not attach a right-eye site.
  for (const administration of administrations(source)) {
    expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(administration.route?.coding?.[0].code).toBe("26643006");
    expect(administration.target?.coding?.[0].code).toBeUndefined();
    expect(administration.schedule?.recurrence?.frequency).toBe(1);
  }
});

it("does not turn a following frequency word into a site", () => {
  for (const administration of administrations("Instill 1 drop BID")) {
    expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
    expect(administration.target?.coding?.[0].code).toBeUndefined();
    expect(administration.schedule?.recurrence?.frequency).toBe(2);
  }
});
