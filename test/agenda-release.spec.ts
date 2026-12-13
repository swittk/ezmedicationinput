import { expect, it } from "vitest";
import { compareAgendaOrder, pairAgendaOrder, RELEASE_PHASE, type AgendaOrder } from "../src/hpsg/agenda-order";

it("puts newly enabled partners after the completed agenda and before their own successors", () => {
  const early: AgendaOrder = { kind: "lexical", index: 0 };
  const last: AgendaOrder = { kind: "lexical", index: 1 };
  const before = pairAgendaOrder(early, last, 0);
  const event = (serial: number, partner: AgendaOrder): AgendaOrder => ({
    kind: "phrase", owner: before, phase: RELEASE_PHASE, partner, rule: 0, serial,
  });
  // The fixed signs can be requested in the reverse of their lexical order.
  const a = event(0, last), b = event(1, early);
  const left = pairAgendaOrder(before, a, 0);
  const right = pairAgendaOrder(b, before, 0);
  expect(compareAgendaOrder(before, a)).toBeLessThan(0);
  expect(compareAgendaOrder(a, b)).toBeLessThan(0);
  expect(compareAgendaOrder(b, left)).toBeLessThan(0);
  expect(compareAgendaOrder(left, right)).toBeLessThan(0);
  // An ordinary adjacent result remains visible on its owner's other side.
  const ordinary = pairAgendaOrder(early, before, 0);
  if (ordinary.kind !== "phrase") throw new Error("missing adjacent result");
  expect(ordinary.owner).toBe(early);
});
