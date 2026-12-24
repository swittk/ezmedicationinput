import { lexInput } from "../src/lexer/lex";
import { parseClauseSign } from "../src/parser";
import { getCourseCycleCount, setCourseCycleCount } from "../src/dosage-course";
import { toDosageDetails, toFhirR5Dosages, parseSig as reviewParseSig, parseSig as parsePublicSig, parseInstructionActions, importCanonicalCourse, projectCanonicalCourse, type CanonicalCourse, type FhirExtension, type FhirR6DosageInstruction, buildInstructionGraphExtension, parseInstructionGraphExtension, AdviceForce, AdviceArgumentRole, AdviceRelation, type CanonicalInstructionGraph } from "../src/index";
import { getQuantityComparator } from "../src/fhir-quantity-operator";
import { getPrimitiveTranslation, buildTranslationPrimitiveElement } from "../src/fhir-translations";
import { type ParseOptions } from "../src/types";
import { describe, expect, it } from "vitest";
import { formatSig, nextDueDoses, nextDueDosesDetailed, calculateTotalUnits, evaluateMedicationCondition } from "../src/index";
import { getPrimitiveTranslations } from "../src/fhir-translations";
import { parseSig } from "./helpers/r5-parser";
import { FhirDayOfWeek, FhirPeriodUnit, RouteCode, type FhirDosage } from "../src/types";

const SNOMED = "http://snomed.info/sct";

describe("Thai formatter human-review follow-up", () => {
  it("keeps mixed WHEN + negated IF safety scope out of PRN", () => {
    const source = "เมื่อนอนไม่หลับ ไม่ควรรับประทานหากมีอาการป่วย";
    const parsed = parsePublicSig(source, { locale: "th" });
    expect(parsed.fhir.some(row => row.asNeeded === true)).toBe(false);
    const selected = parseClauseSign(source, { locale: "th" });
    expect(selected?.synsem.nonlocal?.scopeRequirements ?? []).toEqual([]);
    const eligibility = selected?.synsem.cont.clinicalAdjunct?.condition;
    expect(eligibility).toMatchObject({ kind: "not", condition: {
      kind: "all", conditions: [
        { kind: "state", name: "นอนไม่หลับ", expected: true },
        { kind: "state", name: "ป่วย", expected: true }
      ]
    } });
    for (const [insomnia, ill, eligible] of [
      [true, true, false], [true, false, true], [false, true, true], [false, false, true]
    ]) {
      expect(evaluateMedicationCondition(eligibility!, { "นอนไม่หลับ": insomnia, "ป่วย": ill })).toBe(eligible);
    }
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions).toHaveLength(1);
      expect(graph?.actions[0]).toMatchObject({
        predicate: { lemma: "take" }, polarity: "negate", modality: "should",
        span: { start: source.indexOf("ไม่ควร"), end: source.indexOf("หาก") }
      });
      expect(graph?.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "when", text: "เมื่อนอนไม่หลับ", toActionIndex: 0 }),
        expect.objectContaining({ kind: "if", text: "หากมีอาการป่วย", toActionIndex: 0 })
      ]));
      expect(graph?.sourceText).toBe(source);
      expect(graph?.coverage).toMatchObject({ complete: true, ratio: 1, opaqueCharacters: 0 });
      expect(graph?.relations?.find(relation => relation.kind === "when")?.condition)
        .toMatchObject({ coding: { code: "193462001" } });
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toContain("When insomnia");
      expect(english).not.toContain("When sleep");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    ["ควรรับประทานหลังอาหาร", "ควรรับประทานหลังอาหาร."],
    ["ต้องรับประทานหลังอาหาร", "ต้องรับประทานหลังอาหาร."]
  ])("omits a synthetic generic ยา for bare oral %s", (source, expected) => {
    const parsed = parseSig(source, { locale: "th" });
    expect(parsed.longText).toBe(expected);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("supports weekly frequency together with วัน-prefixed weekday anchors", () => {
    const once = parseSig("รับประทาน 1 เม็ด สัปดาห์ละ 1 ครั้ง วันอังคาร", { locale: "th" });
    expect(once.longText).toBe("รับประทานครั้งละ 1 เม็ด สัปดาห์ละ 1 ครั้ง ในวันอังคาร.");
    expect(once.fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "wk", dayOfWeek: ["tue"] });
    expect(once.meta.leftoverText).toBeUndefined();

    const twice = parseSig("รับประทาน 1 เม็ด สัปดาห์ละ 2 ครั้ง วันอังคาร และ วันพฤหัสบดี", { locale: "th" });
    expect(twice.longText).toBe("รับประทานครั้งละ 1 เม็ด สัปดาห์ละ 2 ครั้ง ในวันอังคาร และ วันพฤหัสบดี.");
    expect(twice.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "wk", dayOfWeek: ["tue", "thu"] });
    expect(twice.meta.leftoverText).toBeUndefined();
  });

  it("uses natural Thai eye-site placement by default and exposes legacy trailing placement", () => {
    const parsed = parseSig("หยอดตาทั้งสองข้าง 1 หยด วันละ 2 ครั้ง เช้าเย็น", { locale: "th" });
    expect(parsed.longText).toBe("หยอดตาข้างละ 1 หยด วันละ 2 ครั้ง ตอนเช้า และ ตอนเย็น.");
    expect(formatSig(parsed.fhir, "long", { locale: "th", sitePlacement: "trailing" }))
      .toBe("หยอด 1 หยด วันละ 2 ครั้ง ตอนเช้า และ ตอนเย็น ที่ตาข้างละ.");
  });

  it("preserves sequence across canonical eye administration and accepts an optional close-eye duration", () => {
    const noDuration = parseSig("ล้างมือก่อนหยอดตา หยอดตาขวา 1 หยด แล้วหลับตา", { locale: "th" });
    expect(noDuration.longText).toBe("ล้างมือก่อนการหยอดตา จากนั้นหยอดตาขวา ครั้งละ 1 หยด จากนั้นหลับตา.");
    const timed = parseSig("หยอดตาขวา 1 หยด แล้วหลับตา 1 นาที", { locale: "th" });
    expect(timed.longText).toBe("หยอดตาขวา ครั้งละ 1 หยด จากนั้นหลับตา 1 นาที.");
    expect(timed.meta.canonical.clauses[0]?.instructionGraph?.actions[0]?.args)
      .toContainEqual(expect.objectContaining({ role: "duration", quantity: { value: 1, unit: "min" } }));
  });

  it("keeps inhaler and shampoo procedural sequence explicit in normalized Thai", () => {
    expect(parseSig("เขย่ายาพ่น สูด 1 พัฟ แล้วกลั้นหายใจ 10 วินาที", { locale: "th" }).longText)
      .toBe("เขย่ายาสูดพ่น จากนั้นสูดครั้งละ 1 พัฟ จากนั้นกลั้นหายใจ 10 วินาที.");
    expect(parseSig("สระผม ทิ้งไว้ 5 นาที แล้วล้างออก", { locale: "th" }).longText)
      .toBe("สระผม จากนั้นทิ้งไว้ 5 นาที จากนั้นล้างออก.");
  });

  it("treats ล้าง...ให้สะอาด as one resultative rinse action", () => {
    const parsed = parseSig("เช็ดรอยโรคแล้วรอ 5 นาทีแล้วล้างด้วยน้ำให้สะอาด", { locale: "th" });
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(parsed.longText).toBe("เช็ดรอยโรค จากนั้นรอ 5 นาที จากนั้นล้างด้วยน้ำให้สะอาด.");
    expect(graph?.actions.map((action) => action.predicate.lemma)).toEqual(["wipe", "wait", "rinse"]);
    expect(graph?.actions[2]?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "substance", conceptId: "water" }),
      expect.objectContaining({ role: "result", conceptId: "clean-result" })
    ]));
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("does not mis-promote a secondary relative delay into the primary Dosage schedule", () => {
    const parsed = parseSig("ทาน 2 เม็ด หลังจากนั้นทานอีก 1 เม็ดหลังครั้งแรกอย่างน้อย 1 สัปดาห์", { locale: "th" });
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause?.dose).toEqual({ value: 2, unit: "tab" });
    expect(clause?.schedule?.duration).toBeUndefined();
    const secondary = clause?.instructionGraph?.actions.find((action) => action.predicate.lemma === "take");
    expect(secondary?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "tab" } }),
      expect.objectContaining({ role: "time", conceptId: "after-first-administration" })
    ]));
    expect(parsed.longText).toBe("รับประทานครั้งละ 2 เม็ด จากนั้นทานอีก 1 เม็ดหลังครั้งแรกอย่างน้อย 1 สัปดาห์.");
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("supports total count together with concrete event timings", () => {
    const parsed = parseSig("รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้าเย็น จำนวน 10 ครั้ง", { locale: "th" });
    expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", count: 10 });
    expect(parsed.fhir.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    expect(parsed.longText).toBe("รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง ตอนเช้า และ ตอนเย็น จำนวน 10 ครั้ง.");
  });

  it("keeps patch-cut prohibition negated with its standard action coding", () => {
    const parsed = parseSig("ห้ามตัดแผ่นแปะ", { locale: "th" });
    const action = parsed.meta.canonical.clauses[0]?.instructionGraph?.actions[0];
    expect(action).toMatchObject({ predicate: { lemma: "cut" }, polarity: "negate" });
    expect(action?.predicate.codings).toEqual([
      expect.objectContaining({ system: SNOMED, code: "360314001" })
    ]);
    expect(action?.predicate.codings?.some((coding) => coding.system?.startsWith("urn:ezmedicationinput:"))).toBe(false);
    expect(parsed.fhir.additionalInstruction).toHaveLength(1);
    const instruction = parsed.fhir.additionalInstruction![0];
    expect(instruction.text).toBe("ห้ามตัดแผ่นแปะ");
    expect(instruction.coding).toBeUndefined();
    expect(getPrimitiveTranslations(instruction._text)).toEqual({
      en: "Do not cut patch", th: "ห้ามตัดแผ่นแปะ"
    });
    expect(parsed.longText).toBe("ห้ามตัดแผ่นแปะ.");
  });

  it("parses external genital wash with an internal-vaginal prohibition as typed site semantics", () => {
    const parsed = parseSig(
      "ใช้ล้างภายนอกบริเวณอวัยวะเพศ ห้ามล้างเข้าไปภายในบริเวณช่องคลอด",
      { locale: "th" }
    );
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    const warning = graph?.actions[0];
    expect(parsed.fhir.route?.coding?.[0]).toMatchObject({ system: SNOMED, code: "6064005", display: "Topical route" });
    expect(parsed.fhir.site?.coding?.[0]).toMatchObject({ system: SNOMED, code: "362207005", display: "Entire external genitalia" });
    expect(parsed.fhir.method?.coding?.[0]).toMatchObject({ system: SNOMED, code: "785900008", display: "Rinse or wash" });
    expect(warning).toMatchObject({
      predicate: { lemma: "wash" },
      polarity: "negate",
      relation: "into"
    });
    expect(warning?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({
        role: "site",
        conceptId: "vagina",
        coding: expect.objectContaining({ system: SNOMED, code: "76784001", display: "Vagina" })
      })
    ]));
    expect(graph?.coverage).toMatchObject({ complete: true, ratio: 1, opaqueCharacters: 0 });
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.longText).toBe("ล้างบริเวณอวัยวะเพศภายนอก. ห้ามล้างเข้าไปภายในบริเวณช่องคลอด.");
    expect(formatSig(parsed.fhir, "long", { locale: "en" }))
      .toBe("Wash the external genitalia. Do not wash into the vagina.");
  });

  it("keeps a joined wash under the prohibition in native, fresh R5 and fresh R6", () => {
    const source = "ห้ามใช้ล้างเข้าไปภายในบริเวณช่องคลอด";
    const parsed = parsePublicSig(source, { locale: "th" });
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause?.method).toBeUndefined();
    expect(clause?.route).toBeUndefined();
    expect(clause?.dose).toBeUndefined();
    expect(clause?.schedule).toBeUndefined();
    expect(clause?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "wash" }, polarity: "negate", relation: "into",
      sourceText: source, span: { start: 0, end: source.length },
      args: [expect.objectContaining({ role: "site", conceptId: "vagina" })]
    }]);

    for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const fresh = JSON.parse(JSON.stringify(input));
      expect(formatSig(fresh, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not wash into the vagina.");
      expect(formatSig(fresh, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/^ห้าม(?:ใช้)?ล้างเข้าไป(?:ภาย)?ในบริเวณช่องคลอด\.$/u);
    }
  });

  it.each([
    ["ห้ามใช้ล้างภายในบริเวณช่องคลอด", false],
    ["ห้ามล้างภายในบริเวณช่องคลอดภายใน 30 นาที", true]
  ])("selects the anatomical complement of a wash prohibition: %s", (source, withDuration) => {
    const parsed = parsePublicSig(source, { locale: "th" });
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause?.method).toBeUndefined();
    expect(clause?.route).toBeUndefined();
    expect(clause?.schedule).toBeUndefined();
    expect(clause?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "wash" }, polarity: "negate", sourceText: source,
      args: [
        { role: "site", conceptId: "vagina", relation: "in", coding: { code: "76784001" } },
        ...(withDuration ? [{ role: "duration", relation: "within", quantity: { value: 30, unit: "min" } }] : [])
      ]
    }]);
    for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const fresh = JSON.parse(JSON.stringify(input));
      expect(formatSig(fresh, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(withDuration ? "Do not wash in the vagina within 30 minutes." : "Do not wash in the vagina.");
      expect(formatSig(fresh, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(withDuration ? /^ห้ามล้าง.*ช่องคลอด.*30 นาที\.$/u : /^ห้าม(?:ใช้)?ล้าง.*ช่องคลอด\.$/u);
    }
  });

  it("keeps elapsed time and unresolved wording outside the anatomical reading", () => {
    const duration = parsePublicSig("ห้ามล้างภายใน 30 นาที", { locale: "th" });
    expect(duration.meta.canonical.clauses[0]?.instructionGraph?.actions).toMatchObject([{
      polarity: "negate", relation: "within",
      args: [{ role: "duration", relation: "within", quantity: { value: 30, unit: "min" } }]
    }]);
    const unknown = parsePublicSig("ห้ามล้างภายในพื้นที่ตัวอย่าง", { locale: "th" });
    const action = unknown.meta.canonical.clauses[0]?.instructionGraph?.actions[0];
    expect(action?.sourceText).toBe("ห้ามล้างภายในพื้นที่ตัวอย่าง");
    expect(action?.args.some(arg => arg.role === "site")).toBe(false);
  });

  it.each([
    ["Do not wash the vagina", undefined, /^Do not wash the vagina\.$/u],
    ["Do not wash within the vagina", "in", /^Do not wash (?:in|within) the vagina\.$/u],
    ["Do not wash into the vagina", "into", /^Do not wash into the vagina\.$/u]
  ])("keeps anatomy inside the English wash prohibition: %s", (source, relation, preview) => {
    const parsed = parsePublicSig(source, { locale: "en" });
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause?.route).toBeUndefined();
    expect(clause?.method).toBeUndefined();
    expect(clause?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "wash" }, polarity: "negate", sourceText: source,
      args: [{ role: "site", coding: { system: SNOMED, code: "76784001" } }]
    }]);
    expect(clause?.instructionGraph?.actions[0]?.args[0]?.relation).toBe(relation);
    for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const fresh = JSON.parse(JSON.stringify(input));
      expect(formatSig(fresh, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(preview);
      expect(formatSig(fresh, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/^ห้ามล้าง(?:เข้าไป)?(?:ใน)?(?:บริเวณ)?ช่องคลอด\.$/u);
    }
  });

  it("keeps separately selected use and rinse actions beside a joined wash", () => {
    const spaced = parseSig("ใช้ ล้างมือก่อนใช้ยา", { locale: "th" });
    expect(formatSig(spaced.fhir, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/^Use(?: the medication)?; then wash the hand before use\.$/u);
    const rinse = parseSig("ใช้ล้างออกด้วยน้ำสะอาด", { locale: "th" });
    expect(rinse.meta.canonical.clauses[0]?.method?.coding?.code).toBe("738990001");
    expect(rinse.meta.canonical.clauses[0]?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "rinse" }, args: [expect.objectContaining({ conceptId: "clean_water" })]
    }]);
  });

  it("formats a code-only external genitalia site in Thai from the site definition", () => {
    const parsed = parseSig("ใช้ล้างภายนอกบริเวณอวัยวะเพศ", { locale: "th" });
    const codeOnlySite = {
      ...parsed.fhir,
      site: {
        coding: [{ system: SNOMED, code: "362207005", display: "Entire external genitalia" }]
      }
    };
    const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    const r6 = toDosageDetails([codeOnlySite]);
    const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
      timeZone: "UTC", limit: 2 };
    for (const candidate of [importCanonicalCourse(clone(codeOnlySite)), clone(codeOnlySite),
      clone(r6), clone(toFhirR5Dosages(clone(r6)))]) {
      const formatted = formatSig(candidate, "long", { locale: "th" });
      expect(formatted).toMatch(/(?:ภายนอกบริเวณอวัยวะเพศ|บริเวณอวัยวะเพศภายนอก)/u);
      expect(formatted).not.toMatch(/Entire external genitalia|ช่องคลอด/u);
      expect(formatSig(candidate, "long", { locale: "en" })).toMatch(/wash (?:the )?external genitalia/iu);
      const course = importCanonicalCourse(candidate);
      const chosenSites: string[] = [];
      for (const stage of course.stages) for (const member of stage.administrations) {
        expect(member.amounts ?? []).toEqual([]);
        expect(member.schedule).toBeUndefined();
        for (const action of member.syntax?.instructionGraph?.actions ?? []) {
          if (action.predicate.lemma !== "wash") continue;
          for (const argument of action.args) {
            if (argument.role === AdviceArgumentRole.Site && argument.coding?.code) chosenSites.push(argument.coding.code);
          }
        }
      }
      expect(chosenSites).toEqual(["362207005"]);
      expect(nextDueDoses(candidate, query)).toEqual([]);
    }
    // The bare coded Site also localizes without help from authored wording.
    const codeWithoutGraph = { site: codeOnlySite.site };
    expect(formatSig(codeWithoutGraph, "long", { locale: "th" })).toContain("บริเวณอวัยวะเพศภายนอก");
  });

  it("applies explicit spatial relations to curated base-site translations", () => {
    const parsed = parseSig("apply to right side of abdomen bid");
    const dosage: FhirDosage = {
      ...parsed.fhir,
      site: {
        ...parsed.fhir.site,
        text: "abdomen"
      }
    };
    expect(formatSig(dosage, "long", { locale: "th" }))
      .toBe("ทาบริเวณท้องด้านขวา วันละ 2 ครั้ง.");
  });

  it("prefers coded Thai body-site translations over name fallbacks", () => {
    const dosage: FhirDosage = {
      route: { coding: [{ system: SNOMED, code: "6064005", display: "Topical route" }] },
      site: {
        text: "rectum",
        coding: [{ system: SNOMED, code: "34402009", display: "Rectum" }]
      }
    };
    expect(formatSig(dosage, "long", { locale: "th" })).toBe("ทาบริเวณทวารหนัก.");
  });

  it("preserves weekly frequency ranges when weekday anchors are present", () => {
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      route: { coding: [{ system: SNOMED, code: "26643006", display: "Oral route" }] },
      timing: {
        repeat: {
          frequency: 1,
          frequencyMax: 2,
          period: 1,
          periodUnit: FhirPeriodUnit.Week,
          dayOfWeek: [FhirDayOfWeek.Tuesday]
        }
      }
    };
    expect(formatSig(dosage, "long", { locale: "th" }))
      .toBe("รับประทานครั้งละ 1 เม็ด สัปดาห์ละ 1 ถึง 2 ครั้ง ในวันอังคาร.");
  });

  it("preserves weekly frequency ranges without weekday anchors", () => {
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      route: { coding: [{ system: SNOMED, code: "26643006", display: "Oral route" }] },
      timing: {
        repeat: {
          frequency: 1,
          frequencyMax: 2,
          period: 1,
          periodUnit: FhirPeriodUnit.Week
        }
      }
    };
    expect(formatSig(dosage, "long", { locale: "th" }))
      .toBe("รับประทานครั้งละ 1 เม็ด สัปดาห์ละ 1 ถึง 2 ครั้ง.");
  });

  it("preserves Thai PRN source wording even when an exact coding is present", () => {
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      route: { coding: [{ system: SNOMED, code: "26643006", display: "Oral route" }] },
      asNeeded: true,
      asNeededFor: [{
        text: "ไข้สูง",
        coding: [{ system: SNOMED, code: "386661006", display: "Fever" }]
      }]
    };
    expect(formatSig(dosage, "long", { locale: "th" }))
      .toBe("รับประทานครั้งละ 1 เม็ด ใช้เมื่อไข้สูง.");
  });

  it("places intravitreal eye sites early like the other early-site routes", () => {
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 0.05, unit: "mL" } }],
      route: {
        coding: [{
          system: SNOMED,
          code: "418401004",
          display: "Intravitreal route (qualifier value)"
        }]
      },
      site: {
        text: "right eye",
        coding: [{ system: SNOMED, code: "1290032005", display: "Structure of right eye proper" }]
      }
    };
    expect(formatSig(dosage, "long", { locale: "th" }))
      .toBe("ฉีดตาขวา ครั้งละ 0.05 มิลลิลิตร.");
  });

  it("does not let a standalone instruction graph hide administration timing or duration", () => {
    const warning = parseSig("do not take with food").fhir;
    const withTimingCode: FhirDosage = {
      ...warning,
      timing: { code: { coding: [{ code: "BID" }], text: "BID" } }
    };
    expect(formatSig(withTimingCode, "long", { locale: "th" }))
      .toBe("ใช้ยา วันละ 2 ครั้ง. ห้ามรับประทานพร้อมอาหาร.");

    const withDuration: FhirDosage = {
      ...warning,
      timing: {
        repeat: {
          boundsDuration: {
            value: 5,
            unit: "days",
            system: "http://unitsofmeasure.org",
            code: "d"
          }
        }
      }
    };
    expect(formatSig(withDuration, "long", { locale: "th" }))
      .toBe("ใช้ยา เป็นเวลา 5 วัน. ห้ามรับประทานพร้อมอาหาร.");
  });

  it("maps Implant to exact SNOMED method and subcutaneous route codes", () => {
    const parsed = parseSig("ฝัง 1 implant ใต้ผิวหนัง", { locale: "th" });
    expect(parsed.fhir.method?.coding?.[0]).toMatchObject({ system: SNOMED, code: "827107003", display: "Implant" });
    expect(parsed.fhir.route?.coding?.[0]).toMatchObject({ system: SNOMED, code: "34206005", display: "Subcutaneous route" });
  });
});

