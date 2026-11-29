import { describe, expect, it } from "vitest";
import { normalizeBodySiteKey } from "../src/maps";
import { lexInput } from "../src/lexer/lex";
import { annotateLexTokens, ConnectorRole, resolveDayMeaning, TokenWordClass } from "../src/lexer/meaning";
import { scanSurfaceTokens } from "../src/lexer/surface";
import { LexKind, SurfaceTokenKind } from "../src/lexer/token-types";
import { RouteCode } from "../src/types";

describe("surface tokenization", () => {
  it("splits adjacent Thai and Latin script runs without losing spans", () => {
    const input = "มีอาการdizzy";
    const tokens = scanSurfaceTokens(input);
    expect(tokens.map((token) => token.original)).toEqual(["มี", "อาการ", "dizzy"]);
    expect(tokens.map((token) => input.slice(token.start, token.end))).toEqual(["มี", "อาการ", "dizzy"]);
  });

  it("preserves exact source spans and separators", () => {
    const input = "OD q2h; apply to scalp";
    const tokens = scanSurfaceTokens(input);

    expect(tokens.map((token) => token.original)).toEqual([
      "OD",
      "q2h",
      ";",
      "apply",
      "to",
      "scalp"
    ]);
    expect(tokens[2]).toMatchObject({
      original: ";",
      kind: SurfaceTokenKind.Separator,
      start: 6,
      end: 7
    });
    expect(input.slice(tokens[5].start, tokens[5].end)).toBe("scalp");
  });
});

describe("lex normalization", () => {
  it("preserves ambiguous Thai relation surfaces for grammar-level disambiguation", () => {
    const standalone = lexInput("ระหว่าง");
    expect(standalone).toHaveLength(1);
    expect(standalone[0]?.original).toBe("ระหว่าง");
    expect(standalone[0]?.canonical).toBeUndefined();

    const compact = lexInput("ระหว่างออกกำลังกาย");
    expect(compact.map((token) => ({ original: token.original, canonical: token.canonical }))).toEqual([
      { original: "ระหว่าง", canonical: undefined },
      { original: "ออกกำลังกาย", canonical: "exercise" }
    ]);
  });

  it("recognizes compact Thai day ranges with the longer จนถึง connector", () => {
    const tokens = lexInput("จันทร์จนถึงศุกร์");
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({
      kind: LexKind.Word,
      original: "จันทร์จนถึงศุกร์",
      derived: true
    });
    expect(resolveDayMeaning(tokens[0].lower)).toEqual([
      "mon", "tue", "wed", "thu", "fri"
    ]);
  });

  it("splits compact forms while retaining source provenance", () => {
    const input = "500mg poac @8:00";
    const tokens = lexInput(input);

    expect(tokens.map((token) => token.original)).toEqual([
      "500",
      "mg",
      "po",
      "ac",
      "@8:00"
    ]);
    expect(tokens[0]).toMatchObject({
      kind: LexKind.Number,
      sourceStart: 0,
      sourceEnd: 3
    });
    expect(tokens[1]).toMatchObject({
      kind: LexKind.Word,
      sourceStart: 3,
      sourceEnd: 5,
      derived: true
    });
    expect(tokens[2]).toMatchObject({
      original: "po",
      sourceStart: 6,
      sourceEnd: 8,
      derived: true
    });
    expect(tokens[4]).toMatchObject({
      kind: LexKind.TimeLike,
      sourceStart: 11,
      sourceEnd: 16
    });
  });

  it("normalizes day ranges from exact source tokens", () => {
    const input = "mon - fri";
    const tokens = lexInput(input);

    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({
      original: "mon-fri",
      kind: LexKind.Word,
      sourceStart: 0,
      sourceEnd: input.length,
      derived: true
    });
  });

  it("keeps spaced numeric dose ranges as one lex token", () => {
    const tokens = lexInput("1 - 2 tabs");
    expect(tokens[0]).toMatchObject({
      original: "1-2",
      kind: LexKind.NumberRange,
      low: 1,
      high: 2
    });
    expect(tokens[1]?.original).toBe("tabs");
  });

  it("splits fraction-plus-unit inputs into numeric and unit tokens", () => {
    const tokens = lexInput("1/2tab");
    expect(tokens.map((token) => token.original)).toEqual(["0.5", "tab"]);
    expect(tokens[0]?.kind).toBe(LexKind.Number);
    expect(tokens[1]?.kind).toBe(LexKind.Word);
  });

  it("keeps clinician shorthand leading decimals numeric", () => {
    const spaced = lexInput(".5 tab");
    expect(spaced[0]).toMatchObject({
      original: ".5",
      kind: LexKind.Number,
      value: 0.5
    });

    const compact = lexInput(".5tab");
    expect(compact.map((token) => token.original)).toEqual([".5", "tab"]);
    expect(compact[0]).toMatchObject({ kind: LexKind.Number, value: 0.5 });
    expect(compact[1]?.kind).toBe(LexKind.Word);
  });

  it("splits compact hyphenated natural units", () => {
    const stickPack = lexInput("1stick-pack");
    expect(stickPack.map((token) => token.original)).toEqual(["1", "stick-pack"]);
    expect(stickPack[0]?.kind).toBe(LexKind.Number);
    expect(stickPack[1]?.kind).toBe(LexKind.Word);

    const peaSized = lexInput("1pea-sized");
    expect(peaSized.map((token) => token.original)).toEqual(["1", "pea-sized"]);
    expect(peaSized[0]?.kind).toBe(LexKind.Number);
    expect(peaSized[1]?.kind).toBe(LexKind.Word);
  });
});

