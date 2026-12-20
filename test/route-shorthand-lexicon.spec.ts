import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2 };

function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
}

function checkRoute(source: string, code: string, text: string, rendered: string) {
  for (const dosage of views(source)) {
    const saved = structuredClone(dosage);
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].route).toMatchObject({ text, coding: [{ code }] });
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(formatSig(dosage, "long", { realizationMode: "normalized" })).toContain(rendered);
    expect(dosage).toStrictEqual(saved);
  }
}

describe("registered route shorthands keep their cadence", () => {
  it.each([
    ["Give 5 mL NGT BID", "127492001", "nasogastric", "nasogastric"],
    ["Give 5 mL PEG BID", "127490009", "gastrostomy", "gastrostomy"],
    ["Instill 1 drop OT BID", "10547007", "otic", "in the ear"],
    ["Insert 1 pessary VAG BID", "16857009", "vaginal", "vaginally"]
  ])("reads %s as a route with cadence", (source, code, text, rendered) => {
    checkRoute(source, code, text, rendered);
  });

  it("keeps clock slots beside a shorthand route", () => {
    for (const dosage of views("Give 5 mL NGT BID")) {
      expect(nextDueDoses(dosage, query)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
      ]);
    }
  });

  it("matches the registered full route forms", () => {
    checkRoute("Give 5 mL nasogastric BID", "127492001", "nasogastric", "nasogastric");
    checkRoute("Instill 1 drop otic BID", "10547007", "otic", "in the ear");
  });

  it.each([
    ["nasogastric", "127492001"], ["gastrostomy", "127490009"], ["jejunostomy", "127491008"]
  ])("retains the complete %s tube route and cadence", (route, code) => {
    for (const phrase of ["5 mL via " + route + " tube", "via " + route + " tube 5 mL"]) {
      const parsed = parseSig("Give " + phrase + " twice daily");
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const [row] = importCanonicalCourse(view).stages[0].administrations;
        expect(row.route?.coding?.[0].code).toBe(code);
        expect(row.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
        expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      }
    }
  });

  it("preserves the authored spelling in source evidence", () => {
    const parsed = parseSig("Give 5 mL NGT BID");
    expect(JSON.stringify(parsed)).toContain("NGT");
    expect(parsed.leftoverText ?? "").not.toContain("NGT");
  });

  it("does not change already registered common routes", () => {
    for (const [source, code] of [["Give 5 mL PO BID", "26643006"],
      ["Inject 10 units SC BID", "34206005"], ["Take 1 tablet SL BID", "37839007"]] as const) {
      const rows = importCanonicalCourse(views(source)[0]).stages.flatMap(stage => stage.administrations);
      expect(rows[0].route?.coding?.[0]?.code).toBe(code);
      expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
    }
  });
});
