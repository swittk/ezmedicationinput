import { describe, expect, it } from "vitest";
import type { FhirR6DosageInstruction } from "../src/index";
import { formatSig, fromFhirDosage, getMedicationLexerLocalePack, importCanonicalCourse, lintSig, parseInstructionActions, parseSig as parsePublicSig, projectCanonicalCourse, realizeInstructionGraph, registerMedicationLexerLocalePack } from "../src/index";
import { parseSig } from "./helpers/r5-parser";
import { lexInput } from "../src/lexer/lex";
import { scanSurfaceTokens } from "../src/lexer/surface";

const COMPLEX_THAI_SIG =
  "เขย่าขวดก่อนใช้ เทผลิตภัณฑ์ลงฝ่ามือ 1-2 มิลลิลิตร ผสมน้ำเล็กน้อยถูให้เกิดฟอง ทำความสะอาดบริเวณภายนอกจุดซ่อนเร้น จากนั้นล้างด้วยน้ำสะอาด ใช้วันละ 2 ครั้ง เช้าเย็น (ห้ามสวนล้างช่องคลอด).";

describe("Thai clinician free-text parsing", () => {
  it("segments Thai script into source-faithful word boundaries", () => {
    const input = "เขย่าขวดก่อนใช้ เช้าเย็น";
    const tokens = scanSurfaceTokens(input);

    expect(tokens.map((token) => token.original)).toEqual([
      "เขย่า",
      "ขวด",
      "ก่อน",
      "ใช้",
      "เช้า",
      "เย็น"
    ]);
    for (const token of tokens) {
      expect(input.slice(token.start, token.end)).toBe(token.original);
    }
  });

  it("exposes compact clause periods without splitting decimals or dotted abbreviations", () => {
    const input = "OD 0.5 drop BID.OS 1 drop QID";
    const tokens = scanSurfaceTokens(input);
    expect(tokens.map((token) => token.original)).toEqual([
      "OD", "0.5", "drop", "BID", ".", "OS", "1", "drop", "QID"
    ]);
    for (const token of tokens) {
      expect(input.slice(token.start, token.end)).toBe(token.original);
    }

    expect(scanSurfaceTokens("1 gtt O.D. b.i.d. I.U. 0.5 mL")
      .map((token) => token.original)).toEqual([
      "1", "gtt", "O.D.", "b.i.d.", "I.U.", "0.5", "mL"
    ]);

    const dottedCadence = "OD 1 drop b.i.d.OS 1 drop QID";
    expect(scanSurfaceTokens(dottedCadence).map((token) => token.original)).toEqual([
      "OD", "1", "drop", "b.i.d", ".", "OS", "1", "drop", "QID"
    ]);
    const parsed = parseSig(dottedCadence);
    expect(parsed.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
      .toEqual([1, 1]);
    expect(parsed.items.map((item) => item.fhir.site?.text)).toEqual(["right eye", "left eye"]);
    expect(parsed.items.map((item) => item.fhir.timing?.repeat?.frequency)).toEqual([2, 4]);
  });

  it("recomposes existing Thai domain compounds before grammar lookup", () => {
    const tokens = lexInput("คันตา หนังศีรษะ วันธรรมดา เม็ดถั่วเขียว");

    expect(tokens.map((token) => token.original)).toEqual([
      "คันตา",
      "หนังศีรษะ",
      "วันธรรมดา",
      "เม็ดถั่วเขียว"
    ]);
  });

  it("normalizes only stable Thai medication lexemes while retaining exact source", () => {
    const input = "ใช้วันละ 2 ครั้ง เช้าเย็น 1-2 มิลลิลิตร";
    const tokens = lexInput(input);

    expect(tokens.map((token) => token.canonical ?? token.lower)).toEqual([
      "use",
      "daily",
      "2",
      "times",
      "morning",
      "evening",
      "1-2",
      "ml"
    ]);
    expect(tokens.find((token) => token.canonical === "daily")?.sourceText).toBe("วันละ");
    expect(tokens.find((token) => token.canonical === "ml")?.sourceText).toBe("มิลลิลิตร");
  });

  it.each([
    ["รับประทาน 1 เม็ด ต่อวันละ 2 ครั้ง", "ต่อวันละ", "daily", "d", "วันละ 2 ครั้ง"],
    ["รับประทาน 1 เม็ด ต่อสัปดาห์ละ 2 ครั้ง", "ต่อสัปดาห์ละ", "weekly", "wk", "สัปดาห์ละ 2 ครั้ง"],
    ["รับประทาน 1 เม็ด ต่อเดือนละ 2 ครั้ง", "ต่อเดือนละ", "monthly", "mo", "เดือนละ 2 ครั้ง"],
    ["รับประทาน 1 เม็ด ต่อ วัน ละ 2 ครั้ง", "ต่อวันละ", "daily", "d", "วันละ 2 ครั้ง"]
  ])("preserves the entire distributive cadence in %s", (source, phrase, cadence, periodUnit, realization) => {
    const tokens = lexInput(source);
    const cadenceToken = tokens.find(token => token.canonical === cadence);
    expect(cadenceToken?.sourceText.replace(/\s+/gu, "")).toBe(phrase);
    expect(tokens.some(token => token.lower === "ละ")).toBe(false);
    const parsed = parseSig(source, { locale: "th" });
    expect(parsed.items[0]?.fhir.timing?.repeat).toMatchObject({
      frequency: 2, period: 1, periodUnit
    });
    expect(parsed.longText).toContain(realization);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("renders monthly and yearly multiple doses without losing the frequency", () => {
    const monthly = parseSig("1 tab PO twice monthly").items[0].fhir;
    expect(monthly.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "mo" });
    expect(formatSig(monthly, "long", { locale: "en" })).toContain("twice monthly");
    expect(formatSig(monthly, "long", { locale: "th" })).toContain("เดือนละ 2 ครั้ง");
    const yearly = {
      ...monthly,
      timing: { repeat: { frequency: 2, period: 1, periodUnit: "a" as const } }
    };
    expect(formatSig(yearly, "long", { locale: "en" })).toContain("twice yearly");
    expect(formatSig(yearly, "long", { locale: "th" })).toContain("ปีละ 2 ครั้ง");
  });

  it("extracts dose, BID cadence, event timing, and safeguards while preserving procedure prose", () => {
    const result = parseSig(COMPLEX_THAI_SIG, { locale: "th" });
    const repeat = result.fhir.timing?.repeat;
    const doseRange = result.fhir.doseAndRate?.[0]?.doseRange;

    expect(doseRange?.low).toMatchObject({ value: 1, unit: "mL" });
    expect(doseRange?.high).toMatchObject({ value: 2, unit: "mL" });
    expect(repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(repeat?.when).toEqual(["MORN", "EVE"]);
    expect(result.fhir.timing?.code?.coding?.[0]?.code).toBe("BID");
    expect(result.fhir.additionalInstruction?.map((item) => item.text)).toContain(
      "ห้ามสวนล้างช่องคลอด"
    );
    // The patient field retains selected procedural fragments. The complete
    // source sequence, including the canonical target, belongs to the action graph.
    const preparation =
      "เขย่าขวดก่อนใช้; เทผลิตภัณฑ์ลงฝ่ามือ 1-2 มิลลิลิตร; " +
      "ผสมน้ำเล็กน้อย; ถูให้เกิดฟอง; ล้างด้วยน้ำสะอาด";
    expect(result.fhir.patientInstruction).toBe(preparation);
    for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
      JSON.parse(JSON.stringify(result.dosageDetails))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.sourceText).toBe(COMPLEX_THAI_SIG);
      expect(member.patientInstruction).toBe(preparation);
      const actions = member.syntax?.instructionGraph?.actions ?? [];
      expect(actions.map(action => action.predicate.lemma))
        .toEqual(["shake", "pour", "mix", "rub", "clean", "rinse", "douche"]);
      expect(actions[1].sourceText).toBe("เทผลิตภัณฑ์ลงฝ่ามือ 1-2 มิลลิลิตร");
      expect(actions[1].args).toContainEqual(expect.objectContaining({
        role: "amount", quantity: { range: { low: 1, high: 2 }, unit: "mL" }
      }));
      expect(actions[2].sourceText).toBe("ผสมน้ำเล็กน้อย");
      expect(actions.map(action => action.sourceText)).toEqual([
        "เขย่าขวดก่อนใช้", "เทผลิตภัณฑ์ลงฝ่ามือ 1-2 มิลลิลิตร", "ผสมน้ำเล็กน้อย",
        "ถูให้เกิดฟอง", "ทำความสะอาดบริเวณภายนอกจุดซ่อนเร้น", "ล้างด้วยน้ำสะอาด",
        "ห้ามสวนล้างช่องคลอด"
      ]);
      expect(actions[4].args).toContainEqual(expect.objectContaining({
        role: "site", conceptId: "external_intimate_area",
        text: "บริเวณภายนอกจุดซ่อนเร้น"
      }));
      expect(actions[6].polarity).toBe("negate");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(result.meta.leftoverText).toBeUndefined();
    expect(lintSig(COMPLEX_THAI_SIG, { locale: "th" }).issues).toEqual([]);
  });

  it("parses cadence-first Thai word order as frequency rather than total count", () => {
    const twice = parseSig("ใช้วันละ 2 ครั้ง เช้าเย็น", { locale: "th" });
    expect(twice.fhir.timing?.repeat).toMatchObject({
      frequency: 2,
      period: 1,
      periodUnit: "d"
    });
    expect(twice.fhir.timing?.repeat?.count).toBeUndefined();

    const three = parseSig("ใช้วันละ 3 ครั้ง เช้า เที่ยง เย็น", { locale: "th" });
    expect(three.fhir.timing?.repeat).toMatchObject({
      frequency: 3,
      period: 1,
      periodUnit: "d"
    });
    expect(three.fhir.timing?.repeat?.when).toEqual(["MORN", "NOON", "EVE"]);

    const postposed = parseSig("หยอดตาทั้งสองข้าง 1 หยด สองครั้งต่อวัน", { locale: "th" });
    expect(postposed.fhir.timing?.repeat).toMatchObject({
      frequency: 2,
      period: 1,
      periodUnit: "d"
    });
    expect(postposed.fhir.timing?.repeat?.count).toBeUndefined();
    expect(postposed.meta.leftoverText).toBeUndefined();
  });

  it("keeps Thai lexical quantities on their exact original source spans", () => {
    const input = "รับประทานครึ่งเม็ด วันละสองครั้ง และ ๒ เม็ด";
    const tokens = lexInput(input);

    for (const [source, canonical] of [
      ["ครึ่ง", "half"],
      ["สอง", "two"]
    ] as const) {
      const token = tokens.find((candidate) => candidate.sourceText === source);
      expect(token).toMatchObject({ original: source, canonical, kind: "WORD" });
      expect(input.slice(token?.sourceStart, token?.sourceEnd)).toBe(source);
    }

    const thaiDigit = tokens.find((candidate) => candidate.sourceText === "๒");
    expect(thaiDigit).toMatchObject({ original: "๒", kind: "NUMBER", value: 2 });
    expect(input.slice(thaiDigit?.sourceStart, thaiDigit?.sourceEnd)).toBe("๒");

    const productName = lexInput("วิตามินบี12");
    expect(productName.some((token) => token.kind === "NUMBER")).toBe(false);
    expect(productName.map((token) => token.sourceText).join("")).toBe("วิตามินบี12");

    const durationInput = "อีก๓วัน";
    const durationTokens = lexInput(durationInput);
    expect(durationTokens.map((token) => ({
      source: token.sourceText,
      canonical: token.canonical,
      kind: token.kind,
      value: token.value
    }))).toEqual([
      { source: "อีก", canonical: "additional", kind: "WORD", value: undefined },
      { source: "๓", canonical: undefined, kind: "NUMBER", value: 3 },
      { source: "วัน", canonical: "day", kind: "WORD", value: undefined }
    ]);
    for (const token of durationTokens) {
      expect(durationInput.slice(token.sourceStart, token.sourceEnd)).toBe(token.sourceText);
    }

    const decimalInput = "๐.๕ เม็ด";
    const thaiDecimal = lexInput(decimalInput).find((token) => token.value === 0.5);
    expect(thaiDecimal).toMatchObject({
      original: "๐.๕",
      sourceText: "๐.๕",
      kind: "NUMBER",
      value: 0.5
    });
    expect(decimalInput.slice(thaiDecimal?.sourceStart, thaiDecimal?.sourceEnd)).toBe("๐.๕");
  });

  it.each([
    "รับประทาน ๐.๕เม็ด วันละ 2 ครั้ง",
    "รับประทาน ๐.๕ เม็ด วันละ 2 ครั้ง",
    "รับประทาน 0.5เม็ด วันละ 2 ครั้ง"
  ])("treats a compact Thai decimal as 0.5 tablets, never 0 plus 5: %s", source => {
    const decimalText = source.includes("๐") ? "๐.๕" : "0.5";
    const tokens = lexInput(source);
    const quantity = tokens.filter(token => token.kind === "NUMBER")
      .find(token => token.value === 0.5);
    expect(quantity).toMatchObject({
      kind: "NUMBER", value: 0.5,
      original: decimalText, sourceText: decimalText
    });
    expect(source.slice(quantity?.sourceStart, quantity?.sourceEnd)).toBe(decimalText);
    expect(tokens.filter(token => token.kind === "NUMBER").map(token => token.value))
      .toEqual([0.5, 2]);
    const parsed = parseSig(source, { locale: "th" });
    expect(parsed.count).toBe(1);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 0.5, unit: "tab" });
    expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(parsed.meta.leftoverText).toBeUndefined();
    // The editable source remains exact even when the FHIR display normalizes
    // Thai numerals to ASCII decimal notation.
    expect(parsed.input).toBe(source);
    expect(parsed.fhir.text).toContain("0.5");
  });

  it("keeps different Thai morning and evening quantities independent", () => {
    const input = "รับประทาน ครึ่งเม็ดตอนเช้า และ 1 เม็ดตอนเย็น";
    const parsed = parseSig(input, { locale: "th" });

    expect(parsed.count).toBe(2);
    expect(parsed.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity)).toMatchObject([
      { value: 0.5, unit: "tab" },
      { value: 1, unit: "tab" }
    ]);
    expect(parsed.items.map((item) => item.fhir.timing?.repeat?.when)).toEqual([
      ["MORN"],
      ["EVE"]
    ]);
    expect(parsed.items.map((item) => item.meta.canonical.clauses[0]?.rawText)).toEqual([
      "รับประทาน ครึ่งเม็ดตอนเช้า",
      "1 เม็ดตอนเย็น"
    ]);
    expect(parsed.items.map((item) => item.meta.leftoverText)).toEqual([undefined, undefined]);
  });

  it.each([
    ["หนึ่ง", 1],
    ["สอง", 2],
    ["สาม", 3],
    ["สี่", 4],
    ["๒", 2],
    ["2", 2],
    ["3", 3]
  ] as const)("parses compact Thai daily cardinal %s as frequency %i", (cardinal, frequency) => {
    const input = `หยอดตาทั้งสองข้างครั้งละ 1 หยด วันละ${cardinal}ครั้ง`;
    const parsed = parseSig(input, { locale: "th" });

    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      frequency,
      period: 1,
      periodUnit: "d"
    });
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("uses the same dose quantity for Thai half, decimal, and slash fraction", () => {
    const variants = ["ครึ่งเม็ด", "0.5 เม็ด", "1/2 เม็ด", "๐.๕ เม็ด"];
    const parsed = variants.map((dose) => parseSig(`รับประทาน ${dose}`, { locale: "th" }));

    expect(parsed.map((result) => result.fhir.doseAndRate?.[0]?.doseQuantity)).toMatchObject([
      { value: 0.5, unit: "tab" },
      { value: 0.5, unit: "tab" },
      { value: 0.5, unit: "tab" },
      { value: 0.5, unit: "tab" }
    ]);
    expect(parsed.map((result) => result.meta.leftoverText)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined
    ]);

    for (const [cardinal, value] of [
      ["หนึ่ง", 1], ["สอง", 2], ["สาม", 3], ["สี่", 4], ["๒", 2]
    ] as const) {
      expect(parseSig(`รับประทาน${cardinal}เม็ด`, { locale: "th" })
        .fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value, unit: "tab" });
    }
  });

  it("parses natural Thai distributive doses and symptom conditions compositionally", () => {
    const oral = parseSig("กินวันละเม็ดเวลาที่ง่วง", { locale: "th" });
    expect(oral.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(oral.fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(oral.fhir.asNeededFor?.[0]?.coding?.[0]).toMatchObject({
      system: "http://snomed.info/sct",
      code: "79519003",
      display: "Drowsiness"
    });
    expect(oral.meta.leftoverText).toBeUndefined();

    const topical = parseSig("ทาผิวเวลาที่คัน", { locale: "th" });
    expect(topical.fhir.site?.coding?.[0]).toMatchObject({
      system: "http://snomed.info/sct",
      code: "181469002",
      display: "Entire skin"
    });
    expect(topical.fhir.asNeededFor?.[0]?.coding?.[0]?.code)
      .toBe("418363000:363698007=181469002");
    expect(topical.meta.leftoverText).toBeUndefined();
  });

  it("parses quantified meal offsets without confusing them with treatment duration", () => {
    const minimum = parseSig("กินก่อนอาหารอย่างน้อยครึ่งชั่วโมง", { locale: "th" });
    expect(minimum.meta.canonical.clauses[0]?.schedule).toMatchObject({
      when: ["AC"],
      offsetMin: 30
    });
    expect(minimum.meta.canonical.clauses[0]?.schedule?.duration).toBeUndefined();
    expect(minimum.fhir.timing?.repeat?.offset).toBeUndefined();
    expect(minimum.fhir.timing?.repeat?.extension).toContainEqual({
      url: "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
      valueInteger: 30
    });
    expect(minimum.longText).toBe("รับประทานก่อนอาหารอย่างน้อย 30 นาที.");
    expect(minimum.meta.leftoverText).toBeUndefined();
    expect(formatSig(minimum.fhir, "long", { locale: "th" }))
      .toBe("รับประทานก่อนอาหารอย่างน้อย 30 นาที.");
    expect(formatSig(minimum.fhir, "long", { locale: "en" }))
      .toBe("Take the medication orally at least 30 minutes before meals.");
    expect(fromFhirDosage(minimum.fhir, { locale: "th" }).longText)
      .toBe("รับประทานก่อนอาหารอย่างน้อย 30 นาที.");

    const exact = parseSig("กินก่อนอาหารครึ่งชั่วโมง", { locale: "th" });
    expect(exact.meta.canonical.clauses[0]?.schedule).toMatchObject({
      when: ["AC"],
      offset: 30
    });
    expect(exact.fhir.timing?.repeat).toMatchObject({ when: ["AC"], offset: 30 });
    expect(exact.meta.canonical.clauses[0]?.schedule?.duration).toBeUndefined();
  });

  it("uses the distributive-dose construction across discrete units", () => {
    const drops = parseSig("หยอดวันละหยด", { locale: "th" });
    expect(drops.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
    expect(drops.fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(drops.meta.leftoverText).toBeUndefined();

    const capsules = parseSig("กินวันละแคปซูลเวลาที่เวียนหัว", { locale: "th" });
    expect(capsules.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "cap" });
    expect(capsules.fhir.asNeededFor?.[0]?.coding?.[0]?.code).toBe("404640003");
    expect(capsules.meta.leftoverText).toBeUndefined();
  });

  it("recognizes common Thai administration verbs and units through the same grammar", () => {
    const oral = parseSig("รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้าเย็น", { locale: "th" });
    expect(oral.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1 });
    expect(oral.fhir.route?.text).toBe("by mouth");
    expect(oral.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
  });

  it("builds an ordered procedural graph with typed arguments and RF2-backed SNOMED mappings", () => {
    const result = parseSig(COMPLEX_THAI_SIG, { locale: "th" });
    const graph = result.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions.map((action) => action.predicate.lemma)).toEqual([
      "shake",
      "pour",
      "mix",
      "rub",
      "clean",
      "rinse",
      "douche"
    ]);

    const pour = graph?.actions[1];
    // The palm is the selected preparation destination, not the later Use target.
    expect(result.meta.canonical.clauses[0]?.site?.coding?.code).not.toBe("731973001");
    expect(pour?.args.find((arg) => arg.role === "destination")).toMatchObject({
      normalized: "palm",
      coding: { system: "http://snomed.info/sct", code: "731973001" }
    });
    expect(pour?.args.find((arg) => arg.role === "amount")?.quantity).toEqual({
      value: undefined,
      range: { low: 1, high: 2 },
      unit: "mL"
    });

    const douche = graph?.actions[6];
    expect(douche?.polarity).toBe("negate");
    expect(douche?.predicate.codings).toContainEqual(
      expect.objectContaining({
        system: "http://snomed.info/sct",
        code: "21397001",
        display: "Douche of vagina"
      })
    );
    expect(douche?.args[0]).toMatchObject({
      role: "site",
      normalized: "vagina",
      coding: { system: "http://snomed.info/sct", code: "76784001" }
    });
  });

  it("realizes the semantic graph into understandable Thai and English", () => {
    const result = parseSig(COMPLEX_THAI_SIG, { locale: "th" });
    const graph = result.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph).toBeDefined();
    if (!graph) return;

    expect(realizeInstructionGraph(graph, "th")).toBe(
      "เขย่าขวดก่อนใช้ จากนั้นเทผลิตภัณฑ์ลงฝ่ามือ 1-2 มิลลิลิตร จากนั้นผสมน้ำเล็กน้อย " +
      "จากนั้นถูให้เกิดฟอง จากนั้นทำความสะอาดบริเวณภายนอกจุดซ่อนเร้น " +
      "จากนั้นล้างด้วยน้ำสะอาด. ห้ามสวนล้างช่องคลอด"
    );
    expect(realizeInstructionGraph(graph, "en")).toBe(
      "Shake bottle before use; then pour product 1-2 mL into the palm; " +
      "then mix with a small amount of water; then rub to form foam; " +
      "then clean external intimate area; then rinse with clean water. " +
      "Do not douche the vagina"
    );
  });

  it("preserves the instruction graph through FHIR and regenerates either language", () => {
    const parsed = parseSig(COMPLEX_THAI_SIG, { locale: "th" });
    const restored = fromFhirDosage(parsed.fhir);
    const restoredGraph = restored.meta.normalized.instructionGraph;

    expect(restoredGraph?.actions.map((action) => action.predicate.lemma)).toEqual([
      "shake",
      "pour",
      "mix",
      "rub",
      "clean",
      "rinse",
      "douche"
    ]);
    expect(formatSig(parsed.fhir, "long", { locale: "th" })).toContain(
      "เทผลิตภัณฑ์ลงฝ่ามือ 1-2 มิลลิลิตร"
    );
    expect(formatSig(parsed.fhir, "long", { locale: "en" })).toContain(
      "pour product 1-2 mL into the palm"
    );
    expect(formatSig(parsed.fhir, "long", { locale: "en" })).toContain(
      "Do not douche the vagina"
    );
  });

  it("understands ordinary English procedural negation through the same action model", () => {
    const frames = parseInstructionActions(
      "shake bottle before use then pour product into palm then do not douche vagina"
    );
    expect(frames.map((frame) => frame.predicate.lemma)).toEqual([
      "shake",
      "pour",
      "douche"
    ]);
    expect(frames[2]).toMatchObject({ polarity: "negate" });
  });


  it("reparses Thai and English realizations without changing the procedural action sequence", () => {
    const parsed = parseSig(COMPLEX_THAI_SIG, { locale: "th" });
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph).toBeDefined();
    if (!graph) return;

    for (const locale of ["th", "en"] as const) {
      const realized = realizeInstructionGraph(graph, locale);
      expect(realized).toBeDefined();
      if (!realized) continue;
      const reparsed = parseInstructionActions(realized);
      expect(reparsed.map((frame) => frame.predicate.lemma)).toEqual(
        graph.actions.map((frame) => frame.predicate.lemma)
      );
      expect(reparsed[reparsed.length - 1]?.polarity).toBe("negate");
    }
  });

});

