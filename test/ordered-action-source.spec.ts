import { preserveSelectedActionOrigin } from "../src/action-origin";
import { expect, it } from "vitest";
import { orderedActionMembers, orderedOriginPosition, methodOwnerPosition,
  joinOrderedActionSources, materializeOrderedActionSource, hasOrderedActionOrigins,
  selectActionArguments } from "../src/hpsg/action-binding";
import { JoinedVector, JoinedCoverage, foldPhaseRow, phasePrefixes, type SourceVector } from "../src/hpsg/source-history";
import { selectedActionScope } from "../src/hpsg/action-scope";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";

function sourceAction(start: number): AdviceFrame {
  return {
    predicate: { lemma: "use", semanticClass: "administration" },
    args: [{ role: AdviceArgumentRole.Object, text: "cream", span: { start: start + 4, end: start + 9 } }],
    force: AdviceForce.Instruction, sourceText: "use cream", span: { start, end: start + 9 }
  };
}

it.each([2, 4, 8, 16])("preserves exact source owners and order through %s joined Actions", count => {
  const origins: AdviceFrame[] = [], selected: AdviceFrame[] = [];
  for (let i = 0; i < count; i++) {
    const original = sourceAction(i * 20);
    origins.push(original);
    // A selected constructor can narrow its current span. The Method and
    // original occurrence still belong to the full lexical source.
    selected.push(preserveSelectedActionOrigin(original, { ...original,
      span: { start: i * 20 + 4, end: i * 20 + 9 } }));
  }
  let prefix = [selected[0]];
  for (let length = 2; length <= count; length++) {
    prefix = orderedActionMembers(prefix, [selected[length - 1]]);
    expect(prefix).toHaveLength(length);
    for (let index = 0; index < length; index++) {
      expect(prefix[index]).toBe(selected[index]);
      expect(orderedOriginPosition(prefix, origins[index])).toBe(index);
      expect(orderedOriginPosition(prefix, { ...origins[index] })).toBe(-1);
      expect(methodOwnerPosition(prefix, { verb: "use",
        sourceRange: { start: index * 20, end: index * 20 + 3 } })).toBe(index);
      expect(methodOwnerPosition(prefix, { verb: "use",
        sourceRange: { start: index * 20 + 9, end: index * 20 + 10 } })).toBe(-1);
      expect(selectedActionScope(origins[index].args[0].span!, prefix,
        undefined, undefined, origins[index], AdviceArgumentRole.Object).owner).toBe(selected[index]);
    }
    if (length < count) expect(orderedOriginPosition(prefix, origins[length])).toBe(-1);
    const last = selected[length - 1];
    expect(methodOwnerPosition(prefix, { verb: "use", sourceRanges: [
      { start: last.span.start, end: last.span.end }, { start: 0, end: 3 }
    ] })).toBe(0);
  }
  let right = [selected[count - 1]];
  for (let index = count - 2; index >= 0; index--) right = orderedActionMembers([selected[index]], right);
  for (let index = 0; index < count; index++) {
    expect(right[index]).toBe(prefix[index]);
    expect(orderedOriginPosition(right, origins[index])).toBe(index);
  }
});

it("retains exact predecessor selection, independent readings and fresh replacements", () => {
  const first = sourceAction(0), last = sourceAction(20);
  const earlier = selectActionArguments(first, first.args.slice());
  const current = preserveSelectedActionOrigin(earlier, { ...earlier });
  const sibling = preserveSelectedActionOrigin(first, { ...first });
  const actions = orderedActionMembers([current], [last]);
  for (const owner of [first, earlier, current])
    expect(methodOwnerPosition(actions, { verb: "use", actionOwner: owner })).toBe(0);
  expect(methodOwnerPosition(actions, { verb: "use", actionOwner: sibling })).toBe(-1);
  expect(methodOwnerPosition(actions, { verb: "use", actionOwner: { ...first } })).toBe(-1);
  const replacement = orderedActionMembers([sibling], [last]);
  expect(methodOwnerPosition(replacement, { verb: "use", actionOwner: earlier })).toBe(-1);
  expect(methodOwnerPosition(replacement, { verb: "use", actionOwner: sibling })).toBe(0);
  expect(methodOwnerPosition(actions, { verb: "use", actionOwner: earlier })).toBe(0);
  // Without an ordered source certificate, the ordinary caller retains
  // both same-origin alternatives and its first actual owner position.
  expect(methodOwnerPosition([sibling, current, last], { verb: "use", actionOwner: earlier })).toBe(1);
});


