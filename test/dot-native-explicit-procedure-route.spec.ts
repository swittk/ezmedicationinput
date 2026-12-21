import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, RouteCode, toFhirR5Dosages } from "../src";
import { parseClauseSign } from "../src/parser";

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]
    .map(value => JSON.parse(JSON.stringify(value)) as typeof value);
}

describe("the selected undosed procedure owns its explicit Route and Site", () => {
  it.each([
    "Shampoo scalp topically. Take 2 tablets at 08:00.",
    "สระหนังศีรษะ topical. กินยา 2 เม็ด เวลา 08:00."
  ])("keeps procedure Route and dose clock separate in %s", source => {
    for (const input of views(source)) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.method?.text)).toEqual(["Shampoo", "Take"]);
      expect(rows.map(row => row.route?.coding?.[0].code)).toEqual([RouteCode["Topical route"], RouteCode["Oral route"]]);
      expect(rows[0].target?.coding?.[0].code).toBe("41695006");
      expect(rows[0].amounts?.length ?? 0).toBe(0);
      expect(rows[0].schedule?.recurrence).toBeUndefined();
      expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(rows[1].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    }
  });

  it("uses the explicit Route rather than promoting the verb’s default hint", () => {
    const source = "Shampoo scalp topically.";
    const route = parseClauseSign(source)?.synsem.head.route;
    expect(route?.sourceRanges ?? [route?.sourceRange]).toContainEqual({ start: 14, end: 23 });
    for (const input of views("Shampoo scalp.")) {
      const [row] = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(row.method).toBeUndefined();
      expect(row.amounts?.length ?? 0).toBe(0);
    }
  });
});
