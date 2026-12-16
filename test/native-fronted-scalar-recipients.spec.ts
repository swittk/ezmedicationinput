import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("fronted scalar adjuncts preserve independent recipients", () => {
  it.each([
    ["Right eye: 1 drop twice daily; left eye: 2 drops four times daily", "right eye", "left eye", 1, 2],
    ["Left ear: 1 drop twice daily; right ear: 2 drops four times daily", "left ear", "right ear", 1, 2],
    ["OD 0.5 drop BID.OS 1 drop QID", "right eye", "left eye", 0.5, 1]
  ])("keeps each Site's own Dose and cadence: %s", (source, first, second, a, b) => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
      JSON.parse(JSON.stringify(p.fhirNext))]) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows.map(r => [r.target?.text, r.amounts[0]?.quantity?.value, r.schedule?.recurrence?.frequency]))
        .toEqual([[first, a, 2], [second, b, 4]]);
    }
  });

  it("retains the two course lengths and the inherited eye through a phased taper", () => {
    const p = parseSig("OD 1 drop q2h x 7d then QID x7d");
    expect(p.meta.canonical.clauses.map(c => c.schedule?.duration)).toEqual([7, 7]);
    for (const wire of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
      JSON.parse(JSON.stringify(p.fhirNext))]) {
      const [a, b] = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
      expect(a.target?.coding?.[0]?.code).toBe("1290032005");
      expect(b.target?.coding?.[0]?.code).toBe("1290032005");
      expect(a.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "h" });
      expect(b.schedule?.recurrence).toMatchObject({ frequency: 4, period: 1, periodUnit: "d" });
    }
  });
});

describe("closed fronted-recipient scopes compose as separate inputs", () => {
  it.each([2, 4, 8])("keeps every authored recipient in a %s-member sequence", count => {
    const source = Array.from({ length: count }, (_, i) => i % 2
      ? "right ear: 2 drops once daily" : "left ear: 1 drop twice daily").join("; ");
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(count);
      for (let i = 0; i < count; i++) {
        const right = i % 2 !== 0;
        expect(rows[i].target?.text).toBe(right ? "right ear" : "left ear");
        expect(rows[i].amounts[0]?.quantity).toMatchObject({ value: right ? 2 : 1, unit: "drop" });
        expect(rows[i].schedule?.recurrence?.frequency).toBe(right ? 1 : 2);
      }
    }
  });

  it("uses the registered Site identity rather than the spelling of the built-in anatomy", () => {
    const options = { siteCodeMap: {
      "study ear A": { text: "study ear A", coding: { code: "ear-a", display: "Study ear A" } },
      "study ear B": { text: "study ear B", coding: { code: "ear-b", display: "Study ear B" } }
    } };
    const parsed = parseSig("study ear A: 1 drop twice daily; study ear B: 2 drops once daily", options);
    for (const wire of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
      expect(rows.map(r => [r.target?.coding?.[0]?.code, r.amounts[0]?.quantity?.value]))
        .toEqual([["ear-a", 1], ["ear-b", 2]]);
    }
  });
});
