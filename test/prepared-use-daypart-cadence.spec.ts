import { expect, it } from "vitest";
import { AdvicePolarity, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const en = "Shake bottle before use; pour 3 mL into the palm; mix with water; then rinse with clean water; ";
const th = "เขย่าขวดก่อนใช้ เทผลิตภัณฑ์ลงฝ่ามือ 3 มิลลิลิตร ผสมน้ำเล็กน้อย จากนั้นล้างด้วยน้ำสะอาด ";

it.each([
  { locale: "en", use: "use three times daily in the morning at noon in the evening.", count: 3,
    when: ["MORN", "NOON", "EVE"], warning: false },
  { locale: "th", use: "ใช้วันละ 3 ครั้ง เช้า กลางวัน เย็น.", count: 3,
    when: ["MORN", "NOON", "EVE"], warning: false },
  { locale: "en", use: "use twice daily. Do not douche the vagina", count: 2, when: undefined, warning: true },
  { locale: "th", use: "ใช้วันละ 2 ครั้ง.", count: 2, when: undefined, warning: false },
  { locale: "en", use: "use once daily in the evening. Do not douche the vagina", count: 1,
    when: ["EVE"], warning: true },
  { locale: "th", use: "ใช้วันละ 2 ครั้ง เช้าเย็น (ห้ามสวนล้างช่องคลอด).", count: 2,
    when: ["MORN", "EVE"], warning: true }
] as const)("retains the transfer and the authored schedule in $use", ({ locale, use, count, when, warning }) => {
  const source = (locale === "en" ? en : th) + use;
  const result = parseSig(source, { locale });
  expect(result.warnings).toEqual([]);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
    const rows = course.stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.amounts).toMatchObject([{ quantity: { value: 3, unit: "mL" } }]);
    expect(row.asNeeded).toBeFalsy();
    expect(row.target).toBeUndefined();
    expect(row.schedule?.recurrence?.anchors).toEqual(when);
    const graph = row.syntax!.instructionGraph!;
    expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: 1, preparation: "amount" });
    expect(graph.actions.map(a => a.predicate.lemma))
      .toEqual(["shake", "pour", "mix", "rinse", ...(warning ? ["douche"] : [])]);
    expect(graph.actions[0].args.some(arg => arg.role === "activity" && arg.relation === "before")).toBe(true);
    for (const action of graph.actions) expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
    if (warning) expect(graph.actions[4].polarity).toBe(AdvicePolarity.Negate);
    const repeat = projectCanonicalCourse(course).fhir[0].timing?.repeat;
    expect(repeat).toMatchObject({ frequency: count, period: 1, periodUnit: "d" });
    expect(repeat?.when).toEqual(when);
  }
});
