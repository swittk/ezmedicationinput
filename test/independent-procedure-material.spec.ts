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

it.each([
  ["Clean with water and rinse with milk", ["clean", "rinse"], ["water", "milk"]],
  ["ล้างด้วยน้ำ และ บ้วนปากด้วยนม", ["rinse", "rinse_mouth"], ["water", "milk"]],
  ["Zindle with clinic nectar and rinse with water", ["clinic-zindle", "rinse"], ["clinic nectar", "water"]],
  ["Rinse with water or milk and clean with milk", ["rinse", "clean"], ["water or milk", "milk"]]
] as const)("retains each finite conjunct, its original material and the authored connector: %s", (source, verbs, materials) => {
  for (const view of views(source)) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(verbs);
    expect(graph?.actions.map(action => action.args[0]?.normalized)).toEqual(materials);
    expect(graph?.connectorSpans?.map(link => link.actionEndpoints)).toEqual([
      { leftActionIndex: 0, rightActionIndex: 1 }
    ]);
  }
});
it("retains each repeated source occurrence and every adjacent link", () => {
  const verbs = Array.from({ length: 8 }, (_, i) => i % 2 ? "rinse" : "clean");
  const materials = verbs.map(verb => verb === "clean" ? "water" : "milk");
  const source = verbs.map((verb, i) => verb + " with " + materials[i]).join(" and ");
  for (const view of views(source)) {
    const [row] = importCanonicalCourse(view).stages[0].administrations;
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(verbs);
    expect(graph?.actions.map(action => action.args[0]?.normalized)).toEqual(materials);
    expect(graph?.connectorSpans?.map(link => link.actionEndpoints)).toEqual(
      verbs.slice(1).map((_, i) => ({ leftActionIndex: i, rightActionIndex: i + 1 })));
  }
});
it("keeps the following medication independent of a completed procedural conjunction", () => {
  for (const view of views("Clean with water and rinse with milk. Take 2 capsules")) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].syntax?.instructionGraph?.actions.map(frame => frame.predicate.lemma)).toEqual(["clean", "rinse"]);
    expect(rows[1].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
    expect(rows[1].syntax?.instructionGraph?.actions ?? []).toEqual([]);
  }
});

it("keeps the measured host when an authored AND attaches a closed procedure group", () => {
  for (const view of views("Take 1 tablet and clean with water and rinse with milk")) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(frame => [frame.predicate.lemma, frame.args[0]?.normalized]))
      .toEqual([["clean", "water"], ["rinse", "milk"]]);
    expect(graph?.connectorSpans?.map(edge => edge.coordination)).toEqual(["conjunction", "conjunction"]);
  }
});

it.each([
  ["Rinse with water or clean with milk", "rinse", "clean", "water", "milk"],
  ["ล้างด้วยน้ำ หรือ บ้วนปากด้วยนม", "rinse", "rinse_mouth", "water", "milk"],
  ["Zindle with clinic nectar or rinse with milk", "clinic-zindle", "rinse", "clinic nectar", "milk"],
  ["Rinse with water or milk or clean with water", "rinse", "clean", "water or milk", "water"]
])("retains the source OR and the material actually selected on each side: %s", (source, a, b, x, y) => {
  for (const view of views(source)) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, action.args[0]?.normalized])).toEqual([[a, x], [b, y]]);
    expect(graph?.connectorSpans).toHaveLength(1);
    const edge = graph!.connectorSpans![0];
    expect(edge).toMatchObject({ coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } });
    expect(source.slice(edge.start, edge.end)).toBe(edge.text);
    expect(nextDueDoses(view, query)).toEqual([]);
  }
});

it("keeps the original operators on every mixed procedure boundary and the next drug outside the group", () => {
  const actions = Array.from({ length: 8 }, (_, i) => i % 2 ? "rinse" : "clean");
  const materials = actions.map(action => action === "clean" ? "water" : "milk");
  const source = actions.map((verb, i) => (i === 0 ? "" : i % 2 ? " or " : " and ") +
    verb + " with " + materials[i]).join("") + ". Take 2 capsules daily";
  for (const view of views(source)) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(actions);
    expect(graph?.actions.map(action => action.args[0]?.normalized)).toEqual(materials);
    expect(graph?.connectorSpans).toHaveLength(7);
    for (let i = 0; i < graph!.connectorSpans!.length; i++) {
      const edge = graph!.connectorSpans![i];
      expect(edge.coordination).toBe(i % 2 ? "conjunction" : "disjunction");
      expect(edge.actionEndpoints).toEqual({ leftActionIndex: i, rightActionIndex: i + 1 });
      expect(source.slice(edge.start, edge.end)).toBe(i % 2 ? "and" : "or");
    }
    expect(rows[1].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
    expect(rows[1].syntax?.instructionGraph?.actions ?? []).toEqual([]);
  }
});

