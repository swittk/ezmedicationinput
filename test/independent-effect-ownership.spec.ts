import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const from = "2027-01-01T00:00:00Z";
const english = "Take 1 tablet daily. ";
const morning = "Take 2 capsules at 07:00. ";
const onset = "Causes drowsiness the next day";
const persistence = "Causes drowsiness which may continue the next day";
const nausea = "Causes nausea the next day";
const possibleNausea = "May cause nausea";

it.each([
  { name: "onset-only statement and separate effect", text: english + onset + ". " + morning + nausea + ".", warning: [onset, nausea], amounts: [1, 2] },
  { name: "express persistence and separate effect", text: english + persistence + ". " + morning + nausea + ".", warning: [persistence, nausea], amounts: [1, 2] },
  { name: "asserted then modal effect", text: english + onset + ". " + morning + possibleNausea + ".", warning: [onset, possibleNausea], amounts: [1, 2] },
  { name: "modal then asserted effect", text: morning + possibleNausea + ". " + english + onset + ".", warning: [possibleNausea, onset], amounts: [2, 1] },
  { name: "Thai independently selected effects", text: "รับประทาน 1 เม็ด วันละครั้ง. ทำให้ง่วงซึม. รับประทาน 2 เม็ด เวลา 07:00. ทำให้คลื่นไส้.",
    warning: ["ทำให้ง่วงซึม", "ทำให้คลื่นไส้"], amounts: [1, 2] }
])("keeps each actual Effect with the closed preceding Amount: $name", ({ text, warning, amounts }) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const wire = fresh(parsed.fhirNext);
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
      fresh(parsed.fhir), wire, fresh(toFhirR5Dosages(wire))]) {
    const canonical = importCanonicalCourse(input);
    const members = canonical.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual(amounts);
    expect(members.map(member => member.syntax?.instructionGraph?.actions.filter(frame => frame.predicate.semanticClass === "effect")
      .map(frame => [frame.sourceText, frame.modality ?? null]))).toEqual(warning.map(value => [[value, value === possibleNausea ? "may" : null]]));
    const rows = projectCanonicalCourse(canonical).fhir;
    for (let i = 0; i < warning.length; i++) if (warning[i] === onset)
      expect(rows[i].additionalInstruction?.flatMap(a => a.coding?.map(c => c.code) ?? []) ?? []).not.toContain("418071006");
    const due = nextDueDosesDetailed(input, { from, orderedAt: from, timeZone: "UTC", limit: 2,
      frequencyDefaults: { 1: ["09:00"] } });
    expect(due.map(member => [member.time, member.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["2027-01-01T07:00:00+00:00", 2], ["2027-01-01T09:00:00+00:00", 1]]);
  }
});

it("does not lend the timed Caution to the adjacent Effect or either schedule", () => {
  const effect = english + onset + ".", caution = morning + "Use caution at 9 pm.";
  for (const order of [[effect, caution], [caution, effect]]) {
    const parsed = parseSig(order.join(" "));
    expect(parsed.meta.leftoverText).toBeFalsy();
    const r6 = fresh(parsed.fhirNext);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
        fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => [member.amounts?.[0]?.quantity?.value, member.schedule?.recurrence?.clocks?.[0],
        member.syntax?.instructionGraph?.actions.map(action => action.sourceText)]))
        .toEqual(order.map(piece => piece === effect ? [1, undefined, [onset]] : [2, "07:00:00", ["Use caution at 9 pm"]]));
    }
  }
});
