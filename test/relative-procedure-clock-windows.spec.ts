import { describe, expect, it } from "vitest";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { AdviceForce, type AdviceFrame, type FhirDosage } from "../src/types";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, calculateTotalUnits,
  formatSig, getMedicationInstructionAction, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type CanonicalCourse, type ParseOptions
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const start = "2027-01-01T00:00:00Z";
const rinse = "Rinse 10 mL for 30 seconds twice daily ";
function views(text: string, options?: ParseOptions) {
  const result = parseSig(text, options);
  return [fresh(result.meta.canonical.course!), fresh(toFhirR5Dosages(result.fhir, result.course)), fresh(result.fhirNext)];
}
function rounds(clocks: string[]) {
  return { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
    frequencyDefaults: { byCode: { BID: clocks }, byFrequency: { "freq:2/d": clocks } } };
}
function checkRounds(input: ReturnType<typeof views>[number], pair: string[], compatible: boolean) {
  const query = rounds(pair);
  const total = () => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day });
  if (!compatible) {
    const review = expect.objectContaining({ code: "timing-required" });
    expect(() => nextDueDoses(input, query)).toThrowError(review);
    expect(() => nextDueDosesDetailed(input, query)).toThrowError(review);
    expect(total).toThrowError(review);
    return;
  }
  const expected = pair.map(time => "2027-01-01T" + time + ":00+00:00");
  expect(nextDueDoses(input, query)).toEqual(expected);
  expect(nextDueDosesDetailed(input, query).map(dose => dose.time)).toEqual(expected);
  expect(total()).toMatchObject({ totalUnits: 20, unit: "mL", quantityKind: "scheduled" });
}
function choice(course: CanonicalCourse) {
  const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
  return graph.actions[0].args.find(arg => arg.clockAlternatives)!;
}

describe("procedure clocks without a measured dose", () => {
  const daily = (clock: string) => ({ from: start, orderedAt: start, timeZone: "UTC", limit: 1,
    frequencyDefaults: { byCode: { QD: [clock] }, byFrequency: { "freq:1/d": [clock] } } });
  it.each([
    ["Wash the wound once daily, before 08:00 or after 17:00 take 1 tablet", "the wound"],
    ["ล้างแผลวันละครั้ง, ก่อน08:00น. หรือหลัง17:00น. กินยา 1 เม็ด", "แผล"]
  ])("does not take the following dose's fronted limits for an independently scheduled procedure: %s", (source, site) => {
    for (const input of views(source)) {
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows).toHaveLength(2);
      const [procedure, dose] = rows;
      expect(procedure.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: AdviceArgumentRole.Site, text: site }]);
      expect(procedure.amounts?.length ?? 0).toBe(0);
      expect(procedure.schedule?.recurrence?.frequency).toBe(1);
      expect(dose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(dose.schedule?.recurrence?.frequency).toBeUndefined();
      const action = dose.syntax?.instructionGraph?.actions[0];
      expect(action?.predicate.lemma).toBe("take");
      expect(action?.args.find(arg => arg.role === AdviceArgumentRole.Time)?.clockAlternatives).toMatchObject([
        { relation: AdviceRelation.Before, time: "08:00:00" }, { relation: AdviceRelation.After, time: "17:00:00" }
      ]);
    }
  });

  it.each(["or", "and"])("keeps a provider's unmeasured clock limit on its own side of %s", join => {
    const options: ParseOptions = { instructionActionMap: { lavage: {
      code: "clinic-lavage", display: "Lavage", semanticClass: "procedure", procedural: true,
      argumentParser: "site-relation", realizer: "site-relation"
    } } };
    for (const input of views("Lavage hands once daily before 08:00 " + join + " take 1 tablet after 17:00", options)) {
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows).toHaveLength(2);
      const [procedure, dose] = rows;
      expect(procedure.amounts?.length ?? 0).toBe(0);
      expect(procedure.schedule?.recurrence?.frequency).toBe(1);
      expect(procedure.syntax?.instructionGraph?.actions[0]).toMatchObject({
        predicate: { lemma: "clinic-lavage" },
        args: [{ role: AdviceArgumentRole.Site, normalized: "hands" },
          { role: AdviceArgumentRole.Time, relation: AdviceRelation.Before, normalized: "08:00:00" }]
      });
      expect(dose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(dose.syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, relation: AdviceRelation.After, normalized: "17:00:00"
      }));
      expect(dose.schedule?.recurrence?.frequency).toBeUndefined();
      if (join === "or") {
        expect(procedure.choice?.groupId).toBeTruthy();
        expect(dose.choice?.groupId).toBe(procedure.choice?.groupId);
        expect(dose.choice?.branchId).not.toBe(procedure.choice?.branchId);
      } else {
        expect(procedure.choice).toBeUndefined();
        expect(dose.choice).toBeUndefined();
      }
    }
  });

  it("keeps the two local clock alternatives inside one choice of a procedure or an independent dose", () => {
    for (const input of views("Wash the wound once daily before 08:00 or after 17:00 or take 1 tablet at noon")) {
      const course = importCanonicalCourse(input), rows = course.stages[0].administrations;
      expect(rows).toHaveLength(2);
      expect(choice(course).clockAlternatives).toMatchObject([
        { relation: AdviceRelation.Before, time: "08:00:00" }, { relation: AdviceRelation.After, time: "17:00:00" }
      ]);
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
      expect(rows[1].schedule?.recurrence?.anchors).toEqual(["NOON"]);
      expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    }
  });

  it.each([
    "Wash the wound once daily before 08:00 or after 17:00",
    "Wash the wound once daily, before 08:00 or after 17:00",
    "ล้างแผลวันละครั้ง, ก่อน08:00น. หรือหลัง17:00น.",
    "ล้างแผลวันละครั้งก่อน 08:00 หรือ หลัง 17:00",
    "ล้างแผลวันละครั้งก่อน 8 น. หรือ หลัง 17 น.",
    "ล้างแผลวันละครั้งก่อน8น. หรือหลัง17น.",
    "ล้างแผลวันละครั้งก่อน8 น. หรือหลัง17 น.",
    "ล้างแผลวันละครั้งก่อน๘นาฬิกา หรือหลัง๑๗นาฬิกา",
    "ล้างแผลวันละครั้งก่อน08:00หรือหลัง17:00",
    "ล้างแผลวันละครั้งก่อน๐๘:๐๐ หรือ หลัง๑๗:๐๐"
  ])("checks configured rounds against the alternatives in %s", text => {
    for (const input of views(text)) {
      const course = importCanonicalCourse(input);
      const row = course.stages[0].administrations[0];
      expect(row.amounts?.length ?? 0).toBe(0);
      expect(row.schedule?.recurrence?.clocks).toBeUndefined();
      expect(choice(course).clockAlternatives).toMatchObject([
        { relation: AdviceRelation.Before, time: "08:00:00" },
        { relation: AdviceRelation.After, time: "17:00:00" }
      ]);
      for (const time of ["07:30", "18:00"])
        expect(nextDueDoses(input, daily(time))).toEqual(["2027-01-01T" + time + ":00+00:00"]);
      for (const time of ["08:00", "12:00", "17:00"]) {
        const review = expect.objectContaining({ code: "timing-required" });
        expect(() => nextDueDoses(input, daily(time))).toThrowError(review);
        expect(() => nextDueDosesDetailed(input, daily(time))).toThrowError(review);
      }
    }
  });

  it.each(["Wash the wound at 08:00 and 17:00", "ล้างแผลเวลา08:00และ17:00"])(
    "preserves both exact appointments in %s", text => {
      for (const input of views(text))
        expect(nextDueDoses(input, rounds(["07:30", "18:00"])).map(time => time.slice(11, 16)))
          .toEqual(["08:00", "17:00"]);
    });
});

function plainProcedureAndTablet(text: string) {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = fresh(parsed.fhirNext);
  const forms = [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))];
  return forms.map(input => {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    const careName = text.startsWith("Apply") ? "apply" : "wash";
    const care = actions.filter(action => action.predicate.lemma === careName);
    if (care.length) {
      expect(care).toHaveLength(1);
      expect(care[0].args.find(arg => arg.role === AdviceArgumentRole.Site)?.normalized).toBe("wound");
      expect(care[0].args.some(arg => arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Amount)).toBe(false);
    } else {
      // A separately represented care action is also valid: the actual
      // patient's instruction, not the number of FHIR rows, is the contract.
      const [procedure] = members.filter(member => member.method?.text?.toLowerCase() === careName);
      expect(procedure?.target?.text).toBe("wound");
      expect(procedure?.amounts ?? []).toEqual([]);
      expect(procedure?.schedule?.recurrence?.clocks).toBeUndefined();
    }
    const measured = members.filter(member => member.amounts?.length);
    expect(measured.flatMap(member => member.amounts?.map(amount => amount.quantity) ?? []))
      .toEqual([expect.objectContaining({ value: 1, unit: "tab" })]);
    const [tablet] = measured;
    expect(tablet.target).toBeUndefined();
    expect(tablet.choice).toBeUndefined();
    return { input, tablet };
  });
}

