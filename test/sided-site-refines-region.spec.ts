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

describe("a sided site after the Amount restates the organ named by the verb", () => {
  for (const [input, site, frequency] of [
    ["หยอดตา 1 หยด ตาขวา", "right eye", undefined],
    ["หยอดตา 1 หยด ตาขวา วันละ 4 ครั้ง", "right eye", 4],
    ["หยอดตา ครั้งละ 1 หยด ตาขวา วันละ 4 ครั้ง", "right eye", 4],
    ["หยอดตา 1 หยด ตาทั้งสองข้าง วันละ 2 ครั้ง", "both eyes", 2],
    ["หยอดหู 1 หยด หูซ้าย", "left ear", undefined],
    ["Instill eye 1 drop right eye daily", "right eye", 1]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].site?.text).toBe(site);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].timing?.repeat?.frequency).toBe(frequency);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
  for (const input of ["หยอดตา 1 หยด หูซ้าย", "หยอดตาซ้าย 1 หยด ตาขวา"]) {
    it("keeps a different organ or side for review: " + input, () => {
      expect(parseSig(input).items[0].meta.leftoverText).toBeDefined();
    });
  }
});

describe("a verb with no following organ", () => {
  for (const input of ["Apply", "ทา", "Take 1 tablet then rinse"]) {
    it("parses without reading past the source: " + input, () => {
      expect(() => parseSig(input)).not.toThrow();
    });
  }
});