it("attaches a procedure choice with AND without turning the drug into an alternative", () => {
  for (const view of views("Take 1 tablet and clean with water or rinse with milk")) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].syntax?.instructionGraph?.actions.map(frame => frame.predicate.lemma))
      .toEqual(["clean", "rinse"]);
    const edges = rows[0].syntax?.instructionGraph?.connectorSpans;
    expect(edges?.map(edge => edge.coordination)).toEqual(["conjunction", "disjunction"]);
    expect(edges?.[1].actionEndpoints).toEqual({ leftActionIndex: 0, rightActionIndex: 1 });
  }
});

it.each([
  ["If irritation occurs, rinse the mouth after use and wash the face after use. Take 2 capsules daily",
   ["rinse", "wash"], [["mouth", "use"], ["face", "use"]], ["conjunction"]],
  ["If irritation occurs, zindle with clinic nectar or rinse with milk. Take 2 capsules daily",
   ["clinic-zindle", "rinse"], [["clinic nectar"], ["milk"]], ["disjunction"]],
  ["ถ้าระคายเคือง ล้างด้วยน้ำ หรือ บ้วนปากด้วยนม; กินยา 2 เม็ด",
   ["rinse", "rinse_mouth"], [["water"], ["milk"]], ["disjunction"]],
  ["If irritation occurs, clean with water or rinse with milk and clean with water. Take 2 capsules daily",
   ["clean", "rinse", "clean"], [["water"], ["milk"], ["water"]], ["disjunction", "conjunction"]]
] as const)("keeps the shared condition on exactly its procedural targets: %s", (text, actions, args, links) => {
  for (const view of views(text)) {
    const [procedure, drug, ...extra] = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(extra).toHaveLength(0);
    expect(procedure.amounts ?? []).toHaveLength(0);
    const graph = procedure.syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(actions);
    expect(graph.actions.map(a => a.args.map(v => v.normalized))).toEqual(args);
    expect(graph.connectorSpans?.map(edge => edge.coordination)).toEqual(links);
    expect(graph.relations?.filter(edge => edge.kind === "if").map(edge => edge.toActionIndex))
      .toEqual(actions.map((_, i) => i));
    expect(graph.opaqueSpans ?? []).toHaveLength(0);
    expect(drug.amounts?.[0].quantity?.value).toBe(2);
    expect(drug.syntax?.instructionGraph?.relations ?? []).toHaveLength(0);
  }
});

it("retains every condition endpoint and mixed link in a longer procedural choice", () => {
  const n = 8, verbs = Array.from({ length: n }, (_, i) => i % 2 ? "rinse" : "clean");
  const links = verbs.slice(1).map((_, i) => i % 2 ? "conjunction" : "disjunction");
  const text = "If irritation occurs, " + verbs.map((v, i) => (i ? (i % 2 ? " or " : " and ") : "") +
    v + (v === "clean" ? " with water" : " with milk")).join("");
  for (const view of views(text)) {
    const [procedure] = importCanonicalCourse(view).stages[0].administrations;
    const graph = procedure.syntax!.instructionGraph!;
    expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(verbs);
    expect(graph.relations?.filter(edge => edge.kind === "if").map(edge => edge.toActionIndex)).toEqual(verbs.map((_, i) => i));
    expect(graph.connectorSpans?.map(edge => edge.coordination)).toEqual(links);
    expect(nextDueDoses(view, query)).toEqual([]);
  }
});

it.each([
  ["If irritation occurs, clean with water. Take 2 capsules daily", "clean", "water"],
  ["If irritation occurs, zindle with clinic nectar. Take 2 capsules daily", "clinic-zindle", "clinic nectar"],
  ["ถ้าระคายเคือง บ้วนปากด้วยน้ำ; กินยา 2 เม็ด", "rinse_mouth", "water"]
])("keeps the condition on one procedure without moving it to the next dose: %s", (source, lemma, material) => {
  for (const view of views(source)) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions).toMatchObject([{ predicate: { lemma }, args: [{ normalized: material }] }]);
    expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: { coding: { code: "257553007" } } }]);
    expect(graph.opaqueSpans ?? []).toHaveLength(0);
    expect(rows[1].amounts?.[0].quantity?.value).toBe(2);
    expect(rows[1].syntax?.instructionGraph?.relations ?? []).toHaveLength(0);
  }
});

it("does not exchange different conditions or materials across two procedural sentences", () => {
  const text = "If irritation occurs, clean with water. If dizzy, rinse with milk";
  for (const view of views(text)) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    for (let i = 0; i < rows.length; i++) {
      const graph = rows[i].syntax!.instructionGraph!;
      expect(graph.actions).toMatchObject([{ predicate: { lemma: i ? "rinse" : "clean" },
        args: [{ normalized: i ? "milk" : "water" }] }]);
      expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0,
        condition: { coding: { code: i ? "404640003" : "257553007" } } }]);
      const { span, text: authored } = graph.relations![0];
      expect(text.slice(span!.start, span!.end)).toBe(authored);
      expect(graph.opaqueSpans ?? []).toHaveLength(0);
    }
  }
});
