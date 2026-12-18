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

  it("reads a different registered compound state by the same vocabulary", () => {
    const [item] = parseSig("Leave the patch completely dry for 10 minutes").items;
    expect(item.meta.leftoverText).toBeUndefined();
    expect(item.longText).toBe("Leave patch completely dry for 10 minutes.");
  });

  it("keeps an independently authored Place after a delimiter", () => {
    // The later phase needs its own detached Action port to clear the leftover
    // report; this pins that both authored instructions are retained.
    const [item] = parseSig("Leave the patch in place for 10 minutes; place 1 tablet under the tongue").items;
    expect(item.longText).toBe("Leave patch in place for 10 minutes. Place 1 tablet under the tongue.");
  });
});
