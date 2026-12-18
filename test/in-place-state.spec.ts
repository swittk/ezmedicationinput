import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("a registered state that spans a lexical predicate", () => {
  it("is read by its own Leave Action with the duration it states", () => {
    const [item, ...rest] = parseSig("Leave the patch in place for 1 day").items;
    expect(rest).toHaveLength(0);
    expect(item.meta.leftoverText).toBeUndefined();
    expect(item.longText).toBe("Leave patch in place for 1 day.");
  });

  it("keeps the one-word state reading", () => {
    const [item] = parseSig("Leave the patch dry for 10 minutes").items;
    expect(item.meta.leftoverText).toBeUndefined();
    expect(item.longText).toBe("Leave patch dry for 10 minutes.");
  });
});
