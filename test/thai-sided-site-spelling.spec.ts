import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";
import { DEFAULT_BODY_SITE_SNOMED } from "../src/maps";

describe("a registered sided Thai site is also read with ข้าง before the side", () => {
  for (const [site, side, code] of [["เข่า", "ขวา", "6757004"], ["เข่า", "ซ้าย", "82169009"], ["ข้อศอก", "ขวา", "368149001"]] as const) {
    it(site + "ข้าง" + side, () => {
      const spelled = parseSig("ทา" + site + "ข้าง" + side + " วันละ 2 ครั้ง").fhir[0];
      const plain = parseSig("ทา" + site + side + " วันละ 2 ครั้ง").fhir[0];
      expect(plain.site?.coding?.[0]?.code).toBe(code);
      expect(spelled.site?.coding).toEqual(plain.site?.coding);
      expect(spelled.timing?.repeat?.frequency).toBe(2);
    });
  }
  it("never doubles ข้าง in a stem that already ends with it", () => {
    expect(Object.keys(DEFAULT_BODY_SITE_SNOMED).filter(key => key.includes("ข้างข้าง"))).toEqual([]);
  });
});
