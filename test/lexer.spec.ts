import { getMedicationLexerLocalePack as getBoundedLexerPack, registerMedicationLexerLocalePack as registerBoundedLexerPack } from "../src/lexer/locale";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, toFhirR5Dosages, parseSig as parseClockRegressionSig } from "../src/index";
import { describe, expect, it } from "vitest";
import { normalizeBodySiteKey } from "../src/maps";
import { lexInput } from "../src/lexer/lex";
import { doseRangeNumberAt, parseClockAt } from "../src/hpsg/lexical-classes";
import { annotateLexTokens, ConnectorRole, resolveDayMeaning, TokenWordClass } from "../src/lexer/meaning";
import { scanSurfaceTokens } from "../src/lexer/surface";
import { LexKind, SurfaceTokenKind } from "../src/lexer/token-types";
import { RouteCode, type ParseOptions } from "../src/types";

describe("surface tokenization", () => {
  it("preserves the exact original variable, operator and scalar boundaries with or without spaces",()=>{
    for(const input of ["SBP>=160","SBP >=160","SBP>= 160","SBP >= 160"]){
      const tokens=scanSurfaceTokens(input);
      expect(tokens.map(t=>input.slice(t.start,t.end))).toEqual(["SBP",">=","160"]);
    }
    const tokens=lexInput("IOP>.5 or glucose<70");expect(tokens.map(t=>t.original)).toEqual(["IOP",">",".5","or","glucose","<","70"]);
  });

  it("splits adjacent Thai and Latin script runs without losing spans", () => {
    const input = "มีอาการdizzy";
    const tokens = scanSurfaceTokens(input);
    expect(tokens.map((token) => token.original)).toEqual(["มี", "อาการ", "dizzy"]);
    expect(tokens.map((token) => input.slice(token.start, token.end))).toEqual(["มี", "อาการ", "dizzy"]);
  });

  it("lets a complete numeric colon field end before a registered segmented script without consuming that instruction",()=>{
    for(const clock of ["08:00","08:00:00","08:00:00.125"]){
      const s="เวลา "+clock+"วันละครั้งถ้าเวียนศีรษะ",t=lexInput(s,{locale:"th"});
      const c=t.find(t=>t.original===clock)!;expect(c.original).toBe(clock);
      expect(s.slice(c.sourceStart,c.sourceEnd)).toBe(clock);expect(t.some(w=>w.canonical==="daily")).toBe(true);
    }
    const x=lexInput("เวลา 29:99วันละครั้ง",{locale:"th"});
    expect(parseClockAt(x,1)).toBeUndefined();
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
  it("preserves exact source boundaries across both mixed range endpoints", () => {
    const source = "Take 1 1/2–2 1/2tab daily";
    const [, low, dash, high, unit] = lexInput(source);
    expect(low).toMatchObject({ value: 1.5, sourceText: "1 1/2", sourceStart: 5, sourceEnd: 10 });
    expect(dash).toMatchObject({ sourceText: "–", sourceStart: 10, sourceEnd: 11 });
    expect(high).toMatchObject({ value: 2.5, sourceText: "2 1/2", sourceStart: 11, sourceEnd: 16 });
    expect(unit).toMatchObject({ sourceText: "tab", sourceStart: 16, sourceEnd: 19 });
  });

  it("keeps the Thai post-unit half in the unit's source span and the cadence separate", () => {
    const source = "กิน๑เม็ดครึ่งวันละครั้ง";
    const [, amount, unit, cadence] = lexInput(source, { locale: "th" });
    expect(amount).toMatchObject({ value: 1.5, sourceText: "๑" });
    expect(unit).toMatchObject({ canonical: "tab", sourceText: "เม็ดครึ่ง" });
    expect(cadence).toMatchObject({ canonical: "daily", sourceText: "วันละครั้ง" });
    expect(unit.sourceEnd).toBe(cadence.sourceStart);
  });

  it.each([
    ["ทุก 6 ชั่วโมง", "every"], ["นาน 5 วัน", "for"], ["เป็นเวลา 5 วัน", "for"],
    ["ถึง 2 เม็ด", "ถึง"], ["แล้วลดเป็น 1 เม็ด", "then"]
  ])("folds a post-unit half before the registered touching boundary %s", (tail, next) => {
    const source = "กิน 1 เม็ดครึ่ง" + tail;
    const [, amount, unit, boundary] = lexInput(source, { locale: "th" });
    expect(amount).toMatchObject({ value: 1.5, sourceText: "1" });
    expect(unit).toMatchObject({ canonical: "tab", sourceText: "เม็ดครึ่ง" });
    expect(boundary.canonical ?? boundary.lower).toBe(next);
    expect(source.slice(unit.sourceStart, unit.sourceEnd)).toBe("เม็ดครึ่ง");
    expect(unit.sourceEnd).toBe(boundary.sourceStart);
  });

  it.each([["ซอง", "sachet"], ["ช้อนชา", "tsp"], ["ช้อนโต๊ะ", "tbsp"]])(
    "uses the registered complete Thai dose unit before a half: %s", (surface, canonical) => {
      const source = "กิน 1 " + surface + "ครึ่ง วันละ 2 ครั้ง";
      const [, amount, unit] = lexInput(source, { locale: "th" });
      expect(amount).toMatchObject({ value: 1.5, sourceText: "1" });
      expect(unit).toMatchObject({ canonical, sourceText: surface + "ครึ่ง" });
      expect(source.slice(unit.sourceStart, unit.sourceEnd)).toBe(surface + "ครึ่ง");
    });

  it.each([
    { surface: "ช้อนชา", unit: "tsp", cadence: "วันละครั้ง", frequency: 1 },
    { surface: "ช้อนโต๊ะ", unit: "tbsp", cadence: "วันละ 2 ครั้ง", frequency: 2 },
  ])("keeps a Thai slash fraction with its complete $surface unit", ({ surface, unit, cadence, frequency }) => {
    const source = `รับประทาน ๑/๒ ${surface} ${cadence}`;
    const tokens = lexInput(source, { locale: "th" });
    expect(tokens[1]).toMatchObject({ value: 0.5, sourceText: "๑/๒" });
    expect(tokens[2]).toMatchObject({ original: surface, sourceText: surface });
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    const parsed = parseClockRegressionSig(source);
    const original = JSON.stringify(parsed);
    const timing = {
      from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC",
      durationValue: 4, durationUnit: "d" as const,
    };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 0.5, unit });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(course.instruction).toBe(source);
      expect(calculateTotalUnits({ dosage: input, ...timing })).toMatchObject({ totalUnits: frequency * 2, unit });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
    const disabled = parseClockRegressionSig(source, { allowHouseholdVolumeUnits: false });
    expect(disabled.meta.canonical.clauses[0].dose?.value).toBe(0.5);
    expect(disabled.meta.canonical.clauses.every(clause => clause.dose?.unit !== unit)).toBe(true);
    expect(disabled.fhir.every(row => row.doseAndRate?.every(dose => dose.doseQuantity?.unit !== unit) ?? true)).toBe(true);
    expect(disabled.input).toBe(source);
  });

  it("retains the fractional endpoint of a Thai spoon dose range", () => {
    const parsed = parseClockRegressionSig("กิน ๑/๒ ถึง ๑ ช้อนชา วันละครั้ง");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].range).toMatchObject({
        low: { value: 0.5, unit: "tsp" }, high: { value: 1, unit: "tsp" },
      });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });

  it.each(["ครึ่งชั่วโมง", "ครึ่งชีวิต"])(
    "does not donate a half from a complete temporal or opaque nominal: %s", tail => {
      const source = "กิน 1 เม็ด " + tail;
      const [, amount, unit] = lexInput(source, { locale: "th" });
      expect(amount).toMatchObject({ value: 1, sourceText: "1" });
      expect(unit).toMatchObject({ canonical: "tab", sourceText: "เม็ด" });
      expect(source.slice(unit.sourceEnd).trim()).toBe(tail);
    });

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

    const clocks = lexInput("ระหว่าง 8 โมง ถึง 10 โมง", { locale: "th" });
    expect(clocks[0]?.original).toBe("ระหว่าง");
    expect(clocks[0]?.canonical).toBeUndefined();
    expect(clocks.find((token) => token.original === "ถึง")?.canonical).toBeUndefined();
  });

  it("selects the Thai range relation after folding the lower duration fraction", () => {
    const source = "ระหว่าง ๑ วันครึ่ง ถึง ๒ วัน";
    const [head, lower, lowerUnit, bridge, upper] = lexInput(source, { locale: "th" });
    expect(head).toMatchObject({ original: "ระหว่าง", canonical: "between" });
    expect(lower).toMatchObject({ original: "๑", value: 1.5 });
    expect(lowerUnit).toMatchObject({ original: "วันครึ่ง", canonical: "day" });
    expect(bridge).toMatchObject({ original: "ถึง", canonical: "and" });
    expect(source.slice(bridge.sourceStart, bridge.sourceEnd)).toBe("ถึง");
    expect(upper).toMatchObject({ original: "๒", value: 2 });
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
  it.each(["1 /2", "1 / 2"])("retains an ordinary integer fraction: %s", amount => {
    expect(reviewedClockSig("Take " + amount + " tablet").meta.canonical.course!.stages[0].administrations[0].amounts?.[0].quantity?.value)
      .toBe(0.5);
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


describe("practical quantities with conventional clock and slash coordination", () => {
  const units: Array<{ surface: string; canonical: string; options?: ParseOptions }> = [
    { surface: "tablet", canonical: "tab", options: undefined },
    { surface: "activeunits", canonical: "mg", options: { unitMap: { activeunits: "mg" } } },
    { surface: "carrierunit", canonical: "L", options: { unitMap: { carrierunit: "L" } } }
  ];
  it.each(units.flatMap(unit => ["1/2", ".5"].map(amount => ({ ...unit, amount })) ))(
    "retains ordinary $amount $surface doses before colon clocks", ({ surface, canonical, options, amount }) => {
      const parsed = reviewedClockSig(`Take ${amount} ${surface} at 08:00 / 2 ${surface} at 22:00`, options);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(member => [member.amounts?.[0].quantity?.value, member.amounts?.[0].quantity?.unit, member.schedule?.recurrence?.clocks]))
          .toEqual([[0.5, canonical, ["08:00:00"]], [2, canonical, ["22:00:00"]]]);
      }
    }
  );
  it.each(units.flatMap(unit => [
    { amount: "1.25 to 2.50", low: 1.25, high: 2.5 },
    { amount: "between 1 and 2", low: 1, high: 2 }
  ].map(amount => ({ ...unit, ...amount }))))(
    "retains the complete $amount $surface range before colon clocks", ({ surface, canonical, options, amount, low, high }) => {
      const parsed = reviewedClockSig(`Take ${amount} ${surface} at 08:00 / 2 ${surface} at 22:00`, options);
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
});


describe("review65 quantity-wire numeric boundary ownership", () => {
  it.each(["0.25 - 0.50 mg", "0.25-0.50mg", "0.25- 0.50mg", "0.25 -0.50mg"])(
    "keeps the complete medication range after a clock in %s", amount => {
      const source = "Take 1 mg at 08:00, " + amount + " at bedtime";
      expect(lexInput(source).filter(token => token.kind === LexKind.NumberRange))
        .toMatchObject([{ low: 0.25, high: 0.5 }]);
      const parsed = parseClockRegressionSig(source);
      for (const input of [parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(2);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mg" });
        expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(members[1].amounts?.[0].range).toMatchObject({
          low: { value: 0.25, unit: "mg" }, high: { value: 0.5, unit: "mg" }
        });
        expect(members[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    });
  it("retains a genuine clock list without a medication range", () => {
    const parsed = parseClockRegressionSig("Take 1 mg at 08:00, 20:00");
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mg" });
      expect(members[0].amounts?.[0].range).toBeUndefined();
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
    }
  });
  it.each(["Take 1 tablet at 08.30, 12.30 /20.30", "Take 1 tablet at 08.30, 12.30 / 20.30"])
  ("preserves clock-list operands in %s", source => {
    const tokens = lexInput(source);
    expect(tokens.filter(token => token.sourceText?.includes("12.30")).map(token => token.original)).toEqual(["12.30"]);
    expect(tokens.some(token => token.original === "20.30")).toBe(true);
    expect(tokens.some(token => token.value === 12.3 / 20.3)).toBe(false);
    expect(tokens.find(token => token.original === "12.30")?.sourceText).toBe("12.30");
  });
  it.each(["Take 1 tab at 08.30 - 2tabs at 20.30", "Take 1 tab at 08:30 - 2tabs at 20:30",
    "Take 1 tab at 08.30-2tabs at 20.30"])
  ("keeps a clock separate from the next dose in %s", source => {
    const tokens = lexInput(source);
    expect(tokens.some(token => token.kind === LexKind.NumberRange)).toBe(false);
    expect(tokens.some(token => token.value === 2)).toBe(true);
    expect(tokens.some(token => token.original === ";" || token.original === "-")).toBe(true);
  });
  it("retains real dose ranges and ordinary fractions", () => {
    expect(lexInput("Take 1 - 2tabs at 20.30").find(token => token.kind === LexKind.NumberRange))
      .toMatchObject({ low: 1, high: 2 });
    expect(lexInput("Take 1 /2 tablet").find(token => token.kind === LexKind.Number)?.value).toBe(0.5);
  });
  it("pairs only balanced parentheses with the bounds of their lexical content", () => {
    const source = "hs ( 2 tabs (with food) hs ) (other";
    const groups = lexInput(source).filter(token => token.parenthesis).map(token => {
      const scope = token.parenthesis!;
      return [token.original, source.slice(scope.start, scope.end), scope.previousEnd];
    });
    expect(groups).toEqual([["2", "2 tabs (with food) hs", 2], ["with", "with food", 11]]);
  });
  it("keeps the sentence break after a closing parenthesis", () => {
    const source = "Take 1 tablet daily (with food).2 tablets at bedtime";
    expect(scanSurfaceTokens(source).filter(token => token.start >= source.indexOf(").") + 1).slice(0, 2)
      .map(token => token.original)).toEqual([".", "2"]);
    expect(lexInput(source).filter(token => token.kind === LexKind.Number).map(token => token.value)).toEqual([1, 2]);
  });
  it.each(["Take (.5 tablet)", "Take .5 tablet", "Take .5tablet"])
  ("retains the actual leading decimal in %s", source => {
    expect(lexInput(source).find(token => token.kind === LexKind.Number)?.value).toBe(0.5);
  });
});

describe("review490 bounded clock recognition before numeric folding", () => {
  it("keeps a staged quantity provider lookup bounded to adjacent source", () => {
    const saved = getBoundedLexerPack("en")!;
    const inputs: string[] = [];
    registerBoundedLexerPack({ ...saved, apply: (tokens, input) => {
      inputs.push(input);
      return saved.apply(tokens, input);
    } });
    try {
      const input = "Give 0.25 - 0.50 mL daily then give 0.50 - 0.75 mL daily";
      const tokens = lexInput(input);
      expect(inputs.filter(value => value === input)).toHaveLength(1);
      expect(inputs.filter(value => value !== input).every(value => value.length < 8)).toBe(true);
      expect(tokens.filter(token => token.kind === LexKind.NumberRange).map(token => [token.low, token.high]))
        .toEqual([[0.25, 0.50], [0.50, 0.75]]);
    } finally {
      registerBoundedLexerPack(saved);
    }
  });

  it.each(["8:00am, 12.00 /20.00", "8am, 12.00 /20.00", "8 AM, 12.00 /20.00"])(
    "does not manufacture a numeric dose from mixed clock-like text after %s", clockList => {
      const source = "Take 1 tablet at " + clockList;
      const tokens = lexInput(source);
      expect(tokens.some(token => token.value === 0.6)).toBe(false);
      for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
      const batch = parseClockRegressionSig(source);
      expect(batch.fhir).toHaveLength(1);
      expect(batch.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
      expect(reviewedClockCourse(batch.fhirNext).stages.flatMap(stage => stage.administrations)
        .map(member => member.amounts?.[0].quantity?.value)).toEqual([1]);
      expect(batch.fhirNext.renderedInstruction).toBe(source);
    }
  );

  it("retains an ordinary fraction without clock-list context", () => {
    const batch = parseClockRegressionSig("Take 1 /2 tablet daily");
    expect(batch.fhir).toHaveLength(1);
    expect(batch.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(0.5);
    expect(batch.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  });
});

describe("compact slash clock lists", () => {
  it.each([
    { source: "Take 1 tablet 08:00/20.00", atoms: ["08:00", "20.00"], clocks: ["08:00:00", "20:00:00"] },
    { source: "Take 1 tablet 08:00/ 20.00", atoms: ["08:00", "20.00"], clocks: ["08:00:00", "20:00:00"] },
    { source: "กิน 1 เม็ด 08.00/20.00", atoms: ["08.00", "20.00"], clocks: ["08:00:00", "20:00:00"] },
    { source: "Take 1 tablet at 08:00/20:00", atoms: ["08:00", "20:00"], clocks: ["08:00:00", "20:00:00"] },
    { source: "Take 1 tablet at 08:00/12:00/20:00", atoms: ["08:00", "12:00", "20:00"], clocks: ["08:00:00", "12:00:00", "20:00:00"] },
    { source: "Take 1 tablet at 8am/8pm", atoms: ["8am", "8pm"], clocks: ["08:00:00", "20:00:00"] },
    { source: "Take 1 tablet at 8 AM/8 PM", atoms: ["AM", "PM"], clocks: ["08:00:00", "20:00:00"] },
    { source: "Take 1 tablet at 8 AM/ 8 PM", atoms: ["AM", "PM"], clocks: ["08:00:00", "20:00:00"] },
    { source: "Take 1 tablet at 8 AM /8 PM", atoms: ["AM", "PM"], clocks: ["08:00:00", "20:00:00"] },
    { source: "Take 1 tablet at 8 AM / 8 PM", atoms: ["AM", "PM"], clocks: ["08:00:00", "20:00:00"] },
    { source: "กิน 1 เม็ด เวลา 8 AM/ 8 PM", atoms: ["AM", "PM"], clocks: ["08:00:00", "20:00:00"] },
    { source: "รับประทาน 1 เม็ด เวลา 08.00/20.00", atoms: ["08.00", "20.00"], clocks: ["08:00:00", "20:00:00"] },
    { source: "Take 1 tablet at 08:00 / 20:00", atoms: ["08:00", "20:00"], clocks: ["08:00:00", "20:00:00"] },
    { source: "Take 1 tablet at 08:00/ 20:00", atoms: ["08:00", "20:00"], clocks: ["08:00:00", "20:00:00"] },
    { source: "Take 1 tablet at 08:00 /20:00/22:00", atoms: ["08:00", "20:00", "22:00"], clocks: ["08:00:00", "20:00:00", "22:00:00"] },
    { source: "Take 1 tablet at 08:00 /12:00 /16:00 /20:00", atoms: ["08:00", "12:00", "16:00", "20:00"], clocks: ["08:00:00", "12:00:00", "16:00:00", "20:00:00"] }
  ])("preserves each clock and source span in $source", ({ source, atoms, clocks }) => {
    const tokens = lexInput(source);
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    for (const atom of atoms) {
      const start = source.indexOf(atom);
      expect(tokens.find(token => token.sourceStart === start && token.sourceEnd === start + atom.length))
        .toMatchObject({ sourceText: atom });
    }
    const parsed = reviewedClockSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
    }
  });

  it.each(["7 AM/1 PM/9 PM", "7 AM/ 1 PM/ 9 PM"])("retains the dose, three clocks and finite course in %s", times => {
    const source = `Take 1 tablet at ${times} for 2 days`;
    const parsed = reviewedClockSig(source);
    for (const token of lexInput(source)) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    const timing = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC" };
    const expected = ["01", "02"].flatMap(day => ["07", "13", "21"].map(hour => `2026-12-${day}T${hour}:00:00+00:00`));
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({
        clocks: ["07:00:00", "13:00:00", "21:00:00"], courseLength: { value: 2 },
      });
      expect(nextDueDoses(input, { ...timing, limit: 7 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
    }
  });

  it("keeps the compact half-tablet amount on the fraction path", () => {
    const source = "Take 1/2 tablet daily";
    const parsed = reviewedClockSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 0.5, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });
});


describe("reviewd548 compact quantity ranges", () => {
  it.each([
    ["Take 1-2 1/2 tablets daily", 2.5],
    ["Take 1 - 2 1 / 2 tablets daily", 2.5],
    ["กิน 1-2 1/2 เม็ด วันละครั้ง", 2.5],
    ["Take 1-2 and a half tablets daily", 2.5],
    ["Take 1–2 and a quarter tablets daily", 2.25],
    ["กิน 1-2 และ ครึ่ง เม็ด วันละครั้ง", 2.5],
  ])("retains the mixed upper dose and the daily cadence in %s", (source, high) => {
    const tokens = lexInput(source);
    expect(tokens.find(token => token.kind === LexKind.NumberRange)).toMatchObject({ low: 1, high });
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    const parsed = reviewedClockSig(source);
    const timing = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].range).toMatchObject({
        low: { value: 1, unit: "tab" }, high: { value: high, unit: "tab" },
      });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2 * high, unit: "tab", quantityKind: "maximum" });
    }
  });

  it.each(["1-2tabs", "1- 2tabs"])("retains the ordinary dose range in %s", amount => {
    const source = "Take " + amount + " daily", tokens = lexInput(source), parsed = reviewedClockSig(source);
    expect(tokens.find(token => token.kind === LexKind.NumberRange)).toMatchObject({ low: 1, high: 2 });
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].range).toMatchObject({ low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });

  it("retains compact cadence ownership beside a scalar tablet amount", () => {
    const parsed = reviewedClockSig("Take 1 tablet 1-2x/day");
    const member = reviewedClockCourse(parsed.fhirNext).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.amounts?.[0].range).toBeUndefined();
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, frequencyMax: 2, period: 1, periodUnit: "d" });
  });
});


describe("integer slash doses retain quantity ownership", () => {
  it.each([" /2", "/2", " / 2", "/ 2"])("retains both timed administrations after %s", boundary => {
    const source = "Take 1 tablet at 08:00" + boundary + " tablets at 20:00";
    const tokens = lexInput(source);
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    expect(tokens.find(token => token.sourceText === "/")).toMatchObject({ original: "/" });
    expect(tokens.find(token => token.original === "2")).toMatchObject({ kind: LexKind.Number, value: 2 });
    const parsed = reviewedClockSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity))
        .toMatchObject([{ value: 1, unit: "tab" }, { value: 2, unit: "tab" }]);
      expect(members.map(member => member.schedule?.recurrence?.clocks))
        .toEqual([["08:00:00"], ["20:00:00"]]);
    }
  });

  it.each([
    "Take 1 tablet at 8 AM/2 tablets at 8 PM",
    "Take 1 tablet at 08:00/2tabs at 8 PM",
    "กิน 1 เม็ด เวลา 08:00/๒เม็ด เวลา 20:00",
    "กิน 1 เม็ด เวลา 08:00/ 2เม็ด เวลา 20:00",
  ])("retains an independently authored second dose in %s", source => {
    const parsed = reviewedClockSig(source);
    for (const token of lexInput(source)) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity))
        .toMatchObject([{ value: 1, unit: "tab" }, { value: 2, unit: "tab" }]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
    }
  });

  it.each([
    ["2tabs", { quantity: { value: 2, unit: "tab" } }],
    ["1/2tablet", { quantity: { value: 0.5, unit: "tab" } }],
    ["1-2tabs", { range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }]
  ])("keeps an existing compact amount after a clock-attached slash: %s", (amount, expected) => {
    const source = "Take 1 tablet at 08:00/ " + amount + " at 20:00";
    const parsed = reviewedClockSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[1].amounts?.[0]).toMatchObject(expected);
      expect(members.map(member => member.schedule?.recurrence?.clocks))
        .toEqual([["08:00:00"], ["20:00:00"]]);
    }
    for (const token of lexInput(source)) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  });

  it("honors the caller unit map after a clock-attached slash", () => {
    const source = "Take 5 clinicdose at 08:00/ 2 clinicdose at bedtime";
    const tokens = lexInput(source, { unitMap: { clinicdose: "mL" } });
    expect(tokens.find(token => token.sourceText === "08:00")).toMatchObject({ kind: LexKind.TimeLike });
    expect(tokens.find(token => token.sourceText === "/")).toMatchObject({ original: "/" });
    expect(tokens.find(token => token.original === "2")).toMatchObject({ kind: LexKind.Number, value: 2 });
  });

  it("uses the caller's measured units and preserves both authored clock owners across the compact boundary", () => {
    const source = "Take 5 clinicdose at 08:00/2.50 clinicdose at 8 PM";
    const parsed = reviewedClockSig(source, { unitMap: { clinicdose: "mL" } });
    const timing = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity))
        .toMatchObject([{ value: 5, unit: "mL" }, { value: 2.5, unit: "mL" }]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(nextDueDoses(input, { ...timing, limit: 2 }))
        .toEqual(["2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7.5, unit: "mL", quantityKind: "scheduled" });
    }
  });

  it("does not turn an unqualified right amount after a compact separator into a timed dose", () => {
    const parsed = reviewedClockSig("Take 1 tablet at 08:00/2 tablets");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.some(member => member.amounts?.some(amount => amount.quantity?.value === 2))).toBe(false);
    }
  });

  it("honors registered quantity lexemes after a clock-attached slash", () => {
    const saved = getBoundedLexerPack("en")!;
    registerBoundedLexerPack({ ...saved, apply: (tokens, input) =>
      saved.apply(tokens, input).map(token => token.lower === "clinicdose"
        ? { ...token, canonical: "mL" } : token) });
    try {
      const source = "Take 5 mL at 08:00/ 2 clinicdose at bedtime";
      const tokens = lexInput(source);
      expect(tokens.find(token => token.sourceText === "08:00")).toMatchObject({ kind: LexKind.TimeLike });
      expect(tokens.find(token => token.sourceText === "/")).toMatchObject({ original: "/" });
      expect(tokens.find(token => token.original === "2")).toMatchObject({ kind: LexKind.Number, value: 2 });
    } finally { registerBoundedLexerPack(saved); }
  });
});

