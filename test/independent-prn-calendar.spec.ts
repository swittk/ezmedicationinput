import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceRelation, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC",
  eventClock: { MORN: "08:00", HS: "22:00", EVE: "18:00" }, limit: 10,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))];
}

function checkCapsules(source: string, prepared: boolean, rinseOnly = false) {
  for (const v of views(source)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    const procedural = rows[rows.length - 3], capsules = rows.slice(-2);
    if (rinseOnly) expect(procedural.asNeeded).toBeUndefined();
    else expect(procedural.asNeeded).toBe(true);
    expect(rows).toHaveLength(3);
    const graph = procedural.syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(prepared
      ? ["shake", "pour", "rub", "rinse"] : ["rub", "rinse"]);
    if (prepared) {
      expect(graph.primaryOwnership).toMatchObject({
        dose: { actionIndex: 1, preparation: "amount" }, administrationActionIndex: 2
      });
      expect(procedural.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(graph.actions[1].args).toContainEqual(expect.objectContaining({ role: "destination", text: "the palm" }));
      expect(graph.actions[2].args).toContainEqual(expect.objectContaining({ role: "site", text: "the scalp" }));
    } else expect(procedural.amounts?.length ?? 0).toBe(0);
    expect(capsules.some(row => row.asNeeded)).toBe(false);
    expect(capsules.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 2, unit: "cap" }, { value: 2, unit: "cap" }
    ]);
    expect(capsules.map(row => row.excludedWeekdays)).toEqual([["tue"], undefined]);
    const points = nextDueDosesDetailed(v, query);
    const required = points.filter(point => !point.asNeeded);
    expect(required.slice(0, 3).map(point => point.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(required.slice(0, 3).map(point => point.administration.amounts?.[0]?.quantity?.value)).toEqual([2, 2, 2]);
    if (rinseOnly) {
      // The time on the subsequent rinse cannot create an extra 2 mL treatment.
      const [site, time, need] = graph.actions[3].args;
      expect(site).toMatchObject({ role: "site", text: "the scalp" });
      expect(time).toMatchObject({ role: "time", text: "once daily", coding: { code: "QD" } });
      expect(need).toMatchObject({ role: "manner", text: "as needed", asNeeded: true });
      expect(source.slice(time.span!.start, need.span!.end)).toBe("once daily as needed");
      expect(graph.actions[2].args.some(a => a.role === "time")).toBe(false);
      expect(points).toHaveLength(10);
      expect(points.every(point => !point.asNeeded &&
        point.administration.amounts?.[0]?.quantity?.unit === "cap")).toBe(true);
    } else if (prepared) {
      const optional = points.filter(point => point.asNeeded);
      expect(optional).toHaveLength(7);
      for (const point of optional)
        expect(point.administration.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    }
    expect(() => calculateTotalUnits({ ...query, dosage: v })).toThrowError(expect.objectContaining({
      code: rinseOnly ? "timing-required" : prepared ? "incompatible-dose-units" : "missing-dose"
    }));
  }
}

it("keeps the ordered scalp rinse as needed and the subsequent capsule calendar fixed", () => {
  checkCapsules("Shake well. Pour 2 mL into the palm. Rub into the scalp, then rinse the scalp once daily as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.", true, true);
});

it("keeps seven optional 2 mL applications when the indication belongs to the treatment before rinsing", () => {
  checkCapsules("Shake well. Pour 2 mL into the palm. Rub into the scalp once daily as needed, then rinse the scalp. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.", true);
});

it("excludes only Tuesday morning after an undosed procedure sequence", () => {
  checkCapsules("Rub into the scalp, then rinse the scalp once daily as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.", false);
});

it("retains a rightward shared indication on both administrations", () => {
  for (const v of views("Take 1 tablet in the morning and 2 tablets at bedtime as needed for pain.")) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.asNeeded)).toEqual([true, true]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
  }
});

