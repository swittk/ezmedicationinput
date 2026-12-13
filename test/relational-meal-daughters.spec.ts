import { expect, it } from "vitest";
import { parseSig } from "../src";

it.each([
  ["หลังอาหารมื้อเช้าหรือเย็น", [["PCM"], ["PCV"]]],
  ["หลังอาหารมื้อเช้าหรือมื้อกลางวันหรือมื้อเย็น", [["PCM"], ["PCD"], ["PCV"]]],
  ["ก่อนมื้ออาหารเช้า", [["ACM"]]],
  ["ก่อนมื้อเช้าหรือกลางวันหรือเย็น", [["ACM"], ["ACD"], ["ACV"]]],
  ["หลังมื้อเย็นหรือเช้า", [["PCV"], ["PCM"]]],
  ["ทุกมื้อเช้า กลางวัน และเย็น", [["CM", "CD", "CV"]]],
  ["ทุกมื้อเช้าหรือกลางวันหรือเย็น", [["CM"], ["CD"], ["CV"]]],
  ["หลังมื้อเช้าหรือก่อนมื้อเย็น", [["PCM"], ["ACV"]]]
] as const)("selects the temporal governor in %s", (tail, expected) => {
  const source = "กิน 1 เม็ด " + tail;
  const parsed = parseSig(source, { locale: "th" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.fhirNext.renderedInstruction).toBe(source);
  expect(parsed.fhir.map(d => d.timing?.repeat?.when)).toEqual(expected);
});

it.each(["งดมื้อเช้าและมื้อเย็น", "งดอาหารมื้อเย็นหากน้ำตาลต่ำกว่า 70", "งดยามื้อเช้า"])(
  "does not schedule a meal for %s", source => {
    const parsed = parseSig(source, { locale: "th" });
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].timing?.repeat?.when).toBeUndefined();
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  }
);

it("keeps the bedtime relation on its own operand", () => {
  const p = parseSig("กิน 1 เม็ด ก่อนนอนหรือมื้อเย็น", { locale: "th" });
  expect(p.fhir[0].timing?.repeat?.when).toEqual(["HS"]);
  for (const d of p.fhir) expect(d.timing?.repeat?.when).not.toContain("ACV");
});