it.each([
  ["Wash the wound, before 09:00 take 1 tablet", AdviceRelation.Before, "09:00:00"],
  ["Apply to the wound, after 07:30 take 1 tablet", AdviceRelation.After, "07:30:00"],
  ["ล้างแผล, หลัง 9 น. กินยา 1 เม็ด", AdviceRelation.After, "09:00:00"],
  ["Wash the wound, after 3 pm take 1 tablet", AdviceRelation.After, "15:00:00"],
  ["ล้างแผล, ก่อน 09:00 กินยา 1 เม็ด", AdviceRelation.Before, "09:00:00"]
] as const)("binds a fronted clock only to the following action in %s", (text, relation, normalized) => {
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2 };
  for (const { input, tablet } of plainProcedureAndTablet(text)) {
    const take = tablet.syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "take");
    expect(take).toHaveLength(1);
    expect(take?.[0].args.filter(arg => arg.role === AdviceArgumentRole.Time))
      .toEqual([expect.objectContaining({ relation, normalized })]);
    expect(tablet.schedule?.recurrence?.clocks).toBeUndefined();
    expect(nextDueDosesDetailed(input, query).filter(dose => dose.administration.amounts?.length)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps the first time local when a second time introduces the next action", () => {
  for (const input of views("Wash the wound before 07:00, after 09:00 take 1 tablet")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(row => row.syntax!.instructionGraph!.actions[0].args
      .filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => [arg.relation, arg.normalized])))
      .toEqual([[[AdviceRelation.Before, "07:00:00"]], [[AdviceRelation.After, "09:00:00"]]]);
  }
});

it.each([
  "Call the clinic daily, before 08:00 take 1 tablet",
  "โทรหาคลินิกทุกวัน, ก่อน 08:00 กินยา 1 เม็ด"
])("keeps the call cadence and the following tablet limit separate in %s", text => {
  for (const input of views(text)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const actions = members[0].syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.args.filter(arg => arg.role === AdviceArgumentRole.Time)
      .map(arg => arg.normalized))).toEqual([["QD"], ["08:00:00"]]);
    expect(actions[1].args.find(arg => arg.role === AdviceArgumentRole.Time)?.relation)
      .toBe(AdviceRelation.Before);
    expect(members[0].schedule?.recurrence).toBeUndefined();
  }
});

