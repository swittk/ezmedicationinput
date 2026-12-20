import { expect, it } from "vitest";
import { AdviceRelation, getMedicationInstructionAction, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const custom: ParseOptions = { instructionActionMap: {
  "wipe down": { ...getMedicationInstructionAction("wash")!, code: "decontaminate",
    display: "Wipe down", aliases: ["wipe down"], i18n: {} }
} };
const dates = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1 };
const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

it.each([
  ["Wash hands before applying to left knee apply 1 g to left knee at 15:00",
    "wash", "applying to left knee", AdviceRelation.Before, "apply", "left knee", 1, "g", true, undefined],
  ["Wipe down hands after instilling into left eye instill 2 drops into left eye",
    "decontaminate", "instilling into left eye", AdviceRelation.After, "instill", "left eye", 2, "drop", false, custom]
] as const)("puts the selected Activity on its procedure, not on a second dose: %s",
  (source, governor, activity, relation, primary, target, value, unit, timed, options) => {
    const p = parseSig(source, options);
    expect(p.meta.leftoverText).toBeUndefined();
    for (const wire of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))]) {
      const course = importCanonicalCourse(wire);
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const [row] = rows;
      expect(row.target?.text).toBe(target);
      expect(row.amounts?.map(amount => amount.quantity)).toMatchObject([{ value, unit }]);
      const graph = row.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual([governor, primary]);
      expect(graph!.actions[0].args.map(arg => [arg.role, arg.text])).toEqual([["site", "hands"], ["activity", activity]]);
      expect(graph!.actions[1].args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value, unit } }));
      expect(graph!.relations).toContainEqual(expect.objectContaining({ kind: relation, fromActionIndex: 0, toActionIndex: 1 }));
      expect(nextDueDoses(wire, dates)).toEqual(timed ? ["2027-01-01T15:00:00+00:00"] : []);
    }
  });

it("keeps a different nested site's Action independent of the measured recipient", () => {
  const source = "Wash hands before applying to right knee apply 2 g to left knee";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].target?.text).toBe("left knee");
    expect(rows[0].amounts?.map(a => a.quantity)).toMatchObject([{ value: 2, unit: "g" }]);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(a => [a.predicate.lemma, a.args.map(v => [v.role, v.text])]))
      .toEqual([["wash", [["site", "hands"]]], ["apply", [["site", "right knee"]]]]);
    expect(graph!.relations).toContainEqual(expect.objectContaining({ kind: "before", fromActionIndex: 0, toActionIndex: 1 }));
  }
});

it("keeps different registered Actions, their own recipients and the independent middle dose in all wires", () => {
  const source = "Wash hands before applying to left knee apply 1 g to left knee at 15:00. " +
    "Take 2 tablets at 10:00. Wipe down hands after instilling into left eye instill 2 drops into left eye at 20:00.";
  const p = parseSig(source, custom);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))]) {
    const course = importCanonicalCourse(wire);
    expect(course.instruction).toBe(source);
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts[0]?.quantity.value, row.amounts[0]?.quantity.unit, row.target?.text]))
      .toEqual([[1, "g", "left knee"], [2, "tab", undefined], [2, "drop", "left eye"]]);
    for (const [index, owner, nested, target, relation] of [
      [0, "wash", "apply", "applying to left knee", AdviceRelation.Before],
      [2, "decontaminate", "instill", "instilling into left eye", AdviceRelation.After]
    ] as const) {
      const graph = rows[index].syntax?.instructionGraph;
      expect(graph?.actions.map(frame => frame.predicate.lemma)).toEqual([owner, nested]);
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({ role: "activity", text: target }));
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: relation, fromActionIndex: 0, toActionIndex: 1 }));
    }
    expect(nextDueDoses(wire, { ...dates, limit: 3 })).toEqual([
      "2027-01-01T10:00:00+00:00", "2027-01-01T15:00:00+00:00", "2027-01-01T20:00:00+00:00"
    ]);
  }
});

it.each([
  ["Wash hands before applying to left knee. Apply 1 g to right knee at 15:00.",
    "wash", "apply", "left knee", "right knee", AdviceRelation.Before, 1, "g", false, undefined],
  ["Instill 2 drops into right eye at 15:00. Wipe down hands after instilling into left eye.",
    "decontaminate", "instill", "left eye", "right eye", AdviceRelation.After, 2, "drop", true, custom],
  ["ล้างมือก่อนหยอดตาขวา. หยอดตาซ้าย 2 หยด",
    "wash", "instill", "ตาขวา", "left eye", AdviceRelation.Before, 2, "drop", false, { locale: "th" }]
] as const)("keeps the nested procedure distinct across its authored boundary: %s",
  (source, governor, nested, nestedSite, target, relation, value, unit, measuredFirst, options) => {
    const p = parseSig(source, options);
    expect(p.meta.leftoverText).toBeUndefined();
    for (const wire of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))]) {
      const course = importCanonicalCourse(wire);
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      const procedure = rows[measuredFirst ? 1 : 0], primary = rows[measuredFirst ? 0 : 1];
      expect(procedure.amounts ?? []).toHaveLength(0);
      expect(procedure.schedule).toBeUndefined();
      expect(primary.target?.text).toBe(target);
      expect(primary.amounts.map(a => a.quantity)).toMatchObject([{ value, unit }]);
      const graph = procedure.syntax?.instructionGraph;
      expect(graph?.actions.map(a => a.predicate.lemma)).toEqual([governor, nested]);
      expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({ role: "site", text: nestedSite }));
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: relation, fromActionIndex: 0, toActionIndex: 1 }));
      expect(nextDueDoses(wire, dates)).toEqual(options && "locale" in options ? [] : ["2027-01-01T15:00:00+00:00"]);
    }
  });