// Preserved public-contract regressions in their subject suite.
{
const parseSig = reviewParseSig;


const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));


// Retained boundary and strict-type suite from test/pr14-round21-boundaries.spec.ts.
{

describe("round34 qualified Thai fractions", () => {
  it.each([
    ["≤๑ / ๒ เม็ด วันละครั้ง", "<="],
    ["≥๑ / ๒ เม็ด วันละครั้ง", ">="],
    [">=๑ / ๒ เม็ด วันละครั้ง", ">="],
    ["~๑ / ๒ เม็ด วันละครั้ง", "~"],
    ["≤๑/๒เม็ด วันละครั้ง", "<="],
  ] as const)("preserves the half tablet and qualifier in %s", (source, comparator) => {
    const parsed = parseSig(source);
    expect(parsed.input).toBe(source);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 0.5, unit: "tab", comparator });
    for (const wire of [parsed.fhir, parsed.fhirNext]) {
      const native = importCanonicalCourse(wire);
      expect(native.stages).toHaveLength(1);
      expect(native.stages[0].administrations).toHaveLength(1);
      expect(native.stages[0].administrations[0].amounts![0].quantity).toMatchObject({ value: 0.5, unit: "tab", comparator });
    }
    expect(getQuantityComparator(parsed.fhir[0].doseAndRate![0].doseQuantity)).toBe(comparator);
    expect(getQuantityComparator(parsed.fhirNext.step![0].component[0].doseAndRate![0].doseQuantity)).toBe(comparator);
  });
});

// END PRESERVED round39_boundaries
}


describe("round78 scoped additional-instruction translations", () => {
  it.each([
    { source: "If skin irritation occurs, do not apply the patch",
      en: "If skin irritation occurs, do not apply patch", th: "If skin irritation occurs ห้ามแปะแผ่นแปะ" },
    { source: "Do not apply the patch if skin irritation occurs",
      en: "Do not apply patch if skin irritation occurs", th: "ห้ามแปะแผ่นแปะ if skin irritation occurs" },
    { source: "หากมีอาการระคายเคือง ห้ามตัดแผ่นแปะ",
      en: "If irritation, do not cut patch", th: "หากมีอาการระคายเคือง ห้ามตัดแผ่นแปะ" }
  ])("keeps the complete condition and negation: $source", fixture => {
    const parsed = parsePublicSig(fixture.source, { locale: "th" });
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: 0 }));
    expect(graph.actions[0].polarity).toBe("negate");
    for (const instruction of [parsed.fhir[0].additionalInstruction![0], parsed.fhirNext.step![0].component[0].additionalInstruction![0],
      toFhirR5Dosages(persist(parsed.fhirNext))[0].additionalInstruction![0]]) {
      expect(instruction.text).toBe(fixture.source);
      expect(instruction.coding).toBeUndefined();
      for (const locale of ["en", "th"] as const)
        expect(getPrimitiveTranslation(instruction._text, locale)).toBe(fixture[locale]);
    }
    for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)])
      expect(importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.sourceText).toBe(fixture.source);
  });

  it("keeps a second warning independent from the first warning's condition", () => {
    const parsed = parsePublicSig("If skin irritation occurs, do not apply the patch; do not lie down immediately", { locale: "th" });
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.relations).toEqual([expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: 0 })]);
    for (const instructions of [parsed.fhir[0].additionalInstruction!, parsed.fhirNext.step![0].component[0].additionalInstruction!,
      toFhirR5Dosages(persist(parsed.fhirNext))[0].additionalInstruction!]) {
      expect(instructions).toHaveLength(2);
      expect(getPrimitiveTranslation(instructions[0]._text, "en")).toBe("If skin irritation occurs, do not apply patch");
      expect(getPrimitiveTranslation(instructions[0]._text, "th")).toBe("If skin irritation occurs ห้ามแปะแผ่นแปะ");
      expect(instructions[1].text).toBe("Do not lie down immediately");
      expect(getPrimitiveTranslation(instructions[1]._text, "en")).toBe("Do not lie down immediately");
      expect(getPrimitiveTranslation(instructions[1]._text, "th")).toBe("ห้ามนอนราบทันที");
    }
  });
});