describe("dose ranges after a clock slash", () => {
  it.each([
    ...[
      ...["/", " /", "/ ", " / "].map(separator => `Take 1 tablet at 08:00${separator}1-2tabs at 20:00`),
      "กิน 1 เม็ด เวลา 08:00/1-2 เม็ด เวลา 20:00",
      ...["/", " /", "/ ", " / "].map(separator => `กิน 1 เม็ด เวลา 08:00${separator}1-2เม็ด เวลา 20:00`),
      "กิน 1 เม็ด เวลา 08:00/๑–๒เม็ด เวลา 20:00",
    ].map(source => ({ source, low: 1, high: 2 })),
    { source: "Take 1 tablet at 08:00/1 1/2–2 tablets at 20:00", low: 1.5, high: 2 },
    { source: "Take 1 tablet at 08:00/ 1 1/2–2 1/2 tablets at 20:00", low: 1.5, high: 2.5 },
    { source: "กิน 1 เม็ด เวลา 08:00/1 1/2–2 เม็ด เวลา 20:00", low: 1.5, high: 2 },
    { source: "Take 1 tablet at 08:00/1.25 to 1.5 tablets at 20:00", low: 1.25, high: 1.5 },
    { source: "รับประทาน 1 เม็ด เวลา 08:00/๐.๕-๑ เม็ด เวลา 20:00", low: 0.5, high: 1 },
    { source: "รับประทาน 1 เม็ด เวลา 08:00/๑.๕–๒.๕ เม็ด เวลา 20:00", low: 1.5, high: 2.5 },
    { source: "Take 1 tablet at 08:00/one half to one tablet at 20:00", low: 0.5, high: 1 },
    { source: "Take 1 tablet at 08:00/ half to one tablet at 20:00", low: 0.5, high: 1 },
    { source: "Take 1 tablet at 08:00/1/2 to one tablet at 20:00", low: 0.5, high: 1 },
    { source: "Take 1 tablet at 08:00/1 1/2 to 2 1/2 tablets at 20:00", low: 1.5, high: 2.5 },
    { source: "Take 1 tablet at 08:00/1 1 / 2 to 2 tablets at 20:00", low: 1.5, high: 2 },
    { source: "Take 1 tablet at 08:00/ between one half and one tablet at 20:00", low: 0.5, high: 1 },
    { source: "Take 1 tablet at 08:00/one to one and a half tablets at 20:00", low: 1, high: 1.5 },
    { source: "กิน 1 เม็ด เวลา 08:00/หนึ่ง ครึ่ง ถึง หนึ่ง เม็ด เวลา 20:00", low: 0.5, high: 1 },
    { source: "กิน 1 เม็ด เวลา 08:00/ 1 1/2 ถึง 2 เม็ด เวลา 20:00", low: 1.5, high: 2 },
    { source: "Take 1 tablet at 08:00/1-2 and a half tablets at 20:00", low: 1, high: 2.5 },
    { source: "Take 1 tablet at 08:00/ 1-2 and a quarter tablets at 20:00", low: 1, high: 2.25 },
    { source: "Take 1 tablet at 08:00 /1-2 1/2 tablets at 20:00", low: 1, high: 2.5 },
    { source: "Take 1 tablet at 08:00/1-2 1 / 2 tablets at 20:00", low: 1, high: 2.5 },
    { source: "กิน 1 เม็ด เวลา 08:00/1-2 และ ครึ่ง เม็ด เวลา 20:00", low: 1, high: 2.5 },
    { source: "กิน ๑ เม็ด เวลา 08:00/๑-๒ ๑/๒ เม็ด เวลา 20:00", low: 1, high: 2.5 },
  ])("preserves both timed doses in $source", ({ source, low, high }) => {
    const tokens = lexInput(source);
    expect(tokens.find(token => token.sourceText === "08:00")).toMatchObject({ kind: LexKind.TimeLike });
    const slash = tokens.findIndex(token => token.sourceText === "/");
    expect(tokens[slash]).toMatchObject({ original: "/" });
    expect(doseRangeNumberAt(tokens, slash + 1, tokens.length)).toMatchObject({ range: { low, high } });
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));

    const parsed = reviewedClockSig(source);
    const timing = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC" };
    const expected = ["01", "02"].flatMap(day => ["08", "20"].map(hour => `2026-12-${day}T${hour}:00:00+00:00`));
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[1].amounts?.[0].range)
        .toMatchObject({ low: { value: low, unit: "tab" }, high: { value: high, unit: "tab" } });
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2 * (1 + high), unit: "tab", quantityKind: "maximum" });
    }
  });

  it.each([["1/2", 0.5], ["1", 1]])("uses the registered range connector after %s", (amount, low) => {
    const saved = getBoundedLexerPack("en")!;
    registerBoundedLexerPack({ ...saved, apply: (tokens, input) =>
      saved.apply(tokens, input).map(token => token.lower === "clinicthrough"
        ? { ...token, canonical: "to" } : token) });
    try {
      const source = `Take 1 tablet at 08:00/${amount} clinicthrough two tablets at 20:00`;
      const tokens = lexInput(source);
      expect(tokens.find(token => token.sourceText === "08:00")).toMatchObject({ kind: LexKind.TimeLike });
      const slash = tokens.findIndex(token => token.sourceText === "/");
      expect(tokens[slash]).toMatchObject({ original: "/" });
      expect(doseRangeNumberAt(tokens, slash + 1, tokens.length)).toMatchObject({ range: { low, high: 2 } });
    } finally { registerBoundedLexerPack(saved); }
  });

  it("requires an authored medication unit to admit a written range at the slash", () => {
    const source = "Take 1 tablet at 08:00/one half to one at 20:00";
    expect(lexInput(source).some(token => token.sourceText === "/")).toBe(false);
  });

  it("retains authored decimal amounts with an attached liquid unit", () => {
    const parsed = reviewedClockSig("Take 2 mL at 08:00/1.5–2.5mL at 20:00");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(members[1].amounts?.[0].range)
        .toMatchObject({ low: { value: 1.5, unit: "mL" }, high: { value: 2.5, unit: "mL" } });
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
    }
  });
});

