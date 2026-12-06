import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse } from "../src/index";
import type { FhirDosage } from "../src/types";

const ROUTE_SYSTEM = "http://terminology.hl7.org/CodeSystem/v3-RouteOfAdministration";
const NCI_SYSTEM = "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl";
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
const due = ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
  "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"];

describe("coded administration technique realization", () => {
  it.each([false, true])("keeps source and fresh swish-spit wording equivalent (scheduled: %s)", scheduled => {
    const source = "Swish 10 mL for 30 seconds and spit out" + (scheduled ? " twice daily" : "");
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(course.stages[0].administrations[0].syntax?.administrationTechnique).toBe("swish-spit");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Swish 10 mL for 30 seconds" + (scheduled ? " twice daily" : "") + " and spit out.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("กลั้วปาก 10 มิลลิลิตร นาน 30 วินาที" + (scheduled ? " วันละ 2 ครั้ง" : "") + " และบ้วนทิ้ง.");
      expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" }))
        .toBe("10 mL swish and spit" + (scheduled ? " BID" : ""));
      expect(formatSig(input, "short", { locale: "th", realizationMode: "normalized" }))
        .toBe("10 มล. กลั้วปากแล้วบ้วนทิ้ง" + (scheduled ? " วันละ 2 ครั้ง" : ""));
      const projected = projectCanonicalCourse(course);
      for (const row of [projected.fhir[0], projected.fhirNext.step[0].component[0]]) {
        expect(row.route?.coding).toEqual(expect.arrayContaining([
          expect.objectContaining({ system: ROUTE_SYSTEM, code: "SWISHSPIT" }),
          expect.objectContaining({ system: NCI_SYSTEM, code: "C38302" })
        ]));
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 10, unit: "mL" });
      }
      if (scheduled) {
        expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(due);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 40, unit: "mL" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["r5", "r6"] as const)("renders a code-only %s technique and preserves the complete supplied route", version => {
    const annotation = { url: "urn:clinic:technique-note", valueString: "Retain this instruction." };
    const row: FhirDosage = {
      id: "rinse-dose",
      route: {
        id: "rinse-route", text: "Clinic retained route label", extension: [annotation],
        _text: { id: "route-text", extension: [annotation] },
        coding: [
          { id: "technique-code", system: ROUTE_SYSTEM, version: "2018-08-12", code: "SWISHSPIT",
            userSelected: true, extension: [annotation], _code: { extension: [annotation] } },
          { system: "urn:clinic:route", code: "rinse-then-discard", display: "Clinic route", extension: [annotation] }
        ]
      },
      extension: [annotation],
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL", system: "http://unitsofmeasure.org", code: "mL" } }],
      timing: { repeat: { frequency: 2, period: 1, periodUnit: "d" } }
    };
    const input = version === "r5" ? row : { step: [{ component: [row] }] };
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    const administration = course.stages[0].administrations[0];
    expect(administration.route).toEqual(row.route);
    expect(administration.syntax?.administrationTechnique).toBe("swish-spit");
    expect(administration.syntax?.instructionGraph).toBeUndefined();
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Swish 10 mL twice daily and spit out.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("กลั้วปากครั้งละ 10 มิลลิลิตร วันละ 2 ครั้ง แล้วบ้วนทิ้ง.");
    expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" })).toBe("10 mL swish and spit 2x/d");
    expect(formatSig(input, "short", { locale: "th", realizationMode: "normalized" })).toBe("10 มล. กลั้วปากแล้วบ้วนทิ้ง วันละ 2 ครั้ง");
    const projected = projectCanonicalCourse(course);
    for (const retained of [projected.fhir[0], projected.fhirNext.step[0].component[0]]) {
      expect(retained.route).toEqual(row.route);
      expect(retained.extension).toContainEqual(annotation);
      expect(retained.doseAndRate?.[0].doseQuantity).toEqual(row.doseAndRate![0].doseQuantity);
      expect(retained.timing?.repeat).toMatchObject(row.timing!.repeat!);
    }
    expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(due);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 40, unit: "mL" });
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each(["r5", "r6"] as const)("keeps a separate physical route beside the %s swish-and-swallow code", version => {
    const row: FhirDosage = {
      route: { text: "by mouth", coding: [
        { system: NCI_SYSTEM, code: "C38303" },
        { system: "http://snomed.info/sct", code: "26643006" }
      ] },
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }]
    };
    const input = version === "r5" ? row : { step: [{ component: [row] }] };
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    expect(course.stages[0].administrations[0].syntax).toMatchObject({
      administrationTechnique: "swish-swallow", route: { code: "26643006" }
    });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/^Swish .*and swallow\.$/);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("แล้วกลืน");
    const projected = projectCanonicalCourse(course);
    expect(projected.fhir[0].route).toEqual(row.route);
    expect(projected.fhirNext.step[0].component[0].route).toEqual(row.route);
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each([
    [ROUTE_SYSTEM, "SWISHSPIT", "swish-spit", "Swish the medication and spit out.", "กลั้วปากยา แล้วบ้วนทิ้ง."],
    [NCI_SYSTEM, "C38302", "swish-spit", "Swish the medication and spit out.", "กลั้วปากยา แล้วบ้วนทิ้ง."],
    [ROUTE_SYSTEM, "SWISHSWAL", "swish-swallow", "Swish the medication and swallow.", "กลั้วปากยา แล้วกลืน."],
    [NCI_SYSTEM, "C38303", "swish-swallow", "Swish the medication and swallow.", "กลั้วปากยา แล้วกลืน."],
    [ROUTE_SYSTEM, "OCDRESTA", "occlusive-dressing", "Apply the medication and cover with an occlusive dressing.", "ทาแล้วปิดคลุมด้วยแผ่นปิดแบบทึบ."]
  ] as const)("expresses %s %s without fabricating a dose or cadence", (system, code, kind, english, thai) => {
    const row = { route: { coding: [{ system, code }] } };
    const before = JSON.stringify(row), course = importCanonicalCourse(row);
    expect(course.stages[0].administrations[0].syntax?.administrationTechnique).toBe(kind);
    expect(formatSig(row, "long", { locale: "en", realizationMode: "normalized" })).toBe(english);
    expect(formatSig(row, "long", { locale: "th", realizationMode: "normalized" })).toBe(thai);
    const projected = projectCanonicalCourse(course);
    for (const retained of [projected.fhir[0], projected.fhirNext.step[0].component[0]]) {
      expect(retained.route).toEqual(row.route);
      expect(retained.doseAndRate).toBeUndefined();
      expect(retained.timing).toBeUndefined();
    }
    expect(JSON.stringify(row)).toBe(before);
  });

  it.each([
    { coding: [{ system: "urn:clinic:route", code: "SWISHSPIT", display: "Swish and spit out" }] },
    { text: "swish and spit, oromucosal" },
    { coding: [{ system: NCI_SYSTEM, code: "unrecognized", display: "Swish and spit out" }] }
  ])("retains an uncoded or foreign route without assigning a technique: %j", route => {
    const row = { route }, before = JSON.stringify(row), course = importCanonicalCourse(row);
    expect(course.stages[0].administrations[0].syntax?.administrationTechnique).toBeUndefined();
    const projected = projectCanonicalCourse(course);
    expect(projected.fhir[0].route).toEqual(route);
    expect(projected.fhirNext.step[0].component[0].route).toEqual(route);
    expect(JSON.stringify(row)).toBe(before);
  });
});