it("preserves the named Tuesday omission after a separate wound instruction", () => {
  for (const v of views("Clean the wound twice daily as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.")) {
    const points = nextDueDosesDetailed(v, query).filter(point =>
      point.administration.amounts?.[0]?.quantity?.unit === "cap");
    expect(points.slice(0, 3).map(point => point.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
  }
});

it("retains an independent measured calendar after a comma with an Event reading", () => {
  checkCapsules("Rub into the scalp, then rinse the scalp once daily as needed, Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.", false);
});

it("keeps the optional wound rinse separate from the scalp and both scheduled oral doses", () => {
  const source = "Rub into the scalp, then rinse the wound once daily as needed. " +
    "Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(4);
    const [rub, rinse, morning, bedtime] = rows;
    expect(rub.syntax?.site?.text).toBe("scalp");
    expect(rub.asNeeded).toBeFalsy();
    expect(rinse.syntax?.site?.text).toBe("wound");
    expect(rinse.asNeeded).toBe(true);
    for (const dose of [morning, bedtime]) {
      expect(dose.asNeeded).toBeFalsy();
      expect(dose.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
      expect(dose.syntax?.site).toBeUndefined();
    }
    expect(morning.excludedWeekdays).toEqual(["tue"]);
    expect(bedtime.excludedWeekdays).toBeUndefined();
  }
});

it("keeps the scalp indication separate when two capsule times share the same weekdays", () => {
  const source = "Rub into the scalp twice daily as needed. Take 2 capsules at bedtime and at noon and in the morning on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  for (const v of views(source)) {
    const [procedure, ...capsules] = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(procedure.asNeeded).toBe(true);
    expect(procedure.amounts?.length ?? 0).toBe(0);
    expect(procedure.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(capsules).toHaveLength(2);
    for (const dose of capsules) {
      expect(dose.asNeeded).toBeFalsy();
      expect(dose.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
    }
    const week = nextDueDosesDetailed(v, { ...query, limit: 30, eventClock: { ...query.eventClock, NOON: "12:00" } })
      .filter(point => point.time < "2027-01-11");
    expect(week.filter(point => point.asNeeded)).toHaveLength(14);
    expect(week.filter(point => !point.asNeeded).map(point => point.time)).toEqual([
      "2027-01-05T12:00:00+00:00", "2027-01-05T22:00:00+00:00",
      "2027-01-07T08:00:00+00:00", "2027-01-07T12:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
  }
});

it("keeps a shared handwashing instruction with the measured calendar after two times rejoin", () => {
  const source = "Wash your hands. Take 2 capsules at bedtime and at noon and in the morning on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = structuredClone(parsed.fhirNext);
  for (const v of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
    structuredClone(toFhirR5Dosages(r6))]) {
    const course = importCanonicalCourse(v);
    expect(course.instruction).toBe(source);
    const rows = course.stages.flatMap(stage => stage.administrations);
    const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
    const washes = graphs.flatMap(graph => graph.actions.flatMap((action, index) =>
      action.predicate.lemma === "wash" ? [{ action, index, graph }] : []));
    // The period makes this one authored course prelude, not a different
    // patient instruction for each internal split of the medical schedule.
    expect(Array.from(new Set(washes.map(({ action }) => source.slice(action.span.start, action.span.end)))))
      .toEqual(["Wash your hands"]);
    for (const { action } of washes) {
      expect(action.span).toEqual({ start: 0, end: 15 });
      expect(action.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Site, text: "your hands", coding: expect.objectContaining({ code: "85562004" })
      }));
      expect(action.args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
    }
    expect(washes.some(({ graph, index }) => graph.relations?.some(link =>
      link.kind === AdviceRelation.Then && link.toActionIndex === index && link.administrationTarget &&
      link.span?.start === 15 && link.span.end === 16))).toBe(true);
    const english = formatSig(v, "long", { locale: "en", realizationMode: "normalized" });
    expect(english).toMatch(/^Wash your hands\./iu);
    expect(english.match(/wash your hands/giu)).toHaveLength(1);
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })
      .match(/ล้างมือ/gu)).toHaveLength(1);

    const measured = rows.filter(row => row.amounts?.length);
    expect(measured.flatMap(row => row.schedule?.recurrence?.anchors ?? []).sort()).toEqual(["HS", "MORN", "NOON"]);
    for (const row of measured) {
      expect(row.syntax?.site).toBeUndefined();
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
      const morning = row.schedule?.recurrence?.anchors?.includes("MORN");
      expect(row.excludedWeekdays).toEqual(morning ? ["tue"] : undefined);
    }
    const options = { ...query, eventClock: { ...query.eventClock, NOON: "12:00" } };
    const due = nextDueDosesDetailed(v, options).filter(event => event.time < "2027-01-11");
    expect(due.every(event => event.administration.amounts?.[0].quantity.value === 2)).toBe(true);
    expect(due.map(event => event.time)).toEqual([
      "2027-01-05T12:00:00+00:00", "2027-01-05T22:00:00+00:00",
      "2027-01-07T08:00:00+00:00", "2027-01-07T12:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...options, dosage: v })).toMatchObject({ totalUnits: 10, unit: "cap" });
  }
});

it("keeps the daily application separate from the whole weekday list and its held position", () => {
  const source = "Apply 2 g to the knee every day. Take 2 capsules at bedtime and at noon and in the morning on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  for (const v of views(source)) {
    const [application, later, morning] = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(application.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "g" });
    expect(application.excludedWeekdays).toBeUndefined();
    expect(later.excludedWeekdays).toBeUndefined();
    expect(morning.excludedWeekdays).toEqual(["tue"]);
    const week = nextDueDosesDetailed(v, { ...query, limit: 28, eventClock: { ...query.eventClock, NOON: "12:00" } })
      .filter(d => d.time < "2027-01-11");
    expect(week.filter(d => d.administration.amounts?.[0].quantity?.unit === "g")).toHaveLength(7);
    const oral = week.filter(d => d.administration.amounts?.[0].quantity?.unit === "cap");
    expect(oral.map(d => d.time)).toEqual([
      "2027-01-05T12:00:00+00:00", "2027-01-05T22:00:00+00:00",
      "2027-01-07T08:00:00+00:00", "2027-01-07T12:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
  }
});

it("applies a held bedtime only to its own weekday after the earlier times rejoin", () => {
  const source = "Wash your hands. Take 2 capsules in the morning and at noon and at bedtime on Tuesdays and Thursdays, hold the bedtime dose on Thursday.";
  for (const v of views(source)) {
    const options = { ...query, eventClock: { ...query.eventClock, NOON: "12:00" } };
    const week = nextDueDosesDetailed(v, options).filter(d => d.time < "2027-01-11");
    expect(week.map(d => d.time)).toEqual([
      "2027-01-05T08:00:00+00:00", "2027-01-05T12:00:00+00:00", "2027-01-05T22:00:00+00:00",
      "2027-01-07T08:00:00+00:00", "2027-01-07T12:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...options, dosage: v })).toMatchObject({ totalUnits: 10, unit: "cap" });
  }
});

it("applies the same weekday exclusion to both selected morning positions", () => {
  const source = "Wash your hands. Take 2 capsules in the morning and after breakfast on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  for (const v of views(source)) {
    const options = { ...query, eventClock: { ...query.eventClock, PCM: "09:00" } };
    const oral = nextDueDosesDetailed(v, options)
      .filter(d => d.time < "2027-01-11" && d.administration.amounts?.[0].quantity?.unit === "cap");
    expect(oral.map(d => d.time)).toEqual(["2027-01-07T08:00:00+00:00", "2027-01-07T09:00:00+00:00"]);
    expect(oral.map(d => d.administration.amounts?.[0].quantity?.value)).toEqual([2, 2]);
  }
});

it("keeps a comma-linked handwash off the dosing schedule and the medication site", () => {
  const source = "Wash hands, take 2 capsules at bedtime and at noon and in the morning on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  for (const v of views(source)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
      expect(row.syntax?.site).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "wash")?.args)
        .toMatchObject([{ role: "site", text: "hands" }]);
    }
    const options = { ...query, limit: 30, eventClock: { ...query.eventClock, NOON: "12:00" } };
    const week = nextDueDosesDetailed(v, options).filter(d => d.time < "2027-01-11");
    expect(week.map(d => d.time)).toEqual([
      "2027-01-05T12:00:00+00:00", "2027-01-05T22:00:00+00:00",
      "2027-01-07T08:00:00+00:00", "2027-01-07T12:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...options, dosage: v })).toMatchObject({ totalUnits: 10, unit: "cap" });
  }
});

it("retains the independent topical application before an oral weekday calendar", () => {
  const source = "Apply to the skin. Take 2 capsules at bedtime and at noon and in the morning on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  for (const v of views(source)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(3);
    expect(rows[0].syntax?.site?.text).toBe("skin");
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    for (const row of rows.slice(1)) {
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
      expect(row.syntax?.site).toBeUndefined();
    }
    expect(rows.map(row => row.excludedWeekdays)).toEqual([undefined, undefined, ["tue"]]);
  }
});

