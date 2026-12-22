import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("a Thai side written after the organ and before the Amount", () => {
  it.each([
    ["หยอดตา ข้างขวา 2 หยด วันละ 4 ครั้ง", "right eye", "ophthalmic", 2, 4],
    ["หยอดหู ข้างซ้าย 3 หยด วันละ 2 ครั้ง", "left ear", "otic", 3, 2]
  ])("keeps the side, route, dose and cadence of %s", (text, site, route, dose, frequency) => {
    const result = parseSig(text);
    expect(result.items).toHaveLength(1);
    const item = result.items[0];
    expect(item.meta?.leftoverText).toBeUndefined();
    expect(item.fhir.site?.text).toBe(site);
    expect(item.fhir.route?.text).toBe(route);
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(dose);
    expect(item.fhir.timing?.repeat?.frequency).toBe(frequency);
  });
});
