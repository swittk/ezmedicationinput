import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const when = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3 };
it.each([
  ["Do not crush or take 2 tablets", false],
  ["If dizzy do not crush or take 2 tablets", true],
  ["Do not crush or take 2 tablets if dizzy", true],
  ["ห้ามบดหรือรับประทาน 2 เม็ด ถ้าเวียนศีรษะ", true],
  ["ห้ามบดหรือรับประทาน 2 เม็ด", false],
  ["ถ้าเวียนศีรษะ ห้ามบดหรือรับประทาน 2 เม็ด", true]
])("keeps an actual alternative under its explicit prohibition: %s", (input, guarded) => {
  const parsed = parseSig(input);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toBeUndefined();
    expect(rows[0].asNeeded).toBeUndefined();
    expect(nextDueDoses(wire, when)).toEqual([]);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([
      { polarity: "negate", predicate: { lemma: "crush" } },
      { polarity: "negate", predicate: { lemma: "take" },
        args: [{ role: "amount", quantity: { value: 2, unit: "tab" } }] }
    ]);
    expect(graph?.connectorSpans).toEqual(expect.arrayContaining([
      expect.objectContaining({ coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } })
    ]));
    if (guarded) expect(graph?.relations).toMatchObject([
      { kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }
    ]);
  }
});
