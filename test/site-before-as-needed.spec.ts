import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src/index";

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

describe("registered source extent closes a coded Site before its local PRN", () => {
  // The same locator can be a canonical key or an alias; its length is
  // supplied by the registration, not the medication action.
  for (const [site, primary, method, indication] of [
    ["opal cobalt meridian prism glint", undefined, "Apply 1 mL to", "as needed for itching"],
    ["qza qzb qzc qzd qze qzf", "configured recipient", "Instill 1 drop into", "prn itching"],
    ["left upper outer canthal region", "outer canthal locus", "Apply 1 mL to", "as needed for itching"],
    ["ผิวหนังบริเวณด้านนอกต้นขาซ้าย", "configured Thai recipient", "Apply 1 mL to", "as needed for itching"]
  ] as const) {
    it("retains the full registered Site and measured recipient: " + site, () => {
      const options = {
        locale: "en",
        siteCodeMap: {
          [primary ?? site]: {
            text: site, aliases: primary ? [site] : undefined,
            coding: { system: "urn:example:site", code: "registered-target", display: site },
            treatmentLocus: true
          }
        }
      };
      const independent = parseSig(method + " " + site, options);
      expect(independent.fhir[0]?.site?.coding?.[0]?.code).toBe("registered-target");
      const result = parseSig(method + " " + site + " " + indication, options);
      expect(result.meta.leftoverText).toBeUndefined();
      for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
        const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages[0].administrations;
        expect(rows).toHaveLength(1);
        expect(rows[0].target?.coding?.[0]?.code).toBe("registered-target");
        expect(rows[0].amounts?.[0]?.quantity?.value).toBe(1);
        expect(rows[0].asNeeded).toBe(true);
      }
      expect(result.fhir[0]?.asNeededFor?.[0]?.text).toBe("itching");
    });
  }
});
