import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const options = { instructionActionMap: {
  zindle: { ...getMedicationInstructionAction("wash")!, code: "clinic-zindle", display: "Zindle", aliases: ["zindle"], i18n: { en: "zindle" } }
} };

function readings(text: string) {
  const p = parseSig(text, options);
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext].map(wire =>
    importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations));
}

it.each([
  ["Wash the hands before breakfast", "wash", "hands", "before", "CM", "ACM"],
  ["ล้างมือหลังอาหารเย็น", "wash", "hand", "after", "CV", "PCV"],
  ["Zindle the face after lunch", "clinic-zindle", "face", "after", "CD", "PCD"]
])("retains the selected Action, Site, and relative Time in %s", (text, verb, site, relation, timing, anchor) => {
  for (const rows of readings(text)) {
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ predicate: { lemma: verb }, args: [
      { role: "site", normalized: site }, { role: "time", relation, normalized: timing }
    ] }]);
    const arg = graph!.actions[0].args[1];
    expect(text.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    expect(graph?.opaqueSpans ?? []).toHaveLength(0);
    expect(row.amounts ?? []).toHaveLength(0);
    // The selected procedure is scheduled; it is not an invented medication dose.
    expect(row.schedule?.recurrence?.anchors).toEqual([anchor]);
  }
});

it("keeps both resulting temporal choices under their original fronted predicate", () => {
  const text = "If irritated, wash before breakfast or rinse the face after dinner";
  for (const rows of readings(text)) {
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([
      { predicate: { lemma: "wash" }, args: [{ role: "time", relation: "before", normalized: "CM" }] },
      { predicate: { lemma: "rinse" }, args: [{ role: "site", normalized: "face" }, { role: "time", relation: "after", normalized: "CV" }] }
    ]);
    expect(graph?.connectorSpans).toMatchObject([{ coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }]);
    expect(graph?.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0, 1]);
    expect(graph?.opaqueSpans ?? []).toHaveLength(0);
    expect(rows[0].amounts ?? []).toHaveLength(0);
  }
});

it.each([
  ["Wash the hands after dinner. Take 2 tablets every morning", 0, "wash", "hands", "PCV", "MORN"],
  ["Take 2 tablets in the morning. Wash the hands after dinner.", 1, "wash", "hands", "PCV", "MORN"],
  ["ล้างมือหลังอาหารเย็น. กินยา 2 เม็ดตอนเช้า", 0, "wash", "hand", "PCV", "MORN"],
  ["Zindle the hands after lunch. Take 2 tablets at noon", 0, "clinic-zindle", "hands", "PCD", "NOON"]
] as const)("keeps the unmeasured and measured appointments separate in %s", (text, index, action, site, appointment, doseTime) => {
  for (const rows of readings(text)) {
    expect(rows).toHaveLength(2);
    const procedure = rows[index], drug = rows[1 - index];
    expect(procedure.syntax?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: action }, args: [{ role: "site", normalized: site }, { role: "time" }]
    }]);
    expect(procedure.amounts ?? []).toHaveLength(0);
    expect(procedure.schedule?.recurrence?.anchors).toEqual([appointment]);
    expect(drug.amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
    expect(drug.target).toBeUndefined();
    expect(drug.schedule?.recurrence?.anchors).toEqual([doseTime]);
    for (const row of rows) expect(row.syntax?.instructionGraph?.opaqueSpans ?? []).toHaveLength(0);
  }
});

it("keeps a punctuated explicit choice as two alternative appointments, not two independent commands", () => {
  for (const rows of readings("Wash the hands after dinner, or take 2 tablets at noon")) {
    expect(rows).toHaveLength(2);
    const [care, medicine] = rows;
    expect(care.choice?.groupId).toBeTruthy();
    expect(medicine.choice?.groupId).toBe(care.choice!.groupId);
    expect(care.choice?.branchId).not.toBe(medicine.choice?.branchId);
    expect(care.schedule?.recurrence?.anchors).toEqual(["PCV"]);
    expect(care.amounts ?? []).toHaveLength(0);
    expect(medicine.schedule?.recurrence?.anchors).toEqual(["NOON"]);
    expect(medicine.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
  }
});
