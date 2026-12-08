import { describe, expect, it, vi } from "vitest";
import { parseSig } from "../src/index";
import { tokenize } from "../src/parser";
import * as chartParser from "../src/hpsg/chart";
import { selectedActionOrigin } from "../src/hpsg/action-binding";
import { memberSigns } from "../src/hpsg/utterance-model";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";

describe("Material admission across a selected sequence boundary", () => {
  it("keeps the prepared procedure's Substance on its actual Rinse in every complete reading", () => {
    const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water; use in the morning in the evening. Do not douche the vagina";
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