describe("round78 saved action and cycle locale ownership", () => {
  const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));

  it.each([AdviceRelation.On, AdviceRelation.Before, undefined])("realizes the saved patch Time with its relation %s", relation => {
    const frame = parseInstructionActions("Apply patch in the morning")[0];
    const clocked = relation !== undefined;
    const sourceText = relation === AdviceRelation.On ? "Apply patch at 08:00" : relation === AdviceRelation.Before
      ? "Apply patch before 08:00" : "Apply patch in the morning";
    const graph: CanonicalInstructionGraph = { sourceText,
      sourceLocale: "en", actions: [{ ...frame, sourceText, span: { start: 0, end: sourceText.length }, relation: undefined, args: [{
        role: AdviceArgumentRole.Time, text: clocked ? "08:00" : "morning", normalized: clocked ? "08:00" : "MORN",
        ...(clocked ? { relation } : { i18n: { en: "the morning", th: "ตอนเช้า" } })
      }] }] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    const r6 = toDosageDetails([persist(row)]);
    for (const input of [[row], persist(r6), persist(toFhirR5Dosages(r6))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(relation === AdviceRelation.On ? "Apply patch at 08:00." : relation === AdviceRelation.Before
          ? "Apply patch before 08:00." : "Apply patch in the morning.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(relation === AdviceRelation.On ? "แปะ เวลา 08:00." : relation === AdviceRelation.Before
          ? "แปะก่อน08:00." : "แปะตอนเช้า.");
      expect(parseInstructionGraphExtension(toFhirR5Dosages(input)[0].extension)?.actions[0].args[0])
        .toMatchObject({ role: AdviceArgumentRole.Time, text: clocked ? "08:00" : "morning", relation });
    }
  });

  it.each([AdviceRelation.On, AdviceRelation.Before, undefined])("retains the typed patch object with saved Time relation %s", relation => {
    const frame = parseInstructionActions("Apply the patch in the morning")[0];
    const object = frame.args.find(argument => argument.role === AdviceArgumentRole.Object)!;
    // A definite determiner may survive in English; the genuine patch
    // identity and each authored relationship must survive in both languages.
    expect(object).toMatchObject({ normalized: "patch", coding: { code: "733005001" }, i18n: { th: "แผ่นแปะ" } });
    expect(object.i18n?.en).toMatch(/^(?:the )?patch$/);
    const clocked = relation !== undefined;
    const sourceText = relation === AdviceRelation.On ? "Apply the patch at 08:00" : relation === AdviceRelation.Before
      ? "Apply the patch before 08:00" : "Apply the patch in the morning";
    const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
      ...frame, sourceText, span: { start: 0, end: sourceText.length }, relation: undefined,
      args: [object, { role: AdviceArgumentRole.Time, text: clocked ? "08:00" : "morning",
        normalized: clocked ? "08:00" : "MORN",
        ...(clocked ? { relation } : { i18n: { en: "the morning", th: "ตอนเช้า" } }) }]
    }] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    const r6 = toDosageDetails([persist(row)]);
    for (const input of [[row], persist(r6), persist(toFhirR5Dosages(r6))]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(relation === AdviceRelation.On ? /^Apply (?:the )?patch at 08:00\.$/ : relation === AdviceRelation.Before
          ? /^Apply (?:the )?patch before 08:00\.$/ : /^Apply (?:the )?patch in the morning\.$/);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(relation === AdviceRelation.On ? "แปะแผ่นแปะ เวลา 08:00." : relation === AdviceRelation.Before
          ? "แปะแผ่นแปะก่อน08:00." : "แปะแผ่นแปะตอนเช้า.");
      const args = parseInstructionGraphExtension(toFhirR5Dosages(input)[0].extension)?.actions[0].args;
      expect(args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Object,
        normalized: "patch", coding: expect.objectContaining({ code: "733005001" }), i18n: object.i18n }));
      expect(args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time,
        text: clocked ? "08:00" : "morning", relation }));
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("matches an imported method to the configured primary action Coding", () => {
    const coding = { system: "urn:clinic:action", code: "coat-lightly", id: "authored-action",
      extension: [{ url: "urn:clinic:note", valueString: "retain" }] };
    const options: ParseOptions = { instructionActionMap: { "coat lightly": {
      code: "coat-lightly", display: "Coat lightly", semanticClass: "administration", coding,
      administrationMethod: { system: "urn:clinic:method", code: "coat" }, i18n: { en: "Coat lightly", th: "ทาบาง ๆ" }
    } } };
    const row: FhirDosage = { method: { coding: [coding] }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] };
    const r6 = toDosageDetails([persist(row)]);
    for (const input of [[row], persist(r6), persist(toFhirR5Dosages(r6))]) {
      expect(formatSig(input, "long", { ...options, locale: "en", realizationMode: "normalized" })).toBe("Coat lightly 1 g.");
      expect(formatSig(input, "long", { ...options, locale: "th", realizationMode: "normalized" })).toBe("ทาบาง ๆครั้งละ 1 g.");
      expect(toFhirR5Dosages(input)[0].method?.coding).toEqual([coding]);
    }
  });

  it.each([1, 2, undefined])("states the complete course count without an extra repetition: %s", count => {
    const course: FhirR6DosageInstruction = { repeatCycle: { value: 28, unit: "d", system: "http://unitsofmeasure.org", code: "d" },
      step: [{ component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, boundsDuration: { value: 7, unit: "d" } } } }] }] };
    if (count !== undefined) setCourseCycleCount(course, count);
    for (const input of [course, persist(toFhirR5Dosages(course))]) {
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (count === 1) {
        expect(th).toContain("ใช้แผนการใช้ยานี้รวม 1 รอบ (ระยะรอบการใช้ยา: 28 วัน).");
        expect(th).not.toContain("ทำซ้ำ");
        expect(th).not.toContain("ทุก 28 วัน");
      } else if (count === 2) {
        expect(th).toContain("จากนั้นเว้นยา 21 วัน แล้วทำซ้ำทุก 28 วัน รวม 2 รอบ (นับรวมรอบแรก).");
      } else {
        expect(th).toContain("จากนั้นเว้นยา 21 วัน แล้วทำซ้ำทุก 28 วัน.");
        expect(th).not.toMatch(/จำนวน\s*\d+\s*รอบ|รวม\s*\d+\s*รอบ/u);
      }
      expect(getCourseCycleCount(Array.isArray(input) ? toDosageDetails(input) : input)).toBe(count);
    }
  });
});

describe("independent graph locale annotations", () => {
  it.each([false, true])("retains metadata on a direct-dose locale value of %s", directDose => {
    const locale: FhirExtension = { id: "locale-profile", url: "predicateRealizerLocale", extension: [
      { url: "locale", valueCode: "th" },
      { id: "direct-dose-setting", url: "directDose", valueBoolean: directDose },
      { url: "routePhrase", id: "oral-phrase", extension: [
        { id: "oral-code", url: "route", valueCode: "PO" },
        { id: "oral-text", url: "text", valueString: "ทางปาก" },
      ] },
      { url: "urn:clinic:profile-note", valueString: "retain" },
    ] };
    const input: FhirExtension = { url: "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      extension: [{ url: "action", extension: [
        { url: "predicateLemma", valueString: "chew" },
        { url: "sourceText", valueString: "Chew 1 tablet" },
        { url: "force", valueCode: AdviceForce.Sequence },
        { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 13 }, locale,
      ] }]
    };
    const before = persist(input), graph = parseInstructionGraphExtension([input])!;
    expect(graph.actions[0].predicate.realizerConfig?.locales?.th.directDose).toBe(directDose);
    expect(graph.actions[0].predicate.realizerConfig?.locales?.th.routePhrases).toEqual({ PO: "ทางปาก" });
    const rebuilt = buildInstructionGraphExtension(graph)!;
    const action = rebuilt.extension!.find(item => item.url === "action")!;
    expect(action.extension!.filter(item => item.url === "predicateRealizerLocale")).toEqual([locale]);
    expect(input).toEqual(before);
  });
});
}


