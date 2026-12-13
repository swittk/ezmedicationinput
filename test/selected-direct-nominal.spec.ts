import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

function selectedClause(source: string) {
  const sign = parseClauseSign(source);
  if (!sign) throw new Error("Expected a selected clause for " + source);
  return sign;
}

describe("selected direct nominal", () => {
  it.each([
    ["Inject 10 units daily; rotate injection sites and wash hands", "rotate", "object", "injection sites"],
    ["Use 1 drop OU BID; shake the bottle well", "shake", "container", "the bottle"]
  ])("retains the entire object once in %s", (source, lemma, role, text) => {
    const { valence } = selectedClause(source).synsem;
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

  it("keeps a restricted recipient in the selected Site rather than an opaque product", () => {
    const nominal = "บริเวณปากช่องคลอดและอวัยวะเพศภายนอกที่มีอาการคัน";
    const source = "ทา" + nominal;
    const site = selectedClause(source).synsem.valence.site!;
    const argument = site.actionOwner!.args[0];
    expect(argument).toMatchObject({ role: "site", text: nominal, span: { start: 2, end: source.length } });
    // The head codes belong to the two targets. The relative clause only
    // qualifies the second one; the entire coordinated phrase has no code.
    expect(argument.coding).toBeUndefined();
    const targets = site.coordination!.targets!;
    expect(targets.map(t => t.coding?.code)).toEqual(["181446000", "362207005"]);
    expect(targets[0].restrictions?.length ?? 0).toBe(0);
    expect(targets[1].restrictions).toHaveLength(1);
  });

  it("retains the same words when no action selects them", () => {
    const source = "Inject 10 units daily; Injection sites";
    expect(selectedClause(source).synsem.valence.instructions).toMatchObject([{ text: "Injection sites" }]);
    const parsed = parseSig(source);
    expect(parsed.fhir[0].additionalInstruction).toMatchObject([{ text: "Injection sites" }]);
    expect(parsed.fhirNext.step![0].component[0].additionalInstruction).toMatchObject([{ text: "Injection sites" }]);
  });

  it.each([
    ["Take 1 tablet of quasar", "quasar"],
    ["Take 1 tablet of amoxicillin, drink 5 mL", "amoxicillin"]
  ])("keeps the named product on the selected measured action in %s", (source, name) => {
    const parsed = parseSig(source);
    const object = "1 tablet of " + name;
    const start = source.indexOf(object);
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "object", text: object, span: { start, end: start + object.length } }),
      expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "tab" } })
    ]));
    expect(parsed.fhir[0].additionalInstruction).toBeUndefined();
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      for (const locale of ["en", "th"]) {
        const text = formatSig(view, "long", { locale, realizationMode: "normalized" });
        expect(text.split(name)).toHaveLength(2);
        expect(text.split(locale === "en" ? "1 tablet" : "1 เม็ด")).toHaveLength(2);
      }
    }
  });

  it("keeps a separate opaque instruction when the quantity has no nominal link", () => {
    const parsed = parseSig("Take 1 tablet quasar");
    expect(parsed.fhir[0].additionalInstruction).toMatchObject([{ text: "quasar" }]);
    expect(parsed.fhirNext.step![0].component[0].additionalInstruction).toMatchObject([{ text: "quasar" }]);
  });

  it("preserves two distinct authored rotations", () => {
    const source = "Inject 10 units daily; rotate injection sites. Rotate injection sites.";
    const actions = selectedClause(source).synsem.valence.instructionActions!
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
