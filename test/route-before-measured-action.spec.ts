import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, RouteCode } from "../src";
import { parseClauseSign } from "../src/parser";

describe("routes around a measured action", () => {
  const sublingual = RouteCode["Sublingual route"];
  it.each([
    "อม ยา ใต้ลิ้น 1 เม็ด", "อมยา ใต้ลิ้นครั้งละ 1 เม็ด", "อมใต้ลิ้นครั้งละ 1 เม็ด",
    "อมยาใต้ลิ้นครั้งละ 1 เม็ด", "อมยา 1 เม็ด ใต้ลิ้น", "อมครั้งละ 1 เม็ด ใต้ลิ้น"
  ])("retains route and dose apart from a filler in %s", phrase => {
    const source = phrase + " เมื่อเจ็บหน้าอก";
    const sign = parseClauseSign(source);
    const [frame] = sign.synsem.valence.instructionActions!;
    expect(frame.predicate.lemma).toBe("suck");
    expect(frame.args.map(arg => arg.role)).toEqual(["amount"]);
    expect(sign.synsem.head.route?.code).toBe(sublingual);
    const route = sign.evidence.find(e => e.rule === "hpsg.lex.route")!;
    expect(route.tokenIndices.map(index => sign.tokens[index].original).join("")).toBe("ใต้ลิ้น");
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].route?.coding).toContainEqual(expect.objectContaining({ code: sublingual }));
      expect(rows[0].asNeeded).toBe(true);
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Suck 1 tablet sublingually as needed for chest pain.");
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("อมครั้งละ 1 เม็ด ใต้ลิ้น ใช้เมื่อเจ็บหน้าอก.");
    }
  });

  it("retains an exact provider noun overlapping a route", () => {
    const sign = parseClauseSign("อม ใต้ลิ้น 1 เม็ด", { instructionConceptMap: {
      "ใต้ลิ้น": { code: "clinic", role: AdviceArgumentRole.Material, display: "Clinic material" }
    } });
    expect(sign.synsem.valence.instructionActions![0].args[0].conceptId).toBe("clinic");
  });

  it("keeps a complete lozenge noun distinct from a second method", () => {
    const parsed = parseSig("อมยาอม 1 เม็ด เมื่อเจ็บคอ");
    const actions = parsed.meta.canonical.clauses[0].instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    expect(actions![0].args[0].conceptId).toBe("medication-lozenge");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].asNeeded).toBe(true);
  });
});
