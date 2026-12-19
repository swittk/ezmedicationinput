import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("Thai 'both sides' is read with a numeral or a word", () => {
  for (const [input, site] of [
    ["หยอดตาทั้ง 2 ข้าง ครั้งละ 1 หยด วันละ 4 ครั้ง", "both eyes"],
    ["หยอดตา ทั้ง 2 ข้าง ครั้งละ 1 หยด", "both eyes"],
    ["หยอดตาทั้ง ๒ ข้าง ครั้งละ 1 หยด", "both eyes"],
    ["หยอดหูทั้ง 2 ข้าง ครั้งละ 3 หยด", "both ears"],
    ["พ่นจมูกทั้งสองข้าง ครั้งละ 1 พ่น", "both nostrils"],
    ["ทาแขนทั้ง 2 ข้าง วันละ 2 ครั้ง", "both arms"],
    ["ทาแขนทั้งสองข้าง วันละ 2 ครั้ง", "both arms"]
  ]) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].site?.text).toBe(site);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
  it("keeps the authored frequency", () => {
    const [dosage] = parseSig("หยอดตาทั้ง 2 ข้าง ครั้งละ 1 หยด วันละ 4 ครั้ง").fhir;
    expect(dosage.timing?.repeat?.frequency).toBe(4);
    expect(dosage.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  });
});
