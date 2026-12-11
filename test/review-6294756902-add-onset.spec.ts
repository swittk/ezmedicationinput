import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, parseSig, importCanonicalCourse, formatSig, toFhirR5Dosages } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6294756902 ADD phase ownership", () => {
  it("I14 takes the continued onset from the new phase without changing its donor", () => {
    const activity = (code: string, display: string) => ({ code, display, role: AdviceArgumentRole.Activity as const,
      coding: { system: "urn:clinic:activity", code } });
    const first = "postoperative physiotherapy", second = "supervised exercise";
    const options = { instructionConceptMap: {
      [first]: activity("postoperative-physiotherapy", first), [second]: activity("supervised-exercise", second)
    } };
    const saved = structuredClone(options);
    for (const explicit of [true, false]) {
      const source = "Take 1 tablet every 6 hours starting at " + first + ", then add 1 tablet at bedtime" +
        (explicit ? " starting at " + second : "");
      const parsed = parseSig(source, options);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
        fresh(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(2);
        const initial = course.stages[0].administrations[0], continued = course.stages[1].administrations;
        // Compilation lifts an agreed onset to the stage; differing member boundaries stay local.
        expect(initial.phaseStart ?? course.stages[0].start).toMatchObject({ anchor: "coded-event", description: "starting at " + first,
          contextCode: { text: first, coding: [{ system: "urn:clinic:activity", code: "postoperative-physiotherapy" }] } });
        expect(initial.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
        expect(continued.map(m => m.amounts[0].quantity?.value)).toEqual([1, 1]);
        expect(continued[0].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
        expect(continued[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(preview.match(/\bbedtime\b/giu)).toHaveLength(1);
        expect(preview).not.toMatch(/\bbedtime starting\b/iu);
        if (explicit) expect(preview).toContain(second);
        for (const member of continued) {
          const onset = member.phaseStart ?? course.stages[1].start;
          if (explicit) expect(onset).toMatchObject({ anchor: "coded-event",
            description: "starting at " + second,
            contextCode: { text: second, coding: [{ system: "urn:clinic:activity", code: "supervised-exercise" }] } });
          else expect(onset).toBeUndefined();
        }
        expect(input).toStrictEqual(before);
      }
    }
    expect(options).toStrictEqual(saved);
  });
});