describe("fractional doses after a clock slash", () => {
  it.each([
    ["Take 1 tablet at 08:00/half tablet at 20:00", 0.5, "tab"],
    ["Take 1 tablet at 08:00/ half a tablet at 20:00", 0.5, "tab"],
    ["Take 1 tablet at 08:00/quarter of a tablet at 20:00", 0.25, "tab"],
    ["กิน 1 เม็ด เวลา 08:00/ครึ่งเม็ด เวลา 20:00", 0.5, "tab"],
    ["กิน 1 เม็ด เวลา 08:00/ ครึ่งเม็ด เวลา 20:00", 0.5, "tab"],
    ["กิน 1 เม็ด เวลา 08:00 /ครึ่งเม็ด เวลา 20:00", 0.5, "tab"],
    ["กิน 1 เม็ด เวลา 08:00 / ครึ่ง เม็ด เวลา 20:00", 0.5, "tab"],
    ["กิน 1 ช้อนชา เวลา 08:00/ครึ่งช้อนชา เวลา 20:00", 0.5, "tsp"],
    ["Take 1 tablet at 08:00/1/2 tablet at 20:00", 0.5, "tab"],
    ["Take 1 tablet at 08:00 / 1/2 tablet at 20:00", 0.5, "tab"],
    ["Take 1 tablet at 08:00/1/4tab at 20:00", 0.25, "tab"],
    ["Take 1 mL at 08:00/1/2 mL at 20:00", 0.5, "mL"],
    ["กิน 1 เม็ด เวลา 08:00/1/2เม็ด เวลา 20:00", 0.5, "tab"],
    ["กิน 1 เม็ด เวลา 08:00/ 1/2เม็ด เวลา 20:00", 0.5, "tab"],
    ["กิน 1 เม็ด เวลา 08:00/๑/๒ เม็ด เวลา 20:00", 0.5, "tab"],
    ["Take 1 tablet at 08:00/1 / 2 tablet at 20:00", 0.5, "tab"],
    ["Take 1 tablet at 08:00/1 /2 tablet at 20:00", 0.5, "tab"],
    ["Take 1 tablet at 08:00/1/ 2 tablet at 20:00", 0.5, "tab"],
    ["Take 1 tablet at 08:00/ 1 / 4 tablet at 20:00", 0.25, "tab"],
    ["กิน 1 เม็ด เวลา 08:00/ ๑/๒ เม็ด เวลา 20:00", 0.5, "tab"],
    ["กิน 1 เม็ด เวลา 08:00/๑ / ๒เม็ด เวลา 20:00", 0.5, "tab"],
    ["กิน 1 เม็ด เวลา 08:00/๑/ ๒ เม็ด เวลา 20:00", 0.5, "tab"],
    ["Take 1 tablet at 08:00/1 1/2 tablet at 20:00", 1.5, "tab"],
    ["Take 1 tablet at 08:00/ 1 1 / 2 tablet at 20:00", 1.5, "tab"],
    ["Take 1 tablet at 08:00 / 1 1/2 tablet at 20:00", 1.5, "tab"],
    ["Take 1 mL at 08:00/2 1/4mL at 20:00", 2.25, "mL"],
    ["กิน 1 เม็ด เวลา 08:00/1 1/2 เม็ด เวลา 20:00", 1.5, "tab"],
    ["กิน 1 เม็ด เวลา 08:00/1 1/2เม็ด เวลา 20:00", 1.5, "tab"],
    ["กิน 1 เม็ด เวลา 08:00/ ๑ ๑/๒เม็ด เวลา 20:00", 1.5, "tab"],
    ["กิน 1 ช้อนชา เวลา 08:00/1 1/2 ช้อนชา เวลา 20:00", 1.5, "tsp"],
    ["Take 1 tablet at 08:00/one half tablet at 20:00", 0.5, "tab"],
    ["Take 1 tablet at 08:00/ one and a half tablets at 20:00", 1.5, "tab"],
    ["Take 1 mL at 08:00/one quarter of a mL at 20:00", 0.25, "mL"],
    ["กิน 1 เม็ด เวลา 08:00/หนึ่ง ครึ่ง เม็ด เวลา 20:00", 0.5, "tab"],
    ["กิน 1 เม็ด เวลา 08:00/หนึ่ง และ ครึ่ง เม็ด เวลา 20:00", 1.5, "tab"],
  ])("keeps both independently timed amounts in %s", (source, eveningAmount, unit) => {
    const tokens = lexInput(source);
    expect(tokens.find(token => token.sourceText === "08:00")).toMatchObject({ kind: LexKind.TimeLike });
    expect(tokens.find(token => token.sourceText === "/")).toMatchObject({ original: "/" });
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));

    const parsed = reviewedClockSig(source);
    const timing = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC" };
    const due = ["01", "02"].flatMap(day => ["08", "20"].map(hour => `2026-12-${day}T${hour}:00:00+00:00`));
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity))
        .toMatchObject([{ value: 1, unit }, { value: eveningAmount, unit }]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual(due);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2 * (1 + eveningAmount), unit, quantityKind: "scheduled" });
    }
  });
});