describe("review814 quantified patch wording across conditional orders", () => {
  it.each([
    { source: "If skin irritation occurs, do not apply more than 1 patch before 08:00",
      value: 1, comparator: ">" as const, relation: AdviceRelation.Before, condition: "If skin irritation occurs,",
      thai: "ถ้าskin irritation occurs ห้ามแปะ มากกว่า 1 แผ่นแปะก่อน08:00:00." },
    { source: "Do not apply more than 1 patch before 08:00 if skin irritation occurs",
      value: 1, comparator: ">" as const, relation: AdviceRelation.Before, condition: "if skin irritation occurs",
      thai: "ห้ามแปะ มากกว่า 1 แผ่นแปะก่อน08:00:00ถ้าskin irritation occurs." },
    { source: "If dizzy, do not apply 2 patches at 08:00",
      value: 2, comparator: undefined, relation: AdviceRelation.On, condition: "If dizzy,",
      thai: "ถ้าเวียนศีรษะห้ามแปะ 2 แผ่นแปะ เวลา 08:00:00." },
    { source: "Do not apply 2 patches at 08:00 if dizzy",
      value: 2, comparator: undefined, relation: AdviceRelation.On, condition: "if dizzy",
      thai: "ห้ามแปะ 2 แผ่นแปะ เวลา 08:00:00ถ้าเวียนศีรษะ." }
  ])("keeps the selected patch amount, clock and condition in $source", fixture => {
    const parsed = parsePublicSig(fixture.source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const inputBefore = JSON.stringify(input);
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      expect(graph.actions[0]).toMatchObject({ predicate: { lemma: "apply" }, polarity: "negate" });
      expect(graph.actions[0].args.some(argument => argument.role === AdviceArgumentRole.Object)).toBe(false);
      expect(graph.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Amount)?.quantity)
        .toEqual({ value: fixture.value, unit: "patch", ...(fixture.comparator ? { comparator: fixture.comparator } : {}) });
      expect(graph.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Time))
        .toMatchObject({ normalized: "08:00:00", relation: fixture.relation });
      expect(graph.relations).toEqual([expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: 0, text: fixture.condition })]);
      expect(graph.sourceText).toBe(fixture.source);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(fixture.source + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(fixture.thai);
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(fixture.source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});


describe("current coded patch Apply wording", () => {
  const edqm = "http://standardterms.edqm.eu";
  const currentViews = (row: FhirDosage): Array<CanonicalCourse | FhirDosage[] | FhirR6DosageInstruction> => {
    const native = importCanonicalCourse([row]);
    const projected = projectCanonicalCourse(native);
    return [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))];
  };

  it.each([
    { name: "code-only patch", quantity: { value: 1, system: edqm, code: "15036000" },
      english: "Apply 1 patch once daily.", thai: "แปะครั้งละ 1 แผ่นแปะ วันละครั้ง." },
    { name: "displayed patch", quantity: { value: 1, unit: "patch", system: edqm, code: "15036000" },
      english: "Apply 1 patch once daily.", thai: "แปะครั้งละ 1 แผ่นแปะ วันละครั้ง." },
    { name: "code-only volume", quantity: { value: 1, system: "http://unitsofmeasure.org", code: "mL" },
      english: "Apply 1 mL once daily.", thai: "ทาครั้งละ 1 มิลลิลิตร วันละครั้ง." }
  ])("uses the typed $name without changing its quantity or cadence", fixture => {
    const row: FhirDosage = { method: { text: "Apply" },
      doseAndRate: [{ doseQuantity: fixture.quantity }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    const original = structuredClone(row);
    for (const input of currentViews(row)) {
      const before = structuredClone(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(fixture.english);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(fixture.thai);
      const current = importCanonicalCourse(input).stages[0].administrations[0];
      expect(current.amounts?.[0].quantity).toEqual(fixture.quantity);
      expect(current.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].doseAndRate?.[0].doseQuantity).toEqual(fixture.quantity);
      expect(input).toEqual(before);
    }
    expect(row).toEqual(original);
  });

  it("retains current Reapply text ahead of a generic translated Apply coding", () => {
    const note = { url: "urn:clinic:method-note", valueString: "Retain the current wording" };
    const row: FhirDosage = {
      text: "Reapply sunscreen every 2 hours.",
      method: { text: "Reapply", coding: [{ system: SNOMED, code: "738991002", display: "Apply",
        _display: buildTranslationPrimitiveElement({ th: "ทา" })! }], extension: [note] },
      timing: { repeat: { frequency: 1, period: 2, periodUnit: FhirPeriodUnit.Hour } }
    };
    const before = structuredClone(row);
    for (const input of currentViews(row)) {
      const original = structuredClone(input);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ปัจจุบัน: ทาซ้ำทุก 2 ชั่วโมง; ข้อความเดิม: Reapply sunscreen every 2 hours.");
      const current = importCanonicalCourse(input).stages[0].administrations[0];
      expect(current.method).toMatchObject({ text: "Reapply" });
      expect(current.schedule?.recurrence).toMatchObject({ frequency: 1, period: 2, periodUnit: FhirPeriodUnit.Hour });
      const saved = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(saved.method).toEqual(row.method);
      expect(saved.text).toBe(row.text);
      expect(input).toEqual(original);
    }
    expect(row).toEqual(before);
  });

  it.each(["text", "display", "display with text", "configured"] as const)("preserves selected Thai Apply wording from %s", selected => {
    const translation = buildTranslationPrimitiveElement({ th: "ติด" })!;
    const method: NonNullable<FhirDosage["method"]> = selected === "display" || selected === "display with text"
      ? { ...(selected === "display with text" ? { text: "Apply" } : {}),
        coding: [{ system: SNOMED, code: "738991002", display: "Apply", _display: translation }] }
      : { text: "Apply", ...(selected === "text" ? { _text: translation } : {}) };
    const row: FhirDosage = { method, doseAndRate: [{ doseQuantity: { value: 1, system: edqm, code: "15036000" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    const options: ParseOptions = selected === "configured" ? { instructionActionMap: { apply: {
      code: "apply", display: "Apply", semanticClass: "administration", i18n: { th: "ติด" }
    } } } : {};
    const original = structuredClone(row);
    for (const input of currentViews(row)) {
      const before = structuredClone(input);
      expect(formatSig(input, "long", { ...options, locale: "th", realizationMode: "normalized" }))
        .toBe("ติดครั้งละ 1 แผ่นแปะ วันละครั้ง.");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].method).toEqual(method);
      expect(input).toEqual(before);
    }
    expect(row).toEqual(original);
  });
});


describe("weekday exclusion source and lexical ownership", () => {
  it.each([
    ["เว้นวันจันทร์", 1], ["เว้นวันจ.", 1], ["เว้นวันพุธ", 3], ["เว้นวันพฤ.", 4],
    ["ยกเว้นวันจันทร์", 1], ["except Mondays", 1],
    ["ยกเว้น วัน พ.", 3], ["เว้น วัน พุธ", 3], ["ยกเว้น วัน พฤ.", 4], ["เว้น วัน จ.", 1]
  ])("excludes the authored weekday: %s", async (tail, weekday) => {
    const api = await import("../src/index");
    const source = `รับประทานครั้งละ 1 เม็ด ทุกวัน เวลา 08:00 ${tail}`;
    const parsed = api.parseSig(source, { locale: "th" });
    const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 6 };
    for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(dosage);
      const due = api.nextDueDoses(dosage, query);
      const expected = [5, 6, 7, 8, 9, 10, 11]
        .filter(day => (day - 4) % 7 !== weekday)
        .map(day => `2026-01-${("0" + day).slice(-2)}T08:00:00.000Z`);
      expect(due.map(value => new Date(value).toISOString())).toEqual(expected);
      expect(api.calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 6, unit: "tab" });
      expect(api.importCanonicalCourse(dosage).instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });
  it.each([["ทุกวัน", 7], ["วันเว้นวัน", 4]])("preserves ordinary cadence: %s", async (cadence, total) => {
    const api = await import("../src/index");
    const parsed = api.parseSig(`รับประทานครั้งละ 1 เม็ด ${cadence} เวลา 08:00`, { locale: "th" });
    for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
      const days = total === 4 ? [5, 7, 9, 11] : [5, 6, 7, 8, 9, 10, 11];
      expect(api.nextDueDoses(dosage, { ...query, limit: total }).map(value => new Date(value).toISOString()))
        .toEqual(days.map(day => `2026-01-${("0" + day).slice(-2)}T08:00:00.000Z`));
      expect(api.calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(total);
    }
  });
});

describe("completed weekday exclusions before a following meal constituent", () => {
  it.each([
    [" กินพร้อมอาหาร", "C", "07:45:00"],
    [" พร้อมอาหาร", "C", "07:45:00"],
    ["\nกินพร้อมอาหาร", "C", "07:45:00"],
    [". กินพร้อมอาหาร", "C", "07:45:00"],
    [" กินหลังอาหาร", "PC", "09:15:00"],
    [" หลังอาหาร", "PC", "09:15:00"],
  ])("keeps both exclusions before %s", async (tail, event, clock) => {
    const api = await import("../src/index");
    const source = `กินยา 1 เม็ด ทุกวันยกเว้นวันจันทร์และวันพุธ${tail}`;
    const parsed = api.parseSig(source, { locale: "th" });
    const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC",
      eventClock: { C: "07:45", PC: "09:15" }, limit: 5 };
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(dosage), course = api.importCanonicalCourse(dosage);
      const member = course.stages[0].administrations[0];
      expect(member.excludedWeekdays).toEqual(["mon", "wed"]);
      expect(member.schedule?.recurrence?.anchors).toContain(event);
      expect(api.nextDueDoses(dosage, query)).toEqual([6, 8, 9, 10, 11]
        .map(day => `2026-01-${("0" + day).slice(-2)}T${clock}+00:00`));
      expect(api.calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 5, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });
});


describe("review89 followup fresh clinical wording", () => {
  const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const core = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
  const wireInputs = (wire: FhirR6DosageInstruction) => [wire, importCanonicalCourse(wire),
    persist(toFhirR5Dosages(wire)), persist(toDosageDetails(toFhirR5Dosages(wire)))];

  it.each([false, true])("retains an untranslated authored method beside the Thai dose (coded=%s)", coded => {
    const phrase = "Swallow whole with a full glass of water";
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core,
      route: { coding: [{ system: SNOMED, code: "26643006", display: "Oral route" }] },
      method: { text: phrase, ...(coded ? { coding: [{ system: SNOMED, code: "738995006", display: "Swallow" }] } : {}) }
    }] }] };
    const before = JSON.stringify(wire);
    for (const input of wireInputs(wire)) {
      const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(preview).toContain(phrase);
      expect(preview).toContain("1 เม็ด");
      expect(preview).toContain("วันละครั้ง");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].method?.text).toBe(phrase);
    }
    expect(JSON.stringify(wire)).toBe(before);
  });

  it.each([["Swallow", "กลืน"], ["Chew", "เคี้ยว"]])("keeps exact Thai action wording for %s", (text, translated) => {
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core,
      route: { coding: [{ system: SNOMED, code: "26643006" }] }, method: { text }
    }] }] };
    for (const input of wireInputs(wire)) {
      const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(preview).toContain(translated);
      expect(preview).toContain("1 เม็ด");
      expect(preview).not.toContain(text);
    }
  });

  it("keeps an explicit Thai translation for an otherwise opaque authored method", () => {
    const translated = "กลืนทั้งเม็ดพร้อมน้ำหนึ่งแก้ว";
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core,
      method: { text: "Swallow whole with a full glass of water",
        _text: buildTranslationPrimitiveElement({ th: translated }) }
    }] }] };
    for (const input of wireInputs(wire)) expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain(translated);
  });

  it.each([undefined, "Special method"])("uses the supplied Thai coding-label translation when method text is %s", text => {
    const translated = "วิธีเฉพาะ";
    const displayTranslation = buildTranslationPrimitiveElement({ th: translated });
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core,
      method: { ...(text ? { text } : {}), coding: [{ system: "urn:clinic:method", code: "special",
        display: "Special method", _display: displayTranslation }] }
    }] }] };
    const before = JSON.stringify(wire);
    for (const input of wireInputs(wire)) {
      const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(preview).toContain(translated);
      expect(preview).not.toContain("Special method");
      expect(preview).toContain("1 เม็ด");
      expect(preview).toContain("วันละครั้ง");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].method?.coding?.[0]._display)
        .toEqual(displayTranslation);
    }
    expect(JSON.stringify(wire)).toBe(before);
  });

  it("keeps a complete authored method phrase beside a translated generic coding label", () => {
    const phrase = "Swallow whole with a full glass of water";
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core,
      method: { text: phrase, coding: [{ system: "urn:clinic:method", code: "special",
        display: "Special method", _display: buildTranslationPrimitiveElement({ th: "วิธีเฉพาะ" }) }] }
    }] }] };
    const before = JSON.stringify(wire);
    for (const input of wireInputs(wire)) {
      const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(preview).toContain(phrase);
      expect(preview).not.toContain("วิธีเฉพาะ");
      expect(preview).toContain("1 เม็ด");
      expect(preview).toContain("วันละครั้ง");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].method?.text).toBe(phrase);
    }
    expect(JSON.stringify(wire)).toBe(before);
  });

  const triggerUrl = "urn:ezmedicationinput:StructureDefinition:medication-prn-trigger-phase";
  const migraine = { text: "migraine", coding: [{ system: SNOMED, code: "37796009", display: "Migraine" }],
    extension: [{ url: triggerUrl, valueCode: "onset" }] };
  const headache = { text: "headache", coding: [{ system: SNOMED, code: "25064002", display: "Headache" }] };
  it.each([false, true])("retains every PRN alternative while qualifying only its own onset (reversed=%s)", reverse => {
    const reasons = reverse ? [headache, migraine] : [migraine, headache];
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core, asNeeded: true, asNeededFor: reasons }] }] };
    for (const input of wireInputs(wire)) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(reverse ? "as needed for headache or at onset of migraine" : "at onset of migraine or as needed for headache");
      expect(th).toContain(reverse ? "ใช้เมื่อปวดศีรษะหรือเมื่อเริ่มมีอาการไมเกรน" : "เมื่อเริ่มมีอาการไมเกรนหรือใช้เมื่อปวดศีรษะ");
      const saved = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0].asNeededFor!;
      expect(saved.map(reason => ({ text: reason.text, coding: reason.coding })))
        .toEqual(reasons.map(({ text, coding }) => ({ text, coding })));
      const savedMigraine = saved.find(reason => reason.text === "migraine")!;
      const savedHeadache = saved.find(reason => reason.text === "headache")!;
      expect(savedMigraine.extension).toContainEqual({ url: triggerUrl, valueCode: "onset" });
      expect(savedHeadache.extension ?? []).not.toContainEqual({ url: triggerUrl, valueCode: "onset" });
    }
  });

  it("retains two independently onset-qualified PRN alternatives", () => {
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core, asNeeded: true,
      asNeededFor: [migraine, { ...headache, extension: [{ url: triggerUrl, valueCode: "onset" }] }]
    }] }] };
    for (const input of wireInputs(wire)) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("at onset of migraine or at onset of headache");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("เมื่อเริ่มมีอาการไมเกรนหรือเมื่อเริ่มปวดศีรษะ");
    }
  });

  it("keeps the existing single-onset and ordinary-alternative wording", () => {
    for (const [reasons, english, thai] of [
      [[migraine], "at onset of migraine", "เมื่อเริ่มมีอาการไมเกรน"],
      [[{ ...migraine, extension: undefined }, headache], "as needed for migraine or headache", "ใช้เมื่อมีอาการไมเกรนหรือปวดศีรษะ"]
    ] as const) {
      const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core, asNeeded: true, asNeededFor: [...reasons] }] }] };
      expect(formatSig(wire, "long", { locale: "en", realizationMode: "normalized" })).toContain(english);
      expect(formatSig(wire, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
    }
  });

  const techniqueLabels = ["IV push", "IV bolus", "IV drip", "ivp", "ivpb", "ivpbly", "IV infusion"];
  it.each(techniqueLabels.map(text => ({ text, coded: false }))
    .concat(techniqueLabels.map(text => ({ text, coded: true }))))("retains the authored route technique $text (coded=$coded)", ({ text, coded }) => {
    const wire: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 20, unit: "mg" } }],
      route: { text, ...(coded ? { coding: [{ system: SNOMED, code: "47625008", display: "Intravenous route" }] } : {}) },
      timing: core.timing
    }] }] };
    const before = JSON.stringify(wire);
    for (const input of wireInputs(wire)) for (const locale of ["en", "th"])
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const preview = formatSig(input, "long", { locale, realizationMode });
        expect(preview).toContain(text);
        expect(preview).toMatch(/20 (?:mg|มิลลิกรัม)/u);
        expect(preview).toContain(locale === "en" ? "Inject" : "ฉีด");
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].route?.text).toBe(text);
      }
    expect(JSON.stringify(wire)).toBe(before);
  });

  it.each(["iv push", "iv bolus", "iv drip", "ivp", "ivpb", "ivpbly"])("retains the existing parsed route technique %s", technique => {
    const parsed = parsePublicSig(`Inject 20 mg ${technique} once daily`);
    expect(parsed.fhir[0].route?.text).toBe(technique);
    for (const input of wireInputs(parsed.fhirNext)) for (const locale of ["en", "th"]) {
      const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(preview).toContain(technique);
      expect(preview).toMatch(/20 (?:mg|มิลลิกรัม)/u);
      expect(preview).toContain(locale === "en" ? "once daily" : "วันละครั้ง");
    }
  });

  it("keeps the typed infusion technique for an existing bare IV drip phrase", () => {
    const parsed = parsePublicSig("20 mg iv drip q12h");
    for (const input of wireInputs(parsed.fhirNext)) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ system: SNOMED, code: "47625008" }));
      expect(row.method?.coding).toContainEqual(expect.objectContaining({ system: SNOMED, code: "764794000" }));
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 20, unit: "mg" });
      expect(row.timing?.repeat).toMatchObject({ period: 12, periodUnit: FhirPeriodUnit.Hour });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Infuse");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ทางหลอดเลือดดำแบบหยด");
    }
  });

  it("retains an authored route qualifier with its explicit route identity", () => {
    const text = "slow intravenous infusion";
    const wire: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 20, unit: "mg" } }], timing: core.timing,
      route: { text, coding: [{ system: SNOMED, code: "47625008", display: "Intravenous route" }] }
    }] }] };
    for (const input of wireInputs(wire)) for (const locale of ["en", "th"])
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(text);
  });

  it.each(["IV", "intravenous"])("keeps the ordinary localization for unqualified %s", text => {
    const wire: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 20, unit: "mg" } }], route: { text }, timing: core.timing
    }] }] };
    for (const input of wireInputs(wire)) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Inject 20 mg intravenously once daily.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ฉีดครั้งละ 20 มิลลิกรัม เข้าหลอดเลือดดำ วันละครั้ง.");
    }
  });

  it.each([undefined, "en", "th"])("keeps the already-supported conditional warning in both standard row sets (locale=%s)", locale => {
    for (const source of ["Take 1 tablet daily. Avoid alcohol if dizzy.",
      "Take 1 tablet daily. If dizzy, avoid alcohol.", "Take 1 tablet daily. Avoid driving if dizzy."]) {
      const parsed = parsePublicSig(source, { locale });
      for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
        const projected = projectCanonicalCourse(importCanonicalCourse(input));
        for (const rows of [projected.fhir[0].additionalInstruction, projected.fhirNext.step![0].component[0].additionalInstruction]) {
          expect(rows?.length).toBeGreaterThan(0);
          for (const row of rows!) {
            const warning = row.text?.toLowerCase();
            expect(warning).toContain("if dizzy");
            if (!source.includes("driving"))
              expect(row.coding?.some(coding => coding.system === "http://snomed.info/sct" && coding.code === "419822006")).not.toBe(true);
            expect(warning).toMatch(source.includes("driving")
              ? /(?:avoid driving|(?:do not|don't) drive)/
              : /(?:avoid alcohol|(?:do not|don't) drink alcohol)/);
          }
        }
      }
    }
  });
});


describe("review65 route qualifier and Thai clock fidelity", () => {
  const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (wire: FhirR6DosageInstruction) => {
    const native = importCanonicalCourse(wire), projected = projectCanonicalCourse(native);
    return [wire, native, persist(projected.fhir), persist(projected.fhirNext)];
  };
  const core = { doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
  it.each([
    { text: "IM injection in the left deltoid", code: RouteCode["Intramuscular route"], en: "intramuscularly", th: "เข้ากล้ามเนื้อ" },
    { text: "SC injection in the abdomen", code: RouteCode["Subcutaneous route"], en: "subcutaneously", th: "ใต้ผิวหนัง" },
    { text: "intranasal spray", code: RouteCode["Nasal route"], en: "nasal route", th: "ทางจมูก" },
    { text: "ophthalmic left eye", code: RouteCode["Ophthalmic route"], en: "in the eye", th: "ตา" },
    { text: "Oral\tinhalation via nebulizer", code: RouteCode["Respiratory tract route (qualifier value)"], en: "via inhalation", th: "สูด" },
    { text: "Topical to nasal bridge", code: RouteCode["Topical route"], en: "topically", th: "บริเวณผิวหนัง" }
  ])("retains the only supplied qualified route wording: $text", ({ text, code, en, th }) => {
    for (const coded of [false, true]) {
      const route = { text, ...(coded ? { coding: [{ system: SNOMED, code }] } : {}),
        extension: [{ url: "urn:clinic:route-note", valueString: "Keep the supplied label" }] };
      const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core, route }] }] };
      const before = JSON.stringify(wire);
      for (const input of views(wire)) for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const english = formatSig(input, "long", { locale: "en", realizationMode });
        const thai = formatSig(input, "long", { locale: "th", realizationMode });
        expect(english).toContain(en); expect(thai).toContain(th);
        expect(english).toContain(text.replace(/\s+/gu, " "));
        expect(thai).toContain(text.replace(/\s+/gu, " "));
        expect(english).toContain("1 mL"); expect(thai).toContain("1 มิลลิลิตร");
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0].route).toEqual(route);
      }
      expect(JSON.stringify(wire)).toBe(before);
    }
  });

  it.each([
    { text: "Otic (right ear)", coded: false },
    { text: "Otic (right ear)", coded: true },
    { text: "via  otic (right ear)", coded: false }
  ])("keeps $text once and admits Thai otic grammar with a code (coded=$coded)", ({ text, coded }) => {
    const label = text.replace(/\s+/gu, " ");
    const route = { text, ...(coded ? { coding: [{ system: SNOMED, code: RouteCode["Otic route"] }] } : {}) };
    const wire: FhirR6DosageInstruction = { step: [{ component: [{
      ...core, route, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }]
    }] }] };
    for (const input of views(wire)) {
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const english = formatSig(input, "long", { realizationMode, locale: "en" });
        const thai = formatSig(input, "long", { realizationMode, locale: "th" });
        expect(english).toMatch(/^Instill 1 drop in the ear/u);
        expect(thai).toMatch(coded ? /^หยอด(?:ครั้งละ)? 1 หยด ที่หู/u : /^ใช้(?:ครั้งละ)? 1 หยด/u);
        expect(english.split(label)).toHaveLength(2);
        expect(thai.split(label)).toHaveLength(2);
        expect(thai).toContain("วันละครั้ง");
      }
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0].route).toEqual(route);
    }
  });

  it("keeps declared infusion route wording beside an authored catheter qualifier", () => {
    const text = "IV infusion through the left forearm catheter";
    const route = { text, coding: [{ system: SNOMED, code: RouteCode["Intravenous route"] }] };
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core, method: { text: "Infuse" }, route }] }] };
    const before = JSON.stringify(wire);
    for (const input of views(wire)) {
      expect(formatSig(input, "long", { locale: "en" })).toContain(text);
      const thai = formatSig(input, "long", { locale: "th" });
      expect(thai).toContain("ทางหลอดเลือดดำแบบหยด");
      expect(thai).toContain(text);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0].route).toEqual(route);
    }
    expect(JSON.stringify(wire)).toBe(before);
  });

  it.each([
    ["IM", "Inject 1 mL intramuscularly once daily.", "ฉีดครั้งละ 1 มิลลิลิตร เข้ากล้ามเนื้อ วันละครั้ง."],
    ["IV push", "Inject 1 mL via IV push once daily.", "ฉีดครั้งละ 1 มิลลิลิตร IV push วันละครั้ง."]
  ])("keeps the exact stock or technique route %s", (text, english, thai) => {
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core, route: { text } }] }] };
    for (const input of views(wire)) {
      expect(formatSig(input, "long", { locale: "en" })).toBe(english);
      expect(formatSig(input, "long", { locale: "th" })).toBe(thai);
    }
  });

  it.each([
    ["08:00:30", "08:00:30"], ["08:00:01", "08:00:01"], ["08:00:00.5", "08:00:00.5"],
    ["08:00:00", "08:00"], ["08:00:00.000", "08:00"]
  ])("retains meaningful Thai clock precision for %s", (clock, shown) => {
    const wire: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { timeOfDay: [clock, "20:15:45"] } }
    }] }] };
    const before = JSON.stringify(wire);
    for (const input of views(wire)) {
      expect(formatSig(input, "short", { locale: "th" })).toContain(`${shown},20:15:45`);
      expect(formatSig(input, "long", { locale: "th" })).toContain(`เวลา ${shown}, 20:15:45`);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0].timing?.repeat?.timeOfDay)
        .toEqual([clock, "20:15:45"]);
    }
    expect(JSON.stringify(wire)).toBe(before);
  });
});


