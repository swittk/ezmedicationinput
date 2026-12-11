import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2, eventClock: { CM: "08:00" } };
const provider = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };

it.each([
  { source: "may retake Zorbix 2 tablets every 6 hours for 2 days", alone: true, course: true },
  { source: "may retake Zorbix 2 tablets q6h", alone: true },
  { source: "1 tablet now, may retake Zorbix 2 tablets every 6 hours for 2 days", course: true },
  { source: "Take 1 tablet now, may retake Zorbix 2 tablets every 6 hours up to 3 doses", cap: 3 },
  { source: "1 tablet now, may retake 2 tablets Qalix every 6 hours", object: "2 tablets Qalix" },
  { source: "Take 1 tablet after breakfast, may retake Zorbix 2 tablets after 4 hours", breakfast: true, elapsed: true },
  { source: "1 tablet now, may retake Zorbix 2 tablets after 4 hours", elapsed: true, definesDose: false },
  { source: "1 tablet now, may retake Zorbix 2 tablets", bare: true },
  { source: "Take 1 tablet now, may retake Zorbix 2 tablets", bare: true },
  { source: "1 เม็ดทันที, อาจทานใหม่ Glim 2 เม็ดทุก 6 ชั่วโมง", verb: "ทานใหม่", object: "Glim 2 เม็ด" },
  { source: "อาจทานใหม่ Glim 2 เม็ดทุก 6 ชั่วโมง", verb: "ทานใหม่", object: "Glim 2 เม็ด", alone: true }
])("retains one unresolved nominal on the optional repeat in $source", row => {
  const p = parseSig(row.source, { instructionActionMap: {
    [row.verb ?? "retake"]: { ...provider, definesDose: row.definesDose ?? true }
  } });
  for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0], graph = m.syntax?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    const action = graph!.actions[0];
    expect(action).toMatchObject({ predicate: { lemma: "retry" }, modality: "may" });
    expect(action.args).toHaveLength(row.bare ? 1 : row.course ? 3 : 2);
    expect(action.args[0]).toMatchObject({ role: "object", text: row.object ?? "Zorbix 2 tablets" });
    expect(action.args[0].quantity).toBeUndefined();
    if (row.elapsed) expect(action.args[1]).toMatchObject({
      role: "duration", relation: "after", quantity: { value: 4, unit: "h" }
    });
    else if (!row.bare) expect(action.args[1]).toMatchObject({ role: "time", coding: { code: "Q6H" } });
    if (row.course) expect(action.args[2]).toMatchObject({
      role: "duration", relation: "for", quantity: { value: 2, unit: "d" }
    });
    expect(m.schedule?.recurrence?.countMax).toBe(row.cap);
    if (row.alone) expect(m.amounts?.[0]).toBeUndefined();
    else {
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(m.unresolvedFollowUpDose).toBe(true);
    }
    expect(nextDueDoses(input, query)).toEqual(row.alone ? [] : row.breakfast
      ? ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"] : ["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: row.alone ? "missing-dose" : "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(label.match(/zorbix|qalix|glim/gi)).toHaveLength(1);
      expect(label.match(/2 (tablets|เม็ด)/gi)).toHaveLength(1);
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});
