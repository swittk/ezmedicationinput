import { eventChart, isNegatedEventComplement, isNegatedEventListSeparator } from "./helpers/event-chart";
import { lexInput } from "../src/lexer/lex";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter } from "../src/advice-locale-adapter";
import { describe, expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";
import { formatSig, fromFhir, fromFhirDosage, parseSig as parsePublicSig, nextDueDoses, calculateTotalUnits, FhirPeriodUnit, toFhirR5Dosages } from "../src/index";
import {
  buildAdditionalInstructionFramesFromCoding,
  composedCodedAdviceActions,
  __test__ as adviceTest,
  findAdditionalInstructionDefinitionByCoding,
  matchComposedAdviceCodings,
  parseAdditionalInstructions,
  realizeAdviceFramesText,
  resolveCompoundAdviceNominalAt,
  resolveCompoundAdviceNominalEndingAt,
  resolveSelectedRelationAlternativeInstruction
} from "../src/advice";
import { getMedicationInstructionAction } from "../src/instruction-action-terminology";
import type { EventTiming } from "../src/types";
import { parseInstructionActions } from "../src/parser";
import { instructionGraphAdviceAssociation, realizeInstructionAction, realizeSelectedInstructionAction, realizeInstructionGraph } from "../src/instruction-graph";
import { importCanonicalCourse, projectCanonicalCourse } from "../src/index";
import {
  AdviceArgumentRole,
  AdviceForce,
  AdviceModality,
  AdvicePolarity,
  AdviceRelation,
  RouteCode,
  type AdviceFrame, type CanonicalSigClause, type CanonicalInstructionGraph, type FhirR6DosageInstruction, type ParseOptions, type MedicationInstructionActionInput
} from "../src/types";
import type { CanonicalCourse } from "../src/canonical/course";
import { administrationHasAmountFacts } from "../src/canonical/course";
import { buildInstructionGraphExtension, parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { conditionToR6 } from "../src/dosage-course";

const SNOMED_SYSTEM = "http://snomed.info/sct";

describe("additional instruction rule inventory", () => {
  it("normalizes blank advice coding systems to SNOMED", () => {
    const definition = adviceTest.createDefinitionFromSource({
      system: "   ",
      code: "123",
      display: "Test display",
      text: "Test advice",
      thai: "ทดสอบ"
    });

    expect(definition.coding?.system).toBe(SNOMED_SYSTEM);
  });

  it("codes avoid-sunlight advice from declarative rule data", () => {
    const instructions = parseAdditionalInstructions("avoid sunlight", { start: 0, end: 14 });
    expect(instructions).toEqual([
      {
        text: "Avoid sunlight or sun lamps",
        coding: {
          system: SNOMED_SYSTEM,
          code: "418521000",
          display: "Avoid exposure of skin to direct sunlight or sun lamps (qualifier value)",
          i18n: { th: "หลีกเลี่ยงแสงแดดหรือหลอดไฟแสงยูวี" }
        },
        frames: [
          expect.objectContaining({
            predicate: expect.objectContaining({ lemma: "avoid" }),
            args: expect.arrayContaining([
              expect.objectContaining({ conceptId: "sunlight" })
            ])
          })
        ]
      }
    ]);
  });

  it("codes negated substance advice through generic parser semantics", () => {
    const instructions = parseAdditionalInstructions("no alcohol", { start: 0, end: 10 });
    expect(instructions[0]?.text).toBe("Avoid alcoholic drinks");
    expect(instructions[0]?.coding?.code).toBe("419822006");
    expect(instructions[0]?.frames).toEqual([
      expect.objectContaining({
        polarity: AdvicePolarity.Negate,
        predicate: expect.objectContaining({ lemma: "drink" }),
        args: expect.arrayContaining([
          expect.objectContaining({ conceptId: "alcohol" })
        ])
      })
    ]);
  });

  it("codes drowsiness-only warnings from structured frames", () => {
    const instructions = parseAdditionalInstructions("may cause drowsiness", { start: 0, end: 20 });
    expect(instructions[0]?.text).toBe("May cause drowsiness");
    expect(instructions[0]?.coding?.code).toBe("418639000");

    const modalVariants = [
      "can cause drowsiness",
      "might cause drowsiness",
      "could cause drowsiness"
    ];
    for (const input of modalVariants) {
      const variant = parseAdditionalInstructions(input, { start: 0, end: input.length });
      expect(variant[0]?.coding?.code).toBe("418639000");
    }
  });

  it("codes elliptical modal drowsiness warnings without an explicit cause verb", () => {
    const modalVariants = ["may drowsy", "can drowsy", "might drowsy", "could drowsy"];

    for (const input of modalVariants) {
      const variant = parseAdditionalInstructions(input, { start: 0, end: input.length });
      expect(variant[0]?.text).toBe("May cause drowsiness");
      expect(variant[0]?.coding?.code).toBe("418639000");
    }
  });

  it("codes specific meal-state instructions instead of broader fallback concepts", () => {
    const afterFood = parseAdditionalInstructions("after food", { start: 0, end: 10 });
    expect(afterFood[0]?.coding?.code).toBe("225758001");

    const beforeFood = parseAdditionalInstructions("before food", { start: 0, end: 11 });
    expect(beforeFood[0]?.coding?.code).toBe("311500009");

    const explicitEmptyStomach = parseAdditionalInstructions(
      "on an empty stomach",
      { start: 0, end: 19 },
      { defaultPredicate: "drink" }
    );
    expect(explicitEmptyStomach[0]?.coding?.code).toBe("717154004");

    const implicitEmptyStomach = parseAdditionalInstructions(
      "empty stomach",
      { start: 0, end: 13 },
      { defaultPredicate: "drink" }
    );
    expect(implicitEmptyStomach[0]?.coding?.code).toBe("717154004");
  });

  it("codes exact SNOMED canned advice phrases through normalized-text matching", () => {
    const caution = parseAdditionalInstructions("use with caution", { start: 0, end: 16 });
    expect(caution[0]?.coding?.code).toBe("428579001");

    const printed = parseAdditionalInstructions(
      "follow the printed instructions you have been given with this medicine",
      { start: 0, end: 66 }
    );
    expect(printed[0]?.coding?.code).toBe("418849000");

    const noAlcoholByNegatedAdministration = parseAdditionalInstructions(
      "do not take with alcohol",
      { start: 0, end: 24 }
    );
    expect(noAlcoholByNegatedAdministration[0]?.coding?.code).not.toBe("419822006");

    const contractedAlcohol = parseAdditionalInstructions(
      "don't take with alcohol",
      { start: 0, end: 23 }
    );
    expect(contractedAlcohol[0]?.coding?.code).not.toBe("419822006");

    const mustNotAlcohol = parseAdditionalInstructions(
      "must not take with alcohol",
      { start: 0, end: 26 }
    );
    expect(mustNotAlcohol[0]?.coding?.code).not.toBe("419822006");

    const mustntAlcohol = parseAdditionalInstructions(
      "mustn't take with alcohol",
      { start: 0, end: 24 }
    );
    expect(mustntAlcohol[0]?.coding?.code).not.toBe("419822006");

    const genericNegatedMedication = parseAdditionalInstructions(
      "don't take with ibuprofen",
      { start: 0, end: 25 }
    );
    expect(genericNegatedMedication[0]?.coding?.code).toBeUndefined();
    expect(genericNegatedMedication[0]?.text).toBe("Do not take with ibuprofen");
    expect(genericNegatedMedication[0]?.frames[0]).toMatchObject({
      polarity: AdvicePolarity.Negate,
      predicate: { lemma: "take" },
      relation: AdviceRelation.With
    });

    const genericMustNotMedication = parseAdditionalInstructions(
      "must not take with warfarin",
      { start: 0, end: 27 }
    );
    expect(genericMustNotMedication[0]?.coding?.code).toBeUndefined();
    expect(genericMustNotMedication[0]?.text).toBe("Must not take with warfarin");
    expect(genericMustNotMedication[0]?.frames[0]).toMatchObject({
      modality: AdviceModality.Must,
      polarity: AdvicePolarity.Negate,
      predicate: { lemma: "take" },
      relation: AdviceRelation.With
    });

    const genericAffirmativeRelation = parseAdditionalInstructions(
      "with grapefruit juice",
      { start: 0, end: 21 },
      { defaultPredicate: "take" }
    );
    expect(genericAffirmativeRelation[0]?.coding?.code).toBeUndefined();
    expect(genericAffirmativeRelation[0]?.text).toBe("Take with grapefruit juice");
    expect(genericAffirmativeRelation[0]?.frames[0]).toMatchObject({
      predicate: { lemma: "take" },
      relation: AdviceRelation.With
    });

    const genericCautionRelation = parseAdditionalInstructions(
      "should take with grapefruit juice",
      { start: 0, end: 33 }
    );
    expect(genericCautionRelation[0]?.coding?.code).toBeUndefined();
    expect(genericCautionRelation[0]?.text).toBe("Should take with grapefruit juice");
    expect(genericCautionRelation[0]?.frames[0]).toMatchObject({
      force: AdviceForce.Caution,
      modality: AdviceModality.Should,
      predicate: { lemma: "take" },
      relation: AdviceRelation.With
    });

    const genericModalWarning = parseAdditionalInstructions(
      "might cause dizziness",
      { start: 0, end: 21 }
    );
    expect(genericModalWarning[0]?.coding?.code).toBeUndefined();
    expect(genericModalWarning[0]?.text).toBe("Might cause dizziness");
    expect(genericModalWarning[0]?.frames[0]).toMatchObject({
      force: AdviceForce.Warning,
      modality: AdviceModality.Might,
      predicate: { lemma: "cause" }
    });
  });

  it("matches compound FHIR additional-instruction text before sentence splitting", () => {
    const compounds = [
      [
        "418577003",
        "Take at regular intervals. Complete the prescribed course unless otherwise directed"
      ],
      [
        "418850000",
        "Contains aspirin and paracetamol. Do not take with any other paracetamol products"
      ],
      [
        "419111009",
        "Allow to dissolve under the tongue. Do not transfer from this container. Keep tightly closed. Discard eight weeks after opening"
      ],
      [
        "419437002",
        "Do not take more than 2 at any one time. Do not take more than 8 in 24 hours"
      ]
    ] as const;
    for (const [code, text] of compounds) {
      const compound = parseAdditionalInstructions(text, { start: 0, end: text.length });
      expect(compound, code).toHaveLength(1);
      expect(compound[0]?.coding?.code, code).toBe(code);
      expect(compound[0]?.text, code).toBe(text);

      const partial = text.split(".")[0];
      const firstSentenceOnly = parseAdditionalInstructions(partial, { start: 0, end: partial.length });
      expect(firstSentenceOnly[0]?.coding?.code, `partial ${code}`).not.toBe(code);
    }
  });

  it("realizes leave-on duration without relation-word leakage", () => {
    const parsed = parseSig("leave on for 20 minutes");
    expect(parsed.longText).toContain("Leave on for 20 minutes.");
    expect(parsed.meta.canonical.clauses[0]?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "leave" },
      relation: AdviceRelation.For,
      args: [expect.objectContaining({
        role: AdviceArgumentRole.Duration,
        quantity: { value: 20, unit: "min" }
      })]
    });
  });

  it("codes common clinic instructions for topical and oral products", () => {
    const sparingly = parseAdditionalInstructions("apply sparingly", { start: 0, end: 15 });
    expect(sparingly[0]?.coding?.code).toBe("420883007");

    const liberally = parseAdditionalInstructions("use liberally", { start: 0, end: 13 });
    expect(liberally[0]?.coding?.code).toBe("419125005");

    const liberalAmount = parseAdditionalInstructions("apply a liberal amount", { start: 0, end: 22 });
    expect(liberalAmount[0]?.coding?.code).toBe("419125005");

    const thinly = parseAdditionalInstructions("apply thin layer", { start: 0, end: 16 });
    expect(thinly[0]?.coding).toMatchObject({
      system: SNOMED_SYSTEM,
      code: "420162004"
    });

    const gently = parseAdditionalInstructions("apply gently", { start: 0, end: 13 });
    expect(gently[0]?.coding).toMatchObject({
      system: SNOMED_SYSTEM,
      code: "418449005"
    });

    const thickly = parseAdditionalInstructions("apply thick layer", { start: 0, end: 17 });
    expect(thickly[0]?.coding).toMatchObject({
      system: SNOMED_SYSTEM,
      code: "246703001"
    });

    const dissolve = parseAdditionalInstructions("dissolve under the tongue", { start: 0, end: 25 });
    expect(dissolve[0]?.coding?.code).toBe("419529008");

    const swish = parseAdditionalInstructions("swish and swallow", { start: 0, end: 17 });
    expect(swish[0]?.coding?.code).toBe("421298005");

    const slowly = parseAdditionalInstructions("drink slowly", { start: 0, end: 12 });
    expect(slowly[0]?.coding?.code).toBe("419443000");
  });

  it("rebuilds template frames from coded advice definitions", () => {
    const definition = findAdditionalInstructionDefinitionByCoding(SNOMED_SYSTEM, "418693002");
    expect(definition).toMatchObject({
      text: "Swallow whole; do not chew",
      coding: {
        system: SNOMED_SYSTEM,
        code: "418693002"
      },
      i18n: { th: "กลืนทั้งเม็ด; ห้ามเคี้ยว" }
    });

    const frames = buildAdditionalInstructionFramesFromCoding(
      SNOMED_SYSTEM,
      "418693002",
      "do not crush or chew",
      { start: 0, end: 20 }
    );
    expect(frames).toEqual([
      expect.objectContaining({
        polarity: AdvicePolarity.Affirm,
        predicate: expect.objectContaining({ lemma: "swallow", semanticClass: "ingest" }),
        args: expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Manner, conceptId: "whole" })
        ])
      }),
      expect.objectContaining({
        polarity: AdvicePolarity.Negate,
        predicate: expect.objectContaining({ lemma: "chew" })
      })
    ]);
  });

  it("keeps imported whole-swallow code facts separate from its authored advice text", () => {
    const reconstructed = fromFhirDosage({
      text: "Swallow whole; do not crush or chew",
      additionalInstruction: [{
        text: "Swallow whole; do not crush or chew",
        coding: [{ system: SNOMED_SYSTEM, code: "418693002" }]
      }]
    });
    expect(reconstructed.meta.canonical.clauses[0]?.additionalInstructions?.[0]?.text)
      .toBe("Swallow whole; do not crush or chew");
    const frames = reconstructed.meta.canonical.clauses[0]?.additionalInstructions?.[0]?.frames ?? [];
    expect(frames.map(frame => [frame.predicate.lemma, frame.polarity])).toEqual([
      ["swallow", AdvicePolarity.Affirm],
      ["chew", AdvicePolarity.Negate]
    ]);
    expect(frames[0]?.args).toContainEqual(
      expect.objectContaining({ role: AdviceArgumentRole.Manner, conceptId: "whole" })
    );
  });

  it("does not over-code swallow-whole advice from a single prohibition", () => {
    const instructions = parseAdditionalInstructions("do not crush", { start: 0, end: 12 });
    expect(instructions[0]?.coding?.code).not.toBe("418693002");
    expect(instructions[0]?.frames).toEqual([
      expect.objectContaining({
        polarity: AdvicePolarity.Negate,
        predicate: expect.objectContaining({ lemma: "crush" })
      })
    ]);
  });

  it("keeps decimal durations intact when splitting instruction sentences", () => {
    const instructions = parseAdditionalInstructions(
      "leave on for 0.5 hours. rinse",
      { start: 0, end: 29 }
    );
    expect(instructions).toHaveLength(2);
    expect(instructions[0]?.frames?.[0]?.args).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: AdviceArgumentRole.Duration,
          text: "0.5 hours"
        })
      ])
    );
  });

  it("renders coded advice in Thai when localized", () => {
    const drowsy = parseSig("1 tab po daily; may cause drowsiness", { locale: "th" });
    expect(drowsy.longText).toContain("อาจทำให้ง่วงซึม");

    const sparingly = parseSig("apply sparingly", { locale: "th" });
    expect(sparingly.longText).toContain("ทาเพียงเล็กน้อย");

    const thinly = parseSig("apply thinly", { locale: "th" });
    expect(thinly.longText).toContain("ทาบางๆ");

    const gently = parseSig("apply gently", { locale: "th" });
    expect(gently.longText).toContain("ทาเบาๆ");

    const thickly = parseSig("apply thickly", { locale: "th" });
    expect(thickly.longText).toContain("ทาหนาๆ");
  })

  it("parses terminology-declared Thai administration style suffixes as integrated modifiers", () => {
    const cases = [
      ["ทาบางๆ บริเวณรอยโรค วันละ 2 ครั้ง", "ทาบางๆ บริเวณรอยโรค วันละ 2 ครั้ง."],
      ["ทาเบาๆ บริเวณรอยโรค วันละ 2 ครั้ง", "ทาเบาๆ บริเวณรอยโรค วันละ 2 ครั้ง."],
      ["ทาหนาๆ บริเวณรอยโรค วันละ 2 ครั้ง", "ทาหนาๆ บริเวณรอยโรค วันละ 2 ครั้ง."],
      ["ทาเพียงเล็กน้อยบริเวณรอยโรค วันละ 2 ครั้ง", "ทาเพียงเล็กน้อย บริเวณรอยโรค วันละ 2 ครั้ง."],
      ["ทาอย่างทั่วถึงบริเวณรอยโรค วันละ 2 ครั้ง", "ทาอย่างทั่วถึง บริเวณรอยโรค วันละ 2 ครั้ง."]
    ] as const;
    for (const [source, expected] of cases) {
      const parsed = parseSig(source, { locale: "th" });
      expect(parsed.longText).toBe(expected);
      expect(parsed.meta.leftoverText).toBeUndefined();
    }
  });;

  it("keeps a complete registered administration style ahead of a coarse object", () => {
    const source = "Apply clinic gently to lesion twice daily";
    const parsed = parsePublicSig(source, { instructionConceptMap: {
      "clinic gently": { code: "clinic-style", role: AdviceArgumentRole.Manner,
        display: "clinic gently", i18n: { th: "ตามวิธีคลินิก" } }
    } });
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.site?.coding?.[0].code).toBe("95324001");
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Apply the medication twice daily to the lesion. Apply clinic gently.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ทาบริเวณรอยโรค วันละ 2 ครั้ง. ทาตามวิธีคลินิก.");
      expect(course.stages[0].administrations[0].syntax?.additionalInstructions?.some(instruction =>
        instruction.coding?.code === "clinic-style")).toBe(true);
    }
    expect(parsed.meta.canonical.clauses[0].additionalInstructions?.some(instruction =>
      instruction.frames?.some(frame => frame.args.some(argument =>
        argument.role === AdviceArgumentRole.Manner && argument.conceptId === "clinic-style")))).toBe(true);
    expect(parsed.input).toBe(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("localizes advice relations in both positive and negated Thai realization", () => {
    const base = {
      force: AdviceForce.Warning,
      predicate: { lemma: "ใช้" },
      relation: AdviceRelation.Before,
      args: [{ role: AdviceArgumentRole.Object, text: "food", i18n: { th: "อาหาร" } }],
      span: { start: 0, end: 1 },
      sourceText: "x",
      sequenceIndex: 0
    };

    expect(realizeAdviceFramesText([base], "th")).toBe("ใช้ ก่อน อาหาร");
    expect(realizeAdviceFramesText([base], "en")).toBe("ใช้ before food");
    expect(realizeAdviceFramesText([{ ...base, polarity: AdvicePolarity.Negate }], "th"))
      .toBe("ห้ามใช้ ก่อน อาหาร");
    expect(realizeAdviceFramesText([{ ...base, polarity: AdvicePolarity.Negate }], "en"))
      .toBe("Do not ใช้ before food");

    // This selected Activity owns its relation without a frame-level summary.
    const source = "ห้ามกลืนโดยไม่บดและเคี้ยว";
    const selected: AdviceFrame = {
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "swallow" },
      args: [{ role: AdviceArgumentRole.Activity, relation: AdviceRelation.Without,
        text: "บดและเคี้ยว", span: { start: 14, end: 25 } }],
      span: { start: 0, end: 25 }, sourceText: source, sequenceIndex: 0
    };
    expect(realizeAdviceFramesText([selected], "en")).toBe("Do not swallow without บดและเคี้ยว");
    expect(realizeAdviceFramesText([selected], "th")).toMatch(/ห้ามกลืน\s*โดยไม่\s*บดและเคี้ยว/u);
    expect(realizeSelectedInstructionAction(selected, "en")).toBe("Do not swallow without บดและเคี้ยว");
    expect(realizeSelectedInstructionAction(selected, "th")).toBe("ห้ามกลืนโดยไม่บดและเคี้ยว");
    const graph: CanonicalInstructionGraph = { actions: [selected], sourceText: source, sourceLocale: "th" };
    const row = { text: source, extension: [buildInstructionGraphExtension(graph)!] };
    for (const input of [importCanonicalCourse([row]), JSON.parse(JSON.stringify([row])),
      JSON.parse(JSON.stringify({ renderedInstruction: source, step: [{ component: [row] }] }))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? [])).toHaveLength(1);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Do not swallow without บดและเคี้ยว");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/ห้ามกลืน\s*โดยไม่\s*บดและเคี้ยว/u);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("uses locale-specific conjunctions when realizing multiple advice arguments", () => {
    const frame = {
      force: AdviceForce.Warning,
      predicate: { lemma: "avoid" },
      args: [
        { role: AdviceArgumentRole.Object, text: "eyes", i18n: { th: "ตา" } },
        { role: AdviceArgumentRole.Object, text: "mouth", i18n: { th: "ปาก" } }
      ],
      span: { start: 0, end: 1 },
      sourceText: "x",
      sequenceIndex: 0
    };
    expect(realizeAdviceFramesText([frame], "en")).toBe("Avoid eyes and mouth");
    expect(realizeAdviceFramesText([frame], "th")).toBe("หลีกเลี่ยงตา และ ปาก");

    frame.args.push({ role: AdviceArgumentRole.Object, text: "skin", i18n: { th: "ผิวหนัง" } });
    expect(realizeAdviceFramesText([frame], "en")).toBe("Avoid eyes, mouth and skin");
    expect(realizeAdviceFramesText([frame], "th")).toBe("หลีกเลี่ยงตา, ปาก และ ผิวหนัง");
  });

});


