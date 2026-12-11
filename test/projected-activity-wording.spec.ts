import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  withPrimitiveTranslation
} from "../src";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame, type FhirDosage } from "../src/types";
import { buildActionExtension, buildInstructionGraphExtension,
  MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL } from "../src/instruction-graph-fhir";

function forms(source: string) {
  const result = parseSig(source, { locale: "en" });
  return [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))];
}

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2, eventClock: { MORN: "08:00", EVE: "18:00" } };

describe("Projected arguments of one rinse instruction", () => {
  it("keeps after spraying on the rinse and preserves the separate instruction to spit", () => {
    const source = "Spray 2 puffs into the mouth twice daily. After spraying rinse mouth with water then spit out.";
    for (const input of forms(source)) {
      const original = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([
        { predicate: { lemma: "rinse_mouth" }, args: [
          { role: "substance", relation: "with", normalized: "water" },
          { role: "activity", relation: "after", normalized: "spray" }
        ] },
        { predicate: { lemma: "spit" } }
      ]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: "then", implicit: true, administrationSource: true, toActionIndex: 0
      }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Spray 2 puffs twice daily into the mouth. Rinse mouth with water after spraying; then spit out.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("พ่นครั้งละ 2 พัฟ วันละ 2 ครั้ง ที่ปาก. บ้วนปากด้วยน้ำหลังพ่น จากนั้นบ้วนทิ้ง.");
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "puff", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(original);
    }
  });

  it("retains the selected direction, negative polarity and independently qualified material", () => {
    for (const input of forms("Do not rinse mouth with water after spraying.")) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not rinse mouth with water after spraying.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามบ้วนปากด้วยน้ำหลังพ่น.");
    }
    for (const [source, en, th] of [
      ["Before spraying, rinse mouth with water.", "Rinse mouth with water before spraying.", "บ้วนปากด้วยน้ำก่อนพ่น."],
      ["After spraying, rinse mouth with water.", "Rinse mouth with water after spraying.", "บ้วนปากด้วยน้ำหลังพ่น."],
      ["After spraying, rinse mouth with room-temperature water.", "Rinse mouth with room-temperature water after spraying.",
        "บ้วนปากด้วยroom-temperature waterหลังพ่น."]
    ]) {
      for (const input of forms("Spray 2 puffs twice daily. " + source)) {
        const original = JSON.stringify(input);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Spray 2 puffs via inhalation twice daily. " + en);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe("พ่นครั้งละ 2 พัฟ วันละ 2 ครั้ง. " + th);
        expect(JSON.stringify(input)).toBe(original);
      }
    }
  });

  it("keeps independently supplied translations on the two parts of one occurrence", () => {
    const sourceText = "Spray 2 puffs. After spraying rinse mouth with water";
    const span = (text: string) => {
      const start = sourceText.indexOf(text);
      return { start, end: start + text.length };
    };
    const water = { role: AdviceArgumentRole.Substance, text: "water", normalized: "water",
      span: span("water"), relation: AdviceRelation.With, i18n: { th: "น้ำ" } };
    const spray = { role: AdviceArgumentRole.Activity, text: "spraying", normalized: "spray",
      span: span("spraying"), relation: AdviceRelation.After, i18n: { th: "พ่น" } };
    const frame: AdviceFrame = {
      force: AdviceForce.Sequence, authoredOccurrenceId: "clinic-rinse",
      predicate: { lemma: "rinse_mouth", display: "Rinse mouth", semanticClass: "cleanse",
        i18n: { th: "บ้วนปาก" }, realizer: "amount-duration" },
      args: [water, spray], relation: AdviceRelation.With,
      span: span("After spraying rinse mouth with water"), sourceText: "After spraying rinse mouth with water"
    };
    const piece = (text: string, source: string, arg: typeof water | typeof spray, th: string) => ({
      text, _text: withPrimitiveTranslation(undefined, "th", th),
      extension: [{ url: MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, extension: [
        buildActionExtension({ ...frame, sourceText: source, span: span(source), args: [arg], relation: arg.relation }),
        { url: "attachment", valueCode: "administration" }
      ] }]
    });
    const component = (): FhirDosage => ({
      method: { text: "Spray" }, doseAndRate: [{ doseQuantity: { value: 2, unit: "puff" } }],
      extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [frame],
        primaryAdministrationSpan: span("Spray"), primaryOwnership: {},
        relations: [{ kind: AdviceRelation.Then, implicit: true, administrationSource: true,
          toActionIndex: 0, span: span("."), text: "." }]
      })!],
      additionalInstruction: [
        piece("After spraying", "After spraying", spray, "หลังพ่นยาเรียบร้อยแล้ว"),
        piece("Rinse mouth with water", "with water", water, "ใช้น้ำบ้วนปากให้ทั่ว")
      ]
    });
    for (const input of [[component()], { step: [{ component: [component()] }] }]) {
      const original = JSON.stringify(input);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      for (const wording of ["หลังพ่นยาเรียบร้อยแล้ว", "ใช้น้ำบ้วนปากให้ทั่ว"]) {
        expect(th.split(wording)).toHaveLength(2);
      }
      expect(JSON.stringify(input)).toBe(original);
    }
  });
});
