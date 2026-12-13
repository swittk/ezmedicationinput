import { expect, it } from "vitest";
import { EventTiming } from "../src";
import { DaughterRelationIndex } from "../src/hpsg/daughter-relation";
import { eventPositionRelation } from "../src/hpsg/schedule-relation";
import type { HpsgSign } from "../src/hpsg/signature";

function event(value: EventTiming, offset?: number) {
  return { synsem: { head: { schedule: { when: [value], offset } }, valence: {}, cont: {} } } as HpsgSign;
}

it("joins only equal offsets while preserving daypart refinement", () => {
  for (const left of [true, false]) for (const n of [1, 2, 4, 8, 16, 32, 64]) {
    const relation = eventPositionRelation({ tokens: [] } as unknown as Parameters<typeof eventPositionRelation>[0]);
    const rows = Array.from({ length: n }, (_, i) => ({ sign: event(EventTiming["After Dinner"], i) }));
    let calls = 0;
    const index = new DaughterRelationIndex<typeof rows[number]>({
      ...relation, admits(a, b) { calls++; return relation.admits(a, b); }
    });
    for (let i = 0; i < n; i++) {
      const selected: typeof rows = [];
      index.select(event(EventTiming["Before Breakfast"], i), left, rows, group => selected.push(...group));
      expect(selected).toEqual([rows[i]]);
    }
    expect(calls).toBeLessThanOrEqual(2 * n - 1);
    const eligible: typeof rows = [];
    index.select(event(EventTiming.Night), left, rows, group => eligible.push(...group));
    expect(eligible).toEqual(rows);
  }
});
