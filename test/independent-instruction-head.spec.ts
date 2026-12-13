import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src/index";

it.each([
  ["Use 1 drop in each eye", "Use 1 drop in each eye", "ใช้ 1 หยด"],
  ["Use 1 tablet at bedtime", "Use 1 tablet at bedtime", "ก่อนนอน"],
  ["Use after meals", "after meals", "หลังอาหาร"],
  ["Apply a thin layer to the affected area", "Apply a thin layer", "ทาบางๆ"],
  ["Do not swallow", "Do not swallow", "ห้ามกลืน"],
  ["Do not use if irritating", "Do not use if irritating", "ห้ามใช้"],
  ["do not rinse with water before use", "do not rinse with water before use", "ห้ามล้างด้วยน้ำก่อนใช้"]
])("keeps the initial action and the separate command %s", (second, english, thai) => {
  const first = "Rinse with clean water after use";
  const result = parseSig(first + "; " + second, { locale: "en" });
  for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(value));
    const course = importCanonicalCourse(input);
    const administration = course.stages[0].administrations[0];
    expect(administration.syntax?.instructionGraph?.actions[0]?.sourceText).toBe(first);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toContain(first);
    expect(en.toLowerCase()).toContain(english.toLowerCase());
    expect(th).toContain("ล้างด้วยน้ำสะอาดหลังใช้");
    expect(th.split(thai)).toHaveLength(2);
    if (second === "Use 1 drop in each eye") {
      expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(administration.doseAllocation).toBe("per-target");
      expect(administration.targetCount).toBe(2);
    } else if (second === "Use 1 tablet at bedtime") {
      expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(administration.schedule?.recurrence?.anchors).toEqual(["HS"]);
    } else if (second === "Use after meals") {
      expect(administration.schedule?.recurrence?.anchors).toEqual(["PC"]);
    }
  }
});

it("keeps two procedural activities independent of administration timing", () => {
  const result = parseSig("Rinse with water after use; wash with soap before use");
  expect(result.fhir[0].timing).toBeUndefined();
  expect(result.longText.toLowerCase()).toContain("wash with soap before use");
});

it.each([
  ["Do not drive", "; ", "do not drink alcohol", "en"],
  ["Do not drink alcohol", ". ", "do not drive", "en"],
  ["ห้ามขับรถ", "; ", "ห้ามขับรถ", "th"]
])("retains each separately authored prohibition after %s%s%s", (left, separator, right, locale) => {
  const source = left + separator + right;
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(view);
    const [administration] = course.stages[0].administrations;
    const actions = administration.syntax?.instructionGraph?.actions;
    expect(actions?.map(action => [source.slice(action.span.start, action.span.end), action.polarity]))
      .toEqual([[left, "negate"], [right, "negate"]]);
    expect(actions?.[1].span.start).toBe(left.length + separator.length);
    expect(administration.amounts?.length ?? 0).toBe(0);
  }
});

it.each([
  ["Do not drive, do not drink alcohol, take 1 tablet daily", "en"],
  ["Do not drive; do not drink alcohol, take 1 tablet daily", "en"],
  ["ห้ามขับรถ, ห้ามขับรถ, กินยา 1 เม็ด วันละครั้ง", "th"]
])("attaches warnings to the separately measured dose in %s", (source, locale) => {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].syntax?.instructionGraph?.actions.map(action => action.polarity))
      .toEqual(["negate", "negate"]);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  }
});

it("keeps a fronted prohibition on both amounts with bare dayparts", () => {
  const warning = "Do not drink alcohol";
  const result = parseSig(warning + ", take 2 tablets morning and 1 tablet evening.", { locale: "en" });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows.map(row => [row.amounts?.[0].quantity?.value, row.schedule?.recurrence?.anchors]))
      .toEqual([[2, ["MORN"]], [1, ["EVE"]]]);
    for (const row of rows) {
      expect(row.syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "drink" }, polarity: "negate", span: { start: 0, end: warning.length }
      }]);
    }
  }
});
