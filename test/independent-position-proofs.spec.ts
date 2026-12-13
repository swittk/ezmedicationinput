import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  calculateTotalUnits, compareDosages, formatSig, getInstructionActionLocaleAdapter,
  getPrimitiveTranslation, hasUntranslatedText, importCanonicalCourse, nextDueDoses,
  parseSig, projectCanonicalCourse, registerInstructionActionLocaleAdapter,
  toDosageDetails, toFhirR5Dosages, withPrimitiveTranslation, type AdviceFrame, type FhirDosage
} from "../src/index";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { DOSAGE_CONDITION_R6_LOGIC_URL } from "../src/dosage-course";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const system = "http://snomed.info/sct";
const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };

function courses(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)];
}

describe("Independent clock and condition evidence in dosage comparisons", () => {
  function limits(first: number | undefined, second: number, group: boolean, unit = "min") {
    const sourceText = "Do not drive";
    const before = (value: number, unit?: string) => ({
      relation: AdviceRelation.Before as const, time: "08:00:00", quantity: { value, unit }
    });
    const opening = before(first ?? 10, first === undefined ? undefined : "min");
    const closing = before(second, unit);
    const action: AdviceFrame = {
      force: AdviceForce.Instruction, polarity: AdvicePolarity.Negate, sourceText,
      span: { start: 0, end: sourceText.length },
      predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" },
      args: [{ role: AdviceArgumentRole.Time, text: "before 08:00",
        clockAlternatives: group ? [{ ...opening, and: [closing] }, before(50, "min")] : [opening, closing] }]
    };
    const row: FhirDosage = { ...(first === undefined ? {} : tablet), extension: [buildInstructionGraphExtension({
      sourceText, sourceLocale: "en", actions: [action]
    })!] };
    return [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([row]))];
  }

  it.each([false, true])("checks a later ordered limit despite a missing earlier unit, grouped %s", group => {
    const options = { policy: { ordering: "preserve" } } as const;
    const a = limits(undefined, 15, group), b = limits(undefined, 30, group);
    const same = limits(undefined, 15, group);
    for (const [i, left] of a.entries()) {
      expect(compareDosages(left, same[i], options).status).toBe("indeterminate");
      expect(compareDosages(left, b[i], options).status).toBe("different");
      expect(compareDosages(b[i], left, options).status).toBe("different");
    }
  });

  it("respects the supplied comparison order for complete choices", () => {
    const a = limits(15, 30, false), b = limits(30, 15, false);
    for (const [i, left] of a.entries()) {
      expect(compareDosages(left, b[i]).status).toBe("equivalent");
      expect(compareDosages(left, b[i], { policy: { ordering: "preserve" } }).status).toBe("different");
    }
  });

  it("keeps the clock displacement unit policy under ordered comparison", () => {
    const hours = limits(15, 1, false, "h"), minutes = limits(15, 60, false);
    for (const [i, left] of hours.entries()) {
      expect(compareDosages(left, minutes[i], { policy: { ordering: "preserve" } }).status).toBe("equivalent");
      expect(compareDosages(left, minutes[i],
        { policy: { ordering: "preserve", units: "exact" } }).status).toBe("different");
    }
  });

  it("retains an independent posture beside the same observation code", () => {
    const finding = { system, code: "404640003" };
    const name = "dizziness";
    const condition = (text: string) => fresh({ step: [{ component: [{ ...tablet, condition: [{
      code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
      details: { coding: [finding], text }, operation: "eq" as const, valueBoolean: true, text: name,
      extension: [{ url: DOSAGE_CONDITION_R6_LOGIC_URL, extension: [{ url: "predicate", extension: [
        { url: "kind", valueCode: "state" }, { url: "name", valueString: name }, { url: "text", valueString: name },
        { url: "expected", valueBoolean: true }, { url: "finding", valueCoding: finding }
      ] }] }]
    }] }] }] });
    const standing = condition("dizziness while standing"), seated = condition("dizziness while seated");
    expect(compareDosages(standing, condition("dizziness while standing")).status).toBe("equivalent");
    for (const [a, b] of [[standing, seated], [seated, standing]]) {
      expect(compareDosages(a, b).status).toBe("indeterminate");
      expect(compareDosages(a, b, { policy: { unknownContent: "exact" } }).status).toBe("different");
    }
  });
});

describe("Joined clocks and daily positions", () => {
  const base = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
    timeZone: "UTC", durationValue: 14, durationUnit: FhirPeriodUnit.Day, limit: 2 };

  it("does not expand an explicit count to match a joined clock list", () => {
    for (const input of courses("กิน 1 เม็ด วันละครั้ง เวลา 08:00และ20:00"))
      expect(() => nextDueDoses(input, base)).toThrow(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
  });

  it.each(["08:00และ20:00", "๐๘:๐๐และ๒๐:๐๐", "08:00และ12:00และ20:00"])(
    "retains all daily times joined in %s", list => {
      const expected = list.split("และ").length === 2 ? ["08:00", "20:00"] : ["08:00", "12:00", "20:00"];
      for (const dosage of courses("กิน 1 เม็ด ทุกวัน เวลา " + list)) {
        expect(nextDueDoses(dosage, { ...base, limit: expected.length }).map(t => t.slice(11, 16))).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...base, durationValue: 1 }).totalUnits).toBe(expected.length);
      }
    });

});

describe("Authored boundary and anatomical scope", () => {
  it("still flags a raw opening when only the event has a translation", () => {
    const text = "After the first dressing change";
    const start = { text, contextCode: { text: "dressing change",
      _text: withPrimitiveTranslation(undefined, "th", "เปลี่ยนผ้าปิดแผล") } };
    const wire = { step: [{ start, component: [tablet] }] };
    expect(formatSig(wire, "long", { locale: "th", realizationMode: "normalized" })).toContain(text);
    expect(hasUntranslatedText(wire, "th")).toBe(true);
  });

  it.each([false, true])("audits a complete opening description with translation %s", supplied => {
    const text = "After the first dressing change", translated = "หลังจากเปลี่ยนผ้าปิดแผลครั้งแรก";
    const start = { text, contextCode: { text: "dressing change" },
      _text: supplied ? withPrimitiveTranslation(undefined, "th", translated) : undefined };
    const wire = { step: [{ start, component: [tablet] }] };
    for (const input of [wire, importCanonicalCourse(wire)]) {
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain(supplied ? translated : text);
      expect(hasUntranslatedText(input, "th")).toBe(!supplied);
    }
  });

  it.each(["", "   ", "เฉพาะตาซ้าย"])("retains eye focus with modifier response %j", label => {
    const stock = getInstructionActionLocaleAdapter("th");
    try {
      registerInstructionActionLocaleAdapter({ ...stock, bodySiteNominalModifiers: () => label });
      const parsed = parseSig("Apply to the eye only", { siteCodeSelections: { canonical: "eye", resolution: {
        coding: { system, code: "1290031003" }, text: "left eye", i18n: { th: "ตาซ้าย" }
      } } });
      const wire = projectCanonicalCourse(parsed.meta.canonical.course!);
      for (const site of [wire.fhir[0].site, wire.fhirNext.step![0].component![0].site?.concept]) {
        expect(site?.text).toBe("left eye only");
        expect(getPrimitiveTranslation(site?._text, "th")).toBe(label.trim() ? label : "ตาซ้ายเท่านั้น");
      }
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
  });
});
