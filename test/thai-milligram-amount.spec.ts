import { expect, it } from "vitest";
import { parseSig } from "../src";

it.each(["2.50 มก.", "2.50มก.", "๒.๕๐ มก.", "2.50 มก", "2.50 มิลลิกรัม"])(
  "keeps %s as a measured mass", amount => {
    const source = "กิน " + amount;
    const p = parseSig(source, { locale: "th" });
    expect(p.meta.leftoverText).toBeFalsy();
    expect(p.fhirNext.renderedInstruction).toBe(source);
    expect(p.fhir).toHaveLength(1);
    expect(p.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2.5, code: "mg" });
    expect(p.fhir[0].timing?.repeat?.timeOfDay).toBeUndefined();
  }
);

it("keeps the second medication amount with its own clock", () => {
  const p = parseSig("กิน 1 เม็ด เวลา 08:30 และ 2.50 มก. เวลา 20:30", { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhir.map(v => v.timing?.repeat?.timeOfDay)).toEqual([["08:30:00"], ["20:30:00"]]);
  expect(p.fhir[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2.5, code: "mg" });
});

it("keeps the period after the dotted mass", () => {
  const p = parseSig("กิน 2.50 มก. ทุก 6 ชั่วโมง", { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhir[0].timing?.repeat).toMatchObject({ period: 6, periodUnit: "h" });
});

it.each(["Take 1 tablet of 500 mg. Take 2 tablets at night.",
  "กิน 1 เม็ด ขนาด 500 มก. กิน 2 เม็ด ตอนเย็น"])(
  "closes the product before an independent action in %s", source => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    expect(p.fhir.map(v => v.doseAndRate?.[0].doseQuantity)).toMatchObject([
      { value: 1, unit: "tab" }, { value: 2, unit: "tab" }
    ]);
    expect(p.fhir[0].text).toContain("500");
    expect(p.fhir[1].text).not.toContain("500");
  }
);

it.each(["Take 1 tablet of 500 mg. twice daily", "Take 1 mg. 2 times daily"])(
  "continues through the abbreviation before the frequency in %s", source => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    expect(p.fhir).toHaveLength(1);
    expect(p.fhir[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
  }
);
