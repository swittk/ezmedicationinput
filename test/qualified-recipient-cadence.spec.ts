import { expect, it } from "vitest";
import { parseSig, importCanonicalCourse, toFhirR5Dosages, nextDueDoses, type ParseOptions } from "../src";

const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const at = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 5 };
const custom: ParseOptions = { siteCodeMap: {
  "care field": { text: "care field", coding: { system: "urn:clinic", code: "field" } },
  "zone alpha": { text: "zone alpha", coding: { system: "urn:clinic", code: "alpha" } }
} };
function publications(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  expect(p.meta.leftoverText).toBeUndefined();
  return [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))];
}
it.each([
  ["Apply 1 g to skin on right knee each morning.", undefined, "skin", "6757004", "08", 5],
  ["Apply 1 g to skin on right knee every evening for 4 days.", undefined, "skin", "6757004", "19", 4],
  ["Apply 1 g to skin on left arm or to skin on right knee each morning.", undefined, "skin on left arm or skin on right knee", undefined, "08", 5],
  ["ทา 1 กรัม ที่ผิวหนัง บน แขนขวา ทุกเช้า", {locale:"th"}, "ผิวหนัง", "53120007:272741003=24028007", "08", 5],
  ["Apply 1 g to care field on zone alpha each evening.", custom, "care field", "alpha", "19", 5],
  ["Apply 1 g to each knee each morning.", undefined, "both knees", undefined, "08", 5],
  ["Instill 1 drop in each eye each morning.", undefined, "both eyes", undefined, "08", 5]
] as const)("keeps the selected measured recipient and the independent recurring Event: %s", (source, options, target, place, hour, days) => {
  for (const wire of publications(source, options)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[0].target?.text).toBe(target);
    expect(rows[0].siteSpatialRelation?.targetCoding?.code).toBe(place);
    expect(nextDueDoses(wire, at)).toEqual(Array.from({length: days}, (_, i) =>
      "2027-01-0" + (i + 1) + "T" + hour + ":00:00+00:00"));
  }
});
it("keeps two recurring Events on their own measured recipients", () => {
  for (const wire of publications("Apply 1 g to skin on left arm each morning. Apply 2 g to skin on right knee each evening.")) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0].quantity?.value, r.siteSpatialRelation?.targetText])).toEqual([[1, "left arm"], [2, "right knee"]]);
    expect(nextDueDoses(wire, {...at, limit: 4})).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T19:00:00+00:00",
      "2027-01-02T08:00:00+00:00", "2027-01-02T19:00:00+00:00"]);
  }
});

it("keeps the provider's whole anatomical name even when its tail spells a shared Event", () => {
  const options: ParseOptions = {siteCodeMap: {
    "care field each morning": {text: "care field each morning", coding: {system: "urn:clinic", code: "whole"}}
  }};
  for (const wire of publications("Apply 1 g to care field each morning at 21:00.", options)) {
    const [row] = importCanonicalCourse(wire).stages[0].administrations;
    expect(row.target?.coding?.[0].code).toBe("whole");
    expect(row.amounts?.[0].quantity?.value).toBe(1);
    expect(nextDueDoses(wire, {...at, limit: 2})).toEqual(["2027-01-01T21:00:00+00:00", "2027-01-02T21:00:00+00:00"]);
  }
});
