import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(view => importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations));
}

it.each([
  ["Shampoo with the medication then leave for 10 minutes then rinse thoroughly. Use three times weekly.", 10, 3, "wk", "manner"],
  ["สระผมด้วยยา ทิ้งไว้ 7 นาที แล้วล้างออกให้สะอาด ใช้สัปดาห์ละ 2 ครั้ง.", 7, 2, "wk", "result"],
  ["Shampoo with the medication then leave for 3 minutes then rinse thoroughly then use twice daily.", 3, 2, "d", "manner"]
] as const)("keeps the counted cadence separate from the elapsed argument in %s", (source, minutes, frequency, unit, role) => {
  for (const rows of views(source)) {
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.method?.text).toBe("Shampoo");
    expect(row.route?.coding?.[0].code).toBe("6064005");
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(row.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: unit });
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "shampoo" }, args: [{ role: "theme" }] },
      { predicate: { lemma: "leave" }, args: [{ role: "duration", quantity: { value: minutes, unit: "min" } }] },
      { predicate: { lemma: "rinse" }, args: [{ role }] },
      { predicate: { lemma: "use" } }
    ]);
  }
});

it.each([
  "Shampoo with the medication then leave for 5 minutes then rinse thoroughly.",
  "สระผมด้วยยา ทิ้งไว้ 5 นาที แล้วล้างออกให้สะอาด"
])("does not infer administration times from the duration in %s", source => {
  for (const rows of views(source)) {
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.method?.text).toBe("Shampoo");
    expect(row.schedule?.recurrence).toBeUndefined();
    expect(row.amounts?.length ?? 0).toBe(0);
    const actions = row.syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(["shampoo", "leave", "rinse"]);
    expect(actions[1].args[0].quantity).toMatchObject({ value: 5, unit: "min" });
  }
});

it.each([2, 8])("retains each of %i linked procedures under one counted support", count => {
  const source = "Shampoo with the medication then leave for 5 minutes" +
    " then rinse thoroughly".repeat(count) + ". Use twice weekly.";
  for (const rows of views(source)) {
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "wk" });
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["shampoo", "leave", ...Array(count).fill("rinse"), "use"]);
    expect(graph.actions.slice(2, -1).every(a => a.args[0]?.role === "manner")).toBe(true);
  }
});
