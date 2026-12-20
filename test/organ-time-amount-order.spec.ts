import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

const read = (input: string) => {
  const batch = parseSig(input);
  const fhir = batch.fhir[0];
  return {
    count: batch.count,
    dose: fhir.doseAndRate?.[0]?.doseQuantity?.value,
    when: fhir.timing?.repeat?.when,
    frequency: fhir.timing?.repeat?.frequency,
    site: fhir.site?.text,
    leftover: batch.items[0].meta.leftoverText
  };
};

describe("organ verb, time, then amount", () => {
  it.each([
    "หยอดตา ก่อนนอน 1 หยด",
    "หยอดตาซ้าย ก่อนนอน 1 หยด",
    "หยอดตา ก่อนนอน ครั้งละ 1 หยด",
    "หยอดหู เช้าเย็น 2 หยด",
    "พ่นจมูก ก่อนนอน 1 พ่น"
  ])("matches the amount-first order: %s", input => {
    const words = input.split(" ");
    const amountAt = words.findIndex(word => word === "ครั้งละ" || /^\d/.test(word));
    const amountFirst = [words[0], ...words.slice(amountAt), ...words.slice(1, amountAt)].join(" ");
    const result = read(input);
    expect(result.leftover).toBeUndefined();
    expect(result).toEqual(read(amountFirst));
  });

  it("keeps a spaced object with its own procedure", () => {
    expect(read("Wash hands before meals 1 tab").leftover).toBe("Wash");
  });
});
