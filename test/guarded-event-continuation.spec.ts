import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([["08:00", 30], ["07:00", 20]] as const)(
  "retains the entire guarded instruction after a measured meal offset at %s", (clock, minutes) => {
    const event = minutes + " นาทีก่อนอาหารเช้า";
    const warning = "งดยาเวลา " + clock + " " + event;
    const source = "รับประทาน 1 เม็ด เวลา " + clock + " และ 2 เม็ด " + event + " ถ้าเวียนศีรษะ " + warning;
    const parsed = parseSig(source), native = parsed.meta.canonical.course!;
    const second = native.stages[0].administrations[1].syntax!;
    expect(second.additionalInstructions).toContainEqual(expect.objectContaining({
      attachment: "independent", text: warning
    }));
    const target = { start: source.indexOf(warning), end: source.length };
    expect(second.instructionScopes).toMatchObject([{ kind: "if", target, boundWithholdingTargets: [target] }]);
    const from = "2027-01-01T00:00:00Z";
    for (const wire of [native, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(wire));
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(rows[0].schedule?.recurrence?.clocks).toEqual([clock + ":00"]);
      expect(rows[1].schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offset: minutes });
      expect(rows[1].conditionAllocationUnresolved).toBe(true);
      expect(() => nextDueDosesDetailed(input, { orderedAt: from, from, timeZone: "UTC", eventClock: { CM: "08:00" } }))
        .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });
