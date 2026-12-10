import { describe, expect, it } from "vitest";

import { getMedicationLexerLocalePack as pack628888, registerMedicationLexerLocalePack as register628888 } from "../src/index";

import { splitMedicationScriptRuns as runs628888 } from "../src/lexer/surface-segmenter";

describe("FULL6288888445 registered clock and script boundaries", () => {

  it("B10 restores the Thai pack without a temporary boundary while partial overrides inherit", () => {
    const saved = pack628888("th")!;
    const split = () => runs628888("BIDμ").map(run => [run.text, run.offset]);
    expect(saved.scriptBoundary).toBeUndefined();
    expect(split()).toEqual([["BIDμ", 0]]);
    try {
      register628888({ ...saved, scriptBoundary: /μ/u });
      expect(split()).toEqual([["BID", 0], ["μ", 3]]);
      register628888({ locale: saved.locale, apply: saved.apply });
      expect(split()).toEqual([["BID", 0], ["μ", 3]]);
      register628888(saved);
      expect(split()).toEqual([["BIDμ", 0]]);
      expect(pack628888("th")!.scriptBoundary).toBeUndefined();
      expect(pack628888("th")!.apply).toBe(saved.apply);
      expect(pack628888("th")!.clockSuffixSequences).toStrictEqual(saved.clockSuffixSequences);
    } finally {
      register628888({ ...saved, scriptBoundary: saved.scriptBoundary });
    }
  });
});