it.each(["Wash the wound, at 09:00 take 1 tablet", "ล้างแผล, เวลา 09:00 กินยา 1 เม็ด"])(
  "keeps the following appointment off the first action in %s", text => {
    const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2 };
    for (const { input, tablet } of plainProcedureAndTablet(text)) {
      expect(tablet.schedule?.recurrence?.clocks).toEqual(["09:00:00"]);
      expect(nextDueDosesDetailed(input, query).filter(dose => dose.administration.amounts?.length).map(dose => dose.time))
        .toEqual(["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });

it.each([
  "Take 1 tablet at noon. Call the clinic daily at 07:00.",
  "Call the clinic daily at 07:00. Take 1 tablet at noon.",
  "Take 1 tablet at noon; call the clinic daily at 07:00.",
  "Notify the doctor daily at 07:00; take 1 tablet at noon.",
  "กินยา 1 เม็ดตอนเที่ยง โทรหาคลินิกทุกวันเวลา07:00",
  "โทรหาคลินิกทุกวันเวลา07:00 กินยา 1 เม็ดตอนเที่ยง",
  "โทรหาคลินิกทุกวันเวลา07:00 กินยา 1 เม็ดเวลา12:00"
])("keeps the communication schedule off the tablet in %s", text => {
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2 };
  for (const input of views(text)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const actions = members[0].syntax!.instructionGraph!.actions;
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.semanticClass).toBe("communicate");
    expect(actions[0].args.filter(a => a.role === AdviceArgumentRole.Time).map(a => a.normalized))
      .toEqual(["QD", "07:00:00"]);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T12:00:00+00:00", "2027-01-02T12:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});

it.each([
  ["daily at 07:00. Take 1 tablet at noon.", ["QD", "07:00:00"], "12:00"],
  ["at 07:00. Take 1 tablet at noon.", ["07:00:00"], "12:00"],
  ["daily. At 07:00 take 1 tablet.", ["QD"], "07:00"]
] as const)("keeps the provider action's Time on its own side of the stop in %s", (suffix, times, due) => {
  const pagex = { ...getMedicationInstructionAction("call")!, code: "pagex", i18n: { en: "pagex" } };
  for (const input of views("Pagex the clinic " + suffix, { instructionActionMap: { pagex } })) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const actions = rows[0].syntax!.instructionGraph!.actions;
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe("pagex");
    expect(actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => arg.normalized)).toEqual(times);
    expect(nextDueDoses(input, { from: start, orderedAt: start, timeZone: "UTC", limit: 1 }))
      .toEqual(["2027-01-01T" + due + ":00+00:00"]);
  }
});

it.each([
  "Wash the wound at 07:00 or 17:00.",
  "Wash the wound at 07:00 or at 17:00.",
  "Wash the wound daily at 07:00 or 17:00.",
  "Apply cream at 07:00 or 17:00.",
  "ล้างแผลเวลา07:00หรือ17:00",
  "Take 1 tablet at noon. Wash the wound at 07:00 or 17:00.",
  "Wash the wound at 07:00 or 17:00. Take 1 tablet at noon."
])("assigns only the chosen appointment to the unmeasured action in %s", text => {
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2 };
  for (const input of views(text)) {
    const course = importCanonicalCourse(input);
    const choices = course.stages[0].administrations.filter(member => member.choice);
    expect(choices).toHaveLength(2);
    expect(() => nextDueDoses(input, query)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, member] of choices.entries()) {
      const clock = index === 0 ? "07:00" : "17:00";
      const choice = member.choice!;
      const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const expected = text.includes("tablet") ? [clock, "12:00"].sort() : [clock, clock];
      expect(nextDueDoses(input, selected).map(time => time.slice(11, 16))).toEqual(expected);
      for (const action of member.syntax?.instructionGraph?.actions ?? [])
        for (const arg of action.args) if (arg.role === AdviceArgumentRole.Time)
          expect(arg.normalized).toBe(clock + ":00");
    }
    const label = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    for (const clock of ["07:00", "17:00"]) expect(label.split(clock)).toHaveLength(2);
    if (text.includes("cream")) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/cream/g)).toHaveLength(2);
    }
  }
});

describe("relative clock limits of one selected procedure", () => {
  const pairs = [["07:00", "21:00"], ["06:00", "07:30"], ["07:00", "23:00"],
    ["08:00", "20:00"], ["21:00", "22:00"], ["09:00", "15:00"], ["05:00", "07:30"], ["20:30", "21:00"]];
  const cases: [string, number[]][] = [
    ["before 08:00 or after 20:00", [0, 1, 2, 4, 6, 7]],
    ["after 20:00 or before 08:00", [0, 1, 2, 4, 6, 7]],
    ["before 08:00, or after 20:00", [0, 1, 2, 4, 6, 7]],
    ["before 08:00 or after 20:00 and before 22:00", [0, 1, 6, 7]],
    ["after 20:00 and before 22:00 or before 08:00", [0, 1, 6, 7]],
    ["after 06:00 and before 08:00 or after 20:00 and before 22:00", [0, 7]],
    ["after 06:00 and before 22:00", [0, 3, 5, 7]],
    ["before 08:00 and after 20:00", [0, 2]],
    ["before 08:00 and before 20:00", [1, 6]]
  ];
  it.each(cases)("checks every configured round for %s", (tail, allowed) => {
    for (const input of views(rinse + tail)) {
      const saved = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      for (const [index, pair] of pairs.entries()) checkRounds(input, pair, allowed.indexOf(index) >= 0);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([
    [rinse, "after 20:00 and before 22:00 or before 08:00", "th", "หลัง20:00และก่อน22:00หรือก่อน08:00"],
    ["ล้างออก 10 มล. นาน 30 วินาที วันละ 2 ครั้ง ", "หลัง 20:00 และก่อน 22:00 หรือก่อน 08:00",
      "en", "after20:00andbefore22:00orbefore08:00"]
  ])("keeps both limits, their span and the original order in %s", (head, tail, locale, translated) => {
    for (const input of views(head + tail)) {
      const time = choice(importCanonicalCourse(input));
      expect(time).toMatchObject({ role: AdviceArgumentRole.Time, text: tail, authoredPhrase: true,
        span: { start: head.length, end: head.length + tail.length },
        clockAlternatives: [
          { relation: AdviceRelation.After, time: "20:00:00", and: [{ relation: AdviceRelation.Before, time: "22:00:00" }] },
          { relation: AdviceRelation.Before, time: "08:00:00" }
        ] });
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).replace(/\s+/gu, "")).toContain(translated);
      checkRounds(input, ["21:00", "22:00"], false);
      checkRounds(input, ["07:00", "21:00"], true);
    }
  });

  it("keeps the configured action and never promotes its clock choices into administration rounds", () => {
    const options: ParseOptions = { instructionActionMap: { lavage: {
      code: "clinic-clean", display: "Lavage", semanticClass: "procedure", procedural: true,
      argumentParser: "object-time", realizer: "object-time", i18n: { en: "Lavage", th: "กลั้ว" }
    } } };
    for (const input of views("Lavage the ring before 08:00 or after 20:00", options)) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.actions[0].predicate.lemma).toBe("clinic-clean");
      expect(choice(course).clockAlternatives).toHaveLength(2);
      expect(member.schedule).toBeUndefined();
      expect(nextDueDoses(input, rounds(["08:00", "20:00"]))).toEqual([]);
    }
  });

  it("does not transfer another action's restrictions to the dose", () => {
    const query = rounds(["08:00", "20:00"]);
    for (const input of views("Take 1 tablet twice daily; wash hands before 08:00")) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ relation: AdviceRelation.Before, normalized: "08:00:00" }));
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
    }
  });
});

