import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";
import { THAI_SITE_TRANSLATIONS } from "../src/i18n";
import { DEFAULT_BODY_SITE_SNOMED as sites, normalizeBodySiteKey } from "../src/maps";

describe("a Thai site name the realizer writes is read back", () => {
  it("leaves ambiguous translations unassigned", () => {
    const missing = Object.entries(THAI_SITE_TRANSLATIONS).filter(([english, thai]) =>
      sites[normalizeBodySiteKey(english)] && !sites[normalizeBodySiteKey(thai)]).map(([, thai]) => thai);
    // Each of these is shared by different sites and selects none.
    expect([...new Set(missing)].sort()).toEqual(["ฟัน", "สะโพก", "สะโพกขวา", "สะโพกซ้าย"].sort());
  });
  for (const [thai, code] of [["ไหล่ซ้าย", "91775009"], ["ข้อมือขวา", "9736006"],
    ["หลังมือ", "731077003"], ["ส้นเท้าข้างซ้าย", "723606006"], ["ขมับ", "450721000"]]) {
    it(thai, () => {
      const written = parseSig("ทา" + thai + " วันละ 2 ครั้ง").fhir[0];
      expect(written.site?.coding?.[0]?.code).toBe(code);
      expect(written.timing?.repeat?.frequency).toBe(2);
    });
  }
  it("keeps a meal time a time", () => {
    expect(parseSig("รับประทาน 1 เม็ด หลังอาหาร").fhir[0].site).toBeUndefined();
  });
});
