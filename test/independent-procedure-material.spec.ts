import { expect, it } from "vitest";
import { AdviceArgumentRole, getMedicationInstructionAction, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

const provider = {
  instructionActionMap: { zindle: { ...getMedicationInstructionAction("clean")!, code: "clinic-zindle",
    display: "Zindle", aliases: ["zindle"], i18n: { en: "zindle" } } },
  instructionConceptMap: { "clinic nectar": { code: "clinic-nectar", display: "clinic nectar", role: AdviceArgumentRole.Substance } }
};
function views(source: string) {
  const r = parseSig(source, provider);
  return [r.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(r.fhir, r.course))),
    JSON.parse(JSON.stringify(r.fhirNext))];
}
const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
it.each([
  ["Take 1 tablet. Clean with water", "clean", "water"],
  ["Take 1 tablet. Rinse mouth with water", "rinse_mouth", "water"],
  ["กินยา 1 เม็ด; บ้วนปากด้วยน้ำ", "rinse_mouth", "water"],
  ["Take 1 tablet. Rinse with water or milk", "rinse", "water or milk"],
  ["Take 1 tablet. Zindle with clinic nectar", "clinic-zindle", "clinic nectar"]
])("keeps both the measured drug and a complete material procedure: %s", (source, lemma, material) => {
  for (const view of views(source)) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma }, args: [{ role: AdviceArgumentRole.Substance, relation: "with", normalized: material }] }
    ]);
    expect(nextDueDoses(view, query)).toEqual([]);
  }
});
it.each([
  ["Clean with water and milk after exercise", "clean", "water and milk", "after"],
  ["Rinse with milk or water before exercise", "rinse", "milk or water", "before"],
  ["Zindle with clinic nectar after exercise", "clinic-zindle", "clinic nectar", "after"]
])("keeps the Activity local when another dose follows: %s", (procedure, lemma, material, relation) => {
  for (const view of views("Take 1 tablet. " + procedure + ". Take 2 capsules every morning")) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma }, args: [
      { role: AdviceArgumentRole.Substance, relation: "with", normalized: material },
      { role: AdviceArgumentRole.Activity, relation, conceptId: "exercise" }
    ] }]);
    expect(rows[1].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["MORN"]);
  }
});
it("does not make a second drug dose out of measured water", () => {
  for (const view of views("Take 1 tablet. Clean with 5 mL water")) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({
      conceptId: "water", relation: "with", quantity: { value: 5, unit: "mL" }
    });
  }
});
it("retains the separately expressed site and the original opposite polarity", () => {
  for (const view of views("Take 1 tablet. Rinse the mouth with water")) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity)).toMatchObject([{ value: 1, unit: "tab" }]);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe("rinse");
    expect(actions[0].args).toMatchObject([
      { role: AdviceArgumentRole.Site, normalized: "mouth" }, { normalized: "water", relation: "with" }
    ]);
  }
  for (const view of views("Take 1 tablet. Do not rinse with water")) {
    const [tablet] = importCanonicalCourse(view).stages[0].administrations;
    expect(tablet.amounts?.[0].quantity?.value).toBe(1);
    expect(tablet.syntax?.instructionGraph?.actions[0]).toMatchObject({ predicate: { lemma: "rinse" }, polarity: "negate" });
  }
});

it.each([
  ["Take 1 tablet. Clean with water and take 2 capsules daily", "clean", "water"],
  ["Take 1 tablet; rinse with milk and take 2 capsules daily", "rinse", "milk"],
  ["Take 1 tablet. Zindle with clinic nectar and take 2 capsules daily", "clinic-zindle", "clinic nectar"]
])("does not distribute a complete local procedure to both doses: %s", (source, lemma, material) => {
  for (const view of views(source)) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity)).toMatchObject([
      { value: 1, unit: "tab" }, { value: 2, unit: "cap" }
    ]);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ predicate: { lemma }, args: [{ normalized: material, relation: "with" }] });
    expect(rows.find(row => row.amounts?.[0]?.quantity?.unit === "cap")?.syntax?.instructionGraph?.actions ?? []).toEqual([]);
    expect(rows.find(row => row.amounts?.[0]?.quantity?.unit === "cap")?.schedule?.recurrence).toBeDefined();
  }
});