describe("loose phrase normalization", () => {
  it("preserves thai text while stripping punctuation without unicode property regexes", () => {
    expect(normalizeBodySiteKey("  ศีรษะ/head  ")).toBe("ศีรษะ head");
    expect(normalizeBodySiteKey("บริเวณ-ที่เป็น")).toBe("บริเวณ ที่เป็น");
  });
});

describe("semantic annotations", () => {
  it("preserves ambiguous specialty abbreviations as generic candidates", () => {
    const tokens = annotateLexTokens(lexInput("OD qam"));

    expect(tokens[0].annotations?.siteCandidates).toEqual([
      {
        text: "right eye",
        route: RouteCode["Ophthalmic route"],
        source: "abbreviation"
      }
    ]);
    expect(tokens[0].annotations?.timingAbbreviation).toMatchObject({
      frequency: 1,
      period: 1
    });
  });

  it("classifies workflow verbs and route tokens without semantic token kinds", () => {
    const tokens = annotateLexTokens(lexInput("wash po"));

    expect(tokens[0].annotations?.wordClasses).toContain(TokenWordClass.WorkflowInstruction);
    expect(tokens[1].annotations?.routeCandidates).toEqual([
      {
        code: RouteCode["Oral route"],
        text: "by mouth",
        source: "synonym"
      }
    ]);
  });

  it("preserves semicolon connector semantics during normalization", () => {
    const tokens = annotateLexTokens(lexInput(";"));
    expect(tokens[0]?.annotations?.connectorRoles).toContain(ConnectorRole.General);
  });

  it("trims weekday-range captures before day lookup", () => {
    expect(resolveDayMeaning("mon - fri")).toEqual([
      "mon",
      "tue",
      "wed",
      "thu",
      "fri"
    ]);
  });

  it("gives derived Thai split tokens independent surface-index arrays", () => {
    const tokens = lexInput("ละเม็ด");
    expect(tokens.map((token) => token.original)).toEqual(["ละ", "เม็ด"]);
    expect(tokens[0].surfaceIndices).not.toBe(tokens[1].surfaceIndices);
    tokens[0].surfaceIndices.push(999);
    expect(tokens[1].surfaceIndices).not.toContain(999);
  });

});


