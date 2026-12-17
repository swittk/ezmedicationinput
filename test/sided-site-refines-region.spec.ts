import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a sided site states the side of the same unsided region", () => {
  for (const [input, site] of [
    ["หยอดตา ตาขวา", "right eye"],
    ["ตาขวา หยอดตา", "right eye"],
    ["1 หยด หยอดตา ตาขวา", "right eye"]
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].site?.text).toBe(site);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
  for (const input of ["หยอดตาซ้าย ตาขวา", "หยอดตา แขนขวา"]) {
    it("does not merge different sides or organs: " + input, () => {
      const result = parseSig(input);
      expect(result.fhir[0].site?.text === "right eye" && !result.items[0].meta.leftoverText).toBe(false);
    });
  }
});
