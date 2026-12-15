import { expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";

it("retains the measured dose when a clock follows an explicit date", () => {
  const parsed = parseSig("take 1 tab on 28/9/2026 at 08:00");
  expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
  expect(parsed.fhir.timing).toMatchObject({ event: ["2026-09-28"], repeat: { timeOfDay: ["08:00:00"] } });
});

it("keeps both Buddhist calendar dates attached to the same tablet dose", () => {
  const parsed = parseSig("take 1 tab on 28/9/2569 and 29/9/2569", { locale: "th" });
  expect(parsed.meta.canonical.clauses).toHaveLength(1);
  expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
  expect(parsed.fhir.timing?.event).toEqual(["2026-09-28", "2026-09-29"]);
});
