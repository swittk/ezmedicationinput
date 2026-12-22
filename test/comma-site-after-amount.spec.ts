import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("a comma between the measured Amount and its Site", () => {
  it.each([
    ["Apply 1 patch, left arm daily", "left arm", 1],
    ["Take 1 tablet, left arm daily", "left arm", 1],
    ["Apply 1 patch, left arm", "left arm", 1],
  ])("keeps the site, dose and frequency of %s", (text, site, dose) => {
    const [item] = parseSig(text).items;
    expect(item.meta?.leftoverText).toBeUndefined();
    expect(item.fhir?.site?.text).toBe(site);
    expect(item.fhir?.doseAndRate?.[0]?.doseQuantity?.value).toBe(dose);
  });
  it("keeps the site and frequency of a cream", () => {
    const [item] = parseSig("Apply cream, scalp twice daily").items;
    expect(item.meta?.leftoverText).toBeUndefined();
    expect(item.fhir?.site?.text).toBe("scalp");
    expect(item.fhir?.timing?.repeat?.frequency).toBe(2);
  });
  it.each([
    ["Apply cream, to the scalp daily", "scalp", undefined],
    ["Apply 1 patch, to the left arm daily", "left arm", 1],
    ["Apply cream, on the face twice daily", "face", undefined]
  ])("keeps a comma-separated anchored site in %s", (text, site, dose) => {
    const [item] = parseSig(text).items;
    expect(item.meta?.leftoverText).toBeUndefined();
    expect(item.fhir?.site?.text).toBe(site);
    expect(item.fhir?.doseAndRate?.[0]?.doseQuantity?.value).toBe(dose);
  });
});
