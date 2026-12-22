import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["en", "clean skin; then rinse hands; use in the evening.", ["clean", "rinse"], ["EVE"]],
  ["en", "clean skin; rinse hands; use in the morning in the evening.", ["clean", "rinse"], ["MORN", "EVE"]],
  ["th", "ทำความสะอาดผิว; แล้วล้างมือ; ใช้ในตอนเย็น.", ["clean", "wash"], ["EVE"]],
  ["th", "ผสมน้ำ; ล้างมือ; ใช้วันละ 2 ครั้ง เช้าเย็น.", ["mix", "wash"], ["MORN", "EVE"]]
] as const)("keeps the procedural Sites local before %s %s", (locale, steps, actions, anchors) => {
  const source = (locale === "en" ? "Shake bottle before use; pour 3 mL into the palm; " :
    "เขย่าขวดก่อนใช้; เท 3 มิลลิลิตรลงฝ่ามือ; ") + steps;
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const [row] = stages[0].administrations;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 3, unit: "mL" });
    expect(row.target).toBeUndefined();
    expect(row.route).toBeUndefined();
    expect(row.schedule?.recurrence?.anchors).toEqual(anchors);
    expect(row.schedule?.recurrence?.activityTiming).toBeUndefined();
    if (actions[0] === "mix") expect(row.schedule?.recurrence?.frequency).toBe(2);
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", ...actions]);
    expect(graph.primaryOwnership?.dose?.actionIndex).toBe(1);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "before" }));
    const local = graph.actions[3].args.find(arg => arg.role === "site")!;
    expect(local.text).toBe(locale === "en" ? "hands" : "มือ");
    expect(source.slice(local.span!.start, local.span!.end)).toBe(local.text);
  }
});
