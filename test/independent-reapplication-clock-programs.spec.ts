import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6 };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

it.each([
  {
    treatment: "Apply 1 g to the left knee every 2 hours and reapply to the right knee 30 minutes after swimming.",
    dose: "Take 7 tablets at 07:00.",
    sites: ["left knee", "right knee"]
  },
  {
    treatment: "ทา 1 กรัม ที่เข่าซ้าย ทุก 2 ชั่วโมง และทาซ้ำที่เข่าขวา 30 นาทีหลังว่ายน้ำ.",
    dose: "รับประทาน 7 เม็ด เวลา 07:00.",
    sites: ["เข่าซ้าย", "เข่าขวา"]
  }
])("keeps a separate fixed prescription executable on either side of $treatment", ({ treatment, dose, sites }) => {
  for (const prior of [false, true]) {
    const parsed = parseSig(prior ? dose + " " + treatment : treatment + " " + dose);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const r6 = fresh(parsed.fhirNext);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6,
        fresh(toFhirR5Dosages(r6))]) {
      const course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows.map(m => m.doseAndRate?.[0]?.doseQuantity?.value)).toEqual(prior ? [7, 1, 1] : [1, 1, 7]);
      expect(rows.filter(m => !!m.site).map(m => m.site?.text)).toEqual(sites);
      const tablet = nextDueDosesDetailed(input, query).filter(row => row.administration.amounts?.[0]?.quantity?.unit === "tab");
      expect(tablet.map(row => [row.time, row.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["2027-01-01T07:00:00+00:00", 7]]);
    }
  }
});
