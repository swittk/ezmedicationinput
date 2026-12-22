import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const treatment = "ทายาที่มือทั้งสองข้างครั้งละ 1 หน่วยปลายนิ้ว เช้าเย็น 7 วัน";
const from = "2027-01-01T00:00:00+07:00";
const query = { from, orderedAt: from, timeZone: "Asia/Bangkok", limit: 30, eventClock: { MORN: "08:00", EVE: "18:00" } };

it.each([["alone", treatment], ["before the next clause", treatment + " หลังจากนั้นทาเมื่อคัน"]] as const)(
  "retains the finite course on the exact bilateral morning and evening applications %s", (_, source) => {
    const result = parseSig(source, { locale: "th" });
    for (const form of [result.meta.canonical.course!, result.fhir, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
      const wire = structuredClone(form);
      const first = importCanonicalCourse(wire).stages[0].administrations[0];
      expect(first.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "FTU" });
      expect(first.target?.text).toBe("both hands");
      expect(first.targetCount).toBe(2);
      expect(first.doseAllocation).toBe("per-target");
      expect(first.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
      const course = first.schedule?.recurrence?.courseLength;
      expect(course?.value).toBe(7);
      expect(course?.code ?? course?.unit).toBe("d");
      const due = nextDueDosesDetailed(wire, query);
      expect(due.map(hit => hit.time)).toEqual(Array.from({ length: 7 }, (_, i) => i + 1).flatMap(day =>
        ["08:00", "18:00"].map(time => "2027-01-0" + day + "T" + time + ":00+07:00")));
      // Optional later advice has no fixed consumption. Ask for the known
      // finite first seven days rather than inventing its future use.
      expect(calculateTotalUnits({ ...query, dosage: wire, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "FTU" });
    }
  });
