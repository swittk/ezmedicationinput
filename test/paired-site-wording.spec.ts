import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatCanonicalCourse, formatSig, importCanonicalCourse,
  parseSig, parseSigAsync, projectCanonicalCourse, RouteCode,
  type FhirDosage, type FhirR6DosageInstruction
} from "../src/index";
import { DOSAGE_DOSE_ALLOCATION_EXTENSION_URL } from "../src/fhir";
import { BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL } from "../src/body-site-target";
import type { BodySiteDefinition } from "../src/types";

const repeat = { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day };
const supplyWindow = {
  durationValue: 2, durationUnit: "d", from: "2026-01-05T00:00:00Z",
  orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC"
};

function pairedWireInputs(siteText: string, methodText: string, unit: string, routeCode: RouteCode,
  allocation: "total" | "per-target" | undefined) {
  const site = { text: siteText };
  const route = { coding: [{ system: "http://snomed.info/sct", code: routeCode }] };
  const method = { text: methodText };
  const timing = { repeat };
  const doseAndRate = [{ doseQuantity: { value: 1, unit } }];
  const modifierExtension = allocation === undefined ? undefined : [{
    url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: allocation
  }];
  const r5: FhirDosage = { site, route, method, timing, doseAndRate, modifierExtension };
  const r6: FhirR6DosageInstruction = { step: [{ component: [{
    site: { concept: site }, route, method, timing, doseAndRate, modifierExtension
  }] }] };
  return [r5, r6] as const;
}

