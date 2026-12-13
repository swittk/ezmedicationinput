import { expect, it } from "vitest";
import { formatSig, parseSig, toFhirR5Dosages } from "../src";

it("keeps a preposed condition with its own instruction on a short label", () => {
  const parsed = parseSig("If itching, rinse the mouth with water; then apply 2 mL to the wound twice daily; " +
    "then apply 3 mL to the wound twice daily.");
  expect(parsed.shortText).toMatch(/^If itching, rinse the mouth with water\. 2 mL/);
  expect(parsed.items[0].shortText).toContain("If itching, rinse");
  expect(parsed.items[1].shortText).not.toContain("itching");
  const full = toFhirR5Dosages(parsed.fhir, parsed.course);
  for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, full]) {
    const input = JSON.parse(JSON.stringify(value));
    const en = formatSig(input, "short", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "short", { locale: "th", realizationMode: "normalized" });
    expect(en).toBe(parsed.shortText);
    expect(en.match(/itching/g)).toHaveLength(1);
    expect(en).toMatch(/\. 2 mL .*BID then 3 mL .*BID$/);
    expect(th).toMatch(/^ถ้าคัน.*ปาก.*น้ำ\. 2 มล\..*จากนั้น 3 มล\./);
    expect(th.match(/ถ้าคัน/g)).toHaveLength(1);
  }
});
