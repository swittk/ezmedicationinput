import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src/index";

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

it("an adjacent organ cannot take an Amount from a later PRN or bedtime alternative", () => {
  const result = parseSig("ล้างผิวหนัง แล้ว กิน 1 เม็ด เมื่อมีอาการ หรือ กิน 2 เม็ด ก่อนนอน");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(input)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const [prn, bedtime] = rows;
    expect(prn.amounts?.[0].quantity?.value).toBe(1);
    expect(prn.asNeeded).toBe(true);
    expect(prn.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["wash"]);
    expect(bedtime.amounts?.[0].quantity?.value).toBe(2);
    expect(bedtime.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(bedtime.asNeeded).not.toBe(true);
    expect(bedtime.syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
    expect(prn.choice?.groupId).toBeTruthy();
    expect(prn.choice?.groupId).toBe(bedtime.choice?.groupId);
    expect(prn.choice?.branchId).not.toBe(bedtime.choice?.branchId);
  }
});