describe("paired-site wording", () => {
  it.each([
    {
      sig: "1 drop OU BID", method: "Instill", site: "both eyes", unit: "drop",
      siteCode: "40638003",
      route: RouteCode["Ophthalmic route"], eachEn: "Instill 1 drop twice daily in each eye.",
      bothEn: "Instill 1 drop twice daily in both eyes (dose per eye).",
      eachTh: "หยอดตาข้างละ 1 หยด วันละ 2 ครั้ง.",
      bothTh: "หยอดตาข้างละ 1 หยด ให้ครบทั้งสองข้าง วันละ 2 ครั้ง."
    },
    {
      sig: "Instill 1 drop into each ear twice daily", method: "Instill", site: "both ears", unit: "drop",
      siteCode: "34338003",
      route: RouteCode["Otic route"], eachEn: "Instill 1 drop twice daily in each ear.",
      bothEn: "Instill 1 drop twice daily in both ears (dose per ear).",
      eachTh: "หยอดหูข้างละ 1 หยด วันละ 2 ครั้ง.",
      bothTh: "หยอดหูข้างละ 1 หยด ให้ครบทั้งสองข้าง วันละ 2 ครั้ง."
    },
    {
      sig: "Spray 1 spray into each nostril twice daily", method: "Spray", site: "both nostrils", unit: "spray",
      siteCode: "244506005",
      route: RouteCode["Nasal route"], eachEn: "Spray 1 spray twice daily into each nostril.",
      bothEn: "Spray 1 spray twice daily into both nostrils (dose per nostril).",
      eachTh: "พ่นเข้ารูจมูกข้างละ 1 ครั้ง วันละ 2 ครั้ง.",
      bothTh: "พ่นเข้ารูจมูกข้างละ 1 ครั้ง ให้ครบทั้งสองข้าง วันละ 2 ครั้ง."
    },
    ...([
      ["knees", "knee", "เข่า", "36701003"],
      ["elbows", "elbow", "ข้อศอก", "127949000:272741003=51440002"],
      ["ankles", "ankle", "ข้อเท้า", "69948000"],
      ["breasts", "breast", "เต้านม", "63762007"]
    ] as const).map(([site, side, thai, siteCode]) => ({
      sig: `Apply 1 pump to each of the ${site} twice daily`, method: "Apply", site: `both ${site}`,
      unit: "pump", siteCode, route: RouteCode["Topical route"],
      eachEn: `Apply 1 pump twice daily to each of the ${site}.`,
      bothEn: `Apply 1 pump twice daily to both ${site} (dose per ${side}).`,
      eachTh: `ทาบริเวณ${thai}ข้างละ 1 ปั๊ม วันละ 2 ครั้ง.`,
      bothTh: `ทาบริเวณ${thai}ข้างละ 1 ปั๊ม ให้ครบทั้งสองข้าง วันละ 2 ครั้ง.`
    }))
  ])("names $site explicitly without changing its dose", fixture => {
    const parsed = parseSig(fixture.sig);
    const native = importCanonicalCourse(parsed.fhir);
    const [r5, r6] = pairedWireInputs(fixture.site, fixture.method, fixture.unit, fixture.route, "per-target");
    expect(formatCanonicalCourse(native, "long", { locale: "en", pairedSiteWording: "both" }))
      .toBe(fixture.bothEn);
    for (const input of [native, r5, r6]) {
      const course = importCanonicalCourse(input);
      const before = structuredClone(projectCanonicalCourse(course));
      const administration = course.stages[0].administrations[0];
      expect(administration).toMatchObject({
        targetCount: 2, doseAllocation: "per-target",
        amounts: [{ quantity: { value: 1, unit: fixture.unit } }],
        route: { coding: [{ code: fixture.route }] }
      });
      for (const [locale, each, both] of [
        ["en", fixture.eachEn, fixture.bothEn], ["th", fixture.eachTh, fixture.bothTh]
      ] as const) {
        expect(formatSig(input, "long", { locale })).toBe(each);
        for (const [pairedSiteWording, expected] of [["each", each], ["both", both]] as const) {
          const generated = formatSig(input, "long", { locale, pairedSiteWording });
          expect(generated).toBe(expected);
          const reparsed = importCanonicalCourse(parseSig(generated, { locale }).fhir);
          expect(reparsed.stages).toHaveLength(1);
          expect(reparsed.stages[0].administrations).toHaveLength(1);
          expect(reparsed.stages[0].administrations[0]).toMatchObject({
            target: { text: fixture.site, coding: [{ code: fixture.siteCode }] },
            targetCount: 2, doseAllocation: "per-target",
            amounts: [{ quantity: { value: 1, unit: fixture.unit } }],
            route: { coding: [{ code: fixture.route }] },
            schedule: { recurrence: repeat }
          });
          expect(calculateTotalUnits({ dosage: reparsed, ...supplyWindow }).totalUnits).toBe(8);
        }
        expect(formatSig(input, "long", { locale, realizationMode: "roundtrip", pairedSiteWording: "both" }))
          .toBe(formatSig(input, "long", { locale, realizationMode: "roundtrip" }));
        expect(formatSig(input, "short", { locale, pairedSiteWording: "both" }))
          .toBe(formatSig(input, "short", { locale }));
      }
      expect(calculateTotalUnits({ dosage: input, ...supplyWindow }).totalUnits).toBe(8);
      expect(projectCanonicalCourse(importCanonicalCourse(input))).toEqual(before);
    }
  });

  it("retains total allocation in fresh inputs and leaves a unilateral site alone", () => {
    for (const allocation of [undefined, "total"] as const) {
      for (const input of pairedWireInputs("both eyes", "Instill", "drop", RouteCode["Ophthalmic route"], allocation)) {
        expect(importCanonicalCourse(input).stages[0].administrations[0].doseAllocation).toBe("total");
        expect(formatSig(input, "long", { locale: "en", pairedSiteWording: "both" }))
          .toBe("Instill 1 drop twice daily in both eyes.");
        expect(formatSig(input, "long", { locale: "th", pairedSiteWording: "both" }))
          .toBe("หยอดตาทั้งสองข้าง ครั้งละ 1 หยด วันละ 2 ครั้ง.");
        expect(calculateTotalUnits({ dosage: input, ...supplyWindow }).totalUnits).toBe(4);
      }
    }
    const unilateral = parseSig("1 drop OD BID").fhir;
    expect(formatSig(unilateral, "long", { locale: "en", pairedSiteWording: "both" }))
      .toBe("Instill 1 drop twice daily in the right eye.");
    expect(formatSig(unilateral, "long", { locale: "th", pairedSiteWording: "both" }))
      .toBe("หยอดตาขวา ครั้งละ 1 หยด วันละ 2 ครั้ง.");
  });

  it("reparses a bilateral metric total in both modes", () => {
    const inputs = pairedWireInputs("both elbows", "Apply", "g", RouteCode["Topical route"], "total");
    for (const input of inputs) {
      for (const locale of ["en", "th"] as const) {
        const each = formatSig(input, "long", { locale, pairedSiteWording: "each" });
        expect(formatSig(input, "long", { locale, pairedSiteWording: "both" })).toBe(each);
        const reparsed = importCanonicalCourse(parseSig(each, { locale }).fhir);
        expect(reparsed.stages[0].administrations[0]).toMatchObject({
          target: { text: "both elbows" }, targetCount: 2, doseAllocation: "total",
          amounts: [{ quantity: { value: 1, unit: "g" } }],
          route: { coding: [{ code: RouteCode["Topical route"] }] },
          schedule: { recurrence: repeat }
        });
        expect(calculateTotalUnits({ dosage: reparsed, ...supplyWindow }).totalUnits).toBe(4);
      }
    }
  });

  it("keeps the Thai dose qualifier with its amount in trailing placement and in custom defaults", () => {
    const input = parseSig("หยอดตาข้างละ 1 หยด วันละ 2 ครั้ง", { locale: "th" }).fhir;
    const expected = "หยอดวันละ 2 ครั้ง ที่ตาข้างละ 1 หยด ให้ครบทั้งสองข้าง.";
    let calls = 0;
    const text = formatSig(input, "long", { locale: "th-TH", sitePlacement: "trailing", pairedSiteWording: "both",
      i18n: { inherit: "th", formatLong: context => {
        calls++;
        expect(context.pairedSiteWording).toBe("both");
        expect(context.defaultText).toBe(expected);
        expect(context.formatDefault("long")).toBe(expected);
        return "[" + context.defaultText + "]";
      } } });
    expect(text).toBe("[" + expected + "]");
    expect(calls).toBe(1);
  });

  it.each([
    ["Spray 1 spray into each nostril twice daily", "both nostrils", "spray", RouteCode["Nasal route"],
      "พ่นวันละ 2 ครั้ง เข้ารูจมูกข้างละ 1 ครั้ง ให้ครบทั้งสองข้าง."],
    ["Apply 1 pump to both knees twice daily", "both knees", "pump", RouteCode["Topical route"],
      "ทาวันละ 2 ครั้ง บริเวณเข่าข้างละ 1 ปั๊ม ให้ครบทั้งสองข้าง."]
  ] as const)("reparses the explicit pair with Thai trailing placement: %s", (sig, site, unit, route, expected) => {
    const generated = formatSig(parseSig(sig).fhir, "long", {
      locale: "th", sitePlacement: "trailing", pairedSiteWording: "both"
    });
    expect(generated).toBe(expected);
    const reparsed = importCanonicalCourse(parseSig(generated, { locale: "th" }).fhir);
    expect(reparsed.stages[0].administrations[0]).toMatchObject({
      target: { text: site }, targetCount: 2, doseAllocation: "per-target",
      amounts: [{ quantity: { value: 1, unit } }], route: { coding: [{ code: route }] },
      schedule: { recurrence: repeat }
    });
  });
});