describe("decimal slash doses retain quantity ownership", () => {
  it.each([" /2.50", "/2.50", " / 2.50", "/ 2.50"])(
    "retains the second measured administration after %s", boundary => {
      const source = "Take 5 mL at 08:00" + boundary + " mL at bedtime";
      const parsed = reviewedClockSig(source);
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const members = reviewedClockCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(member => [member.amounts?.[0].quantity?.value, member.amounts?.[0].quantity?.unit]))
          .toEqual([[5, "mL"], [2.5, "mL"]]);
        expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(members[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/^Take 5 mL orally at 8:00 am[.;] Take 2\.5 mL orally at bedtime\.$/);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toMatch(/^รับประทานครั้งละ 5 มิลลิลิตร เวลา 08:00[.;] รับประทานครั้งละ 2\.5 มิลลิลิตร ก่อนนอน\.$/);
      }
      for (const token of lexInput(source))
        expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    }
  );

  it.each(["tablets", "mg/kg", "eye drops", "two finger rule", "of a cap filled to line"])(
    "uses the existing quantity owner for the adjacent %s unit", unit => {
      const source = "Take 1 tablet at 08:00 /2.50 " + unit + " at bedtime";
      expect(lexInput(source).find(token => token.original === "2.50"))
        .toMatchObject({ kind: LexKind.Number, value: 2.5 });
    }
  );

  it("honors the caller unit map at the numeric slash boundary", () => {
    const source = "Take 5 clinicdose at 08:00 /2.50 clinicdose at bedtime";
    const options: ParseOptions = { unitMap: { clinicdose: "mL" } };
    expect(lexInput(source, options).find(token => token.original === "2.50"))
      .toMatchObject({ kind: LexKind.Number, value: 2.5 });
  });

  it("uses registered quantity lexemes through a bounded provider lookup", () => {
    const saved = getBoundedLexerPack("en")!;
    const inputs: string[] = [];
    registerBoundedLexerPack({ ...saved, apply: (tokens, input) => {
      inputs.push(input);
      return saved.apply(tokens, input).map(token => {
        if (token.lower === "clinicdose") return { ...token, canonical: "mL" };
        if (token.lower === "clinicamount") return { ...token, kind: LexKind.Number, value: 2.5 };
        return token;
      });
    } });
    try {
      for (const [separator, amount] of [[" /", "2.50"], ["/", "clinicamount"]]) {
        const source = "Take 5 mL at 08:00" + separator + amount + " clinicdose at bedtime";
        const tokens = lexInput(source);
        expect(tokens.some(token => token.sourceText === "08:00")).toBe(true);
        expect(tokens.some(token => token.sourceText === "/")).toBe(true);
        expect(tokens.find(token => token.sourceText === amount))
          .toMatchObject({ kind: LexKind.Number, value: 2.5 });
        for (const token of tokens)
          expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
        expect(inputs.filter(input => input === source)).toHaveLength(1);
      }
    } finally { registerBoundedLexerPack(saved); }
  });

  it("keeps an attached amount on its existing numeric expansion path", () => {
    const source = "Take 5 mL at 08:00 /2.50mL at bedtime";
    expect(lexInput(source).find(token => token.original === "2.50"))
      .toMatchObject({ kind: LexKind.Number, value: 2.5 });
  });
});


