import { expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: "d" as const,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] }, byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [fresh(result.meta.canonical.course!), fresh(result.fhir), fresh(result.fhirNext),
    fresh(toFhirR5Dosages(result.fhir, result.course))];
}

function labels(input: ReturnType<typeof views>[number]) {
  return (["en", "th"] as const).map(locale => formatSig(input, "long", { locale, realizationMode: "normalized" }));
}

function checkWarning(source: string, first: string, second: string) {
  for (const input of views(parseSig(source))) {
    const [en, th] = labels(input);
    expect(en).toContain(first + "; do not take 1 tablet " + second);
    expect(en).not.toContain("Take with milk.");
    expect(th).toContain("ห้ามผสม");
    expect(th).toContain("ห้ามรับประทาน");
    expect(nextDueDoses(input, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "missing-dose" }));
  }
}

it("keeps the preparation cadence independent of the prohibited tablet clock", () => {
  checkWarning("Do not mix 1 sachet twice daily in water or take 1 tablet at 8 am",
    "Do not mix 1 sachet twice daily in water", "at 08:00:00.");
});

it("retains the material inside the negative action in both languages", () => {
  checkWarning("Do not mix 1 sachet twice daily with milk or take 1 tablet daily",
    "Do not mix 1 sachet twice daily with milk", "once daily.");
  checkWarning("ห้ามผสมยา 1 ซอง วันละ 2 ครั้ง กับนม หรือ รับประทานยา 1 เม็ด วันละครั้ง",
    "with milk twice daily", "once daily.");
});

it("preserves a separate following warning without detaching the mixing medium", () => {
  const source = "Do not mix 1 sachet twice daily with milk or take 1 tablet daily. Do not crush the tablets.";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const input of views(result)) {
    const [en, th] = labels(input);
    expect(en).toContain("Do not mix 1 sachet twice daily with milk");
    expect(en).toContain("do not take 1 tablet once daily");
    expect(en).toContain("Do not crush the tablets");
    expect(th).toContain("ห้ามผสม");
    expect(th).toContain("ห้ามรับประทาน");
    expect(th).toContain("ห้ามบด");
    const graphs = [];
    for (const stage of importCanonicalCourse(input).stages) {
      for (const administration of stage.administrations) {
        expect(administration.amounts ?? []).toEqual([]);
        expect(administration.schedule).toBeUndefined();
        if (administration.syntax?.instructionGraph?.actions.length) {
          graphs.push(administration.syntax.instructionGraph);
        }
      }
    }
    expect(graphs.map(graph => graph.actions.map(action => [action.predicate.lemma, action.polarity]))).toEqual([
      [["mix", AdvicePolarity.Negate], ["take", AdvicePolarity.Negate]], [["crush", AdvicePolarity.Negate]]
    ]);
    const [choice, warning] = graphs;
    const [mix, take] = choice.actions;
    const [crush] = warning.actions;
    const authoredArgument = (action: typeof mix, role: AdviceArgumentRole) => {
      const span = action.args.find(argument => argument.role === role)?.span;
      return span && source.slice(span.start, span.end);
    };
    expect(authoredArgument(mix, AdviceArgumentRole.Theme)).toBe("1 sachet");
    expect(authoredArgument(mix, AdviceArgumentRole.Time)).toBe("twice daily");
    expect(authoredArgument(mix, AdviceArgumentRole.Material)).toBe("milk");
    expect(authoredArgument(take, AdviceArgumentRole.Amount)).toBe("1 tablet");
    expect(authoredArgument(take, AdviceArgumentRole.Time)).toBe("daily");
    expect(authoredArgument(crush, AdviceArgumentRole.Object)).toBe("the tablets");
    const [or] = choice.connectorSpans ?? [];
    expect(or).toMatchObject({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    });
    expect(source.slice(or.start, or.end)).toBe("or");
    expect(warning.connectorSpans ?? []).toEqual([]);
    expect(nextDueDoses(input, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: expect.stringMatching(/^(?:missing-dose|timing-required)$/) }));
  }
});

it("closes the second signed schedule before the full stop following its medium", () => {
  checkWarning("Do not mix 1 sachet twice daily in water or take 1 tablet daily with milk.",
    "Do not mix 1 sachet twice daily in water", "once daily with milk.");
});

it.each([
  ["en", "Do not mix 1 sachet twice daily with milk or take 1 tablet daily. Do not crush the tablets.",
    "milk", "twice daily", "1 tablet", "daily", "Take 2 capsules at 07:00. "],
  ["th", "ห้ามผสม 1 ซอง วันละ 2 ครั้ง กับนม หรือกิน 1 เม็ด วันละครั้ง. ห้ามบดยา.",
    "นม", "วันละ 2 ครั้ง", "1 เม็ด", "วันละครั้ง", "กิน 2 แคปซูล เวลา 07:00. "]
] as const)("keeps the signed material and separate warning outside executable dosing in %s",
  (locale, source, material, prepCadence, peerAmount, peerCadence, standing) => {
    const result = parseSig(source, { locale });
    expect(result.meta.leftoverText).toBeFalsy();
    for (const wire of views(result)) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows.every(row => !row.amounts?.length && !row.schedule)).toBe(true);
      const groups = rows.map(row => row.syntax?.instructionGraph?.actions ?? []);
      expect(groups.map(group => group.map(action => [action.predicate.lemma, action.polarity]))).toEqual([
        [["mix", AdvicePolarity.Negate], ["take", AdvicePolarity.Negate]], [["crush", AdvicePolarity.Negate]]
      ]);
      const connector = rows[0].syntax?.instructionGraph?.connectorSpans?.[0];
      expect(connector).toMatchObject({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      });
      expect(source.slice(connector!.start, connector!.end)).toBe(locale === "en" ? "or" : "หรือ");
      expect(rows[1].syntax?.instructionGraph?.connectorSpans ?? []).toEqual([]);
      const [mix, take] = groups[0];
      const owned = (action: typeof mix, role: AdviceArgumentRole) => {
        const span = action.args.find(arg => arg.role === role)!.span!;
        return source.slice(span.start, span.end);
      };
      expect(owned(mix, AdviceArgumentRole.Material)).toBe(material);
      expect(owned(mix, AdviceArgumentRole.Time)).toBe(prepCadence);
      expect(owned(take, AdviceArgumentRole.Amount)).toBe(peerAmount);
      expect(owned(take, AdviceArgumentRole.Time)).toBe(peerCadence);
      expect(nextDueDoses(wire, week)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: wire, ...week })).toThrowError();
    }
    for (const wire of views(parseSig(standing + source, { locale }))) {
      expect(nextDueDoses(wire, week)).toEqual(["2027-01-04T07:00:00+00:00", "2027-01-05T07:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: wire, ...week })).toMatchObject({ totalUnits: 14, unit: "cap" });
    }
  });
