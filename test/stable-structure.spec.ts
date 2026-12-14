import { describe, expect, it, vi } from "vitest";
import { cloneStructuredValue, equalStructuredValues, hashStructuredValue } from "../src/stable-structure";

describe("structured comparison, cloning and candidate hashing", () => {
  it("ignores object property insertion order recursively", () => {
    const left = { relation: "before", activity: { text: "exercise", coding: { code: "x", system: "s" } }, offset: 15 };
    const right = { offset: 15, activity: { coding: { system: "s", code: "x" }, text: "exercise" }, relation: "before" };
    expect(equalStructuredValues(left, right)).toBe(true);
    expect(hashStructuredValue(left)).toBe(hashStructuredValue(right));
  });

  it("preserves array order and scalar types", () => {
    expect(equalStructuredValues({ values: [1, 2] }, { values: [2, 1] })).toBe(false);
    expect(equalStructuredValues({ value: 1 }, { value: "1" })).toBe(false);
    expect(equalStructuredValues({ value: 1 }, { value: 2 })).toBe(false);
    expect(equalStructuredValues(null, {})).toBe(false);
    expect(equalStructuredValues([], {})).toBe(false);
  });

  it("treats optional undefined fields symmetrically without ignoring a real edit", () => {
    const absent = { value: 1 };
    const optional = { value: 1, unit: undefined };
    const defined = { value: 1, unit: "mL" };
    expect(equalStructuredValues(absent, optional)).toBe(true);
    expect(equalStructuredValues(optional, absent)).toBe(true);
    expect(hashStructuredValue(absent)).toBe(hashStructuredValue(optional));
    expect(equalStructuredValues(optional, defined)).toBe(false);
    expect(equalStructuredValues(defined, optional)).toBe(false);
    expect(equalStructuredValues(absent, defined)).toBe(false);
    expect(equalStructuredValues(defined, absent)).toBe(false);
  });

  it("does not alias independently editable nested metadata", () => {
    const source = { dose: { value: 1, unit: "mL" }, extensions: [
      { url: "urn:test:unknown", nested: { retained: "yes" } }
    ], optional: undefined };
    const first = cloneStructuredValue(source);
    const second = cloneStructuredValue(source);
    first.dose.value = 2;
    first.extensions[0].nested.retained = "edited";
    expect(source.dose.value).toBe(1);
    expect(second.dose.value).toBe(1);
    expect(second.extensions[0].nested.retained).toBe("yes");
    expect(Object.prototype.hasOwnProperty.call(first, "optional")).toBe(true);
  });

  it("never uses JSON or invokes toJSON during equality, cloning or hashing", () => {
    const source = { dose: { value: 1, unit: "mL" }, toJSON: vi.fn(() => ({ corrupt: true })) };
    const stringify = vi.spyOn(JSON, "stringify").mockImplementation(() => { throw new Error("not a transport boundary"); });
    const parse = vi.spyOn(JSON, "parse").mockImplementation(() => { throw new Error("not a transport boundary"); });
    let copy: typeof source;
    let equal: boolean;
    let hashesEqual: boolean;
    try {
      copy = cloneStructuredValue(source);
      equal = equalStructuredValues(source, copy);
      hashesEqual = hashStructuredValue(source) === hashStructuredValue(copy);
    } finally {
      stringify.mockRestore();
      parse.mockRestore();
    }
    expect(copy!.dose).toEqual({ value: 1, unit: "mL" });
    expect(equal!).toBe(true);
    expect(hashesEqual!).toBe(true);
    expect(source.toJSON).not.toHaveBeenCalled();
  });
});


