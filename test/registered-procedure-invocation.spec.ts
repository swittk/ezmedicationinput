import { expect, it, vi } from "vitest";
import { parseSig } from "../src";
import type { ParseOptions } from "../src/types";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgDaughterDeduction, HpsgPhraseRule, HpsgSign } from "../src/hpsg/signature";

type Rule = HpsgPhraseRule<HpsgClauseContext>;
interface Probe {
  index: 2 | 3 | "marked";
  replace(rule: Rule): Rule;
  complete(root: HpsgSign | undefined): void;
}
const observed = vi.hoisted(() => ({
  scheduled: undefined as Probe | undefined,
  sequence: undefined as Probe | undefined,
  prepared: undefined as Probe | undefined
}));

vi.mock("../src/hpsg/procedure-sequence-domains", async original => {
  const module = await original<typeof import("../src/hpsg/procedure-sequence-domains")>();
  return {
    ...module,
    scheduledProcedureRoot(...args: Parameters<typeof module.scheduledProcedureRoot>) {
      const probe = observed.scheduled;
      if (probe) args[2] = probe.replace(args[2]);
      const root = module.scheduledProcedureRoot(...args);
      probe?.complete(root);
      return root;
    },
    procedureSequenceDomains(...args: Parameters<typeof module.procedureSequenceDomains>) {
      const probe = observed.sequence;
      if (probe && probe.index !== "marked" && args[probe.index]) args[probe.index] = probe.replace(args[probe.index]!);
      const domain = module.procedureSequenceDomains(...args);
      if (probe && domain && "completeProduct" in domain && domain.completeProduct) {
        const complete = domain.completeProduct;
        domain.completeProduct = (inventory, unique) => {
          const root = complete(inventory, unique);
          probe.complete(root);
          return root;
        };
      } else if (probe) probe.complete(domain && "synsem" in domain ? domain : undefined);
      return domain;
    },
    preparedProcedureProduct(...args: Parameters<typeof module.preparedProcedureProduct>) {
      const probe = observed.prepared;
      if (probe && probe.index !== "marked") args[probe.index] = probe.replace(args[probe.index]);
      const product = module.preparedProcedureProduct(...args);
      probe?.complete(product && "synsem" in product ? product : undefined);
      return product;
    }
  };
});

vi.mock("../src/hpsg/utterance", async original => {
  const module = await original<typeof import("../src/hpsg/utterance")>();
  return {
    ...module,
    markedAdjunctRule() {
      const rule = module.markedAdjunctRule(), probe = observed.sequence;
      return probe?.index === "marked" ? probe.replace(rule) : rule;
    }
  };
});

function check(key: keyof typeof observed, index: Probe["index"], source: string, options?: ParseOptions) {
  function run(reject: boolean, calls: (HpsgDaughterDeduction | undefined)[]) {
    let result: HpsgSign | undefined, declarations = 0;
    const finished = new Error("Procedure invocation observed");
    observed[key] = {
      index,
      replace(rule) {
        if (rule.admission !== "join") throw new Error("Expected the registered local production");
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
        // A declined test declaration ends at this actual proof boundary.
        // It does not ask the unrestricted chart to retry the instruction.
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
  expect(run(true, denied)).toBeUndefined();
  expect(denied).toHaveLength(0);
  expect(accepted.length).toBeGreaterThan(0);
  for (const deduction of accepted) expect(deduction).toBeDefined();
}

it("checks the declared Adjacent production for a scheduled procedure", () => {
  check("scheduled", 2, "Shampoo with the medication then leave for 5 minutes then rinse thoroughly. Use twice weekly");
});
it("checks the declared Adjacent production for ordered procedures", () => {
  check("sequence", 2, "Wash hands; dry hands.");
});
it("checks the declared Adjacent production for prepared ingestion", () => {
  check("prepared", 2, "Dissolve 1 tablet in water and drink after breakfast.");
});
it("checks the declared Utterance production for a prepared time choice", () => {
  check("prepared", 3, "Pour 2 mL into a cup and apply to the wound at 09:00 or at 18:00.");
});

it("checks the typed marked-adjunct declaration in an ordered procedure", () => {
  check("sequence", "marked", "เขย่าขวดก่อนใช้; เทลงฝ่ามือ; ผสมน้ำเล็กน้อย; ถูให้เกิดฟอง; ใช้ล้างเฉพาะอวัยวะเพศภายนอก; ล้างออกด้วยน้ำสะอาด; ห้ามสวนล้างช่องคลอด", { locale: "th" });
});
