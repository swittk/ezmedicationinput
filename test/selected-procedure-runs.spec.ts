import { expect, it } from "vitest";
import { TIMING_ABBREVIATIONS } from "../src/maps";
import { FHIR_GTS_TIMING_SYSTEM } from "../src/timing-coding";
import { ownsProcedureIndication } from "../src/hpsg/action-binding";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDosesDetailed, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole, fromFhir, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse } from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { parseClauseSign } from "../src/parser";

const skin = { site: "the skin", relation: "before", activity: "rinsing with water" };
const wound = { site: "the wound", relation: "after", activity: "rinsing with warm water" };

it.each([
  { text: "Clean the skin before rinsing with water and clean the wound after rinsing with warm water.", order: [skin, wound] },
  { text: "Clean the wound after rinsing with warm water and clean the skin before rinsing with water.", order: [wound, skin] },
  { text: "Clean the skin before rinsing with water and clean the wound after rinsing with warm water and clean the skin before rinsing with water.", order: [skin, wound, skin] }
])("keeps the Site and its own local Activity on each action in $text", ({ text, order }) => {
  const parsed = parseSig(text, { locale: "en" });
  const roundTrip = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" });
  for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(parsed.fhir[0].extension)!, roundTrip.meta.canonical.clauses[0].instructionGraph!]) {
    expect(graph.actions).toHaveLength(order.length);
    for (let i = 0; i < graph.actions.length; i++) {
      const expected = order[i];
      const action = graph.actions[i];
      expect(action.predicate.lemma).toBe("clean");
      expect(action.args.find(arg => arg.role === "site")?.text).toBe(expected.site);
      expect(action.args.find(arg => arg.role === "activity")).toMatchObject({
        relation: expected.relation, text: expected.activity
      });
    }
  }
}, 30000);

it.each([
  {
    clauses: ["Wash hands before applying the cream", "wash hands after applying the cream",
      "wash hands before applying the ointment", "wash hands after applying the ointment"],
    expected: [
      ["wash", "hands", "before", "applying the cream"],
      ["wash", "hands", "after", "applying the cream"],
      ["wash", "hands", "before", "applying the ointment"],
      ["wash", "hands", "after", "applying the ointment"]
    ]
  },
  {
    clauses: ["Wash hands before application", "wash feet before application", "wash hands after applying the cream"],
    expected: [
      ["wash", "hands", "before", "application"],
      ["wash", "feet", "before", "application"],
      ["wash", "hands", "after", "applying the cream"]
    ]
  }
])("keeps each Site and complete Activity on its own Method in $clauses", ({ clauses, expected }) => {
  const parsed = parseSig(clauses.join(" and ") + ".", { locale: "en" });
  const restored = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" });
  expect(parsed.meta.canonical.clauses).toHaveLength(1);
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.fhir[0].doseAndRate).toBeUndefined();
  for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(parsed.fhir[0].extension)!, restored.meta.canonical.clauses[0].instructionGraph!]) {
    expect(graph.actions.map(action => [action.predicate.lemma,
      action.args.find(arg => arg.role === "site")?.text,
      action.args.find(arg => arg.role === "activity")?.relation,
      action.args.find(arg => arg.role === "activity")?.text])).toEqual(expected);
  }
});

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

it.each([
  { wording: "with gauze", timing: "two times daily", frequency: 2, prn: undefined },
  { wording: "with sterile gauze", timing: "once daily as needed", frequency: 1, prn: true },
  { wording: "without gauze", timing: "once daily as needed", frequency: 1, prn: true }
])("keeps the application $wording separate from the preceding preparation", ({ wording, timing, frequency, prn }) => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse the eye; use twice daily; " +
    "apply to the wound " + wording + " " + timing + ".";
  const result = parseSig(source, { locale: "en" });
  expect(result.fhir[1].site?.text).toBe("wound");
  for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(2);
    const [preparation, application] = stages[0].administrations;
    expect(preparation.schedule?.recurrence?.frequency).toBe(2);
    expect(preparation.asNeeded).toBeUndefined();
    expect(preparation.syntax?.instructionGraph?.primaryOwnership?.dose).toMatchObject({
      actionIndex: 1, preparation: "amount"
    });
    expect(preparation.additionalInstructions?.some(row => row.text?.includes("gauze"))).not.toBe(true);
    expect(application.additionalInstructions?.some(row => row.text?.includes(wording))).toBe(true);
    expect(application.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
    expect(application.asNeeded).toBe(prn);
    expect(application.amounts?.length ?? 0).toBe(0);
  }
}, 30000);

