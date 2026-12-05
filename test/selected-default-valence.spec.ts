import { describe, expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { parseSig, formatSig } from "../src/index";
import { EventTiming, RouteCode, type ParseOptions } from "../src/types";

describe("selected clause context defaults before projection", () => {
  const fixtures: Array<{ source: string; options?: ParseOptions; route: RouteCode;
    dose?: { value: number; unit: string } }> = [
    { source: "Take 2", options: { context: { dosageForm: "tablet" } },
      route: RouteCode["Oral route"], dose: { value: 2, unit: "tab" } },
    { source: "1x3 OD", options: { context: { dosageForm: "eye drops, solution" } },
      route: RouteCode["Ophthalmic route"], dose: { value: 1, unit: "drop" } },
    { source: "po tid", options: { context: { dosageForm: "tablet" }, assumeSingleDiscreteDose: true },
      route: RouteCode["Oral route"], dose: { value: 1, unit: "tab" } },
    { source: "Apply cream", route: RouteCode["Topical route"] },
    { source: "Apply", options: { context: { dosageForm: "eye drops, solution" } },
      route: RouteCode["Ocular route (qualifier value)"] }
  ];
  it.each(fixtures)("selects context and lexical defaults in SYNSEM: $source", ({ source, options, route, dose }) => {
    const sign = parseClauseSign(source, options)!;
    expect(sign.synsem.head.route?.code).toBe(route);
    if (dose) expect(sign.synsem.head.dose).toMatchObject(dose);
    if (options?.assumeSingleDiscreteDose)
      expect(sign.synsem.head.dose).toMatchObject({ defaulted: true, defaultedUnit: "tab" });
    const parsed = parseSig(source, options);
    expect(parsed.meta.canonical.clauses[0].route?.code).toBe(route);
    if (dose) expect(parsed.meta.canonical.clauses[0].dose).toMatchObject(dose);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)])
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
          .toBe(formatSig(parsed.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }));
  });

  it("selects configured meal defaults before canonical lowering", () => {
    const sign = parseClauseSign("1x2 po ac", { smartMealExpansion: true })!;
    expect(sign.synsem.head.schedule?.when).toEqual([
      EventTiming["Before Breakfast"], EventTiming["Before Dinner"]
    ]);
  });

  it("retains explicit alternate routes and does not invent a non-discrete amount", () => {
    const explicit = parseClauseSign("1 tablet SL", { context: { dosageForm: "tablet" } })!;
    expect(explicit.synsem.head.route?.code).toBe(RouteCode["Sublingual route"]);
    expect(explicit.warnings ?? []).not.toContainEqual(expect.stringContaining("conflicts"));
    const unmeasured = parseClauseSign("po tid", {
      context: { defaultUnit: "mg" }, assumeSingleDiscreteDose: true
    })!;
    expect(unmeasured.synsem.head.dose?.value).toBeUndefined();
    expect(unmeasured.synsem.head.dose?.defaulted).toBeUndefined();
  });
});
