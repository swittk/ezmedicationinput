import { expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { selectedActionOrigin } from "../src/hpsg/action-binding";

it.each([
  ["1 tablet now and repeat 2 tablets if pain persists every 6 hours or wash hands", "if pain persists"],
  ["1 tablet now and repeat 2 tablets as needed every 6 hours or wash hands", "as needed"],
  ["1 tablet now then repeat 2 tablets every 6 hours PRN or wash hands", "PRN"],
  ["1 เม็ดทันที, กินซ้ำ 2 เม็ดทุก 6 ชั่วโมงถ้าจำเป็น หรือล้างมือ", "ถ้าจำเป็น"]
] as const)("keeps the dependent interval inside the left Action in %s", (source, local) => {
  const { valence, cont } = parseClauseSign(source)!.synsem;
  const link = valence.instructionCoordinations!.find(marker => marker.coordination === "disjunction")!;
  const { left, right } = link;
  expect(left.predicate.semanticClass).toBe("repeat");
  expect(right.predicate.semanticClass).toBe("cleanse");
  expect(right.args.map(a => a.role)).toEqual(["site"]);
  const period = left.args.find(a => a.role === "time")!;
  expect(period.coding?.code).toBe("Q6H");
  expect(period.span!.end).toBeLessThanOrEqual(link.sourceRange.start);
  const start = source.indexOf(local), end = start + local.length;
  const manner = left.args.find(a => a.role === "manner");
  if (local === "PRN" || local === "as needed") {
    expect(manner?.span).toEqual({ start, end });
    expect(cont.scopedAdministrations?.length ?? 0).toBe(0);
  } else {
    expect(manner).toBeUndefined();
    const guard = cont.scopedAdministrations![0].condition;
    expect(guard).toMatchObject({ sourceStart: start, sourceEnd: end, targetStart: left.span.start, targetEnd: left.span.end });
    expect(guard.frames.map(selectedActionOrigin)).toContain(selectedActionOrigin(left));
  }
});
