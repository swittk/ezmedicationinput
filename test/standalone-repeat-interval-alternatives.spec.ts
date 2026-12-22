import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = {
  from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day
};

it.each([
  ["Repeat 2 tablets as needed every 6 hours or repeat every 4 hours.", "or"],
  ["กินซ้ำ 2 เม็ด PRN ทุก 6 ชั่วโมง หรือ กินซ้ำทุก 4 ชั่วโมง", "หรือ"]
])("keeps each authored repeat interval advisory in %s", (source, connector) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const views = [
    parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)
  ];
  for (const view of views) {
    const member = importCanonicalCourse(view).stages[0].administrations[0];
    expect(member.amounts ?? []).toEqual([]);
    const graph = member.syntax?.instructionGraph;
    expect(graph?.actions).toHaveLength(2);
    expect(graph?.actions[0].args).toMatchObject([
      { role: "object" }, { role: "manner" }, { role: "time", coding: { code: "Q6H" } }
    ]);
    expect(graph?.actions[1].args).toMatchObject([{ role: "time", coding: { code: "Q4H" } }]);
    expect(graph?.connectorSpans).toMatchObject([{
      text: connector, coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }]);
    expect(nextDueDoses(view, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});