describe("alcohol advice action and polarity proof", () => {
  it.each([
    { source: "Avoid alcohol", lemma: "avoid", negative: false, avoidance: true },
    { source: "No alcohol", lemma: "drink", negative: true, avoidance: true },
    { source: "Do not drink alcohol", lemma: "drink", negative: true, avoidance: true },
    { source: "Do not take with alcohol", lemma: "take", negative: true, avoidance: false },
    { source: "Drink alcohol", lemma: "drink", negative: false, avoidance: false },
    { source: "Take with alcohol", lemma: "take", negative: false, avoidance: false }
  ])("requires actual avoidance meaning for $source", ({ source, lemma, negative, avoidance }) => {
    const rows = parseAdditionalInstructions(source, { start: 0, end: source.length });
    const frames = rows.flatMap(row => row.frames);
    expect(frames).toHaveLength(1);
    expect(frames[0].predicate.lemma).toBe(lemma);
    expect(frames[0].polarity ?? AdvicePolarity.Affirm)
      .toBe(negative ? AdvicePolarity.Negate : AdvicePolarity.Affirm);
    expect(frames[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Substance, conceptId: "alcohol" })
    ]));
    expect(rows.some(row => row.coding?.code === "419822006")).toBe(avoidance);
    expect(matchComposedAdviceCodings(frames).some(definition => definition.coding?.code === "419822006"))
      .toBe(avoidance);
  });

  it.each([
    { ending: "avoid alcohol", lemma: "avoid", compound: true },
    { ending: "take with alcohol", lemma: "take", compound: false },
    { ending: "mix with alcohol", lemma: "mix", compound: false }
  ])("requires an Avoid owner in the drowsiness compound: $ending", ({ ending, lemma, compound }) => {
    const source = `May cause drowsiness; do not drive if affected; ${ending}`;
    const frames = parseAdditionalInstructions(source, { start: 0, end: source.length }).flatMap(row => row.frames);
    expect(frames.map(frame => frame.predicate.lemma)).toEqual(["cause", "drive", lemma]);
    expect(frames[0]).toMatchObject({ modality: AdviceModality.May, args: [
      expect.objectContaining({ conceptId: "drowsiness" })
    ] });
    expect(frames[1]).toMatchObject({ polarity: AdvicePolarity.Negate, relation: AdviceRelation.If,
      args: [expect.objectContaining({ text: "affected" })] });
    expect(frames[2].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Substance, conceptId: "alcohol" })
    ]));
    const before = JSON.stringify(frames);
    const codes = matchComposedAdviceCodings(frames).map(definition => definition.coding?.code);
    expect(codes).not.toContain("418954008");
    expect(codes).not.toContain("418914006");
    expect(codes.includes("419822006")).toBe(compound);
    expect(JSON.stringify(frames)).toBe(before);
  });

  it.each(["419822006", "418914006"])("retains the complete meaning of the explicit %s template", code => {
    const frames = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, code)!;
    expect(frames.map(frame => frame.predicate.lemma))
      .toEqual(code === "419822006" ? ["avoid"] : ["cause", "drive", "avoid"]);
    const avoidance = frames[frames.length - 1];
    expect(avoidance.polarity ?? AdvicePolarity.Affirm).toBe(AdvicePolarity.Affirm);
    expect(avoidance.args).toEqual([expect.objectContaining({
      role: AdviceArgumentRole.Substance, text: "alcohol", conceptId: "alcohol"
    })]);
    if (code === "418914006") {
      expect(frames[0]).toMatchObject({ modality: AdviceModality.May,
        args: [expect.objectContaining({ conceptId: "drowsiness" })] });
      expect(frames[1]).toMatchObject({ polarity: AdvicePolarity.Negate, relation: AdviceRelation.If,
        args: expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Object, text: "or operate machinery" }),
          expect.objectContaining({ role: AdviceArgumentRole.Condition, text: "affected" })
        ]) });
    }
    expect(matchComposedAdviceCodings(frames).map(definition => definition.coding?.code)).toContain(code);
  });
});


describe("independent sentence advice ownership", () => {
  it.each([".", ";", "!", "?"])("keeps unknown advice independent after %s", punctuation => {
    const source = `Take 1 tablet daily. Do not drive${punctuation} Arrange a ride home.`;
    const adviceSource = `Do not drive${punctuation} Arrange a ride home.`;
    const advice = parseAdditionalInstructions(adviceSource, { start: 0, end: adviceSource.length },
      { allowFreeTextFallback: true });
    expect(advice).toHaveLength(2);
    expect(advice[0].frames).toEqual([expect.objectContaining({
      polarity: AdvicePolarity.Negate, predicate: expect.objectContaining({ lemma: "drive" }), args: []
    })]);
    expect(advice[1]).toEqual({ text: "Arrange a ride home", frames: [] });
    const parsed = parsePublicSig(source);
    const before = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 1, unit: "tab" });
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions).toEqual([expect.objectContaining({
      polarity: AdvicePolarity.Negate, predicate: expect.objectContaining({ lemma: "drive" }), args: []
    })]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.match(/Do not drive/gu)).toHaveLength(1);
      expect(text.match(/Arrange a ride home/gu)).toHaveLength(1);
      expect(text).not.toContain("drive arrange");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});


describe("complete drowsiness composite meaning", () => {
  it.each(["418954008", "418914006"])("requires machinery as well as driving for %s", code => {
    const frames = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, code)!;
    const saved = JSON.stringify(frames);
    const codes = matchComposedAdviceCodings(frames).map(definition => definition.coding?.code);
    expect(codes).toContain(code);
    const driveOnly = frames.map(frame => frame.predicate.lemma === "drive" ? { ...frame,
      args: frame.args.filter(argument => argument.text !== "or operate machinery") } : frame);
    expect(driveOnly.find(frame => frame.predicate.lemma === "drive")).toMatchObject({
      polarity: AdvicePolarity.Negate, relation: AdviceRelation.If,
      args: [expect.objectContaining({ text: "affected" })]
    });
    const reducedCodes = matchComposedAdviceCodings(driveOnly).map(definition => definition.coding?.code);
    for (const composite of ["418954008", "418914006", "418071006"]) expect(reducedCodes).not.toContain(composite);
    expect(JSON.stringify(frames)).toBe(saved);
  });

  it.each([
    ["Avoid alcohol", true], ["Do not drink alcohol", true], ["Do not take with alcohol", false],
    ["Do not use with alcohol", false], ["Do not administer with alcohol", false],
    ["Drink alcohol", false], ["Take with alcohol", false], ["Mix with alcohol", false]
  ] as const)("requires owned alcohol avoidance in the complete drowsiness warning: %s", (source, expected) => {
    const template = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, "418914006")!;
    const authored = parseAdditionalInstructions(source, { start: 0, end: source.length }).flatMap(row => row.frames);
    const frames = [...template.filter(frame => frame.predicate.lemma !== "avoid"), ...authored];
    const saved = JSON.stringify(frames);
    expect(matchComposedAdviceCodings(frames).some(definition => definition.coding?.code === "418914006"))
      .toBe(expected);
    expect(JSON.stringify(frames)).toBe(saved);
  });

  it("does not infer persistence from same-frame or separate next-day timing", () => {
    const frames = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, "418071006")!;
    const cause = frames.find(frame => frame.predicate.lemma === "cause")!;
    const nextDay = cause.args.filter(argument => argument.conceptId === "next_day");
    expect(nextDay).toHaveLength(1);
    const separate = frames.map(frame => frame === cause ? { ...frame,
      args: frame.args.filter(argument => argument.conceptId !== "next_day") } : frame);
    separate.push({ force: AdviceForce.Instruction, predicate: { lemma: "take", semanticClass: "administration" },
      args: nextDay, span: { start: 0, end: 13 }, sourceText: "Take next day" });
    const saved = JSON.stringify(separate);
    expect(matchComposedAdviceCodings(frames).map(definition => definition.coding?.code)).not.toContain("418071006");
    expect(matchComposedAdviceCodings(separate).map(definition => definition.coding?.code)).not.toContain("418071006");
    expect(JSON.stringify(separate)).toBe(saved);
  });
});


describe("drowsiness composite certainty ownership", () => {
  it.each([
    [undefined, undefined, false], [undefined, AdvicePolarity.Affirm, false],
    [AdviceModality.May, AdvicePolarity.Affirm, true], [AdviceModality.Can, AdvicePolarity.Affirm, true],
    [undefined, AdvicePolarity.Negate, false], [AdviceModality.May, AdvicePolarity.Negate, false]
  ] as const)("matches only affirmative modal causes (%s, %s)", (modality, polarity, expected) => {
    const template = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, "418914006")!;
    const frames = template.map(frame => frame.predicate.lemma === "cause" ? { ...frame, modality, polarity } : frame);
    const before = JSON.stringify(frames);
    expect(matchComposedAdviceCodings(frames).some(definition => definition.coding?.code === "418914006")).toBe(expected);
    expect(JSON.stringify(frames)).toBe(before);
  });

  it("keeps certainty scoped to the matched cause when another unmodal cause is present", () => {
    const frames = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, "418914006")!;
    const cause = frames.find(frame => frame.predicate.lemma === "cause")!;
    const current = [{ ...cause, modality: undefined }, ...frames];
    const before = JSON.stringify(current);
    expect(matchComposedAdviceCodings(current).some(definition => definition.coding?.code === "418914006")).toBe(true);
    expect(JSON.stringify(current)).toBe(before);
  });
});


describe("selected advice evidence and supporting occurrences", () => {
  it("keeps an independent graph condition outside stock lexical association", () => {
    const coding = { system: SNOMED_SYSTEM, code: "420883007" };
    const template = buildAdditionalInstructionFramesFromCoding(coding.system, coding.code, "Apply sparingly",
      { start: 0, end: 14 })!;
    const graph = { sourceText: "use minimal if rash",
      actions: [{ ...template[0], sourceText: "use minimal", span: { start: 0, end: 11 } }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if rash", span: { start: 12, end: 19 } }] };
    const row = { text: "Apply sparingly", coding, frames: template };
    expect(instructionGraphAdviceAssociation(graph, row).actionIndices).toEqual([]);
    expect(realizeInstructionGraph(graph, "en")).toContain("if rash");
  });

  it("keeps a separately supplied predicate translation outside stock lexical association", () => {
    const coding = { system: SNOMED_SYSTEM, code: "420883007" };
    const template = buildAdditionalInstructionFramesFromCoding(coding.system, coding.code, "Apply sparingly",
      { start: 0, end: 14 })!;
    const label = "เกลี่ยเฉพาะรอยโรค";
    const supplied = { ...template[0], sourceText: "use minimal", span: { start: 17, end: 28 },
      predicate: { ...template[0].predicate, i18n: { th: label } } };
    const row = { text: "Apply sparingly", coding, frames: template };
    expect(instructionGraphAdviceAssociation({ actions: [supplied] }, row).actionIndices).toEqual([]);
    expect(realizeInstructionAction(supplied, "th")).toContain(label);
  });

  it.each([
    ["Do not crush  or chew", 0],
    ["Do not crush\t or chew", 8],
    ["Do not crush or chew", 8]
  ] as const)("keeps authored offsets for selected coordinated advice: %s", (source, offset) => {
    const instructions = parseAdditionalInstructions(source, { start: offset, end: offset + source.length });
    const actions = parseInstructionActions(source, offset);
    const graph = { sourceText: " ".repeat(offset) + source, actions };
    expect(instructions).toHaveLength(1);
    expect(instructions[0].frames.map(frame => frame.predicate.lemma)).toEqual(["crush", "chew"]);
    for (const frame of instructions[0].frames) {
      expect(source.slice(frame.span.start - offset, frame.span.end - offset)).toBe(frame.sourceText);
      expect(frame.polarity).toBe(AdvicePolarity.Negate);
    }
    expect(instructions[0].frames[1].span).toEqual({
      start: offset + source.indexOf("chew"), end: offset + source.length
    });
    // This is the production consumer of the selected row's occurrence proof.
    expect(instructionGraphAdviceAssociation(graph, instructions[0]).actionIndices).toEqual([0, 1]);
  });

  it("binds a shared-referent code only to its successful action witness", () => {
    const source = "Swallow the tablet whole. Do not chew. Do not chew gum.";
    const actions = parseInstructionActions(source), saved = JSON.stringify(actions);
    expect(matchComposedAdviceCodings(actions).map(item => item.coding?.code)).toContain("418693002");
    expect(composedCodedAdviceActions(actions, { system: SNOMED_SYSTEM, code: "418693002" }))
      .toEqual([actions[0], actions[1]]);
    expect(actions[2].args).toContainEqual(expect.objectContaining({ text: "gum" }));
    const gum = actions[2].args.find(argument => argument.text === "gum");
    expect(gum?.role).toBe(AdviceArgumentRole.Object);
    expect(gum?.coding).toBeUndefined();
    expect(JSON.stringify(actions)).toBe(saved);
    const parsed = parsePublicSig(source), projected = projectCanonicalCourse(parsed.meta.canonical.course);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(projected.fhir)),
      JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.actions).toHaveLength(3);
      const selectedGum = course.stages[0].administrations[0].syntax!.instructionGraph!.actions[2].args
        .find(argument => argument.text === "gum");
      expect(selectedGum?.role).toBe(AdviceArgumentRole.Object);
      expect(selectedGum?.coding).toBeUndefined();
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("เหงือก");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).match(/do not chew gum/giu))
        .toHaveLength(1);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("FULL6300431421 I01 requires an unguarded prohibition to code swallow whole and do not chew", () => {
    for (const suffix of [" if you have trouble swallowing", ""]) {
      const source = "Swallow the capsule whole. Do not chew it" + suffix + ".";
      const parsed = parsePublicSig(source);
      const codes = parsed.fhir.flatMap(row => row.additionalInstruction?.flatMap(item =>
        item.coding?.map(c => c.code) ?? []) ?? []);
      expect(codes.filter(code => code === "418693002")).toHaveLength(suffix ? 0 : 1);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const saved = structuredClone(input);
        const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(graph.actions.find(action => action.predicate.lemma === "chew")?.args)
          .toContainEqual(expect.objectContaining({ text: "it" }));
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(preview).toContain("Do not chew it" + suffix + ".");
        expect(preview.match(/do not chew/giu)).toHaveLength(1);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("retains both actual witnesses of a shared medication at a disjoint Action boundary", () => {
    const actions = parseInstructionActions("Swallow the tablet whole. Do not chew. Do not chew gum.");
    const supporting: AdviceFrame[][] = [];
    const definitions = matchComposedAdviceCodings(actions, "en", supporting, 1);
    const index = definitions.findIndex(definition => definition.coding?.code === "418693002");
    expect(index).toBeGreaterThanOrEqual(0);
    expect(supporting[index]).toHaveLength(2);
    expect(supporting[index][0]).toBe(actions[0]);
    expect(supporting[index][1]).toBe(actions[1]);
  });

  it("keeps repeated positive evidence and excludes unrelated one-sided codings at a joint", () => {
    const first = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, "418639000")![0];
    const second = { ...first, span: { start: first.span.end + 1, end: first.span.end + 20 } };
    const supporting: AdviceFrame[][] = [];
    const both = matchComposedAdviceCodings([first, second], "en", supporting, 1);
    const index = both.findIndex(definition => definition.coding?.code === "418639000");
    expect(index).toBeGreaterThanOrEqual(0);
    expect(supporting[index]).toEqual([first, second]);
    const unrelated = parseInstructionActions("Wash hands")[0];
    expect(matchComposedAdviceCodings([first, unrelated], "en").map(definition => definition.coding?.code))
      .toContain("418639000");
    expect(matchComposedAdviceCodings([first, unrelated], "en", [], 1).map(definition => definition.coding?.code))
      .not.toContain("418639000");
  });

  it("binds repeated registered medication references to the same explicit material", () => {
    const source = "Swallow the capsule whole. Do not chew it. Do not crush it.";
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const actions = course.stages[0].administrations[0].syntax!.instructionGraph!.actions;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["swallow", "chew", "crush"]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({ conceptId: "medication-capsule" }));
      for (const action of actions.slice(1)) {
        expect(action.polarity).toBe(AdvicePolarity.Negate);
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Object, text: "it", i18n: { en: "it", th: "ยานี้" }
        }));
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Swallow capsule whole. Do not chew it. Do not crush it.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("กลืนยาแคปซูลทั้งแคปซูล. ห้ามเคี้ยวยานี้. ห้ามบดยานี้.");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("selects the first complete shared-material witness when two valid pairs exist", () => {
    const source = "Swallow the tablet whole. Do not chew the tablet. Swallow the capsule whole. Do not chew the capsule.";
    const actions = parseInstructionActions(source);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["swallow", "chew", "swallow", "chew"]);
    expect(composedCodedAdviceActions(actions, { system: SNOMED_SYSTEM, code: "418693002" }))
      .toEqual([actions[0], actions[1]]);
  });

  it.each(["418639000", "418954008", "418914006"])(
    "requires affirmative Cause for standalone and compound warning %s", code => {
      const template = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, code)!;
      const affirmativeSource = "May cause drowsiness", negativeSource = "May not cause drowsiness";
      const affirmative = parseAdditionalInstructions(affirmativeSource, { start: 0, end: affirmativeSource.length })[0].frames[0];
      const negativeRow = parseAdditionalInstructions(negativeSource, { start: 0, end: negativeSource.length })[0];
      expect(negativeRow.coding).toBeUndefined();
      expect(negativeRow.frames[0]).toMatchObject({ polarity: AdvicePolarity.Negate, modality: AdviceModality.May });
      const positive = template.map(frame => frame.predicate.lemma === "cause" ? affirmative : frame);
      const negative = template.map(frame => frame.predicate.lemma === "cause" ? negativeRow.frames[0] : frame);
      expect(matchComposedAdviceCodings(positive).map(item => item.coding?.code)).toContain(code);
      expect(matchComposedAdviceCodings(negative).map(item => item.coding?.code)).not.toContain(code);
      expect(composedCodedAdviceActions(negative, { system: SNOMED_SYSTEM, code })).toEqual([]);
    }
  );

  it.each([
    ["May", AdviceModality.May, "May not", "อาจไม่"],
    ["Might", AdviceModality.Might, "Might not", "อาจไม่"],
    ["Can", AdviceModality.Can, "Cannot", "ไม่สามารถ"],
    ["Could", AdviceModality.Could, "Could not", "อาจไม่"]
  ] as const)("retains %s plus negation before independent conditional advice", (modal, modality, english, thai) => {
    const source = `${modal} not cause drowsiness; do not drive or operate machinery if affected`;
    const parsed = parsePublicSig(source), projected = projectCanonicalCourse(parsed.meta.canonical.course);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(projected.fhir)),
      JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph!;
      expect(graph.actions[0]).toMatchObject({ polarity: AdvicePolarity.Negate, modality,
        sourceText: `${modal} not cause drowsiness`, span: { start: 0, end: `${modal} not cause drowsiness`.length } });
      expect(graph.actions[1]).toMatchObject({ predicate: { lemma: "drive" }, polarity: AdvicePolarity.Negate });
      expect(graph.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: 1, text: "if affected" }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(`${english} cause drowsiness`);
      expect(en).not.toContain("Do not cause");
      expect(th).toContain(thai);
      expect(en).toContain("if affected");
      for (const row of projectCanonicalCourse(course).fhir) for (const advice of row.additionalInstruction ?? []) {
        for (const coding of advice.coding ?? []) expect(["418639000", "418954008", "418914006"]).not.toContain(coding.code);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("review cbb complete relation and directive ownership", () => {
  it.each([["a meal", "meal"], ["a light meal", "light_meal"]])("keeps %s as a complete typed meal-state daughter", (meal, conceptId) => {
    const source = `After ${meal}`;
    for (const allowFreeTextFallback of [false, true]) {
      const rows = parseAdditionalInstructions(source, { start: 17, end: 17 + source.length }, { allowFreeTextFallback });
      expect(rows).toHaveLength(1);
      expect(rows[0].frames).toEqual([expect.objectContaining({
        relation: AdviceRelation.After, sourceText: source,
        span: { start: 17, end: 17 + source.length },
        args: [expect.objectContaining({ role: AdviceArgumentRole.MealState, text: meal, conceptId })]
      })]);
    }
    const unknown = "After a light meal instruction that remains opaque";
    expect(parseAdditionalInstructions(unknown, { start: 0, end: unknown.length }, { allowFreeTextFallback: false })).toEqual([]);
  });

  it("retains the qualified light-meal wording through current native and wire advice", () => {
    const note = { url: "urn:clinic:qualified-meal-note", valueString: "preserve" };
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      additionalInstruction: [{ text: "After a light meal", extension: [note] }] };
    const submitted = JSON.stringify(row), native = importCanonicalCourse(row), projected = projectCanonicalCourse(native);
    for (const view of [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(view), current = projectCanonicalCourse(importCanonicalCourse(view));
      expect(current.fhir[0].additionalInstruction?.[0]).toMatchObject(row.additionalInstruction[0]);
      for (const locale of ["en", "th"]) expect(formatSig(view, "long", { locale })).toContain("a light meal");
      expect(JSON.stringify(view)).toBe(before);
    }
    expect(JSON.stringify(row)).toBe(submitted);
  });

  it.each([".", ";", ",", "!", "?"])("retains the Continue duration after the directive boundary %s", separator => {
    const source = `Take 1 tablet daily${separator} Continue for 7 days.`;
    const actions = parseInstructionActions(source);
    const action = actions.find(frame => frame.predicate.lemma === "continue-treatment");
    expect(action).toBeDefined();
    expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
      quantity: expect.objectContaining({ value: 7, unit: "d" }) }));
    expect(source.slice(action!.span.start, action!.span.end)).toBe(action!.sourceText);
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ duration: 7, durationUnit: "d" });
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(view);
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toContain("7 days");
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("7 วัน");
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 10 };
      expect(nextDueDoses(view, query).map(value => value.slice(0, 10)))
        .toEqual(["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"]);
      expect(calculateTotalUnits({ dosage: view, ...query, durationValue: 10, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
      expect(JSON.stringify(view)).toBe(before);
    }
  });

  it.each(["May continue for 7 days.", "Continue for 7 days if symptoms persist."])(
    "keeps qualified course advice from imposing an unconditional finite bound: %s", advice => {
      const source = "Take 1 tablet daily. " + advice, parsed = parsePublicSig(source);
      expect(parsed.meta.canonical.clauses[0].schedule?.duration).toBeUndefined();
      for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(view);
        expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toContain("7 days");
        expect(nextDueDoses(view, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 10 })).toHaveLength(10);
        expect(JSON.stringify(view)).toBe(before);
      }
    });
});


