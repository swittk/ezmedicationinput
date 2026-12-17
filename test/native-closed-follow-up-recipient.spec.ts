import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take 1 tablet at 09:00; call the clinic", "call", "clinic"],
  ["Take 1 tablet at 09:00; notify your doctor", "notify", "doctor"]
] as const)("attaches the selected undosed follow-up to its own recipient: %s", (source, lemma, recipient) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const rows = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[0].syntax?.instructionGraph?.actions).toEqual([expect.objectContaining({
      predicate: expect.objectContaining({ lemma }),
      args: [expect.objectContaining({ conceptId: recipient })]
    })]);
    const from = "2027-01-01T00:00:00Z";
    const due = nextDueDosesDetailed(copy, { from, orderedAt: from, timeZone: "UTC", limit: 1 });
    expect(due.map(item => [item.time.slice(11, 16), item.administration.amounts?.[0].quantity?.value]))
      .toEqual([["09:00", 1]]);
  }
});
