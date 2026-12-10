import { expect, it, vi } from "vitest";
import { parseSig } from "../src/index";
import { tokenize } from "../src/parser";
import * as chart from "../src/hpsg/chart";

it.each([
  ["Clean the wound then rinse with water after use", "after"],
  ["Shake bottle then rinse with water before use", "before"],
  ["Wash hands before and after use then rinse with clean water after use", "after"]
])("retains the procedural argument on the target of the sequence in %s", (source, relation) => {
  const probe = vi.spyOn(chart, "parseHpsgChart");
  try {
    parseSig(source);
    const limit = tokenize(source).length;
    const roots = probe.mock.results.flatMap(r => r.type === "return"
      ? r.value.signs.filter(s => s.span.start === 0 && s.span.end === limit) : []);
    expect(roots.length).toBeGreaterThan(0);
    for (const { synsem } of roots) {
      const activity = synsem.cont.eventSelections?.find(event => event.source.end === source.length);
      expect(activity?.owner?.predicate.lemma).toBe("rinse");
      expect(activity?.representation).toBe("instruction");
      expect(activity?.arguments?.[0]).toMatchObject({ role: "activity", relation });
      expect(activity?.owner?.args).toContain(activity?.arguments?.[0]);
    }
  } finally {
    probe.mockRestore();
  }
});
