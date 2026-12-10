import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src";
import { parseInstructionActionProgram } from "../src/instruction-action-parser";

describe("registered terminal locative modifiers", () => {
  it.each([
    ["Reapply 1 g to the left knee gently", "the left knee", "gently"],
    ["Do not reapply 1 g to the affected area gently", "the affected area", "gently"],
    ["ทาซ้ำ 1 กรัม ที่ผิวหนัง เบาๆ", "ผิวหนัง", "เบาๆ"]
  ])("keeps the selected Site and Manner separate for %s", (source, target, style) => {
    const frame = parseInstructionActionProgram(source).frames[0];
    const site = frame.args.find(a => a.role === "site")!;
    const manner = frame.args.find(a => a.role === "manner")!;
    expect(source.slice(site.span!.start, site.span!.end)).toBe(target);
    expect(source.slice(manner.span!.start, manner.span!.end)).toBe(style);
    expect(site.relation).toBeDefined();
    expect(manner.relation).toBeUndefined();
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }).split("gently")).toHaveLength(2);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }).split("เบา")).toHaveLength(2);
    }
  });

  it("retains a whole configured Site before decomposing a stock modifier", () => {
    const source = "Reapply 1 g to skin gently";
    const siteCodeMap = { "skin gently": { text: "clinic target", i18n: { en: "clinic target", th: "ตำแหน่งที่กำหนด" } } };
    const frame = parseInstructionActionProgram(source, 0, { siteCodeMap }).frames[0];
    expect(frame.args.find(a => a.role === "site")?.i18n?.th).toBe("ตำแหน่งที่กำหนด");
    expect(frame.args.some(a => a.role === "manner")).toBe(false);
  });
});