describe("detached Continue complement ownership", () => {
  const query = {
    orderedAt: "2027-02-10T00:00:00Z", from: "2027-02-10T00:00:00Z",
    timeZone: "UTC", limit: 8
  };
  const dates = [
    "2027-02-10T09:00:00+00:00", "2027-02-11T09:00:00+00:00",
    "2027-02-12T09:00:00+00:00", "2027-02-13T09:00:00+00:00",
    "2027-02-14T09:00:00+00:00", "2027-02-15T09:00:00+00:00",
    "2027-02-16T09:00:00+00:00", "2027-02-17T09:00:00+00:00"
  ];

  it.each([
    "Continue 10 minutes of walking.",
    "Continue 5 minutes of stretching.",
    "Continue 10 minutes of deep breathing.",
    "Continue to walk for 10 minutes.",
    "Continue breathing exercises for 5 minutes.",
    "Continue to stretch for 5 minutes daily.",
    "Continue taking a walk for 10 minutes."
  ])("keeps the whole activity separate from the medication course: %s", instruction => {
    const source = "Take 2 tablets daily. " + instruction;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.anchoredLength).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 2 tablets orally once daily. " + instruction);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("รับประทานครั้งละ 2 เม็ด วันละครั้ง. " + instruction);
      expect(nextDueDoses(input, query)).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 16, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["Continue taking medication for 5 days.", "09:00:00"],
    ["Continue taking medicine for 5 days.", "09:00:00"],
    ["Continue for 5 days after breakfast.", "08:30:00"]
  ])("retains a complete medication course and its selected companion: %s", (instruction, clock) => {
    const source = "Take 2 tablets daily. " + instruction;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const expected = [10, 11, 12, 13, 14].map(day => `2027-02-${day}T${clock}+00:00`);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.courseLength)
        .toMatchObject({ value: 5 });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Continue taking medication for 5 days");
      expect(th).toContain("กินต่อเนื่อง5 วัน");
      if (instruction.includes("after breakfast")) {
        expect(en).toContain("after breakfast");
        expect(th).toContain("หลังอาหารเช้า");
      }
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 10, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { instruction: "Continue for the next 5 days.", duration: "for the next 5 days", target: undefined, concept: undefined, meal: false },
    { instruction: "Continue taking the medication for 5 days.", duration: "for 5 days", target: "taking the medication", concept: "medication-administration", meal: false },
    { instruction: "Continue this medication for 5 days.", duration: "for 5 days", target: "this medication", concept: "product", meal: false },
    { instruction: "Continue the same dose for 5 days.", duration: "for 5 days", target: "the same dose", concept: "medication-dose", meal: false },
    { instruction: "Continue for 5 days on an empty stomach.", duration: "for 5 days", target: undefined, concept: undefined, meal: true }
  ])("retains the complete current medication continuation: $instruction", fixture => {
    const source = "Take 2 tablets daily. " + fixture.instruction;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ duration: 5, durationUnit: "d" });
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d",
        courseLength: { value: 5 } });
      const action = member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "continue-treatment");
      expect(action).toBeDefined();
      expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
        text: fixture.duration, quantity: { value: 5, unit: "d" },
        span: { start: source.indexOf(fixture.duration), end: source.indexOf(fixture.duration) + fixture.duration.length } }));
      if (fixture.target) expect(action?.args).toContainEqual(expect.objectContaining({
        text: fixture.target, conceptId: fixture.concept,
        span: { start: source.indexOf(fixture.target), end: source.indexOf(fixture.target) + fixture.target.length } }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Continue taking medication for 5 days");
      expect(th).toContain("กินต่อเนื่อง5 วัน");
      if (fixture.meal) {
        expect(member.schedule?.recurrence?.anchors ?? []).toEqual([]);
        expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.MealState,
          text: "an empty stomach", conceptId: "empty_stomach", relation: AdviceRelation.On,
          span: { start: source.indexOf("an empty stomach"), end: source.indexOf("an empty stomach") + 16 } }));
        expect(en).toContain("on an empty stomach");
        expect(th).toContain("ท้องว่าง");
      }
      expect(nextDueDoses(input, query)).toEqual(dates.slice(0, 5));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 10, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { duration: "for the next week", quantity: { value: 1, unit: "wk" }, schedule: { duration: 1, durationUnit: "wk" } },
    { duration: "for the following week", quantity: { value: 1, unit: "wk" }, schedule: { duration: 1, durationUnit: "wk" } },
    { duration: "for the next two weeks", quantity: { value: 2, unit: "wk" }, schedule: { duration: 2, durationUnit: "wk" } },
    { duration: "for the next 5 d", quantity: { value: 5, unit: "d" }, schedule: { duration: 5, durationUnit: "d" } },
    { duration: "for the next mo", quantity: { value: 1, unit: "mo" }, schedule: { duration: 1, durationUnit: "mo" } },
    { duration: "for the following 2–3 weeks", quantity: { range: { low: 2, high: 3 }, unit: "wk" },
      schedule: { duration: 2, durationMax: 3, durationUnit: "wk" } }
  ])("keeps the complete registered qualified duration: $duration", fixture => {
    const source = `Take 2 tablets daily. Continue ${fixture.duration}.`;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject(fixture.schedule);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const action = member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "continue-treatment");
      expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
        text: fixture.duration, quantity: fixture.quantity,
        span: { start: source.indexOf(fixture.duration), end: source.indexOf(fixture.duration) + fixture.duration.length } }));
      expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["Continue for the next 5 days after breakfast.", "PCM", "11:00:00"],
    ["Continue for 5 days after breakfast.", "PCM", "11:00:00"],
    ["Continue for 5 days with food.", "C", "12:00:00"]
  ])("retains the selected medication event companion: %s", (instruction, anchor, clock) => {
    const source = "Take 2 tablets daily. " + instruction, parsed = parsePublicSig(source);
    const options = { ...query, eventClock: { PCM: "11:00:00", C: "12:00:00" } };
    const expected = [10, 11, 12, 13, 14].map(day => `2027-02-${day}T${clock}+00:00`);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d",
        anchors: [anchor], courseLength: { value: 5 } });
      expect(nextDueDoses(input, options)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 10, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(instruction.includes("breakfast") ? "after breakfast" : "with food");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("uses a registered course provider with the same complete qualified header", () => {
    const source = "Take 2 tablets daily. Persist for the following week.";
    const parsed = parsePublicSig(source, { instructionActionMap: { persist: {
      code: "continue-treatment", semanticClass: "course", display: "Continue treatment",
      procedural: true, argumentParser: "duration", realizer: "duration"
    } } });
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ duration: 1, durationUnit: "wk" });
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(nextDueDoses(input, query)).toEqual(dates.slice(0, 7));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 14, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["May continue the same dose for 5 days with food.",
    "Continue for the next 5 days after breakfast if dizziness recurs."])(
    "keeps a qualified medication continuation conditional: %s", instruction => {
      const source = "Take 2 tablets daily. " + instruction, parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        expect(course.stages[0].administrations[0].schedule?.recurrence?.courseLength).toBeUndefined();
        expect(course.stages[0].administrations[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" })
          .split("; original directions:")[0];
        expect(en).toContain("5 days");
        expect(en).toContain(instruction.startsWith("May")
          ? "May continue taking medication for 5 days with food"
          : "Continue taking medication for 5 days after breakfast if dizziness recurs");
        expect(nextDueDoses(input, { ...query, eventClock: { PCM: "11:00:00", C: "12:00:00" } })).toEqual(dates);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 16, unit: "tab" });
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it.each(["r5", "r6"])("preserves current continuation source and unknown annotations in %s", form => {
    const source = "Take 2 tablets daily. Continue for 5 days on an empty stomach.";
    const parsed = parsePublicSig(source);
    const parsedRow = parsed.fhir[0];
    const independentRow = { text: source, route: parsedRow.route, doseAndRate: parsedRow.doseAndRate,
      timing: parsedRow.timing, additionalInstruction: parsedRow.additionalInstruction,
      extension: parsedRow.extension?.filter(extension =>
        extension.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph") };
    const input = JSON.parse(JSON.stringify(form === "r5" ? [independentRow] : parsed.fhirNext));
    const row = form === "r5" ? input[0] : input.step[0].component[0];
    const submittedText = row.text;
    const note = { url: "https://example.test/current-continuation-note", valueString: "retain current source" };
    row.extension = [...(row.extension ?? []), note];
    const before = JSON.stringify(input), projected = projectCanonicalCourse(importCanonicalCourse(input));
    expect(projected.fhir[0].extension).toContainEqual(note);
    expect(projected.fhirNext.step![0].component![0].extension).toContainEqual(note);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("Continue taking medication for 5 days on an empty stomach");
    expect(nextDueDoses(input, query)).toEqual(dates.slice(0, 5));
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 10, unit: "tab" });
    expect(projected.fhir[0].text).toBe(submittedText);
    expect(projected.fhirNext.step![0].component[0].text).toBe(submittedText);
    expect(projected.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("retains a targetless medication duration in minutes", () => {
    const source = "Take 2 tablets daily. Continue for 10 minutes.";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ duration: 10, durationUnit: "min" });
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.courseLength).toMatchObject({ value: 10 });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Continue taking medication for 10 minutes");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 0, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["r5", "r6"])("preserves current activity source and unknown annotations in %s", form => {
    const source = "Take 2 tablets daily. Continue 10 minutes of walking.";
    const parsed = parsePublicSig(source);
    const parsedRow = parsed.fhir[0];
    const independentRow = { text: source, route: parsedRow.route, doseAndRate: parsedRow.doseAndRate,
      timing: parsedRow.timing, additionalInstruction: parsedRow.additionalInstruction,
      extension: parsedRow.extension?.filter(extension =>
        extension.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph") };
    const input = JSON.parse(JSON.stringify(form === "r5" ? [independentRow] : parsed.fhirNext));
    const row = form === "r5" ? input[0] : input.step[0].component[0];
    const submittedText = row.text;
    const note = { url: "https://example.test/current-exercise-note", valueString: "retain current source" };
    row.extension = [...(row.extension ?? []), note];
    const before = JSON.stringify(input), projected = projectCanonicalCourse(importCanonicalCourse(input));
    expect(projected.fhir[0].extension).toContainEqual(note);
    expect(projected.fhirNext.step![0].component![0].extension).toContainEqual(note);
    const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(preview.split("; original directions:")[0]).toContain("Take 2 tablets orally once daily. Continue 10 minutes of walking");
    expect(nextDueDoses(input, query)).toEqual(dates);
    expect(projected.fhir[0].text).toBe(submittedText);
    expect(projected.fhirNext.step![0].component[0].text).toBe(submittedText);
    expect(projected.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each([
    { instruction: "Continue taking medicine for another 5 days.", duration: "for another 5 days",
      quantity: { value: 5, unit: "d" }, days: 5, kind: "medication", enDuration: "5 days", thDuration: "5 วัน" },
    { instruction: "Continue for another week.", duration: "for another week",
      quantity: { value: 1, unit: "wk" }, days: 7, kind: "medication", enDuration: "1 week", thDuration: "1 สัปดาห์" },
    { instruction: "Continue for an additional week.", duration: "for an additional week",
      quantity: { value: 1, unit: "wk" }, days: 7, kind: "medication", enDuration: "1 week", thDuration: "1 สัปดาห์" },
    { instruction: "Continue for 5 more days.", duration: "for 5 more days",
      quantity: { value: 5, unit: "d" }, days: 5, kind: "medication", enDuration: "5 days", thDuration: "5 วัน" },
    { instruction: "กินต่อเนื่องเป็นเวลาอีก 5 วัน.", duration: "เป็นเวลาอีก 5 วัน",
      quantity: { value: 5, unit: "d" }, days: 5, kind: "thai", enDuration: "5 days", thDuration: "5 วัน" },
    { instruction: "Continue for the next 5 days.", duration: "for the next 5 days",
      quantity: { value: 5, unit: "d" }, days: 5, kind: "medication", enDuration: "5 days", thDuration: "5 วัน" },
    { instruction: "Continue doing breathing exercises for another 5 minutes.", duration: undefined,
      quantity: undefined, days: 8, kind: "activity", enDuration: undefined, thDuration: undefined },
    { instruction: "May continue for another 5 days.", duration: "for another 5 days",
      quantity: { value: 5, unit: "d" }, days: 8, kind: "modal", enDuration: "5 days", thDuration: "5 วัน" }
  ])("retains count-modified Continue ownership: $instruction", fixture => {
    const source = (fixture.kind === "thai" ? "รับประทาน 2 เม็ด วันละครั้ง. " : "Take 2 tablets daily. ") + fixture.instruction;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors ?? []).toEqual([]);
      if (fixture.kind === "medication" || fixture.kind === "thai") {
        expect(member.schedule?.recurrence?.courseLength).toMatchObject({ value: fixture.quantity!.value });
      } else {
        expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        expect(member.anchoredLength).toBeUndefined();
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.kind === "activity") {
        expect(en).toBe("Take 2 tablets orally once daily. " + fixture.instruction);
        expect(th).toBe("รับประทานครั้งละ 2 เม็ด วันละครั้ง. " + fixture.instruction);
      } else {
        const action = member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "continue-treatment");
        expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
          text: fixture.duration, quantity: fixture.quantity,
          span: { start: source.indexOf(fixture.duration!), end: source.indexOf(fixture.duration!) + fixture.duration!.length } }));
        const head = fixture.kind === "modal" ? "May continue" : "Continue";
        expect(en).toContain(`${head} taking medication for ${fixture.enDuration}`);
        expect(th).toContain(`กินต่อเนื่อง${fixture.thDuration}`);
        if (fixture.kind === "modal") {
          expect(action?.modality).toBe(AdviceModality.May);
          expect(th).toContain("อาจกินต่อเนื่อง");
        }
      }
      expect(nextDueDoses(input, query)).toEqual(dates.slice(0, fixture.days));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: fixture.days * 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });


  it.each([
    { instruction: "Continue for 5 days with water.", companion: "water", measured: false, modal: false },
    { instruction: "Continue taking the medication for 5 days with water.", companion: "water", measured: false, modal: false },
    { instruction: "Continue for 5 days with 200 mL water.", companion: "200 mL water", measured: true, modal: false },
    { instruction: "May continue for 5 days with water.", companion: "water", measured: false, modal: true }
  ])("keeps the complete course accompaniment: $instruction", fixture => {
    const source = "Take 2 tablets daily. " + fixture.instruction;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors ?? []).toEqual([]);
      if (fixture.modal) expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      else expect(member.schedule?.recurrence?.courseLength).toMatchObject({ value: 5 });
      const action = member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "continue-treatment");
      expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
        text: "for 5 days", quantity: { value: 5, unit: "d" },
        span: { start: source.indexOf("for 5 days"), end: source.indexOf("for 5 days") + 10 } }));
      const companion = action?.args.find(arg => arg.conceptId === "water");
      expect(companion).toMatchObject({ role: AdviceArgumentRole.Substance, relation: AdviceRelation.With,
        text: fixture.companion, conceptId: "water",
        span: { start: source.indexOf(fixture.companion), end: source.indexOf(fixture.companion) + fixture.companion.length } });
      if (fixture.measured) expect(companion?.quantity).toMatchObject({ value: 200, unit: "mL" });
      else expect(companion?.quantity).toBeUndefined();
      if (fixture.modal) expect(action?.modality).toBe(AdviceModality.May);
      const expectedDays = fixture.modal ? 8 : 5;
      expect(nextDueDoses(input, query)).toEqual(dates.slice(0, expectedDays));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2 * expectedDays, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(`Take 2 tablets orally once daily${fixture.modal ? "" : " for 5 days"}. ${fixture.modal ? "May continue" : "Continue"} taking medication for 5 days with ${fixture.companion}.`);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(`รับประทานครั้งละ 2 เม็ด วันละครั้ง${fixture.modal ? "" : " เป็นเวลา 5 วัน"}. ${fixture.modal ? "อาจ" : ""}กินต่อเนื่อง5 วันร่วมกับ${fixture.measured ? "200 มิลลิลิตร" : ""}น้ำ.`);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["r5", "r6"])("preserves independently supplied water-accompaniment source and annotations in %s", form => {
    const tail = "Continue for 5 days with 200 mL water.";
    const source = "Take 2 tablets daily. " + tail;
    const note = { url: "https://example.test/current-water-note", valueString: "retain companion annotations" };
    const row = { text: source, doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
        boundsDuration: { value: 5, unit: "d", code: "d" } } },
      additionalInstruction: [{ text: tail }], extension: [note] };
    const input = JSON.parse(JSON.stringify(form === "r5" ? [row]
      : { renderedInstruction: source, step: [{ component: [row] }] }));
    const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
    expect(projected.fhir[0].extension).toContainEqual(note);
    expect(projected.fhirNext.step![0].component![0].extension).toContainEqual(note);
    expect(course.stages[0].administrations[0].amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(nextDueDoses(input, query)).toEqual(dates.slice(0, 5));
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 10, unit: "tab" });
    for (const locale of ["en", "th"])
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(tail);
    expect(projected.fhir[0].text).toBe(source);
    expect(projected.fhirNext.step[0].component[0].text).toBe(source);
    expect(projected.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(input)).toBe(before);
  });

});


