import { describe, expect, it } from "vitest";
import { FhirPeriodUnit } from "../src/types";
import {
  calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, projectCanonicalCourse, RouteCode
} from "../src/index";

describe("prepared application with a selected treatment locus", () => {
  const prefix = "Shake bottle before use; pour product 1-2 mL into the palm; ";
  it.each([
    ["clean the wound; apply twice daily", "wound"],
    ["wash clinic region; apply twice daily", "clinic region"]
  ])("keeps the transfer local and administers the measured product at the selected locus in %s", (tail, target) => {
    const source = prefix + tail;
    const parsed = parseSig(source, target === "wound" ? { locale: "en" } : { locale: "en",
      siteCodeMap: { "clinic region": { text: target, treatmentLocus: true, routeHint: RouteCode["Topical route"] } } });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      expect(member.target?.text).toBe(target);
      const owner = graph.primaryOwnership!, dose = owner.dose!;
      expect(graph.actions[owner.administrationActionIndex!].predicate.lemma).toBe("apply");
      const pour = graph.actions[dose.actionIndex];
      expect(pour.predicate.lemma).toBe("pour");
      expect(pour.args[dose.argumentIndex].quantity).toEqual({ range: { low: 1, high: 2 }, unit: "mL" });
      expect(pour.args.find(argument => argument.role === "destination")?.text).toBe("the palm");
      for (const action of graph.actions) expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } });
      const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
      const due = nextDueDosesDetailed(input, query);
      expect(due).toHaveLength(4);
      for (const item of due) expect(item.administration.amounts?.[0].range?.high).toMatchObject({ value: 2, unit: "mL" });
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "mL", quantityKind: "maximum" });
      expect(input).toStrictEqual(before);
    }
  });
  it("retains the local Sites of separate preparation steps before scheduled use", () => {
    const source = prefix + "rub to form foam; clean skin; then rinse hands; use in the morning in the evening.";
    const parsed = parseSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      expect(member.target).toBeUndefined();
      expect(member.route).toBeUndefined();
      expect(member.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["shake", "pour", "rub", "clean", "rinse"]);
      const dose = graph.primaryOwnership!.dose!, transfer = graph.actions[dose.actionIndex];
      expect(transfer.args[dose.argumentIndex].quantity).toEqual({ range: { low: 1, high: 2 }, unit: "mL" });
      expect(transfer.args.find(arg => arg.role === "destination")?.text).toBe("the palm");
      expect(graph.actions[4].args.find(arg => arg.role === "site")?.text).toBe("hands");
      const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        limit: 2, eventClock: { MORN: "08:00", EVE: "19:00" } };
      expect(nextDueDosesDetailed(input, query)).toHaveLength(2);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "mL", quantityKind: "maximum" });
    }
  });
  it.each([
    ["Shake bottle before use; wash hands after use", "1-2", 14],
    ["Clean the wound before use; wash hands", "3", 21]
  ] as const)("keeps the Activity and local Site in the instructions for %s", (steps, amount, total) => {
    const source = steps + "; pour " + (amount === "3" ? "" : "product ") + amount + " mL into the palm; clean the wound; apply a thin layer daily";
    const parsed = parseSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      expect(member.target?.text).toBe("wound");
      expect(member.schedule?.recurrence?.frequency).toBe(1);
      expect(graph.actions[1].args.find(arg => arg.role === "site")?.text).toBe("hands");
      expect(graph.actions[0].args.find(arg => arg.role === "activity")?.text).toBe("use");
      expect(graph.actions[graph.primaryOwnership!.dose!.actionIndex].predicate.lemma).toBe("pour");
      expect(graph.actions[graph.primaryOwnership!.administrationActionIndex!].predicate.lemma).toBe("apply");
      for (const action of graph.actions) expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
      const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      expect(nextDueDosesDetailed(input, query)).toHaveLength(2);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: total, unit: "mL" });
    }
  });
  it("keeps the measured product on the explicitly selected rash and the cup on the transfer", () => {
    const source = "Pour 3 mL into a cup and apply to the rash in the evening on Friday.";
    const parsed = parseSig(source);
    const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
      eventClock: { EVE: "18:20" }, limit: 2 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      expect(member.target?.text).toBe("rash");
      const owner = graph.primaryOwnership!;
      const transfer = graph.actions[owner.dose!.actionIndex];
      expect(transfer.args.find(arg => arg.role === "destination")?.text).toBe("a cup");
      expect(graph.actions[owner.administrationActionIndex!].predicate.lemma).toBe("apply");
      const due = nextDueDosesDetailed(input, query);
      expect(due[0].time).toBe("2027-01-08T18:20:00+00:00");
      expect(due[0].administration.amounts?.[0].quantity).toMatchObject({ value: 3, unit: "mL" });
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "mL", quantityKind: "scheduled" });
    }
  });
  it("keeps a different amount on the consuming Action", () => {
    const parsed = parseSig(prefix + "clean the wound; apply 1 g twice daily", { locale: "en" });
    const applications = parsed.fhir.filter(row => row.site?.text === "wound");
    expect(applications).toHaveLength(1);
    expect(applications[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
  });
  it("keeps the final measured application separate from the transfer and local rinse", () => {
    const source = prefix + "clean the wound; rinse hands; apply 1 g to the wound three times daily.";
    const parsed = parseSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      let applications = 0, rinses = 0;
      for (const stage of course.stages) for (const member of stage.administrations) {
        for (const action of member.syntax?.instructionGraph?.actions ?? []) {
          if (action.predicate.lemma !== "rinse") continue;
          expect(action.args.find(arg => arg.role === "site")?.text).toBe("hands");
          expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
          rinses++;
        }
        if (member.target?.text !== "wound") continue;
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "g" } }]);
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
        applications++;
      }
      expect(applications).toBe(1);
      expect(rinses).toBe(1);
    }
  });
  it("does not borrow a different registered Site as an implicit recipient", () => {
    const parsed = parseSig(prefix + "wash clinic region; apply twice daily", { locale: "en",
      siteCodeMap: { "clinic region": { text: "clinic region", routeHint: RouteCode["Topical route"] } } });
    expect(parsed.fhir.find(row => row.timing?.repeat?.frequency === 2)?.site).toBeUndefined();
    expect(parsed.fhir.some(row => row.site?.text === "clinic region" && row.doseAndRate?.length)).toBe(false);
  });
});
