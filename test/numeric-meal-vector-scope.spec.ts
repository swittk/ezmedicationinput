import { describe, it, expect } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const options = { enableMealDashSyntax: true, context: { dosageForm: "tablet" } } as const;
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("numeric meal-vector scope", () => {
  it.each([
    ["1-0-0-1 before meals. 2-3-0 after meals.", ["ACM", "HS"], ["PCM"], ["PCD"]],
    ["1-0-0-1 ก่อนอาหาร. 2-3-0 หลังอาหาร.", ["ACM", "HS"], ["PCM"], ["PCD"]]
  ] as const)("retains independently qualified slots and untouched bedtime in %s", (text, one, two, three) => {
    const parsed = parseSig(text, options);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const view of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const stages = importCanonicalCourse(view).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations.map(row => [row.amounts![0]?.quantity?.value, row.schedule?.recurrence?.anchors]))
        .toEqual([[1, one], [2, two], [3, three]]);
    }
  });

  it("keeps each selected route and seven-day course with its own vector across four sentences", () => {
    const pair = "1-0-1 units SC PC x7d. 2-3-0 units IM AC.";
    const parsed = parseSig(pair + " " + pair, { ...options, context: { dosageForm: "vial" } });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const view of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const administrations = importCanonicalCourse(view).stages[0].administrations;
      const rows = administrations.map(m => [m.amounts![0]?.quantity?.value, m.route?.coding?.[0].code,
        m.schedule?.recurrence?.anchors, m.schedule?.recurrence?.courseLength?.value]);
      const expected = [[1, "34206005", ["PCM", "PCV"], 7], [2, "78421000", ["ACM"], undefined],
        [3, "78421000", ["ACD"], undefined]];
      expect(rows).toEqual([...expected, ...expected]);
    }
  });

  it("does not turn an ISO date, an empty vector or disabled syntax into an administered amount", () => {
    for (const [s, enabled] of [["2026-12-03", true], ["0-0-0 pc", true], ["1-0-1 pc", false]] as const) {
      const parsed = parseSig(s, { ...options, enableMealDashSyntax: enabled });
      for (const row of parsed.fhir) expect(row.doseAndRate?.[0]?.doseQuantity?.value).toBeUndefined();
    }
  });
});
