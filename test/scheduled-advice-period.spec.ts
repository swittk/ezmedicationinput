import { expect, it } from "vitest";
import { parseSig } from "../src/index";

it.each([
  ["Take 5 ml bid, shake well.", 5, 2, "shake"],
  ["Take 5 ml bid and shake well.", 5, 2, "shake"],
  ["Take 5 ml bid, stir well.", 5, 2, "stir"],
  ["Take 1 tablet daily, mix well.", 1, 1, "mix"]
] as const)("closes the scheduled dose with its own preparation instruction in %s", (source, dose, frequency, action) => {
  const batch = parseSig(source);
  expect(batch.count).toBe(1);
  const item = batch.items[0];
  expect(item.meta.leftoverText).toBeUndefined();
  expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(dose);
  expect(item.fhir.timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d" });
  expect(item.meta.canonical.clauses[0]?.instructionGraph?.actions.map(frame => frame.predicate.lemma)).toEqual([action]);
});
