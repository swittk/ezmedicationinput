import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, RouteCode, toFhirR5Dosages } from "../src";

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

describe("Route ownership across an omitted Method", () => {
  it.each([
    ["in the right eye", "right eye", "54485002", " or "],
    ["into the right ear", "right ear", "10547007", "; then "]
  ])("does not move the Route supplied by %s onto another named Site", (from, name, route, relation) => {
    const p = parseSig("Instill 1 drop " + from + relation + "3 g to the treatment patch.", {
      siteCodeMap: { "treatment patch": { text: "treatment patch", coding: {
        system: "urn:clinic:sites", code: "local-patch", display: "Treatment patch" }, routeHint: RouteCode["Topical route"] } }
    });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
      expect(rows.map(r => [r.amounts?.[0].quantity.value, r.target?.text, r.method?.text, r.route?.coding?.[0].code]))
        .toEqual([[1, name, "Instill", route], [3, "treatment patch", undefined, undefined]]);
      expect(rows[1].target?.coding?.[0].code).toBe("local-patch");
      if (relation === " or ") {
        expect(rows[0].choice?.groupId).toBeTruthy();
        expect(rows[1].choice?.groupId).toBe(rows[0].choice!.groupId);
        expect(rows[1].choice?.branchId).not.toBe(rows[0].choice!.branchId);
      } else expect(rows.every(row => !row.choice)).toBe(true);
    }
  });

  it.each([
    ["2 drops in the left eye", "left eye", "Instill", "54485002"],
    ["2 drops", "right eye", "Instill", "54485002"],
    ["apply 3 g to the left elbow", "left elbow", "Apply", "6064005"]
  ])("preserves a compatible or separately stated target: %s", (instruction, site, method, code) => {
    const p = parseSig("Instill 1 drop in the right eye or " + instruction + ".");
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
      expect(rows[1].target?.text).toBe(site);
      expect(rows[1].method?.text).toBe(method);
      expect(rows[1].route?.coding?.[0].code).toBe(code);
    }
  });
});
