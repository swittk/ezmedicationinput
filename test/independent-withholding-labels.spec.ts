import { describe, expect, it } from "vitest";
import {
  AdvicePolarity, buildInstructionGraphExtension, FhirPeriodUnit, formatSig,
  getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig,
  projectCanonicalCourse, registerInstructionActionLocaleAdapter, setDosageCondition,
  type FhirDosage
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("localized withholding on independently readable courses", () => {
  for (const { source, frequency, finding, condition, english, callback, prn } of [
    { source: "Take 1 tablet once daily. Do not take if you have a fever.", frequency: 1,
      finding: "386661006", condition: "มีไข้", english: "fever" },
    { source: "Take 1 tablet once daily. Do not take if dizzy.", frequency: 1,
      finding: "404640003", condition: "เวียนศีรษะ", english: "dizziness" },
    { source: "Take 1 tablet twice daily. Do not take if rash develops.", frequency: 2,
      finding: "271807003", condition: "มีผื่น", english: "rash develops" },
    { source: "1 tab po daily, do not take if fever; call clinic if fever", frequency: 1,
      finding: "386661006", condition: "มีไข้", english: "fever", callback: true },
    { source: "1 tab po PC PRN constipation, take with plenty of water, do not take when having fever",
      finding: "386661006", condition: "มีไข้", english: "fever", prn: true }
  ]) it(`renders only one withholding decision in ${source}`, () => {
    const parsed = parseSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", finding: { code: finding } } });
      const th = formatSig(input, "long", { locale: "th" });
      const en = formatSig(input, "long", { locale: "en" });
      expect(en).toContain("unless " + english);
      expect(th).toContain("เว้นแต่");
      expect.soft(th.split(condition)).toHaveLength(callback ? 3 : 2);
      expect.soft(en.split(english)).toHaveLength(callback ? 3 : 2);
      if (callback) {
        expect(th).toContain("โทรติดต่อคลินิกถ้ามีไข้");
        expect(en).toContain("Call clinic if fever");
      }
      if (prn) {
        expect(member.asNeeded).toBe(true);
        expect(member.schedule?.recurrence?.anchors).toEqual(["PC"]);
        expect(th).toContain("หลังอาหาร ใช้เมื่อท้องผูก");
        expect(th).toContain("พร้อมน้ำดื่มจำนวนมาก");
        expect(en).toContain("after meals as needed for constipation");
        expect(en).toContain("with plenty of water");
      } else {
        expect(member.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
        expect(member.asNeeded).not.toBe(true);
      }
      expect(input).toStrictEqual(before);
    }
  });
});

describe("localized withholding on independently supplied advice", () => {
  it("keeps the clinic's extra action even when the source row matches the entire guard", () => {
    const text = "Do not take if dizzy";
    const source = "Take 1 tablet once daily. " + text + ".";
    const selected = parseSig(source).meta.canonical.course!.stages[0].administrations[0];
    const graph = selected.syntax!.instructionGraph!;
    const frame = graph.actions.find(action => action.polarity === AdvicePolarity.Negate)!;
    const wording = "ห้ามรับประทานถ้าเวียนศีรษะและให้นั่งพัก";
    const row: FhirDosage = {
      text: source, method: { text: "Take" },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension(graph)!],
      additionalInstruction: [{
        text, _text: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation",
          extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString: wording }] }] },
        extension: [buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: [frame],
          coverage: { understoodCharacters: frame.span.end - frame.span.start, opaqueCharacters: 0, ratio: 1, complete: true }
        })!]
      }]
    };
    setDosageCondition(row, selected.predicate!);
    const native = importCanonicalCourse(fresh([row]));
    for (const input of [native, fresh([row]), fresh(projectCanonicalCourse(native).fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "not", condition: { name: "dizzy" } });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(formatSig(input, "long", { locale: "th" }).split(wording)).toHaveLength(2);
    }
  });

  it("preserves the stored withholding wording with an alternative postposed condition formatter", () => {
    const parsed = parseSig("Take 1 tablet once daily. Do not take if dizzy.", { locale: "en" });
    const stock = getInstructionActionLocaleAdapter("th");
    try {
      registerInstructionActionLocaleAdapter({
        ...stock, postposedCondition(text) { return " เมื่อ " + text; }
      });
      for (const input of [fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const th = formatSig(input, "long", { locale: "th" });
        expect(th).toContain("1 เม็ด วันละครั้ง");
        expect(th).toContain("เว้นแต่ เวียนศีรษะ");
        expect(th).not.toContain(" เมื่อ ");
      }
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
  });
});
