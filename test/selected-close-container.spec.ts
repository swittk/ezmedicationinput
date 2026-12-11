import { describe, expect, it } from "vitest";
import { formatSig, getPrimitiveTranslation, parseSig, toFhirR5Dosages } from "../src/index";
import { AdviceArgumentRole } from "../src/types";

describe("direct Container on a duration instruction", () => {
  function check(source: string, en: string, th: string) {
    const parsed = parseSig(source, { locale: "en" });
    const action = parsed.meta.canonical.clauses[0].instructionGraph?.actions[0];
    expect(action?.predicate.lemma).toBe("close");
    expect(action?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Container, conceptId: "bottle"
    }));
    const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    const forms = [parsed.meta.canonical.course!, json(toFhirR5Dosages(parsed.fhir, parsed.course)), json(parsed.fhirNext!)];
    for (const form of forms) {
      expect(formatSig(form, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(form, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
    }
    return parsed;
  }

  it("retains the bottle as the object of Close", () => {
    check("Close the bottle", "Close the bottle.", "ปิดขวด.");
  });

  it("keeps the prohibition over the complete bottle instruction", () => {
    check("Do not close the bottle", "Do not close the bottle.", "ห้ามปิดขวด.");
  });

  it("retains after use with the same bottle instruction", () => {
    const parsed = check("Close the bottle after use", "Close the bottle after use.", "ปิดขวดหลังใช้.");
    for (const row of [parsed.fhir[0].additionalInstruction?.[0],
      parsed.fhirNext.step![0].component![0].additionalInstruction?.[0]]) {
      expect(row?.text).toBe("after use");
      expect(getPrimitiveTranslation(row?._text, "th")).toBe("หลังใช้");
    }
  });

  it("retains before use on a separately selected eye target", () => {
    const parsed = parseSig("Close eyes before use", { locale: "en" });
    expect(parsed.longText).toBe("Close the eyes before use.");
    expect(getPrimitiveTranslation(parsed.fhir[0].additionalInstruction?.[0]?._text, "th")).toBe("ก่อนใช้");
  });
});