it.each([[1, 1], [3, 5], [7, 11], [15, 17], [31, 37]])(
  "compares shared value graphs by distinct nodes, widths %s and %s", (leftWidth, rightWidth) => {
    let reads = 0;
    const depth = 12;
    function graph(width: number): object {
      let layer: object[] = Array.from({ length: width }, () => ({ value: 1 }));
      for (let level = 0; level < depth; level++) {
        const prior = layer;
        layer = [];
        for (let index = 0; index < width; index++) {
          const first = prior[index], second = prior[(index + 1) % width];
          layer.push({
            get first() { reads++; return first; },
            get second() { reads++; return second; }
          });
        }
      }
      return layer[0];
    }
    expect(equalStructuredValues(graph(leftWidth), graph(rightWidth))).toBe(true);
    expect(reads).toBeLessThanOrEqual(16 * (leftWidth + rightWidth) * depth);
  }
);

it("keeps independent equal metadata equivalent and rechecks later edits", () => {
  const shared = { nested: { value: 1 } };
  const left = { first: shared, second: shared };
  const right = { first: { nested: { value: 1 } }, second: { nested: { value: 1 } } };
  expect(equalStructuredValues(left, right)).toBe(true);
  right.second.nested.value = 2;
  expect(equalStructuredValues(left, right)).toBe(false);
  right.second.nested.value = 1;
  expect(equalStructuredValues(left, right)).toBe(true);
  expect(equalStructuredValues(right, left)).toBe(true);
});


it("visits ignored optional fields once across independent equal records", () => {
  const width = 64, count = 64;
  let reads = 0;
  const wide: Record<string, unknown> = {};
  for (let index = 0; index < width; index++)
    Object.defineProperty(wide, "optional" + index, { enumerable: true, get() { reads++; return undefined; } });
  const left = Array.from({ length: count }, () => wide);
  const right = Array.from({ length: count }, () => ({}));
  expect(equalStructuredValues(left, right)).toBe(true);
  expect(reads).toBeLessThanOrEqual(4 * width + 2 * count);
});

it.each(["local", "caller"])("hashes each shared data node once with a %s cache", mode => {
  let reads = 0;
  const depth = 12;
  let value: object = { value: 1 };
  for (let level = 0; level < depth; level++) {
    const child = value;
    value = {
      get first() { reads++; return child; },
      get second() { reads++; return child; }
    };
  }
  const actual = hashStructuredValue(value, mode === "caller" ? new WeakMap() : undefined);
  expect(reads).toBeLessThanOrEqual(4 * depth);
  expect(actual).toBe(hashStructuredValue(cloneStructuredValue(value)));
});

it.each(["local", "caller"])("hashes ignored optional fields once with a %s cache", mode => {
  const width = 64, count = 64;
  let reads = 0;
  const wide: Record<string, unknown> = {};
  for (let index = 0; index < width; index++)
    Object.defineProperty(wide, "optional" + index, { enumerable: true, get() { reads++; return undefined; } });
  const value = Array.from({ length: count }, () => wide);
  expect(hashStructuredValue(value, mode === "caller" ? new WeakMap() : undefined))
    .toBe(hashStructuredValue(Array.from({ length: count }, () => ({}))));
  expect(reads).toBeLessThanOrEqual(2 * width);
});

it("rechecks edited shared metadata on each default hash call", () => {
  const shared = { value: 1 };
  const value = { first: shared, second: shared };
  const before = hashStructuredValue(value);
  shared.value = 2;
  expect(hashStructuredValue(value)).toBe(hashStructuredValue({ first: { value: 2 }, second: { value: 2 } }));
  expect(hashStructuredValue(value)).not.toBe(before);
  shared.value = 1;
  expect(hashStructuredValue(value)).toBe(before);
});

it.each(["object", "array"])("hashes shared flat %s payloads once", kind => {
  const text = "structured metadata ".repeat(128);
  let reads = 0;
  const leaf = kind === "array" ? [] : {};
  Object.defineProperty(leaf, kind === "array" ? "0" : "text", {
    enumerable: true, get() { reads++; return text; }
  });
  const value = Array.from({ length: 32 }, () => leaf);
  const independent = Array.from({ length: 32 }, () => kind === "array" ? [text] : { text });
  expect(hashStructuredValue(value)).toBe(hashStructuredValue(independent));
  expect(reads).toBeLessThanOrEqual(2);
});
