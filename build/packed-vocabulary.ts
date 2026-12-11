import { readFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import type { Plugin } from "esbuild";

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
type PackedValue = null | boolean | number | PackedValue[];
export type PackedVocabulary = [string[], number[][], PackedValue];

// Encode fixed build inputs. Repeated strings and ordered object key layouts
// have one entry each; no parser result or clinical interpretation is cached.
export function packVocabulary(value: JsonValue): PackedVocabulary {
  const strings: string[] = [];
  const stringIds = new Map<string, number>();
  const schemas: number[][] = [];
  const schemaIds = new Map<string, number>();
  function stringId(value: string): number {
    const present = stringIds.get(value);
    if (present !== undefined) return present;
    const id = strings.length;
    strings.push(value);
    stringIds.set(value, id);
    return id;
  }
  function encode(value: JsonValue): PackedValue {
    if (typeof value === "string") return stringId(value);
    if (typeof value === "number") {
      if (value === Infinity) return [-4, 1];
      if (value === -Infinity) return [-4, -1];
      return Object.is(value, -0) ? [-3] : [-2, value];
    }
    if (value === null || typeof value === "boolean") return value;
    if (Array.isArray(value)) return [-1, ...value.map(encode)];
    const keys = Object.keys(value);
    const signature = JSON.stringify(keys);
    let schema = schemaIds.get(signature);
    if (schema === undefined) {
      schema = schemas.length;
      schemas.push(keys.map(stringId));
      schemaIds.set(signature, schema);
    }
    return [schema, ...keys.map(key => encode(value[key]))];
  }
  const root = encode(value);
  return [strings, schemas, root];
}


/** Emit the existing fixed vocabulary as a private import-time stream.
 * Five payload bits per character; bit 5 continues an unsigned integer.
 * Scalars keep literal string/number tables. Container records never need
 * a parsed numeric array before the final object or array is constructed. */
export function streamVocabulary(packed: PackedVocabulary): [number[], string] {
  const characters: string[] = [];
  const numbers: number[] = [];
  const numberIds = new Map<number, number>();
  function write(value: number): void {
    do {
      const digit = value % 32;
      value = Math.floor(value / 32);
      characters.push(String.fromCharCode(33 + digit + (value ? 32 : 0)));
    } while (value);
  }
  function emit(value: PackedValue): void {
    if (value === null) { write(0); return; }
    if (value === false) { write(1); return; }
    if (value === true) { write(2); return; }
    if (typeof value === "number") { write(8); write(value); return; }
    const tag = value[0] as number;
    if (tag === -3) { write(3); return; }
    if (tag === -4) { write(value[1] === 1 ? 4 : 5); return; }
    if (tag === -2) {
      const scalar = value[1] as number;
      let id = numberIds.get(scalar);
      if (id === undefined) {
        id = numbers.length;
        numbers.push(scalar);
        numberIds.set(scalar, id);
      }
      write(6); write(id); return;
    }
    if (tag === -1) { write(7); write(value.length - 1); }
    else write(9 + tag);
    for (let index = 1; index < value.length; index++) emit(value[index]);
  }
  write(packed[1].length);
  for (const schema of packed[1]) {
    write(schema.length);
    for (const key of schema) write(key);
  }
  emit(packed[2]);
  return [numbers, characters.join("")];
}

// This decoder consumes only build-owned streams. Two flat schema tables
// are temporary; each data object/array is constructed directly in its final
// form, with the original property order and ordinary JSON descriptors.
export const packedVocabularyRuntime = `
export function decodePackedVocabulary(strings, numbers, stream) {
  let position = 0;
  function read() {
    let value = 0, scale = 1, digit;
    do {
      digit = stream.charCodeAt(position++) - 33;
      value += (digit & 31) * scale;
      scale *= 32;
    } while (digit & 32);
    return value;
  }
  const schemaOffsets = [], keys = [], schemaCount = read();
  for (let index = 0; index < schemaCount; index++) {
    schemaOffsets.push(keys.length);
    const length = read();
    keys.push(length);
    for (let key = 0; key < length; key++) keys.push(read());
  }
  function decode() {
    const tag = read();
    if (tag === 8) return strings[read()];
    if (tag >= 9) {
      const offset = schemaOffsets[tag - 9], length = keys[offset], result = {};
      for (let index = 0; index < length; index++) {
        const key = strings[keys[offset + index + 1]], part = decode();
        if (key === "__proto__") Object.defineProperty(result, key, { value: part, writable: true, enumerable: true, configurable: true });
        else result[key] = part;
      }
      return result;
    }
    if (tag === 7) {
      const length = read(), result = new Array(length);
      for (let index = 0; index < length; index++) result[index] = decode();
      return result;
    }
    if (tag === 6) return numbers[read()];
    if (tag === 0) return null;
    if (tag < 3) return tag === 2;
    if (tag === 3) return -0;
    return tag === 4 ? Infinity : -Infinity;
  }
  return decode();
}
`;

function stringLiteral(value: string): string {
  return JSON.stringify(value).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export function packedVocabularyPlugin(): Plugin {
  const runtime = "ezmed:packed-vocabulary-runtime";
  return {
    name: "packed-fixed-vocabulary",
    setup(build) {
      build.onResolve({ filter: /^ezmed:packed-vocabulary-runtime$/ }, () => ({ path: runtime, namespace: "packed-vocabulary" }));
      build.onLoad({ filter: /.*/, namespace: "packed-vocabulary" }, () => ({ contents: packedVocabularyRuntime, loader: "js" }));
      build.onLoad({ filter: /\.json$/ }, async ({ path }) => {
        if (!path.startsWith(resolve("src") + sep)) return undefined;
        const value = JSON.parse(await readFile(path, "utf8")) as JsonValue;
        const packedValue = packVocabulary(value);
        const plain = JSON.stringify(value), packed = JSON.stringify(packedValue);
        const stringTable = JSON.stringify(packedValue[0]).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
        const stream = streamVocabulary(packedValue);
        const numberTable = JSON.stringify(stream[0]);
        // Select the representation by its encoded size, never by clinical
        // content, parser ambiguity, or an input/grammar limit.
        if (stringLiteral(packed).length >= stringLiteral(plain).length) return undefined;
        const exports: string[] = [];
        if (value !== null && typeof value === "object" && !Array.isArray(value)) {
          for (const key of Object.keys(value)) {
            if (key === "default" || !/^[$A-Z_a-z][$0-9A-Z_a-z]*$/.test(key)) continue;
            const local = "field" + exports.length;
            exports.push("const " + local + " = vocabulary[" + stringLiteral(key) + "]; export { " + local + " as " + key + " };");
          }
        }
        return {
          contents: "import { decodePackedVocabulary } from " + stringLiteral(runtime) + ";\nconst vocabulary = /* @__PURE__ */ decodePackedVocabulary(" + stringTable + ", " + numberTable + ", " + stringLiteral(stream[1]) + ");\nexport default vocabulary;\n" + exports.join("\n"),
          loader: "js",
          resolveDir: dirname(path)
        };
      });
    }
  };
}
