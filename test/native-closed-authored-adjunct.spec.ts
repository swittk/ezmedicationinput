import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2,
  frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };

it.each([
  ["Take 1 tablet daily; do not refrigerate or freeze", "tab", "do not refrigerate or freeze"],
  ["Take 1 tablet at 08:00. Do not refrigerate or freeze", "tab", "Do not refrigerate or freeze"],
  ["Inject 1 mL daily; do not share or reuse needle", "mL", "do not share or reuse needle"]
] as const)("retains the measured order before a closed authored instruction: %s", (source, unit, literal) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const view = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit });
    expect(rows[0].syntax?.instructionGraph?.actions).toEqual([]);
    expect(rows[0].syntax?.instructionGraph?.opaqueSpans?.map(span => span.text)).toContain(literal);
    const due = nextDueDosesDetailed(view, query);
    expect(due).not.toHaveLength(0);
    expect(due.every(item => item.time.slice(11, 16) === "08:00" &&
      item.administration.amounts?.[0].quantity?.value === 1)).toBe(true);
  }
});

it("does not make an earlier signed amount executable beside opaque advice", () => {
  const p = parseSig("Do not take 1 tablet daily; do not refrigerate or freeze");
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const view = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(view, query)).toEqual([]);
  }
});

it.each(["not on Mondays", "not if dizzy"])(
  "keeps an unresolved scheduling qualifier visible for review: %s",
  suffix => {
    const p = parseSig("Take 1 tablet at 08:00 daily; " + suffix);
    expect(p.meta.leftoverText).toContain(suffix);
  }
);