describe("selected site target count", () => {
  const SNOMED = "http://snomed.info/sct";
  const fixtures: Array<{ site: string; definition: BodySiteDefinition; count: number; explicitMarker: boolean }> = [
    { site: "bilateral eyes", definition: { text: "bilateral eyes", coding: { system: SNOMED, code: "40638003" } },
      count: 2, explicitMarker: false },
    { site: "bilateral eyes", definition: { text: "bilateral eyes", coding: { system: SNOMED, code: "40638003" },
      administrationTargetCount: 3 }, count: 3, explicitMarker: true },
    { site: "treated eyes", definition: { text: "both eyes", coding: { system: "urn:clinic:site", code: "treated-eyes" } },
      count: 2, explicitMarker: true },
    { site: "treated eyes", definition: { text: "both eyes" }, count: 2, explicitMarker: true }
  ];

  it.each(fixtures)("binds the provider's $site count $count before native compilation", fixture => {
    const source = "Instill 1 drop in " + fixture.site + " daily at 08:00 for 2 days";
    const options = { siteCodeMap: { [fixture.site]: fixture.definition } }, original = structuredClone(options);
    const parsed = parseSig(source, options), native = parsed.meta.canonical.course!;
    expect(parsed.meta.canonical.clauses[0].site?.administrationTargetCount).toBe(fixture.count);
    const countMarker = parsed.fhir[0].site?.extension?.find(extension =>
      extension.url === BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL);
    if (fixture.explicitMarker) expect(countMarker?.valueInteger).toBe(fixture.count);
    else expect(countMarker).toBeUndefined();
    for (const input of [native, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.targetCount).toBe(fixture.count);
      expect(member.doseAllocation).toBe("per-target");
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(member.target?.text).toBe(fixture.definition.text);
      expect(member.target?.coding?.[0]?.code).toBe(fixture.definition.coding?.code);
      expect(calculateTotalUnits({ dosage: input, ...supplyWindow })).toMatchObject({
        totalUnits: 2 * fixture.count, unit: "drop"
      });
      for (const locale of ["en", "th"] as const)
        expect(formatSig(input, "long", { locale })).toBe(formatSig(native, "long", { locale }));
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(original);
  });

  it("binds a code-only asynchronous site selection", async () => {
    const source = "Instill 1 drop in {eye} daily at 08:00 for 2 days";
    const requests: string[] = [];
    const parsed = await parseSigAsync(source, { siteCodeResolvers: async request => {
      requests.push(request.canonical ?? request.text);
      return { coding: { system: SNOMED, code: "40638003" } };
    } });
    expect(requests).toEqual(["eye"]);
    expect(parsed.meta.canonical.clauses[0].site?.administrationTargetCount).toBe(2);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.targetCount).toBe(2);
      expect(member.target?.coding).toContainEqual(expect.objectContaining({ code: "40638003" }));
      expect(calculateTotalUnits({ dosage: input, ...supplyWindow })).toMatchObject({ totalUnits: 4, unit: "drop" });
    }
  });

  it("retains independent code-only wire multiplicity and explicit unknown count data", () => {
    const countMarker = { url: BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL, valueInteger: 3,
      id: "authored-target-count", extension: [{ url: "urn:clinic:count-note", valueString: "three treatment sites" }] };
    for (const site of [
      { coding: [{ system: SNOMED, code: "40638003" }] },
      { coding: [{ system: "urn:clinic:site", code: "treatment-sites" }], extension: [countMarker] }
    ]) {
      const component: FhirDosage = { site, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
      const r6: FhirR6DosageInstruction = { step: [{ component: [{ ...component, site: { concept: site } }] }] };
      for (const input of [component, r6]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const member = course.stages[0].administrations[0];
        expect(member.targetCount).toBe(site.extension ? 3 : 2);
        expect(member.doseAllocation).toBe("total");
        expect(calculateTotalUnits({ dosage: input, ...supplyWindow })).toMatchObject({ totalUnits: 2, unit: "drop" });
        if (site.extension) expect(projectCanonicalCourse(course).fhir[0].site?.extension).toContainEqual(countMarker);
        expect(input).toStrictEqual(before);
      }
    }
  });
});
