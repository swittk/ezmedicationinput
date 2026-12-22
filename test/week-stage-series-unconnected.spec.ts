import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("unconnected labelled week stages", () => {
  for (const text of [
    "Week 1: take 2 tablets. Week 2: take 1 tablet",
    "Week 1: take 2 tablets daily. Week 2: take 1 tablet daily"
  ]) {
    it(`keeps both stages with their own dose and one-week bound: ${text}`, () => {
      const { items } = parseSig(text);
      expect(items).toHaveLength(2);
      expect(items.map(i => i.meta?.leftoverText ?? "")).toEqual(["", ""]);
      expect(items[0].longText).toContain("2 tablets");
      expect(items[1].longText).toContain("1 tablet");
      for (const item of items) {
        expect(item.fhir.timing?.repeat?.boundsDuration).toMatchObject({ value: 1, code: "wk" });
      }
    });
  }
});