it("attaches the procedure once while a middle position has its own weekday hold", () => {
  const source = "Wash your hands. Take 2 capsules at bedtime and in the morning and in the evening on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  for (const v of views(source)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.syntax?.instructionGraph?.actions.filter(a => a.predicate.lemma === "wash").length ?? 0))
      .toEqual([1, 0, 0]);
    expect(rows[0].syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: "site", text: "your hands" }]);
    expect(rows.every(row => !row.syntax?.site && row.amounts?.[0].quantity?.unit === "cap")).toBe(true);
    expect(rows.map(row => row.excludedWeekdays)).toEqual([undefined, ["tue"], undefined]);
    const options = { ...query, limit: 12, eventClock: { ...query.eventClock, EVE: "18:00" } };
    const week = nextDueDosesDetailed(v, options).filter(d => d.time < "2027-01-11");
    expect(week.map(d => d.time)).toEqual([
      "2027-01-05T18:00:00+00:00", "2027-01-05T22:00:00+00:00",
      "2027-01-07T08:00:00+00:00", "2027-01-07T18:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...options, dosage: v })).toMatchObject({ totalUnits: 10, unit: "cap" });
  }
});

it("partitions a weekday hold only when both its time and its day intersect the regimen", () => {
  const course = "Wash your hands. Take 2 capsules at noon and at bedtime and in the morning on Tuesdays and Fridays and Thursdays, ";
  for (const [hold, excluded] of [
    ["hold the morning dose on Tuesday.", true],
    ["hold the morning dose on Saturday.", false],
    ["hold the evening dose on Tuesday.", false]
  ] as const) {
    for (const v of views(course + hold)) {
      const options = { ...query, limit: 20, eventClock: { ...query.eventClock, NOON: "12:00" } };
      const week = nextDueDosesDetailed(v, options).filter(d => d.time < "2027-01-11");
      const slots = ["05T08:00", "05T12:00", "05T22:00", "07T08:00", "07T12:00", "07T22:00",
        "08T08:00", "08T12:00", "08T22:00"];
      expect(week.map(d => d.time.slice(8, 16))).toEqual(excluded ? slots.slice(1) : slots);
      expect(calculateTotalUnits({ ...options, dosage: v })).toMatchObject({ totalUnits: excluded ? 16 : 18, unit: "cap" });
    }
  }
});

