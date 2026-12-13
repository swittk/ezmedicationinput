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

it("consults the strongest live projected prefix through ties and withdrawals", () => {
  const tokens = tokenize("one");
  const synsem = { head: { dose: { value: 1 } }, valence: {}, cont: {} };
  const dominates = rankedInterfaceWitnesses("dose-sign", s => s);
  let reads = 0;
  const row = Array.from({ length: 32 }, (_, i) => {
    const sign = lexicalSign({ type: "dose-sign", tokens, rule: "prefix", synsem, score: i >> 1 });
    if (!(i & 1)) sign.evidence.push(sign.evidence[0]);
    let live = true;
    return { get sign() { reads++; return live ? sign : undefined; }, retire() { live = false; } };
  });
  for (let i = row.length - 1; i >= 0; i--) {
    expect(dominates(row, 1, synsem, (i >> 1) + 1, 3)).toBe(false);
    expect(dominates(row, 1, synsem, i >> 1, 1)).toBe(Boolean(i & 1));
    expect(dominates(row, 1, synsem, i >> 1, 2)).toBe(true);
    row[i].retire();
  }
  expect(dominates(row, 1, synsem, 0, 2)).toBe(false);
  expect(reads).toBeLessThanOrEqual(5 * row.length);
});
