import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatCanonicalCourse, formatSig, importCanonicalCourse,
  parseSig, projectCanonicalCourse, RouteCode,
  type FhirDosage, type FhirR6DosageInstruction
} from "../src/index";
import { DOSAGE_DOSE_ALLOCATION_EXTENSION_URL } from "../src/fhir";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { AdviceArgumentRole, AdviceForce } from "../src/types";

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
      bothEn: "Instill 1 drop each in both eyes twice daily.",
      eachTh: "หยอดตาข้างละ 1 หยด วันละ 2 ครั้ง.",
      bothTh: "หยอดตาทั้งสองข้าง ข้างละ 1 หยด วันละ 2 ครั้ง."
    },
    {
      sig: "Instill 1 drop into each ear twice daily", method: "Instill", site: "both ears", unit: "drop",
      siteCode: "34338003",
      route: RouteCode["Otic route"], eachEn: "Instill 1 drop twice daily in each ear.",
      bothEn: "Instill 1 drop each in both ears twice daily.",
      eachTh: "หยอดหูข้างละ 1 หยด วันละ 2 ครั้ง.",
      bothTh: "หยอดหูทั้งสองข้าง ข้างละ 1 หยด วันละ 2 ครั้ง."
    },
    {
      sig: "Spray 1 spray into each nostril twice daily", method: "Spray", site: "both nostrils", unit: "spray",
      siteCode: "244506005",
      route: RouteCode["Nasal route"], eachEn: "Spray 1 spray twice daily into each nostril.",
      bothEn: "Spray 1 spray each into both nostrils twice daily.",
      eachTh: "พ่นเข้ารูจมูกข้างละ 1 ครั้ง วันละ 2 ครั้ง.",
      bothTh: "พ่นเข้ารูจมูกทั้งสองข้าง ข้างละ 1 ครั้ง วันละ 2 ครั้ง."
    },
    ...([
      ["knees", "เข่า", "36701003"],
      ["elbows", "ข้อศอก", "127949000:272741003=51440002"],
      ["ankles", "ข้อเท้า", "69948000"],
      ["breasts", "เต้านม", "63762007"]
    ] as const).map(([site, thai, siteCode]) => ({
      sig: `Apply 1 pump to each of the ${site} twice daily`, method: "Apply", site: `both ${site}`,
      unit: "pump", siteCode, route: RouteCode["Topical route"],
      eachEn: `Apply 1 pump twice daily to each ${site.slice(0, -1)}.`,
      bothEn: `Apply 1 pump each to both ${site} twice daily.`,
      eachTh: `ทาบริเวณ${thai}ข้างละ 1 ปั๊ม วันละ 2 ครั้ง.`,
      bothTh: `ทาบริเวณ${thai}ทั้งสองข้าง ข้างละ 1 ปั๊ม วันละ 2 ครั้ง.`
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
          .toBe("Instill a total of 1 drop twice daily in both eyes.");
        expect(formatSig(input, "long", { locale: "th", pairedSiteWording: "both" }))
          .toBe("หยอดตาทั้งสองข้าง รวมครั้งละ 1 หยด วันละ 2 ครั้ง.");
        expect(calculateTotalUnits({ dosage: input, ...supplyWindow }).totalUnits).toBe(4);
      }
    }
    const unilateral = parseSig("1 drop OD BID").fhir;
    expect(formatSig(unilateral, "long", { locale: "en", pairedSiteWording: "both" }))
      .toBe("Instill 1 drop twice daily in the right eye.");
    expect(formatSig(unilateral, "long", { locale: "th", pairedSiteWording: "both" }))
      .toBe("หยอดตาขวา ครั้งละ 1 หยด วันละ 2 ครั้ง.");
  });

  it.each([
    ["Apply 1 g per knee to both knees twice daily", 8],
    ["ทาเข่าข้างละ 1 กรัม วันละ 2 ครั้ง", 8],
    ["Apply 1 g to both knees twice daily", 4],
    ["Apply a total of 1 pump twice daily to both knees", 4]
  ] as const)("preserves the two-day quantity in both languages for %s", (source, expected) => {
    const order = parseSig(source);
    for (const dosage of [order.fhir, order.fhirNext]) {
      expect(calculateTotalUnits({ dosage, ...supplyWindow }).totalUnits).toBe(expected);
      for (const locale of ["en", "th"]) for (const pairedSiteWording of ["both", "each"] as const) {
        const label = formatSig(dosage, "long", { locale, pairedSiteWording, realizationMode: "normalized" });
        expect(calculateTotalUnits({ dosage: parseSig(label, { locale }).fhirNext, ...supplyWindow }).totalUnits).toBe(expected);
      }
    }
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
    const expected = "หยอดวันละ 2 ครั้ง ที่ตาทั้งสองข้าง ข้างละ 1 หยด.";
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
      "พ่นวันละ 2 ครั้ง เข้ารูจมูกทั้งสองข้าง ข้างละ 1 ครั้ง."],
    ["Apply 1 pump to both knees twice daily", "both knees", "pump", RouteCode["Topical route"],
      "ทาวันละ 2 ครั้ง บริเวณเข่าทั้งสองข้าง ข้างละ 1 ปั๊ม."]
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

  it.each([
    ["both knees", "Apply", "pump", RouteCode["Topical route"], "Apply 1 pump each gently twice daily to both knees.",
      "Apply a total of 1 pump gently twice daily to both knees.", "ทาเบาๆ วันละ 2 ครั้ง บริเวณเข่าทั้งสองข้าง ข้างละ 1 ปั๊ม."],
    ["both nostrils", "Spray", "spray", RouteCode["Nasal route"], "Spray 1 spray each gently twice daily into both nostrils.",
      "Spray a total of 1 spray gently twice daily into both nostrils.", "พ่นเบาๆ วันละ 2 ครั้ง เข้ารูจมูกทั้งสองข้าง ข้างละ 1 ครั้ง."]
  ] as const)("keeps the dose for each of %s beside an instruction's manner", (site, method, unit, route, each, total, thai) => {
    const span = { start: 0, end: 1 };
    const graph = buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", primaryAdministrationSpan: span,
      actions: [{ force: AdviceForce.Instruction, span, sourceText: "",
        predicate: { lemma: method.toLowerCase(), semanticClass: "administration" },
        args: [{ role: AdviceArgumentRole.Amount, text: `1 ${unit}`, quantity: { value: 1, unit } },
          { role: AdviceArgumentRole.Manner, text: "gently", normalized: "gently", i18n: { th: "เบาๆ" } }] }] })!;
    for (const allocation of ["per-target", "total"] as const) {
      const [r5] = pairedWireInputs(site, method, unit, route, allocation);
      const fresh = { ...r5, extension: [graph] };
      for (const input of [fresh, projectCanonicalCourse(importCanonicalCourse(fresh)).fhirNext]) {
        expect(calculateTotalUnits({ dosage: input, ...supplyWindow }).totalUnits).toBe(allocation === "total" ? 4 : 8);
        expect(formatSig(input, "long", { locale: "en", pairedSiteWording: "both" })).toBe(allocation === "total" ? total : each);
        const label = formatSig(input, "long", { locale: "th", pairedSiteWording: "both" });
        if (allocation === "total") expect(label).not.toContain("ข้างละ");
        else {
          expect(label).toBe(thai);
          expect(importCanonicalCourse(parseSig(label, { locale: "th" }).fhir).stages[0].administrations[0])
            .toMatchObject({ doseAllocation: "per-target", amounts: [{ quantity: { value: 1, unit } }] });
        }
      }
    }
  });

  it.each([
    ["both knees only", "Apply", "pump", RouteCode["Topical route"],
      "ทาเฉพาะบริเวณเข่าข้างละ 1 ปั๊ม วันละ 2 ครั้ง.", "ทาเฉพาะบริเวณเข่าทั้งสองข้าง ข้างละ 1 ปั๊ม วันละ 2 ครั้ง."],
    ["both elbows only", "Apply", "pump", RouteCode["Topical route"],
      "ทาเฉพาะบริเวณข้อศอกข้างละ 1 ปั๊ม วันละ 2 ครั้ง.", "ทาเฉพาะบริเวณข้อศอกทั้งสองข้าง ข้างละ 1 ปั๊ม วันละ 2 ครั้ง."],
    ["both eyes only", "Instill", "drop", RouteCode["Ophthalmic route"],
      "หยอดเฉพาะตาข้างละ 1 หยด วันละ 2 ครั้ง.", "หยอดเฉพาะตาทั้งสองข้าง ข้างละ 1 หยด วันละ 2 ครั้ง."],
    ["both nostrils only", "Spray", "spray", RouteCode["Nasal route"],
      "พ่นเข้าเฉพาะรูจมูกข้างละ 1 ครั้ง วันละ 2 ครั้ง.", "พ่นเข้าเฉพาะรูจมูกทั้งสองข้าง ข้างละ 1 ครั้ง วันละ 2 ครั้ง."]
  ] as const)("keeps the focus, dose and supply for %s", (site, method, unit, route, each, both) => {
    for (const input of pairedWireInputs(site, method, unit, route, "per-target")) {
      expect(calculateTotalUnits({ dosage: input, ...supplyWindow }).totalUnits).toBe(8);
      for (const [pairedSiteWording, expected] of [["each", each], ["both", both]] as const) {
        expect(formatSig(input, "long", { locale: "th", pairedSiteWording })).toBe(expected);
        for (const locale of ["en", "th"] as const) for (const sitePlacement of [undefined, "trailing"] as const) {
          const label = formatSig(input, "long", { locale, pairedSiteWording, sitePlacement });
          expect(label).toMatch(locale === "en" ? /\bonly\b/u : /เฉพาะ/u);
          const reparsed = importCanonicalCourse(parseSig(label, { locale }).fhir);
          expect(reparsed.stages[0].administrations[0]).toMatchObject({
            target: { text: site }, targetCount: 2, doseAllocation: "per-target",
            amounts: [{ quantity: { value: 1, unit } }], schedule: { recurrence: repeat }
          });
          expect(calculateTotalUnits({ dosage: reparsed, ...supplyWindow }).totalUnits).toBe(8);
        }
      }
    }
    for (const input of pairedWireInputs(site, method, unit, route, "total")) {
      expect(calculateTotalUnits({ dosage: input, ...supplyWindow }).totalUnits).toBe(4);
      for (const pairedSiteWording of ["each", "both"] as const) {
        const label = formatSig(input, "long", { locale: "th", pairedSiteWording });
        expect(label).toContain("เท่านั้น");
        expect(label).not.toContain("ข้างละ");
      }
    }
  });

  it.each([
    ["ทาบริเวณเข่าทั้งสองข้างเท่านั้น ข้างละ 1 ปั๊ม วันละ 2 ครั้ง", "both knees only", "pump"],
    ["ทาเข่าทั้งสองข้างเท่านั้น ข้างละ 1 ปั๊ม วันละ 2 ครั้ง", "both knees only", "pump"],
    ["ทาเฉพาะที่ข้อศอกทั้งสองข้าง ข้างละ 1 ปั๊ม วันละ 2 ครั้ง", "both elbows only", "pump"],
    ["หยอดตาทั้งสองข้างเท่านั้น ข้างละ 1 หยด วันละ 2 ครั้ง", "both eyes only", "drop"],
    ["พ่นเข้ารูจมูกทั้งสองข้างเท่านั้น ข้างละ 1 ครั้ง วันละ 2 ครั้ง", "both nostrils only", "spray"],
    ["พ่นจมูกทั้งสองข้าง ข้างละ 1 ครั้ง วันละ 2 ครั้ง", "both nostrils", "spray"]
  ])("reads the per-side dose in %s", (sig, site, unit) => {
    const course = importCanonicalCourse(parseSig(sig, { locale: "th" }).fhir);
    expect(course.stages[0].administrations[0]).toMatchObject({
      target: { text: site }, targetCount: 2, doseAllocation: "per-target",
      amounts: [{ quantity: { value: 1, unit } }], schedule: { recurrence: repeat }
    });
    expect(calculateTotalUnits({ dosage: course, ...supplyWindow }).totalUnits).toBe(8);
  });

  it("states a rich action's dose once whether or not a native course gives the site count", () => {
    const span = { start: 0, end: 1 };
    for (const graphSite of [true, false]) for (const allocation of ["per-target", "total"] as const) {
      const graph = buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", primaryAdministrationSpan: span,
        actions: [{ force: AdviceForce.Instruction, span, sourceText: "",
          predicate: { lemma: "apply", semanticClass: "administration" },
          args: [{ role: AdviceArgumentRole.Amount, text: "1 pump", quantity: { value: 1, unit: "pump" } },
            { role: AdviceArgumentRole.Manner, text: "gently", normalized: "gently", i18n: { th: "เบาๆ" } },
            ...(graphSite ? [{ role: AdviceArgumentRole.Site, text: "both knees", normalized: "both knees" }] : [])] }] })!;
      const [r5] = pairedWireInputs("both knees", "Apply", "pump", RouteCode["Topical route"], allocation);
      const counted = importCanonicalCourse({ ...r5, extension: [graph] });
      const uncounted = structuredClone(counted);
      delete uncounted.stages[0].administrations[0].targetCount;
      const perSide = allocation === "per-target";
      for (const course of [counted, uncounted]) {
        expect(calculateTotalUnits({ dosage: course, ...supplyWindow }).totalUnits).toBe(perSide ? 8 : 4);
        expect(formatCanonicalCourse(course, "long", { locale: "th", pairedSiteWording: "both" })).toBe(perSide
          ? "ทาเบาๆ วันละ 2 ครั้ง บริเวณเข่าทั้งสองข้าง ข้างละ 1 ปั๊ม."
          : "ทารวมครั้งละ 1 ปั๊มเบาๆ วันละ 2 ครั้ง บริเวณเข่าทั้งสองข้าง.");
        expect(formatCanonicalCourse(course, "long", { locale: "th", pairedSiteWording: "each" })).toBe(perSide
          ? "ทาเบาๆ วันละ 2 ครั้ง บริเวณเข่าข้างละ 1 ปั๊ม."
          : "ทารวมครั้งละ 1 ปั๊มเบาๆ วันละ 2 ครั้ง บริเวณเข่าทั้งสองข้าง.");
        expect(formatCanonicalCourse(course, "long", { locale: "en", pairedSiteWording: "both" })).toBe(perSide
          ? "Apply 1 pump each gently twice daily to both knees." : "Apply a total of 1 pump gently twice daily to both knees.");
      }
    }
  });
});
