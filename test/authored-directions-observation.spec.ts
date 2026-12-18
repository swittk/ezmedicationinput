import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a following clause keeps its own reading", () => {
  it.each([
    "Take 1 tablet daily. Use as directed.",
    "Take 1 tablet daily. Apply as directed.",
    "Take 1 tablet daily. Use as directed by your doctor."
  ])("keeps both statements for %s", sig => {
    const { items } = parseSig(sig);
    expect(items).toHaveLength(2);
    expect(items[0].fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(items[1].fhir.doseAndRate).toBeUndefined();
    expect(items[1].longText).toMatch(/as directed/i);
    for (const item of items) expect(item.meta.leftoverText).toBeUndefined();
  });

  it.each([
    ["Take 1 tablet daily. Wash hands, then use as directed.", /wash hands, then use as directed/i],
    ["Take 1 tablet daily. Do not drive, then use as directed.", /do not drive; use as directed/i]
  ])("composes the sequenced instructions of %s", (sig, wording) => {
    const [item, ...rest] = parseSig(sig).items;
    expect(rest).toHaveLength(0);
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item.longText).toMatch(wording);
    expect(item.meta.leftoverText).toBeUndefined();
  });
});
