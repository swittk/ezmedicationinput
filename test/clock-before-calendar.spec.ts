import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, nextDueDosesDetailed, parseSig, registerMedicationDateResolver } from "../src";
import type { ParseOptions } from "../src";

const options: ParseOptions = { locale: "en-GB", datePolicy: { referenceDate: "2026-09-27" } };
const from = "2026-09-27T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3 };
function representations(s: string, config: ParseOptions = options) {
  const result = parseSig(s, config);
  return [result.meta.canonical.course!, structuredClone(result.fhir), structuredClone(result.fhirNext)];
}

describe("independent date after a measured administration's selected arguments", () => {
  it.each([
    "Take 2 tablets at 08:00 on 28/9/2026",
    "รับประทาน 2 เม็ด เวลา 08:00 วันที่ 28/9/2026",
    "Take 2 tablets เวลา 08:00 วันที่ 28/9/2026"
  ])("retains the dose and its clock on the exact day: %s", text => {
    for (const input of representations(text)) {
      const rows = nextDueDosesDetailed(input, query);
      expect(rows.map(r => [r.time, r.administration.amounts?.[0].quantity?.value])).toEqual([
        ["2026-09-28T08:00:00+00:00", 2]
      ]);
    }
  });

  it("retains both distinct pairs without multiplying days by clocks", () => {
    for (const input of representations("Take 2 tablets at 08:00 on 28/9 and at 20:00 on 1/10")) {
      const rows = nextDueDosesDetailed(input, query);
      expect(rows.map(r => [r.time, r.administration.amounts?.[0].quantity?.value])).toEqual([
        ["2026-09-28T08:00:00+00:00", 2], ["2026-10-01T20:00:00+00:00", 2]
      ]);
    }
  });

  it("inherits the dose across a calendar boundary but uses the new phase's authored clock", () => {
    for (const input of representations("Take 2 tablets at 08:00 on 28/9 then every Sunday at 09:30 until 30/11")) {
      const rows = nextDueDosesDetailed(input, query);
      expect(rows.map(r => [r.time, r.administration.amounts?.[0].quantity?.value])).toEqual([
        ["2026-09-28T08:00:00+00:00", 2], ["2026-10-04T09:30:00+00:00", 2],
        ["2026-10-11T09:30:00+00:00", 2]
      ]);
    }
  });

  it("cannot execute an impossible calendar date at the preceding clock", () => {
    for (const input of representations("Take 2 tablets at 08:00 on 31/2/2026")) {
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
    }
  });

  it("uses the registered date resolver after a meal and keeps both facts", () => {
    registerMedicationDateResolver({
      id: "selected-daughter-calendar", calendarYearFromIsoYear: y => y + 1000,
      resolveYear: (year, digits) => digits === 4 && year >= 3000
        ? { isoYear: year - 1000, calendarYear: year, inferredYear: false } : undefined
    });
    for (const input of representations("Take 2 tablets after breakfast on 28/9/3026", {
      ...options, datePolicy: { ...options.datePolicy, calendars: ["selected-daughter-calendar"] }
    })) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      expect(row.amounts?.[0].quantity?.value).toBe(2);
      expect(row.schedule?.explicitEvents).toEqual(["2026-09-28"]);
      expect(row.schedule?.recurrence?.anchors).toEqual(["PCM"]);
    }
  });

  it("retains an entire registered material containing the same written date", () => {
    const custom: ParseOptions = { ...options, instructionConceptMap: {
      "tonic on 28/9/2026": { role: AdviceArgumentRole.Material, code: "clinic-tonic", display: "Clinic tonic" }
    } };
    for (const input of representations("Take 2 tablets with tonic on 28/9/2026", custom)) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      expect(row.amounts?.[0].quantity?.value).toBe(2);
      expect(row.schedule?.explicitEvents).toBeUndefined();
      expect(row.syntax?.additionalInstructions?.some(i => i.frames?.some(action =>
        action.args.some(arg => arg.conceptId === "clinic-tonic")))).toBe(true);
    }
  });
});
