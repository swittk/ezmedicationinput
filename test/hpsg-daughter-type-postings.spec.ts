import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { emptySynsem, lexicalSign, type HpsgGrammar, type HpsgPhraseRule, type HpsgType } from "../src/hpsg/signature";
import { HPSG_TYPE_SYSTEM } from "../src/hpsg/type-system";
import { tokenize } from "../src/parser";

it("preserves wildcard, parent conjunction, and declaration order after a grammar expands", () => {
  const name = (part: string) => ("dot-posting-" + part) as HpsgType;
  const a = name("parent-a"), b = name("parent-b"), child = name("child"), right = name("right");
  const irrelevant = name("irrelevant");
  for (const type of [a, b, right, irrelevant, name("mother")]) HPSG_TYPE_SYSTEM.addType({name: type, parents: ["sign"]});
  HPSG_TYPE_SYSTEM.addType({name: child, parents: [b, a]});
  const run = (expand: boolean) => {
    const tokens = tokenize("take tablet");
    const calls: string[] = [];
    type Context = { tokens: typeof tokens };
    const rule = (id: string, left?: HpsgType, right?: HpsgType): HpsgPhraseRule<Context> => ({
      id, left, right,
      combine(_context, first, second) {
        calls.push(id);
        if (id === "inherited-a") return lexicalSign({type: name("mother"), rule: id,
          tokens: [...first.tokens, ...second.tokens], synsem: emptySynsem(), score: 3});
      }
    });
    const both = rule("both", b, right);
    both.daughterKeys = [{}, {left: sign => sign.type === child}];
    const rules = [rule("inherited-a", a, right), rule("wildcard"), both, rule("right-only", undefined, right)];
    if (expand) for (let i = 0; i < 128; i++) rules.splice(1, 0, rule("unrelated-" + i, irrelevant, irrelevant));
    const grammar: HpsgGrammar<Context> = {
      lexicalRules: [{ id: "posting-fixture", match: (context, index) => [lexicalSign({
        type: index ? right : child, rule: "posting-fixture", tokens: [context.tokens[index]], synsem: emptySynsem()
      })] }],
      phraseRules: rules
    };
    const result = parseHpsgChart({tokens}, grammar);
    return {calls, best: result.best?.type};
  };
  const expected = {calls: ["inherited-a", "wildcard", "both", "right-only"], best: name("mother")};
  expect(run(false)).toEqual(expected);
  expect(run(true)).toEqual(expected);
  HPSG_TYPE_SYSTEM.addType({name: child, parents: [b]});
  expect(run(true).calls).toEqual(["wildcard", "both", "right-only"]);
});
