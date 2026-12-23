import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { nativeCombinationAuditProgram } from "./check-native-combination-registry.mjs";
import { nativeOwnershipPublicationViolations } from "./native-ownership-publication.mjs";

test("only the registered native publication consumes its original payload and live witness", () => {
  const forest = resolve("src/hpsg/constraint-forest.ts");
  const source = readFileSync(forest, "utf8");
  // These model legal TypeScript aliases and well-typed values from a
  // different occurrence, not calls that merely fail typechecking.
  const mutated = source
    .replace("const result = operation.compose(active, left, right,",
      "const result = operation.compose(active, right, left,")
    .replace("edge.active, left, right,\n      edge.left.start",
      "edge.active, right, left,\n      edge.left.start")
    .replace("query.compose(producer, active, left.active, right.active,",
      "query.compose(producer, active, right.active, right.active,")
    .replace("publishedCurrent?.(query.operation, active)", "publishedCurrent?.(query.operation, left.active)")
    .replace("publishedCurrent?.(value.row.query.operation, edge.active)", "publishedCurrent?.(value.row.query.operation, edge.left.active!)")
    .replace("payloadSign(value.payload, value.payloadOwner)", "payloadSign(value.payload, value.node.producer!.plan.constraint!.nativePayload!)");
  assert.notEqual(mutated, source);
  const other = resolve("src/hpsg/__publication-authority-mutation.ts");
  const fixture = new Map([[forest, mutated], [other, `
    import type { HpsgNativePayload, HpsgCurrentDaughterQuery } from "./signature";
    export function move(operation: HpsgNativePayload, query: HpsgCurrentDaughterQuery) {
      const property = "compose";
      const first = operation[property];
      const { materialize: publish } = operation;
      const transfer = Reflect.get(query, "transfer");
      const raw = (operation as { compose: (...values: object[]) => void }).compose;
      const stored = operation as { compose: (...values: object[]) => void };
      return [first, publish, transfer, raw, stored.compose];
    }
  `]]);
  const issues = nativeOwnershipPublicationViolations(nativeCombinationAuditProgram(fixture));
  const authorized = issues.filter(issue => issue.startsWith("hpsg/constraint-forest.ts:"));
  assert.equal(authorized.length, 6, issues.join("\n"));
  for (const wanted of ["HpsgNativePayload.compose", "HpsgCurrentDaughterQuery.compose", "HpsgCurrentDaughterQuery.transfer", "CompiledConstraintPlan.publishedCurrent", "payloadSign"])
    assert.ok(authorized.some(issue => issue.includes(wanted)), issues.join("\n"));
  const detached = issues.filter(issue => issue.startsWith("hpsg/__publication-authority-mutation.ts:"));
  assert.equal(detached.length, 5, issues.join("\n"));
  for (const wanted of ["HpsgNativePayload.compose", "HpsgNativePayload.materialize", "HpsgCurrentDaughterQuery.transfer"])
    assert.ok(detached.some(issue => issue.includes(wanted)), issues.join("\n"));
});