it("assigns measured procedure limits by their displaced clocks while retaining shared windows", () => {
  const before = AdviceRelation.Before, after = AdviceRelation.After;
  const at = (relation: AdviceRelation.Before | AdviceRelation.After, time: string, minutes?: number) =>
    ({ role: AdviceArgumentRole.Time, text: time, normalized: time, relation,
      quantity: minutes === undefined ? undefined : { value: minutes, unit: "min" } });
  function check(args: AdviceFrame["args"], clocks: string[], valid: boolean) {
    const sourceText = "Rinse 10 mL twice daily";
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en",
        primaryOwnership: { administrationActionIndex: 0 }, actions: [{
          force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" },
          sourceText, span: { start: 0, end: sourceText.length }, args
        }] })!]
    };
    for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })])
      checkRounds(input, clocks, valid);
  }
  const limits = [at(before, "09:00:00", 30), at(after, "08:45:00", 30)];
  check(limits, ["08:30", "09:15"], true);
  check(limits, ["08:30", "09:00"], false);
  check([at(before, "10:00:00", 15), at(after, "08:45:00", 30)], ["09:15", "09:45"], true);
  check([at(before, "09:00:00", 10), at(before, "09:30:00", 60)], ["08:30", "08:50"], true);
  const shared = [at(before, "09:00:00"), at(after, "08:00:00")];
  check(shared, ["08:15", "08:45"], true);
  check(shared, ["07:45", "09:15"], false);
});

it.each([
  ["Cleanx the wound at 07:00 or at 17:00. Take 1 tablet at noon.", "cleanx", AdviceArgumentRole.Site, "wound"],
  ["Take 1 tablet at noon. Apply cream at 07:00 or 17:00.", "apply", AdviceArgumentRole.Material, "cream"]
] as const)("keeps both original procedure arguments apart from the independent tablet in %s", (text, lemma, role, object) => {
  const cleanx = { ...getMedicationInstructionAction("wash")!, code: "cleanx", i18n: { en: "cleanx" } };
  for (const input of views(text, { instructionActionMap: { cleanx } })) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    const branches = rows.filter(row => row.choice);
    expect(rows).toHaveLength(3);
    expect(branches).toHaveLength(2);
    expect(branches[0].choice!.groupId).toBe(branches[1].choice!.groupId);
    expect(branches[0].choice!.branchId).not.toBe(branches[1].choice!.branchId);
    const tablet = rows.find(row => !row.choice)!;
    expect(tablet.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(tablet.schedule?.recurrence?.anchors).toEqual(["NOON"]);
    for (const [i, row] of branches.entries()) {
      const clock = i === 0 ? "07:00:00" : "17:00:00";
      expect(row.amounts?.length ?? 0).toBe(0);
      expect(row.schedule?.recurrence?.clocks).toEqual([clock]);
      expect(row.syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma }, args: [{ role, normalized: object }, { role: AdviceArgumentRole.Time, normalized: clock }]
      }]);
    }
  }
});

