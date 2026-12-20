import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a side after the amount sides the organ named before it", () => {
  it.each([
    ["พ่นจมูก 1 พ่น ข้างขวา", "723609004", 1, "spray"],
    ["พ่นจมูก 2 พ่น ข้างซ้าย วันละ 2 ครั้ง", "723608007", 2, "spray"],
    ["หยอดตา 1 หยด ข้างขวา", "1290032005", 1, "drop"],
    ["หยอดหู 2 หยด ข้างซ้าย", "89644007", 2, "drop"],
    ["ทาเข่า 1 กรัม ข้างขวา", "6757004", 1, "g"]
  ] as const)("%s", (input, code, value, unit) => {
    const result = parseSig(input);
    expect(result.fhir).toHaveLength(1);
    expect(result.fhir[0].site?.coding?.[0].code).toBe(code);
    const component = result.fhirNext.step![0].component[0];
    expect(component.site?.concept?.coding?.[0].code).toBe(code);
    for (const row of [result.fhir[0], component]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value, unit });
      if (code === "723608007") expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    }
    expect(result.items[0].meta.leftoverText).toBeUndefined();
  });
  it("keeps the bedtime after a side that follows a per-dose amount", () => {
    const result = parseSig("หยอดตา ครั้งละ 1 หยด ข้างซ้าย ก่อนนอน");
    expect(result.fhir[0].site?.coding?.[0].code).toBe("1290031003");
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.fhir[0].timing?.repeat?.when).toEqual(["HS"]);
    expect(result.items[0].meta.leftoverText).toBeUndefined();
  });
  it("invents no organ when none precedes the amount", () => {
    const result = parseSig("รับประทาน 1 เม็ด ข้างขวา");
    expect(result.fhir[0].site).toBeUndefined();
    expect(result.items[0].meta.leftoverText).toBe("ข้างขวา");
  });
});
