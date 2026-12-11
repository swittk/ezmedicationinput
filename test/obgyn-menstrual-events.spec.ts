import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, combineMultilingualDosages, formatSig, importCanonicalCourse, nextDueDoses, parseInstructionGraphExtension, parseSig,
  projectCanonicalCourse, toFhirR5Dosages
} from "../src";
import { AdviceArgumentRole, AdviceRelation, CanonicalInstructionCondition } from "../src/types";

const holdSources = [
  "Insert 1 tablet vaginally once daily at bedtime. หากมีประจำเดือนให้หยุดยา เริ่มเหน็บต่อหลังประจำเดือนหมด.",
  "Insert 1 tablet vaginally once daily at bedtime. If menstrual bleeding is present, stop medication; then resume insertion after menstruation ends."
];
const deferSources = [
  "Insert 1 tablet vaginally at bedtime once. หากมีประจำเดือนให้รอจนประจำเดือนหมดก่อนเริ่มเหน็บยา.",
  "Insert 1 tablet vaginally at bedtime once. If menstrual bleeding is present, wait until menstruation ends before starting insertion."
];
const presence = {
  role: AdviceArgumentRole.Condition,
  conceptId: "menstruation-present",
  coding: expect.objectContaining({ system: "http://snomed.info/sct", code: "289894009" })
};
const ending = {
  conceptId: "menstruation-end",
  components: [
    expect.objectContaining({ role: "head", coding: expect.objectContaining({ code: "D008598" }) }),
    expect.objectContaining({ role: "qualifier", coding: expect.objectContaining({ code: "261782000" }) })
  ]
};
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const graphs = (parsed: ReturnType<typeof parseSig>) => {
  const strict = toFhirR5Dosages(parsed.fhir, parsed.course);
  const r5 = projectCanonicalCourse(importCanonicalCourse(fresh(strict)));
  const r6 = projectCanonicalCourse(importCanonicalCourse(fresh(parsed.fhirNext)));
  return [
    parsed.meta.canonical.clauses[0].instructionGraph,
    parseInstructionGraphExtension(r5.fhir[0].extension),
    parseInstructionGraphExtension(r6.fhirNext.step[0].component[0].extension)
  ];
};

