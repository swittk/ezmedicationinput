import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, buildInstructionGraphExtension,
  compareDosages, formatSig, importCanonicalCourse, nextDueDoses, parseInstructionGraphExtension, projectCanonicalCourse,
  type AdviceArgument, type CanonicalInstructionGraph, type FhirExtension
} from "../src";

describe("supplied clock alternatives on a procedure", () => {
  const first = { relation: AdviceRelation.Before as const, time: "08:00:00" };
  const last = { relation: AdviceRelation.After as const, time: "17:00:00" };
  const wire = (text: string, options: NonNullable<AdviceArgument["clockAlternatives"]>) => {
    const sourceText = "Reinsert the ring";
    const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
      force: AdviceForce.Sequence, predicate: { lemma: "reinsert", display: "Reinsert" },
      sourceText, span: { start: 0, end: sourceText.length },
      args: [{ role: AdviceArgumentRole.Object, text: "the ring" },
        { role: AdviceArgumentRole.Time, text, clockAlternatives: options }]
    }] };
    return [{ extension: [buildInstructionGraphExtension(graph)!] }];
  };
  const daily = (text: string, options: NonNullable<AdviceArgument["clockAlternatives"]>) =>
    [{ ...wire(text, options)[0], doseAndRate: [{ doseQuantity: { value: 1, unit: "ring" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } }];
  it("retains restrictions beyond matching time windows but allows harmless reordering", () => {
    const times = "before 08:00 or after 17:00";
    const dialysis = daily(times + " on dialysis days", [first, last]);
    const other = daily(times + " on non-dialysis days", [first, last]);
    expect(compareDosages(dialysis, other).status).not.toBe("equivalent");
    expect(compareDosages(daily(times, [first, last]), daily("after 17:00 or before 08:00", [last, first])).status)
      .toBe("equivalent");
    expect(compareDosages(dialysis, structuredClone(dialysis)).status).toBe("equivalent");
  });

  it("retains the exact supplied clock token under exact content only", () => {
    const text = "before 08:00 or after 17:00";
    const option = (time: string) => daily(text, [{ ...first, time }, last]);
    const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
    const a = option("08:00:00.0"), b = option("08:00:00.00");
    expect(compareDosages(a, b).status).toBe("equivalent");
    expect(compareDosages(a, b, exact).status).toBe("different");
    expect(compareDosages(b, a, exact).status).toBe("different");
    expect(compareDosages(a, option("08:00:00.0"), exact).status).toBe("equivalent");
    expect(compareDosages(a, option("08:01:00.0")).status).toBe("different");
  });
  it("distinguishes independently supplied clock annotations only under exact content", () => {
    const tagged = (valueString: string) => daily("before 08:00 or after 17:00",
      [{ ...first, windowExtensions: [{ url: "urn:clinic:shift", valueString }] }, last]);
    const a = tagged("early"), b = tagged("morning");
    expect(compareDosages(a, b, { mode: "custom", policy: { unknownContent: "exact" } }).status).toBe("different");
    expect(compareDosages(a, b, { mode: "custom", policy: { unknownContent: "ignore" } }).status).toBe("equivalent");
  });
  it("marks a missing clock bound without turning a known after limit into a complete window", () => {
    const missing: FhirExtension = { url: "beforeClockOption", _valueTime: {
      extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }]
    } };
    const lower = { relation: AdviceRelation.After as const, time: "06:00:00" };
    for (const absent of [false, true]) {
      const row = wire("", [absent ? { ...lower, windowId: "first", windowExtensions: [missing] } : lower]);
      const native = importCanonicalCourse(row);
      for (const input of [row, native, structuredClone(projectCanonicalCourse(native).fhirNext)]) {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toMatch(/after 0?6:00/i);
        expect(/timing requires review/i.test(en)).toBe(absent);
        expect(/ตรวจสอบ/.test(formatSig(input, "long", { locale: "th" }))).toBe(absent);
        const wireValue = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
        expect(JSON.stringify(wireValue).includes("data-absent-reason")).toBe(absent);
      }
    }
  });

  it("does not derive round eligibility from retained wire metadata at execution time", () => {
    const missing: FhirExtension = { url: "beforeClockOption", _valueTime: {
      extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }]
    } };
    const after = { relation: AdviceRelation.After, time: "06:00:00" };
    const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 1, frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } };
    for (const incomplete of [false, true]) {
      const course = importCanonicalCourse(daily("", [incomplete ? { ...after, windowExtensions: [missing] } : after]));
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      graph.primaryOwnership = { ...graph.primaryOwnership, administrationActionIndex: 0 };
      const alternate = graph.actions[0].args[1].clockAlternatives![0];
      if (incomplete) delete alternate.windowExtensions;
      else alternate.windowExtensions = [missing];
      if (incomplete) expect(() => nextDueDoses(course, options)).toThrow(/round/i);
      else expect(nextDueDoses(course, options)).toEqual(["2027-01-01T09:00:00+00:00"]);
    }
  });
  it("ignores a measured lead ID for wording while keeping every clinical limit visible", () => {
    const label = "15 minutes before 08:00 or after 17:00";
    for (const value of [15, 30]) {
      const lead = { value, unit: "min", id: "clinical-lead" };
      const row = wire(label, [{ ...first, quantity: lead }, last]);
      const native = importCanonicalCourse(row);
      for (const input of [row, native, structuredClone(projectCanonicalCourse(native).fhirNext)]) {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.split("17:00")).toHaveLength(value === 15 ? 2 : 3);
        if (value !== 15) expect(en).toContain("30");
        expect(JSON.stringify(projectCanonicalCourse(importCanonicalCourse(input)).fhir)).toContain("clinical-lead");
      }
    }
  });

  it("marks the incomplete choice alone and retains its surviving limit", () => {
    const absent = { url: "afterClockOption", _valueTime: {
      extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }]
    } };
    const option = { ...first, windowId: "early", windowExtensions: [absent] };
    for (const text of ["", "before 08:00 or after 17:00"]) {
      const row = wire(text, [option, last]);
      const native = importCanonicalCourse(row);
      for (const input of [row, native, structuredClone(projectCanonicalCourse(native).fhirNext)]) {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toMatch(/timing requires review.*before 0?8:00.*or.*after 17:00/i);
        expect(en.match(/timing requires review/gi)).toHaveLength(1);
        expect(en.match(/17:00/g)).toHaveLength(1);
      }
    }
  });

  it("renders all the typed bounds of a textless Time without sharing a lead", () => {
    const row = wire("", [{ ...first, quantity: { value: 15, unit: "min" } },
      { ...last, and: [{ relation: AdviceRelation.Before, time: "21:00:00" }] }]);
    const native = importCanonicalCourse(row);
    for (const input of [row, native, structuredClone(projectCanonicalCourse(native).fhirNext)]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/Reinsert.*ring.*15 minutes before 0?8:00.* or .*after 17:00.* and .*before 21:00/i);
      expect(text.match(/15 minutes/g)).toHaveLength(1);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toMatch(/15 นาที.*ก่อน.*08:00.*หรือ.*หลัง.*17:00.*และ.*ก่อน.*21:00/);
    }
  });

  it("retains the quantity element ID on a fresh measured clock option", () => {
    const sourceText = "Reinsert the ring";
    const quantity: FhirExtension = { url: "quantity", id: "lead", extension: [
      { url: "value", valueDecimal: 15 }, { url: "unit", valueString: "min" }
    ] };
    const supplied: FhirExtension[] = [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph", extension: [
        { url: "sourceText", valueString: sourceText }, { url: "sourceLocale", valueCode: "en" },
        { url: "action", extension: [
          { url: "force", valueCode: "sequence" }, { url: "predicateLemma", valueString: "reinsert" },
          { url: "predicateDisplay", valueString: "Reinsert" }, { url: "sourceText", valueString: sourceText },
          { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: sourceText.length },
          { url: "argument", extension: [
            { url: "role", valueCode: "object" }, { url: "text", valueString: "the ring" }
          ] },
          { url: "argument", extension: [
            { url: "role", valueCode: "time" },
            { url: "clockWindowOption", extension: [{ url: "beforeClockOption", valueTime: first.time }, quantity] },
            { url: "afterClockOption", valueTime: last.time }
          ] }
        ] }
      ]
    }];
    const pristine = structuredClone(supplied);
    const decoded = parseInstructionGraphExtension(supplied)!;
    expect(decoded.actions[0].args[1].clockAlternatives?.[0].quantity)
      .toMatchObject({ id: "lead", value: 15, unit: "min" });
    const nested = (items: FhirExtension[]): FhirExtension | undefined => {
      for (const item of items) {
        if (item.url === "quantity") return item;
        const child = item.extension && nested(item.extension);
        if (child) return child;
      }
    };
    expect(nested([buildInstructionGraphExtension(decoded)!])).toStrictEqual(quantity);
    expect(supplied).toStrictEqual(pristine);
  });

  it("respects measured reordered windows and separately declared element identity", () => {
    const lead = (id: string) => ({ ...first, quantity: { id, value: 15, unit: "min" } });
    const early = daily("15 minutes before 08:00 or after 17:00", [lead("a"), last]);
    const late = daily("after 17:00 or 15 minutes before 08:00", [last, lead("b")]);
    expect(compareDosages(early, late).status).toBe("equivalent");
    expect(compareDosages(early, late, { mode: "custom", policy: { generatedIds: "preserve" } }).status)
      .toBe("different");
  });
});

