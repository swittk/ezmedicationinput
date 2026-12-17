import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("the period closing the input is not unparsed text", () => {
  for (const input of [
    "Take the medication daily.",
    "Take the tablets twice daily.",
    "Take it daily."
  ]) {
    it(input, () => {
      expect(parseSig(input).items[0].meta.leftoverText).toBeUndefined();
    });
  }
});
