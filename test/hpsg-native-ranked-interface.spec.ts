import { expect, it } from "vitest";
import { rankedInterfaceWitnesses } from "../src/hpsg/native-relation-admission";
import { lexicalSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it("uses live ranked witnesses only, and drops prior receipts on rewind", () => {
  const tokens = tokenize("one");
  const first = lexicalSign({ type: "dose-sign", tokens, rule: "native-first", score: 1,
    synsem: { head: { dose: { value: 1, unit: "tab" } }, valence: {}, cont: {} } });
  const alternative = lexicalSign({ type: "dose-sign", tokens, rule: "native-second", score: 2,
    synsem: { head: { dose: { value: 2, unit: "tab" } }, valence: {}, cont: {} } });
  const admitsRank = rankedInterfaceWitnesses("dose-sign", synsem => synsem);
  let current = [{ sign: first }];
  expect(admitsRank(current, 1, first.synsem, 1, first.evidence.length)).toBe(true);
  expect(admitsRank(current, 1, first.synsem, 2, first.evidence.length)).toBe(false);
  expect(admitsRank(current, 1, alternative.synsem, 1, 1)).toBe(false);
  current = [{ sign: alternative }];
  expect(admitsRank(current, 1, first.synsem, 1, 2)).toBe(false);
  expect(admitsRank(current, 1, alternative.synsem, 2, 1)).toBe(true);
});