it.each([
  { reason: "pain and fever", indications: ["pain and fever"], sequel: false },
  { reason: "fever or pain", indications: ["fever", "pain"], sequel: false },
  { reason: "pain or fever or headache", indications: ["pain", "fever", "headache"], sequel: false },
  { reason: "pain or fever", indications: ["pain", "fever"], sequel: true }
])("keeps $reason on its own application in the authored order", ({ reason, indications, sequel }) => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse the eye; use twice daily; " +
    "apply to the wound once daily as needed for " + reason + (sequel ? " then take 1 tablet daily." : ".");
  const result = parseSig(source, { locale: "en" });
  for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const course = importCanonicalCourse(input);
    const members = [];
    for (const stage of course.stages) members.push(...stage.administrations);
    expect(members).toHaveLength(sequel ? 3 : 2);
    expect(members[0].schedule?.recurrence?.frequency).toBe(2);
    expect(members[0].asNeeded).toBeUndefined();
    expect(members[1].schedule?.recurrence?.frequency).toBe(1);
    expect(members[1].asNeeded).toBe(true);
    expect(members[1].amounts?.length ?? 0).toBe(0);
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows[0].asNeededFor).toBeUndefined();
    expect(rows[1].site?.text).toBe("wound");
    expect(rows[1].asNeededFor?.map(item => item.text)).toEqual(indications);
    if (sequel) {
      expect(rows[2].asNeededFor).toBeUndefined();
      expect(members[2].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[2].asNeeded).toBeUndefined();
      expect(members[2].phaseStart?.anchor).toBe("unresolved");
    }
  }
}, 30000);

it.each([
  { phrase: "apply to the wound without gauze or cotton once daily", wording: "Apply without gauze or cotton", frequency: 1 },
  { phrase: "apply to the wound with gauze or cotton or wool once daily", wording: "Apply with gauze or cotton or wool", frequency: 1 },
  { phrase: "apply to the wound with cotton or gauze two times daily", wording: "Apply with cotton or gauze", frequency: 2 },
  { phrase: "take 1 tablet with milk or food once daily", wording: "Take with milk or food", frequency: 1 },
  { phrase: "take 1 tablet with food once daily or take 2 tablets at bedtime", wording: "Take with food", frequency: 1 }
])("distinguishes a local argument from another measured administration in $phrase", ({ phrase, wording, frequency }) => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse the eye; use twice daily; " + phrase + ".";
  const result = parseSig(source, { locale: "en" });
  for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    const alternative = phrase.includes("bedtime");
    expect(members).toHaveLength(alternative ? 3 : 2);
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows[0].timing?.repeat?.frequency).toBe(2);
    expect(rows[0].site).toBeUndefined();
    expect(members[0].choice).toBeUndefined();
    expect(rows[1].additionalInstruction?.[0].text).toBe(wording);
    expect(rows[1].timing?.repeat?.frequency).toBe(frequency);
    if (phrase.includes("wound")) {
      expect(rows[1].site?.text).toBe("wound");
      expect(members[1].amounts?.length ?? 0).toBe(0);
    } else expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    if (alternative) {
      expect(members[1].choice?.groupId).toBeTruthy();
      expect(members[2].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[2].choice?.branchId).not.toBe(members[1].choice?.branchId);
      expect(members[2].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(rows[2].timing?.repeat?.when).toEqual(["HS"]);
    } else expect(members[1].choice).toBeUndefined();
  }
}, 30000);