describe("compact clinical number and clock boundaries", () => {
  it.each(["1/ 2", "1 /2", "1 / 2", "1/2"])("retains the half-tablet amount in %s", fraction => {
    const source = `Take ${fraction} tablet daily`;
    const parsed = parseClockRegressionSig(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 0.5, unit: "tab" });
    }
    for (const token of lexInput(source)) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  });
  it.each(["2–4µg", "2–4μg", "2–4 µg", "2–4 μg"])("preserves both microgram rate bounds in %s", amount => {
    const source = `Infuse at ${amount} per minute`;
    const parsed = parseClockRegressionSig(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0]?.rateRange).toMatchObject({ low: { value: 2, unit: "ug/min" }, high: { value: 4, unit: "ug/min" } });
    }
    const unit = amount.includes("µ") ? "µg" : "μg";
    expect(lexInput(source).some(token => token.original === unit)).toBe(true);
    for (const token of lexInput(source)) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  });
  it.each(["08:00/20:00", "08:00/ 20:00", "08:00 /20:00", "08:00 / 20:00"])("retains explicit clocks without a lead in %s", clocks => {
    const parsed = parseClockRegressionSig(`Take 1 tablet ${clocks} daily`);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
    }
  });
});


describe("review8bf provider compact clock operands", () => {
  it.each(["@8am/8pm", "8am/8pm", "8am/ 8pm", "08:00/20:00"])(
    "retains provider-recognized clocks without a separate clock head: %s", list => {
      const source = "Take 1 tablet " + list, tokens = lexInput(source);
      for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
      const parsed = parseClockRegressionSig(source);
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
      }
    });
  it.each(["1/2 tablet", "1/2 mL"])("retains the quantity denominator in %s", amount => {
    const parsed = parseClockRegressionSig("Take " + amount + " daily");
    const member = parsed.meta.canonical.course!.stages[0].administrations[0];
    expect(member.amounts?.[0].quantity?.value).toBe(0.5);
    expect(member.schedule?.recurrence?.clocks).toBeUndefined();
  });
  it("uses a registered provider's clock facts without another full lexical pass", () => {
    const saved = getBoundedLexerPack("en")!, inputs: string[] = [];
    registerBoundedLexerPack({ ...saved, apply: (tokens, input) => {
      inputs.push(input);
      return saved.apply(tokens, input).map(token => token.lower === "clinicfirst" || token.lower === "cliniclast"
        ? { ...token, canonical: token.lower === "clinicfirst" ? "07:15" : "19:15", kind: LexKind.TimeLike } : token);
    } });
    try {
      const source = "Take 1 tablet clinicfirst/cliniclast";
      for (const token of lexInput(source)) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
      expect(inputs.filter(input => input === source)).toHaveLength(1);
      const parsed = parseClockRegressionSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))])
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.clocks).toEqual(["07:15:00", "19:15:00"]);
    } finally { registerBoundedLexerPack(saved); }
  });

});