describe("reviewed current advice source and condition coding", () => {
  const query = { orderedAt: "2027-01-01T09:00:00Z", from: "2027-01-01T09:00:00Z", timeZone: "UTC", limit: 8 };
  const dates = Array.from({ length: 8 }, (_, index) => `2027-01-0${index + 1}T09:00:00+00:00`);

  it.each(["r5", "r6"] as const)("projects independently supplied %s source and unknown annotations", form => {
    for (const finite of [true, false]) {
      const tail = finite ? "Continue for 5 days on an empty stomach." : "Continue 10 minutes of walking.";
      const source = "Take 2 tablets daily. " + tail;
      const note = { url: "https://example.test/independent-course-note", valueString: "retain exact current input" };
      const row = { text: source, doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
          ...(finite ? { boundsDuration: { value: 5, unit: "d" } } : {}) } },
        additionalInstruction: [{ text: tail }], extension: [note] };
      const input = form === "r5" ? [row] : { renderedInstruction: source, step: [{ component: [row] }] };
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      expect(course.instruction).toBe(source);
      expect(projected.fhir[0].text).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(projected.fhirNext.step![0].component![0].text).toBe(source);
      expect(projected.fhir[0].extension).toContainEqual(note);
      expect(projected.fhirNext.step![0].component![0].extension).toContainEqual(note);
      expect(course.stages[0].administrations[0].amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(nextDueDoses(input, query)).toEqual(finite ? dates.slice(0, 5) : dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: finite ? 10 : 16, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(tail.slice(0, -1));
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["Avoid alcohol if dizzy.", "Do not drink alcohol if dizzy.",
    "Avoid alcohol if dizzy. Avoid alcohol."])("keeps indexed alcohol conditions out of unconditional codes: %s", tail => {
    const source = "Take 1 tablet daily. Causes drowsiness which may continue the next day. " +
      "If affected do not drive or operate machinery. " + tail;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const mixed = tail.endsWith(". Avoid alcohol.");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const member = course.stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      const rows = projected.fhir[0].additionalInstruction ?? [];
      const alcoholCodes = rows.filter(row => row.coding?.some(coding => coding.code === "419822006"));
      expect(alcoholCodes).toHaveLength(mixed ? 1 : 0);
      expect(rows.some(row => row.coding?.some(coding => coding.code === "418071006"))).toBe(false);
      expect(rows.some(row => /alcohol.*if dizzy/i.test(row.text ?? "") && !row.coding?.length)).toBe(true);
      const graph = member.syntax?.instructionGraph;
      const edge = graph?.relations?.find(relation => relation.text === "if dizzy");
      expect(edge?.kind).toBe(AdviceRelation.If);
      expect(graph?.actions[edge!.toActionIndex].predicate.lemma).toBe(tail.startsWith("Do not") ? "drink" : "avoid");
      expect(source.slice(edge!.span!.start, edge!.span!.end)).toBe("if dizzy");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/alcohol.*if dizzy/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ถ้าเวียนศีรษะ");
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains an independently unconditional alcohol prohibition and ordinary Avoid driving", () => {
    for (const source of ["Take 1 tablet daily. Avoid alcohol.", "Take 1 tablet daily. Avoid driving."]) {
      const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
        if (source.indexOf("alcohol") >= 0) {
          expect(projected.fhir[0].additionalInstruction?.some(row =>
            row.coding?.some(coding => coding.code === "419822006"))).toBe(true);
        } else {
          const drive = course.stages[0].administrations[0].syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "drive");
          expect(drive?.polarity).toBe(AdvicePolarity.Negate);
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/(?:Do not|Avoid) driv/i);
        }
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  });
});

describe("reviewed current amount coverage after object reconciliation", () => {
  it.each([true, false])("retains the selected amount when the current object has source spans: %s", withSpans => {
    const source = "Swallow 1 tablet of amoxicillin whole.";
    const amountStart = source.indexOf("1 tablet"), mannerStart = source.indexOf("whole");
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "swallow", semanticClass: "ingest", display: "Swallow" },
      span: { start: 0, end: source.length - 1 }, sourceText: source.slice(0, -1), args: [
        { role: AdviceArgumentRole.Object, text: "1 tablet of amoxicillin", normalized: "1 tablet of amoxicillin",
          ...(withSpans ? { span: { start: amountStart, end: mannerStart - 1 } } : {}) },
        { role: AdviceArgumentRole.Amount, text: "1 tablet", normalized: "tab", quantity: { value: 1, unit: "tab" },
          span: { start: amountStart, end: amountStart + 8 } },
        { role: AdviceArgumentRole.Manner, text: "whole", normalized: "whole", conceptId: "whole",
          i18n: { en: "whole", th: "ทั้งเม็ด" }, span: { start: mannerStart, end: mannerStart + 5 } }
      ] };
    const coding = { system: SNOMED_SYSTEM, code: "738995006", display: "Swallow" };
    const syntax: CanonicalSigClause = { kind: "administration", rawText: source,
      raw: { text: source, start: 0, end: source.length, tokenIndices: [] }, leftovers: [], evidence: [], confidence: 1,
      dose: { value: 1, unit: "tab" }, method: { text: "Swallow", coding },
      instructionGraph: { sourceText: source, sourceLocale: "en", actions: [frame],
        primaryAdministrationSpan: { start: 0, end: source.length - 1 },
        // This caller supplies the selected primary and its actual Amount argument.
        primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 1 } } } };
    const native: CanonicalCourse = { kind: "course", instruction: source, stages: [{ administrations: [{
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      method: { text: "Swallow", coding: [coding] }, syntax
    }] }] };
    const projected = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), output = projectCanonicalCourse(course);
      expect(course.stages[0].administrations[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const en = "Swallow amoxicillin 1 tablet whole.", th = "กลืนamoxicillin 1 เม็ดทั้งเม็ด.";
      const retainsIndependentHeader = input !== native && !Array.isArray(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(retainsIndependentHeader ? "Current: " + en + "; original directions: " + source : en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(retainsIndependentHeader ? "ปัจจุบัน: " + th + "; ข้อความเดิม: " + source : th);
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.sourceText).toBe(source);
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.actions[0].args).toMatchObject(frame.args);
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.primaryOwnership).toEqual(
        { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 1 } });
      expect(output.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


function expectScopedDrowsinessWarningCodes(codes: readonly string[], hasUnscopedAlcohol: boolean) {
  const compound = codes.includes("418914006");
  const localDrivingWarning = codes.includes("418954008");
  const alcoholWarning = codes.includes("419822006");
  // The stock compound has the same content as the two standard codes
  // together. Its use cannot erase a guard or imply unconditional Alcohol.
  expect(compound || localDrivingWarning).toBe(true);
  expect(compound || alcoholWarning).toBe(hasUnscopedAlcohol);
}

function hasUnscopedAlcoholWitness(graph: CanonicalInstructionGraph | undefined) {
  return graph?.actions.some((action, index) => action.predicate.lemma === "avoid" &&
    action.args.some(arg => arg.role === AdviceArgumentRole.Substance && arg.conceptId === "alcohol") &&
    action.args.every(arg => arg.role !== AdviceArgumentRole.Time && arg.role !== AdviceArgumentRole.Activity) &&
    !graph.relations?.some(edge => edge.toActionIndex === index && edge.condition)) ?? false;
}

describe("scoped alcohol compound warning evidence", () => {
  const prefix = "Take 1 tablet daily. May cause drowsiness. If affected do not drive or operate machinery. ";
  const query = { from: "2026-11-23T00:00:00Z", orderedAt: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 2 };
  it.each([
    { tail: "Avoid alcohol if dizzy.", compound: false, conditional: true },
    { tail: "If dizzy, avoid alcohol.", compound: false, conditional: true },
    { tail: "Avoid alcohol before bed.", compound: false, conditional: false },
    { tail: "Do not drink alcohol if dizzy.", compound: false, conditional: true },
    { tail: "Avoid alcohol.", compound: true, conditional: false },
    { tail: "Avoid alcohol if dizzy. Avoid alcohol.", compound: true, conditional: true }
  ])("requires an unscoped alcohol witness for $tail", ({ tail, compound, conditional }) => {
    const source = prefix + tail, parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const r6 = structuredClone(parsed.fhirNext);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6, toFhirR5Dosages(r6)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const member = course.stages[0].administrations[0], graph = member.syntax?.instructionGraph;
      expect(hasUnscopedAlcoholWitness(graph)).toBe(compound);
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      for (const rows of [projected.fhir[0].additionalInstruction ?? [],
        projected.fhirNext.step![0].component![0].additionalInstruction ?? []]) {
        const codes = rows.flatMap(row => row.coding?.map(coding => coding.code) ?? []);
        expectScopedDrowsinessWarningCodes(codes, compound);
        expect(codes).not.toContain("418071006");
      }
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toMatch(/May cause drowsiness/i);
      expect(english).toMatch(/if affected,? (?:do not|don't) drive or operate machinery/i);
      if (conditional) {
        const edge = graph?.relations?.find(relation => /if dizzy/i.test(relation.text ?? ""));
        expect(edge?.kind).toBe(AdviceRelation.If);
        expect(graph?.actions[edge!.toActionIndex].predicate.lemma).toBe(tail.startsWith("Do not") ? "drink" : "avoid");
        expect(source.slice(edge!.span!.start, edge!.span!.end)).toMatch(/if dizzy/i);
        expect(english).toMatch(/if dizzy/i);
        expect(thai).toContain("ถ้าเวียนศีรษะ");
      }
      if (tail === "Avoid alcohol before bed.") {
        expect(english).toContain("Avoid alcohol before bedtime");
        expect(thai).toContain("ก่อนนอน");
      }
      if (!compound) expect(english.match(/alcohol/gi)).toHaveLength(1);
      expect(nextDueDoses(input, query)).toEqual(["2026-11-23T09:00:00+00:00", "2026-11-24T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("generated warning preview coverage", () => {
  const prefix = "Take 1 tablet daily. May cause drowsiness. If affected do not drive or operate machinery. ";
  const query = { from: "2026-11-23T00:00:00Z", orderedAt: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 2 };
  const dates = ["2026-11-23T09:00:00+00:00", "2026-11-24T09:00:00+00:00"];

  it.each([
    { tail: "Avoid alcohol.", independentDrive: false, conditionalAlcohol: false },
    { tail: "Avoid alcohol if dizzy.", independentDrive: false, conditionalAlcohol: true },
    { tail: "Do not drive if dizzy. Avoid alcohol.", independentDrive: true, conditionalAlcohol: false }
  ])("renders a stock summary only when its witness remains uncovered: $tail", fixture => {
    const source = prefix + fixture.tail, parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const r6 = structuredClone(parsed.fhirNext);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6, toFhirR5Dosages(r6)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const member = course.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      expect(hasUnscopedAlcoholWitness(graph)).toBe(!fixture.conditionalAlcohol);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/may cause drowsiness/gi)).toHaveLength(1);
      expect(th.match(/อาจทำให้ง่วงซึม/gu)).toHaveLength(1);
      expect(en).toMatch(/if affected,? (?:do not|don't) drive or operate machinery/i);
      expect(th.match(/เครื่องจักรหากมีอาการ/gu)).toHaveLength(1);
      expect(en.match(/alcohol/gi)).toHaveLength(1);
      const affected = graph.relations!.find(relation => /if affected/i.test(relation.text ?? ""))!;
      expect(affected.kind).toBe(AdviceRelation.If);
      expect(graph.actions[affected.toActionIndex].predicate.lemma).toBe("drive");
      if (fixture.independentDrive || fixture.conditionalAlcohol) {
        const dizzy = graph.relations!.find(relation => /if dizzy/i.test(relation.text ?? ""))!;
        expect(dizzy.kind).toBe(AdviceRelation.If);
        expect(dizzy.toActionIndex).not.toBe(affected.toActionIndex);
        expect(graph.actions[dizzy.toActionIndex].predicate.lemma).toBe(fixture.independentDrive ? "drive" : "avoid");
        expect(en).toMatch(fixture.independentDrive ? /do not drive if dizzy/i : /avoid alcohol if dizzy/i);
        expect(th).toContain("ถ้าเวียนศีรษะ");
      }
      for (const rows of [projected.fhir[0].additionalInstruction!, projected.fhirNext.step![0].component[0].additionalInstruction!]) {
        const codes = rows.flatMap(row => row.coding?.map(coding => coding.code) ?? []);
        expect(codes).toContain("418639000");
        expectScopedDrowsinessWarningCodes(codes, !fixture.conditionalAlcohol);
      }
      expect(nextDueDoses(input, query)).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(projectCanonicalCourse(course))).toBe(JSON.stringify(projected));
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { warning: "Do not drive or operate machinery if affected. Avoid alcohol.", other: undefined, owner: undefined },
    { warning: "If affected, do not drive or operate machinery. Avoid alcohol unless instructed otherwise.",
      other: "unless instructed otherwise", owner: "avoid" },
    { warning: "If affected, do not drive or operate machinery. Call your doctor if dizziness persists. Avoid alcohol.",
      other: "if dizziness persists", owner: "call" },
    { warning: "If affected, do not drive or operate machinery. Avoid alcohol if dizzy.", other: "if dizzy", owner: "avoid" }
  ])("keeps the complete localized warning once: $warning", fixture => {
    const source = "Take 1 tablet daily. May cause drowsiness. " + fixture.warning;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const member = course.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/may cause drowsiness/gi)).toHaveLength(1);
      expect(en.match(/operate machinery/gi)).toHaveLength(1);
      expect(en).toMatch(/if affected/i);
      expect(th.match(/อาจทำให้ง่วงซึม/gu)).toHaveLength(1);
      expect(th.match(/เครื่องจักร\s*หากมีอาการ/gu)).toHaveLength(1);
      expect(th).not.toMatch(/operate machinery|if affected/i);
      const affected = graph.relations!.find(relation => /if affected/i.test(relation.text ?? ""))!;
      expect(affected.kind).toBe(AdviceRelation.If);
      expect(graph.actions[affected.toActionIndex].predicate.lemma).toBe("drive");
      if (fixture.other) {
        const other = graph.relations!.find(relation => relation.text?.toLowerCase().includes(fixture.other!))!;
        expect(other.toActionIndex).not.toBe(affected.toActionIndex);
        expect(graph.actions[other.toActionIndex].predicate.lemma).toBe(fixture.owner);
        expect(en.toLowerCase()).toContain(fixture.other);
      }
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(nextDueDoses(input, query)).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(projectCanonicalCourse(course)).toEqual(projected);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["duration", "object"] as const)("retains a current warning's extra %s beside its stock code", extra => {
    const tail = extra === "duration" ? "for 2 hours" : "or use other equipment";
    const actionText = "do not drive or operate machinery " + tail;
    const source = "Take 1 tablet daily. May cause drowsiness. If affected " + actionText + ".";
    const span = (text: string) => ({ start: source.indexOf(text), end: source.indexOf(text) + text.length });
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      primaryAdministrationSpan: span("Take 1 tablet daily"), actions: [
        { force: AdviceForce.Warning, modality: AdviceModality.May,
          predicate: { lemma: "cause", semanticClass: "effect" },
          args: [{ role: AdviceArgumentRole.Object, text: "drowsiness", normalized: "drowsiness", conceptId: "drowsiness" }],
          span: span("May cause drowsiness"), sourceText: "May cause drowsiness" },
        { force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
          predicate: { lemma: "drive", semanticClass: "activity" }, args: [
            { role: AdviceArgumentRole.Object, text: "or operate machinery", normalized: "or operate machinery" },
            extra === "duration" ? { role: AdviceArgumentRole.Duration, text: "2 hours", normalized: "2 hours",
              quantity: { value: 2, unit: "h" }, span: span("2 hours") }
              : { role: AdviceArgumentRole.Object, text: tail, normalized: tail, span: span(tail) }
          ], span: span(actionText), sourceText: actionText }
      ], relations: [{ kind: AdviceRelation.If, toActionIndex: 1, text: "If affected", span: span("If affected") }] };
    const note = { url: "https://example.test/current-warning-detail", valueString: "Keep every supplied argument" };
    const row = { text: source, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      additionalInstruction: [{ text: "May cause drowsiness; if affected, do not drive or operate machinery",
        coding: [{ system: SNOMED_SYSTEM, code: "418954008" }], extension: [note] }],
      extension: [buildInstructionGraphExtension(graph)!] };
    const current = { renderedInstruction: source, step: [{ component: [row] }] };
    const saved = JSON.stringify(current), native = importCanonicalCourse(current), initial = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(initial.fhir)), JSON.parse(JSON.stringify(initial.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const retained = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(retained.actions[1].args).toMatchObject(graph.actions[1].args);
      expect(retained.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: 1, text: "If affected" }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const enCurrent = en.split("; original directions:")[0];
      const thCurrent = th.split("; ข้อความเดิม:")[0];
      expect(enCurrent).toContain("If affected, do not drive or operate machinery " + tail);
      expect(thCurrent).toContain(extra === "duration"
        ? "If affected ห้ามขับรถor operate machineryเป็นเวลา 2 ชั่วโมง"
        : "If affected ห้ามขับรถor operate machinery or use other equipment");
      expect(en).toContain("; original directions: " + source);
      expect(th).toContain("; ข้อความเดิม: " + source);
      expect(th.match(/เครื่องจักร\s*หากมีอาการ/gu)).toHaveLength(1);
      for (const rows of [projected.fhir[0].additionalInstruction!, projected.fhirNext.step![0].component[0].additionalInstruction!])
        expect(rows.find(item => item.coding?.some(code => code.code === "418954008"))?.extension).toContainEqual(note);
      expect(nextDueDoses(input, query)).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(projectCanonicalCourse(course)).toEqual(projected);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(current)).toBe(saved);
  });

  it.each(["r5", "r6"] as const)("preserves independently supplied %s warning wording and unknown notes", version => {
    const text = "May cause drowsiness; if affected, do not drive or operate machinery; call the clinic if symptoms persist";
    const source = "Take 1 tablet daily. " + text + ".";
    const note = { url: "https://example.test/current-warning-note", valueString: "Retain the clinic instructions" };
    const row = { text: source, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], additionalInstruction: [{ text,
        coding: [{ system: SNOMED_SYSTEM, code: "418954008" }], extension: [note] }] };
    const current = version === "r5" ? [row] : { renderedInstruction: source, step: [{ component: [row] }] };
    const saved = JSON.stringify(current), native = importCanonicalCourse(current), initial = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(initial.fhir)), JSON.parse(JSON.stringify(initial.fhirNext))]) {
      const before = JSON.stringify(input), projected = projectCanonicalCourse(importCanonicalCourse(input));
      for (const locale of ["en", "th"] as const)
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(text);
      for (const rows of [projected.fhir[0].additionalInstruction!, projected.fhirNext.step![0].component[0].additionalInstruction!]) {
        const retained = rows.find(item => item.coding?.some(code => code.code === "418954008"))!;
        expect(retained.text).toBe(text);
        expect(retained.extension).toContainEqual(note);
      }
      expect(nextDueDoses(input, query)).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(current)).toBe(saved);
  });

  it.each(["r5", "r6"] as const)("keeps an authored %s translation beside a complete graph witness", version => {
    const source = prefix + "Avoid alcohol.";
    const span = (text: string) => ({ start: source.indexOf(text), end: source.indexOf(text) + text.length });
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      primaryAdministrationSpan: span("Take 1 tablet daily"), actions: [
        { force: AdviceForce.Warning, modality: AdviceModality.May,
          predicate: { lemma: "cause", semanticClass: "effect" },
          args: [{ role: AdviceArgumentRole.Object, text: "drowsiness", normalized: "drowsiness", conceptId: "drowsiness" }],
          span: span("May cause drowsiness"), sourceText: "May cause drowsiness" },
        { force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
          predicate: { lemma: "drive", semanticClass: "activity" },
          args: [{ role: AdviceArgumentRole.Object, text: "or operate machinery", normalized: "or operate machinery" }],
          span: span("do not drive or operate machinery"), sourceText: "do not drive or operate machinery" },
        { force: AdviceForce.Warning, predicate: { lemma: "avoid", semanticClass: "restriction" },
          args: [{ role: AdviceArgumentRole.Substance, text: "alcohol", normalized: "alcohol", conceptId: "alcohol" }],
          span: span("Avoid alcohol"), sourceText: "Avoid alcohol" }
      ], relations: [{ kind: AdviceRelation.If, toActionIndex: 1, text: "If affected", span: span("If affected") }] };
    const text = "May cause drowsiness; if affected, do not drive or operate machinery; avoid alcohol";
    const translated = "อาจทำให้ง่วงซึม หากมีอาการห้ามขับรถหรือใช้เครื่องจักร งดแอลกอฮอล์ และติดต่อคลินิกหากอาการไม่ดีขึ้น";
    const translation = { url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: "th" }, { url: "content", valueString: translated }
    ] };
    const note = { url: "https://example.test/current-translated-warning-note", valueString: "Keep this selected wording" };
    const row = { text: source, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      additionalInstruction: [{ text, _text: { extension: [translation] },
        coding: [{ system: SNOMED_SYSTEM, code: "418914006" }], extension: [note] }],
      extension: [buildInstructionGraphExtension(graph)!] };
    const current = version === "r5" ? [row] : { renderedInstruction: source, step: [{ component: [row] }] };
    const saved = JSON.stringify(current), native = importCanonicalCourse(current), initial = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(initial.fhir)), JSON.parse(JSON.stringify(initial.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const retainedGraph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(retainedGraph.actions.map(action => action.predicate.lemma)).toEqual(["cause", "drive", "avoid"]);
      expect(retainedGraph.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: 1, text: "If affected" }));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(translated);
      for (const rows of [projected.fhir[0].additionalInstruction!, projected.fhirNext.step![0].component[0].additionalInstruction!]) {
        const retained = rows.find(item => item.coding?.some(code => code.code === "418914006"))!;
        expect(retained.text).toBe(text);
        expect(retained._text?.extension).toContainEqual(translation);
        expect(retained.extension).toContainEqual(note);
      }
      expect(nextDueDoses(input, query)).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(current)).toBe(saved);
  });
});

describe("prospective warning row translations", () => {
  const prefix = "Take 1 tablet daily. May cause drowsiness. ";
  const query = { from: "2026-11-23T00:00:00Z", orderedAt: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 2 };
  const dates = ["2026-11-23T09:00:00+00:00", "2026-11-24T09:00:00+00:00"];

  it.each([
    { warning: "If affected do not drive or operate machinery. Avoid alcohol.", conditionalAlcohol: false },
    { warning: "Do not drive or operate machinery if affected.", conditionalAlcohol: false },
    { warning: "If affected do not drive or operate machinery. Avoid alcohol if dizzy.", conditionalAlcohol: true }
  ])("retains one complete localized warning after explicit-locale generation: $warning", fixture => {
    const source = prefix + fixture.warning, parsed = parsePublicSig(source, { locale: "en" });
    const saved = JSON.stringify(parsed);
    const initialGraph = JSON.parse(JSON.stringify(
      parsed.meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!)) as CanonicalInstructionGraph;
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const member = course.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(graph.actions).toMatchObject(initialGraph.actions);
      expect(graph.relations).toMatchObject(initialGraph.relations!);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/may cause drowsiness/gi)).toHaveLength(1);
      expect(en.match(/operate machinery/gi)).toHaveLength(1);
      expect(en).toMatch(/if affected/i);
      expect(th.match(/อาจทำให้ง่วงซึม/gu)).toHaveLength(1);
      expect(th.match(/เครื่องจักร\s*หากมีอาการ/gu)).toHaveLength(1);
      expect(th).not.toMatch(/operate machinery|if affected/i);
      const affected = graph.relations!.find(relation => /if affected/i.test(relation.text ?? ""))!;
      expect(affected.kind).toBe(AdviceRelation.If);
      expect(graph.actions[affected.toActionIndex].predicate.lemma).toBe("drive");
      if (fixture.conditionalAlcohol) {
        const dizzy = graph.relations!.find(relation => /if dizzy/i.test(relation.text ?? ""))!;
        expect(dizzy.kind).toBe(AdviceRelation.If);
        expect(dizzy.toActionIndex).not.toBe(affected.toActionIndex);
        expect(graph.actions[dizzy.toActionIndex].predicate.lemma).toBe("avoid");
        expect(en).toMatch(/avoid alcohol if dizzy/i);
        expect(th).toContain("เวียนศีรษะ");
      }
      for (const rows of [projected.fhir[0].additionalInstruction!, projected.fhirNext.step![0].component[0].additionalInstruction!]) {
        expect(rows.flatMap(row => row.coding?.map(coding => coding.code) ?? [])).toContain("418954008");
        expect(rows.some(row => /drive or operate machinery/i.test(row.text ?? ""))).toBe(true);
      }
      expect(nextDueDoses(input, query)).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(graph.sourceText).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a separately generated single-action restriction without a composite owner", () => {
    const source = "Take 1 tablet daily. Do not drive if dizzy.", parsed = parsePublicSig(source, { locale: "en" });
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      const condition = graph.relations!.find(relation => /if dizzy/i.test(relation.text ?? ""))!;
      expect(graph.actions[condition.toActionIndex].predicate.lemma).toBe("drive");
      expect(graph.actions[condition.toActionIndex].polarity).toBe(AdvicePolarity.Negate);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.match(/ห้ามขับรถ/gu)).toHaveLength(1);
      expect(th).toContain("เวียนศีรษะ");
      expect(nextDueDoses(input, query)).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["r5", "r6"] as const)("preserves a current authored %s partial-row translation and its extra clinic instruction", version => {
    const source = prefix + "If affected do not drive or operate machinery.";
    const graph = parsePublicSig(source).meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!;
    const translated = "หากมีอาการห้ามขับรถหรือใช้เครื่องจักร และติดต่อคลินิกก่อนกลับไปทำงาน";
    const text = "If affected do not drive or operate machinery";
    const translation = { url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: "th" }, { url: "content", valueString: translated }
    ] };
    const note = { url: "urn:clinic:locale-note", valueString: "Retain the extra clinic instruction" };
    const dosageNote = { url: "urn:clinic:current-dosage-note", valueString: "Preserve this current dosage" };
    const row = {
      text: source, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [buildInstructionGraphExtension(graph)!, dosageNote],
      additionalInstruction: [
        { text: "May cause drowsiness", coding: [{ system: SNOMED_SYSTEM, code: "418639000" }] },
        { id: "authored-drive", text, _text: { id: "selected-translation", extension: [translation] }, extension: [note] },
        { text: "May cause drowsiness; if affected, do not drive or operate machinery",
          coding: [{ system: SNOMED_SYSTEM, code: "418954008" }] }
      ]
    };
    const current = version === "r5" ? [row] : { renderedInstruction: source, step: [{ component: [row] }] };
    const saved = JSON.stringify(current), native = importCanonicalCourse(current), initial = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(initial.fhir)), JSON.parse(JSON.stringify(initial.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split(translated)).toHaveLength(2);
      for (const dosage of [projected.fhir[0], projected.fhirNext.step![0].component[0]]) {
        const selected = dosage.additionalInstruction!.find(instruction => instruction.id === "authored-drive")!;
        expect(selected.text).toBe(text);
        expect(selected._text?.id).toBe("selected-translation");
        expect(selected._text?.extension).toContainEqual(translation);
        expect(selected.extension).toContainEqual(note);
        expect(dosage.extension).toContainEqual(dosageNote);
        expect(dosage.text).toBe(source);
      }
      expect(course.stages[0].administrations[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(nextDueDoses(input, query)).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(current)).toBe(saved);
  });
});


