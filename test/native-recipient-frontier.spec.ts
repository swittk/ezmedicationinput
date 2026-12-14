import { expect, it } from "vitest";
import { fromFhir, parseSig } from "../src/index";

it("keeps the preparation outside the two branches of an authored recipient choice", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and apply to the scalp " +
    "or apply 2 mL to the wound after use; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, { locale: "en" });
  for (const result of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" })]) {
    const stages = result.meta.canonical.course!.stages;
    expect(stages).toHaveLength(1);
    const [prep, scalp, wound] = stages[0].administrations;
    expect(stages[0].administrations).toHaveLength(3);
    expect(prep.target?.text).toBe("palm");
    expect(prep.choice).toBeUndefined();
    expect(scalp.target?.text).toBe("scalp");
    expect(wound.target?.text).toBe("wound");
    expect(scalp.choice?.groupId).toBeDefined();
    expect(wound.choice?.groupId).toBe(scalp.choice?.groupId);
    expect(wound.choice?.branchId).not.toBe(scalp.choice?.branchId);
    expect(wound.amounts?.[0].quantity?.value).toBe(2);
    expect(scalp.amounts?.[0].quantity?.value).toBeUndefined();
    expect(scalp.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(wound.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(result.longText).toContain("after use to the scalp");
    expect(result.longText).toContain("after use to the wound");
  }
  expect(parsed.fhir.map(row => row.site?.text)).toEqual(["palm", "scalp", "wound"]);
  expect(parsed.fhir[2].doseAndRate?.[0].doseQuantity?.value).toBe(2);
  expect(parsed.fhir[1].timing?.repeat?.when).toEqual(["MORN", "EVE"]);
  expect(parsed.fhir[2].timing?.repeat?.when).toEqual(["MORN", "EVE"]);
}, 60000);
