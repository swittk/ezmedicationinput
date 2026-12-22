import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  projectCanonicalCourse, toFhirR5Dosages } from "../src/index";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
function freshWires(result: ReturnType<typeof parseSig>) {
  const r6 = structuredClone(result.fhirNext);
  return [structuredClone(result.meta.canonical.course!), structuredClone(result.fhir), r6,
    structuredClone(toFhirR5Dosages(r6))];
}

it.each([
  { source: "ถ้าผิวแดง ล้างมือ หลังเขย่าขวดก่อนใช้", locale: "th", condition: "ผิวแดง", hand: "มือ",
    local: [{ text: "เขย่าขวด", relation: "after" }, { text: "ใช้", relation: "before" }], linked: false },
  { source: "If irritated, wash hands after rinse with warm water.", locale: "en", condition: "irritated", hand: "hands",
    local: [{ text: "rinse with warm water", relation: "after" }], linked: false },
  { source: "If irritated, wash hands and clean skin after rinse before use.", locale: "en", condition: "irritated", hand: "hands",
    local: [{ text: "rinse", relation: "after" }, { text: "use", relation: "before" }], linked: true }
] as const)("keeps actual guarded Event owners in every full-span reading of $source", ({ source, locale, condition, hand, local, linked }) => {
  for (const wire of freshWires(parseSig(source, { locale }))) {
    const course = importCanonicalCourse(wire), members = course.stages.flatMap(stage => stage.administrations);
    const graphs = members.flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
    const actions = graphs.flatMap(graph => graph.actions);
    expect(actions.map(action => action.predicate.lemma)).toEqual(linked ? ["wash", "clean"] : ["wash"]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({
      role: "site", text: hand, coding: expect.objectContaining({ code: "85562004" })
    }));
    const conditions = graphs.flatMap(graph => (graph.relations ?? []).filter(r => r.kind === "if")
      .map(r => [graph.actions[r.toActionIndex], r.condition] as const));
    expect(conditions).toContainEqual([actions[0], expect.objectContaining({ text: condition })]);
    for (const [, predicate] of conditions) expect(predicate).toMatchObject({ text: condition });
    const owner = actions[linked ? 1 : 0];
    if (linked) expect(owner.args).toContainEqual(expect.objectContaining({ role: "site", text: "skin" }));
    expect(owner.args.filter(arg => arg.role === "activity"))
      .toMatchObject(local.map(arg => ({ role: "activity", ...arg })));
    if (linked) {
      const preview = formatSig(wire, "long", { locale, realizationMode: "normalized" });
      expect(preview).toMatch(/wash[^.]+and[^.]+clean/iu);
    }
    expect(members.some(member => member.amounts?.length)).toBe(false);
    expect(nextDueDosesDetailed(wire, query)).toEqual([]);
    expect(course.instruction).toBe(source);
  }
});

it("keeps both selected food readings on the actual guarded administration", () => {
  const source = "If blood glucose is above 150 mg/dL, take 1 tablet PO with food";
  for (const wire of freshWires(parseSig(source, { locale: "en" }))) {
    const course = importCanonicalCourse(wire);
    const members = course.stages.flatMap(stage => stage.administrations).filter(member => member.amounts?.length);
    expect(members).toHaveLength(1);
    const [member] = members;
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.route?.coding?.some(code => code.code === "26643006")).toBe(true);
    expect(member.predicate).toMatchObject({
      kind: "measurement", name: "blood glucose", operation: "gt", value: 150, unit: "mg/dL"
    });
    // Either selected food representation must keep the same guard on this dose.
    expect(formatSig(wire, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/with (?:food|meals?)/iu);
    expect(nextDueDosesDetailed(wire, { ...query, evaluateCondition: () => false })).toEqual([]);
    expect(course.instruction).toBe(source);
  }
});

it("keeps each conditional indication on its own measured dose and route", () => {
  const source = "If pain, give 1 tablet by mouth; if fever, give 2 tablets by mouth";
  for (const wire of freshWires(parseSig(source, { locale: "en" }))) {
    const course = importCanonicalCourse(wire);
    const rows = projectCanonicalCourse(course).fhir.filter(row => row.doseAndRate?.some(dose => dose.doseQuantity));
    expect(rows.map(row => row.asNeededFor?.map(reason => reason.text))).toEqual([["pain"], ["fever"]]);
    expect(rows.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.route?.coding?.[0].code)).toEqual(["26643006", "26643006"]);
    expect(nextDueDosesDetailed(wire, query)).toEqual([]);
    expect(course.instruction).toBe(source);
  }
});

it.each([
  ["Take 1 tablet daily, then if pain, give 2 tablets", [[1], [2, "pain"]]],
  ["Take 1 tablet daily and if pain, give 2 tablets and if fever give 3 tablets",
    [[1], [2, "pain"], [3, "fever"]]],
  ["If pain, give 1 tablet and give 2 tablets", [[1, "pain"], [2, "pain"]]]
] as const)("keeps fronted indication scope on its authored recipients in %s", (source, expected) => {
  const p = parseSig(source, { locale: "en" });
  for (const rows of [p.fhir, (p.fhirNext.step ?? []).flatMap(step => step.component ?? [])]) {
    expect(rows.map(row => [row.doseAndRate?.[0].doseQuantity?.value,
      ...(row.asNeededFor ?? []).map(reason => reason.text)])).toEqual(expected);
  }
});
