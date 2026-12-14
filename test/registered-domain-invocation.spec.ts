import { expect, it, vi } from "vitest";
import { parseSig } from "../src";
import type { ParseOptions } from "../src/types";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgDaughterDeduction, HpsgPhraseRule, HpsgSign } from "../src/hpsg/signature";

type Rule = HpsgPhraseRule<HpsgClauseContext>;
interface Probe {
  index: 2 | 3 | 4;
  replace(rule: Rule): Rule;
  complete(root: HpsgSign | undefined): void;
}
const observed = vi.hoisted(() => ({
  calendar: undefined as Probe | undefined,
  conditional: undefined as Probe | undefined,
  activity: undefined as Probe | undefined
}));

vi.mock("../src/hpsg/calendar-position-domains", async original => {
  const module = await original<typeof import("../src/hpsg/calendar-position-domains")>();
  return { ...module, calendarPositionRoot(...args: Parameters<typeof module.calendarPositionRoot>) {
    const probe = observed.calendar;
    if (probe) args[probe.index] = probe.replace(args[probe.index]);
    const root = module.calendarPositionRoot(...args);
    probe?.complete(root);
    return root;
  } };
});

vi.mock("../src/hpsg/conditional-directives", async original => {
  const module = await original<typeof import("../src/hpsg/conditional-directives")>();
  return { ...module, conditionalDirectives(...args: Parameters<typeof module.conditionalDirectives>) {
    const probe = observed.conditional;
    if (probe && args[2]) args[2] = probe.replace(args[2]);
    const domain = module.conditionalDirectives(...args);
    if (probe && domain && "completeProduct" in domain && domain.completeProduct) {
      const complete = domain.completeProduct;
      domain.completeProduct = (inventory, unique) => {
        const root = complete(inventory, unique);
        probe.complete(root);
        return root;
      };
    }
    return domain;
  } };
});

vi.mock("../src/hpsg/directive-domains", async original => {
  const module = await original<typeof import("../src/hpsg/directive-domains")>();
  return { ...module, completeSelectedActivityCover(...args: Parameters<typeof module.completeSelectedActivityCover>) {
    const probe = observed.activity;
    if (probe) args[2] = probe.replace(args[2]);
    const domain = module.completeSelectedActivityCover(...args);
    if (probe && domain?.completeProduct) {
      const complete = domain.completeProduct;
      domain.completeProduct = (inventory, unique) => {
        const root = complete(inventory, unique);
        probe.complete(root);
        return root;
      };
    }
    return domain;
  } };
});

function check(key: keyof typeof observed, index: Probe["index"], source: string, options?: ParseOptions) {
  function run(reject: boolean, calls: (HpsgDaughterDeduction | undefined)[]) {
    let result: HpsgSign | undefined, declarations = 0;
    const finished = new Error("Domain invocation observed");
    observed[key] = {
      index,
      replace(rule) {
        if (rule.admission !== "join") throw new Error("This domain requires a registered local join");
        return {
          ...rule,
          daughterRelation: reject ? () => ({
            left: sign => sign.span.end, right: sign => sign.span.start,
            admits() { declarations++; return false; }
          }) : rule.daughterRelation,
          combine(context, left, right, accept, deduction, guard) {
            calls.push(deduction);
            return rule.combine(context, left, right, accept, deduction, guard);
          }
        };
      },
      complete(root) {
        if (!calls.length && !declarations) return;
        result = root;
        // Observe the live synchronous domain before its chart releases
        // the reader. A rejected test declaration needs no agenda replay.
        throw finished;
      }
    };
    try { expect(() => parseSig(source, options)).toThrow(finished); }
    finally { observed[key] = undefined; }
    return result;
  }
  const accepted: (HpsgDaughterDeduction | undefined)[] = [];
  const denied: (HpsgDaughterDeduction | undefined)[] = [];
  expect(run(false, accepted)).toBeDefined();
  const rejected = run(true, denied);
  expect(denied).toHaveLength(0);
  expect(rejected).toBeUndefined();
  expect(accepted.length).toBeGreaterThan(0);
  for (const deduction of accepted) expect(deduction).toBeDefined();
}

it.each([["Adjacent", 2], ["Event", 3], ["Utterance", 4]] as const)(
  "honors the registered %s declaration on actual calendar operands", (_name, index) => {
    check("calendar", index, "Take 1 tablet at 08:00 on Monday and at 20:00 on Thursday.");
  });

it("honors the declared Adjacent admission while joining independently guarded Thai directives", () => {
  check("conditional", 2, "ถ้าระคายเคือง ล้างหน้า ถ้าผิวแดง ล้างมือ", { locale: "th" });
});

it("honors the declared Utterance admission of independently punctuated applications", () => {
  check("activity", 2, "Apply to the wound with gauze daily.; Apply to the arm with cotton once daily.");
});