describe("selected instruction object and scope presentation", () => {
  const query = { from: "2026-12-07T00:00:00Z", orderedAt: "2026-12-07T00:00:00Z",
    timeZone: "UTC", limit: 2 };
  const note = { url: "urn:clinic:current-chew-note", valueString: "Keep the independently supplied annotation" };

  it.each([true, false])("keeps a selected Chew Theme's related=%s ownership", related => {
    const source = related ? "Chew 1 tablet with applesauce daily." : "Chew 1 antacid tablet daily.";
    const noun = related ? "applesauce" : "antacid tablet", thai = related ? "แอปเปิลบด" : "ยาเม็ดลดกรด";
    const frame: AdviceFrame = { force: AdviceForce.Instruction,
      predicate: { lemma: "chew", semanticClass: "manipulate", realizer: "relation-duration", i18n: { th: "เคี้ยว" } },
      args: [
        { role: AdviceArgumentRole.Amount, text: "1 tablet", normalized: "1 tablet", quantity: { value: 1, unit: "tab" } },
        { role: AdviceArgumentRole.Theme, text: noun, normalized: noun, i18n: { th: thai },
          ...(related ? { relation: AdviceRelation.With } : {}) }
      ], span: { start: 0, end: source.length - 1 }, sourceText: source.slice(0, -1) };
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [frame],
      primaryAdministrationSpan: frame.span, primaryOwnership: {
        administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 }
      } };
    const current = { renderedInstruction: source, step: [{ component: [{
      text: source, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      method: { coding: [{ system: SNOMED_SYSTEM, code: "738992009", display: "Chew" }] },
      extension: [buildInstructionGraphExtension(graph)!, note]
    }] }] };
    const initial = JSON.stringify(current), native = importCanonicalCourse(current), fresh = projectCanonicalCourse(native);
    for (const input of [current, native, JSON.parse(JSON.stringify(fresh.fhir)), JSON.parse(JSON.stringify(fresh.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const administration = course.stages[0].administrations[0];
      expect(administration.syntax?.instructionGraph?.actions[0].args).toMatchObject(frame.args);
      expect(administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      for (const locale of ["en", "th"]) for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const preview = formatSig(input, "long", { locale, realizationMode });
        const body = preview.split(locale === "en" ? "; original directions:" : "; ข้อความเดิม:")[0];
        expect(body).toContain(locale === "en" ? "Chew 1 tablet" : "เคี้ยว 1 เม็ด");
        expect(body.split(locale === "en" ? noun : thai)).toHaveLength(2);
        if (related) expect(body).toContain(locale === "en" ? "with applesauce" : "ด้วยแอปเปิลบด");
        else expect(body).not.toContain(locale === "en" ? "with antacid" : "ด้วยยาเม็ดลดกรด");
        expect(preview).toContain(source);
      }
      expect(nextDueDoses(input, query)).toEqual(["2026-12-07T09:00:00+00:00", "2026-12-08T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(projected.fhirNext.step![0].component[0].extension).toContainEqual(note);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(current)).toBe(initial);
  });

  it.each([
    "Take 1 tablet daily. May cover with an occlusive dressing if the skin is irritated.",
    "Take 1 tablet daily. If the skin is irritated, may cover with an occlusive dressing.",
    "Take 1 tablet daily. May cover with an occlusive dressing."
  ])("retains actual promoted warning scope: %s", source => {
    const parsed = parsePublicSig(source, { locale: "en" }), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      const conditional = source.toLowerCase().indexOf("if the skin is irritated") >= 0;
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.some(action => action.modality === AdviceModality.May && action.predicate.lemma === "cover")).toBe(true);
      if (conditional) expect(graph.relations?.some(edge =>
        edge.kind === AdviceRelation.If && /skin is irritated/iu.test(edge.text ?? ""))).toBe(true);
      for (const rows of [projected.fhir[0].additionalInstruction, projected.fhirNext.step![0].component[0].additionalInstruction]) {
        const warning = rows?.find(row => /may cover/iu.test(row.text ?? ""));
        expect(warning?.text).toMatch(/may cover with an occlusive dressing/iu);
        if (conditional) expect(warning?.text).toMatch(/if the skin is irritated/iu);
        else expect(warning?.text).not.toMatch(/\bif\b/iu);
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en" ? /(?:May|may) cover/ : /อาจ.*ปิด/);
        if (conditional) expect(text).toContain(locale === "en" ? "skin is irritated" : "irritated");
      }
      expect(course.stages[0].administrations[0].amounts?.[0]?.quantity?.value).toBe(1);
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("selected calendar argument refinement retains one warning occurrence", () => {
  const fixtures = [
    {
      name: "all-right-friday",
      source: "Instill 1 drop in the right eye and left eye at 08:00 and 20:00; skip the right-eye dose on Fridays",
      rightDue: ["2026-12-05T08:00:00+00:00", "2026-12-05T20:00:00+00:00"],
      leftDue: ["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-05T20:00:00+00:00"],
      warnings: ["the right-eye dose"], windowDays: 2,
    },
    {
      name: "exact-no-exclusion",
      source: "Instill 1 drop in the right eye and left eye at 08:00 and 20:00 for 3 doses",
      rightDue: ["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00", "2026-12-05T08:00:00+00:00"],
      leftDue: ["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00", "2026-12-05T08:00:00+00:00"],
      warnings: [], windowDays: 7,
    },
    {
      name: "exact-one-target",
      source: "Instill 1 drop in the right eye and left eye at 08:00 and 20:00 for 3 doses; skip the right-eye evening dose on Fridays",
      rightDue: ["2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-05T20:00:00+00:00"],
      leftDue: ["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00", "2026-12-05T08:00:00+00:00"],
      warnings: ["the right-eye evening dose"], windowDays: 7,
    },
    {
      name: "exact-two-targets",
      source: "Instill 1 drop in the right eye and left eye at 08:00 and 20:00 for 3 doses; skip the right-eye evening dose on Fridays; skip the left-eye morning dose on Fridays",
      rightDue: ["2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-05T20:00:00+00:00"],
      leftDue: ["2026-12-04T20:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-05T20:00:00+00:00"],
      warnings: ["the right-eye evening dose", "the left-eye morning dose"], windowDays: 7,
    },
    {
      name: "civil-cap-no-exclusion",
      source: "Instill 1 drop in the right eye and left eye at 08:00 and 20:00 for 3 doses, maximum 1 dose per day",
      rightDue: ["2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-06T08:00:00+00:00"],
      leftDue: ["2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-06T08:00:00+00:00"],
      warnings: [], windowDays: 7,
    },
  ] as const;
  const query = { orderedAt: "2026-12-04T00:00:00Z", from: "2026-12-04T00:00:00Z", timeZone: "UTC" };
  it.each(fixtures)("preserves the selected temporal daughter: $name", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = structuredClone(parsed);
    const native = importCanonicalCourse(parsed), initial = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(initial.fhir)), JSON.parse(JSON.stringify(initial.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const projected = projectCanonicalCourse(course);
      const members = course.stages.flatMap(stage => stage.administrations);
      for (const member of members) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        const graph = member.syntax?.instructionGraph;
        const warnings = graph?.actions.filter(action => action.predicate.lemma === "withhold-administration") ?? [];
        expect(warnings).toHaveLength(fixture.warnings.length);
        for (const target of fixture.warnings) {
          const frame = warnings.find(action => action.args.some(argument =>
            argument.role === AdviceArgumentRole.Object && argument.text === target))!;
          expect(frame).toBeDefined();
          expect(frame.sourceText).toBe("skip " + target + " on Fridays");
          const time = frame.args.find(argument => argument.role === AdviceArgumentRole.Time)!;
          expect(time).toMatchObject({ text: "Fridays", relation: AdviceRelation.On });
          expect(time.span).toBeDefined();
          expect(graph!.sourceText.slice(time.span!.start, time.span!.end)).toBe("Fridays");
          expect(frame.span.start).toBeLessThan(time.span!.start);
          expect(frame.span.end).toBe(time.span!.end);
          const selected = member.syntax?.additionalInstructions?.flatMap(instruction => instruction.frames ?? [])
            .find(action => action.span.start === frame.span.start && action.span.end === frame.span.end);
          expect(selected).toBeDefined();
          const { sequenceIndex: _selectedIndex, ...selectedMeaning } = selected!;
          expect(frame).toMatchObject(selectedMeaning);
        }
        // Check one realization per action within this member. Instructions
        // remain on every clinical member that already owns the source.
        const single = { kind: "course" as const, stages: [{ administrations: [member] }] };
        for (const locale of ["en", "th"]) {
          const text = formatSig(single, "long", { locale, realizationMode: "normalized" });
          const current = text.split(locale === "en" ? "; original directions:" : "; ข้อความเดิม:")[0];
          for (const target of fixture.warnings) {
            expect(current.match(new RegExp("(?:skip|withhold) " + target + " on Fridays", "giu"))).toHaveLength(1);
          }
        }
      }
      for (const [code, dates] of [["1290032005", fixture.rightDue], ["1290031003", fixture.leftDue]] as const) {
        const rows = projected.fhir.filter(row => row.site?.coding?.some(coding => coding.code === code));
        expect(rows.length).toBeGreaterThan(0);
        expect(nextDueDoses(rows, { ...query, limit: dates.length })).toEqual(dates);
        expect(calculateTotalUnits({ dosage: rows, ...query, durationValue: fixture.windowDays, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: dates.length, unit: "drop" });
      }
      const dates = [...fixture.rightDue, ...fixture.leftDue].sort();
      expect(nextDueDoses(input, { ...query, limit: dates.length })).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: fixture.windowDays, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: dates.length, unit: "drop" });
      expect(course.instruction).toBe(fixture.source);
      expect(projected.fhirNext.renderedInstruction).toBe(fixture.source);
      expect(projectCanonicalCourse(importCanonicalCourse(input))).toStrictEqual(projected);
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(fixture.source);
    expect(parsed).toStrictEqual(saved);
  });

  it.each(["r5", "r6"] as const)("leaves independent source-free %s warnings and annotations intact", version => {
    const translation = { url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: "th" }, { url: "content", valueString: "ข้อความจากคลินิก: หลีกเลี่ยงแสงแดด" }
    ] };
    const note = { url: "https://example.test/source-free-warning-note", valueString: "Keep supplied advice annotation" };
    const row = { timing: { repeat: { count: 3, frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
      timeOfDay: ["08:00:00", "20:00:00"] } },
      site: version === "r5" ? { coding: [{ system: SNOMED_SYSTEM, code: "1290032005" }] }
        : { concept: { coding: [{ system: SNOMED_SYSTEM, code: "1290032005" }] } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      additionalInstruction: [{ coding: [{ system: SNOMED_SYSTEM, code: "418521000" }],
        _text: { extension: [translation] }, extension: [note] }] };
    const current = version === "r5" ? [row] : { step: [{ component: [row] }] };
    const saved = structuredClone(current), native = importCanonicalCourse(current);
    const initial = projectCanonicalCourse(native);
    const dates = ["2026-12-04T08:00:00+00:00", "2026-12-04T20:00:00+00:00", "2026-12-05T08:00:00+00:00"];
    for (const input of [current, native, JSON.parse(JSON.stringify(initial.fhir)), JSON.parse(JSON.stringify(initial.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(course.stages[0].administrations[0].target?.coding).toContainEqual(expect.objectContaining({
        system: SNOMED_SYSTEM, code: "1290032005"
      }));
      for (const rows of [projected.fhir, projected.fhirNext.step![0].component]) {
        const warning = rows[0].additionalInstruction![0];
        expect(warning.coding).toContainEqual(expect.objectContaining({ system: SNOMED_SYSTEM, code: "418521000" }));
        expect(warning._text?.extension).toContainEqual(translation);
        expect(warning.extension).toContainEqual(note);
      }
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ข้อความจากคลินิก: หลีกเลี่ยงแสงแดด");
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "drop" });
      expect(input).toStrictEqual(before);
    }
    expect(current).toStrictEqual(saved);
  });
});


describe("conditional advice localization ownership", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };
  const forms = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))];
  };
  it.each([
    { advice: "If it causes nausea, you may take it with food.",
      condition: "ถ้าit causes nausea", action: "อาจรับประทานitพร้อมอาหาร" },
    { advice: "If nausea occurs, you may take it with food.",
      condition: "ถ้าคลื่นไส้", action: "อาจรับประทานitพร้อมอาหาร" },
    { advice: "If nauseated, take it with food.",
      condition: "ถ้าnauseated", action: "ให้take it with food" }
  ])("keeps unknown text under its localized condition and action: $advice", ({ advice, condition, action }) => {
    const source = "Take 1 tablet daily at 09:00. " + advice;
    const course = importCanonicalCourse(parsePublicSig(source));
    const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
    // Registered IF/action semantics may localize while opaque authored leaves remain verbatim.
    const expected = new RegExp(condition + "\\s*" + action, "u");
    expect(realizeInstructionAction(graph.actions[0], "th", graph)).toMatch(expected);
    expect(realizeInstructionGraph(graph, "th")).toMatch(expected);
    for (const input of forms(course)) {
      const before = JSON.stringify(input);
      const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(preview).toMatch(expected);
      expect(preview.split("; ข้อความเดิม:")[0].split(expected)).toHaveLength(2);
      const current = importCanonicalCourse(input);
      expect(current.instruction).toBe(source);
      expect(current.stages).toHaveLength(1);
      expect(current.stages[0].administrations[0].predicate).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
        "2026-01-05T09:00:00+00:00", "2026-01-06T09:00:00+00:00", "2026-01-07T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([false, true])("keeps partially localized advice with its own phase (after successor %s)", after => {
    const advice = "If it causes nausea, you may take it with food.";
    const first = "Take 1 tablet daily at 09:00 for 3 days.";
    const second = "Then take 2 tablets daily at 09:00 for 3 days.";
    const source = after ? `${first} ${second} ${advice}` : `${first} ${advice} ${second}`;
    const course = importCanonicalCourse(parsePublicSig(source));
    for (const input of forms(course)) {
      const before = JSON.stringify(input), current = importCanonicalCourse(input);
      expect(current.stages.map(stage => stage.administrations[0].amounts![0].quantity!.value)).toEqual([1, 2]);
      expect(current.stages.every(stage => stage.administrations[0].predicate === undefined)).toBe(true);
      const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const expected = "ถ้าit causes nausea อาจรับประทานitพร้อมอาหาร";
      expect(preview.split(expected)).toHaveLength(2);
      expect(preview.indexOf(expected) > preview.indexOf("จากนั้น")).toBe(after);
      expect(nextDueDoses(input, { ...query, limit: 8 })).toEqual([
        "2026-01-05T09:00:00+00:00", "2026-01-06T09:00:00+00:00", "2026-01-07T09:00:00+00:00",
        "2026-01-08T09:00:00+00:00", "2026-01-09T09:00:00+00:00", "2026-01-10T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 10, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 9, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each(["th", "th-TH"])("joins an authored Thai directive once in %s", locale => {
    const source = "Take 1 tablet daily at 09:00. หากคลื่นไส้ ให้รับประทานพร้อมอาหาร";
    const course = importCanonicalCourse(parsePublicSig(source));
    const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
    expect(realizeInstructionAction(graph.actions[0], locale, graph)).toBe("หากคลื่นไส้ ให้รับประทานพร้อมอาหาร");
    for (const input of forms(course)) {
      const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(preview).toContain("หากคลื่นไส้ให้รับประทานพร้อมอาหาร");
      expect(preview).not.toContain("ให้ให้");
      expect(importCanonicalCourse(input).instruction).toBe(source);
    }
  });
  it("continues to localize a completely understood warning", () => {
    const course = importCanonicalCourse(parsePublicSig("Take 1 tablet daily at 09:00. If dizzy, do not drive."));
    for (const input of forms(course)) {
      const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(preview).toContain("ถ้าเวียนศีรษะห้ามขับรถ");
      expect(preview.split("; ข้อความเดิม:")[0]).not.toContain("If dizzy");
    }
  });
});


describe("review semantic mixed-language site coordination", () => {
  it.each(["eye and mouth", "ตา and mouth", "mouth and ตา", "ตา or mouth"])(
    "recognizes registered connector capabilities independently of %s", target => {
      const source = `Do not apply to ${target}`;
      const frame = parseAdditionalInstructions(source, { start: 0, end: source.length })[0].frames[0];
      expect(frame.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site, text: target }));
      expect(frame.args.some(arg => arg.role === AdviceArgumentRole.Object)).toBe(false);
      expect(frame.sourceText).toBe(source);
    });

  it("uses a registered connector provider even when both anatomical nouns use another language", () => {
    const stock = getAdviceLocaleAdapter("en");
    registerAdviceLocaleAdapter({ ...stock, siteCoordination(text) {
      const match = text.match(/^(.+?) และ (.+)$/u);
      return match ? { left: match[1], right: match[2], connector: "and" } : stock.siteCoordination?.(text);
    } });
    try {
      const source = "Do not apply to eye และ mouth";
      expect(parseAdditionalInstructions(source, { start: 0, end: source.length })[0].frames[0].args)
        .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site, text: "eye และ mouth" }));
      const mixed = "Do not apply to ตา and mouth";
      expect(parseAdditionalInstructions(mixed, { start: 0, end: mixed.length })[0].frames[0].args)
        .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site, text: "ตา and mouth" }));
    } finally { registerAdviceLocaleAdapter(stock); }
  });

  it("does not turn an unregistered noun into an anatomical coordination", () => {
    const source = "Do not apply to eye and the container";
    expect(parseAdditionalInstructions(source, { start: 0, end: source.length })[0].frames[0].args)
      .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Object, text: "eye and the container" }));
  });
});


describe("review65 comparison and scoped warning fidelity", () => {
  const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const comparisons = [["≤", "le"], ["≥", "ge"], ["<=", "le"], [">=", "ge"],
    ["<", "lt"], [">", "gt"], ["=", "eq"], ["==", "eq"]] as const;
  for (const lead of ["Take 1 tablet only if", "รับประทาน 1 เม็ด เฉพาะเมื่อ"]) {
    it.each(comparisons)(`retains a typed %s threshold after ${lead}`, (symbol, operation) => {
      const source = `${lead} systolic BP ${symbol} 100 mmHg`;
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
        const native = importCanonicalCourse(input);
        expect(native.stages[0].administrations[0].predicate).toMatchObject({
          kind: "measurement", name: "sbp", operation, value: 100, unit: "mmHg"
        });
        const projected = projectCanonicalCourse(native);
        expect(projected.fhirNext.step![0].component[0].condition).toContainEqual(expect.objectContaining({
          operation, valueQuantity: expect.objectContaining({ value: 100, unit: "mmHg" })
        }));
        expect(projected.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, code: "15054000" });
        expect(parsed.meta.canonical.course?.instruction).toBe(source);
      }
    });
  }

  it.each(["affected", "Affected", "AFFECTED", "severely affected", "unaffected"])(
    "retains exact scoped warning meaning for If %s", condition => {
      const source = `May cause drowsiness. If ${condition} do not drive or operate machinery.`;
      const parsed = parsePublicSig(source);
      expect(parsed.meta.canonical.course?.instruction).toBe(source);
      for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
        const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
        const codes: string[] = [];
        for (const row of rows) for (const instruction of row.additionalInstruction ?? [])
          for (const coding of instruction.coding ?? []) if (coding.code) codes.push(coding.code);
        expect(codes).toContain("418639000");
        if (condition.toLowerCase() === "affected") expect(codes).toContain("418954008");
        else expect(codes).not.toContain("418954008");
      }
    });
});

describe("review a8e coadministration restriction", () => {
  it.each(["do not", "don't", "must not", "mustn't"])("retains %s take with alcohol without broader avoidance coding", negative => {
    const source = negative + " take with alcohol";
    const rows = parseAdditionalInstructions(source, { start: 0, end: source.length });
    const frames = rows.flatMap(row => row.frames);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ polarity: AdvicePolarity.Negate,
      predicate: { lemma: "take" }, relation: AdviceRelation.With });
    expect(frames[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Substance, conceptId: "alcohol" }),
    ]));
    expect(rows.some(row => row.coding?.code === "419822006")).toBe(false);
    expect(matchComposedAdviceCodings(frames).some(definition => definition.coding?.code === "419822006")).toBe(false);
    const sig = "Take 1 tablet daily. " + source + ".";
    const parsed = parsePublicSig(sig), course = parsed.meta.canonical.course!;
    for (const input of [course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(preview).toContain("with alcohol");
      expect(preview).toMatch(/(?:do not|don't|must not|mustn't) take/);
      expect(preview).not.toContain("avoid alcohol");
      expect(input).toEqual(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(sig);
  });
});