it.each([2, 4, 8, 16])("materializes only the requested %s-Action source while keeping exact owners", count => {
  const origins: AdviceFrame[] = [], actions: AdviceFrame[] = [];
  for (let i = 0; i < count; i++) {
    const original = sourceAction(i * 20);
    origins.push(original);
    actions.push(preserveSelectedActionOrigin(original, { ...original }));
  }
  const joins: JoinedVector<AdviceFrame>[] = [];
  let source: SourceVector<AdviceFrame> = [actions[0]];
  for (let i = 1; i < actions.length; i++) {
    const joined = joinOrderedActionSources(source, [actions[i]]);
    joins.push(joined);
    source = joined;
  }
  for (const joined of joins) expect(joined.values).toBeUndefined();
  const root = joins[joins.length - 1], flat = materializeOrderedActionSource(root);
  expect(Array.isArray(flat)).toBe(true);
  expect(hasOrderedActionOrigins(flat)).toBe(true);
  expect(materializeOrderedActionSource(root)).toBe(flat);
  for (let i = 0; i < count; i++) {
    expect(flat[i]).toBe(actions[i]);
    expect(orderedOriginPosition(flat, origins[i])).toBe(i);
    expect(orderedOriginPosition(flat, { ...origins[i] })).toBe(-1);
  }
  for (let i = 0; i + 1 < joins.length; i++) expect(joins[i].values).toBeUndefined();
  // A later source retains this exact proof, including after an ordinary
  // consumer requested its current prefix. No reconstructed owner enters it.
  const next = sourceAction(count * 20);
  const extension = joinOrderedActionSources(flat, [next]);
  expect(extension.left).toBe(root);
  expect(extension.values).toBeUndefined();
  expect(materializeOrderedActionSource(extension)[count]).toBe(next);
  expect(flat).toHaveLength(count);
});


it.each([2, 4, 8, 16])("folds %s original Action owners without materializing joined source arrays", count => {
  const actions: AdviceFrame[] = [];
  for (let i = 0; i < count + 2; i++) actions.push(sourceAction(i * 20));
  const joins: JoinedVector<AdviceFrame>[] = [];
  let source: SourceVector<AdviceFrame> = [actions[0]];
  for (let i = 1; i < count; i++) {
    const joined = joinOrderedActionSources(source, [actions[i]]);
    joins.push(joined);
    source = joined;
  }
  interface Row { owners: AdviceFrame[] }
  const rows = new WeakMap<object, Row>();
  const visited: AdviceFrame[] = [];
  const append = (row: Row | undefined, item: AdviceFrame): Row => {
    visited.push(item);
    return { owners: (row?.owners ?? []).concat(item) };
  };
  const compose = (left: Row, right: Row): Row => ({ owners: left.owners.concat(right.owners) });
  const root = joins[joins.length - 1];
  const result = foldPhaseRow(root, rows, append, compose)!;
  expect(result.owners).toHaveLength(count);
  for (let i = 0; i < count; i++) expect(result.owners[i]).toBe(actions[i]);
  expect(visited).toEqual(actions.slice(0, count));
  visited.length = 0;
  for (let i = 0; i < joins.length; i++) {
    const prefix = foldPhaseRow(joins[i], rows, append, compose)!;
    expect(prefix.owners).toHaveLength(i + 2);
    for (let j = 0; j < prefix.owners.length; j++) expect(prefix.owners[j]).toBe(actions[j]);
  }
  expect(visited).toHaveLength(0);
  // The original ordered row composes both cached branches without rereading either.
  const right = new JoinedVector([actions[count]], [actions[count + 1]]);
  expect(foldPhaseRow(right, rows, append, compose)!.owners).toEqual(actions.slice(count));
  visited.length = 0;
  const extension = new JoinedVector(root, right);
  const extended = foldPhaseRow(extension, rows, append, compose)!;
  expect(extended.owners).toEqual(actions);
  expect(visited).toHaveLength(0);
  for (const joined of joins.concat(right, extension)) expect(joined.values).toBeUndefined();
});