describe("qualitative preparation amount ownership", () => {
  it("keeps the selected small amount separate from its material in current native and wire forms", () => {
    const source = "ผสมน้ำเล็กน้อย";
    const parsed = parsePublicSig(source, { locale: "th" });
    for (const input of [
      parsed.meta.canonical.course,
      JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))
    ]) {
      const original = structuredClone(input);
      const course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(course.instruction).toBe(source);
      expect(graph?.actions).toHaveLength(1);
      expect(graph?.actions[0].sourceText).toBe(source);
      expect(graph?.actions[0].args).toEqual([
        expect.objectContaining({
          role: "substance", text: "น้ำ", normalized: "water", conceptId: "water",
          coding: expect.objectContaining({ code: "11713004" })
        }),
        expect.objectContaining({
          role: "amount", text: "เล็กน้อย", conceptId: "small_amount",
          coding: expect.objectContaining({ code: "769398002" })
        })
      ]);
      const [substance, amount] = graph!.actions[0].args;
      expect(source.slice(substance.span!.start, substance.span!.end)).toBe("น้ำ");
      expect(amount.quantity).toBeUndefined();
      expect(realizeInstructionGraph(graph!, "en")).toBe("Mix with a small amount of water");
      expect(realizeInstructionGraph(graph!, "th")).toBe(source);
      expect(input).toEqual(original);
    }
  });
});