describe("reviewd548 warning system identity", () => {
  it.each(["unknown-selected", "unknown-actual", "legacy", "explicit"])(
    "keeps independently supplied warning namespace facts (%s)", kind => {
    const base = parseInstructionActions("Do not chew")[0];
    const annotation = { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] };
    const annotated = { ...base, predicate: { ...base.predicate, codings: base.predicate.codings?.map(coding =>
      coding.system === SNOMED_SYSTEM ? { ...coding, system: undefined, _system: annotation } : coding) } };
    const legacy = { ...base, predicate: { ...base.predicate, codings: base.predicate.codings?.map(coding =>
      coding.system === SNOMED_SYSTEM ? { ...coding, system: undefined } : coding) } };
    const selected = kind === "unknown-selected" ? annotated : kind === "legacy" ? legacy : base;
    const actual = kind === "unknown-actual" ? annotated : base;
    const graph = (frame: AdviceFrame) => buildInstructionGraphExtension({
      sourceText: "Do not chew", sourceLocale: "en", actions: [frame]
    })!;
    const row = { extension: [graph(actual)], additionalInstruction: [{ text: "Do not chew", extension: [graph(selected)] }] };
    const course = importCanonicalCourse(row);
    for (const input of [row, course, projectCanonicalCourse(course).fhirNext]) {
      const before = JSON.stringify(input), projected = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      const warnings = projected.additionalInstruction ?? [];
      expect(warnings).toHaveLength(kind.startsWith("unknown") ? 2 : 1);
      const coded = warnings.map(warning => parseInstructionGraphExtension(warning.extension ?? [])!.actions[0].predicate.codings!);
      if (kind.startsWith("unknown")) {
        expect(coded.some(codings => codings.some(coding => coding._system))).toBe(true);
        expect(coded.some(codings => codings.some(coding => coding.system === SNOMED_SYSTEM))).toBe(true);
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Do not chew.");
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("review b03 avoidance nominal complements", () => {
  it.each([
    "Refrain from driving if dizzy.", "Abstain from drinking alcohol.",
    "Avoid alcohol and driving if dizzy.", "Avoid alcohol, drinking and driving if dizzy.",
    "Refrain from drinking 10 mL of water.", "Avoid alcohol and drinking 10 mL of water."
  ])("keeps the selected activity under avoidance: %s", source => {
    const frames = parseInstructionActions(source);
    expect(frames).toHaveLength(1);
    expect(frames[0].predicate.lemma).toBe("avoid");
    expect(frames[0].force).toBe(AdviceForce.Warning);
    expect(frames[0].args.some(arg => /driving|drinking/.test(arg.text))).toBe(true);
    const parsed = parsePublicSig("Take 1 tablet daily. " + source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.predicate).toBeUndefined();
      const actions = member.syntax?.instructionGraph?.actions ?? [];
      expect(actions.some(frame => (frame.predicate.lemma === "drive" || frame.predicate.lemma === "drink") && frame.polarity !== AdvicePolarity.Negate)).toBe(false);
      const formatted = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(formatted).toMatch(/Avoid.*(?:driving|drinking)/i);
      if (source.includes("if dizzy")) expect(formatted).toContain("if dizzy");
      expect(course.instruction).toBe("Take 1 tablet daily. " + source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
  it.each(["Drive if fully alert.", "Avoid alcohol and drive when fully alert.", "Avoid alcohol, then drive when fully alert."])(
    "retains an independent imperative activity: %s", source => {
      const drive = parseInstructionActions(source).find(frame => frame.predicate.lemma === "drive");
      expect(drive).toBeDefined();
      expect(drive?.polarity).not.toBe(AdvicePolarity.Negate);
      expect(drive?.force).toBe(AdviceForce.Sequence);
    }
  );
  it("retains a supplied administration amount after an avoidance nominal", () => {
    const frames = parseInstructionActions("Avoid alcohol and drink 10 mL of water.");
    expect(frames.map(frame => frame.predicate.lemma)).toEqual(["avoid", "drink"]);
    expect(frames[1].polarity).not.toBe(AdvicePolarity.Negate);
    expect(frames[1].args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toEqual({ value: 10, unit: "mL" });
  });
});

describe("registered activity form boundaries", () => {
  const options: import("../src/types").ParseOptions = {
    instructionActionMap: { prax: { code: "clinic-activity", display: "Prax", semanticClass: "activity",
      aliases: ["zovu"], acceptsAmount: true, argumentParser: "default", realizer: "default" } },
    instructionConceptMap: { prax: { code: "clinic-nominal", role: AdviceArgumentRole.Activity,
      display: "custom activity", aliases: ["zovu"], verbalAliases: ["PRAX"] } }
  };
  it("keeps the registered verbal form independent after coordination", () => {
    const frames = parseInstructionActions("Avoid alcohol and prax 10 mL", 0, options);
    expect(frames.map(frame => frame.predicate.lemma)).toEqual(["avoid", "clinic-activity"]);
    expect(frames[1].polarity).not.toBe(AdvicePolarity.Negate);
    expect(frames[1].args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toEqual({ value: 10, unit: "mL" });
  });
  it.each(["Refrain from prax 10 mL", "Avoid alcohol and zovu 10 mL"])(
    "retains a selected nominal with an opaque registered identity: %s", source => {
      const frames = parseInstructionActions(source, 0, options);
      expect(frames).toHaveLength(1);
      expect(frames[0].predicate.lemma).toBe("avoid");
      expect(frames[0].force).toBe(AdviceForce.Warning);
      expect(frames[0].sourceText).toBe(source);
    }
  );
  it("keeps an independent application command without inventing an amount", () => {
    const frames = parseInstructionActions("Avoid eyes and lips and apply to the cheek");
    expect(frames.map(frame => frame.predicate.lemma)).toEqual(["avoid", "apply"]);
    expect(frames[1].polarity).not.toBe(AdvicePolarity.Negate);
    expect(frames[1].args.find(arg => arg.role === AdviceArgumentRole.Amount)).toBeUndefined();
    expect(frames[1].sourceText).toBe("apply to the cheek");
  });
});


describe("coordinated registered activity commands", () => {
  it.each([
    ["Avoid eyes and wash hands after use", "wash", "en"],
    ["Avoid eyes and use 1 g to the cheek", "use", "en"],
    ["หลีกเลี่ยงตา และล้างมือ", "wash", "th"],
    ["หลีกเลี่ยงตา และใช้ 1 กรัม", "use", "th"]
  ])("keeps the independent registered command: %s", (source, action, locale) => {
    const frames = parseInstructionActions(source, 0, { locale });
    expect(frames.map(frame => frame.predicate.lemma)).toEqual(["avoid", action]);
    expect(frames[1].polarity).not.toBe(AdvicePolarity.Negate);
  });
  it.each([
    "Apply 1 g to the cheek. Avoid eyes and wash hands after use.",
    "Avoid eyes and use 1 g to the cheek."
  ])("retains the administration and procedural roles through interchange: %s", source => {
    const parsed = parsePublicSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "g" });
      const actions = members[0].syntax?.instructionGraph?.actions ?? [];
      expect(actions.some(action => action.predicate.lemma === "avoid")).toBe(true);
      if (source.includes("wash")) {
        expect(actions.some(action => action.predicate.lemma === "wash" && action.polarity !== AdvicePolarity.Negate)).toBe(true);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/wash hands after use/i);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("nominal activity temporal ownership", () => {
  it.each([
    ["Avoid washing after use", "Avoid washing after use", AdviceRelation.After, "washing", "use"],
    ["Avoid washing before use", "Avoid washing before use", AdviceRelation.Before, "washing", "use"],
    ["Avoid washing for 30 minutes", "Avoid washing for 30 minutes", AdviceRelation.For, "washing", null],
    ["Refrain from driving after dialysis", "Avoid driving after dialysis", AdviceRelation.After, "driving-activity", "dialysis-procedure"],
    ["Refrain from use after dialysis", "Avoid use after dialysis", AdviceRelation.After, "use", "dialysis-procedure"]
  ] as const)("retains the selected nominal and its distinct adjunct: %s", (source, expected, relation, nominal, adjunct) => {
    const frames = parseInstructionActions(source);
    expect(frames).toHaveLength(1);
    expect(frames[0].predicate.lemma).toBe("avoid");
    const selected = frames[0].args.find(arg => arg.conceptId === nominal);
    expect(selected).toMatchObject({ role: AdviceArgumentRole.Activity, conceptId: nominal });
    expect(selected?.relation).toBeUndefined();
    if (adjunct) expect(frames[0].args.find(arg => arg.conceptId === adjunct))
      .toMatchObject({ role: AdviceArgumentRole.Activity, conceptId: adjunct, relation });
    else expect(frames[0].args.find(arg => arg.role === AdviceArgumentRole.Duration))
      .toMatchObject({ relation, quantity: { value: 30, unit: "min" } });
    expect(realizeInstructionAction(frames[0], "en")).toBe(expected);
    const parsed = parsePublicSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(expected);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("coordinated procedure activity relations", () => {
  it.each([
    { source: "Wash hands before and after use.", concept: "use", label: "use" },
    { source: "Wash hands before use and after use.", concept: "use", label: "use" },
    { source: "ล้างมือก่อนและหลังใช้ยา.", concept: "use", label: "use" },
    { source: "ล้างมือก่อนใช้ยาและหลังใช้ยา.", concept: "use", label: "use" },
    { source: "Wash hands before and after dialysis.", concept: "dialysis-procedure", label: "dialysis" },
    { source: "Wash hands before dialysis and after dialysis.", concept: "dialysis-procedure", label: "dialysis" },
  ])("retains both complete registered event relations in $source", ({ source, concept, label }) => {
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    const wash = clause.instructionGraph?.actions.find(action => action.predicate.lemma === "wash");
    expect(wash).toBeDefined();
    const activities = wash!.args.filter(arg => arg.conceptId === concept);
    expect(activities.map(arg => [arg.role, arg.relation]))
      .toEqual([[AdviceArgumentRole.Activity, AdviceRelation.Before], [AdviceArgumentRole.Activity, AdviceRelation.After]]);
    expect(wash!.args.some(arg => arg.role === AdviceArgumentRole.Time && /^(and|และ)$/u.test(arg.text))).toBe(false);
    for (const arg of activities) {
      expect(arg.span).toBeDefined();
      expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    }
    expect(clause.schedule?.activityTiming).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text.split("before " + label)).toHaveLength(2);
      expect(text.split("after " + label)).toHaveLength(2);
      expect(text.split("wash ")).toHaveLength(2);
    }
  });

  it.each(["before and after clinic event", "before clinic event and after clinic event"])(
    "composes the caller's complete registered activity: %s", tail => {
      const options: import("../src/types").ParseOptions = { instructionConceptMap: {
        zovu: { code: "opaque-clinic-event", role: AdviceArgumentRole.Activity,
          display: "clinic event", aliases: ["clinic event"] },
      } };
      const parsed = parsePublicSig("Wash hands " + tail + ".", options);
      const wash = parsed.meta.canonical.clauses[0].instructionGraph?.actions.find(action => action.predicate.lemma === "wash");
      expect(wash?.args.filter(arg => arg.conceptId === "opaque-clinic-event").map(arg => arg.relation))
        .toEqual([AdviceRelation.Before, AdviceRelation.After]);
    }
  );

  it.each(["Wash hands before and after use.", "ล้างมือก่อนและหลังใช้ยา."])(
    "keeps the procedure relations out of the primary medication schedule: %s", advice => {
      const parsed = parsePublicSig("Take 1 tablet daily. " + advice);
      const clause = parsed.meta.canonical.clauses[0];
      expect(clause.dose).toMatchObject({ value: 1, unit: "tab" });
      expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(clause.schedule?.activityTiming).toBeUndefined();
      const retained = (result: typeof parsed) => {
        expect(result.meta.leftoverText || "").toBe("");
        const wash = result.meta.canonical.clauses.flatMap(item => item.instructionGraph?.actions ?? [])
          .find(action => action.predicate.lemma === "wash");
        expect(wash?.args.filter(arg => arg.role === AdviceArgumentRole.Activity).map(arg => arg.relation))
          .toEqual([AdviceRelation.Before, AdviceRelation.After]);
      };
      retained(parsed);
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const course = importCanonicalCourse(input);
        expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
        const generated = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(generated).toMatch(/before (?:use )?and after use/u);
        const reparsed = parsePublicSig(generated, { locale: "en" });
        retained(reparsed);
        expect(reparsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
        expect(reparsed.meta.canonical.clauses[0].schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(calculateTotalUnits({ dosage: input, from: "2026-12-05T00:00:00Z",
          orderedAt: "2026-12-05T00:00:00Z", timeZone: "UTC", durationValue: 2,
          durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(2);
      }
    }
  );

  it.each([
    { source: "Wash hands before use.", expected: "Wash hands before use." },
    { source: "Wash hands after use.", expected: "Wash hands after use." },
    { source: "ล้างมือก่อนใช้ยา.", expected: "Wash the hand before use." },
    { source: "ล้างมือหลังใช้ยา.", expected: "Wash the hand after use." },
  ])("retains an existing single relation: $source", ({ source, expected }) => {
    const parsed = parsePublicSig(source);
    expect(formatSig(parsed.fhirNext, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe(expected);
  });
});

describe("next-day persistence ownership", () => {
  it.each([
    ["Causes drowsiness which may continue the next day", true],
    ["Causes drowsiness the next day", false]
  ] as const)("preserves the next-day source without inventing persistence: %s", (effect, persistence) => {
    const warning = effect + "; if affected, do not drive or operate machinery; avoid alcohol";
    const instructions = parseAdditionalInstructions(warning, { start: 0, end: warning.length });
    if (!persistence) {
      expect(instructions.some(row => row.coding?.code === "418071006")).toBe(false);
      expect(matchComposedAdviceCodings(instructions.flatMap(row => row.frames))
        .some(definition => definition.coding?.code === "418071006")).toBe(false);
    }
    const source = "Take 1 tablet daily. " + warning + ".";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].additionalInstruction ?? [];
      if (!persistence) expect(rows.some(row => row.coding?.some(coding => coding.code === "418071006"))).toBe(false);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(effect.slice("Causes ".length));
      const dosage = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(dosage.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1 });
      expect(dosage.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("admitted onset-only warning graphs", () => {
  it.each(["r5", "r6"] as const)("does not certify persistence from an admitted %s onset frame", version => {
    const source = "Take 1 tablet daily. Causes drowsiness the next day; if affected, do not drive or operate machinery; avoid alcohol.";
    const span = (text: string) => ({ start: source.indexOf(text), end: source.indexOf(text) + text.length });
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      primaryAdministrationSpan: span("Take 1 tablet daily"), actions: [
        { force: AdviceForce.Warning, predicate: { lemma: "cause", semanticClass: "effect" },
          args: [{ role: AdviceArgumentRole.Object, text: "drowsiness", conceptId: "drowsiness" },
            { role: AdviceArgumentRole.Time, text: "next day", conceptId: "next_day" }],
          sourceText: "Causes drowsiness the next day", span: span("Causes drowsiness the next day") },
        { force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
          predicate: { lemma: "drive", semanticClass: "activity" }, relation: AdviceRelation.If,
          args: [{ role: AdviceArgumentRole.Object, text: "or operate machinery" },
            { role: AdviceArgumentRole.Free, text: "affected" }],
          sourceText: "if affected, do not drive or operate machinery", span: span("if affected, do not drive or operate machinery") },
        { force: AdviceForce.Warning, predicate: { lemma: "avoid", semanticClass: "avoidance" },
          args: [{ role: AdviceArgumentRole.Substance, text: "alcohol", conceptId: "alcohol" }],
          sourceText: "avoid alcohol", span: span("avoid alcohol") }
      ] };
    const row = { text: source, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], extension: [buildInstructionGraphExtension(graph)!] };
    const current = version === "r5" ? [row] : { renderedInstruction: source, step: [{ component: [row] }] };
    const saved = JSON.stringify(current), native = importCanonicalCourse(current), projected = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const retained = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(retained.actions[0].args).toMatchObject(graph.actions[0].args);
      const wire = projectCanonicalCourse(course);
      const codes = (wire.fhir[0].additionalInstruction ?? []).flatMap(item => item.coding?.map(coding => coding.code) ?? []);
      expect(codes).not.toContain("418071006");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("drowsiness");
      expect(en.toLowerCase()).toContain("next day");
      expect(en.toLowerCase()).not.toContain("may continue");
      expect(wire.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(wire.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(JSON.stringify(input)).toBe(before);
      const composed = matchComposedAdviceCodings(retained.actions).map(definition => definition.coding?.code);
      expect(composed).not.toContain("418071006");
    }
    expect(JSON.stringify(current)).toBe(saved);
  });
});

describe("selected next-day persistence wording", () => {
  it.each([
    "Causes drowsiness which may continue the next day; if affected, do not drive or operate machinery; avoid alcohol",
    "ทำให้ง่วงซึมซึ่งอาจต่อเนื่องถึงวันถัดมา; ห้ามขับขี่ยานพาหนะหรือทำงานกับเครื่องจักรหากมีอาการ; หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์"
  ])("retains the complete registered persistence warning: %s", source => {
    const rows = parseAdditionalInstructions(source, { start: 0, end: source.length });
    expect(rows).toHaveLength(1);
    expect(rows[0].coding).toMatchObject({ system: SNOMED_SYSTEM, code: "418071006" });
  });

  it.each(["r5", "r6"] as const)("retains an explicitly selected persistence code beside its admitted %s graph", version => {
    const source = "Causes drowsiness which may continue the next day; if affected, do not drive or operate machinery; avoid alcohol";
    const frames = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, "418071006", source)!;
    const graph: CanonicalInstructionGraph = { actions: frames, sourceText: source, sourceLocale: "en" };
    const selected = { id: "selected-next-day-warning", text: source,
      coding: [{ system: SNOMED_SYSTEM, code: "418071006" }],
      extension: [{ url: "urn:clinic:warning-note", valueString: "Retain selected persistence meaning" }] };
    const row = { text: source, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], additionalInstruction: [selected],
      extension: [buildInstructionGraphExtension(graph)!] };
    const current = version === "r5" ? [row] : { renderedInstruction: source, step: [{ component: [row] }] };
    const saved = JSON.stringify(current), native = importCanonicalCourse(current), first = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(first.fhir)), JSON.parse(JSON.stringify(first.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      expect(course.stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args).toMatchObject(frames[0].args);
      for (const output of [projected.fhir[0], projected.fhirNext.step![0].component[0]]) {
        expect(output.additionalInstruction).toContainEqual(selected);
        expect(output.doseAndRate).toEqual(row.doseAndRate);
        expect(output.timing?.repeat).toEqual(row.timing.repeat);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("drowsiness which may continue the next day");
      // The supplied complete graph wording remains authoritative; code-only stock translation is tested separately.
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(current)).toBe(saved);
  });
});


describe("empty-stomach instruction polarity and action ownership", () => {
  it.each([
    ["Avoid taking on an empty stomach", "avoid", AdvicePolarity.Affirm],
    ["Avoid an empty stomach", "avoid", AdvicePolarity.Affirm],
    ["Do not take on an empty stomach", "take", AdvicePolarity.Negate]
  ] as const)("does not turn %s into positive empty-stomach advice", (source, lemma, polarity) => {
    const rows = parseAdditionalInstructions(source, { start: 0, end: source.length });
    expect(rows).toHaveLength(1);
    expect(rows[0].coding?.code).not.toBe("717154004");
    expect(rows[0].frames[0].predicate.lemma).toBe(lemma);
    expect(rows[0].frames[0].polarity ?? AdvicePolarity.Affirm).toBe(polarity);
    expect(rows[0].text).not.toBe("Take on an empty stomach");
  });
  it.each(["Take on an empty stomach", "On an empty stomach"])("retains the positive instruction %s", source => {
    const rows = parseAdditionalInstructions(source, { start: 0, end: source.length });
    expect(rows[0].coding?.code).toBe("717154004");
    expect(rows[0].frames[0]).toMatchObject({
      predicate: { lemma: "take", semanticClass: "administration" }, relation: AdviceRelation.On
    });
  });
});

describe("coordinated instruction source coordinates", () => {
  it.each([" ", "  ", "\t", " \t  "])("retains authored offsets across %j whitespace", whitespace => {
    const source = "do not crush" + whitespace + "or" + whitespace + "chew";
    const instructions = parseAdditionalInstructions(source, { start: 0, end: source.length });
    const frames = instructions.flatMap(row => row.frames);
    expect(frames.map(frame => frame.predicate.lemma)).toEqual(["crush", "chew"]);
    for (const frame of frames) {
      expect(frame.polarity).toBe(AdvicePolarity.Negate);
      expect(frame.span).toBeDefined();
      expect(source.slice(frame.span!.start, frame.span!.end)).toBe(frame.sourceText);
    }
    expect(frames[1].sourceText).toBe("chew");
    expect(frames[1].span).toEqual({ start: source.lastIndexOf("chew"), end: source.length });
  });
});


describe("negated meal compound ownership boundaries", () => {
  const options: ParseOptions = { instructionConceptMap: {
    "recovery meal": { code: "clinic-recovery-meal", role: AdviceArgumentRole.MealState, display: "recovery meal" }
  } };

  it.each([
    ["breakfast, a recovery meal", "meal"],
    ["a recovery meal, breakfast", "breakfast"]
  ] as const)("retains caller meal-state scope in both list positions: %s", (list, lastWord) => {
    const source = "Take 1 tablet daily without " + list;
    const tokens = lexInput(source, options);
    const separator = tokens.findIndex(token => token.original === ",");
    const last = tokens.findIndex(token => token.original === lastWord);
    const consumed = new Set([tokens.find(token => token.original === "recovery")!.index]);
    expect(isNegatedEventListSeparator(tokens, separator, undefined, options, source)).toBe(true);
    expect(isNegatedEventComplement(tokens, last, undefined, options, source)).toBe(true);
    expect(isNegatedEventComplement(tokens, last, consumed, options, source)).toBe(false);

    const parsed = parsePublicSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toMatch(/without[^.]*breakfast/iu);
      expect(preview).toMatch(/without[^.]*recovery meal/iu);
    }
  });

  it("respects a caller reclassification of a stock meal compound", () => {
    const source = "without a light meal";
    const override: ParseOptions = { instructionConceptMap: {
      "light meal": { code: "clinic-light-meal", role: AdviceArgumentRole.Substance, display: "light meal" }
    } };
    const tokens = lexInput(source);
    const last = tokens.findIndex(token => token.original === "meal");
    expect(isNegatedEventComplement(tokens, last)).toBe(true);
    // The caller's Substance daughter remains a negative accompaniment, while
    // the chart retains its selected role instead of the stock MealState.
    expect(isNegatedEventComplement(tokens, last, undefined, override, source)).toBe(true);
    expect(eventChart(tokens, undefined, override, source).best?.synsem.cont.eventSelections?.[0].daughters[0].nominal.argument)
      .toMatchObject({ role: AdviceArgumentRole.Substance, conceptId: "clinic-light-meal" });
  });

  it.each(["light", "meal", "breakfast"])("does not inherit through consumed %s", consumed => {
    const tokens = lexInput("without breakfast or a light meal");
    const last = tokens.findIndex(token => token.original === "meal");
    const consumedToken = tokens.find(token => token.original === consumed)!;
    expect(isNegatedEventComplement(tokens, last)).toBe(true);
    expect(isNegatedEventComplement(tokens, last, new Set([consumedToken.index]))).toBe(false);
  });
  it.each([
    ["without breakfast; a light meal", "meal"],
    ["without breakfast or immediately", "immediately"]
  ])("keeps an independent event boundary in %s", (source, word) => {
    const tokens = lexInput(source);
    expect(isNegatedEventComplement(tokens, tokens.findIndex(token => token.original === word))).toBe(false);
  });
});


describe("meal advice predicate identity family", () => {
  const positiveCodes = ["225758001", "311504000", "311500009", "717154004"];
  const avoidance = ["with", "after", "before"].flatMap(relation =>
    ["food", "meals"].flatMap(meal => ["", "taking "].map(action => "Avoid " + action + relation + " " + meal)));
  it.each(avoidance)("keeps %s as avoidance", source => {
    const rows = parseAdditionalInstructions(source, { start: 0, end: source.length });
    expect(rows).toHaveLength(1);
    expect(positiveCodes).not.toContain(rows[0].coding?.code);
    expect(rows[0].frames[0].predicate.semanticClass).toBe("avoidance");
    expect(rows[0].text.toLowerCase()).toContain("avoid");
  });
  it.each([
    ["with", undefined], ["after", "225758001"], ["before", "311500009"]
  ])("retains affirmative administration %s food", (relation, code) => {
    for (const verb of ["", "Take ", "Swallow "]) {
      const source = verb + relation + " food";
      const rows = parseAdditionalInstructions(source, { start: 0, end: source.length });
      expect(rows[0].coding?.code).toBe(code);
      expect(["administration", "ingest"]).toContain(rows[0].frames[0].predicate.semanticClass);
      if (relation === "with") {
        expect(rows[0].frames[0].relation).toBe(AdviceRelation.With);
        expect(rows[0].text.toLowerCase()).not.toContain("or after");
        expect(matchComposedAdviceCodings(rows[0].frames).map(definition => definition.coding?.code))
          .not.toContain("311504000");
      }
    }
  });
  it.each(["Take with or after food", "With or after food", "รับประทานพร้อมหรือหลังอาหาร"])(
    "retains the complete registered alternative %s without a one-WITH template", source => {
      const rows = parseAdditionalInstructions(source, { start: 0, end: source.length });
      expect(rows).toHaveLength(1);
      expect(rows[0].coding?.code).toBe("311504000");
      // The parser may retain a frame from the complete authored phrase;
      // the Coding recovery template itself must never invent one WITH frame.
      expect(rows[0].frames.every(frame => frame.sourceText === source)).toBe(true);
      expect(["Take with or after food", source]).toContain(rows[0].text);
      expect(buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, "311504000", source)).toEqual([]);
      const parsed = parsePublicSig("Take 1 tablet daily. " + source);
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        // The complete alternative is advice, not a strict after-food schedule.
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        expect(english).toContain("with or after food");
        expect(english.split("with or after food")).toHaveLength(2);
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(thai).toContain("พร้อมหรือหลังอาหาร");
        expect(thai.split("พร้อมหรือหลังอาหาร")).toHaveLength(2);
      }
    }
  );
  it("does not equate separate WITH and AFTER directions with an alternative", () => {
    const frames = ["Swallow with food", "Swallow after food"].flatMap(source =>
      parseAdditionalInstructions(source, { start: 0, end: source.length }).flatMap(row => row.frames));
    expect(frames).toHaveLength(2);
    expect(matchComposedAdviceCodings(frames).map(definition => definition.coding?.code))
      .not.toContain("311504000");
  });
  it("retains the dose, daily cadence and single food relation in an ordinary administration", () => {
    const parsed = parsePublicSig("Swallow 1 tablet with food daily");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose?.value).toBe(1);
    expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(clause.additionalInstructions?.map(row => row.coding?.code) ?? []).not.toContain("311504000");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toMatch(/with (?:food|meals)/u);
      expect(text).not.toContain("or after");
    }
  });
  it("keeps an independently meal-relative activity as activity", () => {
    const source = "Lie down after meals";
    const rows = parseAdditionalInstructions(source, { start: 0, end: source.length });
    // This standalone source is not admitted by the advice parser. The typed
    // activity nevertheless must not match an affirmative administration code.
    expect(rows).toEqual([]);
    const template = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, "225758001")![0];
    const activity: AdviceFrame = { ...template,
      predicate: { lemma: "lie down", semanticClass: "activity" } };
    expect(matchComposedAdviceCodings([activity]).map(definition => definition.coding?.code))
      .not.toContain("225758001");
  });
  it.each(["with", "after", "before"])("preserves independent avoidance %s food across public views", relation => {
    const parsed = parsePublicSig("Take 1 tablet daily; avoid taking " + relation + " food");
    for (const input of [parsed.meta.canonical.course,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(new RegExp("avoid.*" + relation + ".*food", "i"));
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("quantified relation source retention", () => {
  it.each(["30 minutes before a light meal", "1.5 hours after a light meal", "2 days before meals"])(
    "does not discard a temporal quantity to manufacture relation advice: %s", source => {
      const instructions = parseAdditionalInstructions(source, { start: 0, end: source.length }, {
        defaultPredicate: "take", defaultForce: AdviceForce.Instruction, allowFreeTextFallback: true
      });
      expect(instructions).toEqual([{ text: source, frames: [] }]);
      const row = { additionalInstruction: [{ text: source }] }, saved = JSON.stringify(row);
      for (const locale of ["en", "th"]) expect(formatSig(row, "long", { locale })).toContain(source);
      expect(JSON.stringify(row)).toBe(saved);
    });
  it("keeps complete unquantified relation advice typed", () => {
    const source = "after a light meal";
    const instructions = parseAdditionalInstructions(source, { start: 0, end: source.length });
    expect(instructions[0].frames).toHaveLength(1);
    expect(instructions[0].frames[0]).toMatchObject({ relation: AdviceRelation.After,
      args: [{ role: AdviceArgumentRole.MealState, conceptId: "light_meal" }] });
  });
});

describe("registered Thai empty-stomach wording", () => {
  it("shares exact compound identity across one canonical token and two source tokens", () => {
    const original = lexInput("empty stomach"), localized = lexInput("ขณะท้องว่าง", { locale: "th" });
    expect(localized).toHaveLength(1);
    expect(localized[0].canonical).toBe("empty stomach");
    for (const tokens of [original, localized]) {
      expect(resolveCompoundAdviceNominalAt(tokens, 0)).toMatchObject({
        end: tokens.length, argument: { role: AdviceArgumentRole.MealState, conceptId: "empty_stomach" }
      });
      expect(resolveCompoundAdviceNominalEndingAt(tokens, tokens.length)).toMatchObject({
        start: 0, argument: { role: AdviceArgumentRole.MealState, conceptId: "empty_stomach" }
      });
    }
    for (const canonical of ["clinic empty stomach", "stomach"]) {
      const unselected = [{ ...localized[0], canonical }];
      expect(resolveCompoundAdviceNominalAt(unselected, 0)).toBeUndefined();
      expect(resolveCompoundAdviceNominalEndingAt(unselected, 1)).toBeUndefined();
    }
  });
  const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
  it.each([
    "รับประทาน 1 เม็ด ขณะท้องว่าง วันละครั้ง",
    "รับประทาน 1 เม็ด ท้องว่าง วันละครั้ง",
    "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันทีขณะท้องว่าง วันละครั้ง",
    "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที ขณะท้องว่าง วันละครั้ง",
    "ละลาย 1 เม็ดในน้ำ แล้วดื่มขณะท้องว่างทันที วันละครั้ง"
  ])("keeps the registered meal state and independent cadence: %s", source => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    expect(parseInstructionActions(source).flatMap(frame => frame.args))
      .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.MealState, conceptId: "empty_stomach" }));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      expect(projectCanonicalCourse(course).fhir[0].site).toBeUndefined();
      expect(nextDueDoses(input, { ...timing, limit: 2 }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("empty stomach");
      expect(en).not.toContain("abdomen");
      expect(th).toContain("ท้องว่าง");
      expect(th.split("ท้องว่าง")).toHaveLength(2);
      if (source.startsWith("ละลาย")) {
        expect(en).toContain("dissolve");
        expect(en).toContain("immediately");
        expect(th).toContain("ละลาย");
        expect(th).toContain("ทันที");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps a complete caller-selected meal-state interpretation ahead of stock wording", () => {
    const source = "รับประทาน ขณะท้องว่าง";
    const options = { instructionConceptMap: {
      "ขณะท้องว่าง": { code: "clinic-meal-state", display: "Clinic selected meal state",
        role: AdviceArgumentRole.MealState, i18n: { th: "ข้อความที่คลินิกเลือก" } }
    } };
    const before = JSON.stringify(options);
    const frames = parseInstructionActions(source, 0, options);
    expect(frames.flatMap(frame => frame.args)).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.MealState, conceptId: "clinic-meal-state",
      i18n: expect.objectContaining({ th: "ข้อความที่คลินิกเลือก" })
    }));
    expect(frames.flatMap(frame => frame.args).some(argument => argument.conceptId === "empty_stomach")).toBe(false);
    const supplied = parsePublicSig("รับประทาน 1 เม็ด ขณะท้องว่าง วันละครั้ง", options);
    expect(projectCanonicalCourse(supplied.meta.canonical.course!).fhir.flatMap(row =>
      row.additionalInstruction ?? []).flatMap(instruction => instruction.coding ?? [])
      .some(coding => coding.code === "717154004")).toBe(false);
    expect(JSON.stringify(options)).toBe(before);
  });

  it("keeps a complete provider nominal ahead of contained local Time and MealState", () => {
    const text = "ทันทีขณะท้องว่าง", source = "ดื่ม" + text;
    const options = { instructionConceptMap: { [text]: {
      code: "clinic-mixture", display: "Clinic mixture", role: AdviceArgumentRole.Substance,
      i18n: { th: "ส่วนผสมที่คลินิกเลือก" }
    } } };
    const original = JSON.stringify(options), frames = parseInstructionActions(source, 0, options);
    expect(frames.flatMap(frame => frame.args)).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Substance, conceptId: "clinic-mixture", text
    }));
    expect(frames.flatMap(frame => frame.args).some(argument =>
      argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.MealState)).toBe(false);
    expect(JSON.stringify(options)).toBe(original);
  });

  it("keeps ordinary abdominal anatomy as an administration site", () => {
    const source = "ทา 1 กรัมที่หน้าท้อง วันละครั้ง";
    const parsed = parsePublicSig(source);
    expect(projectCanonicalCourse(parsed.meta.canonical.course!).fhir[0].site?.coding?.[0]?.code).toBe("302553009");
    expect(parseInstructionActions(source).flatMap(frame => frame.args)
      .some(argument => argument.role === AdviceArgumentRole.MealState)).toBe(false);
    expect(parsed.meta.canonical.course?.instruction).toBe(source);
  });
});


describe("compiled doseless default directions", () => {

  it.each(["unknown", "bare", "explicit", "unknown-authored"])(
    "respects the independently supplied advice namespace (%s)", kind => {
    const unknown = { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] };
    const declaredUnknown = kind.startsWith("unknown");
    const authored = kind === "unknown-authored" ? "Follow the clinician plan" : undefined;
    const coding = { code: "420162004", ...(declaredUnknown ? { _system: unknown } : {}),
      ...(kind === "explicit" ? { system: SNOMED_SYSTEM } : {}) };
    const row = {
      route: { coding: [{ system: SNOMED_SYSTEM, code: RouteCode["Topical route"] }] },
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      additionalInstruction: [{ coding: [coding], ...(authored ? { text: authored } : {}) }]
    };
    const input: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    const saved = structuredClone(input);
    for (const locale of ["en", "th"]) {
      const options = { locale, realizationMode: "normalized" as const };
      const imported = fromFhir(input, options);
      for (const result of [imported.items[0], fromFhirDosage(row, options)]) {
        const selected = result.meta.canonical.clauses[0].additionalInstructions?.[0];
        expect(selected?.coding?._system).toEqual(declaredUnknown ? unknown : undefined);
        expect(Boolean(selected?.frames?.length)).toBe(!declaredUnknown);
        const wording = locale === "en" ? "thin layer" : "บางๆ";
        if (declaredUnknown) expect(result.longText).not.toContain(wording);
        else expect(result.longText).toContain(wording);
        expect(result.longText).toContain(locale === "en" ? "once daily" : "วันละครั้ง");
        if (authored) expect(result.longText).toContain(authored);
      }
      expect(imported.fhirNext.step[0].component[0].additionalInstruction).toEqual(row.additionalInstruction);
    }
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(administrationHasAmountFacts(member)).toBe(!declaredUnknown);
    expect(input).toEqual(saved);
  });

  it("retains independently owned advice frames beside an unresolved coding namespace", () => {
    const source = "Apply a thin layer";
    const actions = parseInstructionActions(source);
    const graph = buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions })!;
    const input: FhirR6DosageInstruction = { step: [{ component: [{
      route: { coding: [{ system: SNOMED_SYSTEM, code: RouteCode["Topical route"] }] },
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      additionalInstruction: [{ coding: [{ code: "420162004", _system: { extension: [{
        url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
      }] } }], extension: [graph] }]
    }] }] };
    const saved = structuredClone(input), result = fromFhir(input, { locale: "en", realizationMode: "normalized" });
    expect(result.items[0].meta.canonical.clauses[0].additionalInstructions?.[0]?.frames)
      .toEqual(parseInstructionGraphExtension([graph])!.actions);
    expect(result.longText).toContain("thin layer");
    expect(result.fhirNext.step[0].component[0].additionalInstruction).toEqual(input.step[0].component[0].additionalInstruction);
    expect(input).toEqual(saved);
  });

  it.each([false, true])("retains graphless thin-layer advice with local coding first=%s", localFirst => {
    const local = { system: "urn:clinic:advice", code: "clinic-thin", id: "local-advice" };
    const thin = { system: SNOMED_SYSTEM, code: "420162004", id: "registered-advice" };
    const instruction = { coding: localFirst ? [local, thin] : [thin, local] };
    const input: FhirR6DosageInstruction = { step: [{ component: [{
      route: { coding: [{ system: SNOMED_SYSTEM, code: RouteCode["Topical route"] }] },
      timing: { repeat: { frequency: 1, period: 1, periodUnit: "d" } },
      additionalInstruction: [instruction]
    }] }] };
    const saved = structuredClone(input), native = importCanonicalCourse(input), projected = projectCanonicalCourse(native);
    for (const dosage of [native, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const course = importCanonicalCourse(dosage), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const preview = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(preview).toContain("thin layer");
      expect(preview).toContain("once daily");
      const wire = projectCanonicalCourse(course);
      for (const row of [wire.fhir[0], wire.fhirNext.step[0].component[0]]) {
        const retained = row.additionalInstruction?.find(item => item.coding?.some(coding => coding.code === local.code));
        expect(retained?.coding).toEqual(instruction.coding);
        expect(row.doseAndRate?.some(amount => amount.doseQuantity || amount.doseRange) ?? false).toBe(false);
      }
    }
    expect(input).toEqual(saved);
  });

  it.each([
    { source: "Apply gently to lesion twice daily", en: "Apply the medication twice daily to the lesion. Apply gently.",
      th: "ทาเบาๆ บริเวณรอยโรค วันละ 2 ครั้ง." },
    { source: "Apply sunscreen daily", en: "Apply sunscreen topically once daily.", th: "ทากันแดดวันละครั้ง." },
    { source: "Use shampoo daily", en: "Use shampoo topically once daily.", th: "สระวันละครั้ง." }
  ])("realizes the fully parsed $source once in native and fresh wire views", fixture => {
    const parsed = parsePublicSig(fixture.source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(fixture.en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(fixture.th);
    }
  });

  it.each(["after the clinic bell", "xyzword"])("retains the opaque %s direction beside the understood application", tail => {
    const parsed = parsePublicSig("Apply gently to lesion twice daily " + tail);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(tail);
      expect(text).toContain("รอยโรค");
      expect(text).toContain("2 ครั้ง");
    }
  });

  it.each([false, true])("keeps independently supplied directions with structured application=%s", structured => {
    const text = "Apply with the clinic instrument";
    const row = { text, ...(structured ? { method: { text: "Apply" },
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } } } : {}) };
    for (const input of [[row], { step: [{ component: [row] }] }]) {
      const native = importCanonicalCourse(input);
      const fresh = projectCanonicalCourse(native);
      for (const view of [native, JSON.parse(JSON.stringify(fresh.fhir)), JSON.parse(JSON.stringify(fresh.fhirNext))]) {
        const rendered = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
        expect(rendered).toContain(text);
        if (structured) expect(rendered).toContain("2 ครั้ง");
        else expect(rendered).toBe(text);
      }
    }
  });

  it("keeps the parser's custom long wording beside its compiled application", () => {
    const source = "Apply gently to lesion twice daily";
    const text = "Use the green clinic applicator before the first application";
    let calls = 0;
    const parsed = parsePublicSig(source, { i18n: { formatLong: context => {
      calls++;
      expect(context.defaultText).toBe("Apply the medication twice daily to the lesion. Apply gently.");
      return text;
    } } });
    expect(calls).toBe(1);
    expect(parsed.longText).toBe(text);
    const native = parsed.meta.canonical.course!;
    expect(formatSig(native, "long", { locale: "th", realizationMode: "normalized" })).toContain(text);
    let renderingCalls = 0;
    expect(formatSig(native, "long", { locale: "th", realizationMode: "normalized", i18n: {
      formatLong: () => { renderingCalls++; return "Clinic reviewed."; }
    } })).toBe("Clinic reviewed.");
    expect(renderingCalls).toBe(1);
  });
});


describe("complete registered advice before generic action fallback", () => {
  it.each(["use minimal", "use little at a time", "apply minimal"])(
    "keeps the declared sparing qualifier beside the selected regimen: %s", tail => {
      const source = "Apply 1 g daily; " + tail, parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
        expect(rows).toHaveLength(1);
        expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
        expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        const qualifiers = rows[0].additionalInstruction?.filter(instruction =>
          instruction.coding?.some(coding => coding.code === "420883007"));
        expect(qualifiers).toHaveLength(1);
        const normalized = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(normalized).toBe("Apply 1 g topically once daily. Apply sparingly.");
        // The separately authored registered qualifier keeps its own selected
        // action in Thai, just as the English realization above does.
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe("ทาครั้งละ 1 g บริเวณผิวหนัง วันละครั้ง. ใช้เพียงเล็กน้อย.");
        expect(qualifiers?.[0].extension?.some(extension =>
          extension.extension?.some(field => field.url === "attachment" && field.valueCode === "independent"))).toBe(true);
        expect(normalized.toLowerCase()).not.toContain("use minimal");
        expect(normalized.toLowerCase()).not.toContain("a time a small amount");
        expect(course.instruction).toBe(source);
      }
    });

  it.each(["1 g", "a small amount"])("retains the typed dose proof in a fronted condition: %s", amount => {
    const source = "If rash, apply " + amount, parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeededFor?.[0].coding?.[0].code).toBe("271807003");
      if (amount === "1 g") expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
      else expect(rows[0].additionalInstruction?.some(instruction =>
        instruction.coding?.some(coding => coding.code === "769398002"))).toBe(true);
      expect(course.instruction).toBe(source);
    }
  });

  it.each(["do not use minimal", "use minimal force", "if rash develops, use minimal"])(
    "does not convert a negative, extended or conditional source to unqualified sparing advice: %s", tail => {
      const source = "Apply 1 g daily; " + tail, parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
        expect(rows.some(row => row.additionalInstruction?.some(instruction =>
          instruction.coding?.some(coding => coding.code === "420883007")))).toBe(false);
        expect(course.instruction).toBe(source);
      }
    });
});


describe("registered advice respects the selected action provider", () => {
  it.each([
    { name: "caller use", surface: "use", code: "clinic-use", adviceClauseHead: false },
    { name: "caller advice head", surface: "use", code: "clinic-use", adviceClauseHead: true },
    { name: "caller stock head code", surface: "use", code: "use", adviceClauseHead: false },
    { name: "caller stock template code", surface: "use", code: "apply", adviceClauseHead: false },
    { name: "caller declared alias", surface: "clinic", code: "clinic-use", adviceClauseHead: false }
  ])("preserves $name before a registered nominal", ({ surface, code, adviceClauseHead }) => {
    const definition: MedicationInstructionActionInput = {
      code, display: "Clinic use", semanticClass: "procedure", adviceClauseHead,
      aliases: surface === "clinic" ? ["use"] : undefined,
      i18n: { en: "Clinic use", th: "ใช้ตามคลินิก" }, realizer: "object-time",
      realizerConfig: { locales: { en: { finiteUnmodalLabel: "Perform clinic use" } } },
      coding: { system: "urn:clinic:actions", code: "clinic-use", display: "Clinic use" }
    };
    const options: ParseOptions = { instructionActionMap: { [surface]: definition } };
    const savedOptions = JSON.stringify(options), tail = "use minimal";
    const expectedPredicate = {
      lemma: code, semanticClass: definition.semanticClass, display: definition.display,
      i18n: definition.i18n, realizer: definition.realizer, realizerConfig: definition.realizerConfig,
      codings: [definition.coding]
    };
    const actions = parseInstructionActions(tail, 0, options);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate).toMatchObject(expectedPredicate);
    const expectedArgument = { role: AdviceArgumentRole.Object, text: "minimal", normalized: "minimal" };
    expect(actions[0].args).toEqual([{ ...expectedArgument, span: { start: 4, end: 11 } }]);
    expect(actions[0].sourceText).toBe(tail);

    const source = "Take 1 tablet daily; " + tail, parsed = parsePublicSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      expect(graph.actions[0].predicate).toMatchObject(expectedPredicate);
      expect(graph.actions[0].args).toMatchObject([{
        ...expectedArgument, span: { start: source.indexOf("minimal"), end: source.length }
      }]);
      const argument = graph.actions[0].args[0];
      expect(argument.conceptId).toBeUndefined();
      expect(argument.quantity).toBeUndefined();
      expect(argument.coding).toBeUndefined();
      expect(argument.codings ?? []).toHaveLength(0);
      expect(graph.actions[0].sourceText).toBe(tail);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(rows[0].additionalInstruction?.some(instruction =>
        instruction.coding?.some(coding => coding.code === "420883007")) ?? false).toBe(false);
      expect(formatSig(input, "long", { ...options, locale: "en", realizationMode: "normalized" }))
        .toContain("minimal");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(options)).toBe(savedOptions);
  });

  it("keeps stock advice when the caller map selects an unrelated action", () => {
    const source = "Apply 1 g daily; use minimal";
    const options: ParseOptions = { instructionActionMap: {
      examine: { code: "clinic-examine", display: "Examine", semanticClass: "procedure" }
    } };
    const savedOptions = JSON.stringify(options), parsed = parsePublicSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(rows[0].additionalInstruction?.filter(instruction =>
        instruction.coding?.some(coding => coding.code === "420883007"))).toHaveLength(1);
      const action = course.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
      expect(action.predicate).toMatchObject({ lemma: "apply", semanticClass: "administration" });
      expect(action.args).toMatchObject([{ role: AdviceArgumentRole.Amount, text: "sparingly", normalized: "sparingly" }]);
      expect(action.args[0].quantity).toBeUndefined();
      expect(course.instruction).toBe(source);
    }
    expect(JSON.stringify(options)).toBe(savedOptions);
  });
});

describe("independent meal-state advice composition", () => {
  it("keeps a complete caller-selected meal state ahead of contained stock events", () => {
    const phrase = "breakfast 30 minutes empty stomach";
    const options = { instructionConceptMap: { [phrase]: {
      code: "clinic-meal", role: AdviceArgumentRole.MealState,
      display: "Clinic selected meal state", i18n: { th: "ข้อความอาหารที่เลือก" }
    } } };
    const saved = JSON.stringify(options);
    const args = parseInstructionActions("Take 1 tablet before " + phrase, 0, options).flatMap(frame => frame.args);
    expect(args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.MealState, conceptId: "clinic-meal", text: phrase
    }));
    expect(args.some(arg => arg.conceptId === "empty_stomach" || arg.role === AdviceArgumentRole.Time)).toBe(false);
    expect(JSON.stringify(options)).toBe(saved);
  });

  it("retains unknown wording between the event offset and a contained meal-state suffix", () => {
    const phrase = "breakfast 30 minutes clinic empty stomach";
    const args = parseInstructionActions("Take 1 tablet before " + phrase).flatMap(frame => frame.args);
    expect(args.some(arg => arg.text === phrase)).toBe(true);
    expect(args.some(arg => arg.conceptId === "empty_stomach")).toBe(false);
  });

  it.each([
    ["รับประทาน 1 เม็ด ขณะท้องว่าง ก่อนอาหารเช้า 30 นาที", "ACM"],
    ["รับประทาน 1 เม็ด ท้องว่าง ก่อนอาหารเช้า 30 นาที", "ACM"],
    ["รับประทาน 1 เม็ด ก่อนอาหารเช้า 30 นาที ขณะท้องว่าง", "ACM"],
    ["รับประทาน 1 เม็ด ก่อนอาหารเช้า 30 นาที ท้องว่าง", "ACM"],
    ["รับประทาน 1 เม็ด ขณะท้องว่าง หลังอาหารเช้า 30 นาที", "PCM"],
    ["รับประทาน 1 เม็ด หลังอาหารเช้า 30 นาที ขณะท้องว่าง", "PCM"],
    ["Take 1 tablet on an empty stomach 30 minutes before breakfast", "ACM"],
    ["Take 1 tablet 30 minutes before breakfast on an empty stomach", "ACM"]
  ] as const)("retains the meal state beside its independent offset: %s", (source, when) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const frames = parseInstructionActions(source);
    expect(frames.flatMap(frame => frame.args).some(argument => argument.role === AdviceArgumentRole.Duration)).toBe(false);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ when: [when], offset: 30 });
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      expect(row.additionalInstruction?.flatMap(item => item.coding ?? []).map(item => item.code)).toContain("717154004");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split("empty stomach")).toHaveLength(2);
      expect(en).not.toContain("for 30 minutes");
      expect(th.split("ท้องว่าง")).toHaveLength(2);
      expect(th).toContain("อาหารเช้า");
      expect(th).toContain("30");
      expect(th).not.toContain("empty stomach");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "รับประทาน 1 เม็ด ขณะท้องว่าง พร้อมน้ำ 1 แก้ว",
    "รับประทาน 1 เม็ด ท้องว่าง พร้อมน้ำ 1 แก้ว",
    "Take 1 tablet on an empty stomach with a full glass of water"
  ])("keeps independent accompaniment beside the registered meal state: %s", source => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.frequency).toBeUndefined();
      expect(row.timing?.repeat?.when).toBeUndefined();
      expect(row.additionalInstruction?.flatMap(item => item.coding ?? []).map(item => item.code)).toContain("717154004");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split("empty stomach")).toHaveLength(2);
      expect(th.split("ท้องว่าง")).toHaveLength(2);
      expect(en).toMatch(/water|น้ำ/);
      if (source.startsWith("รับประทาน")) {
        expect(th).toContain("น้ำ");
        expect(th).toMatch(/1\s*แก้ว/);
      } else {
        expect(th).toContain("a full glass of water");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("review934 advice namespace association", () => {
  const unknown = { extension: [{
    url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown"
  }] };
  it.each([
    ["unknown", { code: "418639000", _system: unknown }, false],
    ["bare shorthand", { code: "418639000" }, true],
    ["explicit SNOMED", { system: SNOMED_SYSTEM, code: "418639000" }, true],
    ["foreign", { system: "urn:clinic:advice", code: "418639000" }, false]
  ] as const)("associates only a resolved coding identity: %s", (_name, coding, matched) => {
    const source = "May cause drowsiness";
    const marker = buildInstructionGraphExtension({ sourceText: source, actions: parseInstructionActions(source) })!;
    const row = { timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      additionalInstruction: [{ coding: [coding] }], extension: [marker] };
    const before = JSON.stringify(row), clause = fromFhirDosage(row).meta.canonical.clauses[0];
    const instruction = clause.additionalInstructions![0];
    const association = instructionGraphAdviceAssociation(clause.instructionGraph!, instruction, true);
    expect(association.actionIndices.length > 0).toBe(matched);
    if (!matched) {
      expect(association.codingProved).toBe(false);
      expect(association.representedActionIndices).toEqual([]);
    }
    expect(formatSig([row], "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("drowsiness");
    expect(JSON.stringify(row)).toBe(before);
  });
});


describe("review16 prospective repeated-unit course ranges", () => {
  it.each(["2 days to 3 days", "2 to 3 days"])("keeps %s separate from the measurement guard", duration => {
    const source = `Give 5 mL every 6 hours if temperature is over 38 C for the next ${duration}`;
    const parsed = parsePublicSig(source);
    const inputs = [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
    for (const input of inputs) {
      const before = structuredClone(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.asNeeded).toBeFalsy();
      expect(member.predicate).toMatchObject({
        kind: "measurement", name: "temperature", operation: "gt", value: 38, unit: "C"
      });
      const recurrence = member.schedule?.recurrence;
      expect(recurrence).toMatchObject({
        period: 6, periodUnit: "h", courseLengthRange: { low: { value: 2 }, high: { value: 3 } }
      });
      for (const bound of [recurrence?.courseLengthRange?.low, recurrence?.courseLengthRange?.high]) {
        expect(bound?.code ?? bound?.unit).toBe("d");
      }
      expect(recurrence?.anchors).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("38 C");
      expect(input).toEqual(before);
    }
    const clause = parsed.meta.canonical.clauses[0];
    const guard = "if temperature is over 38 C";
    expect(clause.evidence).toContainEqual(expect.objectContaining({
      spans: [{ start: source.indexOf(guard), end: source.indexOf(guard) + guard.length, text: guard }]
    }));
    const course = `for the next ${duration}`;
    expect(clause.schedule?.evidence).toContainEqual(expect.objectContaining({
      spans: [{ start: source.indexOf(course), end: source.length, text: course }]
    }));
  });
});

describe("review16 full prospective boundaries", () => {
  it.each([
    ["for the next 2 days", " maximum 4 doses per day", 2, "d", 4],
    ["for the next 2 days", ", maximum 4 doses per day", 2, "d", 4],
    ["for another week", "", 1, "wk", undefined],
    ["for the next week", "", 1, "wk", undefined],
    ["for another 3 weeks", "", 3, "wk", undefined],
    ["for the next 3 weeks", "", 3, "wk", undefined]
  ] as const)("keeps %s%s separate from the measurement", (course, tail, length, unit, cap) => {
    const guard = "if temperature is over 38 C";
    const source = "Give 5 mL every 6 hours " + guard + " " + course + tail;
    const parsed = parsePublicSig(source), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members, recurrence = member.schedule?.recurrence;
      expect.soft(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect.soft(member.asNeeded).toBeFalsy();
      expect.soft(member.predicate).toMatchObject({ kind: "measurement", name: "temperature", operation: "gt", value: 38, unit: "C" });
      expect.soft(recurrence).toMatchObject({ period: 6, periodUnit: "h", courseLength: { value: length } });
      expect.soft(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe(unit);
      expect.soft(recurrence?.anchors).toBeUndefined();
      if (cap !== undefined) expect.soft(recurrence?.occurrenceCap).toMatchObject({ max: cap, period: 1, periodUnit: "d" });
      else expect.soft(recurrence?.occurrenceCap).toBeUndefined();
      expect.soft(input).toEqual(before);
    }
    const clause = parsed.meta.canonical.clauses[0];
    expect.soft(clause.evidence).toContainEqual(expect.objectContaining({
      spans: [{ start: source.indexOf(guard), end: source.indexOf(guard) + guard.length, text: guard }]
    }));
    expect.soft(clause.schedule?.evidence).toContainEqual(expect.objectContaining({
      spans: [{ start: source.indexOf(course), end: source.indexOf(course) + course.length, text: course }]
    }));
    expect.soft(parsed.meta.canonical.course!.instruction).toBe(source);
    expect.soft(parsed).toEqual(saved);
  });
});


describe("FULL f2 complete adjunct ownership", () => {
  const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const sourceViews = (source: string, options?: ParseOptions) => {
    const parsed = parsePublicSig(source, options);
    return [parsed.meta.canonical.course!, persist(toFhirR5Dosages(parsed.fhir, parsed.course)),
      persist(parsed.fhirNext)];
  };

  it("shares closing persistence with trailing nominals after a complete measurement", () => {
    const source = "Call your doctor if temperature is over 38 C or rash or itching persists";
    for (const input of sourceViews(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const condition = course.stages[0].administrations[0].syntax?.instructionGraph?.relations?.[0].condition;
      expect(condition).toMatchObject({ operator: "any", operands: [
        { measurement: { kind: "measurement", name: "temperature", operation: "gt", value: 38, unit: "C" } },
        { text: "rash", aspect: "persists", coding: { code: "271807003" } },
        { text: "itching persists", aspect: "persists" }
      ] });
      if (!condition || !("operator" in condition)) throw new Error("Expected the selected disjunction");
      expect(condition.operands[0]).not.toHaveProperty("aspect");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("rash"); expect(en).toContain("itching");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ยังมีผื่น"); expect(th).toContain("ยังคัน");
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains shared closing persistence beside an exact configured finding", () => {
    const source = "Call your doctor if rash or itching persists";
    const coding = { system: "urn:clinic:findings", code: "persistent-itching" };
    const options: ParseOptions = { symptomMap: { "itching persists": {
      text: "itching persists", coding, i18n: { en: "itching persists", th: "ยังคัน" }
    } } };
    for (const input of sourceViews(source, options)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const condition = course.stages[0].administrations[0].syntax?.instructionGraph?.relations?.[0].condition;
      expect(condition).toMatchObject({ operator: "any", operands: [
        { text: "rash", aspect: "persists", coding: { code: "271807003" } },
        { text: "itching persists", coding }
      ] });
      if (!condition || !("operator" in condition)) throw new Error("Expected the selected disjunction");
      expect(condition.operands[1]).not.toHaveProperty("aspect");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source + ".");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ยังมีผื่น"); expect(th).toContain("ยังคัน");
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps an independent conditional Time instruction outside the standing schedule", () => {
    const text = "If you miss a dose, resume at the usual time the next day.";
    const rows: import("../src/types").FhirDosage[] = [{
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }],
      additionalInstruction: [{ text, coding: [{
        system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept", code: "usual-regimen-time"
      }] }]
    }];
    const original = JSON.stringify(rows), native = importCanonicalCourse(rows), projected = projectCanonicalCourse(native);
    for (const input of [native, persist(projected.fhir), persist(projected.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tablet" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Use 1 tablet once daily. " + text);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง. " + text);
      expect(projectCanonicalCourse(course).fhir[0].additionalInstruction)
        .toContainEqual(expect.objectContaining({ text }));
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(rows)).toBe(original);
  });

  it("keeps a preparation vehicle after a complete Time complement", () => {
    const source = "Sprinkle the granules with breakfast, in applesauce";
    for (const input of sourceViews(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const actions = course.stages[0].administrations[0].syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0]).toMatchObject({ predicate: { lemma: "sprinkle" }, args: expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "CM", relation: AdviceRelation.With }),
        expect.objectContaining({ role: AdviceArgumentRole.Material, text: "applesauce", relation: AdviceRelation.In })
      ]) });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("applesauce");
        if (locale === "en") { expect(text).toContain("with breakfast"); expect(text).toContain("in applesauce"); }
      }
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains authored directions beyond the canonical withholding decision", () => {
    const source = "Take 1 tablet daily. If you feel dizzy, skip this dose and sit down.";
    for (const input of sourceViews(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "you feel dizzy" } });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["withhold-administration", "sit-down"]);
      expect(graph.relations?.filter(link => link.kind === "if").map(link => link.toActionIndex)).toEqual([0, 1]);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text).toContain(locale === "th" ? "นั่งลง" : "sit down");
        expect(text).toContain(locale === "th" ? "ถ้าเวียนศีรษะให้นั่งลง" : "if you feel dizzy, sit down");
      }
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("retains a supplied withholding-row translation beyond the matched guard", () => {
    const source = "Take 1 tablet daily. If dizzy, skip this dose.";
    const selected = parsePublicSig(source).meta.canonical.course!.stages[0].administrations[0];
    const graph = selected.syntax!.instructionGraph!;
    const text = "If dizzy, skip this dose";
    const translated = "ถ้าเวียนศีรษะให้งดยามื้อนี้และนั่งลง";
    const translation = { url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: "th" }, { url: "content", valueString: translated }
    ] };
    const current: FhirR6DosageInstruction = { renderedInstruction: source, step: [{ component: [{
      text: source,
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      condition: [conditionToR6(selected.predicate!)],
      extension: [buildInstructionGraphExtension(graph)!],
      additionalInstruction: [{ text, _text: { extension: [translation] } }]
    }] }] };
    const saved = JSON.stringify(current), native = importCanonicalCourse(current), initial = projectCanonicalCourse(native);
    for (const input of [native, persist(initial.fhir), persist(initial.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      expect(course.stages[0].administrations[0].predicate).toEqual(selected.predicate);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split(translated)).toHaveLength(2);
      expect(projected.fhir[0].additionalInstruction).toContainEqual(expect.objectContaining({
        text, _text: { extension: [translation] }
      }));
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(current)).toBe(saved);
  });

  it("keeps a complete configured vehicle ahead of its contained relation", () => {
    const source = "Sprinkle the granules with breakfast, in applesauce with thickener";
    const text = "applesauce with thickener", th = "แอปเปิลบดผสมสารเพิ่มความข้น";
    const coding = { system: "urn:clinic:vehicle", code: "apple-thickener" };
    const options: ParseOptions = { instructionConceptMap: { [text]: {
      code: "apple-thickener", role: AdviceArgumentRole.Material, display: text,
      coding, i18n: { en: text, th }
    } } };
    const originalOptions = JSON.stringify(options);
    for (const input of sourceViews(source, options)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const actions = course.stages[0].administrations[0].syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0].args.filter(argument => argument.role === AdviceArgumentRole.Material))
        .toMatchObject([{ text, coding, relation: AdviceRelation.In, i18n: { en: text, th } }]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, normalized: "CM", relation: AdviceRelation.With
      }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(text);
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(options)).toBe(originalOptions);
  });

});

