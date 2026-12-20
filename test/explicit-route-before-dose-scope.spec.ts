import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, RouteCode } from "../src";

describe("a selected route before the measured dose", () => {
  it.each([
    ["orally", RouteCode["Oral route"]], ["by mouth", RouteCode["Oral route"]],
    ["PO", RouteCode["Oral route"]], ["sublingually", RouteCode["Sublingual route"]]
  ])("keeps the %s route, dose and indication together", (route, code) => {
    const parsed = parseSig("Take " + route + " 1 tablet as needed for pain");
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const [row] = importCanonicalCourse(view).stages[0].administrations;
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.route?.coding?.[0].code).toBe(code);
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reason?.coding?.code).toBe("22253000");
    }
  });

  it("uses a registered route without changing the selected dose or PRN indication", () => {
    const route = RouteCode["Sublingual route"];
    const parsed = parseSig("Take clinic route 1 tablet as needed for pain", { routeMap: { "clinic route": route } });
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const [row] = importCanonicalCourse(view).stages[0].administrations;
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.route?.coding?.[0].code).toBe(route);
      expect(row.syntax?.prn?.reason?.coding?.code).toBe("22253000");
    }
  });

  it("retains the measured amount and meal on both the dated and following weekly administration", () => {
    const parsed = parseSig("Take by mouth 1 tablet after breakfast on 28/9 then every Sunday", {
      locale: "en-GB", datePolicy: { referenceDate: "2026-09-27" }
    });
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const stages = importCanonicalCourse(view).stages;
      expect(stages).toHaveLength(2);
      for (const stage of stages) {
        expect(stage.administrations).toHaveLength(1);
        const [row] = stage.administrations;
        expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.route?.coding?.[0].code).toBe(RouteCode["Oral route"]);
        expect(row.schedule?.recurrence?.anchors).toEqual(["PCM"]);
      }
      expect(stages[0].administrations[0].schedule?.explicitEvents).toEqual(["2026-09-28"]);
      expect(stages[1].administrations[0].schedule?.recurrence?.dayOfWeek).toEqual(["sun"]);
    }
  });

  it.each([
    ["; then", 2, false], ["and", 1, false], ["or", 1, true]
  ] as const)("retains both routes and indications across %s", (link, stageCount, choice) => {
    const parsed = parseSig("Take orally 1 capsule as needed for pain " + link +
      " take sublingually 2 tablets as needed for nausea");
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const stages = importCanonicalCourse(view).stages;
      expect(stages).toHaveLength(stageCount);
      const rows = stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0].quantity)).toMatchObject([
        { value: 1, unit: "cap" }, { value: 2, unit: "tab" }
      ]);
      expect(rows.map(row => row.route?.coding?.[0].code)).toEqual([
        RouteCode["Oral route"], RouteCode["Sublingual route"]
      ]);
      expect(rows.map(row => row.syntax?.prn?.reason?.coding?.code)).toEqual(["22253000", "422587007"]);
      if (choice) {
        expect(rows[0].choice?.groupId).toBeTruthy();
        expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
        expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
      } else expect(rows.every(row => !row.choice)).toBe(true);
    }
  });
});