describe("typographic apostrophe lexical equivalence", () => {
  it.each(["’", "‘", "ʼ"])("normalizes lexical lookup while preserving exact source for %s", apostrophe => {
    const directive = "DON" + apostrophe + "T", source = "  " + directive + " chew; follow clinician" + apostrophe + "s plan";
    const tokens = lexInput(source), head = tokens.find(token => token.sourceText === directive)!;
    expect(head.lower).toBe("don't");
    expect(head.original).toBe(directive);
    expect(head.sourceStart).toBe(2);
    expect(head.sourceEnd).toBe(2 + directive.length);
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    expect(tokens.find(token => token.sourceText === "clinician" + apostrophe + "s")?.original)
      .toBe("clinician" + apostrophe + "s");
  });

  it("does not invent a missing apostrophe or rewrite unrelated punctuation", () => {
    const tokens = lexInput("cant chew; 1′ and 2″");
    expect(tokens[0]).toMatchObject({ original: "cant", lower: "cant", sourceText: "cant" });
    expect(tokens.some(token => token.lower === "can't")).toBe(false);
    expect(tokens.some(token => token.sourceText === "1′" && token.lower === "1′")).toBe(true);
    expect(tokens.some(token => token.sourceText === "2″" && token.lower === "2″")).toBe(true);
  });

  it("lets the registered lexical provider select its own canonical token after source-preserving normalization", () => {
    const original = getBoundedLexerPack("en")!, seen: Array<{ lower: string; original: string }> = [];
    registerBoundedLexerPack({ ...original, apply(tokens, input) {
      for (const token of tokens) if (token.original === "DON’T") seen.push({ lower: token.lower, original: token.original });
      return original.apply(tokens, input).map(token => token.original === "DON’T"
        ? { ...token, canonical: "clinic-directive" } : token);
    } });
    try {
      const tokens = lexInput("DON’T chew", { locale: "en" });
      expect(seen).toEqual([{ lower: "don't", original: "DON’T" }]);
      expect(tokens[0]).toMatchObject({ canonical: "clinic-directive", original: "DON’T", sourceText: "DON’T" });
    } finally { registerBoundedLexerPack(original); }
  });
});