describe("reviewd548 Thai quantity and route identity", () => {
  it.each(["กิน.๕ เม็ด", "รับประทาน.๕เม็ด", "กิน .๕ เม็ด", "ครั้งละ.๕เม็ด"])(
    "retains the half-tablet dose in %s", source => {
    const parsed = parsePublicSig(source + " วันละครั้ง", { locale: "th" });
    expect(parsed.input).toBe(source + " วันละครั้ง");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 0.5, unit: "tab" });
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("0.5 เม็ด");
    }
  });
  it("keeps the sentence boundary before independent Thai advice", () => {
    const source = "กิน 1 เม็ด. ห้ามขับรถ";
    const parsed = parsePublicSig(source, { locale: "th" });
    const parsedBefore = JSON.stringify(parsed);
    const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    for (const input of [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
        predicate: expect.objectContaining({ lemma: "drive" }), polarity: "negate",
        sourceText: "ห้ามขับรถ", span: { start: source.indexOf("ห้าม"), end: source.length }
      }));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("1 เม็ด. ห้ามขับรถ.");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("1 tablet orally. Do not drive.");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
  it.each(["unknown", "explicit", "legacy", "local"])("preserves the %s route system without inferring an unknown namespace", kind => {
    const annotation = { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] };
    const coding = { code: "26643006", ...(kind === "unknown" ? { _system: annotation }
      : kind === "explicit" ? { system: SNOMED } : kind === "local" ? { system: "urn:clinic:route" } : {}) };
    const row: FhirDosage = { route: { coding: [coding] }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
    const course = importCanonicalCourse(row);
    for (const input of [row, course, projectCanonicalCourse(course).fhirNext]) {
      const before = JSON.stringify(input);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].route?.coding).toEqual([coding]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(kind === "unknown" || kind === "local" ? "Use 1 tablet." : "Take 1 tablet orally.");
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("prefers an explicit route over legacy shorthand without rewriting either coding", () => {
    const route = { coding: [{ code: "26643006" }, { system: SNOMED, code: "47625008" }] };
    const row = { route, doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }] };
    expect(formatSig(row, "long", { locale: "en", realizationMode: "normalized" })).toBe("Inject 1 mL intravenously.");
    expect(projectCanonicalCourse(importCanonicalCourse(row)).fhir[0].route).toEqual(route);
  });
});


