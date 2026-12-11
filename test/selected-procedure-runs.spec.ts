import { expect, it } from "vitest";
import { AdviceArgumentRole, fromFhir, importCanonicalCourse, nextDueDoses, parseSig } from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { parseClauseSign } from "../src/parser";

const skin = { site: "the skin", relation: "before", activity: "rinsing with water" };
const wound = { site: "the wound", relation: "after", activity: "rinsing with warm water" };

it.each([
  { text: "Clean the skin before rinsing with water and clean the wound after rinsing with warm water.", first: skin, second: wound },
  { text: "Clean the wound after rinsing with warm water and clean the skin before rinsing with water.", first: wound, second: skin }
])("keeps the Site and its own local Activity on each action in $text", ({ text, first, second }) => {
  const parsed = parseSig(text, { locale: "en" });
  const roundTrip = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" });
  for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(parsed.fhir[0].extension)!, roundTrip.meta.canonical.clauses[0].instructionGraph!]) {
    expect(graph.actions).toHaveLength(2);
    for (let i = 0; i < graph.actions.length; i++) {
      const expected = i ? second : first;
      const action = graph.actions[i];
      expect(action.predicate.lemma).toBe("clean");
      expect(action.args.find(arg => arg.role === "site")?.text).toBe(expected.site);
      expect(action.args.find(arg => arg.role === "activity")).toMatchObject({
        relation: expected.relation, text: expected.activity
      });
    }
  }
}, 30000);

it.each([false, true])("keeps the local rinse and its material off the oral dose with competing Site codes (registered Activity %s)", registered => {
  const site = "external intimate area", activity = "rinse with clean water";
  const text = "Clean external intimate area before rinse with clean water then take 1 tablet daily";
  const parsed = parseSig(text, {
    locale: "en",
    siteCodeMap: { [site]: { coding: { system: "urn:clinic", code: "clinic-site", display: site } } },
    instructionConceptMap: {
      [site]: { role: AdviceArgumentRole.Site, code: "preferred", display: site },
      ...registered ? { [activity]: { role: AdviceArgumentRole.Activity, code: "clinic-event", display: activity } } : {}
    }
  });
  const dose = parsed.fhir[0];
  expect(dose.site).toBeUndefined();
  expect(dose.doseAndRate?.[0].doseQuantity?.value).toBe(1);
  expect(dose.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  const roundTrip = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" });
  for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(dose.extension)!, roundTrip.meta.canonical.clauses[0].instructionGraph!]) {
    expect(graph.actions).toHaveLength(1);
    const action = graph.actions[0];
    expect(action.predicate.lemma).toBe("clean");
    expect(action.args.find(arg => arg.role === "site")).toMatchObject({ text: site, conceptId: "preferred" });
    const rinse = action.args.find(arg => arg.role === "activity");
    expect(rinse).toMatchObject({ text: activity, relation: "before" });
    if (registered) expect(rinse?.conceptId).toBe("clinic-event");
  }
}, 30000);

it("keeps repeated procedure arguments distinct around a measured preparation and timed administration", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; rub to form foam; clean external intimate area; " +
    "then rinse with clean water; use in the morning in the evening. Do not douche the vagina";
  const result = parseSig(source, { locale: "en" });
  const imported = fromFhir(JSON.parse(JSON.stringify(result.fhirNext)), { locale: "en" });
  expect(result.fhir[0].site).toBeUndefined();
  expect(result.fhir[0].timing?.repeat?.when).toEqual(["MORN", "EVE"]);
  expect(result.fhir[0].doseAndRate?.[0].doseRange).toMatchObject({
    low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" }
  });
  for (const graph of [result.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(result.fhir[0].extension)!, imported.meta.canonical.clauses[0].instructionGraph!]) {
    expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual([
      "shake", "pour", "mix", "rub", "clean", "rub", "clean", "rinse", "douche"
    ]);
    expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: 1, preparation: "amount" });
    expect(graph.actions[1].args.find(arg => arg.role === "destination")?.text).toBe("the palm");
    expect(graph.actions[8].polarity).toBe("negate");
    for (const action of graph.actions) expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
  }
}, 30000);

it("keeps each cleansing activity local and schedules the final manner exactly twice daily", () => {
  const source = "Clean the skin before rinse with water and clean the wound after rinse with clean water " +
    "before shake bottle then apply a thin layer twice daily";
  const parsed = parseSig(source, { locale: "en" });
  const start = "2027-01-01T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 3,
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const member = course.stages[0].administrations[0];
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const manners = member.additionalInstructions?.filter(row => row.coding?.some(code => code.code === "420162004"));
    expect(manners).toHaveLength(1);
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions).toHaveLength(2);
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      expect(action.predicate.lemma).toBe("clean");
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Site)?.text).toBe(i ? "the wound" : "the skin");
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Activity)).toMatchObject(i
        ? { relation: "after", text: "rinse with clean water before shake bottle" }
        : { relation: "before", text: "rinse with water" });
    }
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00", "2027-01-02T08:00:00+00:00"
    ]);
  }
}, 30000);

