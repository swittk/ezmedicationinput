import { selectedActionOrigin } from "../src/action-origin";
import { describe, expect, it, vi } from "vitest";
import { getAdviceLocaleAdapter, importCanonicalCourse, parseSig, registerAdviceLocaleAdapter } from "../src/index";
import { tokenize } from "../src/parser";
import * as chartParser from "../src/hpsg/chart";
import { memberSigns } from "../src/hpsg/utterance-model";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";

const prepared = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water; use in the morning in the evening. Do not douche the vagina";

describe("Material admission across a selected sequence boundary", () => {
  it("keeps the prepared procedure's Substance on its actual Rinse in every complete reading", () => {
    const source = prepared;
    const chart = vi.spyOn(chartParser, "parseHpsgChart");
    try {
      parseSig(source, { locale: "en" });
      const limit = tokenize(source).length;
      const complete = chart.mock.results.flatMap(result => result.type === "return"
        ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
      expect(complete.length).toBeGreaterThan(0);
      for (const sign of complete) {
        const members = sign.synsem.cont.utterance?.members?.map(member =>
          ({ native: memberSigns.get(member), synsem: member.synsem })) ?? [{ native: sign, synsem: sign.synsem }];
        for (const member of members) {
          expect(member.native?.synsem).toBe(member.synsem);
          expect(member.native?.fs.features.SYNSEM).toBe(synsemFeatureStructure(member.synsem));
        }
        const actions = members.flatMap(member => member.synsem.valence.instructionActions ?? []);
        const rinse = actions.find(action => action.predicate.lemma === "rinse");
        expect(rinse).toBeDefined();
        const water = members.flatMap(member => member.synsem.cont.eventSelections ?? [])
          .find(event => event.arguments?.some(argument => argument.conceptId === "clean_water"));
        expect(water?.owner).toBeDefined();
        expect(selectedActionOrigin(water!.owner!)).toBe(selectedActionOrigin(rinse!));
        expect(water!.owner!.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: "substance", conceptId: "clean_water" })
        ]));
      }
    } finally { chart.mockRestore(); }
  });

  it.each([false, true])("keeps the same procedure when a registered provider changes wording: %s", custom => {
    const base = getAdviceLocaleAdapter("en");
    registerAdviceLocaleAdapter({ ...base, finalize(text) {
      const rendered = base.finalize(text);
      return custom ? rendered.replace(/^Rinse\b/i, "Clean") : rendered;
    } });
    try {
      const parsed = parseSig(prepared, { locale: "en" });
      for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
        const [member] = stages[0].administrations;
        const actions = member.syntax!.instructionGraph!.actions;
        expect(actions.map(action => action.predicate.lemma)).toEqual(["shake", "pour", "mix", "rub", "clean", "rinse", "douche"]);
        expect(actions[5].args).toMatchObject([{ role: "substance", relation: "with", conceptId: "clean_water" }]);
        expect(actions[6].polarity).toBe("negate");
        expect(member.additionalInstructions?.map(row => row.text)).toContain(custom ? "Clean with clean water" : "Rinse with clean water");
      }
    } finally { registerAdviceLocaleAdapter(base); }
  });

  it.each([{"id": "preposed-en", "source": "With water take 1 tablet daily", "options": {"locale": "en"}}, {"id": "preposed-comma-en", "source": "With water, take 1 tablet daily", "options": {"locale": "en"}}, {"id": "preposed-th", "source": "พร้อมน้ำ รับประทาน 1 เม็ด วันละ 1 ครั้ง", "options": {"locale": "th"}}])("retains a complete fronted Material reading: $id", ({ source, options }) => {
    const chart = vi.spyOn(chartParser, "parseHpsgChart");
    try {
      parseSig(source, options);
      const limit = tokenize(source).length;
      const complete = chart.mock.results.flatMap(result => result.type === "return"
        ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
      expect(complete.length).toBeGreaterThan(0);
      for (const sign of complete) {
        expect(sign.synsem.cont.eventSelections?.some(event =>
          event.arguments?.some(argument => argument.conceptId === "water"))).toBe(true);
        expect(sign.fs.features.SYNSEM).toBe(synsemFeatureStructure(sign.synsem));
      }
    } finally { chart.mockRestore(); }
  });
});