describe("Thai complete paired duration bridge", () => {
  it.each(["กับ", "และ"])("preserves a one-to-two-week course with %s", connector => {
    const source = `รับประทาน 1 เม็ด วันละ 2 ครั้ง เป็นเวลาระหว่าง 1 สัปดาห์ ${connector} 2 สัปดาห์`;
    const parsed = parsePublicSig(source, { locale: "th" });
    const original = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members: CanonicalCourse["stages"][number]["administrations"] = [];
      for (const stage of course.stages) members.push(...stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      const recurrence = member.schedule?.recurrence;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).not.toBe(true);
      expect(recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const range = recurrence?.courseLengthRange;
      expect([range?.low?.value, range?.low?.code ?? range?.low?.unit,
        range?.high?.value, range?.high?.code ?? range?.high?.unit]).toEqual([1, "wk", 2, "wk"]);
      expect(recurrence?.occurrenceDuration).toBeUndefined();
      expect(recurrence?.occurrenceDurationRange).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    const tokens = lexInput(source, { locale: "th" });
    expect(tokens.find(token => token.original === "ระหว่าง")?.canonical).toBe("between");
    const bridge = tokens.find(token => token.original === connector)!;
    expect(bridge.canonical).toBe("and");
    expect(source.slice(bridge.sourceStart, bridge.sourceEnd)).toBe(connector);
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps ordinary accompaniment as with outside a paired duration", () => {
    const source = "รับประทาน 1 เม็ด กับ อาหาร วันละ 2 ครั้ง";
    expect(lexInput(source, { locale: "th" }).find(token => token.original === "กับ")?.canonical).toBe("with");
    const parsed = parsePublicSig(source, { locale: "th" });
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(parsed.meta.canonical.course!.stages.some(stage =>
      stage.administrations.some(member => member.schedule?.recurrence?.courseLengthRange !== undefined))).toBe(false);
    expect(parsed.longText).toContain("พร้อมอาหาร");
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("leaves an incomplete paired duration unlicensed and source preserved", () => {
    const source = "รับประทาน 1 เม็ด วันละ 2 ครั้ง เป็นเวลาระหว่าง 1 สัปดาห์ กับ";
    const tokens = lexInput(source, { locale: "th" });
    expect(tokens.find(token => token.original === "ระหว่าง")?.canonical).not.toBe("between");
    expect(tokens.find(token => token.original === "กับ")?.canonical).toBe("with");
    const parsed = parsePublicSig(source, { locale: "th" });
    expect(parsed.meta.canonical.course!.stages.some(stage =>
      stage.administrations.some(member => member.schedule?.recurrence?.courseLengthRange?.high !== undefined))).toBe(false);
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("Thai selected action directive ownership", () => {
  // Exact saved owner witnesses and their original companions; no generated variants.
  it.each([
    { id: "A03-A-control", source: "เหน็บช่องคลอดครั้งละ 1 เม็ด วันละครั้งก่อนนอน หากมีประจำเดือนให้หยุดยา เริ่มเหน็บต่อหลังประจำเดือนหมด" },
    { id: "A03-B-short", source: "เหน็บยา 1 เม็ด ทางช่องคลอดก่อนนอนทุกวัน ถ้ามีประจำเดือนให้เว้นยา แล้วเหน็บต่อเมื่อประจำเดือนหมด" },
    { id: "A03-C-control", source: "ใช้ครั้งละ 1-2 มล. วันละ 2 ครั้ง เช้าและเย็น ห้ามสวนล้างช่องคลอด เขย่าขวดก่อนใช้ เทผลิตภัณฑ์ลงฝ่ามือ ผสมน้ำเล็กน้อยถูให้เกิดฟอง ทำความสะอาดบริเวณภายนอกจุดซ่อนเร้น จากนั้นล้างด้วยน้ำสะอาด" },
    { id: "missed-formal", source: "รับประทานครั้งละ 1 เม็ด วันละ 3 ครั้ง ก่อนอาหาร 30 นาที หากลืมรับประทานยา ห้ามรับประทานเพิ่มเป็นสองเท่า" },
    { id: "missed-en-control", source: "Take 1 tablet three times daily 30 minutes before meals. Do not double the dose if you forget to take a dose." },
    { id: "missed-short", source: "กินยา 1 เม็ด วันละ 3 ครั้ง หากลืมกินยาห้ามกินเพิ่มเป็นสองเท่า" },
    { id: "missed-known-control", source: "กินยา 1 เม็ด วันละ 3 ครั้ง หากลืมใช้ยา ห้ามเพิ่มขนาดยาเป็นสองเท่า" },
    { id: "patch-en-control", source: "Apply 1 patch to the chest every morning. Remove the patch at bedtime. Rotate the application site." },
    { id: "patch-peel", source: "แปะแผ่นยาที่หน้าอก 1 แผ่น ทุกเช้า ลอกแผ่นยาออกก่อนนอน สลับตำแหน่งที่แปะ" },
    { id: "patch-remove-control", source: "แปะยา 1 แผ่น บริเวณหน้าอก ทุกเช้า เอาแผ่นยาออกก่อนนอน" },
    { id: "patch-open-off", source: "แปะยา 1 แผ่น ทุกเช้า แกะแผ่นแปะออกก่อนนอน" },
    { id: "crush-coordinated", source: "กลืนยาทั้งแคปซูลครั้งละ 1 แคปซูล ทุกเช้า ห้ามแกะ บด หรือเคี้ยวยา" },
    { id: "crush-separate", source: "กลืนครั้งละ 1 แคปซูล ทุกเช้า ห้ามแกะแคปซูล ห้ามบด ห้ามเคี้ยว" },
    { id: "crush-known-control", source: "กลืนยา 1 แคปซูล ทุกเช้า ห้ามบดหรือเคี้ยว" },
    { id: "sublingual-en-control", source: "Place 1 tablet under the tongue as needed for chest pain. Repeat every 5 minutes if needed, up to 3 doses." },
    { id: "sublingual-repeat", source: "อมใต้ลิ้นครั้งละ 1 เม็ด เมื่อเจ็บหน้าอก ถ้ายังเจ็บให้อมซ้ำทุก 5 นาที ไม่เกิน 3 ครั้ง" },
    { id: "sublingual-short", source: "อมยาใต้ลิ้น 1 เม็ด เมื่อเจ็บหน้าอก" },
  ])("preserves the complete action and its clinical owner for $id", ({ id, source }) => {
    const parsed = parsePublicSig(source);
    const original = JSON.stringify(parsed);
    const inputs = [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))];
    for (const input of inputs) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members: CanonicalCourse["stages"][number]["administrations"] = [];
      for (const stage of course.stages) members.push(...stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], clause = member.syntax;
      const graph = clause?.instructionGraph, actions = graph?.actions ?? [];
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (id.startsWith("A03-")) {
        if (id === "A03-C-control") {
          expect(member.amounts?.[0].range).toMatchObject({ low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } });
          expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", anchors: ["MORN", "EVE"] });
          expect(actions.map(action => action.predicate.lemma)).toEqual(["douche", "shake", "pour", "mix", "rub", "clean", "rinse"]);
          expect(actions[0].polarity).toBe("negate");
          expect(en).toContain("Do not douche the vagina");
          expect(th).toContain("ห้ามสวนล้างช่องคลอด");
        } else {
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: RouteCode["Per vagina"] }));
          expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", anchors: ["HS"] });
          expect(actions.map(action => action.predicate.lemma)).toEqual(["stop", "resume-insertion"]);
          expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
          if (id === "A03-B-short") {
            expect(graph?.relations?.filter(relation => relation.kind === "if").map(relation => ({
              target: relation.toActionIndex, span: relation.span
            }))).toEqual([
              { target: 0, span: { start: 40, end: 55 } },
              { target: 1, span: { start: 40, end: 55 } }
            ]);
            expect(graph?.relations?.filter(relation => relation.kind === "when")).toEqual([
              expect.objectContaining({ toActionIndex: 1, span: { start: 77, end: 95 } })
            ]);
          } else expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "activity", conceptId: "menstruation-end", relation: "after" }));
          if (id === "A03-A-control") {
            expect(graph?.relations?.filter(relation => relation.kind === "if").map(relation => relation.toActionIndex)).toEqual([0]);
            expect(graph?.relations?.filter(relation => relation.kind === "then")).toEqual([
              expect.objectContaining({ fromActionIndex: 0, toActionIndex: 1, implicit: true, span: { start: 70, end: 71 } })
            ]);
            expect(member.phaseEnd).toBeUndefined();
            expect(en).toBe("Insert 1 tablet vaginally once daily at bedtime. If menstrual bleeding is present, stop; resume insertion after menstruation ends.");
            expect(th.match(/หลังประจำเดือนหมด/g)).toHaveLength(1);
          } else expect(en).toBe("Insert 1 tablet vaginally once daily at bedtime. If menstrual bleeding is present, stop, then resume insertion when menstruation ends.");
          expect(th.match(/เหน็บยาต่อ/g)).toHaveLength(1);
        }
      } else if (id.startsWith("missed-")) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
        expect(clause?.clinicalAdjuncts?.condition).toBeUndefined();
        expect(actions).toHaveLength(1);
        expect(actions[0]).toMatchObject({ predicate: { lemma: "double" }, polarity: "negate" });
        expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
        expect(graph?.relations?.find(relation => relation.kind === "if")?.condition)
          .toMatchObject({ conceptId: "missed-medication-dose" });
        if (id !== "missed-en-control") expect(en).toContain("If you miss a dose, do not double.");
        else for (const [locale, label] of [["en", en], ["th", th]] as const) {
          const own = parsePublicSig(label, { locale }).meta.canonical.course!;
          const rows: typeof own.stages[number]["administrations"] = [];
          for (const stage of own.stages) rows.push(...stage.administrations);
          expect(rows).toContainEqual(expect.objectContaining({
            amounts: [expect.objectContaining({ quantity: expect.objectContaining({ value: 1, unit: "tab" }) })],
            schedule: expect.objectContaining({ recurrence: expect.objectContaining({ frequency: 3, anchors: ["AC"], offset: 30 }) }),
            syntax: expect.objectContaining({ instructionGraph: expect.objectContaining({
              actions: [expect.objectContaining({ predicate: expect.objectContaining({ lemma: "double" }), polarity: "negate" })],
              relations: expect.arrayContaining([expect.objectContaining({ kind: "if", toActionIndex: 0,
                condition: expect.objectContaining({ conceptId: "missed-medication-dose", coding: expect.objectContaining({ code: "1269470004" }) }) })])
            }) })
          }));
        }
        if (id === "missed-formal" || id === "missed-en-control")
          expect(member.schedule?.recurrence).toMatchObject({ anchors: ["AC"], offset: 30 });
        expect(en).not.toMatch(/unless|then double/i);
        expect(th).toMatch(/ห้าม.*สองเท่า/);
      } else if (id.startsWith("patch-")) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "patch" });
        expect(member.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d", anchors: ["MORN"] });
        const removal = actions.find(action => action.predicate.lemma === "remove");
        expect(removal).toBeDefined();
        expect(removal?.polarity).not.toBe("negate");
        expect(removal?.args).toContainEqual(expect.objectContaining({ role: "time", text: id === "patch-en-control" ? "bedtime" : "นอน" }));
        expect(actions.some(action => action.predicate.lemma === "open")).toBe(false);
        expect(en).toMatch(/remove .+ (?:before sleep|at bedtime)/i);
        expect(th).toMatch(/เอา.+ออกก่อนนอน/);
      } else if (id.startsWith("crush-")) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "cap" });
        expect(member.method?.coding).toContainEqual(expect.objectContaining({ code: "738995006" }));
        expect(member.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d", anchors: ["MORN"] });
        for (const lemma of id === "crush-known-control" ? ["crush", "chew"] : ["open", "crush", "chew"]) {
          const governed = actions.filter(action => action.predicate.lemma === lemma);
          expect(governed).toHaveLength(1);
          expect(governed[0].polarity).toBe("negate");
          // A shared prohibition continues in the same sentence after the semicolon.
          if (lemma === "chew" && (id === "crush-coordinated" || id === "crush-known-control"))
            expect(en).toMatch(/\bDo not crush; do not chew\b/);
          else expect(en).toContain(`Do not ${lemma}`);
        }
        expect(th).toContain("ห้ามบด");
        expect(th).toContain("ห้ามเคี้ยว");
      } else {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        if (id !== "sublingual-en-control")
          expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: RouteCode["Sublingual route"] }));
        if (id === "sublingual-short") {
          expect(member.asNeeded).toBe(true);
          expect(en).toBe("Suck 1 tablet sublingually as needed for chest pain.");
          expect(th).toBe("อมครั้งละ 1 เม็ด ใต้ลิ้น ใช้เมื่อเจ็บหน้าอก.");
        } else {
          expect(member.schedule?.recurrence).toMatchObject({ countMax: 3, period: 5, periodUnit: "min" });
          if (id === "sublingual-en-control") {
            expect(member.asNeeded).toBe(true);
            expect(clause?.prn?.reason).toMatchObject({ coding: { code: "29857009" } });
            expect(clause?.prn?.reasons).toHaveLength(1);
            const repeatIndex = actions.findIndex(action => action.predicate.lemma === "repeat");
            expect(repeatIndex).toBeGreaterThanOrEqual(0);
            expect(graph?.relations ?? []).toContainEqual(expect.objectContaining({
              kind: "if", toActionIndex: repeatIndex, text: "if needed",
              condition: expect.objectContaining({ conceptId: "needed" })
            }));
            expect(en).toContain("as needed for chest pain");
            expect(en).toMatch(/(?:repeat.*if needed|if needed.*repeat)/i);
            expect(en).not.toContain("as needed for needed");
            expect(en.match(/every 5 minutes/g)).toHaveLength(1);
            expect(th).toContain("เจ็บหน้าอก");
            expect(th).toContain("ทำซ้ำถ้าจำเป็น");
            expect(th).not.toContain("every 5 minutes");
          }
          if (id === "sublingual-repeat") {
            expect(clause?.prn?.reason?.coding?.code).toBe("29857009");
            expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", condition: expect.objectContaining({ aspect: "persists" }) }));
            expect(en).toContain("as needed for chest pain");
            expect(en).toMatch(/if pain persists/i);
            expect(member.asNeeded).toBe(true);
            const repeatIndex = actions.findIndex(action => action.predicate.lemma === "repeat-suck");
            expect(repeatIndex).toBeGreaterThanOrEqual(0);
            expect(graph?.relations).toContainEqual(expect.objectContaining({
              kind: "if", toActionIndex: repeatIndex, condition: expect.objectContaining({ aspect: "persists" })
            }));
            expect(en.match(/every 5 minutes/g)).toHaveLength(1);
            expect(en).not.toMatch(/[ก-๛]/);
            expect(en).toContain("up to 3 doses");
            expect(th.match(/ทุก 5 นาที/g)).toHaveLength(1);
            expect(th).toContain("ไม่เกิน 3 ครั้ง");
            expect(th).toContain("ถ้ายังเจ็บให้อมซ้ำ");
            // A larger due query must still stop at the authored three-dose ceiling.
            const capFrom = "2026-10-21T01:00:00Z";
            const capQuery = { from: capFrom, orderedAt: capFrom, timeZone: "UTC",
              limit: 5, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
            expect(nextDueDoses(input, capQuery)).toEqual([
              "2026-10-21T01:00:00+00:00", "2026-10-21T01:05:00+00:00", "2026-10-21T01:10:00+00:00"
            ]);
            expect(calculateTotalUnits({ dosage: input, ...capQuery }).totalUnits).toBe(3);
          }
        }
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("selected procedural modifiers and incorporated targets", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [
    parsed.meta.canonical.course!,
    fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
    fresh(parsed.fhirNext)
  ];

  it.each([
    ["urgent", "กินครั้งละ 1 เม็ด เช้าและเย็นหลังอาหาร ถ้ามีผื่นหรือหายใจลำบากให้หยุดยาและรีบพบแพทย์"],
    ["plain", "กินครั้งละ 1 เม็ด เช้าและเย็นหลังอาหาร ถ้ามีผื่นหรือหายใจลำบากให้หยุดยาและพบแพทย์"],
    ["immediate", "กิน 1 เม็ด วันละครั้ง ถ้ามีผื่นให้หยุดยาและพบแพทย์ทันที"]
  ] as const)("keeps the %s consultation modifier inside the shared condition", (kind, source) => {
    const parsed = parsePublicSig(source, { locale: "th" });
    const original = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members: CanonicalCourse["stages"][number]["administrations"] = [];
      for (const stage of course.stages) members.push(...stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: kind === "immediate" ? 1 : 2, period: 1, periodUnit: "d" });
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["stop", "consult"]);
      expect(graph.actions[0].args).toEqual([]);
      expect(graph.relations?.filter(relation => relation.kind === "if").map(relation => relation.toActionIndex)).toEqual([0, 1]);
      expect(graph.relations?.some(relation => relation.kind === "then")).toBe(false);
      const modifier = graph.actions[1].args.find(argument => argument.conceptId === (kind === "urgent" ? "urgency" : "immediacy"));
      if (kind === "plain") expect(modifier).toBeUndefined();
      else {
        expect(modifier).toMatchObject({ role: kind === "urgent" ? AdviceArgumentRole.Manner : AdviceArgumentRole.Time,
          text: kind === "urgent" ? "รีบ" : "ทันที" });
        if (kind === "immediate") expect(modifier?.coding).toMatchObject({ system: SNOMED, code: "88694003" });
        expect(graph.actions[1].sourceText).toContain(kind === "urgent" ? "รีบพบแพทย์" : "พบแพทย์ทันที");
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("If rash");
      expect(en).toContain("consult a doctor");
      expect(en).not.toMatch(/และรีบ|ทันที/);
      if (kind !== "plain") {
        expect(en).toContain(kind === "urgent" ? "urgently" : "immediately");
        expect(th).toContain(kind === "urgent" ? "โดยด่วน" : "ทันที");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    ["using eye drops", "eye_drop_administration"],
    ["eye drops", "eye_drop_administration"],
    ["different eye drops", "different-eye-drop-administration"]
  ] as const)("keeps the registered complete Activity in before %s", (activity, conceptId) => {
    const source = "wait 5 minutes before " + activity;
    const parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      expect(graph.actions[0].predicate.lemma).toBe("wait");
      expect(graph.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 5, unit: "min" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Activity, relation: AdviceRelation.Before, conceptId, text: activity })
      ]));
      if (conceptId === "eye_drop_administration")
        expect(graph.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Activity)?.coding)
          .toMatchObject({ system: SNOMED, code: "225698005" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("eye drops");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain(conceptId === "eye_drop_administration" ? "ก่อนการหยอดตา" : "ก่อนการหยอดยาตาต่างชนิด");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["configured-target", "stock-target", "configured-bare"] as const)(
    "retains only the authored incorporated target for %s", kind => {
    const source = kind === "configured-bare" ? "close" : "close eyes";
    const options: ParseOptions | undefined = kind === "stock-target" ? undefined : {
      instructionActionMap: { close: {
        code: "configured-close", display: "Close", i18n: { th: "ปิด" }, semanticClass: "manipulate",
        aliases: ["close", "close eyes"], procedural: true, argumentParser: "bare-duration",
        argumentParserConfig: { implicitMatchedConcept: "eye" }, realizer: "duration"
      } }
    };
    const beforeOptions = JSON.stringify(options), parsed = parsePublicSig(source, options);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      expect(graph.actions[0].predicate.lemma).toBe(kind === "stock-target" ? "close" : "configured-close");
      if (kind === "configured-bare") expect(graph.actions[0].args).toEqual([]);
      else expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Site, conceptId: "eye", text: "eyes", span: { start: 6, end: 10 }
      }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(kind === "configured-bare" ? "Close." : "Close the eyes.");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(options)).toBe(beforeOptions);
  });
});


