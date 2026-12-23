import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("PRN reason that carries its own preposition", () => {
  it.each(["Take 1 tablet when in pain", "Take 1 tablet if in pain"])("%s realizes as a state, not 'for in'", input => {
    const out = parseSig(input);
    expect(out.longText).toBe("Take 1 tablet orally as needed when in pain.");
    expect(parseSig(out.longText).longText).toBe(out.longText);
  });
  it("keeps the nominal form for plain reasons", () => {
    expect(parseSig("Take 1 tablet for pain").longText).toBe("Take 1 tablet orally as needed for pain.");
  });
  it("realizes a clausal or adjectival reason Take 1 tablet if it itches as a state", () => {
    expect(parseSig("Take 1 tablet if it itches").longText).toBe("Take 1 tablet orally as needed when it itches.");
  });
  it("realizes a clausal or adjectival reason Take 2 puffs when short of breath as a state", () => {
    const result = parseSig("Take 2 puffs when short of breath");
    expect(result.longText).toMatch(/as needed when short of breath[.]$/);
    expect(result.items[0].fhir.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "puff" });
    expect(result.items[0].fhir.asNeededFor?.[0].text).toBe("short of breath");
  });
  it("keeps the inhaled route and dose with the stated PRN symptom", () => {
    const result = parseSig("Inhale 2 puffs when short of breath");
    expect(result.longText).toBe("Inhale 2 puffs via inhalation as needed when short of breath.");
    const { route, doseAndRate, asNeededFor } = result.items[0].fhir;
    expect(route?.coding?.[0].code).toBe("447694001");
    expect(doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "puff" });
    expect(asNeededFor?.[0].text).toBe("short of breath");
  });
});
