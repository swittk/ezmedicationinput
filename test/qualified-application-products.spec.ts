import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";
import { AdviceArgumentRole } from "../src/types";

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
}

describe("qualified application products", () => {
  it.each([
    ["another cream", "affected area", "ครีมอีกตัว"],
    ["another ointment", "skin", "ขี้ผึ้งอีกตัว"],
    ["this gel", "the wound", "เจลนี้"],
    ["the other cream", "affected area", "ครีมอีกตัว"],
    ["a different cream", "skin", "ครีมชนิดอื่น"],
    ["another product", "affected area", "ผลิตภัณฑ์อีกตัว"]
  ])("keeps %s distinct from the measured product", (product, site, thai) => {
    const application = "Apply " + product + " gently to " + site;
    const args = parseClauseSign(application).synsem.valence.instructionActions![0].args;
    expect(args[0].components?.[0]).toMatchObject({ role: "head", coding: { code: expect.any(String) } });
    expect(args[0].coding).toBeUndefined();
    expect(args[0].text).toBe(product);
    expect(args[1].role).toBe("manner");
    expect(args[2].role).toBe("site");
    for (const view of views(parseSig("Apply 1 g cream BID; " + application))) {
      const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
      expect(rows[1].amounts ?? []).toHaveLength(0);
      expect(rows[1].schedule?.recurrence?.frequency).toBeUndefined();
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain(product + " gently");
      expect(en.split("1 g")).toHaveLength(2);
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split(thai + "เบา")).toHaveLength(2);
    }
  });

  it.each([
    ["Apply another cream gently", "ทาครีมอีกตัวเบา"],
    ["Do not apply another cream gently", "ห้ามทาครีมอีกตัวเบา"],
    ["ทาขี้ผึ้งอีกตัวเบาๆ", "ทาขี้ผึ้งอีกตัวเบา"]
  ])("retains the whole instruction in %s", (source, expected) => {
    for (const view of views(parseSig(source))) {
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain(expected);
    }
  });

  it("keeps an unmarked target after the selected product and manner", () => {
    const source = "ทาครีมอีกตัวเบาๆ บริเวณที่มีอาการ";
    const args = parseClauseSign(source).synsem.valence.instructionActions![0].args;
    expect(args.map(arg => arg.role)).toEqual(["material", "manner", "site"]);
    for (const arg of args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    for (const view of views(parseSig(source))) {
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/another cream gently.*affected area/u);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/ครีมอีกตัวเบา.*บริเวณที่มีอาการ/u);
    }
  });

  it("retains a measured nominal's localized head and its one quantity", () => {
    for (const view of views(parseSig("Apply 1 g of another cream gently to the wound"))) {
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ครีมอีกตัวเบา");
      expect(th.split("1 g")).toHaveLength(2);
      expect(th).toContain("แผล");
    }
  });

  it("keeps an authored unregistered name without inventing a code", () => {
    const parsed = parseSig("Apply 1 g cream BID; apply another Zorbix gently to affected area");
    const arg = parsed.meta.canonical.clauses[1].instructionGraph?.actions[0].args[0];
    expect(arg?.text).toBe("another Zorbix");
    expect(arg?.coding).toBeUndefined();
    expect(arg?.components?.[0].coding).toBeUndefined();
    for (const view of views(parsed))
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toContain("another Zorbix");
  });

  it("prefers a complete caller nominal over a registered product inside it", () => {
    const options = { instructionConceptMap: { "another cream": { code: "clinic", role: AdviceArgumentRole.Material,
      display: "Clinic cream", i18n: { en: "Clinic cream", th: "ครีมคลินิก" } } } };
    const parsed = parseSig("Apply another cream gently to skin", options);
    const arg = parsed.meta.canonical.clauses[0].instructionGraph?.actions[0].args[0];
    expect(arg?.conceptId).toBe("clinic");
    expect(arg?.i18n?.th).toBe("ครีมคลินิก");
    expect(arg?.components).toBeUndefined();
  });
});
