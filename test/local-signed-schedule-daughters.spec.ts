import { expect, it } from "vitest";
import {
  getMedicationInstructionAction, importCanonicalCourse, parseSig,
  toFhirR5Dosages, type ParseOptions
} from "../src";

const options: ParseOptions = { instructionActionMap: { zindle: {
  ...getMedicationInstructionAction("wash")!, code: "clinic-zindle",
  display: "Zindle", aliases: ["zindle"], i18n: { en: "zindle" }
} } };

it.each([
  ["Wash the hands after dinner", "wash", "PCV", undefined, "take"],
  ["Wash the hands at 08:00", "wash", undefined, "08:00:00", "take"],
  ["Wash the face after dinner", "wash", "PCV", undefined, "give"],
  ["Zindle the hands after lunch", "clinic-zindle", "PCD", undefined, "take"]
] as const)("preserves the positive procedure and the separately timed measured prohibition: %s", (procedure, method, when, clock, warning) => {
  const text = procedure + ". Do not " + warning + " 2 tablets at noon";
  const p = parseSig(text, options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const format of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(format)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    const positive = rows.find(row => row.method);
    expect(positive?.method?.text?.toLowerCase()).toBe(method === "clinic-zindle" ? "zindle" : method);
    expect(positive!.schedule?.recurrence?.anchors).toEqual(when ? [when] : undefined);
    expect(positive!.schedule?.recurrence?.clocks).toEqual(clock ? [clock] : undefined);
    expect(rows.flatMap(row => row.amounts ?? [])).toHaveLength(0);
    const frames = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(frames).toHaveLength(2);
    expect(frames[0]).toMatchObject({ predicate: { lemma: method }, force: "sequence" });
    expect(frames[1]).toMatchObject({ predicate: { lemma: warning }, polarity: "negate", args: expect.arrayContaining([
      expect.objectContaining({ role: "time", normalized: "NOON", relation: "on" }),
      expect.objectContaining({ role: "amount", quantity: { value: 2, unit: "tab" } })
    ]) });
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.opaqueSpans ?? [])).toHaveLength(0);
  }
});

it("does not assign the negative instruction's quantity or Time to a later executable capsule", () => {
  const text = "Wash the hands after dinner. Do not take 2 tablets at noon. Take 1 capsule at bedtime";
  const p = parseSig(text);
  for (const format of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(format)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].method?.text).toBe("Wash");
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["PCV"]);
    expect(rows[1].amounts).toMatchObject([{ quantity: { value: 1 } }]);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    const negative = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).filter(f => f.polarity === "negate");
    expect(negative).toHaveLength(1);
    expect(negative[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "amount", quantity: { value: 2, unit: "tab" } }),
      expect.objectContaining({ role: "time", normalized: "NOON" })
    ]));
  }
});

it.each([4, 8, 16])("keeps every independent procedure and signed quantity in %i independent sentences", count => {
  const group = ["Wash the hands after dinner", "Do not take 2 tablets at noon",
    "Zindle the face after lunch", "Do not give 1 capsule at 08:00"];
  const p = parseSig(Array.from({ length: count }, (_, i) => group[i % group.length]).join(". "), options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const format of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(format)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(count / 2);
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index], custom = index % 2 !== 0, graph = row.syntax?.instructionGraph;
      expect(row.method?.text).toBe(custom ? "Zindle" : "Wash");
      expect(row.schedule?.recurrence?.anchors).toEqual([custom ? "PCD" : "PCV"]);
      expect(row.amounts ?? []).toHaveLength(0);
      expect(graph?.opaqueSpans ?? []).toHaveLength(0);
      expect(graph?.actions).toHaveLength(2);
      const [positive, negative] = graph!.actions;
      expect(positive.predicate.lemma).toBe(custom ? "clinic-zindle" : "wash");
      expect(positive.polarity).toBeUndefined();
      expect(positive.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "site", normalized: custom ? "face" : "hands" }),
        expect.objectContaining({ role: "time", normalized: custom ? "CD" : "CV" })]));
      expect(negative).toMatchObject({ predicate: { lemma: custom ? "give" : "take" }, polarity: "negate",
        args: expect.arrayContaining([
          expect.objectContaining({ role: "amount", quantity: { value: custom ? 1 : 2, unit: custom ? "cap" : "tab" } }),
          expect.objectContaining({ role: "time", normalized: custom ? "08:00:00" : "NOON" })]) });
    }
  }
});