describe("complete qualitative material and adjunct ownership", () => {
  function currentViews(source: string) {
    const parsed = parsePublicSig(source, { locale: /[ก-๙]/u.test(source) ? "th" : "en" });
    return [
      parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)) as typeof parsed.fhir,
      JSON.parse(JSON.stringify(parsed.fhirNext)) as typeof parsed.fhirNext
    ];
  }

  it.each([
    ["ผสมน้ำเล็กน้อยก่อนใช้", "before", "ใช้", "before use", "ก่อนใช้"],
    ["ผสมน้ำเล็กน้อยก่อนทา", "before", "ทา", "before application", "ก่อนการทา"],
    ["ผสมน้ำเล็กน้อยในถ้วย", "in", "ถ้วย", "in ถ้วย", "ในถ้วย"]
  ])("retains the distinct adjunct after the Thai material amount: %s", (source, relation, target, enTail, thTail) => {
    for (const input of currentViews(source)) {
      const original = structuredClone(input);
      const course = importCanonicalCourse(input);
      const administration = course.stages[0].administrations[0];
      const graph = administration.syntax!.instructionGraph!;
      expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["mix"]);
      const frame = graph.actions[0];
      expect(frame.sourceText).toBe(source);
      const substance = frame.args.find(arg => arg.role === "substance")!;
      expect(substance).toMatchObject({ text: "น้ำ", normalized: "water", conceptId: "water",
        coding: { code: "11713004" } });
      expect(source.slice(substance.span!.start, substance.span!.end)).toBe("น้ำ");
      const amounts = frame.args.filter(arg => arg.role === "amount");
      expect(amounts).toHaveLength(1);
      expect(amounts[0]).toMatchObject({ conceptId: "small_amount", coding: { code: "769398002" } });
      expect(amounts[0].quantity).toBeUndefined();
      const adjunct = frame.args.find(arg => arg.relation === relation && arg.text === target)!;
      expect(adjunct).toBeDefined();
      expect(source.slice(adjunct.span!.start, adjunct.span!.end)).toBe(target);
      if (relation === "before") expect(adjunct.role).toBe("activity");
      else expect(["object", "container"]).toContain(adjunct.role);
      expect(administration.amounts ?? []).toEqual([]);
      for (const [locale, tail, amountText] of [
        ["en", enTail, "small amount"], ["th", thTail, "เล็กน้อย"]
      ]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(tail);
        expect(text.split(amountText)).toHaveLength(2);
      }
      expect(course.instruction).toBe(source);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
      expect(input).toEqual(original);
    }
  });

  it.each([
    ["Mix a small amount of water.", "a small amount", "water", false, false],
    ["Mix with a small amount of water.", "a small amount", "water", false, false],
    ["Mix one packet with a small amount of water before use.", "a small amount", "water", true, false],
    ["Mix one packet with a little water.", "a little", "water", true, false],
    ["Mix with a small amount of sterile water.", "a small amount", "sterile water", false, false],
    ["Mix with a small amount of water at 8 am.", "a small amount", "water", false, true],
    ["Mix with a small amount of water in a cup at 8 am.", "a small amount", "water", false, true]
  ] as const)("assigns the complete registered qualitative prefix to its material: %s",
    (source, amountSource, materialSource, hasPacket, hasClock) => {
      const retainsOpaqueCupSource = source === "Mix with a small amount of water in a cup at 8 am.";
      for (const input of currentViews(source)) {
        const original = structuredClone(input);
        const course = importCanonicalCourse(input);
        const administration = course.stages[0].administrations[0];
        const graph = administration.syntax!.instructionGraph!;
        expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["mix"]);
        const frame = graph.actions[0];
        const substance = frame.args.find(arg => arg.role === "substance")!;
        expect(substance).toMatchObject({ text: materialSource, conceptId: "water",
          coding: { code: "11713004" } });
        expect(source.slice(substance.span!.start, substance.span!.end)).toBe(materialSource);
        const amounts = frame.args.filter(arg => arg.role === "amount");
        expect(amounts).toHaveLength(1);
        expect(amounts[0]).toMatchObject({ text: amountSource, conceptId: "small_amount",
          coding: { code: "769398002" } });
        expect(amounts[0].quantity).toBeUndefined();
        expect(source.slice(amounts[0].span!.start, amounts[0].span!.end)).toBe(amountSource);
        const theme = frame.args.find(arg => arg.role === "theme");
        if (hasPacket) expect(theme).toMatchObject({ text: "one packet", quantity: { value: 1, unit: "packet" } });
        else expect(theme).toBeUndefined();
        if (hasClock) expect(frame.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: "time", text: "8 am", normalized: "08:00:00" })
        ]));
        if (source.includes("in a cup")) {
          const container = frame.args.find(arg => arg.relation === "in" && arg.text === "a cup")!;
          expect(container).toBeDefined();
          expect(["container", "object"]).toContain(container.role);
          expect(source.slice(container.span!.start, container.span!.end)).toBe("a cup");
        }
        if (source.includes("before use")) expect(frame.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: "activity", relation: "before", conceptId: "use" })
        ]));
        expect(administration.amounts ?? []).toEqual([]);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en.split("small amount")).toHaveLength(2);
        if (retainsOpaqueCupSource) expect(th).toBe(source);
        else expect(th.split("เล็กน้อย")).toHaveLength(2);
        expect(en).toContain(materialSource);
        if (materialSource === "sterile water") expect(th).toContain("sterile water");
        if (hasPacket) { expect(en).toContain("1 packet"); expect(th).toContain("1 packet"); }
        if (hasClock) {
          expect(en).toContain("08:00");
          if (!retainsOpaqueCupSource) expect(th).toContain("08:00");
        }
        if (source.includes("in a cup")) expect(en).toContain("in a cup");
        expect(course.instruction).toBe(source);
        expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
        expect(input).toEqual(original);
      }
    });

  it("keeps measured material and opaque nominal qualifiers with their existing owner", () => {
    for (const source of [
      "Mix with 10 mL of sterile water.",
      "Mix one packet with 10 mL of sterile water at 8 am.",
      "Mix one packet with a little saline.",
      "Mix water with saline."
    ]) {
      for (const input of currentViews(source)) {
        const original = structuredClone(input);
        const course = importCanonicalCourse(input);
        const frame = course.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
        expect(frame.args.filter(arg => arg.role === "amount")).toEqual([]);
        const material = frame.args.find(arg => arg.role === "substance" || arg.role === "material")!;
        if (source.includes("10 mL")) expect(material).toMatchObject({
          text: "10 mL of sterile water", normalized: "sterile water", quantity: { value: 10, unit: "mL" }
        });
        else if (source === "Mix water with saline.") expect(material).toMatchObject({
          text: "water with saline", normalized: "water with saline", relation: "with"
        });
        else expect(material).toMatchObject({ text: "a little saline", normalized: "a little saline" });
        if (source.includes("8 am")) expect(frame.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: "time", text: "8 am", normalized: "08:00:00" }),
          expect.objectContaining({ role: "theme", quantity: { value: 1, unit: "packet" } })
        ]));
        for (const locale of ["en", "th"]) {
          const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(preview).toContain(source.includes("10 mL") ? "sterile water" : "saline");
          if (source.includes("8 am")) expect(preview).toContain("08:00");
        }
        expect(course.instruction).toBe(source);
        expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
        expect(input).toEqual(original);
      }
    }
  });

  it("uses the registered Amount identity for both prefix and adjunct-bearing suffix", () => {
    const originalPack = getMedicationLexerLocalePack("en");
    registerMedicationLexerLocalePack({ locale: "en", apply(tokens, input) {
      return (originalPack?.apply(tokens, input) ?? tokens).map((token, index) => ({
        ...token, index, canonical: token.lower === "clinicportion" ? "small_amount" : token.canonical
      }));
    } });
    try {
      for (const source of ["Mix clinicportion of water before use.", "Mix water clinicportion before use."]) {
        for (const input of currentViews(source)) {
          const original = structuredClone(input);
          const course = importCanonicalCourse(input);
          const frame = course.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
          expect(frame.args).toEqual(expect.arrayContaining([
            expect.objectContaining({ role: "amount", text: "clinicportion", conceptId: "small_amount" }),
            expect.objectContaining({ role: "substance", text: "water", normalized: "water" }),
            expect.objectContaining({ role: "activity", relation: "before", conceptId: "use" })
          ]));
          const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(en).toContain("before use");
          expect(en.split("small amount")).toHaveLength(2);
          expect(th).toContain("ก่อนใช้");
          expect(th.split("เล็กน้อย")).toHaveLength(2);
          expect(course.instruction).toBe(source);
          expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
          expect(input).toEqual(original);
        }
      }
    } finally {
      registerMedicationLexerLocalePack(originalPack ?? { locale: "en", apply: tokens => tokens.map((token, index) => ({ ...token, index })) });
    }
  });
});


