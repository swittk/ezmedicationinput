import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";
import { expectNoMedicineSupply, isolationQuery, registeredSourceMeaning } from "./helpers/registered-source-meaning";

it.each([
  ["Clean the wound then rinse with water after use", "en", "clean", "site", "wound", "after"],
  ["Shake bottle then rinse with water before use", "en", "shake", "container", "bottle", "before"],
  ["ทำความสะอาดแผลแล้วล้างด้วยน้ำหลังใช้", "th", "clean", "site", "wound", "after"],
  ["เขย่าขวดแล้วล้างด้วยน้ำก่อนใช้", "th", "shake", "container", "bottle", "before"]
] as const)("keeps the original local Material and Activity on the marked Rinse in %s",
  (source, locale, first, role, object, direction) => {
    const { originalMembers, forms } = registeredSourceMeaning(source, locale);
    const originals = originalMembers.flatMap(member => member.valence.instructionActions ?? []);
    expect(originals.map(frame => frame.predicate.lemma)).toEqual([first, "rinse"]);
    const events = originalMembers.flatMap(member => member.cont.eventSelections ?? []);
    const activity = events.find(event => event.arguments?.some(argument => argument.role === AdviceArgumentRole.Activity));
    expect(activity?.owner).toBe(originals[1]);
    expect(activity?.arguments?.[0]).toBe(originals[1].args[1]);
    for (const { input, members } of forms) {
      const graphs = members.flatMap(member => member.syntax?.instructionGraph ?? []);
      expect(graphs.flatMap(graph => graph.actions)).toMatchObject([
        { predicate: { lemma: first }, args: [{ role, conceptId: object }] },
        { predicate: { lemma: "rinse" }, args: [{ role: "substance", conceptId: "water" },
          { role: "activity", relation: direction, conceptId: "use" }] }
      ]);
      expect(graphs.flatMap(graph => graph.relations ?? [])).toMatchObject([
        { kind: "then", fromActionIndex: 0, toActionIndex: 1 }
      ]);
      expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
      expect(nextDueDosesDetailed(input, isolationQuery)).toEqual([]);
      expectNoMedicineSupply(input);
    }
  });

it("does not split an original longer provider Material inside a linked procedure", () => {
  const source = "Shake bottle then mix with warm water then wash hands";
  const parsed = parseSig(source, { instructionConceptMap: {
    "warm water": { role: AdviceArgumentRole.Material, code: "short-material", display: "Warm water" },
    "warm water then wash hands": {
      role: AdviceArgumentRole.Material, code: "whole-material", display: "Clinic preparation"
    }
  } });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = structuredClone(input);
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.some(action => action.predicate.lemma === "wash")).toBe(false);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(wire, isolationQuery)).toEqual([]);
  }
});

it.each([
  ["Wash hands before and after use then rinse with clean water after use", "en"],
  ["ล้างมือก่อนและหลังใช้ยา แล้วล้างด้วยน้ำสะอาดหลังใช้", "th"]
] as const)("keeps both original local governors and the next procedure's separate Activity in %s", (source, locale) => {
  const { originalMembers, forms } = registeredSourceMeaning(source, locale);
  const synsem = originalMembers[0], [wash, rinse] = synsem.valence.instructionActions!;
  const dual = synsem.cont.eventSelections?.find(event => event.kind === "relation-coordination");
  expect(dual?.owner).toBe(wash);
  expect(dual?.arguments?.map(argument => argument.relation)).toEqual(["before", "after"]);
  expect(dual?.arguments?.every(argument => wash.args.includes(argument))).toBe(true);
  const last = synsem.cont.eventSelections?.find(event => event.owner === rinse &&
    event.arguments?.some(argument => argument.role === AdviceArgumentRole.Activity));
  expect(last?.arguments?.[0]).toBe(rinse.args[1]);
  for (const { input, members } of forms) {
    const graphs = members.flatMap(member => member.syntax?.instructionGraph ?? []);
    expect(graphs.flatMap(graph => graph.actions)).toMatchObject([
      { predicate: { lemma: "wash" }, args: [{ role: "site" },
        { role: "activity", relation: "before", conceptId: "use" },
        { role: "activity", relation: "after", conceptId: "use" }] },
      { predicate: { lemma: "rinse" }, args: [{ role: "substance", conceptId: "clean_water" },
        { role: "activity", relation: "after", conceptId: "use" }] }
    ]);
    expect(graphs.flatMap(graph => graph.relations ?? [])).toMatchObject([
      { kind: "then", fromActionIndex: 0, toActionIndex: 1 }
    ]);
    expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(input, isolationQuery)).toEqual([]);
  }
});
