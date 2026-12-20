import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function publications(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
    fresh(toFhirR5Dosages(parsed.fhir, parsed.course))];
}
const at = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1 };
const custom: ParseOptions = { siteCodeMap: {
  "custom externally registered departmental skin surface": { text: "custom externally registered departmental skin surface",
    coding: { system: "urn:department", code: "surface" } },
  "landing zone one": { text: "landing zone one", coding: { system: "urn:department", code: "zone-1" } },
  "landing zone two": { text: "landing zone two", coding: { system: "urn:department", code: "zone-2" } }
} };

it.each([
  ["Apply 1 g to skin on left arm or to skin on right knee at 08:00.", undefined, "181469002",
    ["left arm", "right knee"], ["53120007:272741003=7771000", "6757004"], "ผิวหนังบนแขนซ้ายหรือผิวหนังบนเข่าขวา", true],
  ["ทา 1 กรัม ที่ผิวหนัง บน แขนซ้าย หรือที่ผิวหนัง บน แขนขวา ตอนเช้า", { locale: "th" }, "181469002",
    ["left arm", "right arm"], ["53120007:272741003=7771000", "53120007:272741003=24028007"], "ผิวหนังบนแขนซ้ายหรือผิวหนังบนแขนขวา", false],
  ["Apply 1 g to custom externally registered departmental skin surface on landing zone one or to custom externally registered departmental skin surface on landing zone two at 08:00.", custom, "surface",
    ["landing zone one", "landing zone two"], ["zone-1", "zone-2"], "landing zone two", true]
] as const)("retains both qualified original recipients for one measured dose: %s", (source, options, code, places, codes, th, clock) => {
  const p = parseSig(source, options);
  expect(p.meta.leftoverText).toBeUndefined();
  const group = p.meta.canonical.clauses[0].administrationTargetGroup!;
  expect(group.coordination).toBe("disjunction");
  expect(group.sourceText).toBe(source.slice(group.range!.start, group.range!.end));
  expect(group.targets.map(t => [t.coding?.code, t.spatialRelation?.relationText, t.spatialRelation?.targetText,
    t.spatialRelation?.targetCoding?.code])).toEqual(places.map((place, i) => [code, "on", place, codes[i]]));
  for (const wire of publications(p)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts[0].quantity).toMatchObject({value: 1, unit: "g"});
    expect(rows[0].target?.coding).toBeUndefined(); // No single code describes the combined choice.
    for (const place of places) expect(rows[0].target?.text).toContain(place);
    if (clock) expect(nextDueDoses(wire, at)).toEqual(["2027-01-01T08:00:00+00:00"]);
  }
  for (const wire of [fresh(p.fhir), fresh(p.fhirNext)])
    expect(formatSig(wire, "long", {locale: "th"})).toContain(th);
});

it("preserves both independently applied recipients when the author uses AND", () => {
  const p = parseSig("Apply 1 g to skin on left arm and to skin on right knee at 08:00.");
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of publications(p)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(row => [row.amounts[0].quantity?.value, row.siteSpatialRelation?.targetText]))
      .toEqual([[1, "left arm"], [1, "right knee"]]);
  }
});

it("preserves mixed operators, unlike homogeneous association", () => {
  const source = "Apply 1 g to skin on left arm AND to skin on right knee OR to skin on left foot at 08:00.";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  expect(p.meta.canonical.clauses[0].administrationTargetGroup?.coordination).toBe("mixed");
  for (const wire of publications(p)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].target?.text).toBe("skin on left arm and skin on right knee or skin on left foot");
  }
});

it("keeps a trailing restriction on the last anatomical choice only", () => {
  const p = parseSig("Apply 1 g to skin on left arm or to skin on right knee where itchy.");
  expect(p.meta.leftoverText).toBeUndefined();
  expect(p.meta.canonical.clauses[0].administrationTargetGroup?.targets.map(t =>
    t.restrictions?.map(r => r.predicate.lemma) ?? [])).toEqual([[], ["itching"]]);
  for (const wire of publications(p)) {
    const [row] = importCanonicalCourse(wire).stages[0].administrations;
    expect(row.target?.text).toBe("skin on left arm or skin on right knee where itchy");
  }
});

it.each([
  ["Apply 1 g to skin on left arm or apply 2 g to skin on right knee at 08:00.", "right knee", "6064005"],
  ["Apply 1 g to skin on left arm on Mondays or take 2 tablets by mouth on Fridays.", undefined, "26643006"]
] as const)("does not turn different Methods, doses or routes into one anatomical choice: %s", (source, second, route) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  expect(p.meta.canonical.clauses[0].administrationTargetGroup).toBeUndefined();
  for (const wire of publications(p)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts[0].quantity?.value, r.siteSpatialRelation?.targetText, r.route?.coding?.[0].code]))
      .toEqual([[1, "left arm", "6064005"], [2, second, route]]);
  }
});

it("does not assign terminology to an unregistered landmark", () => {
  const p = parseSig("Apply 1 g to skin on left arm or to skin on Quorvexa at 08:00.");
  expect(p.meta.leftoverText).toContain("Quorvexa");
  const targets = p.meta.canonical.clauses[0].administrationTargetGroup!.targets;
  expect(targets[0].spatialRelation?.targetText).toBe("left arm");
  expect(targets[1].spatialRelation?.targetCoding).toBeUndefined();
});
