import { expect, it } from "vitest";
import {
  formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, timeZone: "UTC", orderedAt: from, limit: 2 };

it.each([
  { source: "Mix with household spoon at 08:00 if instructed", lemma: "mix",
    participant: { role: "object", conceptId: "household-spoon" } },
  { source: "Mix with water at 08:00 if instructed", lemma: "mix",
    participant: { role: "substance", conceptId: "water" } },
  { source: "Wash hands at 08:00 if instructed", lemma: "wash",
    participant: { role: "site", coding: expect.objectContaining({ code: "85562004" }) } }
])("keeps the full selected Clock and its separate postposed predicate: $source", ({ source, lemma, participant }) => {
  for (const locale of ["en", "th"] as const) {
    let parsed = parseSig(source);
    for (let generation = 0; generation < 3; generation++) {
      for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
        .map(input => structuredClone(input))) {
        const member = importCanonicalCourse(wire).stages[0].administrations[0];
        const graph = member.syntax?.instructionGraph;
        const action = graph?.actions[0];
        expect(action?.predicate.lemma).toBe(lemma);
        expect(action?.args).toHaveLength(2);
        expect(action?.args).toContainEqual(expect.objectContaining(participant));
        expect(action?.args).toContainEqual(expect.objectContaining({ role: "time", normalized: "08:00:00", relation: "on" }));
        expect(graph?.relations).toEqual([expect.objectContaining({ kind: "if", toActionIndex: 0,
          condition: expect.objectContaining({ text: "instructed" }) })]);
        expect(nextDueDosesDetailed(wire, query).every(item => !item.administration.amounts?.[0]?.quantity)).toBe(true);
        expect(member.amounts ?? []).toHaveLength(0);
      }
      if (generation < 2) parsed = parseSig(formatSig(parsed.meta.canonical.course!, "long", { locale,
        realizationMode: "normalized" }), { locale });
    }
  }
});

it.each(["08:00:00", "๐๘:๐๐:๐๐"])("retains the timed, conditional Thai prohibition without administering the patches: %s", clock => {
  const parsed = parseSig(`ห้ามแปะ 2 แผ่นแปะ เวลา ${clock}ถ้าเวียนศีรษะ.`, { locale: "th" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(input => structuredClone(input))) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const graph = rows.find(row => row.syntax?.instructionGraph?.actions.some(a => a.polarity === "negate"))?.syntax?.instructionGraph;
    const warning = graph?.actions.find(a => a.polarity === "negate");
    expect(warning?.args).toContainEqual(expect.objectContaining({ role: "time", normalized: "08:00:00" }));
    expect(warning?.args).toContainEqual(expect.objectContaining({ role: "amount", quantity: expect.objectContaining({ value: 2 }) }));
    expect(graph?.relations?.find(r => r.kind === "if")?.condition?.text).toBe("เวียนศีรษะ");
    expect(nextDueDosesDetailed(wire, { ...query, conditionEvaluator: () => true })).toHaveLength(0);
  }
});