it("preserves zero, empty and failed phase folds without reading later owners", () => {
  const rows = new WeakMap<object, number | false>();
  const visited: number[] = [];
  const append = (row: number | false | undefined, item: number): number | false => {
    visited.push(item);
    return item < 0 ? false : (row === false ? 0 : row ?? 0) + item;
  };
  const compose = (left: number | false, right: number | false): number | false =>
    left === false || right === false ? false : left + right;
  const empty = new JoinedVector<number>([], []);
  expect(foldPhaseRow(empty, rows, append, compose)).toBeUndefined();
  expect(rows.has(empty)).toBe(false);
  const zero = [0];
  expect(foldPhaseRow(zero, rows, append, compose)).toBe(0);
  visited.length = 0;
  const right = new JoinedVector([1], [-1, 99]);
  const root = new JoinedVector(zero, right);
  expect(foldPhaseRow(root, rows, append, compose)).toBe(false);
  expect(visited).toEqual([1, -1]);
  visited.length = 0;
  const extension = new JoinedVector(root, [100]);
  expect(foldPhaseRow(extension, rows, append, compose)).toBe(false);
  expect(visited).toHaveLength(0);
  for (const source of [empty, right, root, extension]) expect(source.values).toBeUndefined();
});

it("reuses certified array prefixes while keeping independent observation namespaces", () => {
  const first = sourceAction(0), second = sourceAction(20), oldTail = sourceAction(40), newTail = sourceAction(60);
  const prefix = new JoinedVector([first], [second]);
  const root = new JoinedVector(prefix, [oldTail]);
  interface Row { owners: AdviceFrame[] }
  const rows = new WeakMap<object, Row>();
  const visited: AdviceFrame[] = [];
  const append = (row: Row | undefined, item: AdviceFrame): Row => {
    visited.push(item);
    return { owners: (row?.owners ?? []).concat(item) };
  };
  const compose = (left: Row, right: Row): Row => ({ owners: left.owners.concat(right.owners) });
  expect(foldPhaseRow(root, rows, append, compose)!.owners).toEqual([first, second, oldTail]);
  const revised = [first, second, newTail];
  phasePrefixes.set(revised, prefix);
  visited.length = 0;
  expect(foldPhaseRow(revised, rows, append, compose)!.owners).toEqual(revised);
  expect(visited).toEqual([newTail]);
  visited.length = 0;
  expect(foldPhaseRow(root, new WeakMap<object, Row>(), append, compose)!.owners).toEqual([first, second, oldTail]);
  expect(visited).toEqual([first, second, oldTail]);
  expect(prefix.values).toBeUndefined();
  expect(root.values).toBeUndefined();
});

it("folds authoritative published coverage without caching duplicate raw children", () => {
  const source = new JoinedCoverage([0, 1], [1, 2]);
  const published = source.values!;
  expect(published).toEqual([0, 1, 2]);
  expect(source.length).toBe(3);
  const rows = new WeakMap<object, number>();
  const visited: number[] = [];
  const append = (row: number | undefined, item: number): number => {
    visited.push(item);
    return (row ?? 0) + item;
  };
  const compose = (left: number, right: number) => left + right;
  expect(foldPhaseRow(source, rows, append, compose)).toBe(3);
  expect(visited).toEqual(published);
  expect(rows.get(published)).toBe(3);
  visited.length = 0;
  expect(foldPhaseRow(published, rows, append, compose)).toBe(3);
  expect(visited).toHaveLength(0);
  const extension = new JoinedCoverage(source, [3]);
  expect(extension.values).toBeUndefined();
  expect(foldPhaseRow(extension, rows, append, compose)).toBe(6);
  expect(visited).toEqual([3]);
  expect(source.values).toBe(published);
  expect(extension.values).toBeUndefined();
});