import { parseSig as reviewedClockSig, importCanonicalCourse as reviewedClockCourse } from "../src/index";
describe("reviewed clock and fraction boundary ownership", () => {
  it.each(["/2", "/ 2"])("preserves the administration slash after a dotted clock: %s", separator => {
    const source = "Take 1 tablet at 08.00 " + separator + " tablets at 20:00";
    expect(lexInput(source).some(token => token.sourceText?.includes("08.00") && token.value === 4)).toBe(false);
    const parsed = reviewedClockSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => [member.amounts?.[0].quantity?.value, member.schedule?.recurrence?.clocks]))
        .toEqual([[1, ["08:00:00"]], [2, ["20:00:00"]]]);
    }
  });
  it.each(["1 /2", "1 / 2", "0.5 /2"])("retains a genuine numeric fraction: %s", amount => {
    expect(reviewedClockSig("Take " + amount + " tablet").meta.canonical.course!.stages[0].administrations[0].amounts?.[0].quantity?.value)
      .toBe(amount.startsWith("0.5") ? 0.25 : 0.5);
  });
});

import { getMedicationLexerLocalePack as reviewedClockPack, registerMedicationLexerLocalePack as registerReviewedClockPack } from "../src/lexer/locale";
describe("reviewed locale clock fraction ownership", () => {
  it.each(["/2", "/ 2"])("retains a Thai licensed dotted clock before %s", slash => {
    const source = "รับประทาน 1 เม็ด เวลา 08.00 " + slash + " เม็ด เวลา 20:00";
    const parsed = reviewedClockSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => [member.amounts?.[0].quantity?.value, member.schedule?.recurrence?.clocks]))
        .toEqual([[1, ["08:00:00"]], [2, ["20:00:00"]]]);
    }
  });
  it("uses the registered lexical head for the clock/fraction decision", () => {
    const previous = reviewedClockPack("th")!;
    registerReviewedClockPack({ ...previous, apply: (tokens, input) => previous.apply(tokens, input)
      .map(token => token.lower === "clinicclock" ? { ...token, canonical: "at" } : token) });
    try {
      const parsed = reviewedClockSig("รับประทาน 1 เม็ด clinicclock 08.00 /2 เม็ด เวลา 20:00");
      expect(parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations)
        .map(member => [member.amounts?.[0].quantity?.value, member.schedule?.recurrence?.clocks]))
        .toEqual([[1, ["08:00:00"]], [2, ["20:00:00"]]]);
    } finally { registerReviewedClockPack(previous); }
  });
});


