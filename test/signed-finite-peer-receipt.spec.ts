import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const en = "Take 1 tablet at 07:15 daily. ";
const th = "รับประทาน 1 เม็ด เวลา 07:15 ทุกวัน. ";
const from = "2027-01-04T00:00:00Z";

it.each([
  ["en", en + "If dizzy, do not take it and drive.", [["take", "negate"], ["drive", "negate"]], [0, 1]],
  ["en", en + "If dizzy, do not take it or drive.", [["take", "negate"], ["drive", "negate"]], [0, 1]],
  ["en", en + "If dizzy, do not take it and call the clinic or drive.", [["take", "negate"], ["call", "negate"], ["drive", "negate"]], [0, 1, 2]],
  ["en", en + "If dizzy, do not take it and call the clinic.", [["take", "negate"], ["call", undefined]], [0, 1]],
  ["en", en + "If dizzy, do not take it. Do not drive.", [["take", "negate"], ["drive", "negate"]], [0]],
  ["th", th + "ถ้าเวียนศีรษะ ห้ามกินยาและขับรถ.", [["take", "negate"], ["drive", "negate"]], [0, 1]],
  ["th", th + "ถ้าเวียนศีรษะ ห้ามกินยาหรือขับรถ.", [["take", "negate"], ["drive", "negate"]], [0, 1]],
  ["th", th + "ถ้าเวียนศีรษะ ห้ามกินยาและโทรติดต่อคลินิก.", [["take", "negate"], ["call", undefined]], [0, 1]],
] as const)("retains the original finite peers in a signed scope (%s): %s", (locale, source, actionPolarities, guarded) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.fhirNext.renderedInstruction).toBe(source);
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(value)) as typeof value;
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, action.polarity])).toEqual(actionPolarities);
    expect(graph?.relations?.filter(relation => relation.kind === "if").map(relation => relation.toActionIndex))
      .toEqual(guarded);
    expect(nextDueDosesDetailed(wire, { orderedAt: from, from, timeZone: "UTC", limit: 2 }).map(event =>
      [event.time.slice(0, 16), event.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["2027-01-04T07:15", 1], ["2027-01-05T07:15", 1]]);
  }
});