describe("scoped menstrual events", () => {
  it("keeps the original primary dose under its later use-only eligibility", () => {
    const source = "Take 2 tablets orally three times daily. ใช้เฉพาะวันที่มีประจำเดือนมามาก หยุดยาเมื่อเลือดประจำเดือนหยุด ห้ามรับประทานเกิน 5 วันต่อรอบเดือน.";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.method?.text).toBe("Take");
    expect(clause.method?.coding?.code).toBe("738990001");
    expect(clause.dose).toMatchObject({ value: 2, unit: "tab" });
    expect(clause.schedule).toMatchObject({ frequency: 3, cycleDayConstraint: { maxTreatmentDays: 5 } });
    expect(clause.clinicalAdjuncts?.condition).toMatchObject({ kind: "state", expected: true, finding: { code: "386692008" } });
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(course.stages[0].administrations[0].amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/Take 2 tablets orally three times daily only if heavy menstrual bleeding/i);
      expect(en).not.toMatch(/Take 2 tablets[.;]|[ก-๙]/iu);
      expect(en).toMatch(/stop when menstruation ends/i);
      expect(en).toContain("no more than 5 days per menstrual cycle");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(holdSources)("links a scoped stop to a separate resumption: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(clause.route?.code).toBe("16857009");
    expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, when: ["HS"] });
    for (const graph of graphs(parsed)) {
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["stop", "resume-insertion"]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.If, toActionIndex: 0, condition: expect.objectContaining(presence)
      }));
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1
      }));
      expect(graph?.actions[1]).toMatchObject({
        args: [expect.objectContaining({ ...ending, relation: AdviceRelation.After })]
      });
      if (source === holdSources[0]) {
        expect(graph?.relations?.filter(relation => relation.kind === AdviceRelation.If).map(relation => relation.toActionIndex)).toEqual([0]);
        expect(graph?.relations?.filter(relation => relation.kind === AdviceRelation.Then)).toEqual([
          expect.objectContaining({ fromActionIndex: 0, toActionIndex: 1, implicit: true, span: { start: 73, end: 74 } })
        ]);
        expect(clause.schedule?.activityTiming).toBeUndefined();
      }
    }
    const english = formatSig(fresh(parsed.fhirNext), "long", { locale: "en", realizationMode: "normalized" });
    if (source === holdSources[0]) {
      // Adjacent procedures retain their implicit sequence without inserting an explicit connector.
      expect(english).toBe("Insert 1 tablet vaginally once daily at bedtime. If menstrual bleeding is present, stop; resume insertion after menstruation ends.");
    } else expect(english).toContain("If menstrual bleeding is present, stop; then resume insertion after menstruation ends.");
    expect(formatSig(fresh(parsed.fhirNext), "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("เหน็บยาต่อหลังประจำเดือนหมด");
  });

  it.each(deferSources)("selects two independently bounded wait activities: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    for (const graph of graphs(parsed)) {
      expect(graph?.actions).toHaveLength(1);
      expect(graph?.actions[0]).toMatchObject({
        predicate: { lemma: "wait" },
        args: [
          expect.objectContaining({ ...ending, relation: AdviceRelation.Until }),
          expect.objectContaining({ conceptId: "insertion-start", relation: AdviceRelation.Before })
        ]
      });
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.If, toActionIndex: 0, condition: expect.objectContaining(presence)
      }));
    }
    const en = formatSig(fresh(parsed.fhirNext), "long", { locale: "en", realizationMode: "normalized" });
    expect(en).toContain("If menstrual bleeding is present, wait until menstruation ends before starting insertion.");
    expect(en.match(/starting insertion/gu)).toHaveLength(1);
  });

  it("keeps an exact predicate source span and supports externally registered findings", () => {
    const source = "If the dressing is saturated, wait ten minutes.";
    const coding = { system: "urn:example:clinic", code: "saturated-dressing" };
    const result = parseSig(source, {
      instructionConceptMap: { "the dressing is saturated": { role: AdviceArgumentRole.Condition, coding } }
    });
    for (const graph of graphs(result)) {
      const predicate = graph?.relations?.find(relation => relation.kind === AdviceRelation.If)?.condition;
      expect(predicate).toMatchObject({ text: "the dressing is saturated", coding });
      expect(source.slice(predicate?.span?.start, predicate?.span?.end)).toBe("the dressing is saturated");
    }
    const opaque = parseSig(source).meta.canonical.clauses[0].instructionGraph?.relations?.[0].condition;
    expect(opaque).toMatchObject({ role: AdviceArgumentRole.Condition, text: "the dressing is saturated" });
    expect(opaque && !("operator" in opaque) ? opaque.coding : undefined).toBeUndefined();
    expect(opaque && !("operator" in opaque) ? opaque.conceptId : undefined).toBeUndefined();
  });

  it.each([
    { predicate: "the dressing is saturated", leaves: ["the dressing is saturated"] },
    { predicate: "the dressing is saturated or fever", leaves: ["the dressing is saturated", "fever"] }
  ])("rebases every typed predicate leaf in a later segment: $predicate", ({ predicate, leaves }) => {
    const source = "1 tab PO QAM x7d; 2 tabs PO HS x7d. If " + predicate + ", wait ten minutes.";
    const parsed = parseSig(source, {
      instructionConceptMap: {
        "the dressing is saturated": {
          role: AdviceArgumentRole.Condition, coding: { system: "urn:example:clinic", code: "saturated-dressing" }
        }
      }
    });
    const clause = parsed.meta.canonical.clauses[1];
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    const leafTexts = (condition: CanonicalInstructionCondition): string[] => "operator" in condition
      ? condition.operands.flatMap(leafTexts)
      : [source.slice(condition.span?.start, condition.span?.end)];
    const scope = clause.instructionScopes?.find(value => value.kind === AdviceRelation.If);
    const relation = clause.instructionGraph?.relations.find(value => value.kind === AdviceRelation.If);
    expect(scope?.condition).toBeDefined();
    expect(relation?.condition).toBeDefined();
    expect(leafTexts(scope!.condition!)).toEqual(leaves);
    expect(leafTexts(relation!.condition!)).toEqual(leaves);
    expect(source.slice(scope!.span.start, scope!.span.end)).toContain(predicate);
  });

  it("compares the typed wait predicate across paired English and Thai wording", () => {
    const [thai, english] = deferSources;
    const th = fresh(parseSig(thai).fhirNext);
    const en = fresh(parseSig(english).fhirNext);
    const options = { pairedText: ["stages[0].administrations[0].patientInstruction"] };
    expect(combineMultilingualDosages({ en, th }, options).ok).toBe(true);
    const different = parseSig(english, {
      instructionConceptMap: {
        "menstrual bleeding is present": {
          role: AdviceArgumentRole.Condition, code: "menstruation-present",
          coding: { system: "urn:example:clinic", code: "different-finding" }
        }
      }
    });
    expect(combineMultilingualDosages({ en: fresh(different.fhirNext), th }, options)).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].instructionGraph", reason: "different-meaning" }]
    });
  });

});


describe("authored menstrual event course boundaries", () => {
  it.each([
    { source: "1 tab po bid for 5 days starting on the first day of menstruation",
      boundary: "phaseStart" as const, text: "starting on the first day of menstruation", frequency: 2, days: 5 },
    { source: "1 tab po daily until menstruation starts, then stop",
      boundary: "phaseEnd" as const, text: "until menstruation starts", frequency: 1, days: undefined }
  ])("retains an unresolved event instead of inventing calendar doses: $source", ({ source, boundary, text, frequency, days }) => {
    const parsed = parseSig(source), parsedBefore = JSON.stringify(parsed);
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 12 };
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      if (days !== undefined) expect(member.schedule?.recurrence?.courseLength).toMatchObject({ value: days });
      else expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      const selectedBoundary = member[boundary] ?? (boundary === "phaseStart" ? course.stages[0].start : course.stages[0].end);
      expect(selectedBoundary).toMatchObject({ description: text });
      if (boundary === "phaseStart") expect(selectedBoundary).toMatchObject({
        anchor: "coded-event", contextCode: { coding: [{ system: "http://snomed.info/sct", code: "769564007" }] }
      });
      else expect(selectedBoundary).toMatchObject({ anchor: "unresolved" });
      expect(member.schedule?.recurrence?.calendarWindow).toBeUndefined();
      expect(member.onsetDays).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(() => nextDueDoses(input, query)).toThrow(/treatment-start offset|boundary|resolve|event/iu);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 5, durationUnit: "d" }))
        .toThrow(/treatment-start offset|boundary|resolve|event/iu);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const eventText = boundary === "phaseStart" ? "the first day of menstruation" : text;
      expect(en.split(eventText)).toHaveLength(2);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (boundary === "phaseStart") {
        expect(th.split("วันแรกที่ประจำเดือนมา")).toHaveLength(2);
        expect(th).not.toContain("first day");
      } else expect(th.split(text)).toHaveLength(2);
      expect(en).not.toMatch(/first;|day;|until, stop/iu);
      if (boundary === "phaseEnd") expect(en).toMatch(/stop/iu);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
});
