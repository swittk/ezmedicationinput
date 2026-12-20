import { expect, it } from "vitest";
import { parseSig } from "../src";

it.each([
  "Take 1 tablet daily do not drive",
  "รับประทาน 1 เม็ด วันละครั้ง ห้ามขับรถ"
])("keeps the prohibition separate from the scheduled tablet in %s", source => {
  const batch = parseSig(source);
  expect(batch.count).toBe(1);
  const item = batch.items[0];
  expect(item.meta.leftoverText).toBeUndefined();
  expect(item.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
  expect(item.fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  expect(item.meta.canonical.clauses[0].instructionGraph?.actions).toMatchObject([
    { predicate: { lemma: "drive" }, polarity: "negate", args: [] }
  ]);
});