it("keeps the two scheduled treatment sites on separate branches after a preparation", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse the eye; use twice daily; " +
    "apply to the wound without gauze once daily or apply to the arm twice daily.";
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(3);
    expect(members[0].choice).toBeUndefined();
    expect(members[1].choice?.groupId).toBeTruthy();
    expect(members[2].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[2].choice?.branchId).not.toBe(members[1].choice?.branchId);
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows[0].site).toBeUndefined();
    expect(rows[0].timing?.repeat?.frequency).toBe(2);
    expect(rows[1].site?.text).toBe("wound");
    expect(rows[1].timing?.repeat?.frequency).toBe(1);
    expect(rows[1].additionalInstruction?.[0].text).toBe("Apply without gauze");
    expect(rows[2].site?.text).toBe("arm");
    expect(rows[2].timing?.repeat?.frequency).toBe(2);
    expect(rows[2].additionalInstruction?.length ?? 0).toBe(0);
  }
}, 30000);

it.each([
  { phrase: "take 1 tablet once daily or take 2 tablets twice daily", first: 1, second: 2, choice: true },
  { phrase: "take 1 tablet twice daily and take 2 tablets three times daily", first: 2, second: 3, choice: false }
])("binds each count to its own selected dose in $phrase", ({ phrase, first, second, choice }) => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse the eye; use twice daily; " + phrase + ".";
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(3);
    expect(members[0].choice).toBeUndefined();
    expect(members[0].schedule?.recurrence?.frequency).toBe(2);
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[2].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(members[1].schedule?.recurrence).toMatchObject({ frequency: first, period: 1, periodUnit: "d" });
    expect(members[2].schedule?.recurrence).toMatchObject({ frequency: second, period: 1, periodUnit: "d" });
    if (choice) {
      expect(members[1].choice?.groupId).toBeTruthy();
      expect(members[2].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[2].choice?.branchId).not.toBe(members[1].choice?.branchId);
    } else {
      expect(members[1].choice).toBeUndefined();
      expect(members[2].choice).toBeUndefined();
    }
  }
}, 30000);

it("binds both coordinated procedures without promoting the transfer destination to a treatment site", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and wash the face; " +
    "use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
    expect(rows).toHaveLength(1);
    expect(rows[0].site).toBeUndefined();
    expect(rows[0].timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    const graph = parseInstructionGraphExtension(rows[0].extension)!;
    const actions = graph.actions;
    expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: 1, preparation: "amount" });
    expect(actions[1].args.find(a => a.role === AdviceArgumentRole.Destination)?.text).toBe("the palm");
    expect(actions[5].predicate.lemma).toBe("rinse");
    expect(actions[5].args.find(a => a.role === AdviceArgumentRole.Activity)).toMatchObject({
      text: "use", relation: "after"
    });
    expect(actions[6].predicate.lemma).toBe("wash");
    expect(actions[6].args.find(a => a.role === AdviceArgumentRole.Site)?.text).toBe("the face");
    expect(actions[7].polarity).toBe("negate");
    for (const action of actions) expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
  }
}, 30000);

it.each(["the face after use", "the face or hands"])("keeps the second procedure's own complement in wash %s", noun => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and wash " + noun +
    "; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
    expect(rows).toHaveLength(1);
    expect(rows[0].site).toBeUndefined();
    expect(rows[0].timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    const actions = parseInstructionGraphExtension(rows[0].extension)!.actions;
    const wash = actions.find(a => a.predicate.lemma === "wash")!;
    expect(wash.args.find(a => a.role === AdviceArgumentRole.Site)?.text)
      .toBe(noun === "the face after use" ? "the face" : noun);
    const activity = wash.args.find(a => a.role === AdviceArgumentRole.Activity);
    if (noun === "the face after use") expect(activity).toMatchObject({ relation: "after", text: "use" });
    else expect(activity).toBeUndefined();
    expect(actions[actions.length - 1].polarity).toBe("negate");
  }
}, 30000);

