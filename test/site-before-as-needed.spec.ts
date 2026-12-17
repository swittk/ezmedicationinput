import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a coded Site closes before an as-needed clause", () => {
  for (const [input, site, reason] of [
    ["Instill 1 drop into both eyes as needed for pain", "both eyes", "pain"],
    ["Instill 1 drop into right eye as needed for itching", "right eye", "itching"],
    ["Instill 1 drop into right eye prn pain", "right eye", "pain"],
    ["Instill 1 drop into both eyes prn", "both eyes", undefined]
  ] as const) {
    it(input, () => {
      const result = parseSig(input);
      expect(result.fhir).toHaveLength(1);
      expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
      expect(result.fhir[0].site?.text).toBe(site);
      if (!reason) expect((result.fhir[0] as { asNeeded?: boolean }).asNeeded).toBe(true);
      if (reason) expect(result.fhir[0].asNeededFor?.map(value => value.text)).toEqual([reason]);
      expect(result.items[0].meta.leftoverText).toBeUndefined();
    });
  }
});
