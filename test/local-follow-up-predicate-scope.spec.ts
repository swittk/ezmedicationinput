import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

it.each([
  ["en", "Call your doctor if rash occurs or consult your pharmacist if dizzy.", "or", "disjunction"],
  ["th", "โทรหาแพทย์ถ้ามีผื่นและปรึกษาเภสัชกรถ้าเวียนศีรษะ", "และ", "conjunction"]
] as const)("keeps each authored follow-up and its own predicate in %s", (locale, source, word, coordination) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const fresh = JSON.parse(JSON.stringify(form));
    const rows = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["call", "consult"]);
    expect(graph?.actions.map(action => action.polarity)).toEqual([undefined, undefined]);
    expect(graph?.relations?.filter(relation => relation.kind === "if")).toMatchObject([
      { toActionIndex: 0, condition: { coding: { code: "271807003" } } },
      { toActionIndex: 1, condition: { coding: { code: "404640003" } } }
    ]);
    expect(graph?.connectorSpans).toMatchObject([{
      start: source.indexOf(word, graph!.actions[0].span.end), text: word, coordination,
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }]);
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(row.asNeeded).not.toBe(true);
    expect(nextDueDoses(fresh, query)).toEqual([]);
  }
});

it("does not transfer a second-sentence medical recommendation predicate to a standing tablet", () => {
  const p = parseSig("Take 1 tablet daily at 08:45. Consult your pharmacist if dizzy.", { locale: "en" });
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const fresh = JSON.parse(JSON.stringify(form));
    const row = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations)
      .find(a => a.amounts?.[0]?.quantity?.value === 1);
    expect(row?.predicate).toBeUndefined();
    expect(row?.schedule?.recurrence?.clocks).toEqual(["08:45:00"]);
    expect(nextDueDoses(fresh, query)).toEqual(["2027-01-04T08:45:00+00:00", "2027-01-05T08:45:00+00:00"]);
    expect(calculateTotalUnits({ dosage: fresh, ...query, durationValue: 2, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});
