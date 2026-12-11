import { describe, expect, it } from "vitest";
import { formatSig, parseSig, toFhirR5Dosages } from "../src";

describe("local eye abbreviations beside timed dose ellipsis", () => {
  it("keeps opposite eyes attached to their own clocks", () => {
    const text = "1 drop OS at 08:00, 2 drops OD at 18:00";
    const result = parseSig(text);
    const clauses = result.meta.canonical.clauses;
    expect(clauses.map(c => c.site?.text)).toEqual(["left eye", "right eye"]);
    expect(clauses.map(c => c.site?.range?.start)).toEqual([text.indexOf("OS"), text.indexOf("OD")]);
    expect(clauses.map(c => c.schedule?.timeOfDay)).toEqual([["08:00:00"], ["18:00:00"]]);
    expect(clauses[1].schedule?.timingCode).toBeUndefined();
    expect(result.fhir.map(row => row.site?.text)).toEqual(["left eye", "right eye"]);
    for (const input of [result.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(result.fhir, result.course))),
      JSON.parse(JSON.stringify(result.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/left eye.*right eye/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/ตาซ้าย.*ตาขวา/);
    }
  });

  it("keeps the second local site even when both eyes agree", () => {
    const text = "1 drop OD at 08:00, 2 drops OD at 18:00";
    const right = parseSig(text).meta.canonical.clauses[1];
    expect(right.site).toMatchObject({ text: "right eye", range: { start: text.lastIndexOf("OD") } });
    expect(right.schedule?.timingCode).toBeUndefined();
  });

  it("retains the shared site when the second dose has only a frequency abbreviation", () => {
    const right = parseSig("1 drop OD at 08:00, 2 drops QD at 18:00").meta.canonical.clauses[1];
    expect(right.site).toMatchObject({ text: "right eye", range: { start: 7, end: 9 } });
    expect(right.schedule).toMatchObject({ timingCode: "QD", timeOfDay: ["18:00:00"] });
  });

  it("keeps a once-daily abbreviation with an oral tablet", () => {
    const right = parseSig("1 tab PO at 08:00, 2 tabs OD at 18:00").meta.canonical.clauses[1];
    expect(right.route?.code).toBe("26643006");
    expect(right.site).toBeUndefined();
    expect(right.schedule).toMatchObject({ timingCode: "QD", timeOfDay: ["18:00:00"] });
  });
});
