import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, RouteCode, toFhirR5Dosages
} from "../src";
import { parseClauseSign } from "../src/parser";

describe("routes around a measured action", () => {
  const sublingual = RouteCode["Sublingual route"];
  it.each([
    "อม ยา ใต้ลิ้น 1 เม็ด", "อมยา ใต้ลิ้นครั้งละ 1 เม็ด", "อมใต้ลิ้นครั้งละ 1 เม็ด",
    "อมยาใต้ลิ้นครั้งละ 1 เม็ด", "อมยา 1 เม็ด ใต้ลิ้น", "อมครั้งละ 1 เม็ด ใต้ลิ้น"
  ])("retains route and dose apart from a filler in %s", phrase => {
    const source = phrase + " เมื่อเจ็บหน้าอก";
    const sign = parseClauseSign(source);
    if (!sign) throw new Error("Missing sublingual action");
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

  it.each([["as needed for chest pain", "29857009"], ["if dizzy", "404640003"]])(
    "keeps the product's single amount, registered route and %s on the same administration", (words, reason) => {
      const source = "Suck medication 1 tablet by clinic path " + words;
      const parsed = parseSig(source, { routeMap: { "by clinic path": sublingual } });
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
        const rows = importCanonicalCourse(structuredClone(view)).stages.flatMap(stage => stage.administrations);
        expect(rows).toHaveLength(1);
        expect(rows[0].amounts?.map(dose => dose.quantity)).toMatchObject([{ value: 1, unit: "tab" }]);
        expect(rows[0].route?.coding?.[0].code).toBe(sublingual);
        expect(rows[0].asNeeded).toBe(true);
        expect(rows[0].syntax?.prn?.reason?.coding?.code).toBe(reason);
      }
    }
  );

  it("keeps each subsequent measured action separate from the explicit sequence marker", () => {
    const source = [1, 2, 3, 4].map(value =>
      "Suck medication " + value + " tablets by clinic path as needed for chest pain").join("; then ");
    const parsed = parseSig(source, { routeMap: { "by clinic path": sublingual } });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const stages = importCanonicalCourse(structuredClone(view)).stages;
      expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1, 1, 1]);
      for (let i = 0; i < stages.length; i++) {
        const row = stages[i].administrations[0];
        expect(row.amounts?.[0].quantity).toMatchObject({ value: i + 1, unit: "tab" });
        expect(row.route?.coding?.[0].code).toBe(sublingual);
        expect(row.syntax?.prn?.reason?.coding?.code).toBe("29857009");
      }
    }
  });

  it("keeps the shared evening dose with either oral morning choice", () => {
    const parsed = parseSig("Take orally 1 tablet at 06:00 or take orally 2 tablets at 07:00 " +
      "and take orally 1 tablet at 18:00.", { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const from = "2027-01-04T00:00:00Z";
    for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const dosage = structuredClone(view);
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 1]);
      expect(rows.every(row => !row.target && row.route?.coding?.[0].code === RouteCode["Oral route"])).toBe(true);
      expect(rows[2].choice).toBeUndefined();
      for (const i of [0, 1]) {
        const choice = rows[i].choice!;
        const query = { from, orderedAt: from, timeZone: "UTC", limit: 2,
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(dosage, query).map(t => t.slice(11, 16))).toEqual([i ? "07:00" : "06:00", "18:00"]);
        expect(calculateTotalUnits({ ...query, dosage, durationUnit: FhirPeriodUnit.Day, durationValue: 2 })
          .totalUnits).toBe(i ? 6 : 4);
      }
    }
  });

  it("retains an exact provider noun overlapping a route", () => {
    const sign = parseClauseSign("อม ใต้ลิ้น 1 เม็ด", { instructionConceptMap: {
      "ใต้ลิ้น": { code: "clinic", role: AdviceArgumentRole.Material, display: "Clinic material" }
    } });
    if (!sign) throw new Error("Missing selected clinic noun");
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
