import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, projectCanonicalCourse, toFhirR5Dosages, type FhirDosage } from "../src";
import { cycleDayConstraintExtension, getCycleDayConstraint } from "../src/fhir";
import { createBoundaryPlan } from "../src/regimen/planner";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const normalized = (value: Parameters<typeof formatSig>[0]) =>
  formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
const cycleConcept = { system: "https://www.nlm.nih.gov/mesh", code: "D008597" };

describe("clinical review follow-through", () => {
  it.each([
    { repeat: "reapply topically", amount: undefined },
    { repeat: "reapply 2 g topically", amount: 2 }
  ])("keeps differently routed repeats independent: $repeat", ({ repeat, amount }) => {
    const source = `Apply 1 g vaginally every 2 hours and ${repeat} 30 minutes after swimming.`;
    const parsed = parseSig(source);
    const selected = createBoundaryPlan(source).selectedHpsgSign!.synsem.cont.utterance!;
    expect(selected.members).toHaveLength(2);
    const repeatHead = selected.members[1].synsem;
    expect(repeatHead.head.dose?.value).toBe(amount);
    expect(repeatHead.cont.eventSelections?.[0]).toMatchObject({
      representation: "schedule", owner: { predicate: { lemma: "reapply" } }
    });
    expect(selected.members[0].synsem.head.schedule?.activityTiming).toBeUndefined();
    expect(parsed.meta.canonical.clauses.map(clause => clause.route?.code)).toEqual(["16857009", "6064005"]);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const administrations = course.stages.flatMap(stage => stage.administrations);
      expect(administrations).toHaveLength(2);
      const [standing, repeated] = administrations;
      expect(standing.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(standing.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "h" });
      expect(repeated.amounts?.[0]?.quantity?.value).toBe(amount);
      expect(standing.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(normalized(input).match(/topically/giu)).toHaveLength(1);
      expect(normalized(input).match(/after swimming/giu)).toHaveLength(1);
      expect(repeated.schedule?.recurrence).toMatchObject({ activityTiming: [{ relation: "after", offset: 30 }] });
      expect(repeated.schedule?.recurrence?.period).toBeUndefined();
      expect(projectCanonicalCourse(course).fhir.map(row => row.route?.coding?.[0].code))
        .toEqual(["16857009", "6064005"]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("keeps compatible repeated routes on the additive timing construction", () => {
    const source = "Apply 1 g topically every 2 hours and reapply topically 30 minutes after swimming.";
    const parsed = parseSig(source);
    const selected = createBoundaryPlan(source).selectedHpsgSign!.synsem.cont.utterance!;
    expect(selected.members).toHaveLength(2);
    const repeatHead = selected.members[1].synsem;
    expect(repeatHead.head.dose?.value).toBe(1);
    expect(repeatHead.cont.eventSelections?.[0]).toMatchObject({
      representation: "schedule", owner: { predicate: { lemma: "reapply" } }
    });
    expect(selected.members[0].synsem.head.schedule?.activityTiming).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const administrations = course.stages.flatMap(stage => stage.administrations);
      expect(administrations).toHaveLength(2);
      expect(administrations.map(item => item.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
      expect(administrations.map(item => item.route?.coding?.[0]?.code)).toEqual(["6064005", "6064005"]);
      expect(administrations[1].schedule?.recurrence?.period).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("renders a supplied day-one Coding display without a registered concept", () => {
    const event = { system: "urn:clinic:event", code: "withdrawal-onset",
      display: "the first day of withdrawal bleeding" };
    const wire: FhirDosage = {
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      modifierExtension: [cycleDayConstraintExtension({ days: [1, 2, 3, 4, 5], cycleConcept,
        dayOneEvent: event, reason: "missing-or-unresolved-cycle-anchor",
        sourceText: "on days 1-5 of the menstrual cycle" })]
    };
    const projected = projectCanonicalCourse(importCanonicalCourse(wire));
    for (const input of [wire, fresh(projected.fhirNext)]) {
      const before = JSON.stringify(input);
      expect(normalized(input)).toContain("Count the first day of withdrawal bleeding as day 1.");
      const roundtrip = projectCanonicalCourse(importCanonicalCourse(input));
      expect(getCycleDayConstraint(roundtrip.fhir[0])?.dayOneEvent).toMatchObject(event);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains both authored phrases when day ordinals and a cap share a cycle", () => {
    const source = "Take 1 tablet daily on days 16-25 of the menstrual cycle, for no more than 5 days per menstrual cycle.";
    const parsed = parseSig(source);
    const constraint = parsed.meta.canonical.clauses[0].schedule?.cycleDayConstraint;
    expect(constraint).toMatchObject({ days: [16,17,18,19,20,21,22,23,24,25], maxTreatmentDays: 5, cycleConcept });

    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      const kept = getCycleDayConstraint(projected.fhir[0])!;
      expect(kept.sourceText).toContain("16-25");
      expect(kept.sourceText).toContain("5 days per menstrual cycle");
      expect(normalized(input).match(/For no more than 5 days per menstrual cycle/g)).toHaveLength(1);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([[1, "at least 1 consecutive hormone tablet"], [2, "at least 2 consecutive hormone tablets"]] as const)(
    "uses the counted noun for %s without changing the condition", (quantity, wording) => {
      const source = `Take 1 tablet daily. หากลืมยาเม็ดฮอร์โมนตั้งแต่ ${quantity} เม็ดติดต่อกัน ให้กินเม็ดที่ลืมล่าสุดทันที.`;
      const parsed = parseSig(source);
      const r6 = fresh(parsed.fhirNext);
      const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
      for (const input of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
        const before = JSON.stringify(input);
        const course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        const doses = members.filter(member => member.amounts?.length);
        expect(doses).toHaveLength(1);
        expect(doses[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(doses[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(doses[0].asNeeded).not.toBe(true);
        const graphs = members.flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
        expect(graphs.flatMap(graph => graph.actions)).toMatchObject([{
          predicate: { lemma: "take" },
          args: [{ role: "object", conceptId: "latest-missed-tablet" }, { role: "time", conceptId: "immediacy" }]
        }]);
        expect(graphs.flatMap(graph => (graph.relations ?? []).filter(relation => relation.kind === "if")))
          .toMatchObject([{ toActionIndex: 0, condition: {
            conceptId: "missed-hormone-tablet", quantity: { value: quantity, unit: "tab", comparator: ">=" }
          } }]);
        expect(nextDueDosesDetailed(input, query).map(dose =>
          [dose.time.slice(0, 10), dose.administration.amounts?.[0].quantity?.value]))
          .toEqual([["2027-01-04", 1], ["2027-01-05", 1]]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
        const text = normalized(input);
        expect(text).toContain(wording);
        if (quantity === 1) expect(text).not.toContain("1 consecutive hormone tablets");
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
      expect(parsed.meta.canonical.clauses[0].schedule?.frequency).toBe(1);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
    });
});