it("keeps the two local Activities and the alternative wash Site distinct from the measured preparation", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and wash the face or " +
    "hands after use; use in the morning in the evening. Do not douche the vagina";
  const result = parseSig(source, { locale: "en" });
  const start = "2027-01-04T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 3,
    eventClock: { MORN: "08:00", EVE: "18:00" } };
  for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const stage = course.stages[0];
    expect(stage.administrations).toHaveLength(1);
    const dose = stage.administrations[0];
    expect(dose.target).toBeUndefined();
    expect(dose.amounts).toMatchObject([{ range: { low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } } }]);
    const graph = dose.syntax!.instructionGraph!;
    const actions = graph.actions;
    const pour = actions.find(action => action.predicate.lemma === "pour")!;
    expect(pour.args.find(arg => arg.role === "destination")?.text).toBe("the palm");
    const rinse = actions.find(action => action.predicate.lemma === "rinse")!;
    const wash = actions.find(action => action.predicate.lemma === "wash")!;
    expect(rinse.args.find(arg => arg.role === "substance")?.text).toBe("clean water");
    expect(wash.args.find(arg => arg.role === "site")?.text).toBe("the face or hands");
    for (const action of [rinse, wash])
      expect(action.args.find(arg => arg.role === "activity")).toMatchObject({ text: "use", relation: "after" });
    expect(actions.filter(action => action.force === "warning")).toMatchObject([
      { predicate: { lemma: "douche" }, polarity: "negate" }
    ]);
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00", "2027-01-05T08:00:00+00:00"
    ]);
  }
}, 60000);

it("keeps a counted PRN procedure on its own site before the separately held capsule dose", () => {
  const source = "Rub into the scalp, then wash the scalp twice daily as needed. " +
    "Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  const p = parseSig(source, { locale: "en" });
  for (const input of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)),
    JSON.parse(JSON.stringify(p.fhirNext))]) {
    const rows = [];
    for (const stage of importCanonicalCourse(input).stages)
      for (const row of stage.administrations) rows.push(row);
    expect(rows).toHaveLength(3);
    const [procedure, morning, bedtime] = rows;
    expect(procedure.target?.text).toBe("scalp");
    expect(procedure.schedule?.recurrence?.frequency).toBe(2);
    expect(procedure.asNeeded).toBe(true);
    expect(procedure.amounts?.length ?? 0).toBe(0);
    expect(procedure.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["rub", "wash"]);
    for (const dose of [morning, bedtime]) {
      expect(dose.asNeeded).toBeFalsy();
      expect(dose.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
    }
    expect(morning.excludedWeekdays).toEqual(["tue"]);
    expect(bedtime.excludedWeekdays).toBeUndefined();
  }
});

it("retains the initial Manner and measured transfer through a final timed PRN procedure", () => {
  const source = "Shake well. Pour 2 mL into the palm. " +
    "Rub into the scalp, then rinse the scalp once daily as needed.";
  const p = parseSig(source, { locale: "en" });
  const { synsem } = parseClauseSign(source, { locale: "en" })!;
  const transfer = synsem.cont.utterance?.members[0]?.synsem ?? synsem;
  const rinse = transfer.valence.instructionActions![3];
  const time = rinse.args.find(a => a.role === AdviceArgumentRole.Time);
  expect(ownsProcedureIndication(rinse, rinse.args.find(a => a.role === AdviceArgumentRole.Manner)!)).toBe(true);
  const local = transfer.valence.temporal?.constraints?.find(c => c.owner === rinse &&
    c.selectedScope === "procedure" && c.argument === time);
  expect(local?.value).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
    timeZone: "UTC", limit: 12, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const sourceView of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = JSON.parse(JSON.stringify(sourceView));
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(row.target?.text).toBe("scalp");
    expect(row.asNeeded).toBeUndefined();
    expect(row.schedule?.recurrence).toBeUndefined();
    const actions = row.syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "rinse"]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Manner, text: "well" }));
    expect(actions[1].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount, text: "2 mL" }));
    expect(actions[1].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Destination, text: "the palm" }));
    expect(actions[2].args.map(a => a.role)).toEqual([AdviceArgumentRole.Site]);
    expect(actions[3].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site, text: "the scalp" }));
    const clock = actions[3].args.find(a => a.role === AdviceArgumentRole.Time);
    expect(clock).toMatchObject({ text: "once daily", coding: { system: FHIR_GTS_TIMING_SYSTEM, code: "QD" } });
    expect(TIMING_ABBREVIATIONS[clock!.coding!.code!.toLowerCase()])
      .toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(actions[3].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Manner, text: "as needed", asNeeded: true
    }));
    for (const action of actions) for (const arg of action.args) {
      expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
      if (action !== actions[3] || arg.role !== AdviceArgumentRole.Manner) expect(arg.asNeeded).toBeUndefined();
    }
    expect(nextDueDosesDetailed(input, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["Clean the wound before application and wash hands before application then apply 1 g to the left knee.", "left knee", ["the wound", "hands"]],
  ["Wash hands before application and clean the wound before application then apply 1 g.", "wound", ["hands", "the wound"]],
  ["Clean the wound before application and wash hands before application then apply 1 g.", undefined, ["the wound", "hands"]]
] as const)("retains both procedure Sites and the later independently measured recipient in %s", (source, site, sites) => {
  const parsed = parseSig(source);
  const restored = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)));
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
  for (const clause of [parsed.meta.canonical.clauses[0], restored.meta.canonical.clauses[0]]) {
    expect(clause.dose).toMatchObject({ value: 1 });
    expect(clause.site?.text).toBe(site);
  }
  for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(parsed.fhir[0].extension)!, restored.meta.canonical.clauses[0].instructionGraph!])
    expect(graph.actions.map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Site)?.text)).toEqual(sites);
});

