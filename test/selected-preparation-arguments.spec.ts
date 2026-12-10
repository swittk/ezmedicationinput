import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("selected preparation arguments", () => {
  it.each([
    ["Shake well before use", "Shake thoroughly before use.", "เขย่าให้ทั่วก่อนใช้.", 1],
    ["Shake gently before use", "Shake gently before use.", "เขย่าเบาๆก่อนใช้.", 1],
    ["Shake well after use", "Shake thoroughly after use.", "เขย่าให้ทั่วหลังใช้.", 0],
    ["Shake well before each use", "Shake thoroughly before each use.", "เขย่าให้ทั่วก่อนการใช้แต่ละครั้ง.", 0],
    ["Shake the bottle, before use", "Shake bottle before use.", "เขย่าขวดก่อนใช้.", 1],
    ["Shake well bottle before use", "Shake bottle thoroughly before use.", "เขย่าขวดให้ทั่วก่อนใช้.", 1],
    ["Shake the bottle well before use", "Shake bottle thoroughly before use.", "เขย่าขวดให้ทั่วก่อนใช้.", 1],
    ["เขย่าขวดให้ดีก่อนใช้", "Shake bottle thoroughly before use.", "เขย่าขวดให้ทั่วก่อนใช้.", 1],
    ["เขย่าให้ดีก่อนใช้", "Shake thoroughly before use.", "เขย่าให้ทั่วก่อนใช้.", 1]
  ] as const)("selects one complete occurrence in %s", (source, en, th, codes) => {
    const native = parseClauseSign(source).synsem;
    expect(native.valence.instructionActions).toHaveLength(1);
    const owner = native.valence.instructionActions![0];
    const event = native.cont.eventSelections![0];
    expect(event.owner).toBe(owner);
    expect(owner.args).toContain(event.arguments![0]);
    expect(owner.sourceText).toBe(source);
    for (const arg of owner.args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    const parsed = parseSig(source);
    for (const rows of [parsed.fhir[0].additionalInstruction, parsed.fhirNext.step![0].component[0].additionalInstruction]) {
      expect(rows?.filter(row => row.coding?.some(code => code.code === "SBU"))).toHaveLength(codes);
      expect(rows).toHaveLength(1);
    }
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
    }
  });

  it.each(["Shake the bottle well", "Shake well bottle"])("closes both typed arguments before an opaque directive in %s", head => {
    const source = "Take 5 mL BID; " + head + ", store in refrigerator";
    const parsed = parseSig(source);
    const action = parseClauseSign(source).synsem.valence.instructionActions!.find(f => f.predicate.lemma === "shake")!;
    expect(action.sourceText).toBe(head);
    expect(action.args.map(a => a.role)).toEqual(["container", "manner"]);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 5 mL orally twice daily. Shake bottle thoroughly; store in refrigerator.");
    }
  });
});

describe("coordinated storage properties", () => {
  it.each(["Store in a cool dry place", "Keep in a cool and dry place", "เก็บในที่เย็นและแห้ง",
    "Take 5 mL BID; shake well, store in a cool dry place"])("retains both properties in %s", source => {
    const parsed = parseSig(source);
    const members = parseClauseSign(source).synsem.valence.instructionActions!;
    expect(members.filter(f => f.predicate.semanticClass === "storage")).toHaveLength(1);
    expect(members.some(f => f.predicate.lemma === "dry" || f.predicate.lemma === "place")).toBe(false);
    expect(parsed.fhir[0].additionalInstruction?.some(row =>
      row.coding?.some(code => code.code === "DRY" || code.code === "CREF"))).toBeFalsy();
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/store in a cool dry place/iu);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("เก็บในที่แห้งและเย็น");
    }
  });
});
