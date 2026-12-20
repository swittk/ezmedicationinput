import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it("keeps postposed conditions on their selected recipients between two independent timed doses", () => {
  const source = "Take 1 tablet at 08:00. Call clinic unless dizzy. Bellward your doctor if flagstone. " +
    "Notify doctor if fever. Take 2 tablets at 17:00.";
  const parsed = parseSig(source, {
    symptomMap: { state: { text: "state", aliases: ["flagstone"], coding: { system: "urn:test", code: "state" } } },
    instructionActionMap: { signalP: { code: "signalP", display: "Bellward", semanticClass: "communicate",
      procedural: true, definesDose: false, aliases: ["bellward"], argumentParser: "object-duration",
      realizer: "object-duration", argumentParserConfig: { directObjectCategory: "recipient" } } }
  });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const copy = structuredClone(wire);
    const rows = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
    const qualified = rows.flatMap(row => {
      const graph = row.syntax?.instructionGraph;
      return (graph?.relations ?? []).map(edge => {
        const action = graph!.actions[edge.toActionIndex];
        expect(row.amounts?.length ?? 0).toBe(0);
        expect(action.authoredOccurrenceId).toBeTruthy();
        return [action.predicate.lemma, action.args[0].conceptId, edge.kind, edge.condition?.coding?.code];
      });
    });
    expect(qualified).toEqual([
      ["call", "clinic", "unless", "404640003"], ["signalP", "doctor", "if", "state"], ["notify", "doctor", "if", "386661006"]
    ]);
    for (const row of rows) if (row.amounts?.length) expect(row.asNeeded).not.toBe(true);
    const from = "2027-01-01T00:00:00Z";
    expect(nextDueDosesDetailed(copy, { from, orderedAt: from, timeZone: "UTC", limit: 2 })
      .map(item => [item.time.slice(11, 16), item.administration.amounts?.[0].quantity?.value]))
      .toEqual([["08:00", 1], ["17:00", 2]]);
  }
});

it("retains independently edited patient wording beside a repeated authored action", () => {
  const p = parseSig("Take 1 tablet daily. Call clinic if dizzy. Call clinic if dizzy.");
  const copy = structuredClone(p.fhir);
  copy[1].patientInstruction = "Use the red phone";
  const output = formatSig(copy, "long", { locale: "en", realizationMode: "normalized" });
  expect(output.match(/call clinic if dizzy/gi)).toHaveLength(2);
  expect(output.match(/use the red phone/gi)).toHaveLength(1);
  const canonical = importCanonicalCourse(structuredClone(p.fhirNext));
  const first = canonical.stages.flatMap(stage => stage.administrations).find(member => member.patientInstruction)!;
  first.syntax!.patientInstructionI18n = { th: "กรุณาโทรตามคำสั่งเฉพาะ" };
  expect(formatSig(canonical, "long", { locale: "th", realizationMode: "normalized" }).split("กรุณาโทรตามคำสั่งเฉพาะ"))
    .toHaveLength(2);
});