it.each(["clock", "different-argument"] as const)(
  "preserves an explicitly encoded action relation only for its %s owner across the clinical and wire inputs",
  owner => {
    const sourceText = "Reinsert one ring";
    const course = importCanonicalCourse([{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "ring" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } }
    }]);
    const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en",
      primaryOwnership: { administrationActionIndex: 0 }, actions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "reinsert", display: "Reinsert" },
        relation: AdviceRelation.Before, sourceText, span: { start: 0, end: sourceText.length },
        args: [
          ...(owner === "different-argument" ? [{ role: AdviceArgumentRole.Activity,
            text: "Exercise", relation: AdviceRelation.Before }] : []),
          { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00:00" }
        ]
      }] };
    const graphRow = { ...projectCanonicalCourse(course).fhir[0], extension: [buildInstructionGraphExtension(graph)!] };
    const canonical = importCanonicalCourse([graphRow]);
    const projection = projectCanonicalCourse(canonical);
    const from = "2027-01-01T00:00:00Z";
    const query = { from, orderedAt: from, timeZone: "UTC", limit: 1,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } };
    for (const v of [canonical, [graphRow], projection.fhir, projection.fhirNext]) {
      const detached = JSON.parse(JSON.stringify(v));
      if (owner === "clock") expect(() => nextDueDoses(detached, query)).toThrow(/round/i);
      else expect(nextDueDoses(detached, query)).toEqual(["2027-01-01T09:00:00+00:00"]);
    }
  }
);
