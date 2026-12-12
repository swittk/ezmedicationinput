import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each(["morning stiffness", "before meals nausea", "ทุกเช้า ข้อฝืด", "ตอนเช้าข้อฝืด"])(
  "keeps the complete registered indication after bare PRN in %s", reason => {
    const lead = /[ก-๙]/u.test(reason) ? "กิน 1 เม็ด PRN " : "Take 1 tablet PRN ";
    const coding = { system: "urn:clinic:reason", code: "indication" };
    const options = { symptomMap: { [reason]: { text: reason, coding } } };
    const initial = structuredClone(options);
    for (const tail of ["", " every 8 hours"]) {
      const result = parseSig(lead + reason + tail, options);
      for (const dosage of [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
        structuredClone(result.fhirNext)]) {
        const stages = importCanonicalCourse(dosage).stages;
        expect(stages.map(s => s.administrations.length)).toEqual([1]);
        const row = stages[0].administrations[0];
        expect(row.asNeeded).toBe(true);
        expect(row.syntax?.prn?.reason).toMatchObject({ text: reason, coding });
        expect(row.schedule?.recurrence?.anchors).toBeUndefined();
        expect(row.schedule?.recurrence?.period).toBe(tail ? 8 : undefined);
      }
    }
    expect(options).toEqual(initial);
  });
