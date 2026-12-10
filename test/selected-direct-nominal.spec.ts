import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("selected direct nominal", () => {
  it.each([
    ["Inject 10 units daily; rotate injection sites and wash hands", "rotate", "object", "injection sites"],
    ["Use 1 drop OU BID; shake the bottle well", "shake", "container", "the bottle"]
  ])("retains the entire object once in %s", (source, lemma, role, text) => {
    const { valence } = parseClauseSign(source).synsem;
    const action = valence.instructionActions!.find(frame => frame.predicate.lemma === lemma)!;
    const span = { start: source.indexOf(text), end: source.indexOf(text) + text.length };
    expect(action.args).toContainEqual(expect.objectContaining({ role, text, span }));
    expect(valence.instructions?.some(row => row.text === text)).toBeFalsy();
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      if (lemma === "rotate") {
        expect(en).toBe("Inject 10 U once daily. Rotate sites and wash hands.");
        expect(th).toBe("ฉีดครั้งละ 10 ยูนิต วันละครั้ง. สลับตำแหน่ง และ ล้างมือ.");
      } else {
        expect(action.args).toContainEqual(expect.objectContaining({ role: "manner", text: "well" }));
        expect(en).toBe("Use 1 drop twice daily in each eye. Shake bottle thoroughly.");
        expect(th.match(/เขย่า/gu)).toHaveLength(1);
        expect(th).not.toMatch(/[.]\s*the bottle well/iu);
      }
    }
  });

  it("retains the same words when no action selects them", () => {
    const source = "Inject 10 units daily; Injection sites";
    expect(parseClauseSign(source).synsem.valence.instructions).toMatchObject([{ text: "Injection sites" }]);
    const parsed = parseSig(source);
    expect(parsed.fhir[0].additionalInstruction).toMatchObject([{ text: "Injection sites" }]);
    expect(parsed.fhirNext.step![0].component[0].additionalInstruction).toMatchObject([{ text: "Injection sites" }]);
  });

  it("preserves two distinct authored rotations", () => {
    const source = "Inject 10 units daily; rotate injection sites. Rotate injection sites.";
    const actions = parseClauseSign(source).synsem.valence.instructionActions!
      .filter(frame => frame.predicate.lemma === "rotate");
    expect(actions.map(frame => frame.args[0].span!.start))
      .toEqual([source.indexOf("injection sites"), source.lastIndexOf("injection sites")]);
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const text = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.match(/rotate sites/giu)).toHaveLength(2);
      expect(text).not.toMatch(/injection sites/iu);
    }
  });
});
