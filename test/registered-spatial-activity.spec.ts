import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const custom: ParseOptions = {
  instructionActionMap: { "wipe down": { ...getMedicationInstructionAction("wash")!,
    code: "decontaminate", display: "Wipe down", aliases: ["wipe down"], i18n: {} } },
  siteCodeMap: {
    "test surface": { text: "test surface", coding: { system: "urn:department", code: "S", display: "test surface" } },
    "landing zone": { text: "landing zone", coding: { system: "urn:department", code: "Z", display: "landing zone" } }
  }
};
const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const when = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1 };

it.each([
  ["Wash hands before applying to skin on left arm. Take 2 tablets at 09:00.",
    "wash", "before", "skin on left arm", "skin", "181469002", "left arm", "53120007:272741003=7771000", true, undefined],
  ["Wipe down hands after applying to test surface on landing zone. Take 2 tablets at 09:00.",
    "decontaminate", "after", "test surface on landing zone", "test surface", "S", "landing zone", "Z", true, custom],
  ["ล้างมือก่อนทาที่ผิวหนัง บน แขนซ้าย. หยอดตาซ้าย 2 หยด",
    "wash", "before", "ผิวหนัง บน แขนซ้าย", "ผิวหนัง", "181469002", "left arm", "53120007:272741003=7771000", false, { locale: "th" }]
] as const)("keeps the landmark on its nested administration, not on another dose: %s",
  (source, governor, relation, phrase, head, code, landmark, targetCode, scheduled, options) => {
    const parsed = parseSig(source, options);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const wire of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
      const administrations = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
      expect(administrations).toHaveLength(2);
      const [procedure, measured] = administrations;
      expect(procedure.amounts ?? []).toHaveLength(0);
      expect(procedure.target).toBeUndefined();
      expect(procedure.text).toContain(phrase.split(" ").at(-1));
      expect(procedure.text).not.toContain("on of");
      const graph = procedure.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual([governor, "apply"]);
      expect(graph.relations).toContainEqual(expect.objectContaining({ kind: relation, fromActionIndex: 0, toActionIndex: 1 }));
      const argument = graph.actions[1].args[0];
      expect(argument).toMatchObject({ role: "site", text: phrase, coding: { code },
        components: [{ role: "head", text: head, coding: { code } }, { role: "qualifier", text: "on" },
          { role: "qualifier", text: landmark, coding: { code: targetCode } }] });
      expect(source.slice(argument.span!.start, argument.span!.end)).toBe(phrase);
      expect(measured.amounts.map(a => a.quantity)).toMatchObject([{value: 2, unit: scheduled ? "tab" : "drop"}]);
      expect(measured.siteSpatialRelation).toBeUndefined();
      expect(nextDueDoses(wire, when)).toEqual(scheduled ? ["2027-01-01T09:00:00+00:00"] : []);
    }
  });

it("preserves the whole governed Activity before its repeated measured Action", () => {
  const source = "Wash hands before applying to skin on left arm apply 1 g to skin on left arm";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir,p.course))]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ target: {text: "skin"}, siteSpatialRelation: {targetText: "left arm"},
      amounts: [{quantity: {value: 1, unit: "g"}}] });
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["wash","apply"]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({role: "activity", text: "applying to skin on left arm", relation: "before"}));
  }
});

it("keeps each independently governed anatomical landmark and dose in a multi-sentence course", () => {
  let source = "";
  for (let i = 0; i < 4; i++) {
    const [landmark, recipient] = i % 2 ? ["right","left"] : ["left","right"];
    source += "Wash hands before applying to skin on " + landmark + " knee. Apply " + (i+1) + " g to " + recipient + " knee at 15:00. ";
  }
  const parsed = parseSig(source.trim());
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(8);
    for (let i = 0; i < 4; i++) {
      const [landmark, recipient] = i % 2 ? ["right","left"] : ["left","right"];
      expect(rows[2*i].syntax!.instructionGraph!.actions[1].args[0].text).toBe("skin on " + landmark + " knee");
      expect(rows[2*i+1].target?.text).toBe(recipient + " knee");
      expect(rows[2*i+1].amounts[0].quantity?.value).toBe(i+1);
    }
  }
});