describe("Until boundaries and selected directive modifiers", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (parsed: ReturnType<typeof parsePublicSig>) => [
    parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
  ];
  const membersOf = (course: CanonicalCourse) => {
    const members: CanonicalCourse["stages"][number]["administrations"] = [];
    for (const stage of course.stages) members.push(...stage.administrations);
    return members;
  };

  it("retains a negated action's known Until result in both languages", () => {
    const source = "1 tab po daily; do not drive until dizziness resolves";
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), members = membersOf(course);
      const member = members.find(candidate => candidate.amounts?.length)!;
      const graph = member.syntax!.instructionGraph!, drive = graph.actions.find(action => action.predicate.lemma === "drive")!;
      expect.soft(drive.polarity).toBe("negate");
      expect.soft(drive.force).toBe(AdviceForce.Warning);
      const result = drive.args.find(argument => argument.role === AdviceArgumentRole.Result);
      expect.soft(result).toMatchObject({ relation: AdviceRelation.Until, text: "dizziness resolves" });
      expect.soft(result?.coding).toBeUndefined();
      expect.soft(result?.span && graph.sourceText.slice(result.span.start, result.span.end)).toBe("dizziness resolves");
      expect.soft(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect.soft(member.predicate).toBeUndefined();
      expect.soft(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Do not drive until dizziness resolves");
      expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ห้ามขับรถจนกว่าอาการเวียนศีรษะจะหาย");
      expect.soft(course.instruction).toBe(source);
      expect.soft(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    ["Take 1 tablet daily except Mondays; hold until Monday.", true],
    ["hold until Monday.", false]
  ] as const)("retains the local Until weekday without inventing recurrence: %s", (source, explicitExclusion) => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), members = membersOf(course);
      const member = members.find(candidate => candidate.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "hold"))!;
      const graph = member.syntax!.instructionGraph!, hold = graph.actions.find(action => action.predicate.lemma === "hold")!;
      expect.soft(hold.predicate.semanticClass).toBe("withhold-administration");
      const time = hold.args.find(argument => argument.role === AdviceArgumentRole.Time);
      expect.soft(time).toMatchObject({ text: "Monday", normalized: "mon", relation: AdviceRelation.Until });
      expect.soft(time?.span && graph.sourceText.slice(time.span.start, time.span.end)).toBe("Monday");
      expect.soft(member.excludedWeekdays).toEqual(explicitExclusion ? ["mon"] : undefined);
      expect.soft(member.predicate).toBeUndefined();
      if (explicitExclusion) {
        expect.soft(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect.soft(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      } else {
        expect.soft(member.amounts).toBeUndefined();
        expect.soft(member.schedule).toBeUndefined();
      }
      expect.soft(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Hold until Monday");
      expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/งดการให้ยา.*จน(?:กว่า|ถึง).*วันจันทร์/u);
      expect.soft(course.instruction).toBe(source);
      expect.soft(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    ["1 tab po daily; do not drive while dizzy", "while"],
    ["1 tab po daily; do not lie down for 30 minutes after taking", "for-after"]
  ] as const)("keeps the existing %s conditional and elapsed-time owners distinct", (source, kind) => {
    const parsed = parsePublicSig(source);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), members = membersOf(course);
      const member = members.find(candidate => candidate.amounts?.length)!;
      const graph = member.syntax!.instructionGraph!;
      const action = graph.actions.find(frame => frame.predicate.lemma === (kind === "while" ? "drive" : "lie-down"))!;
      expect(action.polarity).toBe("negate");
      expect(member.predicate).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      if (kind === "while") {
        expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "while", condition: expect.objectContaining({ text: "dizzy" }) }));
        expect(action.args.some(argument => argument.relation === AdviceRelation.Until)).toBe(false);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Do not drive while dizzy");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/ห้ามขับรถ.*ขณะที่.*เวียนศีรษะ/u);
      } else {
        expect(action.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Duration, relation: AdviceRelation.For, quantity: { value: 30, unit: "min" } }),
          expect.objectContaining({ role: AdviceArgumentRole.Activity, relation: AdviceRelation.After, conceptId: "medication-administration" })
        ]));
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/Do not lie down for 30 minutes after taking/);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/ห้ามนอนราบ.*30 นาที.*หลังการรับประทานยา/u);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    ["preposed", "do not immediately cover the area", true, true],
    ["postposed", "do not cover the area immediately", true, true],
    ["negative", "do not cover the area", true, false],
    ["positive", "immediately cover the area", false, true]
  ] as const)("keeps the %s Cover directive and its local modifier together", (_name, instruction, negative, selectedModifier) => {
    const source = "Apply a thin layer to the affected area daily; " + instruction;
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), members = membersOf(course);
      const member = members.find(candidate => candidate.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "cover"))!;
      const graph = member.syntax!.instructionGraph!, covers = graph.actions.filter(action => action.predicate.lemma === "cover");
      expect(covers).toHaveLength(1);
      const cover = covers[0];
      expect.soft(cover.polarity).toBe(negative ? "negate" : undefined);
      expect.soft(cover.force).toBe(negative ? AdviceForce.Warning : AdviceForce.Sequence);
      expect.soft(cover.sourceText).toBe(instruction);
      expect.soft(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect.soft(member.predicate).toBeUndefined();
      if (selectedModifier) {
        expect.soft(member.schedule?.recurrence?.anchors).toBeUndefined();
        const modifier = cover.args.find(argument => argument.conceptId === "immediacy");
        expect.soft(modifier).toMatchObject({ role: AdviceArgumentRole.Time, text: "immediately" });
        expect.soft(modifier?.span && graph.sourceText.slice(modifier.span.start, modifier.span.end)).toBe("immediately");
        expect.soft(cover.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site, conceptId: "area" }));
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en).toMatch(negative ? /Do not (?:immediately )?cover/ : /Cover/);
      expect.soft(th).toMatch(negative ? /ห้ามปิดคลุม/u : /ปิดคลุม/u);
      if (selectedModifier) {
        expect.soft(en).toMatch(negative
          ? /Do not (?:immediately cover the area|cover the area immediately)\.?$/
          : /Cover the area immediately\.?$/);
        expect.soft(th).toMatch(negative ? /ห้ามปิดคลุมบริเวณทันที\.?$/u : /ปิดคลุมบริเวณทันที\.?$/u);
      }
      expect.soft(course.instruction).toBe(source);
      expect.soft(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps a configured complete action ahead of decomposing its modifier", () => {
    const source = "Apply a thin layer to the affected area daily; do not immediately cover the area";
    const options: ParseOptions = { instructionActionMap: {
      "immediately cover": { code: "configured-cover", display: "Cover", semanticClass: "cover",
        aliases: ["immediately cover"], i18n: { th: "ปิดคลุม" }, procedural: true,
        argumentParser: "object-amount-material", realizer: "object-amount-material" }
    } };
    const optionsBefore = JSON.stringify(options), parsed = parsePublicSig(source, options);
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input), members = membersOf(course);
      const member = members.find(candidate => candidate.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "configured-cover"))!;
      const cover = member.syntax!.instructionGraph!.actions.find(action => action.predicate.lemma === "configured-cover")!;
      expect(cover.polarity).toBe("negate");
      expect(cover.args.some(argument => argument.conceptId === "immediacy")).toBe(false);
      expect(cover.sourceText).toBe("do not immediately cover the area");
      expect(course.instruction).toBe(source);
    }
    expect(JSON.stringify(options)).toBe(optionsBefore);
  });
});