describe("registered complete temporal relation lexemes", () => {
  it.each([
    ["prior to", "en", "before"], ["PRIOR TO", "en", "before"],
    ["prior   to", "en", "before"], ["หลังจาก", "th", "after"]
  ])("retains the complete %s source while selecting %s relation meaning", (surface, locale, canonical) => {
    const source = surface + " 1 tablet", tokens = lexInput(source, { locale });
    const relation = tokens[0];
    expect(relation).toMatchObject({ original: surface, canonical, sourceStart: 0, sourceEnd: surface.length });
    expect(relation.sourceText).toBe(surface);
    expect(tokens.slice(1).map(token => token.original)).toEqual(["1", "tablet"]);
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  });

  it.each(["prior medication", "prior, to use"])("retains an incomplete or interrupted relation phrase: %s", source => {
    const tokens = lexInput(source, { locale: "en" });
    expect(tokens.some(token => token.canonical === "before")).toBe(false);
    expect(tokens[0].original).toBe("prior");
  });

  it("retains the selected provider's canonical head before stock completion", () => {
    const original = getBoundedLexerPack("en")!;
    registerBoundedLexerPack({ ...original, apply: tokens => tokens
      .map(token => token.lower === "prior" ? { ...token, canonical: "clinic-prior" } : token) });
    try {
      const tokens = lexInput("prior to use", { locale: "en" });
      expect(tokens[0]).toMatchObject({ original: "prior", canonical: "clinic-prior" });
      expect(tokens[1].original).toBe("to");
    } finally { registerBoundedLexerPack(original); }
  });
});

describe("shared English relation phrases in the Thai provider", () => {
  it.each(["prior to", "PRIOR TO", "prior   to"])("retains complete mixed-provider source for %s", phrase => {
    const source = "เขย่าขวด " + phrase + " 1 drop OD BID";
    const tokens = lexInput(source, { locale: "th" });
    const relation = tokens.find(token => token.sourceText === phrase)!;
    expect(relation).toMatchObject({ original: phrase, canonical: "before" });
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    expect(tokens.filter(token => token.canonical === "before")).toHaveLength(1);
  });

  it.each(["prior medication", "prior, to use"])("does not merge an incomplete or interrupted phrase: %s", source => {
    const tokens = lexInput(source, { locale: "th" });
    expect(tokens.some(token => token.canonical === "before")).toBe(false);
    expect(tokens[0].original).toBe("prior");
  });

  it.each(["prior", "to"])("preserves a selected provider's %s canonical token before stock phrase completion", selected => {
    const original = getBoundedLexerPack("th")!;
    let calls = 0;
    registerBoundedLexerPack({ ...original, apply: tokens => {
      calls++;
      return tokens.map(token => token.lower === selected ? { ...token, canonical: "clinic-" + selected } : token);
    } });
    try {
      const tokens = lexInput("prior to use", { locale: "th" });
      expect(tokens.find(token => token.original === selected)?.canonical).toBe("clinic-" + selected);
      expect(tokens.some(token => token.canonical === "before")).toBe(false);
      expect(calls).toBe(1);
    } finally { registerBoundedLexerPack(original); }
  });
});


describe("registered temporal weekday constituent boundaries", () => {
  it.each([
    { day: "จันทร์", canonical: "จันทร์" },
    { day: "พฤหัสบดี", canonical: "พฤหัสบดี" },
    { day: "อาทิตย์", canonical: "อาทิตย์" }
  ])("keeps the event and complete weekday separate: $day", fixture => {
    const source = "มื้อก่อนนอนวัน" + fixture.day;
    for (const options of [undefined, { locale: "th" }]) {
      const tokens = lexInput(source, options);
      expect(tokens.map(token => token.canonical ?? token.lower))
        .toEqual(["มื้อ", "before", "sleep", fixture.canonical]);
      expect(tokens.map(token => token.original).join("")).toBe(source);
      for (const token of tokens) {
        expect(source.slice(token.sourceStart, token.sourceEnd)).toBe(token.original);
      }
    }
  });

  it("keeps exact whole terms and supplied canonical wording authoritative", () => {
    expect(lexInput("กลางวัน").map(token => token.canonical ?? token.lower)).toEqual(["noon"]);
    const source = "นอนวันจันทร์";
    const token = { ...lexInput("nominal")[0], original: source, lower: source,
      canonical: "selected-complete-nominal", sourceStart: 0, sourceEnd: source.length, sourceText: source };
    const before = JSON.stringify(token);
    const result = getBoundedLexerPack("th")!.apply([token], source);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ original: source, canonical: "selected-complete-nominal" });
    expect(JSON.stringify(token)).toBe(before);
  });

  it("does not split an unknown calendar-like remainder into a medication event", () => {
    const source = "นอนวันคลินิก";
    const token = { ...lexInput("nominal")[0], original: source, lower: source,
      sourceStart: 0, sourceEnd: source.length, sourceText: source };
    const before = JSON.stringify(token);
    const result = getBoundedLexerPack("th")!.apply([token], source);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ original: source, lower: source });
    expect(result[0].canonical).toBeUndefined();
    expect(JSON.stringify(token)).toBe(before);
  });
});

describe("complete registered Thai relation phrases", () => {
  it.each([
    { prefix: "หลังจากนั้น", source: "หลังจากนั้นเพิ่มอีกครึ่งเม็ด", canonical: "then" },
    { prefix: "หลัง จาก นั้น", source: "หลัง จาก นั้นเพิ่มอีกครึ่งเม็ด", canonical: "then" },
    { prefix: "หลังจาก", source: "หลังจาก 7 วันเพิ่มเป็น 2 เม็ด", canonical: "after" }
  ])("keeps $prefix ahead of its contained temporal prefix", ({ prefix, source, canonical }) => {
    const tokens = lexInput(source);
    expect(tokens[0]).toMatchObject({ original: prefix, canonical, sourceStart: 0, sourceEnd: prefix.length });
    for (const token of tokens) expect(source.slice(token.sourceStart, token.sourceEnd)).toBe(token.original);
  });
});


