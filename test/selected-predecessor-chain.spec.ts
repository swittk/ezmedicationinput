import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

it("keeps every explicitly measured predecessor across midnight and unrelated registered vocabulary", () => {
  const entries: NonNullable<ParseOptions["instructionActionMap"]> = {};
  for (let i = 0; i < 128; i++) {
    const id = "unrelated-ward-task-" + i;
    entries[id] = { code: id, display: id, semanticClass: "observe", procedural: true,
      definesDose: false, argumentParser: "object-duration", realizer: "object-duration" };
  }
  for (const options of [undefined, { instructionActionMap: entries }]) {
    for (const length of [2, 8, 32]) {
      const clauses = ["Take 1 tablet at 23:50"], expected = [[Date.parse("2026-10-21T23:50Z"), 1]];
      for (let i = 1; i <= length; i++) {
        const delay = 15 + 5 * (i % 5), amount = i % 7 + 1;
        clauses.push(delay + " minutes later take " + amount + " tablets");
        expected.push([expected[i - 1][0] + delay * 60_000, amount]);
      }
      const parsed = parseSig(clauses.join(", then ") + ".", options);
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
        const imported = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
        const doses = nextDueDosesDetailed(imported, { orderedAt: "2026-10-21T00:00Z",
          from: "2026-10-21T00:00Z", timeZone: "UTC", limit: length + 3 });
        expect(doses.map(dose => [Date.parse(dose.time), dose.administration.amounts?.[0].quantity?.value])).toEqual(expected);
      }
    }
  }
}, 30_000);