describe("fresh withholding row wording beyond complete action evidence", () => {
  it.each(["extra-untranslated", "extra-equal-label", "plain-control"])("retains only the independent wording: %s", id => {
    const source = "Take 1 tablet daily. If you feel dizzy, skip this dose.";
    const selected = parsePublicSig(source).meta.canonical!.course!.stages[0].administrations[0];
    const graph = selected.syntax!.instructionGraph!;
    const frame = graph.actions.find(action => action.predicate.lemma === "withhold-administration")!;
    const text = "If you feel dizzy, skip this dose" + (id === "plain-control" ? "" : " and sit down");
    const translation = { url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: "en" }, { url: "content", valueString: text }
    ] };
    // This fresh row supplies a complete selected action, plus its own patient wording.
    // Coverage is the selected frame's coverage, not a claim that its text has no other advice.
    const row = { text, ...(id === "extra-equal-label" ? { _text: { extension: [translation] } } : {}),
      extension: [buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: [frame],
        coverage: { understoodCharacters: frame.span.end - frame.span.start, opaqueCharacters: 0, ratio: 1, complete: true }
      })!] };
    const input: FhirR6DosageInstruction = { renderedInstruction: source, step: [{ component: [{
      text: source, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      condition: [conditionToR6(selected.predicate!)],
      extension: [buildInstructionGraphExtension(graph)!], additionalInstruction: [row]
    }] }] };
    const saved = JSON.stringify(input), native = importCanonicalCourse(input), projection = projectCanonicalCourse(native);
    for (const view of [native, JSON.parse(JSON.stringify(toFhirR5Dosages(projection.fhirNext))),
      JSON.parse(JSON.stringify(projection.fhirNext))]) {
      const before = JSON.stringify(view), course = importCanonicalCourse(view);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].predicate).toEqual(selected.predicate);
      for (const locale of ["en", "th"]) {
        const wording = formatSig(view, "long", { locale, realizationMode: "normalized" });
        if (id === "plain-control") expect(wording).not.toContain(text);
        else expect(wording.split(text)).toHaveLength(2);
      }
      expect(projectCanonicalCourse(course).fhir[0].additionalInstruction)
        .toContainEqual(expect.objectContaining({ text }));
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(view)).toBe(before);
    }
    expect(JSON.stringify(input)).toBe(saved);
  });
});


