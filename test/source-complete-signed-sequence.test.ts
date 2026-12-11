import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";
describe("Source-complete signed native sequence", () => {
  it("preserves every occurrence and authored connector across a long repeated prohibition", () => {
    const members = ["rub the eye", "touch the applicator", "rinse with water", "wash the face"];
    const source = "Do not " + members.concat(members, members, members).join(" or ") + ".";
    const q = parseSig(source, { locale: "en" });
    expect(q.meta.canonical?.clauses).toHaveLength(1);
    const g = q.meta.canonical!.clauses[0].instructionGraph!;
    expect(g.actions.map(a => a.polarity)).toEqual(Array(16).fill("negate"));
    expect(g.connectorSpans?.map(e => e.coordination)).toEqual(Array(15).fill("disjunction"));
    expect(g.actions.map(a => source.slice(a.span.start, a.span.end).replace(/^Do not /, "")))
      .toEqual(members.concat(members, members, members));
  });
});