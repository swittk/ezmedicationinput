import { describe, expect, it } from "vitest";
import { AdviceArgumentRole as Role, formatSig, importCanonicalCourse, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("application site with separate manner", () => {
  it.each([
    ["Reapply 1 g to the marked area gently", "marked area", "gently", "เบาๆ"],
    ["Reapply 1 g to the blue area gently twice daily", "blue area", "gently", "เบาๆ"],
    ["Reapply 1 g to the marked area thinly", "marked area", "thinly", "บางๆ"],
    ["Reapply 1 g to the marked area slowly with water", "marked area", "slowly", "ช้าๆ"],
    ["Apply 1 g to marked area slowly with water", "marked area", "slowly", "ช้าๆ"]
  ])("retains each authored span in %s", (source, name, manner, translation) => {
    const selected = parseClauseSign(source).synsem;
    const action = selected.valence.instructionActions![0];
    const target = action.args.find(arg => arg.role === Role.Site)!;
    const style = action.args.find(arg => arg.role === Role.Manner)!;
    expect(target.text).toContain(name);
    expect(target.coding).toBeUndefined();
    expect(target.span!.end).toBeLessThanOrEqual(style.span!.start);
    expect(source.slice(style.span!.start, style.span!.end)).toBe(manner);
    expect(selected.head.dose?.actionBinding?.frame).toBe(action);
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(view);
      const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].target?.text).toBe(name);
      expect(members[0].target?.coding?.length ?? 0).toBe(0);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      if (source.includes("twice daily")) expect(members[0].schedule?.recurrence?.frequency).toBe(2);
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split(manner)).toHaveLength(2);
      expect(th.split(translation)).toHaveLength(2);
      expect(th).toContain(name);
      if (source.includes("water")) {
        expect(en.split("water")).toHaveLength(2);
        expect(th.split("น้ำ")).toHaveLength(2);
      }
      expect(JSON.stringify(view)).toBe(before);
    }
  });
  it("keeps negative reapplication out of the executable dose", () => {
    const source = "Do not reapply 1 g to the marked area gently";
    const p = parseSig(source);
    for (const view of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      expect(importCanonicalCourse(view).stages[0].administrations[0].amounts?.length ?? 0).toBe(0);
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toContain("Do not reapply");
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("เบาๆ");
    }
  });
  it("gives an explicitly registered complete site priority over a style suffix", () => {
    const source = "Reapply 1 g to the marked area gently";
    const options = { siteCodeMap: { "marked area gently": {
      coding: { system: "urn:clinic:sites", code: "local-site", display: "Clinic site" },
      i18n: { en: "clinic site", th: "จุดที่คลินิกกำหนด" }
    } } };
    const selected = parseClauseSign(source, options).synsem;
    expect(selected.valence.site?.coding?.code).toBe("local-site");
    expect(selected.valence.instructionActions?.[0].args.some(arg => arg.role === Role.Manner)).toBe(false);
    const p = parseSig(source, options);
    expect(p.fhir[0].site?.coding?.[0]?.code).toBe("local-site");
    for (const view of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toContain("clinic site");
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("จุดที่คลินิกกำหนด");
    }
  });

  it("keeps the oral action on its manner before a water accompaniment", () => {
    const parsed = parseSig("Take 1 tablet gently with water");
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Take gently");
      expect(en).not.toContain("Apply");
      expect(th).toContain("รับประทานเบาๆ");
      expect(th).not.toContain("ทาเบาๆ");
    }
  });
});
