import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["en", "apply a thin layer twice daily.", false],
  ["th", "ทาวันละ 2 ครั้ง", false],
  ["en", "apply 1 g twice daily", true],
  ["th", "ทา 1 กรัม วันละ 2 ครั้ง.", true]
] as const)("retains each procedure before %s %s", (locale, finish, ownDose) => {
  const source = (locale === "en"
    ? "Shake bottle before use; wash hands after use; pour 3 mL into the palm; clean the wound; "
    : "เขย่าขวดก่อนใช้; ล้างมือหลังใช้; เท 3 มิลลิลิตรลงฝ่ามือ; ทำความสะอาดแผล; ") + finish;
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const [row] = stages[0].administrations;
    expect(row.target?.text).toBe("wound");
    expect(row.amounts).toHaveLength(1);
    expect(row.amounts?.[0].quantity).toMatchObject(ownDose ? { value: 1, unit: "g" } : { value: 3, unit: "mL" });
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(row.schedule?.recurrence?.activityTiming).toBeUndefined();
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions.slice(0, 4).map(a => a.predicate.lemma)).toEqual(["shake", "wash", "pour", "clean"]);
    expect(graph.actions.slice(0, 2).map(a => a.args.find(arg => arg.role === "activity")?.relation))
      .toEqual(["before", "after"]);
    expect(graph.actions[1].args.find(a => a.role === "site")?.text).toBe(locale === "en" ? "hands" : "มือ");
    expect(graph.actions[2].args.find(a => a.role === "amount")?.quantity).toMatchObject({ value: 3, unit: "mL" });
    for (const action of graph.actions) expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
  }
});