it("keeps a single held weekday with the measured event after a daily application", () => {
  const source = "Apply 2 g to the knee every day. Take 2 capsules at noon on Tuesdays and Thursdays, hold the noon dose on Tuesday.";
  for (const dosage of views(source)) {
    const week = nextDueDosesDetailed(dosage, { ...query, eventClock: { ...query.eventClock, NOON: "12:00" } })
      .filter(d => d.time < "2027-01-11");
    expect(week.filter(d => d.administration.amounts?.[0].quantity?.unit === "g")).toHaveLength(7);
    const oral = week.filter(d => d.administration.amounts?.[0].quantity?.unit === "cap");
    expect(oral.map(d => d.time)).toEqual(["2027-01-07T12:00:00+00:00"]);
    expect(oral[0].administration.amounts?.[0].quantity?.value).toBe(2);
  }
});

it.each([
  ["Wash your hands", "wash", "sequence"],
  ["Rinse your mouth", "rinse_mouth", "sequence"],
  ["Rinse the mouth", "rinse", "sequence"],
  ["Shake well", "shake", "sequence"],
  ["Do not rinse your mouth", "rinse_mouth", "warning"],
  ["Do not drive", "drive", "warning"]
])("preserves the directive '%s' with the one remaining weekday dose", (procedure, lemma, force) => {
  const source = `${procedure}. Take 2 capsules in the morning on Tuesdays and Thursdays, hold the morning dose on Tuesday.`;
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const step = rows[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === lemma);
    expect(step?.sourceText).toBe(procedure);
    expect(step?.force).toBe(force);
    expect(step?.polarity).toBe(force === "warning" ? "negate" : undefined);
    expect(nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11").map(d => d.time))
      .toEqual(["2027-01-07T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 2, unit: "cap" });
  }
});