describe("complete quantity ownership before slash-coordinated clocks", () => {
  const heads = [
    { name: "English immediate", prefix: "Take 1 tablet at ", suffix: " tablets at 22:00" },
    { name: "English bare", prefix: "Take 1 tablet ", suffix: " tablets at 22:00" },
    { name: "English qualified about", prefix: "Take 1 tablet at about ", suffix: " tablets at 22:00" },
    { name: "English qualified around", prefix: "Take 1 tablet at around ", suffix: " tablets at 22:00" },
    { name: "Thai immediate", prefix: "รับประทาน 1 เม็ด เวลา ", suffix: " เม็ด เวลา 22:00" },
    { name: "Thai bare", prefix: "รับประทาน 1 เม็ด ", suffix: " เม็ด เวลา 22:00" }
  ];
  it.each(heads.flatMap(head => ["08.00", "20.00"].flatMap(clock =>
    ["/2", "/ 2"].map(slash => ({ ...head, clock, slash })))))(
    "keeps $name $clock before $slash as a complete clock", ({ prefix, suffix, clock, slash }) => {
      const source = prefix + clock + " " + slash + suffix;
      const tokens = lexInput(source);
      expect(tokens.find(token => token.sourceText === clock)).toMatchObject({
        kind: LexKind.TimeLike, sourceStart: prefix.length, sourceEnd: prefix.length + clock.length
      });
      expect(tokens.some(token => token.sourceText?.includes(clock) && token.sourceText.includes("/"))).toBe(false);
      const parsed = reviewedClockSig(source);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(member => [member.amounts?.[0].quantity?.value, member.schedule?.recurrence?.clocks]))
          .toEqual([[1, [clock.replace(".", ":") + ":00"]], [2, ["22:00:00"]]]);
      }
    }
  );
  it.each(["1.25", "0.50", "08.00"].flatMap(numerator =>
    ["/2", " /2", " / 2"].map(slash => ({ numerator, slash }))))(
    "retains the complete decimal fraction $numerator$slash", ({ numerator, slash }) => {
      const source = "Take " + numerator + slash + " tablets";
      const fraction = lexInput(source).find(token => token.sourceText === numerator + slash);
      expect(fraction).toMatchObject({ kind: LexKind.Number, value: Number(numerator) / 2,
        sourceStart: 5, sourceEnd: 5 + numerator.length + slash.length });
      const parsed = reviewedClockSig(source);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity?.value).toBe(Number(numerator) / 2);
        expect(members[0].schedule?.recurrence?.clocks ?? []).toEqual([]);
      }
    }
  );
  it.each([
    { amount: "1.25 to 2.50 mL", low: 1.25, high: 2.5 },
    { amount: "between 1 and 2 mL", low: 1, high: 2 }
  ].flatMap(amount => ["/5", "/ 5"].map(slash => ({ ...amount, slash }))))(
    "uses the complete preceding range $amount before $slash", ({ amount, low, high, slash }) => {
      const parsed = reviewedClockSig("Take " + amount + " 08.00 " + slash + " mL at 22:00");
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(2);
        expect(members[0].amounts?.[0].range).toMatchObject({ low: { value: low, unit: "mL" }, high: { value: high, unit: "mL" } });
        expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
        expect(members[1].schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
      }
    }
  );
  it.each(["Take 1 tablet and ", "Take 1 tablet then ", "Take 1 tablet; ", "Take 1 tablet; take ", "Take 1 tablet at 08:00 / "])(
    "keeps a new quantity constituent after %s numeric", prefix => {
      for (const amount of ["1.25 /2", "0.50 / 2"]) {
        const source = prefix + amount + " tablets at 22:00";
        expect(lexInput(source).find(token => token.sourceText === amount)).toMatchObject({
          kind: LexKind.Number, value: amount.startsWith("1.25") ? 0.625 : 0.25,
          sourceStart: prefix.length, sourceEnd: prefix.length + amount.length
        });
      }
    }
  );

  it("uses the registered unit meaning for a preceding complete amount", () => {
    const previous = reviewedClockPack("th")!;
    registerReviewedClockPack({ ...previous, apply: (tokens, input) => previous.apply(tokens, input)
      .map(token => token.lower === "clinicportion" ? { ...token, canonical: "tab" } : token) });
    try {
      const parsed = reviewedClockSig("รับประทาน 1 clinicportion 08.00 /2 clinicportion เวลา 22:00");
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        expect(reviewedClockCourse(input).stages.flatMap(stage => stage.administrations)
          .map(member => [member.amounts?.[0].quantity?.value, member.schedule?.recurrence?.clocks]))
          .toEqual([[1, ["08:00:00"]], [2, ["22:00:00"]]]);
      }
    } finally { registerReviewedClockPack(previous); }
  });

});