it("respects newly registered anatomical and Activity terms across independent selected owners", () => {
  const parsed = parseSig("Wash target A before underflow and wash target B after applying the cream.", {
    siteCodeMap: { "target A": { coding: { system: "urn:clinic", code: "site-a" } },
      "target B": { coding: { system: "urn:clinic", code: "site-b" } } },
    instructionConceptMap: { underflow: { role: AdviceArgumentRole.Activity, code: "named", display: "underflow" } }
  });
  const restored = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)));
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(parsed.fhir[0].extension)!, restored.meta.canonical.clauses[0].instructionGraph!]) {
    expect(graph.actions.map(frame => frame.args.find(arg => arg.role === AdviceArgumentRole.Site)?.coding?.code))
      .toEqual(["site-a", "site-b"]);
    expect(graph.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Activity)).toMatchObject({ conceptId: "named", relation: "before" });
    expect(graph.actions[1].args.find(arg => arg.role === AdviceArgumentRole.Activity)).toMatchObject({ text: "applying the cream", relation: "after" });
  }
});

it.each([
  ["Clean the wound before gargle with salt water then take 1 tablet daily", "clean", "the wound", "before", "gargle with salt water"],
  ["Wash hands before open the bottle then take 1 tablet daily", "wash", "hands", "before", "open the bottle"],
  ["ล้างแผลก่อนบ้วนปากด้วยน้ำสะอาดแล้วกินยา 1 เม็ดวันละครั้ง", "wash", "แผล", "before", "บ้วนปากด้วยน้ำสะอาด"]
])("keeps the whole selected Action under its temporal governor: %s", (text, lemma, site, relation, activity) => {
  const parsed = parseSig(text);
  const wires = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of wires) {
    const administrations = importCanonicalCourse(wire).stages[0].administrations;
    expect(administrations).toHaveLength(1);
    const row = administrations[0];
    expect(row.amounts?.[0].quantity?.value).toBe(1);
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(row.site).toBeUndefined();
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    expect(actions![0].predicate.lemma).toBe(lemma);
    expect(actions![0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "site", text: site }),
      expect.objectContaining({ role: "activity", text: activity, relation })
    ]));
  }
});

it("keeps the ear local to the rinse when the measured preparation and wound have different schedules", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse the ear; use three times daily; " +
    "apply to the wound once daily.";
  const result = parseSig(source, { locale: "en" });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const course = importCanonicalCourse(input);
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows).toHaveLength(2);
    expect(rows[0].doseAndRate?.[0].doseRange).toMatchObject({
      low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" }
    });
    expect(rows[0].timing?.repeat?.frequency).toBe(3);
    expect(rows[0].site).toBeUndefined();
    expect(rows[0].route).toBeUndefined();
    const actions = course.stages[0].administrations[0].syntax!.instructionGraph!.actions;
    expect(actions[actions.length - 1]).toMatchObject({
      predicate: { lemma: "rinse" }, args: [{ role: AdviceArgumentRole.Site, text: "the ear" }]
    });
    expect(rows[1].site?.text).toBe("wound");
    expect(rows[1].timing?.repeat?.frequency).toBe(1);
    expect(rows[1].doseAndRate).toBeUndefined();
  }
}, 30000);
