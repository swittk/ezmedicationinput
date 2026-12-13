import { expect, it } from "vitest";
import { parseSig } from "../src";

it("keeps both actual clocks of a selected dose", () => {
  const { clauses } = parseSig("Take 1 capsule at 08:00 and 20:00").meta.canonical;
  expect(clauses).toHaveLength(1);
  expect(clauses[0].dose).toMatchObject({ value: 1, unit: "cap" });
  expect(clauses[0].schedule?.timeOfDay).toEqual(["08:00:00", "20:00:00"]);
});

it("retains the selected Thai eye and dose rather than discarding the site", () => {
  const { clauses } = parseSig("หยอดตาซ้าย 1 หยด วันละ 4 ครั้ง", { locale: "th" }).meta.canonical;
  expect(clauses).toHaveLength(1);
  expect(clauses[0].dose).toMatchObject({ value: 1, unit: "drop" });
  expect(clauses[0].site?.coding?.code).toBe("1290031003");
  expect(clauses[0].schedule?.frequency).toBe(4);
});

it("selects a registered site through the same measured lexical phase", () => {
  const { clauses } = parseSig("Apply 2 mL to the clinic lesion twice daily", {
    locale: "en",
    siteCodeMap: {
      "clinic lesion": { text: "clinic lesion", treatmentLocus: true,
        coding: { system: "urn:fixture:lexical-site", code: "lesion", display: "Clinic lesion" } }
    }
  }).meta.canonical;
  expect(clauses).toHaveLength(1);
  expect(clauses[0].dose).toMatchObject({ value: 2, unit: "mL" });
  expect(clauses[0].site?.coding?.code).toBe("lesion");
  expect(clauses[0].schedule?.frequency).toBe(2);
});