describe("PR16 fraction with a registered slash unit", () => {
  it.each(["1/2mg/kg", "1/2 mg/kg"])("retains both timed weight-normalized doses in %s", suffix => {
    const source = `Give 1 mg/kg at 08:00/${suffix} at 20:00`;
    const parsed = parseClockRegressionSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity))
        .toMatchObject([{ value: 1, unit: "mg/kg" }, { value: 0.5, unit: "mg/kg" }]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
    }
    const tokens = lexInput(source);
    expect(tokens.find(token => token.sourceText === "1/2")).toMatchObject({ kind: LexKind.Number, value: 0.5, fractionNumeral: true });
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  });

  it("retains an ordinary two-clock list beside the same registered unit", () => {
    const source = "Give 1 mg/kg at 08:00/20:00";
    const parsed = parseClockRegressionSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mg/kg" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
    }
  });

  it("requires the complete attached unit suffix before admitting a fraction", () => {
    for (const suffix of ["mg/kgx", "mg/kg/20:00"]) {
      const source = `Give 1 mg/kg at 08:00/1/2${suffix} at 20:00`;
      const tokens = lexInput(source);
      expect(tokens.some(token => token.kind === LexKind.Number && token.fractionNumeral && token.value === 0.5)).toBe(false);
      for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    }
  });
});


describe("PR16 registered clock before a slash-unit dose", () => {
  it.each([
    { clock: "08.30", suffix: "20mg/kg" }, { clock: "08.30", suffix: "20 mg/kg" },
    { clock: "08:30", suffix: "20mg/kg" }, { clock: "08:30", suffix: "20 mg/kg" }
  ])("preserves $clock and the independent amount in $suffix", ({ clock, suffix }) => {
    const source = `Give 1 mg/kg at ${clock}/${suffix} at 20:00`;
    const parsed = parseClockRegressionSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity))
        .toMatchObject([{ value: 1, unit: "mg/kg" }, { value: 20, unit: "mg/kg" }]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:30:00"], ["20:00:00"]]);
    }
    const tokens = lexInput(source);
    expect(tokens.some(token => token.fractionNumeral && token.sourceText?.startsWith(clock + "/"))).toBe(false);
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  });
});


describe("PR16 reviewed fraction continuations at a clock divider", () => {
  it.each([
    { source: "1 tablet at 08:00/1 and 1/2 tablets at 20:00", evening: 1.5, unit: "tab" },
    { source: "1 tablet at 08:00/1 and a half tablets at 20:00", evening: 1.5, unit: "tab" },
    { source: "1 mg/kg at 08:00/1 /2mg/kg at 20:00", evening: 0.5, unit: "mg/kg" },
    { source: "1 mg/kg at 08:00/1 /2 mg/kg at 20:00", evening: 0.5, unit: "mg/kg" }
  ])("retains independent quantities and clocks in $source", ({ source, evening, unit }) => {
    const parsed = parseClockRegressionSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity))
        .toMatchObject([{ value: 1, unit }, { value: evening, unit }]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(JSON.stringify(input)).toBe(before);
    }
    const tokens = lexInput(source);
    expect(tokens.find(token => token.sourceText === "08:00")).toMatchObject({ kind: LexKind.TimeLike });
    expect(tokens.find(token => token.sourceText === "/")).toMatchObject({ original: "/" });
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  });

  it("does not consume an incomplete compound suffix as a separated fraction dose", () => {
    for (const suffix of ["mg/kgx", "mg/kg/20:00"]) {
      const source = `1 mg/kg at 08:00/1 /2${suffix} at 20:00`;
      const tokens = lexInput(source);
      expect(tokens.some(token => token.fractionNumeral && token.value === 0.5)).toBe(false);
      for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    }
  });
});


describe("configured compound units in the clock-slash range lookahead", () => {
  it("shares the configured unit policy with the separated upper fraction", () => {
    const source = "Take 1 mg/kg at 08:00/1/4 to 1 /2clinicdose/kg at 20:00";
    const options: ParseOptions = { unitMap: { "clinicdose/kg": "mg/kg" } };
    const tokens = lexInput(source, options);
    expect(tokens.find(token => token.sourceText === "08:00")).toMatchObject({ kind: LexKind.TimeLike });
    const slash = tokens.findIndex(token => token.sourceText === "/");
    expect(tokens[slash]).toMatchObject({ original: "/" });
    expect(doseRangeNumberAt(tokens, slash + 1, tokens.length)).toMatchObject({ range: { low: 0.25, high: 0.5 } });
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    expect(options).toEqual({ unitMap: { "clinicdose/kg": "mg/kg" } });
  });
});


describe("compact range after a clock with a slash-bearing unit", () => {
  it("retains both independent doses and the complete range unit", () => {
    const source = "Give 1 mg/kg at 08:00/1-2mg/kg at 20:00";
    const parsed = parseClockRegressionSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mg/kg" });
      expect(members[1].amounts?.[0].range).toMatchObject({
        low: { value: 1, unit: "mg/kg" }, high: { value: 2, unit: "mg/kg" }
      });
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    const tokens = lexInput(source);
    expect(tokens.find(token => token.kind === LexKind.NumberRange)).toMatchObject({ low: 1, high: 2, sourceText: "1-2" });
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("requires the complete registered unit before admitting the attached range", () => {
    const source = "Give 1 mg/kg at 08:00/1-2mg/kgx at 20:00";
    const tokens = lexInput(source);
    expect(tokens.some(token => token.sourceText === "/" && token.sourceStart === source.indexOf("/1-2"))).toBe(false);
    expect(tokens.some(token => token.kind === LexKind.NumberRange)).toBe(false);
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  });
});


describe("FULL6202827684 registered clock operands", () => {
  it("requires a complete registered suffix for an otherwise bare whole hour", () => {
    const tokens = lexInput("8 นาฬิกา");
    expect(parseClockAt(tokens, 0)).toMatchObject({ value: "08:00:00", tokens });
    expect(parseClockAt(tokens, 0, 1)).toBeUndefined();
    expect(parseClockAt(tokens, 0, tokens.length, new Set([tokens[1].index]))).toBeUndefined();
    expect(parseClockAt(lexInput("8"), 0)).toBeUndefined();
    expect(parseClockAt(lexInput("24 นาฬิกา"), 0)).toBeUndefined();
  });

  it("keeps the provider clock before the complete registered compound dose", () => {
    const source = "Take 1 mg/kg at 8am/2mg/kg at 8pm";
    const parsed = parseClockRegressionSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity))
        .toMatchObject([{ value: 1, unit: "mg/kg" }, { value: 2, unit: "mg/kg" }]);
      expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(calculateTotalUnits({ dosage: input, patientWeightKg: 70, durationValue: 1, durationUnit: "d",
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 210, unit: "mg" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    const tokens = lexInput(source);
    expect(tokens.filter(token => token.original === "mg/kg")).toHaveLength(2);
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains the existing provider two-clock list with one compound dose", () => {
    const parsed = parseClockRegressionSig("Take 1 mg/kg at 8am/8pm");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mg/kg" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
    }
  });
});

describe("FULL6203456970 registered suffix in a slash clock list", () => {
  it("retains both clocks and one tablet from the complete Thai clock suffix", () => {
    const source = "รับประทาน 1 เม็ด เวลา 08:00/20 นาฬิกา";
    const parsed = parseClockRegressionSig(source), saved = JSON.stringify(parsed);
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

it("exposes the original numeral before a registered Thai procedure noun, not before unknown wording or an invalid fraction",()=>{
 const original="2ยาเม็ดเมื่อจำเป็น",t=lexInput(original);
 expect(t.map(x=>x.original)).toEqual(["2","ยาเม็ด","เมื่อ","จำเป็น"]);
 expect(t.every(x=>original.slice(x.sourceStart,x.sourceEnd)===x.original)).toBe(true);
 for(const s of ["2บลอร์ซซ์","1/0ยาเม็ด"])expect(lexInput(s).map(x=>x.original)).toEqual([s]);
});