it("keeps conjunctive appointments on one procedure", () => {
  for (const input of views("Wash the wound at 07:00 and 17:00.")) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["07:00:00", "17:00:00"]);
    expect(rows[0].target?.text).toBe("wound");
  }
});

it.each(["Rinse", "Lavagex"])("retains the measured %s limits before an independent noon tablet", verb => {
  const lavagex = { ...getMedicationInstructionAction("rinse")!, code: "lavagex", display: "Lavagex", i18n: { en: "lavagex" } };
  const text = verb + " 10 mL for 30 seconds twice daily before 08:00 or after 20:00. Take 1 tablet at noon.";
  for (const input of views(text, verb === "Lavagex" ? { instructionActionMap: { lavagex } } : undefined)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
    expect(rows[0].syntax?.instructionGraph?.primaryOwnership).toMatchObject({
      administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 1 }
    });
    expect(rows[0].syntax?.instructionGraph?.actions[0].predicate.lemma).toBe(verb.toLowerCase());
    expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
    expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["NOON"]);
    expect(nextDueDoses(input, { ...rounds(["07:00", "21:00"]), limit: 3 }).map(t => t.slice(11, 16)))
      .toEqual(["07:00", "12:00", "21:00"]);
    expect(() => nextDueDoses(input, rounds(["08:00", "21:00"])))
      .toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("retains distinct local clock limits through independent measured sentences", () => {
  const source = "Rinse 10 mL for 30 seconds twice daily before 08:00 or after 20:00. Take 1 tablet at noon. " +
    "Rinse 5 mL for 30 seconds twice daily after 06:00 and before 22:00. Take 2 tablets at bedtime.";
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([10, 1, 5, 2]);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["NOON"]);
    expect(rows[3].schedule?.recurrence?.anchors).toEqual(["HS"]);
    const times = (index: number) => rows[index].syntax!.instructionGraph!.actions[0].args
      .filter(arg => arg.role === AdviceArgumentRole.Time);
    expect(times(0)).toMatchObject([{ clockAlternatives: [
      { relation: AdviceRelation.Before, time: "08:00:00" },
      { relation: AdviceRelation.After, time: "20:00:00" }
    ] }]);
    expect(times(2)).toMatchObject([
      { relation: AdviceRelation.After, normalized: "06:00:00" },
      { relation: AdviceRelation.Before, normalized: "22:00:00" }
    ]);
  }
});

it("leaves a medication choice outside the preceding procedure", () => {
  for (const input of views("Rinse 10 mL twice daily. Take 1 tablet at noon or 2 tablets at bedtime.")) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([10, 1, 2]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[1].choice!.groupId).toBe(rows[2].choice!.groupId);
    expect(rows[1].choice!.branchId).not.toBe(rows[2].choice!.branchId);
  }
});

it.each([
  "Wash hands daily at 07:00 or 17:00. Take 1 tablet at noon.",
  "Take 1 tablet at noon. Wash hands daily at 07:00 or 17:00.",
  "ล้างแผลวันละครั้งเวลา07:00หรือ17:00. กิน 1 เม็ดตอนเที่ยง"
])("keeps the noon tablet outside both daily procedure appointments in %s", text => {
  for (const input of views(text)) {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(3);
    const choices = members.filter(member => member.choice);
    expect(choices).toHaveLength(2);
    expect(choices[0].choice!.groupId).toBe(choices[1].choice!.groupId);
    expect(choices[0].choice!.branchId).not.toBe(choices[1].choice!.branchId);
    const tablet = members.find(member => !member.choice)!;
    expect(tablet.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(tablet.schedule?.recurrence?.anchors).toEqual(["NOON"]);
    for (const [index, member] of choices.entries()) {
      expect(member.amounts?.length ?? 0).toBe(0);
      const choice = member.choice!;
      const due = nextDueDoses(input, { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
        alternativeChoices: { [choice.groupId]: choice.branchId } });
      expect(due.map(value => value.slice(11, 16))).toEqual(index ? ["12:00", "17:00"] : ["07:00", "12:00"]);
    }
  }
});