it("keeps a registered material on the second rinse without changing the first rinse", () => {
  const source = "Clean the skin before rinse with water and clean the wound after rinse with clean water " +
    "before shake bottle then apply a thin layer twice daily";
  const { synsem } = parseClauseSign(source, { locale: "en", instructionConceptMap: {
    "clean water": { role: AdviceArgumentRole.Material, code: "clinicLiquid", display: "Liquid" }
  } })!;
  const events = synsem.cont.eventSelections!;
  expect(events).toHaveLength(2);
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    expect(event.owner).toBe(synsem.valence.instructionActions![i]);
    expect(event.owner!.args.find(arg => arg.role === AdviceArgumentRole.Site)?.text)
      .toBe(i ? "the wound" : "the skin");
    const inner = event.daughters[0].nominal.actionSynsem!;
    const rinse = inner.valence.instructionActions![0];
    expect(rinse.predicate.lemma).toBe("rinse");
    const liquid = inner.cont.eventSelections![0];
    expect(liquid.owner).toBe(rinse);
    expect(liquid.arguments![0]).toBe(rinse.args[0]);
    const argument = rinse.args[0];
    expect(argument).toMatchObject(i
      ? { role: AdviceArgumentRole.Material, conceptId: "clinicLiquid", text: "clean water" }
      : { role: AdviceArgumentRole.Substance, conceptId: "water", text: "water" });
    expect(source.slice(argument.span!.start, argument.span!.end)).toBe(argument.text);
  }
  expect(synsem.head.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
}, 30000);

it.each([
  ["", ""],
  ["", " as needed"],
  ["", " as needed for pain"],
  [" as needed", " as needed"]
])("keeps twice-daily use%s separate from a once-daily wound application%s", (first, second) => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse the eye; use twice daily" + first +
    "; apply to the wound once daily" + second + ".";
  const result = parseSig(source, { locale: "en" });
  expect(result.fhir).toHaveLength(2);
  expect(result.fhir[0].site).toBeUndefined();
  expect(result.fhir[0].doseAndRate?.[0].doseRange).toMatchObject({
    low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" }
  });
  expect(result.fhir[1].site?.text).toBe("wound");
  expect(result.fhir[1].doseAndRate).toBeUndefined();
  if (second === " as needed for pain") {
    const indication = [{ text: "pain", coding: [{ code: "22253000" }] }];
    expect(result.fhir[0].asNeededFor).toBeUndefined();
    expect(result.fhir[1].asNeededFor).toMatchObject(indication);
    const components = [];
    for (const step of result.fhirNext.step ?? []) components.push(...step.component);
    expect(components).toHaveLength(2);
    expect(components[0].asNeededFor).toBeUndefined();
    expect(components[1].asNeededFor).toMatchObject(indication);
  }
  for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const members = [];
    for (const stage of importCanonicalCourse(input).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].asNeeded).toBe(first ? true : undefined);
    expect(members[1].asNeeded).toBe(second ? true : undefined);
    expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(members[1].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: 1, preparation: "amount" });
    expect(graph.actions[1].args.find(arg => arg.role === "destination")?.text).toBe("the palm");
    const last = graph.actions[graph.actions.length - 1];
    expect(last.predicate.lemma).toBe("rinse");
    expect(last.args.find(arg => arg.role === AdviceArgumentRole.Site)?.text).toBe("the eye");
  }
}, 30000);

it.each(["as needed for 7 days", "for 7 days as needed", "as needed for 7 days then take 1 tablet daily"])(
  "keeps the Duration on its application and the measured daughters independent in %s", suffix => {
    const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
      "rub to form foam; clean external intimate area; then rinse the eye; use twice daily; " +
      "apply to the wound once daily " + suffix + ".";
    const result = parseSig(source, { locale: "en" });
    const sequel = suffix.includes("tablet");
    for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
      JSON.parse(JSON.stringify(result.fhirNext))]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(sequel ? 2 : 1);
      const initial = stages[0].administrations;
      expect(initial).toHaveLength(2);
      expect(initial[0].schedule?.recurrence?.frequency).toBe(2);
      expect(initial[0].syntax?.instructionGraph?.primaryOwnership?.dose).toMatchObject({
        actionIndex: 1, preparation: "amount"
      });
      expect(initial[1].asNeeded).toBe(true);
      expect(initial[1].schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d"
      });
      const length = initial[1].schedule?.recurrence?.courseLength;
      expect(length?.value).toBe(7);
      expect(length?.code ?? length?.unit).toBe("d");
      expect(initial[1].amounts?.length ?? 0).toBe(0);
      if (sequel) {
        const tablet = stages[1].administrations.find(member => member.amounts?.[0].quantity?.unit === "tab");
        expect(tablet?.amounts?.[0].quantity?.value).toBe(1);
        expect(tablet?.schedule?.recurrence?.frequency).toBe(1);
        expect(tablet?.asNeeded).toBeUndefined();
      }
    }
  }, 30000
);