// These are independently authored EN/TH sources from the same saved review family.
describe("Paired Until and modifier ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    ["cover-en-pre", "Apply a thin layer to the affected area daily; do not immediately cover the area"],
    ["cover-en-post", "Apply a thin layer to the affected area daily; do not cover the area immediately"],
    ["cover-th", "ทาบางๆ บริเวณที่มีอาการ วันละครั้ง ห้ามปิดคลุมบริเวณทันที"],
    ["drive-en", "1 tab po daily; do not drive until dizziness resolves"],
    ["drive-th", "กินครั้งละ 1 เม็ด วันละครั้ง ห้ามขับรถจนกว่าอาการเวียนศีรษะจะหาย"],
    ["hold-en", "hold until Monday."],
    ["hold-th", "งดยาจนถึงวันจันทร์"],
    ["cover-until-result", "Apply 1 g to the left knee at 08:00 for 3 days. Do not cover the area until the gel dries."],
    ["cover-until-result-th", "ทายา 1 กรัม ที่เข่าซ้าย เวลา 08:00 นาน 3 วัน ห้ามปิดคลุมบริเวณนั้นจนกว่าเจลจะแห้ง"],
    ["hold-th-take", "งดรับประทานยาจนถึงวันจันทร์"],
    ["hold-en-medication", "Hold the medication until Monday"],
  ] as const)("preserves typed meaning and both language directions: %s", (id, source) => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    const inputs = [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
    for (const input of inputs) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members: CanonicalCourse["stages"][number]["administrations"] = [];
      for (const stage of course.stages) members.push(...stage.administrations);
      const kind = id.startsWith("hold") ? "hold" : id.startsWith("drive") ? "drive" : "cover";
      const oralHold = id === "hold-th-take";
      const member = members.find(candidate => candidate.syntax?.instructionGraph?.actions.some(action =>
        oralHold ? action.predicate.lemma === "take" :
          kind === "hold" ? action.predicate.semanticClass === "withhold-administration" : action.predicate.lemma === kind));
      expect(member, id).toBeDefined();
      const graph = member!.syntax!.instructionGraph!;
      const action = graph.actions.find(candidate => oralHold ? candidate.predicate.lemma === "take" : kind === "hold"
        ? candidate.predicate.semanticClass === "withhold-administration" : candidate.predicate.lemma === kind)!;
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (kind !== "hold" || oralHold) {
        expect.soft(action.polarity).toBe("negate");
        expect.soft(action.force).toBe(AdviceForce.Warning);
      }
      if (kind === "hold") {
        const time = action.args.find(argument => argument.role === AdviceArgumentRole.Time);
        expect.soft(time).toMatchObject({ normalized: "mon", relation: AdviceRelation.Until });
        expect.soft(time?.span && graph.sourceText.slice(time.span.start, time.span.end)).toMatch(/Monday|วันจันทร์/u);
        expect.soft(member!.amounts).toBeUndefined();
        expect.soft(member!.schedule).toBeUndefined();
        expect.soft(member!.predicate).toBeUndefined();
        expect.soft(member!.excludedWeekdays).toBeUndefined();
        if (oralHold) {
          expect.soft(action.predicate.semanticClass).toBe("administration");
          expect.soft(action.predicate.codings).toContainEqual(expect.objectContaining({
            system: SNOMED, code: "419652001"
          }));
          expect.soft(en).toBe("Do not take by mouth until Monday.");
          expect.soft(th).toBe("งดรับประทานยาจนถึงวันจันทร์.");
        } else expect.soft(en).toMatch(/(?:Hold|Withhold administration).*until Monday/u);
        expect.soft(th).toMatch(/งด.*จน(?:กว่า|ถึง)วันจันทร์/u);
      } else if (kind === "drive") {
        const result = action.args.find(argument => argument.role === AdviceArgumentRole.Result);
        expect.soft(result).toMatchObject({ relation: AdviceRelation.Until,
          components: [expect.objectContaining({ role: "head", coding: expect.objectContaining({ system: SNOMED, code: "404640003" }) }),
            expect.objectContaining({ role: "qualifier", text: "resolved" })] });
        expect.soft(result?.coding).toBeUndefined();
        expect.soft(result?.span && graph.sourceText.slice(result.span.start, result.span.end)).toBe(result?.text);
        expect.soft(member!.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect.soft(member!.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect.soft(en).toContain("Do not drive until dizziness resolves");
        expect.soft(th).toContain("ห้ามขับรถจนกว่าอาการเวียนศีรษะจะหาย");
      } else if (id.startsWith("cover-until-result")) {
        const endpoint = id.endsWith("-th") ? "เจลจะแห้ง" : "the gel dries";
        const result = action.args.find(argument => argument.role === AdviceArgumentRole.Result);
        expect.soft(result).toMatchObject({ relation: AdviceRelation.Until, text: endpoint });
        expect.soft(result?.coding).toBeUndefined();
        expect.soft(result?.span && graph.sourceText.slice(result.span.start, result.span.end)).toBe(endpoint);
        expect.soft(en).toContain("until " + endpoint);
        expect.soft(th).toContain("จนกว่า" + endpoint);
        if (id.endsWith("-th")) {
          const site = action.args.find(argument => argument.role === AdviceArgumentRole.Site);
          expect.soft(site).toMatchObject({ conceptId: "area", text: "บริเวณนั้น",
            i18n: { en: "that area", th: "บริเวณนั้น" } });
          expect.soft(site?.span && graph.sourceText.slice(site.span.start, site.span.end)).toBe("บริเวณนั้น");
          expect.soft(en).toContain("Do not cover that area until เจลจะแห้ง");
        }
        expect.soft(member!.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
        expect.soft(member!.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      } else {
        expect.soft(action.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Site, conceptId: "area" }),
          expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "immediacy", coding: expect.objectContaining({ code: "88694003" }) })
        ]));
        const immediate = action.args.find(argument => argument.conceptId === "immediacy")!;
        expect.soft(immediate?.span && graph.sourceText.slice(immediate.span.start, immediate.span.end)).toMatch(/immediately|ทันที/u);
        expect.soft(member!.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect.soft(JSON.stringify(member!.schedule)).not.toContain("IMD");
        expect.soft(en).toMatch(/Do not (?:immediately cover the area|cover the area immediately)\.?$/u);
        expect.soft(th).toMatch(/ห้ามปิดคลุมบริเวณทันที\.?$/u);
      }
      expect.soft(course.instruction).toBe(source);
      expect.soft(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("Configured Until endpoint precedence", () => {
  it("keeps an uncoded configured complete endpoint ahead of symptom resolution", () => {
    const source = "1 tab po daily; do not drive until dizziness resolves";
    const parsed = parsePublicSig(source, { symptomMap: {
      "dizziness resolves": { text: "configured endpoint", i18n: { en: "the configured endpoint", th: "จุดสิ้นสุดที่กำหนด" } },
      dizziness: { coding: { system: "urn:test", code: "custom-dizziness" }, text: "custom dizziness" }
    } });
    const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      const result = course.stages[0].administrations[0].syntax!.instructionGraph!.actions
        .find(action => action.predicate.lemma === "drive")!.args.find(argument => argument.role === AdviceArgumentRole.Result)!;
      expect(result).toMatchObject({ text: "dizziness resolves", relation: AdviceRelation.Until });
      expect(result.coding).toBeUndefined();
      expect(result.components).toBeUndefined();
      expect(result).toMatchObject({ normalized: "configured endpoint",
        i18n: { en: "the configured endpoint", th: "จุดสิ้นสุดที่กำหนด" } });
      // Existing same-locale source wording is retained; the complete supplied
      // definition still wins over the coded symptom head and keeps its labels.
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Do not drive until dizziness resolves");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("จนกว่าจุดสิ้นสุดที่กำหนด");
      expect(course.instruction).toBe(source);
    }
  });
});


describe("Configured complete area nominal precedence", () => {
  it("retains the complete supplied site instead of composing a contained reference", () => {
    const source = "ทายา 1 กรัม ที่เข่าซ้าย เวลา 08:00 นาน 3 วัน ห้ามปิดคลุมบริเวณนั้นจนกว่าเจลจะแห้ง";
    const parsed = parsePublicSig(source, { instructionConceptMap: {
      "บริเวณนั้น": { code: "area", role: AdviceArgumentRole.Site, display: "the configured site",
        i18n: { en: "the configured site", th: "บริเวณที่กำหนด" } }
    } });
    const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const cover = course.stages[0].administrations[0].syntax!.instructionGraph!.actions
        .find(action => action.predicate.lemma === "cover")!;
      expect(cover.args.find(argument => argument.role === AdviceArgumentRole.Site)).toMatchObject({
        conceptId: "area", text: "บริเวณนั้น", i18n: { en: "the configured site", th: "บริเวณที่กำหนด" }
      });
      expect(cover.args.find(argument => argument.role === AdviceArgumentRole.Result))
        .toMatchObject({ text: "เจลจะแห้ง", relation: AdviceRelation.Until });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Do not cover the configured site until เจลจะแห้ง");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("Distal Site with selected postposed Immediate", () => {
  const fixtures = [
  {
    "name": "until-cover-thai",
    "source": "ทายา 1 กรัม ที่เข่าซ้าย เวลา 08:00 นาน 3 วัน ห้ามปิดคลุมบริเวณนั้นจนกว่าเจลจะแห้ง",
    "until": true,
    "bare": false
  },
  {
    "name": "until-cover-thai-postposed-bare",
    "source": "ทายา 1 กรัม ที่เข่าซ้าย เวลา 08:00 นาน 3 วัน ห้ามปิดคลุมบริเวณทันที",
    "until": false,
    "bare": true
  },
  {
    "name": "en-distal-postposed",
    "source": "Apply 1 g to the left knee at 08:00 for 3 days. Do not cover that area immediately.",
    "until": false,
    "bare": false
  },
  {
    "name": "en-distal-preposed",
    "source": "Apply 1 g to the left knee at 08:00 for 3 days. Do not immediately cover that area.",
    "until": false,
    "bare": false
  },
  {
    "name": "en-distal-until",
    "source": "Apply 1 g to the left knee at 08:00 for 3 days. Do not cover that area until the gel dries.",
    "until": true,
    "bare": false
  },
  {
    "name": "until-cover-thai-postposed",
    "source": "ทายา 1 กรัม ที่เข่าซ้าย เวลา 08:00 นาน 3 วัน ห้ามปิดคลุมบริเวณนั้นทันที",
    "until": false,
    "bare": false
  }
];
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 40 };
  it.each(fixtures)("retains the known nominal and modifier: $name", ({ source, until, bare }) => {
    const parsed = parsePublicSig(source), parsedBefore = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.reduce((all, stage) => all.concat(stage.administrations),
        [] as (typeof course.stages)[number]["administrations"]);
      const member = members[0], graph = member.syntax!.instructionGraph!;
      const cover = graph.actions.find(action => action.predicate.lemma === "cover")!;
      expect.soft(members).toHaveLength(1);
      expect.soft(cover.polarity).toBe("negate");
      const site = cover.args.find(argument => argument.role === AdviceArgumentRole.Site);
      expect.soft(site?.conceptId).toBe("area");
      if (!bare) expect.soft(site?.i18n).toMatchObject({ en: "that area", th: "บริเวณนั้น" });
      const siteText = source.startsWith("Apply") ? "that area" : bare ? "บริเวณ" : "บริเวณนั้น";
      expect.soft(site?.text).toBe(siteText);
      if (!bare) expect.soft(site?.span && graph.sourceText.slice(site.span.start, site.span.end)).toBe(siteText);
      const time = cover.args.find(argument => argument.role === AdviceArgumentRole.Time);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (until) {
        const endpoint = source.startsWith("Apply") ? "the gel dries" : "เจลจะแห้ง";
        expect.soft(time).toBeUndefined();
        expect.soft(cover.args.find(argument => argument.role === AdviceArgumentRole.Result))
          .toMatchObject({ text: endpoint, relation: AdviceRelation.Until });
        expect.soft(en).toContain("Do not cover that area until " + endpoint);
        expect.soft(th).toContain("ห้ามปิดคลุมบริเวณนั้นจนกว่า" + endpoint);
      } else {
        expect.soft(time).toMatchObject({ conceptId: "immediacy", coding: { code: "88694003" } });
        expect.soft(time?.span && graph.sourceText.slice(time.span.start, time.span.end))
          .toBe(source.startsWith("Apply") ? "immediately" : "ทันที");
        expect.soft(en).toMatch(bare ? /Do not cover the area immediately\.?$/u
          : /Do not (?:cover that area immediately|immediately cover that area)\.?$/u);
        expect.soft(th).toContain(bare ? "ห้ามปิดคลุมบริเวณทันที" : "ห้ามปิดคลุมบริเวณนั้นทันที");
      }
      expect.soft(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect.soft(member.target?.coding?.[0].code).toBe("82169009");
      expect.soft(member.route?.coding?.[0].code).toBe("6064005");
      expect.soft(member.schedule?.recurrence).toMatchObject({ courseLength: { value: 3 }, clocks: ["08:00:00"] });
      expect.soft(JSON.stringify(member.schedule)).not.toContain("IMD");
      expect.soft(nextDueDosesDetailed(input, query).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([5, 6, 7].map(day => ["2026-01-0" + day + "T08:00:00+00:00", 1]));
      expect.soft(calculateTotalUnits({ ...query, dosage: input, durationValue: 5, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "g" });
      const shortEn = formatSig(input, "short", { locale: "en", realizationMode: "normalized" });
      const articleForm = "1 g TOP to the left knee 08:00 x3d";
      // Thai Site translation may supply the registered noun or use the English definite article.
      if (source.startsWith("ทายา")) {
        expect.soft([articleForm, "1 g TOP to left knee 08:00 x3d"]).toContain(shortEn);
      } else {
        expect.soft(shortEn).toBe(articleForm);
      }
      expect.soft(formatSig(input, "short", { locale: "th", realizationMode: "normalized" }))
        .toBe("1 g TOP บริเวณเข่าซ้าย 08:00 x3d");
      expect.soft(course.instruction).toBe(source);
      expect.soft(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });

  it.each(fixtures.filter(fixture => ["en-distal-postposed", "until-cover-thai-postposed"].indexOf(fixture.name) >= 0))(
    "preserves a complete configured nominal before splitting Time: $name", ({ source }) => {
      const nominal = source.startsWith("Apply") ? "that area immediately" : "บริเวณนั้นทันที";
      const parsed = parsePublicSig(source, { instructionConceptMap: {
        [nominal]: { code: "area", role: AdviceArgumentRole.Site, display: "the configured site",
          i18n: { en: "the configured site", th: "บริเวณที่กำหนด" } }
      } });
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input);
        const cover = course.stages[0].administrations[0].syntax!.instructionGraph!.actions
          .find(action => action.predicate.lemma === "cover")!;
        expect(cover.args.find(argument => argument.role === AdviceArgumentRole.Site))
          .toMatchObject({ text: nominal, conceptId: "area", i18n: { en: "the configured site", th: "บริเวณที่กำหนด" } });
        expect(cover.args.some(argument => argument.conceptId === "immediacy")).toBe(false);
        expect(course.instruction).toBe(source);
      }
    });
});

describe("Complete Thai bedtime dose target under persistent conditions", () => {
  const fixtures = [
  {
    "id": "en-rash-first",
    "source": "Take 1 tablet in the morning and 2 tablets at bedtime for 2 days. If rash persists or swelling persists, hold the bedtime dose and call the clinic.",
    "keys": [
      "rash persists",
      "swelling persists"
    ]
  },
  {
    "id": "en-swelling-first",
    "source": "Take 1 tablet in the morning and 2 tablets at bedtime for 2 days. If swelling persists or rash persists, hold the bedtime dose and call the clinic.",
    "keys": [
      "swelling persists",
      "rash persists"
    ]
  },
  {
    "id": "th-rash-first",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน หากยังมีผื่นหรือยังมีอาการบวม ให้งดยาก่อนนอนและติดต่อคลินิก",
    "keys": [
      "ยังมีผื่น",
      "ยังมีอาการบวม"
    ]
  },
  {
    "id": "th-tha-control",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน ถ้ายังมีผื่นหรือยังมีอาการบวม ให้งดยาก่อนนอนและติดต่อคลินิก",
    "keys": [
      "ยังมีผื่น",
      "ยังมีอาการบวม"
    ]
  },
  {
    "id": "th-dose-object-control",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน หากยังมีผื่นหรือยังมีอาการบวม ให้งดยามื้อก่อนนอนและติดต่อคลินิก",
    "keys": [
      "ยังมีผื่น",
      "ยังมีอาการบวม"
    ]
  },
  {
    "id": "th-dose-object-no-call",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน หากยังมีผื่นหรือยังมีอาการบวม ให้งดยามื้อก่อนนอน",
    "keys": [
      "ยังมีผื่น",
      "ยังมีอาการบวม"
    ]
  },
  {
    "id": "th-dose-object-spaced-call",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน หากยังมีผื่นหรือยังมีอาการบวม ให้งดยามื้อก่อนนอน และติดต่อคลินิก",
    "keys": [
      "ยังมีผื่น",
      "ยังมีอาการบวม"
    ]
  },
  {
    "id": "th-dose-object-explicit-medication",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน หากยังมีผื่นหรือยังมีอาการบวม ให้งดยาเฉพาะมื้อก่อนนอนและติดต่อคลินิก",
    "keys": [
      "ยังมีผื่น",
      "ยังมีอาการบวม"
    ]
  },
  {
    "id": "th-swelling-first",
    "source": "รับประทาน 1 เม็ดตอนเช้าและ 2 เม็ดก่อนนอน นาน 2 วัน หากยังมีอาการบวมหรือยังมีผื่น ให้งดยาก่อนนอนและติดต่อคลินิก",
    "keys": [
      "ยังมีอาการบวม",
      "ยังมีผื่น"
    ]
  }
];
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const start = "2026-01-05T00:00:00Z";
  const expectedFindingWording = {
    "rash persists": { normalized: "Rash", code: "271807003", display: "Eruption of skin", th: "มีผื่น" },
    "ยังมีผื่น": { normalized: "Rash", code: "271807003", display: "Eruption of skin", th: "มีผื่น" },
    "swelling persists": { normalized: "Edema", code: "267038008", display: "Edema", th: "มีอาการบวม" },
    "ยังมีอาการบวม": { normalized: "Edema", code: "267038008", display: "Edema", th: "มีอาการบวม" }
  };
  const expectedState = (name: string, source: string) => {
    const start = source.indexOf(name);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(source.lastIndexOf(name)).toBe(start);
    const finding = expectedFindingWording[name as keyof typeof expectedFindingWording];
    const coding = { system: "http://snomed.info/sct", code: finding.code, display: finding.display };
    return {
      kind: "state", name, text: name, expected: true,
      wording: {
        role: AdviceArgumentRole.Condition, text: name, normalized: finding.normalized,
        coding, codings: [coding], i18n: { th: finding.th }, aspect: "persists",
        span: { start, end: start + name.length }
      }
    };
  };

  it.each(fixtures)("withholds only the complete bedtime target: $id", fixture => {
    const parsed = parsePublicSig(fixture.source);
    const parsedBefore = JSON.stringify(parsed);
    const inputs = [
      parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh(parsed.fhirNext)
    ];
    for (const input of inputs) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.reduce((all, stage) => all.concat(stage.administrations),
        [] as (typeof course.stages)[number]["administrations"]);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
      expect(members.map(member => {
        const length = member.schedule?.recurrence?.courseLength;
        return [length?.value, length?.code ?? length?.unit];
      })).toEqual([[2, "d"], [2, "d"]]);
      expect(members.map(member => member.route?.coding?.[0]?.code)).toEqual(["26643006", "26643006"]);
      expect(members[0].predicate).toBeUndefined();
      expect(members[1].predicate).toEqual({
        kind: "not",
        condition: {
          kind: "any",
          conditions: fixture.keys.map(name => expectedState(name, fixture.source))
        }
      });
      const graph = members[1].syntax!.instructionGraph!;
      expect(graph.actions.findIndex(action => ["hold", "withhold-administration"].indexOf(action.predicate.lemma) >= 0)).toBe(0);
      if (fixture.id.includes("dose-object")) {
        expect(graph.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Object))
          .toMatchObject({
            text: fixture.id === "th-dose-object-explicit-medication" ? "เฉพาะมื้อก่อนนอน" : "มื้อก่อนนอน"
          });
      }
      if (fixture.id === "th-dose-object-explicit-medication") {
        const object = graph.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Object)!;
        expect.soft(object).toMatchObject({
          text: "เฉพาะมื้อก่อนนอน", normalized: "เฉพาะมื้อก่อนนอน",
          i18n: { en: "only the bedtime dose", th: "เฉพาะมื้อก่อนนอน" }
        });
        expect.soft(object.conceptId).toBeUndefined();
        expect.soft(object.coding).toBeUndefined();
        expect.soft(object.codings ?? []).toEqual([]);
        expect.soft(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("withhold only the bedtime dose");
        expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("เฉพาะมื้อก่อนนอน");
      }
      const guards = (graph.relations ?? []).filter(relation => relation.kind === "if");
      expect(guards.map(relation => relation.toActionIndex))
        .toEqual(fixture.id === "th-dose-object-no-call" ? [0] : [0, 1]);
      for (const guard of guards) {
        expect(guard.condition).toMatchObject({
          operator: "any",
          operands: fixture.keys.map(text => ({ text, aspect: "persists" }))
        });
      }
      for (const [first, second, expectedUnits] of [[false, false, 6], [true, false, 2], [false, true, 2]] as const) {
        const measurements = { [fixture.keys[0]]: first, [fixture.keys[1]]: second };
        const options = {
          from: start, orderedAt: start, timeZone: "UTC", limit: 12,
          eventClock: { MORN: "08:00", HS: "22:00" },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, measurements)
        };
        const expected: (string | number)[][] = [];
        for (const date of ["2026-01-05", "2026-01-06"]) {
          expected.push([date + "T08:00:00", 1, "26643006"]);
          if (!first && !second) expected.push([date + "T22:00:00", 2, "26643006"]);
        }
        expect(nextDueDosesDetailed(input, options)
          .filter(event => event.time < "2026-01-08")
          .map(event => [
            event.time.slice(0, 19), event.administration.amounts?.[0]?.quantity?.value,
            event.administration.route?.coding?.[0]?.code
          ])).toEqual(expected);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: expectedUnits, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
});