describe("ordered preparation complements", () => {
  function currentViews(source: string) {
    const parsed = parsePublicSig(source, { locale: "en" });
    return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)) as typeof parsed.fhir,
      JSON.parse(JSON.stringify(parsed.fhirNext)) as typeof parsed.fhirNext];
  }

  it.each([
    { source: "Mix with a small amount of water at 8 am in a cup.", material: "water", packet: false, measured: false, clock: true },
    { source: "Mix one packet with 10 mL of sterile water at 8 am in a cup.", material: "10 mL of sterile water", packet: true, measured: true, clock: true },
    { source: "Mix one packet in a cup with a small amount of water.", material: "water", packet: true, measured: false, clock: false }
  ])("retains each bounded constituent in $source", ({ source, material, packet, measured, clock }) => {
    for (const input of currentViews(source)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["mix"]);
      const frame = graph.actions[0];
      expect(source.slice(frame.span.start, frame.span.end)).toBe(frame.sourceText);
      const substance = frame.args.find(argument => argument.role === "substance")!;
      expect(substance).toMatchObject({ text: material, relation: "with", conceptId: "water",
        coding: { code: "11713004" } });
      expect(source.slice(substance.span!.start, substance.span!.end)).toBe(material);
      const location = frame.args.find(argument => argument.relation === "in")!;
      expect(location).toMatchObject({ text: "a cup" });
      expect(["object", "container"]).toContain(location.role);
      expect(source.slice(location.span!.start, location.span!.end)).toBe("a cup");
      const theme = frame.args.find(argument => argument.role === "theme");
      if (packet) {
        expect(theme).toMatchObject({ text: "one packet", quantity: { value: 1, unit: "packet" } });
        expect(source.slice(theme!.span!.start, theme!.span!.end)).toBe("one packet");
      } else expect(theme).toBeUndefined();
      const amounts = frame.args.filter(argument => argument.role === "amount");
      if (measured) {
        expect(substance.quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(amounts).toEqual([]);
      } else {
        expect(substance.quantity).toBeUndefined();
        expect(amounts).toEqual([expect.objectContaining({ text: "a small amount", conceptId: "small_amount",
          relation: "with", coding: expect.objectContaining({ code: "769398002" }) })]);
        expect(amounts[0].quantity).toBeUndefined();
        expect(source.slice(amounts[0].span!.start, amounts[0].span!.end)).toBe("a small amount");
      }
      const times = frame.args.filter(argument => argument.role === "time");
      if (clock) {
        expect(times).toEqual([expect.objectContaining({ text: "8 am", normalized: "08:00:00", relation: "on" })]);
        expect(source.slice(times[0].span!.start, times[0].span!.end)).toBe("8 am");
      } else expect(times).toEqual([]);
      expect(member.amounts ?? []).toEqual([]);
      expect(member.schedule?.recurrence?.clocks ?? []).toEqual([]);
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir[0].doseAndRate).toBeUndefined();
      expect(projected.fhirNext.step?.[0]?.component?.[0]?.doseAndRate).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("in a cup");
      expect(en).toContain(measured ? "10 mL sterile water" : "a small amount of water");
      if (packet) expect(en.match(/1 packet/gu)).toHaveLength(1);
      if (clock) expect(en.match(/08:00:00/gu)).toHaveLength(1);
      // The unregistered location retains the existing complete-source Thai fallback.
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(source);
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it("retains a complete clock choice and a later nominal accompaniment", () => {
    for (const [source, timeText, nominalText, relation] of [
      ["Mix with water at 8 am or at 10 am in a cup.", "8 am or at 10 am", "a cup", "in"],
      ["Mix with water at 8 am with saline.", "8 am", "saline", "with"]
    ]) {
      for (const input of currentViews(source)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const frame = course.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
        const times = frame.args.filter(argument => argument.role === "time");
        expect(times).toEqual([expect.objectContaining({ text: timeText, relation: "on" })]);
        if (timeText === "8 am") expect(times[0].normalized).toBe("08:00:00");
        const nominal = frame.args.find(argument => argument.text === nominalText)!;
        expect(nominal.relation).toBe(relation);
        for (const argument of [times[0], nominal])
          expect(source.slice(argument.span!.start, argument.span!.end)).toBe(argument.text);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toContain(nominalText);
        if (timeText !== "8 am") {
          expect(en).toMatch(/\b(?:8 am|08:00(?::00)?)\s+or\s+(?:at\s+)?(?:10 am|10:00(?::00)?)\b/u);
        } else expect(en).toContain("08:00");
        expect(course.instruction).toBe(source);
        expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("keeps conditional and sequential daughters outside the bounded complements", () => {
    const conditional = "Mix one packet with a small amount of water at 8 am in a cup if instructed";
    for (const input of currentViews(conditional)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["mix"]);
      expect(graph.actions[0].sourceText).toBe("Mix one packet with a small amount of water at 8 am in a cup");
      expect(graph.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "time", text: "8 am", normalized: "08:00:00", relation: "on" }),
        expect.objectContaining({ text: "a cup", relation: "in" })
      ]));
      expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0, text: "if instructed" }));
      expect(course.instruction).toBe(conditional);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(conditional);
      expect(input).toStrictEqual(before);
    }
    const sequential = "Mix one packet in a cup with a small amount of water then warm the water.";
    for (const input of currentViews(sequential)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const frames = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(frames.map(frame => frame.predicate.lemma)).toEqual(["mix", "warm"]);
      expect(frames[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "theme", quantity: expect.objectContaining({ value: 1, unit: "packet" }) }),
        expect.objectContaining({ role: "amount", conceptId: "small_amount", relation: "with" }),
        expect.objectContaining({ text: "a cup", relation: "in" })
      ]));
      for (const frame of frames) expect(sequential.slice(frame.span.start, frame.span.end)).toBe(frame.sourceText);
      expect(course.instruction).toBe(sequential);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(sequential);
      expect(input).toStrictEqual(before);
    }
  });

  it("uses registered relation and Amount aliases with their original spans", () => {
    const prior = getMedicationLexerLocalePack("en");
    const aliases: Record<string, string> = { vessel: "in", accompany: "with", clinicportion: "small_amount", clockat: "at" };
    registerMedicationLexerLocalePack({ locale: "en", apply(tokens, input) {
      return (prior?.apply(tokens, input) ?? tokens).map((token, index) =>
        ({ ...token, index, canonical: aliases[token.lower] ?? token.canonical }));
    } });
    try {
      const source = "Mix one packet vessel a cup accompany clinicportion of water clockat 8 am.";
      for (const input of currentViews(source)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const frame = course.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
        expect(frame.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: "theme", quantity: expect.objectContaining({ value: 1, unit: "packet" }) }),
          expect.objectContaining({ role: "amount", conceptId: "small_amount", text: "clinicportion", relation: "with" }),
          expect.objectContaining({ role: "substance", text: "water", relation: "with" }),
          expect.objectContaining({ text: "a cup", relation: "in" }),
          expect.objectContaining({ role: "time", text: "8 am", normalized: "08:00:00", relation: "on" })
        ]));
        for (const argument of frame.args) if (argument.span)
          expect(source.slice(argument.span.start, argument.span.end)).toBe(argument.text);
        expect(course.instruction).toBe(source);
        expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
    } finally {
      registerMedicationLexerLocalePack(prior ?? { locale: "en", apply: tokens => tokens.map((token, index) => ({ ...token, index })) });
    }
  });

  it("preserves independently supplied current source and annotations beside the preparation", () => {
    const source = "Mix one packet with 10 mL of sterile water at 8 am in a cup.";
    const note = { url: "urn:example:material-order-note", valueString: "retain the current preparation" };
    const raw: FhirR6DosageInstruction = { renderedInstruction: source, extension: [note],
      step: [{ component: [{ text: source, extension: [note] }] }] };
    const original = structuredClone(raw), native = importCanonicalCourse(raw), wire = projectCanonicalCourse(native);
    for (const input of [raw, native, JSON.parse(JSON.stringify(wire.fhir)), JSON.parse(JSON.stringify(wire.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(projected.fhirNext.step?.[0]?.component?.[0]?.extension).toContainEqual(note);
      expect(projected.fhir[0].extension).toContainEqual(note);
      expect(projected.fhir[0].doseAndRate).toBeUndefined();
      expect(projected.fhirNext.step?.[0]?.component?.[0]?.doseAndRate).toBeUndefined();
      expect(input).toStrictEqual(before);
    }
    expect(wire.fhirNext.extension).toContainEqual(note);
    expect(raw).toStrictEqual(original);
  });
});