import { parseClauseState as registeredUnitClause, tokenize as registeredUnitTokens } from "../src/parser";
import type { ParseOptions } from "../src/types";
describe("registered unit context before clock fraction merging", () => {
  const units: Array<{ unit: string; canonical: string; options: ParseOptions }> = [
    { unit: "activeunits", canonical: "mg", options: { unitMap: { activeunits: "mg" } } },
    { unit: "carrierunit", canonical: "L", options: { unitMap: { carrierunit: "L" } } }
  ];
  it.each(units.flatMap(unit => ["", "at about ", "at around "].flatMap(head =>
    ["/2", "/ 2"].map(slash => ({ ...unit, head, slash })))))(
    "shares $unit context for $head dotted clocks before $slash", ({ unit, canonical, options, head, slash }) => {
      const prefix = `Take 1 ${unit} ${head}`;
      const source = `${prefix}08.00 ${slash} ${unit} at 22:00`;
      for (const tokens of [lexInput(source, options), registeredUnitTokens(source, options), registeredUnitClause(source, options).tokens]) {
        expect(tokens.find(token => token.sourceText === "08.00")).toMatchObject({
          kind: LexKind.TimeLike, sourceStart: prefix.length, sourceEnd: prefix.length + 5
        });
        expect(tokens.some(token => token.sourceText?.includes("08.00") && token.sourceText.includes("/"))).toBe(false);
      }
      const parsed = reviewedClockSig(source, options);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(member => [member.amounts?.[0].quantity?.value, member.amounts?.[0].quantity?.unit, member.schedule?.recurrence?.clocks]))
          .toEqual([[1, canonical, ["08:00:00"]], [2, canonical, ["22:00:00"]]]);
      }
    }
  );
  it.each(units.flatMap(unit => [
    { amount: "08.00 /2", value: 4 }, { amount: "0.50 / 2", value: 0.25 }, { amount: "1.25 /2", value: 0.625 }
  ].map(amount => ({ ...unit, ...amount }))))(
    "retains the genuine fraction $amount in $unit", ({ unit, canonical, options, amount, value }) => {
      const source = `Take ${amount} ${unit}`;
      expect(lexInput(source, options).find(token => token.sourceText === amount))
        .toMatchObject({ kind: LexKind.Number, value, sourceStart: 5, sourceEnd: 5 + amount.length });
      const parsed = reviewedClockSig(source, options);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value, unit: canonical });
        expect(members[0].schedule?.recurrence?.clocks ?? []).toEqual([]);
      }
    }
  );
  it.each(units.flatMap(unit => ["and", "; take", "at 08:00 /"].map(separator => ({ ...unit, separator })) ))(
    "does not borrow $unit clock eligibility across $separator", ({ unit, options, separator }) => {
      const source = `Take 1 ${unit} ${separator} 0.50 /2 ${unit} at 22:00`;
      expect(lexInput(source, options).find(token => token.sourceText === "0.50 /2"))
        .toMatchObject({ kind: LexKind.Number, value: 0.25 });
    }
  );
  it.each(units.flatMap(unit => [
    { amount: "1.25 to 2.50", low: 1.25, high: 2.5 }, { amount: "between 1 and 2", low: 1, high: 2 }
  ].map(amount => ({ ...unit, ...amount }))))(
    "keeps complete $amount $unit range ownership before the clock", ({ unit, canonical, options, amount, low, high }) => {
      const source = `Take ${amount} ${unit} 08.00 /2 ${unit} at 22:00`;
      const parsed = reviewedClockSig(source, options);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(2);
        expect(members[0].amounts?.[0].range).toMatchObject({ low: { value: low, unit: canonical }, high: { value: high, unit: canonical } });
        expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: canonical });
        expect(members[1].schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
      }
    }
  );
  it("does not invent a unit meaning when no registered unit context was supplied", () => {
    const source = "Take 1 activeunits 08.00 /2 activeunits at 22:00";
    expect(lexInput(source).find(token => token.sourceText === "08.00 /2"))
      .toMatchObject({ kind: LexKind.Number, value: 4 });
    expect(lexInput(source, { unitMap: { activeunits: "mg" } }).find(token => token.sourceText === "08.00"))
      .toMatchObject({ kind: LexKind.TimeLike });
  });
});