function freshCompoundWithholdingInput(qualified: boolean, completeSource = false) {
  const body = qualified ? "dizzy when standing or nauseated" : "dizzy or nauseated";
  const relationText = "If " + body;
  const source = "Take 1 tablet daily. " + relationText + ", skip.";
  const actionStart = source.indexOf("skip");
  const predicate: import("../src/types").MedicationCondition = { kind: "not", condition: { kind: "any", conditions: [
    { kind: "state", name: "dizzy", expected: true, text: "dizzy" },
    { kind: "state", name: "nauseated", expected: true, text: "nauseated" }
  ] } };
  const graph: CanonicalInstructionGraph = {
    sourceText: source, sourceLocale: "en", actions: [{
      force: AdviceForce.Instruction, polarity: AdvicePolarity.Affirm,
      predicate: { lemma: "withhold-administration", semanticClass: "withhold-administration",
        display: "Withhold administration", i18n: { th: "งดการให้ยา" }, realizer: "object-duration" },
      args: [], sourceText: "skip", span: { start: actionStart, end: actionStart + 4 }
    }], relations: [{
      kind: AdviceRelation.If, toActionIndex: 0, text: relationText,
      span: { start: source.indexOf("If"), end: source.indexOf(", skip") },
      condition: { operator: "any",
        ...(completeSource ? { text: body,
          span: { start: source.indexOf(body), end: source.indexOf(body) + body.length } } : {}),
        operands: [
          { role: AdviceArgumentRole.Condition, text: "dizzy" },
          { role: AdviceArgumentRole.Condition, text: "nauseated" }
        ] }
    }]
  };
  const input: FhirR6DosageInstruction = { step: [{ component: [{
    method: { coding: [{ system: "http://snomed.info/sct", code: "419652001", display: "Take" }] },
    route: { coding: [{ system: "http://snomed.info/sct", code: "26643006", display: "Oral" }] },
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    condition: [conditionToR6(predicate)], extension: [buildInstructionGraphExtension(graph)!]
  }] }] };
  return { input, source, predicate };
}

describe("fresh compound withholding relation wording coverage", () => {
  it.each([
    { name: "independent qualified relation", qualified: true, completeSource: false },
    { name: "original plain relation without selected source evidence", qualified: false, completeSource: false },
    { name: "plain relation with complete selected source evidence", qualified: false, completeSource: true }
  ])("retains authored wording unless the selected source covers it: $name", ({ qualified, completeSource }) => {
    // A fresh R6 component supplies its typed guard and graph independently;
    // neither a parse result nor a historical serialized export is edited.
    const { input, source, predicate } = freshCompoundWithholdingInput(qualified, completeSource);
    const saved = JSON.stringify(input), native = importCanonicalCourse(input);
    const projected = projectCanonicalCourse(native);
    for (const view of [native, JSON.parse(JSON.stringify(toFhirR5Dosages(projected.fhirNext))),
      JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(view), course = importCanonicalCourse(view);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].predicate).toEqual(predicate);
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.sourceText).toBe(source);
      expect(graph.relations?.[0].text).toBe(qualified ? "If dizzy when standing or nauseated" : "If dizzy or nauseated");
      expect(graph.relations?.[0].condition).toMatchObject({ operator: "any",
        operands: [{ text: "dizzy" }, { text: "nauseated" }] });
      const selected = graph.relations![0].condition!;
      if (completeSource) {
        expect(selected.text).toBe("dizzy or nauseated");
        expect(selected.span).toEqual({
          start: source.indexOf("dizzy"), end: source.indexOf(", skip")
        });
      } else {
        expect(selected.text).toBeUndefined();
        expect(selected.span).toBeUndefined();
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(view, "long", { locale, realizationMode: "normalized" });
        if (!completeSource) expect(text).toContain(qualified
          ? "If dizzy when standing or nauseated" : "If dizzy or nauseated");
        else {
          expect(text).not.toContain("If dizzy or nauseated");
          expect(text).not.toMatch(/Withhold administration|งดการให้ยา/);
        }
      }
      const options = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z",
        timeZone: "UTC", limit: 2, evaluateCondition: () => true };
      expect(nextDueDoses(view, options)).toEqual([
        "2026-01-05T09:00:00+00:00", "2026-01-06T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...options, dosage: view, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(nextDueDoses(view, { ...options, evaluateCondition: () => false })).toEqual([]);
      expect(JSON.stringify(view)).toBe(before);
    }
    expect(JSON.stringify(input)).toBe(saved);
  });
});

function freshThresholdWithholdingInput(limit: number) {
  const body = "low systolic blood pressure";
  const source = "Take 1 tablet daily. If " + body + ", skip.";
  const measurement = { kind: "measurement" as const, name: "sbp", operation: "lt" as const, value: limit, unit: "mmHg", text: body };
  const predicate: import("../src/types").MedicationCondition = { kind: "not", condition: { ...measurement, value: 90 } };
  const actionStart = source.indexOf("skip"), conditionStart=source.indexOf(body);
  const graph: CanonicalInstructionGraph = {
    sourceText:source,sourceLocale:"en",actions:[{
      force:AdviceForce.Instruction,polarity:AdvicePolarity.Affirm,
      predicate:{lemma:"withhold-administration",semanticClass:"withhold-administration",
        display:"Withhold administration",i18n:{th:"งดการให้ยา"},realizer:"object-duration"},
      args:[],sourceText:"skip",span:{start:actionStart,end:actionStart+4}
    }],relations:[{kind:AdviceRelation.If,toActionIndex:0,text:"If "+body,
      span:{start:conditionStart-3,end:conditionStart+body.length},
      condition:{role:AdviceArgumentRole.Condition,text:body,
        span:{start:conditionStart,end:conditionStart+body.length},measurement}}]
  };
  const input:FhirR6DosageInstruction={step:[{component:[{
    method:{coding:[{system:"http://snomed.info/sct",code:"419652001",display:"Take"}]},
    route:{coding:[{system:"http://snomed.info/sct",code:"26643006",display:"Oral"}]},
    doseAndRate:[{doseQuantity:{value:1,unit:"tab"}}],
    timing:{repeat:{frequency:1,period:1,periodUnit:FhirPeriodUnit.Day,timeOfDay:["08:00"]}},
    condition:[conditionToR6(predicate)],extension:[buildInstructionGraphExtension(graph)!]
  }]}]};
  return {input,source};
}

describe("fresh typed withholding threshold agreement", () => {
  it.each([100, 90])("retains a distinct supplied threshold and suppresses only the identical one: %s", limit => {
    const { input, source } = freshThresholdWithholdingInput(limit), original = JSON.stringify(input);
    const native = importCanonicalCourse(input), projected = projectCanonicalCourse(native);
    for (const view of [native, JSON.parse(JSON.stringify(toFhirR5Dosages(projected.fhirNext))),
      JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(view), course = importCanonicalCourse(view), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00"] });
      expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "measurement", name: "sbp", value: 90 } });
      const relation = member.syntax!.instructionGraph!.relations![0];
      expect(relation.condition).toMatchObject({ measurement: { name: "sbp", operation: "lt", value: limit, unit: "mmHg" } });
      expect(relation.text).toBe("If low systolic blood pressure");
      for (const style of ["short", "long"] as const) for (const locale of ["en", "th"]) {
        const wording = formatSig(view, style, { locale, realizationMode: "normalized" });
        expect(wording).toContain("90");
        if (limit === 100 && style === "long") {
          if (locale === "en") {
            expect(wording).toContain("If low systolic blood pressure");
            expect(wording).toMatch(/withhold administration/i);
          } else {
            expect(wording).toContain("100");
            expect(wording).toContain("งด");
          }
        } else if (limit === 90) {
          expect(wording).not.toContain("100");
          expect(wording).not.toMatch(/withhold administration|งดการให้ยา/i);
        }
      }
      // The separately supplied graph warning remains advice; it must not
      // rewrite the administration's independent executable threshold.
      for (const sbp of [85, 95]) {
        const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 2, evaluateCondition: () => sbp >= 90 };
        expect(nextDueDoses(view, options)).toEqual(sbp < 90 ? [] : [
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ ...options, dosage: view, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: sbp < 90 ? 0 : 2, unit: "tab" });
      }
      expect(member.syntax!.instructionGraph!.sourceText).toBe(source);
      expect(JSON.stringify(view)).toBe(before);
    }
    expect(JSON.stringify(input)).toBe(original);
  });
});


describe("registered meal alternatives retain selected administration wording", () => {
  it.each(["after or with meals", "with or after meals"])(
    "keeps injection timing without an oral instruction: %s", timing => {
      const source = "Inject 4 units " + timing;
      const parsed = parsePublicSig(source), snapshot = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const saved = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toMatchObject([{ quantity: { value: 4, unit: "U" } }]);
        expect(members[0].method?.coding?.[0]).toMatchObject({ system: SNOMED_SYSTEM, code: "740685003" });
        expect(members[0].route).toBeUndefined();
        expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        expect(members[0].additionalInstructions).toHaveLength(1);
        expect(members[0].additionalInstructions?.[0].coding?.[0]).toMatchObject({
          system: SNOMED_SYSTEM, code: "311504000", display: "With or after food"
        });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Inject 4 U. With or after food.");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe("ฉีดครั้งละ 4 ยูนิต. พร้อมหรือหลังอาหาร.");
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(saved);
      }
      expect(JSON.stringify(parsed)).toBe(snapshot);
    }
  );

  it("keeps a daily injection route, dose and independent recurrence", () => {
    const source = "Inject 4 units subcutaneously daily after or with meals";
    const parsed = parsePublicSig(source), snapshot = JSON.stringify(parsed);
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
      eventClock: { C: "13:15", PC: "17:45" }, limit: 2 };
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.route?.coding?.[0].code).toBe(RouteCode["Subcutaneous route"]);
      expect(member.amounts).toMatchObject([{ quantity: { value: 4, unit: "U" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors ?? []).toEqual([]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("With or after food.");
      expect(en).not.toContain("Take");
      expect(th).toContain("พร้อมหรือหลังอาหาร.");
      expect(th).not.toContain("รับประทาน");
      expect(nextDueDoses(input, query)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 8, unit: "[iU]", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });

  it("discharges a provisional Swallow Time through the complete selected meal choice", () => {
    const source = "Swallow 1 tablet after or with meals";
    const parsed = parsePublicSig(source), snapshot = JSON.stringify(parsed);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
      timeZone: "UTC", limit: 4 };
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.method?.coding?.[0]).toMatchObject({ code: "738995006" });
      expect(member.route?.coding?.[0]).toMatchObject({ code: RouteCode["Oral route"] });
      expect(member.schedule?.recurrence?.anchors ?? []).toEqual([]);
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      if (graph) {
        expect(graph.sourceText).toBe(source);
        const swallow = graph.actions.find(action => action.predicate.lemma === "swallow");
        expect(swallow?.args.some(argument => argument.role === AdviceArgumentRole.Time)).toBe(false);
        expect(swallow?.args.find(argument => argument.role === AdviceArgumentRole.Amount)?.quantity)
          .toMatchObject({ value: 1, unit: "tab" });
      }
      expect(member.additionalInstructions?.filter(row =>
        row.coding?.some(coding => coding.code === "311504000"))).toHaveLength(1);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Swallow 1 tablet");
      expect(en.split("with or after food")).toHaveLength(2);
      expect(en).not.toContain("after or with meals");
      expect(th).toContain("กลืน");
      expect(th.split("พร้อมหรือหลังอาหาร")).toHaveLength(2);
      expect(th).not.toContain("or with meals");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query,
        durationValue: 1, durationUnit: "d" })).toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });

  it("retains registered oral wording for the selected oral administration", () => {
    const parsed = parsePublicSig("Take 1 tablet after or with meals");
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally. Take with or after food.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("รับประทานครั้งละ 1 เม็ด. รับประทานพร้อมหรือหลังอาหาร.");
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("preserves the separate legacy patient instruction wording", () => {
    const input = [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      patientInstruction: "with food" }];
    const saved = JSON.stringify(input);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Use 1 tablet. Use with food.");
    expect(JSON.stringify(input)).toBe(saved);
  });

  it("does not substitute stock event advice for a caller-selected action", () => {
    const selected = { ...getMedicationInstructionAction("inject")!, display: "Clinic injection",
      i18n: { en: "Clinic injection", th: "ฉีดตามคลินิก" } };
    const saved = JSON.stringify(selected);
    expect(resolveSelectedRelationAlternativeInstruction({
      relations: [AdviceRelation.After, AdviceRelation.With],
      argument: { role: AdviceArgumentRole.Substance, text: "food", conceptId: "food" },
      event: "C" as EventTiming, predicateSemanticClass: "administration", polarity: AdvicePolarity.Affirm
    }, selected)).toBeUndefined();
    expect(JSON.stringify(selected)).toBe(saved);
  });
});


describe("FULL f2 complete adjunct ownership", () => {
const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const sourceViews = (source: string, options?: ParseOptions) => {
    const parsed = parsePublicSig(source, options);
    return [parsed.meta.canonical.course!, persist(toFhirR5Dosages(parsed.fhir, parsed.course)),
      persist(parsed.fhirNext)];
  };
it.each(["", " in applesauce"])("retains an alternative preparation Time before its independent vehicle%s", vehicle => {
    const source = "Sprinkle the granules with breakfast or with dinner" + vehicle;
    for (const input of sourceViews(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0].predicate.lemma).toBe("sprinkle");
      const times = actions[0].args.filter(argument => argument.role === AdviceArgumentRole.Time);
      expect(times).toHaveLength(1);
      expect(times[0]).toMatchObject({ text: "breakfast or with dinner", relation: AdviceRelation.With });
      expect(source.slice(times[0].span!.start, times[0].span!.end)).toBe("breakfast or with dinner");
      const materials = actions[0].args.filter(argument => argument.role === AdviceArgumentRole.Material);
      expect(materials).toHaveLength(vehicle ? 1 : 0);
      if (vehicle) expect(materials[0]).toMatchObject({ text: "applesauce", relation: AdviceRelation.In });
      expect(member.amounts ?? []).toHaveLength(0);
      expect(member.schedule?.recurrence?.anchors ?? []).toHaveLength(0);
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("breakfast or with dinner");
        if (vehicle) expect(text).toContain("applesauce");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("fresh typed withholding finding agreement", () => {

it.each(["left-eye-pain", "right-eye-pain", undefined])(
    "suppresses only a matching coded finding: %s", code => {
      const body = "eye pain", source = "Take 1 tablet daily. If eye pain, skip.";
      const finding = { system: "urn:example:findings", code: "right-eye-pain", display: body };
      const predicate: import("../src/types").MedicationCondition = { kind: "not",
        condition: { kind: "state", name: body, text: body, expected: true, finding } };
      const start = source.indexOf("skip"), conditionStart = source.indexOf(body);
      const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [{
        force: AdviceForce.Instruction, polarity: AdvicePolarity.Affirm,
        predicate: { lemma: "withhold-administration", semanticClass: "withhold-administration",
          display: "Withhold administration", i18n: { th: "งดการให้ยา" }, realizer: "object-duration" },
        args: [], sourceText: "skip", span: { start, end: start + 4 }
      }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If " + body,
        span: { start: conditionStart - 3, end: conditionStart + body.length },
        condition: { role: AdviceArgumentRole.Condition, text: body,
          span: { start: conditionStart, end: conditionStart + body.length },
          ...(code ? { coding: { ...finding, code } } : {}) } }] };
      const input: FhirR6DosageInstruction = { step: [{ component: [{
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00"] } },
        condition: [conditionToR6(predicate)], extension: [buildInstructionGraphExtension(graph)!]
      }] }] };
      const native = importCanonicalCourse(input), projected = projectCanonicalCourse(native);
      for (const view of [native, JSON.parse(JSON.stringify(toFhirR5Dosages(projected.fhirNext))),
        JSON.parse(JSON.stringify(projected.fhirNext))]) {
        const before = JSON.stringify(view), member = importCanonicalCourse(view).stages[0].administrations[0];
        expect(member.predicate).toMatchObject({ kind: "not", condition: { finding } });
        const relation = member.syntax!.instructionGraph!.relations![0];
        expect(relation.condition).toMatchObject({ text: body });
        expect("operator" in relation.condition! ? undefined : relation.condition!.coding?.code).toBe(code);
        for (const locale of ["en", "th"]) {
          const text = formatSig(view, "long", { locale, realizationMode: "normalized" });
          const warning = locale === "en" ? /withhold administration/i : /งดการให้ยา/;
          if (code === finding.code) expect(text).not.toMatch(warning);
          else expect(text).toMatch(warning);
        }
        const options = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
          timeZone: "UTC", limit: 2, evaluateCondition: () => true };
        expect(nextDueDoses(view, options)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
        expect(calculateTotalUnits({ ...options, dosage: view, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
        expect(nextDueDoses(view, { ...options, evaluateCondition: () => false })).toEqual([]);
        expect(member.syntax!.instructionGraph!.sourceText).toBe(source);
        expect(JSON.stringify(view)).toBe(before);
      }
    });
});
