import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

function rows(source: string, options?: Parameters<typeof parseSig>[1]) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeUndefined();
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)].map(input => projectCanonicalCourse(importCanonicalCourse(input)).fhir);
}

it("keeps an implicit meal relation beside a separately authored, uncoded companion", () => {
  for (const result of rows("Take 2 tablets empty stomach with clinic diluent")) {
    expect(result).toHaveLength(1);
    expect(result[0].doseAndRate?.[0].doseQuantity?.value).toBe(2);
    expect(result[0].additionalInstruction).toMatchObject([
      { coding: [{ code: "717154004" }] }, { text: "Take with clinic diluent" }
    ]);
    expect(result[0].additionalInstruction?.[1].coding).toBeUndefined();
  }
});

it("keeps a replacement provider's selected meal concept, not the contained stock state", () => {
  const options = { instructionConceptMap: { "an empty stomach": {
    role: AdviceArgumentRole.MealState, code: "clinic-meal", display: "Clinic meal"
  } } };
  for (const result of rows("Take 2 tablets on an empty stomach with water", options)) {
    expect(result[0].doseAndRate?.[0].doseQuantity?.value).toBe(2);
    expect(result[0].additionalInstruction?.map(item => item.text)).toEqual(["Take on Clinic meal", "Take with water"]);
    expect(result[0].additionalInstruction?.some(item => item.coding?.some(c => c.code === "717154004"))).toBe(false);
  }
});

it("does not treat an excluded dose as an administration", () => {
  const source = "Do not take 2 tablets empty stomach with clinic diluent";
  for (const result of rows(source)) {
    expect(result).toHaveLength(1);
    expect(result[0].doseAndRate).toBeUndefined();
    expect(result[0].additionalInstruction?.map(item => item.text)).toEqual([source]);
  }
});

it("keeps advice on its own dose across successive measured actions", () => {
  for (const result of rows("Take 2 tablets with water then take 1 tablet on an empty stomach")) {
    expect(result.map(row => [row.doseAndRate?.[0].doseQuantity?.value, row.additionalInstruction?.map(item => item.text)]))
      .toEqual([[2, ["Take with water"]], [1, ["Take on an empty stomach"]]]);
  }
});

it.each([
  ["Take 2 tablets on an empty stomach 30 minutes before breakfast with water", "Take with water"],
  ["รับประทาน 2 เม็ด ขณะท้องว่าง ก่อนอาหารเช้า 30 นาที พร้อมน้ำ 1 แก้ว", "Take with น้ำ 1 แก้ว"]
])("keeps the complete meal state, independent offset and separate water in %s", (source, water) => {
  for (const result of rows(source)) {
    expect(result).toHaveLength(1);
    expect(result[0].doseAndRate?.[0].doseQuantity?.value).toBe(2);
    expect(result[0].timing?.repeat).toMatchObject({ when: ["ACM"], offset: 30 });
    expect(result[0].additionalInstruction).toMatchObject([
      { coding: [{ code: "717154004" }] }, { text: water }
    ]);
  }
});

it.each([
  ["Take 2 tablets on an empty stomach then take 1 tablet with water", "Take with water"],
  ["รับประทาน 2 เม็ด ขณะท้องว่าง แล้ว รับประทาน 1 เม็ด พร้อมน้ำ 1 แก้ว", "Take with น้ำ 1 แก้ว"]
])("does not let the next dose veto or acquire the earlier meal state in %s", (source, water) => {
  for (const result of rows(source))
    expect(result.map(row => [row.doseAndRate?.[0].doseQuantity?.value, row.additionalInstruction?.map(item => item.text)]))
      .toEqual([[2, ["Take on an empty stomach"]], [1, [water]]]);
});

it.each([
  ["Take 2 tablets on an empty stomach with water 30 minutes before breakfast", "Take with water"],
  ["Take 2 tablets on an empty stomach with clinic diluent 30 minutes before breakfast", "Take with clinic diluent"],
  ["รับประทาน 2 เม็ด ขณะท้องว่าง พร้อมน้ำ 1 แก้ว ก่อนอาหารเช้า 30 นาที", "Take with น้ำ 1 แก้ว"]
])("keeps an earlier accompaniment intact when the following Event owns its own measure: %s", (source, water) => {
  for (const result of rows(source)) {
    expect(result).toHaveLength(1);
    expect(result[0].doseAndRate?.[0].doseQuantity?.value).toBe(2);
    expect(result[0].timing?.repeat).toMatchObject({ when: ["ACM"], offset: 30 });
    expect(result[0].timing?.repeat?.boundsDuration).toBeUndefined();
    expect(result[0].additionalInstruction).toMatchObject([{ coding: [{ code: "717154004" }] }, { text: water }]);
  }
});

it.each(["water", "clinic diluent"])("does not schedule a time embedded inside a caller's complete material name: %s", medium => {
  const term = medium + " 30 minutes before breakfast";
  const source = "Take 2 tablets on an empty stomach with " + term;
  const options = { instructionConceptMap: { [term]: {
    role: AdviceArgumentRole.Material, code: "clinic-medium", display: "Clinic medium"
  } } };
  const parsed = parseSig(source, options);
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)]) {
    const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
    expect(row.additionalInstruction?.map(item => item.text)).toContain("Take with Clinic medium");
    expect(row.timing?.repeat?.offset).toBeUndefined();
    expect(row.timing?.repeat?.when).toBeUndefined();
  }
});

it("does not execute a negated dose when an offset follows the water", () => {
  const source = "Do not take 2 tablets on an empty stomach with water 30 minutes before breakfast";
  for (const result of rows(source)) {
    expect(result[0].doseAndRate).toBeUndefined();
    expect(result[0].timing?.repeat?.offset).toBeUndefined();
    expect(result[0].additionalInstruction?.map(item => item.text)).toEqual([source]);
  }
});
