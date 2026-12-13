import * as review6314 from "../src/index";
import { timeArgumentCoversSingleScheduledEvent } from "../src/instruction-graph-ownership";
import { describe, expect, it } from "vitest";
import { preservesAdviceFrameFacts } from "../src/advice";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, EventTiming, withPrimitiveTranslation, FhirDayOfWeek, FhirPeriodUnit,
  buildInstructionGraphExtension, calculateTotalUnits, compareDosages, formatSig, importCanonicalCourse,
  hasUntranslatedText, lintSig, nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse, toDosageDetails, toFhirR5Dosages,
  type CanonicalCourse, type CanonicalInstructionGraph, type FhirDosage
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  fresh(parsed.meta.canonical.course!),
  fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
  fresh(parsed.fhirNext)
];
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

describe("selected temporal boundaries and independent clock ownership", () => {
  it("keeps cleaning volumes on the rinsed object and only charges an authored medication dose", () => {
    for (const [source, value] of [
      ["Rinse the syringe with 5 mL of water, then give the medicine", undefined],
      ["Rinse the syringe with 5 mL, then give the medicine", undefined],
      ["Rinse the applicator with 5 mL of water, then give 2 mL of medicine", 2],
      ["Rinse the syringe at 08:00 with 5 mL of water", undefined]
    ] as const) {
      for (const input of views(parseSig(source))) {
        const before = structuredClone(input);
        const members = importCanonicalCourse(input).stages.flatMap(step => step.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.map(amount => amount.quantity)).toEqual(
          value === undefined ? undefined : [expect.objectContaining({ value, unit: "mL" })]);
        const rinse = members[0].syntax!.instructionGraph!.actions[0];
        expect(rinse.predicate.lemma).toBe("rinse");
        expect(rinse.args.find(arg => arg.role === AdviceArgumentRole.Amount)).toBeUndefined();
        expect(rinse.args.find(arg => arg.role === AdviceArgumentRole.Substance)).toMatchObject({
          relation: AdviceRelation.With, quantity: { value: 5, unit: "mL" }
        });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.match(/5 mL/g)).toHaveLength(1);
        expect(en).not.toMatch(/give 5 mL/i);
        if (value) expect(en).toContain("give 2 mL");
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("keeps conjunctive clock limits local to one reinsert action", () => {
    for (const [phrase, first, second] of [
      ["after 6 am and before 8 am", "after", "before"],
      ["before 8 am and after 6 am", "before", "after"],
      ["after 6 am and before 8 am for 3 weeks", "after", "before"],
      ["2 hours after 6 am and before 8 am", "after", "before"]
    ] as const) {
      for (const input of views(parseSig("Reinsert the ring " + phrase))) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule).toBeUndefined();
        const actions = member.syntax!.instructionGraph!.actions;
        expect(actions).toHaveLength(1);
        expect(actions[0].predicate.lemma).toBe("reinsert");
        const args = actions[0].args;
        expect(args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
        const times = args.filter(arg => arg.role === AdviceArgumentRole.Time);
        expect(times.map(arg => [arg.relation, arg.normalized])).toEqual([first, second].map(
          relation => [relation, relation === "after" ? "06:00:00" : "08:00:00"]));
        expect(times[0].quantity).toEqual(phrase.startsWith("2 hours") ? { value: 2, unit: "h" } : undefined);
        expect(times[1].quantity).toBeUndefined();
        expect(args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
          .toEqual(phrase.endsWith("weeks") ? { value: 3, unit: "wk" } : undefined);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.match(/after 06:00/g)).toHaveLength(1);
        expect(en.match(/before 08:00/g)).toHaveLength(1);
        if (phrase.startsWith("2 hours")) expect(en).toMatch(/(?<![\d.])2 hours after 06:00(?::00)?(?![\d:])/iu);
        if (phrase.endsWith("weeks")) expect(en).toMatch(/reinsert the ring for 3 weeks/i);
        else expect(en).not.toMatch(/weeks?/i);
      }
    }
  });

  it("keeps the rinse indication before a sentence boundary and a separately conditional call", () => {
    const source = "Rinse 10 mL twice daily for 30 seconds when pain starts. Then call your doctor if bleeding continues.";
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.asNeeded).toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(member.route).toBeUndefined();
      expect(member.target).toBeUndefined();
      expect(member.syntax?.prn?.reason).toMatchObject({ triggerPhase: "onset", coding: { code: "22253000" } });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.sourceText).toBe(source);
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["rinse", "call"]);
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
      }));
      expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.If, toActionIndex: 1,
        condition: expect.objectContaining({ text: "bleeding continues" })
      }));
      expect(graph.relations?.some(relation => relation.kind === AdviceRelation.When)).toBe(false);
      expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1
      }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("10 mL");
      expect(en).toContain("30 seconds");
      expect(en).toContain("pain");
      expect(en).toContain("at onset of pain");
      expect(th).toMatch(/เมื่อเริ่ม(?:มี)?(?:อาการ)?ปวด/u);
      expect(en).toMatch(/call your doctor/iu);
      expect(en.match(/pain/gu)).toHaveLength(1);
      expect(th).not.toContain("when pain starts");
      expect(en).toContain("bleeding continues");
      expect(th).toContain("10 มิลลิลิตร");
      expect(th).toContain("30 วินาที");
      expect(th).toContain("โทรติดต่อแพทย์ของคุณ");
      expect(en).toMatch(/(?:^|[.;])\s*(?:then )?call your doctor if bleeding continues[.]?$/iu);
      expect(th).toContain("โทรติดต่อแพทย์ของคุณถ้าbleeding continues");
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["exercise ends", "exercise"])("keeps the complete selected event in before %s", event => {
    const source = "Inhale 2 puffs before " + event, parsed = parseSig(source);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "puff" });
      expect(member.schedule?.recurrence?.activityTiming).toHaveLength(1);
      const selected = member.schedule!.recurrence!.activityTiming![0];
      expect(selected).toMatchObject({ relation: "before", activity: { text: event } });
      if (event === "exercise") expect(selected.activity.coding?.code).toBe("256235009");
      else expect(selected.activity.coding).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(event === "exercise" && locale === "th" ? "ออกกำลังกาย" : event);
        expect(text).toMatch(locale === "en" ? new RegExp("\\bbefore\\s+" + event + "\\b", "iu")
          : event === "exercise" ? /ก่อน\s*ออกกำลังกาย/u : /ก่อน\s*exercise ends/u);
        expect(text).not.toContain(". Ends");
      }
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
  });

  it.each([undefined, AdviceRelation.After])("keeps a supplied clock's own relation when its Activity is covered: %s", clockRelation => {
    const coding = { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: "C65076", display: "Clean" };
    const source = "Apply 1 g after cleaning " + (clockRelation ? "after" : "at") + " 08:00";
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
      actions: [{
        force: AdviceForce.Instruction,
        predicate: { lemma: "apply", semanticClass: "administration", display: "Apply", i18n: { th: "ทา" },
          codings: [{ system: "http://snomed.info/sct", code: "738991002", display: "Apply" }] },
        relation: AdviceRelation.After, args: [
          { role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" } },
          { role: AdviceArgumentRole.Activity, text: "cleaning", relation: AdviceRelation.After, coding },
          { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00:00", ...(clockRelation ? { relation: clockRelation } : {}) }
        ], span: { start: 0, end: source.length }, sourceText: source, sequenceIndex: 0
      }]
    };
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      method: { text: "Apply", coding: [{ system: "http://snomed.info/sct", code: "738991002" }] },
      timing: { repeat: { extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
        extension: [{ url: "relation", valueCode: "after" },
          { url: "activity", valueCodeableConcept: { text: "cleaning", coding: [coding] } }]
      }] } }, extension: [buildInstructionGraphExtension(graph)!]
    };
    const inputs = [importCanonicalCourse(fresh([row])), fresh([row]), fresh(toDosageDetails([row]))];
    for (const input of inputs) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(member.schedule?.recurrence?.activityTiming?.[0]).toMatchObject({ relation: "after", activity: { text: "cleaning", coding } });
      const selected = member.syntax!.instructionGraph!.actions[0];
      expect(selected.relation).toBe(AdviceRelation.After);
      expect(selected.args.find(argument => argument.role === AdviceArgumentRole.Time)?.relation).toBe(clockRelation);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split("after cleaning")).toHaveLength(2);
      if (clockRelation) {
        expect(en).toContain("after 08:00");
        expect(th).toContain("หลัง08:00");
      } else {
        expect(en).toMatch(/at (?:08:00|8:00 am)/u);
        expect(en).not.toContain("after 08:00");
        expect(th).toMatch(/เวลา\s*08:00/u);
        expect(th).not.toContain("หลัง08:00");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("does not give Tuesday's breakfast alternatives an extra Monday clock", () => {
    const source = "Take 1 tablet at 8 am on Mondays and 2 tablets on Tuesdays";
    const parsed = parseSig(source + " 30 minutes before or 1 hour after breakfast");
    const start = "2027-01-04T00:00:00Z";
    const opts = { orderedAt: start, from: start, timeZone: "UTC", limit: 3, eventClock: { CM: "08:00" } };
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(3);
      const options = members.filter(member => member.choice);
      expect(options).toHaveLength(2);
      for (const [index, clock] of ["07:30", "09:00"].entries()) {
        const choice = options[index].choice!;
        const selection = { ...opts, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(input, selection).map(dose =>
          [dose.time.slice(5, 16), dose.administration.amounts?.[0].quantity?.value])).toEqual([
          ["01-04T08:00", 1], ["01-05T" + clock, 2], ["01-11T08:00", 1]
        ]);
        expect(calculateTotalUnits({ ...selection, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(3);
      }
    }
    expect(nextDueDoses(parseSig(source).fhir, opts)[1].slice(5, 16)).toBe("01-05T08:00");
  });

  it.each(["take it at 8 PM or drive", "take the 8 PM dose or drive", "drive or take it at 8 PM"])(
    "applies only the targeted hold inside one shared prohibition — %s", actions => {
      const parsed = parseSig("Take 1 tablet at 8 AM and 8 PM. If dizzy, do not " + actions + ".");
      for (const input of views(parsed)) {
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/do not drive/iu);
        const blocked = { ...query, limit: 2, evaluateCondition: () => false };
        expect(nextDueDoses(input, blocked).map(time => time.slice(8, 16))).toEqual(["01T08:00", "02T08:00"]);
        expect(calculateTotalUnits({ ...blocked, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
        expect(nextDueDoses(input, { ...blocked, evaluateCondition: () => true }).map(time => time.slice(8, 16)))
          .toEqual(["01T08:00", "01T20:00"]);
      }
    }
  );

  it("keeps a real choice between skipping and calling independent of a shared prohibition", () => {
    const parsed = parseSig("Take 1 tablet at 8 AM and 8 PM. If dizzy, skip the 8 PM dose or call the clinic.");
    for (const input of views(parsed))
      expect(nextDueDoses(input, { ...query, limit: 2, evaluateCondition: () => false }).map(time => time.slice(8, 16)))
        .toEqual(["01T08:00", "01T20:00"]);
  });

  it("distinguishes the clock list of a daily interval from an explicit count in both languages", () => {
    for (const [source, expected] of [
      ["Take 1 tablet every day at 08:00/20:00", ["08:00", "20:00"]],
      ["Take 1 tablet every day at 08:00, 12:00, and 20:00", ["08:00", "12:00", "20:00"]],
      ["กิน 1 เม็ด ทุก วัน เวลา 08:00 และ 20:00", ["08:00", "20:00"]]
    ] as const) {
      const parsed = parseSig(source);
      for (const input of views(parsed)) {
        expect(nextDueDoses(input, { ...query, limit: expected.length }).map(time => time.slice(11, 16))).toEqual(expected);
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(expected.length);
      }
    }
    const conflict = "frequency-clock-count-conflict";
    for (const source of ["กิน 1 เม็ด วัน ละ ครั้ง เวลา 08:00 และ 20:00", "กิน 1 เม็ด วันละครั้ง เวลา 08:00 และ 20:00",
      "Take 1 tablet once daily at 08:00/20:00", "1 drop OD once daily at 08:00 and 20:00 x1wk then qid; 1 drop OS qid x1mo then bid"]) {
      const parsed = parseSig(source);
      expect(parsed.warnings.filter(w => w.includes(conflict))).toHaveLength(1);
      expect(lintSig(source).items.some(i => i.issues.some(issue => issue.message.includes(conflict)))).toBe(true);
      expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, timeOfDay: ["08:00:00", "20:00:00"] });
      for (const input of views(parsed))
        expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: conflict }));
    }
  });

  it("separates the breakfast time from milk under repeated With", () => {
    const args = (tail: string) => parseSig("Sprinkle the granules with milk and with " + tail)
      .meta.canonical.clauses[0].instructionGraph!.actions[0].args;
    expect(args("breakfast").slice(1)).toMatchObject([
      { role: "substance", conceptId: "milk", relation: "with" },
      { role: "time", text: "breakfast", normalized: "CM", relation: "with" }
    ]);
    expect(args("water").slice(1)).toMatchObject([{ role: "substance", text: "milk and with water" }]);
  });

  it("keeps a stated daily count and refuses to schedule more distinct clocks", () => {
    for (const source of ["Instill 1 drop right eye once daily at 08:00 and 20:00",
      "Take 1 tablet twice daily at 08:00, 12:00 and 20:00"]) {
      const parsed = parseSig(source);
      const code = "frequency-clock-count-conflict";
      expect(parsed.warnings.some(w => w.includes(code))).toBe(true);
      expect(lintSig(source).items.some(i => i.issues.some(issue => issue.message.includes(code)))).toBe(true);
      for (const input of views(parsed)) {
        const before = structuredClone(input);
        const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!;
        expect(recurrence.frequency).toBe(source.startsWith("Instill") ? 1 : 2);
        expect(recurrence.clocks?.length).toBe(recurrence.frequency! + 1);
        expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code }));
        expect(() => nextDueDosesDetailed(input, query)).toThrowError(expect.objectContaining({ code }));
        expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toThrowError(expect.objectContaining({ code }));
        expect(input).toStrictEqual(before);
      }
    }
    // A morning event cannot reconcile two distinct clocks with one daily dose.
    const extra: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration",
      amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence: {
        frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, anchors: [EventTiming.Morning], clocks: ["09:00:00", "17:00:00"]
      } }
    }] }] };
    expect(() => nextDueDoses(extra, query)).toThrowError(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
    for (const interval of ["every day", "every 1 day"]) {
      const parsed = parseSig("Instill 1 drop right eye " + interval + " at 08:00 and 20:00");
      for (const input of views(parsed)) {
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(2);
      }
    }
  });

  it("keeps both Thai amounts beside a three-token clock and a dash", () => {
    const source = "กิน 1 เม็ด เวลา 8:00 น. - 2 เม็ด เวลา 20:00 น.", parsed = parseSig(source);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.map(member => [member.amounts?.[0].quantity?.value, member.schedule?.recurrence?.clocks]))
        .toEqual([[1, ["08:00:00"]], [2, ["20:00:00"]]]);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
      expect(nextDueDosesDetailed(input, query).map(item => [item.time, item.administration.amounts![0].quantity?.value]))
        .toEqual(["01", "02"].flatMap(day => [["2027-01-" + day + "T08:00:00+00:00", 1],
          ["2027-01-" + day + "T20:00:00+00:00", 2]]));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 6, unit: "tab", quantityKind: "scheduled" });
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
          .toContain(locale === "en" ? "2 tablets" : "2 เม็ด");
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const clauses = text.split(/[;.\n]/u).map(part => part.trim()).filter(Boolean);
        expect(clauses).toHaveLength(2);
        // Match each entire dose and its complete clock set, including the AM/PM distinction.
        if (locale === "en") {
          expect(clauses[0]).toMatch(/^Take 1 tablet orally at (?:0?8:00(?::00)? am|08:00(?::00)?)$/iu);
          expect(clauses[1]).toMatch(/^Take 2 tablets orally at (?:0?8:00(?::00)? pm|20:00(?::00)?)$/iu);
        } else {
          expect(clauses[0]).toMatch(/^รับประทานครั้งละ 1 เม็ด เวลา 08:00(?::00)?$/u);
          expect(clauses[1]).toMatch(/^รับประทานครั้งละ 2 เม็ด เวลา 20:00(?::00)?$/u);
        }
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
  });
});

describe("selected rinse dose and temporal daughter ownership", () => {
  it("keeps an independently selected Before clock beside the rinse duration and cadence", () => {
    const source = "Rinse 10 mL for 30 seconds twice daily before 8 am", parsed = parseSig(source);
    const saved = JSON.stringify(parsed), start = source.indexOf("8 am");
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax!.instructionGraph!;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(member.route).toBeUndefined();
      expect(member.target).toBeUndefined();
      expect(graph.sourceText).toBe(source);
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["rinse"]);
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
      }));
      expect(graph.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Time)).toEqual([
        expect.objectContaining({ normalized: "08:00:00", relation: AdviceRelation.Before,
          span: { start, end: start + 4 } })
      ]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("before 08:00");
      expect(en).toContain("30 seconds");
      expect(th).toContain("ก่อน08:00");
      expect(th).toContain("30 วินาที");
      // The original 08:00 and 20:00 rounds both violate strict Before.
      const conflict = expect.objectContaining({ code: "timing-required" });
      expect(() => nextDueDoses(input, query)).toThrow(conflict);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(conflict);
      const rounds = ["06:00", "07:30"];
      const earlier = { ...query, frequencyDefaults: { byCode: { BID: rounds }, byFrequency: { "freq:2/d": rounds } } };
      expect(nextDueDoses(input, earlier)).toEqual(["2027-01-01T06:00:00+00:00", "2027-01-01T07:30:00+00:00",
        "2027-01-02T06:00:00+00:00", "2027-01-02T07:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...earlier, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a later rinse quantity off an undosed gel application", () => {
    const source = "Apply the gel to the gums, then rinse 10 mL of water", parsed = parseSig(source);
    const saved = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(member.method?.coding?.[0].code).toBe("738991002");
      expect(member.target?.text).toContain("gum");
      const graph = member.syntax!.instructionGraph!;
      expect(graph.sourceText).toBe(source);
      expect(graph.actions.find(action => action.predicate.lemma === "rinse")?.args)
        .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" } }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).not.toMatch(/^Apply 10 mL/u);
      expect(en).toContain("rinse 10 mL");
      expect(th).not.toContain("ทาครั้งละ 10");
      expect(th).toMatch(/ล้าง[^.;]*10\s*มิลลิลิตร/u);
      expect(th.match(/10\s*มิลลิลิตร/gu)).toHaveLength(1);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day })).toThrow();
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a supplied breakfast relation local after its covered Activity is removed", () => {
    const coding = { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: "C65076", display: "Clean" };
    const source = "Apply 1 g after cleaning after breakfast at 08:00";
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
      actions: [{ force: AdviceForce.Instruction,
        predicate: { lemma: "apply", semanticClass: "administration", display: "Apply", i18n: { th: "ทา" },
          codings: [{ system: "http://snomed.info/sct", code: "738991002", display: "Apply" }] },
        relation: AdviceRelation.After, args: [
          { role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" } },
          { role: AdviceArgumentRole.Activity, text: "cleaning", relation: AdviceRelation.After, coding },
          { role: AdviceArgumentRole.Time, text: "breakfast", normalized: "breakfast", relation: AdviceRelation.After },
          { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00:00" }
        ], span: { start: 0, end: source.length }, sourceText: source, sequenceIndex: 0 }]
    };
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      method: { text: "Apply", coding: [{ system: "http://snomed.info/sct", code: "738991002" }] },
      timing: { repeat: { extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
        extension: [{ url: "relation", valueCode: "after" },
          { url: "activity", valueCodeableConcept: { text: "cleaning", coding: [coding] } }]
      }] } }, extension: [buildInstructionGraphExtension(graph)!]
    };
    for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh(toDosageDetails([row]))]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(member.syntax?.instructionGraph?.actions[0].args).toHaveLength(graph.actions[0].args.length);
      expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject(graph.actions[0].args);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("after breakfast");
      expect(en).toMatch(/at (?:08:00|8:00 am)/u);
      expect(en).not.toContain("after 08:00");
      expect(en.split("after cleaning")).toHaveLength(2);
      expect(th).toMatch(/หลัง\s*(?:อาหารเช้า|breakfast)/u);
      expect(th).not.toContain("หลัง08:00");
      expect(th).toMatch(/เวลา\s*08:00/u);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL621116 surviving Activity offset", () => {
  it.each(["course-first", "offset-first", "unmeasured"] as const)(
    "retains the selected Activity needed by the surviving Duration: %s", order => {
      const sourceText = "Apply 1 g " + (order === "unmeasured" ? "" : "10 minutes ") + "after wound cleaning for 7 days";
      const cleaning = { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
        code: "C65076", display: "Clean" };
      const courseDuration = { role: AdviceArgumentRole.Duration, text: "7 days",
        relation: AdviceRelation.For, quantity: { value: 7, unit: "d" } };
      const offset = { role: AdviceArgumentRole.Duration, text: "10 minutes",
        relation: AdviceRelation.After, quantity: { value: 10, unit: "min" } };
      const durations = order === "unmeasured" ? [courseDuration]
        : order === "course-first" ? [courseDuration, offset] : [offset, courseDuration];
      const graph: CanonicalInstructionGraph = {
        sourceText, sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
        actions: [{ force: AdviceForce.Instruction, predicate: { lemma: "apply",
          semanticClass: "administration", display: "Apply", i18n: { th: "ทา" },
          codings: [{ system: "http://snomed.info/sct", code: "738991002", display: "Apply" }] },
          relation: AdviceRelation.After, args: [
            { role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" } },
            ...durations,
            { role: AdviceArgumentRole.Activity, text: "wound cleaning",
              relation: AdviceRelation.After, coding: cleaning }
          ], span: { start: 0, end: sourceText.length }, sourceText, sequenceIndex: 0 }]
      };
      const row: FhirDosage = {
        doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
        method: { coding: [{ system: "http://snomed.info/sct", code: "738991002" }] },
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
          boundsDuration: { value: 7, unit: "d" }, extension: [{
            url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
            extension: [{ url: "relation", valueCode: "after" },
              { url: "activity", valueCodeableConcept: { text: "wound cleaning", coding: [cleaning] } }]
          }] } }, extension: [buildInstructionGraphExtension(graph)!]
      };
      const seed = JSON.stringify(row), native = importCanonicalCourse(row);
      const projected = projectCanonicalCourse(native);
      const checks = { ...query, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
      for (const input of [row, native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
        const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
        expect(member.syntax?.instructionGraph?.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Duration))
          .toMatchObject(durations);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        if (order === "unmeasured") {
          expect(en.match(/after wound cleaning/g)).toHaveLength(1);
          expect(th.match(/หลังwound cleaning/g)).toHaveLength(1);
          expect(en).not.toContain("10 minutes");
        } else {
          expect(en).toContain("10 minutes after wound cleaning");
          expect(th).toContain("10 นาทีหลังwound cleaning");
          expect(en).not.toContain("after 10 minutes");
        }
        expect(en).toContain("for 7 days");
        expect(th).toContain("เป็นเวลา 7 วัน");
        expect(nextDueDoses(input, checks)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00",
          "2027-01-03T08:00:00+00:00", "2027-01-04T08:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...checks, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "g" });
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(row)).toBe(seed);
    });
});


import { parseInstructionActions as qParseInstructionActions, hasUntranslatedText as qHasUntranslatedText } from "../src";

describe("FULL621511 complete measured Time and Until endpoint ownership", () => {
  it.each([
    { phrase: "15 minutes before bedtime", relation: AdviceRelation.Before, measured: true },
    { phrase: "15 minutes after bedtime", relation: AdviceRelation.After, measured: true },
    { phrase: "before bedtime", relation: AdviceRelation.Before, measured: false }
  ])("retains the complete registered event in $phrase", ({ phrase, relation, measured }) => {
    const source = "Reinsert the ring " + phrase;
    const parsed = parseSig(source), saved = structuredClone(parsed);
    const direct = qParseInstructionActions(source);
    const selected = [direct, ...views(parsed).map(input =>
      importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []))];
    for (const actions of selected) {
      const action = actions.find(frame => frame.predicate.lemma === "reinsert")!;
      expect(action).toBeDefined();
      expect(action.args.find(argument => argument.role === AdviceArgumentRole.Object))
        .toMatchObject({ text: "the ring" });
      const times = action.args.filter(argument => argument.role === AdviceArgumentRole.Time);
      expect(times).toHaveLength(1);
      expect(times[0]).toMatchObject({ conceptId: "bedtime", relation });
      expect(times[0].quantity).toEqual(measured ? { value: 15, unit: "min" } : undefined);
      if (measured) {
        expect(times[0].text).toBe(phrase);
        expect(times[0].span).toEqual({ start: source.indexOf("15"), end: source.length });
      }
      expect(action.args.some(argument => argument.role === AdviceArgumentRole.Duration)).toBe(false);
    }
    for (const input of views(parsed)) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain(measured ? "15 minutes " + relation + " bedtime" : "before bedtime");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain(source);
      expect(qHasUntranslatedText(input, "th")).toBe(true);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it.each([
    { endpoint: "morning stiffness resolves", role: AdviceArgumentRole.Result },
    { endpoint: "morning", role: AdviceArgumentRole.Time }
  ])("retains the whole Until endpoint $endpoint", ({ endpoint, role }) => {
    const immediateSource = "Take 1 tablet until " + endpoint;
    const immediate = qParseInstructionActions(immediateSource)[0];
    expect(immediate.args.filter(argument => argument.relation === AdviceRelation.Until))
      .toEqual([expect.objectContaining({ role, text: endpoint })]);
    const source = "Take 1 tablet daily until " + endpoint;
    const followed = qParseInstructionActions(source + "; then call your doctor.");
    const first = followed.find(action => action.predicate.lemma === "take")!;
    const call = followed.find(action => action.predicate.lemma === "call")!;
    expect(first.args.filter(argument => argument.relation === AdviceRelation.Until))
      .toEqual([expect.objectContaining({ role, text: endpoint })]);
    expect(first.span.end).toBe(source.length);
    expect(call).toBeDefined();
    expect(call.args.some(argument => argument.relation === AdviceRelation.Until)).toBe(false);
    const parsed = parseSig(source), saved = structuredClone(parsed);
    const selected = [qParseInstructionActions(source), ...views(parsed).map(input =>
      importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []))];
    for (const actions of selected) {
      const take = actions.find(action => action.predicate.lemma === "take")!;
      expect(take).toBeDefined();
      const until = take.args.filter(argument => argument.relation === AdviceRelation.Until);
      expect(until).toHaveLength(1);
      expect(until[0]).toMatchObject({ role, text: endpoint });
      if (role === AdviceArgumentRole.Result)
        expect(take.args.some(argument => argument.role === AdviceArgumentRole.Time && argument.normalized === "MORN")).toBe(false);
    }
    for (const input of views(parsed)) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      const wording = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (role === AdviceArgumentRole.Time) expect(wording).toMatch(/until (?:the )?morning/i);
      else expect(wording).toContain("until " + endpoint);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


describe("FULL621755 complete measured and secondary Until arguments", () => {
  it.each([
    { phrase: "45 minutes to 1 hour before bedtime", quantity: undefined },
    { phrase: "45 to 60 minutes before bedtime", quantity: { range: { low: 45, high: 60 }, unit: "min" } },
    { phrase: "15 minutes before breakfast", quantity: { value: 15, unit: "min" } },
    { phrase: "15 minutes before 8 am", quantity: { value: 15, unit: "min" } }
  ])("keeps the full Time daughter in $phrase", ({ phrase, quantity }) => {
    const source = "Reinsert the ring " + phrase, parsed = parseSig(source), saved = structuredClone(parsed);
    for (const actions of [qParseInstructionActions(source), ...views(parsed).map(input =>
      importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []))]) {
      const action = actions.find(frame => frame.predicate.lemma === "reinsert")!;
      expect(action).toBeDefined();
      expect(action.args.filter(argument => argument.role === AdviceArgumentRole.Object))
        .toEqual([expect.objectContaining({ text: "the ring" })]);
      const times = action.args.filter(argument => argument.role === AdviceArgumentRole.Time);
      expect(times).toHaveLength(1);
      expect(times[0]).toMatchObject({ text: phrase, relation: AdviceRelation.Before,
        span: { start: source.indexOf(phrase), end: source.length } });
      expect(times[0].quantity).toEqual(quantity);
      expect(action.args.some(argument => argument.role === AdviceArgumentRole.Duration)).toBe(false);
    }
    for (const input of views(parsed)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        if (phrase === "45 minutes to 1 hour before bedtime") expect(text).toBe(source + ".");
        else if (phrase.endsWith("8 am") && locale === "en") expect(text).toMatch(/15 minutes before (?:8 am|08:00(?::00)?)/i);
        else if (phrase === "45 to 60 minutes before bedtime" && locale === "en")
          expect(text).toContain("45-60 minutes before bedtime");
        else expect(text).toContain(phrase);
      }
      expect(qHasUntranslatedText(input, "th")).toBe(true);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it.each([
    { endpoint: "morning stiffness resolves", role: AdviceArgumentRole.Result },
    { endpoint: "morning", role: AdviceArgumentRole.Time }
  ])("keeps the complete secondary Until endpoint $endpoint", ({ endpoint, role }) => {
    const source = "Take 1 tablet with food until " + endpoint, parsed = parseSig(source);
    const selected = [qParseInstructionActions(source), ...views(parsed).map(input =>
      importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []))];
    for (const actions of selected) {
      const take = actions.find(frame => frame.predicate.lemma === "take")!;
      expect(take).toBeDefined();
      expect(take.args.filter(argument => argument.relation === AdviceRelation.Until))
        .toEqual([expect.objectContaining({ role, text: endpoint })]);
      if (role === AdviceArgumentRole.Result)
        expect(take.args.some(argument => argument.role === AdviceArgumentRole.Time && argument.normalized === "MORN")).toBe(false);
    }
    for (const input of views(parsed)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(role === AdviceArgumentRole.Time ? /until (?:the )?morning/i : /until morning stiffness resolves/i);
      expect(input).toStrictEqual(before);
    }
  });
});


describe("FULL622223 complete Until weekday endpoints", () => {
  it.each([
    { endpoint: "8 am", weekday: false, followed: false },
    { endpoint: "8 am on Monday", weekday: true, followed: false },
    { endpoint: "8 am on Monday", weekday: true, followed: true }
  ])("retains $endpoint with following directive $followed", ({ endpoint, weekday, followed }) => {
    const firstSource = "Take 1 tablet until " + endpoint;
    const source = firstSource + (followed ? "; then call your doctor." : "");
    const parsed = parseSig(source), original = structuredClone(parsed);
    const actionSets = [qParseInstructionActions(source), ...views(parsed).map(input =>
      importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []))];
    for (const actions of actionSets) {
      const take = actions.find(action => action.predicate.lemma === "take")!;
      expect(take).toBeDefined();
      const endpoints = take.args.filter(argument => argument.relation === AdviceRelation.Until);
      expect(endpoints).toHaveLength(1);
      expect(endpoints[0].text).toBe(endpoint);
      expect([AdviceArgumentRole.Time, AdviceArgumentRole.Result]).toContain(endpoints[0].role);
      if (weekday) expect(take.args.some(argument => argument.relation === AdviceRelation.On &&
        argument.role === AdviceArgumentRole.Time)).toBe(false);
      else expect(endpoints[0]).toMatchObject({ role: AdviceArgumentRole.Time, normalized: "08:00:00" });
      if (followed) {
        const call = actions.find(action => action.predicate.lemma === "call")!;
        expect(call).toBeDefined();
        expect(call.args.some(argument => argument.relation === AdviceRelation.Until)).toBe(false);
      }
    }
    for (const input of views(parsed)) {
      const saved = structuredClone(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity)
        .toMatchObject({ value: 1, unit: "tab" });
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (weekday) expect(text).toMatch(/until[^.;]*Monday/iu);
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(input).toStrictEqual(saved);
    }
    expect(parsed).toStrictEqual(original);
  });
});



describe("FULL622223 B04 complete predecessor ownership", () => {
  const timing = {
    from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
    timeZone: "UTC", eventClock: { CM: "08:00", CV: "18:00" }
  };
  const fixtures: Array<{
    id: string; title: string; source: string; instruction?: string;
    options: Parameters<typeof parseSig>[1]; mode: "authored" | "choice";
    anchors?: string[][]; offset?: number; offsetMin?: number;
    dueClocks?: string[][]; reason: string;
  }> = [
  {
    "id": "b04-governor-whole-meal",
    "title": "retains a registered governor-looking whole meal in the shared alternative",
    "source": "Take 1 tablet before or after breakfast and at the clinic dinner",
    "instruction": "before or after breakfast and at the clinic dinner",
    "options": {
      "instructionConceptMap": {
        "at the clinic dinner": {
          "role": AdviceArgumentRole.MealState,
          "code": "clinic-dinner",
          "display": "at the clinic dinner"
        }
      }
    },
    "mode": "authored",
    "reason": "V2 omitted the existing bare related-list nominal owner when its first token also looked like a governor."
  },
  {
    "id": "b04-comma-conjunction",
    "title": "retains both meal daughters after a comma and registered conjunction",
    "source": "Take 1 tablet before or after breakfast, & dinner",
    "options": {},
    "mode": "choice",
    "anchors": [
      [
        "ACM",
        "ACV"
      ],
      [
        "PCM",
        "PCV"
      ]
    ],
    "dueClocks": [
      [
        "08:00:00",
        "18:00:00"
      ],
      [
        "08:00:00",
        "18:00:00"
      ]
    ],
    "reason": "V3 omitted the existing comma plus registered conjunction operation; literal ampersand is a supported unchanged lexer token."
  },
  {
    "id": "b04-mixed-fraction",
    "title": "retains the complete mixed-fraction offset in one branch",
    "source": "Take 1 tablet before or one and three quarters of an hour after breakfast",
    "options": {},
    "mode": "choice",
    "anchors": [
      [
        "ACM"
      ],
      [
        "PCM"
      ]
    ],
    "offset": 105,
    "dueClocks": [
      [
        "08:00:00"
      ],
      [
        "09:45:00"
      ]
    ],
    "reason": "Complete additive numeric head and the existing fractional unit complement; no separate number parser."
  },
  {
    "id": "b04-inclusive-seconds",
    "title": "retains the complete inclusive seconds bound across its internal OR",
    "source": "Take 1 tablet before or greater than or equal to 30 seconds after breakfast",
    "options": {},
    "mode": "choice",
    "anchors": [
      [
        "ACM"
      ],
      [
        "PCM"
      ]
    ],
    "offsetMin": 0.5,
    "reason": "Actual registered long comparator contains an internal OR; the early qualified offset branch admits seconds before the ordinary scalar unit filter."
  },
  {
    "id": "b04-paired-fractional-range",
    "title": "retains both complete fractional duration endpoints without inventing a scalar",
    "source": "Take 1 tablet before or between one and three quarters of an hour and two and three quarters of an hour after breakfast",
    "instruction": "before or between one and three quarters of an hour and two and three quarters of an hour after breakfast",
    "options": {},
    "mode": "authored",
    "reason": "The two unit-bearing fractional endpoints exceed the finite numeric-head extent and require the actual range recursion; source bounds are 1.75 to 2.75 hours, with no exact scalar."
  }
];
  it.each(fixtures)("$title", fixture => {
    const optionsBefore = structuredClone(fixture.options);
    const parsed = parseSig(fixture.source, fixture.options), savedParsed = structuredClone(parsed);
    for (const input of [
      parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh(parsed.fhirNext)
    ]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(fixture.source);
      if (fixture.mode === "authored") {
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        expect(members[0].schedule?.recurrence?.offset).toBeUndefined();
        expect(members[0].schedule?.recurrence?.offsetMin).toBeUndefined();
        expect(members[0].schedule?.recurrence?.offsetMax).toBeUndefined();
        expect(members[0].choice).toBeUndefined();
        expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([]);
        expect(() => calculateTotalUnits({
          dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day
        })).toThrow(/no executable frequency/u);
        for (const locale of ["en", "th"]) {
          const authored = fixture.instruction!;
          const expected = locale === "en" ? authored.charAt(0).toUpperCase() + authored.slice(1) : authored;
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
            .toContain(expected);
        }
      } else {
        expect(members).toHaveLength(2);
        expect(members.map(member => member.amounts![0].quantity))
          .toMatchObject([{ value: 1, unit: "tab" }, { value: 1, unit: "tab" }]);
        expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual(fixture.anchors);
        expect(members[0].schedule?.recurrence?.offset).toBeUndefined();
        expect(members[0].schedule?.recurrence?.offsetMin).toBeUndefined();
        expect(members[0].schedule?.recurrence?.offsetMax).toBeUndefined();
        expect(members[1].schedule?.recurrence?.offset).toBe(fixture.offset);
        expect(members[1].schedule?.recurrence?.offsetMin).toBe(fixture.offsetMin);
        expect(members[1].schedule?.recurrence?.offsetMax).toBeUndefined();
        expect(members.every(member => member.choice && !member.choice.nested)).toBe(true);
        expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
        expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
        expect(() => nextDueDoses(input, { ...timing, limit: 2 })).toThrow(/Choose one branch/u);
        for (const [index, clocks] of (fixture.dueClocks ?? []).entries()) {
          const choice = members[index].choice!;
          const selected = { ...timing, limit: clocks.length * 2,
            alternativeChoices: { [choice.groupId]: choice.branchId } };
          expect(nextDueDoses(input, selected)).toEqual([1, 2].flatMap(day =>
            clocks.map(clock => "2027-01-0" + day + "T" + clock + "+00:00")));
          expect(calculateTotalUnits({
            dosage: input, ...selected, durationValue: 2, durationUnit: FhirPeriodUnit.Day
          })).toMatchObject({ totalUnits: clocks.length * 2, unit: "tab" });
        }
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(english.match(/Choose one:/gu)).toHaveLength(1);
        expect(english).toMatch(/before breakfast/iu);
        expect(english).toMatch(/after breakfast/iu);
        if (fixture.offsetMin !== undefined) expect(english).toMatch(/at least 30 seconds after breakfast/iu);
      }
      expect(input).toEqual(before);
    }
    expect(parsed).toEqual(savedParsed);
    expect(fixture.options).toEqual(optionsBefore);
  });
});


import { lexInput } from "../src/lexer/lex";
import { parseSig as parsePublicSig } from "../src/index";

import { LexKind as D9LexKind } from "../src/lexer/token-types";
describe("FULL622223 seconds-bearing phase adjustment targets", () => {
  it.each(["08:00", "08:00:30", "08:00:30.5"])("replaces only the selected %s dose", clock => {
    const normalized = clock.length === 5 ? clock + ":00" : clock;
    expect(lexInput(clock)[0].kind).toBe(D9LexKind.TimeLike);
    const source = "Take 2 tablets at " + clock + " and 20:00 for 3 days, then reduce the " +
      clock + " dose to 1 tablet for 2 days";
    const parsed = parsePublicSig(source), original = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const members = course.stages[1].administrations;
      expect(members).toHaveLength(2);
      const target = members.find(member => member.schedule?.recurrence?.clocks?.includes(normalized))!;
      const control = members.find(member => member.schedule?.recurrence?.clocks?.includes("20:00:00"))!;
      expect(target?.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(control?.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
      const due = nextDueDosesDetailed(input, query);
      expect(due.map(dose => ({ at: Date.parse(dose.time), amount: dose.administration.amounts?.[0].quantity?.value })))
        .toEqual([{ at: Date.parse("2027-01-04T" + normalized + "+00:00"), amount: 1 },
          { at: Date.parse("2027-01-04T20:00:00+00:00"), amount: 2 }]);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(saved);
    }
    expect(parsed).toStrictEqual(original);
  });
});

// End of the relocated FULL622223 seconds-bearing phase adjustment regressions.


describe("FULL622901 complete Until clock wording", () => {
  for (const fixture of [
    { id: "clock", endpoint: "8 am", weekday: false, followed: false },
    { id: "clock-weekday", endpoint: "8 am on Monday", weekday: true, followed: false },
    { id: "clock-weekday-then-call", endpoint: "8 am on Monday", weekday: true, followed: true }
  ]) {
    it("B17 retains the clock in its Until clause " + fixture.id, () => {
      const source = "Take 1 tablet until " + fixture.endpoint + (fixture.followed ? "; then call your doctor." : "");
      const parsed = parseSig(source), original = structuredClone(parsed);
      for (const input of views(parsed)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const actions = course.stages.flatMap(stage => stage.administrations)
          .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        const take = actions.find(action => action.predicate.lemma === "take")!;
        expect(take).toBeDefined();
        const endpoints = take.args.filter(argument => argument.relation === AdviceRelation.Until);
        expect(endpoints).toHaveLength(1); expect(endpoints[0].text).toBe(fixture.endpoint);
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const until = text.match(/\buntil\b((?:[ap]\.m\.|[^.;])*)/iu);
        expect(until).not.toBeNull();
        expect(until![1]).toMatch(/\b(?:08:00(?::00)?|8(?::00)?\s*am)\b(?![\d:]|\s*p\.?m\.?\b)/iu);
        if (fixture.weekday) {
          expect(until![1]).toMatch(/\bmonday\b/iu);
          expect(until![1]).not.toMatch(/\b(?:after|before|later|earlier|past)\b/iu);
        }
        if (fixture.followed) {
          expect(until![1]).not.toMatch(/\bcall\b/iu);
          expect(text).toMatch(/\bcall\b[^.;]*doctor/iu);
        }
        expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    });
  }
});


describe("FULL6254296665 cadence before complete Until endpoints", () => {
  for (const fixture of [
    { endpoint: "8 am", normalized: "08:00:00" },
    { endpoint: "08:00", normalized: "08:00:00" },
    { endpoint: "morning", normalized: "MORN" }
  ]) it("B04 retains daily Until " + fixture.endpoint, () => {
    const source = "Take 1 tablet daily until " + fixture.endpoint;
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax!.instructionGraph!;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      const take = graph.actions.find(action => action.predicate.lemma === "take")!;
      expect(take).toBeDefined(); expect(take.sourceText).toBe(source);
      expect(take.relation).toBe(AdviceRelation.Until);
      expect(take.args.filter(argument => argument.relation === AdviceRelation.Until))
        .toEqual([expect.objectContaining({
          role: AdviceArgumentRole.Time, relation: AdviceRelation.Until,
          text: fixture.endpoint, normalized: fixture.normalized
        })]);
      expect(take.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" }
      }));
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toMatch(/\b(?:daily|every day)\b/iu);
      expect(english).not.toMatch(/\b(?:twice|thrice|not|every other|\d+\s+times)\s+daily\b/iu);
      const until = english.match(/\buntil\b([\s\S]*)$/iu);
      expect(until).not.toBeNull();
      if (fixture.endpoint === "morning") expect(until![1]).toMatch(/\bmorning\b/iu);
      else {
        // Capture the complete clock, including seconds and meridiem, while
        // leaving the following route and cadence outside the endpoint.
        const clock = until![1].match(/^\s*(\d{1,2}(?::\d{2}){0,2}(?:\s*[ap]\.?m\.?)?)(?![\p{L}\p{N}:]|\.\d)/iu);
        expect(clock).not.toBeNull();
        expect(clock![1]).toMatch(/^(?:08:00(?::00)?|8(?::00){0,2}\s*a\.?m\.?)$/iu);
      }
      expect(graph.coverage?.complete).toBe(true);
      expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});

describe("finite track openings and independently proved phase completion", () => {
  const completionViews = (native: CanonicalCourse) => {
    const before = structuredClone(native), projected = projectCanonicalCourse(native);
    expect(native).toStrictEqual(before);
    return [structuredClone(native), structuredClone(projected.fhir), structuredClone(projected.fhirNext)];
  };

  for (const shared of [false, true]) for (const cycles of [1, 2]) {
    it("keeps " + cycles + " finite cycle(s) after a calendar prelude with " + (shared ? "shared" : "ordinary") + " counts", () => {
      const native: CanonicalCourse = {
        kind: "course", trackCycles: [{ members: [1], interval: { value: 14, unit: "d" }, count: cycles }],
        stages: [
          { administrations: [{
            kind: "administration", sourceMember: 0, amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
              clocks: ["08:00:00"], dayOfWeek: [FhirDayOfWeek.Monday], count: 2,
              calendarWindow: { end: cycles === 1 ? "2027-01-11" : "2027-01-25" } } }
          }] },
          { administrations: [{
            kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 2, unit: "tab" } }],
            schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
              clocks: ["08:00:00"], ...(shared
                ? { sharedCount: { groupId: "finite-track-dose", count: 1 } } : { count: 1 }) } }
          }] }
        ]
      };
      const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 10 };
      // The Mondays are January 4/11 and January 18/25. A same-clock successor
      // follows the final accepted Monday, while the last track owns no next opening.
      const expected = ["2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00",
        "2027-01-12T08:00:00+00:00", ...(cycles === 2 ? ["2027-01-26T08:00:00+00:00"] : [])];
      const values = [1, 1, 2, ...(cycles === 2 ? [2] : [])];
      for (const input of completionViews(native)) {
        const before = structuredClone(input), optionsBefore = structuredClone(options);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0].quantity?.value
        }))).toEqual(expected.map((time, index) => ({ time, value: values[index] })));
        expect(nextDueDoses(input, { ...options, from: "2027-02-01T00:00:00Z" })).toEqual([]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 35, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: cycles === 1 ? 4 : 6, unit: "tab" });
        expect(input).toStrictEqual(before); expect(options).toStrictEqual(optionsBefore);
      }
    });
  }

  const phaseCases: Array<{
    id: string; comparator?: "~" | "<="; count: number; infusion?: "exact" | "range";
    expected: { due: string[]; values: number[]; late: string[]; totalUnits?: number; supplyError?: string };
  }> = [
  {
    "id": "I02-approximate-incomplete",
    "comparator": "~",
    "count": 2,
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00"
      ],
      "values": [
        1
      ],
      "late": [],
      "totalUnits": 1
    }
  },
  {
    "id": "I02-upper-qualified-incomplete",
    "comparator": "<=",
    "count": 2,
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00"
      ],
      "values": [
        1
      ],
      "late": [],
      "totalUnits": 1
    }
  },
  {
    "id": "I02-exact-authored-end",
    "count": 2,
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-03T09:00:00+00:00"
      ],
      "values": [
        1,
        2
      ],
      "late": [],
      "totalUnits": 3
    }
  },
  {
    "id": "I02-approximate-completed-count",
    "comparator": "~",
    "count": 1,
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-03T09:00:00+00:00"
      ],
      "values": [
        1,
        2
      ],
      "late": [],
      "totalUnits": 3
    }
  },
  {
    "id": "I02-accepted-infusion-past-qualified-fence",
    "comparator": "~",
    "count": 1,
    "infusion": "exact",
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-04T09:00:00+00:00"
      ],
      "values": [
        250,
        500
      ],
      "late": [],
      "totalUnits": 750
    }
  },
  {
    "id": "I02-unresolved-infusion-qualified-fence",
    "comparator": "~",
    "count": 1,
    "infusion": "range",
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00"
      ],
      "values": [
        250
      ],
      "late": [],
      "supplyError": "course-duration-unresolved"
    }
  },
  {
    "id": "I02-unresolved-infusion-exact-authored-end",
    "count": 1,
    "infusion": "range",
    "expected": {
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-03T09:00:00+00:00"
      ],
      "values": [
        250,
        500
      ],
      "late": [],
      "totalUnits": 750
    }
  }
];

  for (const fixture of phaseCases) it(fixture.id + " keeps the owned completion rather than a search fence", () => {
    const unit = fixture.infusion ? "mL" : "tab";
    const native: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", sourceMember: 0, amounts: [{ quantity: { value: fixture.infusion ? 250 : 1, unit } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
          clocks: ["08:00:00"], sharedCount: { groupId: "shared-first-phase", count: fixture.count },
          courseLength: { value: 1, unit: "d", ...(fixture.comparator ? { comparator: fixture.comparator } : {}) },
          ...(fixture.infusion ? { occurrenceDuration: 24, occurrenceDurationUnit: FhirPeriodUnit.Hour,
            ...(fixture.infusion === "range" ? { occurrenceDurationMax: 48 } : {}) } : {}) } }
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: fixture.infusion ? 500 : 2, unit } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const options = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 10 };
    for (const input of completionViews(native)) {
      const before = structuredClone(input), optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toEqual(fixture.expected.due);
      expect(nextDueDosesDetailed(input, options).map(dose => ({
        time: dose.time, value: dose.administration.amounts?.[0].quantity?.value
      }))).toEqual(fixture.expected.due.map((time, index) => ({ time, value: fixture.expected.values[index] })));
      expect(nextDueDoses(input, { ...options, from: "2027-01-06T00:00:00Z" })).toEqual(fixture.expected.late);
      const total = () => calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: FhirPeriodUnit.Day });
      if (fixture.expected.supplyError)
        expect(total).toThrow(expect.objectContaining({ code: fixture.expected.supplyError }));
      else expect(total()).toMatchObject({ totalUnits: fixture.expected.totalUnits, unit });
      expect(input).toStrictEqual(before); expect(options).toStrictEqual(optionsBefore);
    }
  });
});


describe("FULL626347 accepted completion and bounded calendar execution", () => {
  // Each literal is frozen before the first installed4f7 observation. Expected
  // dates/quantities follow the authored count, duration and actual hold date.
  const cases = [
    {"id":"I01-ordinary-approximate-infusion","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":1}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I01-ordinary-upper-infusion","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"<="},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":1}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I01-ordinary-exact-end","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d"},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":1}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I01-ordinary-qualified-range","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationMax":48,"occurrenceDurationUnit":"h","count":1}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00"],"values":[250],"late":[],"supplyError":"course-duration-unresolved"}},
    {"id":"I01-ordinary-exact-range","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d"},"occurrenceDuration":24,"occurrenceDurationMax":48,"occurrenceDurationUnit":"h","count":1}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I01-ordinary-independent-phase-end","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":1}},"phaseEnd":{"anchor":"treatment-start","displacement":{"value":1,"unit":"d"}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I01-ordinary-incomplete-count","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":2}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00"],"values":[250],"late":[],"totalUnits":250}},
    {"id":"I02-ordinary-bounded","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"totalUnits":4}},
    {"id":"I02-ordinary-valid-later-control","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-25"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"totalUnits":4}},
    {"id":"I02-ordinary-later-relevant-control","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":15,"lateFrom":"2027-02-01T00:00:00Z","expected":{"supplyError":"invalid-stage-order"}},
    {"id":"I02-shared-bounded","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"totalUnits":4}},
    {"id":"I02-shared-valid-later-control","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-25"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"totalUnits":4}},
    {"id":"I02-shared-later-relevant-control","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":15,"lateFrom":"2027-02-01T00:00:00Z","expected":{"supplyError":"invalid-stage-order"}},
    {"id":"I02-negative-absolute-lead-control","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"explicitEvents":["2027-01-18T08:00:00Z"],"recurrence":{"count":1}},"delayMinutes":-10080}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"supplyError":"invalid-stage-order"}},
    {"id":"B01-monday-known-first","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:30:00+00:00"],"values":[1],"late":[]}},
    {"id":"B01-sunday-withheld","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-03T00:00:00Z","from":"2027-01-03T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[]}},
    {"id":"B01-saturday-displaced-into-sunday","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-02T23:45:00Z","from":"2027-01-02T23:45:00Z","timeZone":"UTC","limit":10},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[]}},
    {"id":"B01-sunday-displaced-into-monday","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-03T23:45:00Z","from":"2027-01-03T23:45:00Z","timeZone":"UTC","limit":10},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:15:00+00:00"],"values":[1],"late":[]}},
    {"id":"B01-no-hold-control","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:30:00+00:00"],"values":[1],"late":[]}},
  ];
  for (const fixture of cases) it(fixture.id + " preserves the authored executable meaning", () => {
    const native = fixture.native as CanonicalCourse;
    const projected = projectCanonicalCourse(native);
    const expected: { due?: string[]; values?: number[]; late?: string[];
      totalUnits?: number; supplyError?: string } = fixture.expected;
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const optionsBefore = structuredClone(options);
      if (expected.due) {
        expect(nextDueDoses(input, options)).toEqual(expected.due);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0]?.quantity?.value
        }))).toEqual(expected.due.map((time, index) => ({ time, value: expected.values![index] })));
      }
      if (expected.late)
        expect(nextDueDoses(input, { ...options, from: fixture.lateFrom })).toEqual(expected.late);
      if (expected.supplyError || expected.totalUnits !== undefined) {
        const total = () => calculateTotalUnits({ dosage: input, ...options,
          durationValue: fixture.supplyDays, durationUnit: FhirPeriodUnit.Day });
        if (expected.supplyError) expect(total).toThrow(expect.objectContaining({ code: expected.supplyError }));
        else expect(total()).toMatchObject({ totalUnits: expected.totalUnits,
          unit: native.stages[0].administrations[0].amounts?.[0]?.quantity?.unit });
      }
      expect(input).toStrictEqual(before);
      expect(options).toStrictEqual(optionsBefore);
    }
  });
});

describe("FULL626717 accepted completion and bounded due queries", () => {
  const cases = [
    {"id":"I05-explicit-approximate","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-upper","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"<="},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-exact","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d"},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-qualified-duration-range","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationMax":48,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00"],"values":[250],"late":[],"supplyError":"course-duration-unresolved"}},
    {"id":"I05-explicit-exact-course-duration-range","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d"},"occurrenceDuration":24,"occurrenceDurationMax":48,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-independent-hard-end","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z"]},"phaseEnd":{"anchor":"treatment-start","displacement":{"value":1,"unit":"d"}}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-count-one-control","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h","count":1},"explicitEvents":["2027-01-02T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-later-start-excluded","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-02T08:00:00Z","2027-01-03T08:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-02T08:00:00+00:00","2027-01-04T09:00:00+00:00"],"values":[250,500],"late":[],"totalUnits":750}},
    {"id":"I05-explicit-cutoff-start-excluded","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":250,"unit":"mL"}}],"schedule":{"recurrence":{"courseLength":{"value":1,"unit":"d","comparator":"~"},"occurrenceDuration":24,"occurrenceDurationUnit":"h"},"explicitEvents":["2027-01-03T00:00:00Z"]}}]},{"start":{"anchor":"previous-phase-next-day"},"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":500,"unit":"mL"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10},"supplyDays":7,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[],"totalUnits":0}},
    {"id":"I06-ordinary-first-only","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":1},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"due":["2027-01-12T08:00:00+00:00"],"values":[2]}},
    {"id":"I06-ordinary-later-required","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":2},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"dueError":"invalid-stage-order"}},
    {"id":"I06-ordinary-valid-later","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-25"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"count":1}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":2},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"due":["2027-01-12T08:00:00+00:00","2027-01-26T08:00:00+00:00"],"values":[2,2]}},
    {"id":"I06-shared-first-only","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":1},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"due":["2027-01-12T08:00:00+00:00"],"values":[2]}},
    {"id":"I06-shared-later-required","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":2},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"dueError":"invalid-stage-order"}},
    {"id":"I06-shared-valid-later","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-25"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"sharedCount":{"groupId":"finite-track-dose","count":1}}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":2},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"due":["2027-01-12T08:00:00+00:00","2027-01-26T08:00:00+00:00"],"values":[2,2]}},
    {"id":"I06-negative-lead-required","native":{"kind":"course","trackCycles":[{"members":[1],"interval":{"value":14,"unit":"d"},"count":2}],"stages":[{"administrations":[{"kind":"administration","sourceMember":0,"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"dayOfWeek":["mon"],"count":2,"calendarWindow":{"end":"2027-01-11"}}}}]},{"administrations":[{"kind":"administration","sourceMember":1,"amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"explicitEvents":["2027-01-18T08:00:00Z"],"recurrence":{"count":1}},"delayMinutes":-10080}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-12T00:00:00Z","timeZone":"UTC","limit":1},"supplyDays":10,"lateFrom":"2027-02-01T00:00:00Z","expected":{"dueError":"invalid-stage-order"}},
    {"id":"I07-unused","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorCount":0},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:30:00+00:00"],"values":[1],"late":[]}},
    {"id":"I07-used-one","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorCount":1},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[]}},
    {"id":"I07-all-used","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorCount":3},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[]}},
    {"id":"I07-no-exclusion-control","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}}}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorCount":1},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":[],"values":[],"late":[]}},
    {"id":"I07-early-actual-history","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorDoseTimes":["2027-01-04T00:20:00Z"]},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:30:00+00:00"],"values":[1],"late":[]}},
    {"id":"I07-explicit-zero-authoritative","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"delayMinutes":30,"schedule":{"recurrence":{"count":3}},"excludedWeekdays":["sun"]}]}]},"options":{"orderedAt":"2027-01-04T00:00:00Z","from":"2027-01-04T00:25:00Z","timeZone":"UTC","limit":1,"priorCount":0,"priorDoseTimes":["2027-01-04T00:20:00Z"]},"supplyDays":2,"lateFrom":"2027-01-06T00:00:00Z","expected":{"due":["2027-01-04T00:30:00+00:00"],"values":[1],"late":[]}},
  ];
  for (const fixture of cases) it(fixture.id + " preserves the independent clinical contract", () => {
    const native = fixture.native as CanonicalCourse;
    const projected = projectCanonicalCourse(native);
    const expected: { due?: string[]; values?: number[]; late?: string[]; dueError?: string;
      totalUnits?: number; supplyError?: string } = fixture.expected;
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const optionsBefore = structuredClone(options);
      if (expected.dueError) {
        expect(() => nextDueDoses(input, options)).toThrow(expect.objectContaining({ code: expected.dueError }));
        expect(() => nextDueDosesDetailed(input, options)).toThrow(expect.objectContaining({ code: expected.dueError }));
      } else if (expected.due) {
        expect(nextDueDoses(input, options)).toStrictEqual(expected.due);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0]?.quantity?.value
        }))).toStrictEqual(expected.due.map((time, index) => ({ time, value: expected.values![index] })));
      }
      if (expected.late)
        expect(nextDueDoses(input, { ...options, from: fixture.lateFrom })).toStrictEqual(expected.late);
      if (expected.supplyError || expected.totalUnits !== undefined) {
        const total = () => calculateTotalUnits({ dosage: input, ...options,
          durationValue: fixture.supplyDays, durationUnit: FhirPeriodUnit.Day });
        if (expected.supplyError) expect(total).toThrow(expect.objectContaining({ code: expected.supplyError }));
        else expect(total()).toMatchObject({ totalUnits: expected.totalUnits,
          unit: native.stages[0].administrations[0].amounts?.[0]?.quantity?.unit });
      }
      expect(input).toStrictEqual(before);
      expect(options).toStrictEqual(optionsBefore);
    }
  });
});

describe("FULL6271593562 known delayed first-point ownership", () => {
  const cases: any[] = [
    {
      "id": "I05 leaves an unanchored delayed count unlocated",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [],
      "values": [],
      "lateFrom": "2027-01-02T11:00:00Z",
      "scalar": true
    },
    {
      "id": "I05 retains the first point located by the order time",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "orderedAt": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T10:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T11:00:00Z"
    },
    {
      "id": "I05 retains the first point located by a calendar start",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3,
                    "calendarWindow": {
                      "start": "2027-01-02T10:00:00Z"
                    }
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T10:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T11:00:00Z"
    },
    {
      "id": "I05 does not promote an unanchored course fallback to an order time",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          },
          {
            "start": {
              "anchor": "previous-phase-next-day"
            },
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 2,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "count": 1,
                    "clocks": [
                      "08:00:00"
                    ]
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [],
      "values": [],
      "lateFrom": "2027-01-02T11:00:00Z"
    },
    {
      "id": "I05 retains the first point after a genuinely completed predecessor",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 2,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "explicitEvents": [
                    "2027-01-02T09:00:00Z"
                  ],
                  "recurrence": {
                    "count": 1
                  }
                }
              }
            ]
          },
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T08:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T09:00:00+00:00",
        "2027-01-02T09:30:00+00:00"
      ],
      "values": [
        2,
        1
      ],
      "lateFrom": "2027-01-02T11:00:00Z"
    },
    {
      "id": "I05 does not locate a treatment-relative stage from the query alone",
      "native": {
        "kind": "course",
        "stages": [
          {
            "start": {
              "anchor": "treatment-start",
              "displacement": {
                "value": 1,
                "unit": "h"
              }
            },
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [],
      "values": [],
      "lateFrom": "2027-01-02T12:00:00Z"
    },
    {
      "id": "I05 preserves an ordered member's phaseOrigin before displacement",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                },
                "phaseOrigin": {
                  "value": 1,
                  "unit": "h"
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10,
        "orderedAt": "2027-01-02T10:00:00Z"
      },
      "due": [
        "2027-01-02T11:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T12:00:00Z"
    },
    {
      "id": "I05 preserves an ordered member's phaseStart before displacement",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                },
                "phaseStart": {
                  "anchor": "treatment-start",
                  "displacement": {
                    "value": 1,
                    "unit": "h"
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10,
        "orderedAt": "2027-01-02T10:00:00Z"
      },
      "due": [
        "2027-01-02T11:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T12:00:00Z"
    },
    {
      "id": "I05 keeps a sibling calendar origin local with dated member first",
      "expectedSource": { "stageIndex": 0, "administrationIndex": 0 },
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3,
                    "calendarWindow": {
                      "start": "2027-01-02T10:00:00Z"
                    }
                  }
                }
              },
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T10:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T11:00:00Z"
    },
    {
      "id": "I05 keeps a sibling calendar origin local with undated member first",
      "expectedSource": { "stageIndex": 0, "administrationIndex": 1 },
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3
                  }
                }
              },
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "delayMinutes": 30,
                "schedule": {
                  "recurrence": {
                    "count": 3,
                    "calendarWindow": {
                      "start": "2027-01-02T10:00:00Z"
                    }
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "from": "2027-01-02T10:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T10:30:00+00:00"
      ],
      "values": [
        1
      ],
      "lateFrom": "2027-01-02T11:00:00Z"
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const native = fixture.native as CanonicalCourse, original = structuredClone(native);
    const projected = projectCanonicalCourse(native);
    type Administration = CanonicalCourse["stages"][number]["administrations"][number];
    const inputs: (CanonicalCourse | Administration | typeof projected.fhir | typeof projected.fhirNext)[] = [
      structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)
    ];
    if (fixture.scalar) inputs.push(structuredClone(native.stages[0].administrations[0]));
    for (const input of inputs) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toStrictEqual(fixture.due);
      const detailed = nextDueDosesDetailed(input, options);
      expect(detailed.map(dose => ({
        time: dose.time, value: dose.administration.amounts![0].quantity?.value
      }))).toStrictEqual(fixture.due.map((time: string, index: number) => ({
        time, value: fixture.values[index]
      })));
      if (fixture.expectedSource) expect(detailed.map(dose => ({
        stageIndex: dose.source?.stageIndex, administrationIndex: dose.source?.administrationIndex
      }))).toStrictEqual([fixture.expectedSource]);
      expect(nextDueDoses(input, { ...options, from: fixture.lateFrom })).toStrictEqual([]);
      expect(nextDueDosesDetailed(input, { ...options, from: fixture.lateFrom })).toStrictEqual([]);
      const administrations = "kind" in input && input.kind === "administration"
        ? [input] : importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const delayed = administrations.find(member => member.delayMinutes === 30)!;
      expect(delayed).toBeDefined();
      expect(delayed.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(delayed.schedule?.recurrence?.count).toBe(3);
      expect(delayed.schedule?.recurrence?.frequency).toBeUndefined();
      expect(delayed.schedule?.recurrence?.clocks).toBeUndefined();
      expect(input).toStrictEqual(before); expect(options).toStrictEqual(optionsBefore);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6271593562 admitted explicit infusion completion", () => {
  const cases: any[] = [
    {
      "id": "I06 uses only the infusion admitted under its rolling cap",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "sourceMember": 0,
                "amounts": [
                  {
                    "quantity": {
                      "value": 250,
                      "unit": "mL"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "courseLength": {
                      "value": 1,
                      "unit": "d",
                      "comparator": "~"
                    },
                    "occurrenceDuration": 12,
                    "occurrenceDurationUnit": "h"
                  },
                  "explicitEvents": [
                    "2027-01-02T08:00:00Z",
                    "2027-01-02T20:00:00Z"
                  ]
                },
                "limits": [
                  {
                    "scope": "period",
                    "amount": {
                      "value": 250,
                      "unit": "mL"
                    },
                    "period": {
                      "value": 24,
                      "unit": "h"
                    }
                  }
                ]
              }
            ]
          },
          {
            "start": {
              "anchor": "previous-phase-next-day"
            },
            "administrations": [
              {
                "kind": "administration",
                "sourceMember": 1,
                "amounts": [
                  {
                    "quantity": {
                      "value": 500,
                      "unit": "mL"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "09:00:00"
                    ],
                    "count": 1
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "orderedAt": "2027-01-02T00:00:00Z",
        "from": "2027-01-02T00:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-03T09:00:00+00:00"
      ],
      "values": [
        250,
        500
      ],
      "dayThreeUnits": 500,
      "wholeUnits": 750
    },
    {
      "id": "I06 retains the later accepted infusion when no rolling cap withholds it",
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "sourceMember": 0,
                "amounts": [
                  {
                    "quantity": {
                      "value": 250,
                      "unit": "mL"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "courseLength": {
                      "value": 1,
                      "unit": "d",
                      "comparator": "~"
                    },
                    "occurrenceDuration": 12,
                    "occurrenceDurationUnit": "h"
                  },
                  "explicitEvents": [
                    "2027-01-02T08:00:00Z",
                    "2027-01-02T20:00:00Z"
                  ]
                }
              }
            ]
          },
          {
            "start": {
              "anchor": "previous-phase-next-day"
            },
            "administrations": [
              {
                "kind": "administration",
                "sourceMember": 1,
                "amounts": [
                  {
                    "quantity": {
                      "value": 500,
                      "unit": "mL"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "09:00:00"
                    ],
                    "count": 1
                  }
                }
              }
            ]
          }
        ]
      },
      "options": {
        "orderedAt": "2027-01-02T00:00:00Z",
        "from": "2027-01-02T00:00:00Z",
        "timeZone": "UTC",
        "limit": 10
      },
      "due": [
        "2027-01-02T08:00:00+00:00",
        "2027-01-02T20:00:00+00:00",
        "2027-01-04T09:00:00+00:00"
      ],
      "values": [
        250,
        250,
        500
      ],
      "dayThreeUnits": 0,
      "wholeUnits": 1000
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const native = fixture.native as CanonicalCourse, original = structuredClone(native);
    const projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toStrictEqual(fixture.due);
      expect(nextDueDosesDetailed(input, options).map(dose => ({
        time: dose.time, value: dose.administration.amounts![0].quantity?.value
      }))).toStrictEqual(fixture.due.map((time: string, index: number) => ({
        time, value: fixture.values[index]
      })));
      expect(calculateTotalUnits({
        dosage: input, ...options, from: "2027-01-03T00:00:00Z",
        durationValue: 1, durationUnit: FhirPeriodUnit.Day
      })).toMatchObject({
        totalUnits: fixture.dayThreeUnits,
        ...(fixture.dayThreeUnits > 0 ? { unit: "mL" } : {})
      });
      expect(calculateTotalUnits({
        dosage: input, ...options, durationValue: 7, durationUnit: FhirPeriodUnit.Day
      })).toMatchObject({ totalUnits: fixture.wholeUnits, unit: "mL" });
      const first = importCanonicalCourse(input).stages[0].administrations[0];
      expect(first.amounts![0].quantity).toMatchObject({ value: 250, unit: "mL" });
      expect(first.schedule?.recurrence?.courseLength).toMatchObject({ value: 1, comparator: "~" });
      expect(first.schedule?.recurrence?.occurrenceDuration).toBe(12);
      expect(first.schedule?.explicitEvents).toEqual([
        "2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"
      ]);
      expect(input).toStrictEqual(before); expect(options).toStrictEqual(optionsBefore);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6271593562 count eligibility and prelude ownership", () => {
  const cases = [
    {
      id: "I07 recomputes a moved anonymous Monday allowance",
      sourceMember: undefined,
      expectedSecond: "2027-01-26T08:00:00+00:00"
    },
    {
      id: "I07 retains the original named source allowance across a stage cut",
      sourceMember: 0,
      expectedSecond: "2027-01-18T08:00:00+00:00"
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const native: CanonicalCourse = {
      kind: "course",
      trackCycles: [{ members: [1], interval: { value: 14, unit: "d" }, count: 2 }],
      stages: [
        {
          start: { anchor: "treatment-start", displacement: { value: 0, unit: FhirPeriodUnit.Day } },
          administrations: [{
            kind: "administration",
            ...(fixture.sourceMember === undefined ? {} : { sourceMember: fixture.sourceMember }),
            amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: { recurrence: {
              frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
              clocks: ["08:00:00"], dayOfWeek: [FhirDayOfWeek.Monday], count: 2,
              calendarWindow: { start: "2027-01-04T00:00:00Z" }
            } }
          }]
        },
        {
          start: { anchor: "previous-phase-next-day" },
          administrations: [{
            kind: "administration", sourceMember: 1,
            amounts: [{ quantity: { value: 2, unit: "tab" } }],
            schedule: { recurrence: {
              frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
              clocks: ["08:00:00"], count: 1
            } }
          }]
        }
      ]
    };
    const options = {
      orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
      timeZone: "UTC", limit: 10
    };
    // Jan 4/11 are the original Mondays. With no persistent source identity,
    // the shifted Jan 18 floor admits Jan 18/25; NEXT therefore opens Jan 26.
    // A named original allowance remains spent across the unrelated stage cut.
    const expected = [
      "2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00",
      "2027-01-12T08:00:00+00:00", fixture.expectedSecond
    ];
    const original = structuredClone(native), projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toStrictEqual(expected);
      expect(nextDueDosesDetailed(input, options).map(dose => ({
        time: dose.time, value: dose.administration.amounts![0].quantity?.value
      }))).toStrictEqual(expected.map((time, index) => ({ time, value: index < 2 ? 1 : 2 })));
      expect(nextDueDoses(input, { ...options, from: "2027-02-01T00:00:00Z" })).toStrictEqual([]);
      expect(calculateTotalUnits({
        dosage: input, ...options, durationValue: 35, durationUnit: FhirPeriodUnit.Day
      })).toMatchObject({ totalUnits: 6, unit: "tab" });
      const retained = importCanonicalCourse(input).stages[0].administrations[0];
      expect(retained.schedule?.recurrence).toMatchObject({
        count: 2, clocks: ["08:00:00"], dayOfWeek: [FhirDayOfWeek.Monday],
        calendarWindow: { start: "2027-01-04T00:00:00Z" }
      });
      expect(retained.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(input).toStrictEqual(before); expect(options).toStrictEqual(optionsBefore);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6274849664 admitted dated infusions", () => {
  const cases = [
    {
      id: "I03 repeated scalar completion uses the last admitted infusion",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                sourceMember: 0,
                amounts: [{ quantity: { value: 250, unit: "mL" } }],
                schedule: {
                  recurrence: {
                    courseLength: { value: 1, unit: "d", comparator: "~" },
                    occurrenceDuration: 12,
                    occurrenceDurationUnit: "h"
                  },
                  explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
                },
                limits: [{ scope: "period", amount: { value: 250, unit: "mL" }, period: { value: 24, unit: "h" } }]
              }
            ]
          },
          {
            start: { anchor: "previous-phase-next-day" },
            administrations: [
              {
                kind: "administration",
                sourceMember: 1,
                amounts: [{ quantity: { value: 500, unit: "mL" } }],
                schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["09:00:00"], count: 1 } }
              }
            ]
          }
        ],
        cycleInterval: { value: 7, unit: "d" },
        cycleCount: 2
      } as CanonicalCourse,
      due: ["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],
      detailed: [{"time":"2027-01-02T08:00:00+00:00","value":250},{"time":"2027-01-03T09:00:00+00:00","value":500}],
      duration: 12, countMax: undefined, rolling: true,
      totals: [500,750,750]
    },
    {
      id: "I03 repeated uncapped control retains the later infusion",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                sourceMember: 0,
                amounts: [{ quantity: { value: 250, unit: "mL" } }],
                schedule: {
                  recurrence: {
                    courseLength: { value: 1, unit: "d", comparator: "~" },
                    occurrenceDuration: 12,
                    occurrenceDurationUnit: "h"
                  },
                  explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
                }
              }
            ]
          },
          {
            start: { anchor: "previous-phase-next-day" },
            administrations: [
              {
                kind: "administration",
                sourceMember: 1,
                amounts: [{ quantity: { value: 500, unit: "mL" } }],
                schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["09:00:00"], count: 1 } }
              }
            ]
          }
        ],
        cycleInterval: { value: 7, unit: "d" },
        cycleCount: 2
      } as CanonicalCourse,
      due: ["2027-01-02T08:00:00+00:00","2027-01-02T20:00:00+00:00","2027-01-04T09:00:00+00:00"],
      detailed: [{"time":"2027-01-02T08:00:00+00:00","value":250},{"time":"2027-01-02T20:00:00+00:00","value":250},{"time":"2027-01-04T09:00:00+00:00","value":500}],
      duration: 12, countMax: undefined, rolling: false,
      totals: [0,500,1000]
    },
    {
      id: "I03 short infusion opens its same-day dependent before an independent noon dose",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                sourceMember: 0,
                amounts: [{ quantity: { value: 250, unit: "mL" } }],
                schedule: {
                  recurrence: {
                    courseLength: { value: 1, unit: "d", comparator: "~" },
                    occurrenceDuration: 1,
                    occurrenceDurationUnit: "h"
                  },
                  explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
                },
                limits: [{ scope: "period", amount: { value: 250, unit: "mL" }, period: { value: 24, unit: "h" } }]
              },
              {
                kind: "administration",
                sourceMember: 1,
                amounts: [{ quantity: { value: 500, unit: "mL" } }],
                schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["10:00:00"], count: 1 } },
                phasePredecessors: [0]
              },
              {
                kind: "administration",
                sourceMember: 2,
                amounts: [{ quantity: { value: 100, unit: "mL" } }],
                schedule: { explicitEvents: ["2027-01-02T12:00:00Z"] }
              }
            ]
          }
        ],
        cycleInterval: { value: 7, unit: "d" },
        cycleCount: 2
      } as CanonicalCourse,
      due: ["2027-01-02T08:00:00+00:00","2027-01-02T10:00:00+00:00","2027-01-02T12:00:00+00:00"],
      detailed: [{"time":"2027-01-02T08:00:00+00:00","value":250},{"time":"2027-01-02T10:00:00+00:00","value":500},{"time":"2027-01-02T12:00:00+00:00","value":100}],
      duration: 1, countMax: undefined, rolling: true,
      totals: [0,850,850]
    },
    {
      id: "I05 local explicit completion honors countMax one",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                sourceMember: 0,
                amounts: [{ quantity: { value: 250, unit: "mL" } }],
                schedule: {
                  recurrence: {
                    courseLength: { value: 1, unit: "d", comparator: "~" },
                    occurrenceDuration: 12,
                    occurrenceDurationUnit: "h",
                    countMax: 1
                  },
                  explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
                }
              }
            ]
          },
          {
            start: { anchor: "previous-phase-next-day" },
            administrations: [
              {
                kind: "administration",
                sourceMember: 1,
                amounts: [{ quantity: { value: 500, unit: "mL" } }],
                schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["09:00:00"], count: 1 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      due: ["2027-01-02T08:00:00+00:00","2027-01-03T09:00:00+00:00"],
      detailed: [{"time":"2027-01-02T08:00:00+00:00","value":250},{"time":"2027-01-03T09:00:00+00:00","value":500}],
      duration: 12, countMax: 1, rolling: false,
      totals: [500,750,750]
    },
    {
      id: "I05 local explicit control retains both allowed infusions",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                sourceMember: 0,
                amounts: [{ quantity: { value: 250, unit: "mL" } }],
                schedule: {
                  recurrence: {
                    courseLength: { value: 1, unit: "d", comparator: "~" },
                    occurrenceDuration: 12,
                    occurrenceDurationUnit: "h",
                    countMax: 2
                  },
                  explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
                }
              }
            ]
          },
          {
            start: { anchor: "previous-phase-next-day" },
            administrations: [
              {
                kind: "administration",
                sourceMember: 1,
                amounts: [{ quantity: { value: 500, unit: "mL" } }],
                schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["09:00:00"], count: 1 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      due: ["2027-01-02T08:00:00+00:00","2027-01-02T20:00:00+00:00","2027-01-04T09:00:00+00:00"],
      detailed: [{"time":"2027-01-02T08:00:00+00:00","value":250},{"time":"2027-01-02T20:00:00+00:00","value":250},{"time":"2027-01-04T09:00:00+00:00","value":500}],
      duration: 12, countMax: 2, rolling: false,
      totals: [0,500,1000]
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const { native } = fixture, original = structuredClone(native);
    const projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      const options = {"orderedAt":"2027-01-02T00:00:00Z","from":"2027-01-02T00:00:00Z","timeZone":"UTC","limit":10};
      const optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toStrictEqual(fixture.due);
      expect(nextDueDosesDetailed(input, options).map(dose => ({
        time: dose.time, value: dose.administration.amounts![0].quantity?.value
      }))).toStrictEqual(fixture.detailed);
      for (const [index, durationValue] of [1, 2, 7].entries()) {
        const request = { dosage: input, ...options, durationValue, durationUnit: FhirPeriodUnit.Day,
          from: index === 0 ? "2027-01-03T00:00:00Z" : options.from };
        const savedRequest = structuredClone(request);
        const total = calculateTotalUnits(request);
        expect(total.totalUnits).toBe(fixture.totals[index]);
        if (fixture.totals[index]) expect(total.unit).toBe("mL");
        expect(request).toStrictEqual(savedRequest);
      }
      const course = importCanonicalCourse(input), first = course.stages[0].administrations[0];
      expect(first.amounts![0].quantity).toMatchObject({ value: 250, unit: "mL" });
      expect(first.schedule?.recurrence?.courseLength).toMatchObject({ value: 1, comparator: "~" });
      expect(first.schedule?.recurrence?.occurrenceDuration).toBe(fixture.duration);
      expect(first.schedule?.recurrence?.countMax).toBe(fixture.countMax);
      expect(first.schedule?.explicitEvents).toStrictEqual(["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]);
      if (fixture.rolling) expect(first.limits).toContainEqual(expect.objectContaining({
        scope: "period", amount: expect.objectContaining({ value: 250, unit: "mL" }),
        period: expect.objectContaining({ value: 24 })
      }));
      if (native.cycleInterval) {
        expect(course.cycleInterval?.value).toBe(7);
        expect(course.cycleCount).toBe(2);
      }
      if (native.stages.length === 1) {
        const [, dependent, independent] = course.stages[0].administrations;
        expect(dependent.phasePredecessors).toEqual([0]);
        expect(dependent.amounts![0].quantity).toMatchObject({ value: 500, unit: "mL" });
        expect(independent.amounts![0].quantity).toMatchObject({ value: 100, unit: "mL" });
        expect(independent.schedule?.explicitEvents).toEqual(["2027-01-02T12:00:00Z"]);
      }
      expect(options).toStrictEqual(optionsBefore);
      expect(input).toStrictEqual(before);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6274849664 repeated delayed counts", () => {
  const cases = [
    {
      id: "I04 repeated delayed count does not acquire a query-derived opening",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                delayMinutes: 30,
                schedule: { recurrence: { count: 3 } }
              }
            ]
          }
        ],
        cycleInterval: { value: 7, unit: "d" },
        cycleCount: 2
      } as CanonicalCourse,
      queries: [
        { options: {"from":"2027-01-02T08:00:00Z","timeZone":"UTC","limit":10}, due: [], details: [] },
        { options: {"from":"2027-01-02T09:00:00Z","timeZone":"UTC","limit":10}, due: [], details: [] }
      ]
    },
    {
      id: "I04 repeated delayed count preserves its authored opening",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                delayMinutes: 30,
                schedule: { recurrence: { count: 3 } }
              }
            ]
          }
        ],
        cycleInterval: { value: 7, unit: "d" },
        cycleCount: 2
      } as CanonicalCourse,
      queries: [
        { options: {"from":"2027-01-02T08:00:00Z","orderedAt":"2027-01-02T08:00:00Z","timeZone":"UTC","limit":10}, due: ["2027-01-02T08:30:00+00:00","2027-01-09T08:30:00+00:00"], details: [{"time":"2027-01-02T08:30:00+00:00","value":1},{"time":"2027-01-09T08:30:00+00:00","value":1}] },
        { options: {"from":"2027-01-02T09:00:00Z","orderedAt":"2027-01-02T08:00:00Z","timeZone":"UTC","limit":10}, due: ["2027-01-09T08:30:00+00:00"], details: [{"time":"2027-01-09T08:30:00+00:00","value":1}] }
      ]
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const { native } = fixture, original = structuredClone(native);
    const projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.delayMinutes).toBe(30);
      expect(member.schedule?.recurrence?.count).toBe(3);
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.schedule?.recurrence?.calendarWindow).toBeUndefined();
      expect(course.cycleInterval?.value).toBe(7);
      expect(course.cycleCount).toBe(2);
      for (const { options, due, details } of fixture.queries) {
        const saved = structuredClone(options);
        expect(nextDueDoses(input, options)).toStrictEqual(due);
        expect(nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts![0].quantity?.value
        }))).toStrictEqual(details);
        expect(options).toStrictEqual(saved);
      }
      expect(input).toStrictEqual(before);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6274849664 possible explicit dates at offset boundaries", () => {
  const cases = [
    {
      id: "B06 disjoint configured-clock year does not imply a dose",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                schedule: { explicitEvents: ["2026"], recurrence: { anchors: ["PCM"], offsetMin: 30, offsetMax: 60 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      options: {"from":"2027-01-02T00:00:00Z","orderedAt":"2026-01-01T00:00:00Z","timeZone":"UTC","eventClock":{"CM":"08:00"},"limit":3},
      event: "2026", anchor: "PCM",
      durationUnit: FhirPeriodUnit.Day, unresolved: false
    },
    {
      id: "B06 overlapping configured-clock year retains uncertainty",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                schedule: { explicitEvents: ["2026"], recurrence: { anchors: ["PCM"], offsetMin: 30, offsetMax: 60 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      options: {"from":"2026-06-01T00:00:00Z","orderedAt":"2026-01-01T00:00:00Z","timeZone":"UTC","eventClock":{"CM":"08:00"},"limit":3},
      event: "2026", anchor: "PCM",
      durationUnit: FhirPeriodUnit.Day, unresolved: true
    },
    {
      id: "B06 positive meal offset can overlap the next year",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                schedule: { explicitEvents: ["2026"], recurrence: { anchors: ["PCM"], offsetMin: 30, offsetMax: 60 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      options: {"from":"2027-01-01T00:00:00Z","orderedAt":"2026-01-01T00:00:00Z","timeZone":"UTC","eventClock":{"CM":"23:30"},"limit":3},
      event: "2026", anchor: "PCM",
      durationUnit: FhirPeriodUnit.Hour, unresolved: true
    },
    {
      id: "B06 negative meal offset can overlap the preceding year",
      native: {
        kind: "course",
        stages: [
          {
            administrations: [
              {
                kind: "administration",
                amounts: [{ quantity: { value: 1, unit: "tab" } }],
                schedule: { explicitEvents: ["2027"], recurrence: { anchors: ["ACM"], offsetMin: 30, offsetMax: 60 } }
              }
            ]
          }
        ]
      } as CanonicalCourse,
      options: {"from":"2026-12-31T23:30:00Z","orderedAt":"2026-01-01T00:00:00Z","timeZone":"UTC","eventClock":{"CM":"00:30"},"limit":3},
      event: "2027", anchor: "ACM",
      durationUnit: FhirPeriodUnit.Hour, unresolved: true
    }
  ];
  for (const fixture of cases) it(fixture.id, () => {
    const { native, options } = fixture;
    const original = structuredClone(native), originalOptions = structuredClone(options);
    const projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.explicitEvents).toEqual([fixture.event]);
      expect(member.schedule?.recurrence).toMatchObject({
        anchors: [fixture.anchor], offsetMin: 30, offsetMax: 60
      });
      const request = { dosage: input, ...options, durationValue: 1, durationUnit: fixture.durationUnit };
      const savedRequest = structuredClone(request);
      if (fixture.unresolved) {
        const unresolved = expect.objectContaining({ code: "timing-required" });
        expect(() => nextDueDoses(input, options)).toThrowError(unresolved);
        expect(() => nextDueDosesDetailed(input, options)).toThrowError(unresolved);
        expect(() => calculateTotalUnits(request)).toThrowError(unresolved);
      } else {
        expect(nextDueDoses(input, options)).toStrictEqual([]);
        expect(nextDueDosesDetailed(input, options)).toStrictEqual([]);
        expect(calculateTotalUnits(request).totalUnits).toBe(0);
      }
      expect(request).toStrictEqual(savedRequest);
      expect(options).toStrictEqual(originalOptions);
      expect(input).toStrictEqual(before);
    }
    expect(native).toStrictEqual(original);
  });
});

describe("FULL6277018727 independent timing and supply boundaries", () => {
  const cases = [
    {"key":"I06","id":"I06 admits the dated successor while retaining the approximate first window","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"}}}}]},{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"explicitEvents":["2027-01-04T09:00:00Z"]}}]}]}},
    {"key":"I07","id":"I07 offers the delayed first point under a rolling cap only at a clinical cycle opening","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"count":3}},"delayMinutes":30,"limits":[{"scope":"period","amount":{"value":1,"unit":"tab"},"period":{"value":24,"unit":"h"}}]}]}],"cycleInterval":{"value":7,"unit":"d"},"cycleCount":2}},
    {"key":"I08","id":"I08 reports unresolved successor supply after the earlier clipped window","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00:00"],"courseLength":{"value":1,"unit":"d","comparator":"~"},"count":2}}}]},{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":2,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["09:00:00"],"count":1}}}],"start":{"anchor":"previous-phase-next-day"}}]}},
    {"key":"B01","id":"B01 keeps both offset edges when bounding the source days of a partial year","native":{"kind":"course","stages":[{"administrations":[{"kind":"administration","amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"explicitEvents":["2027"],"recurrence":{"anchors":["PCM"],"offsetMin":30,"offsetMax":60}}}]}]}}
  ];
  const early = { from: "2027-01-02T00:00:00Z", orderedAt: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 10 };
  for (const fixture of cases) it(fixture.id, () => {
    const native = fixture.native as CanonicalCourse, original = structuredClone(native);
    const projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(native), fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = structuredClone(input);
      const course = importCanonicalCourse(input), first = course.stages[0].administrations[0];
      expect(first.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const due = (options: { from: string; orderedAt?: string; timeZone: string; limit: number },
                   points: [string, number][]) => {
        const before = structuredClone(options);
        expect(nextDueDoses(input, options)).toStrictEqual(points.map(([time]) => time));
        expect(nextDueDosesDetailed(input, options).map(item => ({
          time: item.time, value: item.administration.amounts![0].quantity?.value,
          unit: item.administration.amounts![0].quantity?.unit
        }))).toStrictEqual(points.map(([time, value]) => ({ time, value, unit: "tab" })));
        expect(options).toStrictEqual(before);
      };
      if (fixture.key === "I07") {
        const orderedAt = "2027-01-02T08:00:00Z";
        const options = { ...early, from: orderedAt, orderedAt };
        const one: [string, number] = ["2027-01-02T08:30:00+00:00", 1];
        const two: [string, number] = ["2027-01-09T08:30:00+00:00", 1];
        expect(first.schedule?.recurrence?.count).toBe(3);
        expect(first.schedule?.recurrence?.frequency).toBeUndefined();
        expect(first.schedule?.recurrence?.clocks).toBeUndefined();
        expect(first.delayMinutes).toBe(30);
        expect(course.cycleInterval?.value).toBe(7);
        expect(course.cycleCount).toBe(2);
        expect(first.limits).toContainEqual(expect.objectContaining({
          scope: "period", amount: expect.objectContaining({ value: 1, unit: "tab" }),
          period: expect.objectContaining({ value: 24 })
        }));
        due({ ...options, limit: 1 }, [one]);
        due(options, [one, two]);
        due({ ...options, from: "2027-01-02T09:00:00Z" }, [two]);
        due({ from: orderedAt, timeZone: "UTC", limit: 10 }, []);
      } else if (fixture.key === "B01") {
        expect(first.schedule?.explicitEvents).toEqual(["2027"]);
        expect(first.schedule?.recurrence).toMatchObject({ anchors: ["PCM"], offsetMin: 30, offsetMax: 60 });
        for (const [clock, possible] of [
          ["08:00", false], ["08:15", false], ["08:45", true], ["09:00", true], ["09:01", false]
        ] as const) {
          const request = { dosage: input, from: "2027-01-01T" + clock + ":00Z",
            orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", eventClock: { CM: "08:00" },
            durationValue: 15, durationUnit: FhirPeriodUnit.Minute };
          const before = structuredClone(request);
          if (possible) expect(() => calculateTotalUnits(request))
            .toThrowError(expect.objectContaining({ code: "timing-required" }));
          else expect(calculateTotalUnits(request).totalUnits).toBe(0);
          expect(request).toStrictEqual(before);
        }
      } else {
        expect(first.schedule?.recurrence?.courseLength).toMatchObject({ value: 1, comparator: "~" });
        const second = course.stages[1].administrations[0];
        expect(second.amounts![0].quantity).toMatchObject({ value: 2, unit: "tab" });
        const initial: [string, number] = ["2027-01-02T08:00:00+00:00", 1];
        const supply = (from: string, durationValue: number) => calculateTotalUnits({
          dosage: input, ...early, from, durationValue, durationUnit: FhirPeriodUnit.Day
        });
        if (fixture.key === "I06") {
          expect(second.schedule?.explicitEvents).toEqual(["2027-01-04T09:00:00Z"]);
          const later: [string, number] = ["2027-01-04T09:00:00+00:00", 2];
          due(early, [initial, later]);
          due({ ...early, from: "2027-01-04T00:00:00Z" }, [later]);
          expect(supply(early.from, 3)).toMatchObject({ totalUnits: 3, unit: "tab" });
          expect(supply("2027-01-04T00:00:00Z", 1)).toMatchObject({ totalUnits: 2, unit: "tab" });
        } else {
          expect(first.schedule?.recurrence?.count).toBe(2);
          expect(first.schedule?.recurrence?.sharedCount).toBeUndefined();
          expect(course.stages[1].start?.anchor).toBe("previous-phase-next-day");
          due(early, [initial]);
          due({ ...early, from: "2027-01-03T00:00:00Z" }, []);
          const total = supply(early.from, 2);
          expect(total).toMatchObject({ totalUnits: 1, unit: "tab" });
          expect(total.explanation).toContain("Later stages were not counted");
          expect(() => supply("2027-01-03T00:00:00Z", 1))
            .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
          expect(calculateTotalUnits({ dosage: input, ...early, durationValue: 1, durationUnit: FhirPeriodUnit.Hour })
            .totalUnits).toBe(0);
        }
      }
      expect(input).toStrictEqual(saved);
    }
    expect(native).toStrictEqual(original);
  });
});

import { getMedicationLexerLocalePack as q627886Pack, registerMedicationLexerLocalePack as q627886Register,
  withPrimitiveTranslation as q627886Translation } from "../src/index";

describe("FULL6278860982 selected clinical wording and provider boundaries", () => {
  const day = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const left = { system: "http://snomed.info/sct", code: "1290031003", display: "Structure of left eye proper" };
  const regional = (base: string, general: string, tag: string, specific?: string) => {
    const labels = q627886Translation(undefined, base, general);
    return specific ? q627886Translation(labels, tag, specific) : labels;
  };
  // A single authored dosage, expressed independently on each supported wire shape.
  const forms = (row: FhirDosage) => {
    const { site, ...fields } = row;
    const component = site ? { ...fields, site: { concept: site } } : fields;
    return [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [component] }] })];
  };
  const once = (text: string, phrase: string) =>
    expect(text.toLowerCase().split(phrase.toLowerCase())).toHaveLength(2);

  it("I01 keeps Thai hourly limits distinct from a total count and from the prescribed interval", () => {
    for (const [source, unit] of [
      ["ไม่เกิน 2 ครั้งต่อชั่วโมง", "h"], ["ไม่เกิน 2 ครั้ง ต่อ ชั่วโมง", "h"],
      ["ไม่เกิน 2 ครั้งต่อชั่วโมงละ", "h"], ["ไม่เกิน 2 ครั้งต่อวัน", "d"],
      ["ไม่เกิน 2 ครั้ง", undefined]
    ] as const) {
      const parsed = parseSig(source, { locale: "th" }), saved = structuredClone(parsed);
      for (const input of views(parsed)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        const repeat = member.schedule?.recurrence;
        expect(repeat?.occurrenceCap).toEqual(unit ? { max: 2, period: 1, periodUnit: unit } : undefined);
        expect(repeat?.countMax).toBe(unit ? undefined : 2);
        expect(repeat?.frequency).toBeUndefined();
        expect(member.amounts).toBeUndefined();
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(saved);
    }
    const parsed = parseSig("รับประทาน 1 เม็ด ทุก 20 นาที, ไม่เกิน 2 ครั้งต่อชั่วโมง", { locale: "th" });
    const from = "2027-01-01T08:00:00Z", window = { from, orderedAt: from, timeZone: "UTC", limit: 4 };
    for (const input of views(parsed)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 20, periodUnit: "min",
        occurrenceCap: { max: 2, period: 1, periodUnit: "h" } });
      expect(nextDueDoses(input, window)).toEqual(["08:00", "08:20", "09:00", "09:20"].map(
        clock => "2027-01-01T" + clock + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...window, durationValue: 2, durationUnit: FhirPeriodUnit.Hour }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(input).toStrictEqual(before);
    }
  });

  it("I02 keeps the clock head in the same source coordinates as its registered suffix", () => {
    const previous = q627886Pack("en")!;
    const observed: Array<{ source: string; start: number; end: number; slice: string }> = [];
    q627886Register({
      ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours-local"]],
      apply(tokens, source) {
        const saved = structuredClone(tokens), base = previous.apply(tokens, source);
        const result = base.map((token, index) => {
          const head = base[index - 1];
          if (token.lower !== "hours-local" || head?.kind !== "NUMBER" || head.value !== 20) return token;
          const slice = source.slice(head.sourceStart, head.sourceEnd);
          observed.push({ source, start: head.sourceStart, end: head.sourceEnd, slice });
          return slice === "20" ? { ...token, clockSuffixLength: 1 } : token;
        });
        expect(tokens).toStrictEqual(saved);
        return result;
      }
    });
    try {
      for (const [source, amount, clocks] of [
        ["Take 1 tablet at 08:00/20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1 tablet at 08:00/ 20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1 tablet at 08:00 / 20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1/2 tablet at 20 hours-local", 0.5, ["20:00:00"]]
      ] as const) {
        const first = observed.length, parsed = parseSig(source, { locale: "en" });
        const calls = observed.slice(first);
        expect(calls).toContainEqual({ source, start: source.indexOf("20"), end: source.indexOf("20") + 2, slice: "20" });
        for (const call of calls) expect(call.slice).toBe("20");
        for (const input of views(parsed)) {
          const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
          expect(members).toHaveLength(1);
          expect(members[0].amounts?.[0].quantity).toMatchObject({ value: amount, unit: "tab" });
          expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
          const expected = [1, 2].flatMap(d => clocks.map(clock => "2027-01-0" + d + "T" + clock + "+00:00"));
          expect(nextDueDoses(input, { ...query, limit: expected.length })).toEqual(expected);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: 2 * amount * clocks.length, unit: "tab" });
          expect(input).toStrictEqual(before);
        }
      }
    } finally {
      q627886Register(previous);
    }
    expect(q627886Pack("en")!.apply).toBe(previous.apply);
    expect(q627886Pack("en")!.clockSuffixSequences).toStrictEqual(previous.clockSuffixSequences);
  });

  it("I07 retains the measured lead time once before the selected weekly clock", () => {
    for (const [label, phrase] of [
      ["08:00 every Monday", "15 minutes before 08:00 every Monday"],
      ["15 minutes before 08:00 every Monday", "15 minutes before 08:00 every Monday"],
      ["08:00 on Mondays", "15 minutes before 08:00 on Mondays"]
    ]) {
      const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "call", semanticClass: "counsel", display: "Call" },
        sourceText: "", span: { start: 0, end: 0 }, args: [
          { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic", i18n: { en: "the clinic" } },
          { role: AdviceArgumentRole.Time, text: label, normalized: "08:00", relation: AdviceRelation.Before,
            quantity: { value: 15, unit: "min" }, i18n: { en: label } }
        ]
      }] };
      const row = { extension: [buildInstructionGraphExtension(graph)!],
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: { ...day, timeOfDay: ["08:00:00"] } } };
      for (const input of forms(row)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        const action = member.syntax!.instructionGraph!.actions.find(item => item.predicate.lemma === "call")!;
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject({
          text: label, normalized: "08:00", relation: AdviceRelation.Before,
          quantity: { value: 15, unit: "min" }, i18n: { en: label }
        });
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        once(text, "call the clinic");
        once(text, phrase);
        once(text, "15 minutes");
        expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("I11 selects a Coding-owned site label without replacing whole left-eye wording", () => {
    const exact = "lower conjunctival sac of the left eye", whole = "left eye below the blue mark";
    const coding = { ...left, _display: regional("en", "left eye", "en-GB", exact) };
    for (const [site, expected] of [
      [{}, exact],
      [{ text: whole }, whole],
      [{ text: "left eye", _text: q627886Translation(undefined, "en", whole) }, whole]
    ] as const) {
      const row = { site: { ...site, coding: [coding] }, timing: { repeat: day },
        method: { text: "Instill" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] };
      for (const input of forms(row)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.target?.coding?.[0]).toMatchObject(left);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        expect(member.schedule?.recurrence).toMatchObject(day);
        for (const style of ["short", "long"] as const) {
          const rendered = formatSig(input, style, { locale: "en-GB", realizationMode: "normalized" });
          once(rendered, expected);
          once(rendered, "left eye");
          once(rendered, "1 drop");
          expect(rendered).not.toContain(expected === whole ? exact : whole);
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  const activityForms = (base: string, general: string, tag: string, specific?: string) => forms({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { extension: [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
      extension: [
        { url: "relation", valueCode: "before" },
        { url: "activity", valueCodeableConcept: { text: "the procedure", _text: regional(base, general, tag, specific) } },
        { url: "offset", valueQuantity: { value: 30, unit: "minutes", system: "http://unitsofmeasure.org", code: "min" } }
      ]
    }] } }
  });

  it("B04 keeps the same regional procedure and lead time in both English styles", () => {
    for (const label of ["the second dialysis session", undefined]) {
      for (const input of activityForms("en", "the procedure", "en-GB", label)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.activityTiming).toMatchObject([{ relation: "before", offset: 30 }]);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, { locale: "en-GB", realizationMode: "normalized" });
          once(text, "30 minutes before " + (label ?? "the procedure"));
          if (label) expect(text).not.toContain("the procedure");
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("O01 keeps the requested Thai procedure wording and lead time without separate advice", () => {
    for (const label of ["การตรวจตาซ้าย", undefined]) {
      for (const input of activityForms("th", "การตรวจ", "th-TH", label)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.activityTiming).toMatchObject([{ relation: "before", offset: 30 }]);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, { locale: "th-TH", realizationMode: "normalized" });
          once(text, "ก่อน" + (label ?? "การตรวจ") + " 30 นาที");
          once(text, "การตรวจ");
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("O02 selects complete Thai left-eye wording before the Coding display", () => {
    const exact = "ถุงเยื่อบุตาล่างของตาซ้าย";
    const options = { siteCodeSelections: { canonical: "left eye", resolution: {
      text: "left eye", coding: left, i18n: { th: "ตาซ้าย", "th-TH": exact }
    } } };
    const saved = structuredClone(options);
    const parsed = parseSig("Instill 1 drop into the left eye daily", options);
    const coding = { ...left, _display: regional("th", "ตาซ้าย", "th-TH", exact) };
    const row = { method: { text: "Instill" }, timing: { repeat: day },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] };
    for (const [inputs, expected] of [
      [views(parsed), exact],
      [forms({ ...row, site: { coding: [coding] } }), exact],
      [forms({ ...row, site: { text: "left eye", _text: q627886Translation(undefined, "th", "ตาซ้าย"), coding: [coding] } }), "ตาซ้าย"]
    ] as const) {
      for (const input of inputs) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.target?.coding?.[0].code).toBe(left.code);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, { locale: "th-TH", realizationMode: "normalized" });
          once(text, expected);
          once(text, "ตาซ้าย");
          if (expected !== exact) expect(text).not.toContain(exact);
        }
        expect(input).toStrictEqual(before);
      }
    }
    expect(options).toStrictEqual(saved);
  });
});

import { combineMultilingualDosages as q628Combine, getPrimitiveTranslation as q628Translation,
  evaluateMedicationCondition as q628Evaluate, EventTiming as Q628Event, type ParseOptions as Q628Options } from "../src/index";
import { resolveMedicationInstructionActionCandidates as q628Action } from "../src/instruction-action-terminology";

describe("FULL6280349120 timing relations and registered wording", () => {
  const day = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const system = "http://snomed.info/sct";
  const forms = (row: FhirDosage) => {
    const { site, ...fields } = row;
    const component = site ? { ...fields, site: { concept: site } } : fields;
    return [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [component] }] })];
  };
  const once = (text: string, phrase: string) =>
    expect(text.toLowerCase().split(phrase.toLowerCase())).toHaveLength(2);

  it("I01 keeps the Until endpoint separate from the dose named by At", () => {
    for (const until of [true, false]) {
      const warning = "If dizzy, do not take it " + (until ? "until" : "at") + " 8 PM";
      const source = "Take 1 tablet at 8 AM and 8 PM. " + warning;
      const parsed = parseSig(source);
      for (const input of views(parsed)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        const members = course.stages[0].administrations;
        expect(members.flatMap(member => member.schedule?.recurrence?.clocks ?? []).sort())
          .toEqual(["08:00:00", "20:00:00"]);
        for (const member of members) {
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          if (until || member.schedule?.recurrence?.clocks?.includes("08:00:00"))
            expect(member.predicate).toBeUndefined();
          else expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
        }
        const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        expect(actions.flatMap(action => action.args)).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Time, relation: until ? AdviceRelation.Until : AdviceRelation.On,
          normalized: "20:00:00", text: "8 PM"
        }));
        once(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }), warning);
        if (!until) for (const dizzy of [true, false]) {
          const options = { ...query, limit: 2, evaluateCondition: (condition: Parameters<typeof q628Evaluate>[0]) =>
            q628Evaluate(condition, { dizzy }) };
          expect(nextDueDoses(input, options)).toEqual(["2027-01-01T08:00:00+00:00",
            dizzy ? "2027-01-02T08:00:00+00:00" : "2027-01-01T20:00:00+00:00"]);
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("I02 keeps a governed three-week duration distinct from a bare measured lead", () => {
    for (const governed of [true, false]) {
      const phrase = (governed ? "for 3 weeks" : "15 minutes") + " before bedtime";
      const source = "Reinsert the ring " + phrase;
      for (const input of views(parseSig(source))) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        const action = member.syntax!.instructionGraph!.actions.find(item => item.predicate.lemma === "reinsert")!;
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Object)).toMatchObject({ text: "the ring" });
        const duration = action.args.filter(arg => arg.role === AdviceArgumentRole.Duration);
        const time = action.args.filter(arg => arg.role === AdviceArgumentRole.Time);
        expect(time).toHaveLength(1);
        expect(time[0]).toMatchObject({ relation: AdviceRelation.Before, conceptId: "bedtime" });
        expect(time[0].quantity).toEqual(governed ? undefined : { value: 15, unit: "min" });
        expect(duration).toHaveLength(governed ? 1 : 0);
        if (governed) expect(duration[0]).toMatchObject({
          relation: AdviceRelation.For, quantity: { value: 3, unit: "wk" },
          span: { start: source.indexOf("for 3"), end: source.indexOf(" before") }
        });
        expect(member.schedule).toBeUndefined();
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        once(text, phrase);
        once(text, governed ? "3 weeks" : "15 minutes");
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("keeps the measured bedtime lead separate from the following course duration", () => {
    const source = "Reinsert the ring 15 minutes before bedtime for 3 weeks";
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const args = member.syntax!.instructionGraph!.actions[0].args;
      expect(args).toHaveLength(3);
      expect(args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
      expect(args.find(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject({
        text: "15 minutes before bedtime", relation: AdviceRelation.Before,
        conceptId: "bedtime", quantity: { value: 15, unit: "min" }, span: { start: 18, end: 43 }
      });
      expect(args.find(arg => arg.role === AdviceArgumentRole.Duration)).toMatchObject({
        text: "for 3 weeks", relation: AdviceRelation.For, quantity: { value: 3, unit: "wk" },
        span: { start: 44, end: source.length }
      });
      expect(member.schedule).toBeUndefined();
      once(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }), source);
    }
  });

  it("keeps the whole count range on each meal without choosing a daily count", () => {
    for (const phrase of ["1 or 2 times per meal", "once or twice per meal", "1 or 2 times every meal"]) {
      for (const input of views(parseSig("Take 1 tablet " + phrase))) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.frequency).toBeUndefined();
        expect(member.schedule?.recurrence?.count).toBeUndefined();
        expect(member.additionalInstructions?.map(row => row.text)).toEqual([phrase]);
        once(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase(), phrase);
      }
    }
    for (const input of views(parseSig("Take 1 tablet 1 or 2 times per day")))
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ frequency: 1, frequencyMax: 2, period: 1, periodUnit: "d" });
  });

  it("I08 retains the measured Before offset once on a weekday-qualified meal", () => {
    const phrase = "15 minutes before breakfast every Monday";
    for (const label of ["breakfast every Monday", phrase]) {
      const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "call", semanticClass: "counsel", display: "Call" },
        sourceText: "", span: { start: 0, end: 0 }, args: [
          { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic", i18n: { en: "the clinic" } },
          { role: AdviceArgumentRole.Time, text: label, normalized: "CM", relation: AdviceRelation.Before,
            quantity: { value: 15, unit: "min" }, i18n: { en: label } }
        ]
      }] };
      for (const input of forms({ ...tablet, timing: { repeat: { ...day, timeOfDay: ["08:00:00"] } },
        extension: [buildInstructionGraphExtension(graph)!] })) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        const action = member.syntax!.instructionGraph!.actions.find(item => item.predicate.lemma === "call")!;
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject(graph.actions[0].args[1]);
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        once(text, "Call the clinic " + phrase);
        once(text, "15 minutes");
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("I09 separates an independent morning administration from the single evening clock", () => {
    for (const shared of [false, true]) {
      const clock = shared ? "08:00:00" : "18:00:00";
      const repeat = { ...day, frequency: shared ? 1 : 2, timeOfDay: [clock],
        ...(shared ? { when: [Q628Event.Morning] } : {}) };
      for (const input of forms({ ...tablet, timing: { repeat },
        additionalInstruction: [{ coding: [{ system, code: "73775008", display: "Morning" }] }] })) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence).toMatchObject({ frequency: repeat.frequency, clocks: [clock] });
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        if (shared) expect(en).toBe("Use 1 tablet once daily in the morning at 8:00 am.");
        else {
          once(en, "twice daily");
          once(en, "morning");
          once(en, "6:00 pm");
          expect(en).not.toMatch(/morning\s+at\s+6:00 pm/iu);
          expect(en).not.toContain("8:00 am");
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("B01 preserves the slash after a registered clock suffix and the next clock", () => {
    const previous = q627886Pack("en")!;
    const calls: string[] = [];
    q627886Register({
      ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours-local"]],
      apply(tokens, source) {
        const saved = structuredClone(tokens), base = previous.apply(tokens, source);
        const result = base.map((token, index) => {
          const head = base[index - 1];
          if (token.lower !== "hours-local" || head?.kind !== "NUMBER" || head.value !== 20) return token;
          const slice = source.slice(head.sourceStart, head.sourceEnd);
          calls.push(slice);
          return slice === "20" ? { ...token, clockSuffixLength: 1 } : token;
        });
        expect(tokens).toStrictEqual(saved);
        return result;
      }
    });
    try {
      for (const separator of ["/", " / "]) {
        const source = "Take 1 tablet at 08:00/20 hours-local" + separator + "22:00";
        const start = calls.length, parsed = parseSig(source, { locale: "en" });
        expect(calls.length).toBeGreaterThan(start);
        expect(calls.slice(start).every(slice => slice === "20")).toBe(true);
        const clocks = ["08:00:00", "20:00:00", "22:00:00"];
        for (const input of views(parsed)) {
          const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
          expect(members).toHaveLength(1);
          expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
          expect(nextDueDoses(input, { ...query, limit: 6 })).toEqual(
            [1, 2].flatMap(d => clocks.map(clock => "2027-01-0" + d + "T" + clock + "+00:00")));
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: 6, unit: "tab" });
          expect(input).toStrictEqual(before);
        }
      }
    } finally {
      q627886Register(previous);
    }
    expect(q627886Pack("en")!.apply).toBe(previous.apply);
  });

  it("B02 ranks the canonical action before a later sequence alias and preserves its valence", () => {
    type Action = NonNullable<Q628Options["instructionActionMap"]>[string];
    const canonical: Action = { code: "configured-intake", display: "Take", procedural: true, acceptsAmount: true,
      argumentParser: "amount-duration", coding: { system: "urn:test:action", code: "intake" } };
    const authored: Action = { code: "other-head", display: "Inspect", procedural: true,
      sequenceAliases: ["กิน"], coding: { system: "urn:test:action", code: "inspect" } };
    const candidates = ["take", "กิน"];
    for (const map of [{ authored, take: canonical }, { take: canonical, authored }]) {
      const options = { locale: "th", instructionActionMap: map }, before = structuredClone(options);
      expect(q628Action(candidates, map, true)).toMatchObject({
        surface: "take", definition: { code: "configured-intake", argumentParser: "amount-duration",
          acceptsAmount: true, coding: canonical.coding }
      });
      const action = qParseInstructionActions("แล้ว กิน 1 tablet", 0, options)
        .find(item => item.predicate.lemma === "configured-intake")!;
      expect(action.predicate.codings).toContainEqual(expect.objectContaining(canonical.coding!));
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
        .toMatchObject({ value: 1, unit: "tab" });
      expect(options).toStrictEqual(before);
    }
    const sequence = { ...authored, sequenceAliases: ["take"] };
    expect(q628Action(candidates, { take: canonical, sequence }, true)?.definition.code).toBe("other-head");
    expect(q628Action(candidates, { authored }, true)?.surface).toBe("กิน");
    expect(candidates).toEqual(["take", "กิน"]);
  });

  it("B03 recognizes English ampoules and ampules without changing supplied units", () => {
    for (const unit of ["ampoules", "ampules", "custom container"]) {
      const quantity = { value: 2, unit };
      for (const input of forms({ doseAndRate: [{ doseQuantity: quantity }] })) {
        const before = structuredClone(input);
        expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity)
          .toMatchObject(quantity);
        expect(qHasUntranslatedText(input, "en")).toBe(unit === "custom container");
        if (unit !== "custom container")
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Use 2 " + unit + ".");
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("B08 preserves the explicit Thai wound translation beside a stock Thai PRN label", () => {
    const indicated = (text: string, translation?: string): FhirDosage => ({
      ...tablet, asNeeded: true, asNeededFor: [{ text, coding: [{ system, code: "418363000", display: "Itching of skin" }],
        ...(translation ? { _text: q627886Translation(undefined, "th", translation) } : {}) }]
    });
    const label = "คันบริเวณแผล";
    const en = indicated("Wound itching", label), th = indicated("คันแผล");
    for (const [index, primary] of forms(en).entries()) {
      const pair = { en: primary, th: forms(th)[index] }, before = structuredClone(pair);
      const result = q628Combine(pair);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(JSON.stringify(result.conflicts));
      for (const reason of [result.fhir[0].asNeededFor, result.fhirNext.step![0].component[0].asNeededFor]) {
        expect(reason).toHaveLength(1);
        expect(reason![0]).toMatchObject({ text: "Wound itching", coding: [{ system, code: "418363000" }] });
        expect(q628Translation(reason![0]._text, "th")).toBe(label);
      }
      expect(pair).toStrictEqual(before);
    }
    expect(q628Combine({ en, th: indicated("คัน") }).ok).toBe(false);
    expect(q628Combine({ en, th: indicated("คันแผล", "คันบริเวณบาดแผล") })).toMatchObject({
      ok: false, conflicts: expect.arrayContaining([expect.objectContaining({ reason: "different-translation" })])
    });
  });
});

describe("FULL6280349120 qualifier and clock follow-up", () => {
  it("I09 keeps a single bedtime position together without conflating independent morning and evening doses", () => {
    for (const kind of ["bedtime", "morning", "independent"] as const) {
      const bedtime = kind === "bedtime", independent = kind === "independent";
      const clock = bedtime ? "22:00:00" : independent ? "18:00:00" : "08:00:00";
      const position = bedtime ? Q628Event["Before Sleep"] : Q628Event.Morning;
      const repeat = {
        frequency: independent ? 2 : 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: [clock],
        ...(independent ? {} : { when: [position] })
      };
      const row = {
        ...(bedtime ? { method: { text: "Take" } } : {}),
        timing: { repeat }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        additionalInstruction: [{ coding: [{
          system: "http://snomed.info/sct", code: bedtime ? "21029003" : "73775008",
          display: bedtime ? "At bedtime" : "Morning"
        }] }]
      };
      for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })]) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence).toMatchObject({ frequency: repeat.frequency, clocks: [clock] });
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        if (bedtime) {
          expect(en).toBe("Take 1 tablet once daily at bedtime at 10:00 pm.");
          expect(th).toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง ก่อนนอน เวลา 22:00.");
        } else if (independent) {
          expect(en).toBe("Use 1 tablet twice daily in the morning and at 6:00 pm.");
          expect(th).toBe("ใช้ครั้งละ 1 เม็ด วันละ 2 ครั้ง ตอนเช้า และ เวลา 18:00.");
        } else {
          expect(en).toBe("Use 1 tablet once daily in the morning at 8:00 am.");
          expect(th).toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง ตอนเช้า เวลา 08:00.");
        }
        expect(input).toStrictEqual(before);
      }
      // The independent preview above has only an instruction label. Author a
      // separate MORN event explicitly for the two-position execution control.
      const scheduled = independent ? { ...row, timing: { repeat: { ...repeat, when: [position] } } } : row;
      const times = independent ? ["07:00:00", "18:00:00"] : [bedtime ? "22:00:00" : "08:00:00"];
      const start = "2027-01-02T00:00:00Z";
      const query = { orderedAt: start, from: start, timeZone: "UTC", eventClock: { MORN: "07:00", HS: "21:00" }, limit: 4 };
      const expected = ["02", "03", "04", "05"].flatMap(day =>
        times.map(time => "2027-01-" + day + "T" + time + "+00:00")).slice(0, 4);
      for (const input of [importCanonicalCourse(fresh([scheduled])), fresh([scheduled]), fresh({ step: [{ component: [scheduled] }] })]) {
        const before = structuredClone({ input, query });
        expect(nextDueDoses(input, query)).toStrictEqual(expected);
        const due = nextDueDosesDetailed(input, query);
        expect(due.map(item => item.time)).toStrictEqual(expected);
        for (const [index, dose] of due.entries()) {
          expect(dose.administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          const anchor = { kind: "anchor", code: position }, explicit = { kind: "clock", clock };
          const origins = independent ? [index % 2 === 0 ? anchor : explicit] : [anchor, explicit];
          expect(dose.origins).toHaveLength(origins.length);
          expect(dose.origins).toEqual(expect.arrayContaining(origins));
        }
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 24, durationUnit: FhirPeriodUnit.Hour }))
          .toMatchObject({ totalUnits: times.length, unit: "tab", quantityKind: "scheduled" });
        expect({ input, query }).toStrictEqual(before);
      }
    }
  });
});

import * as q628220 from "../src/index";
import { cycleDayConstraintExtension as q628220Cycle } from "../src/fhir";

describe("FULL6282200340 selected clinical wording and eligible phase coverage", () => {
  type Wire = q628220.FhirR6DosageInstruction;
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { locale: "th", realizationMode: "normalized" } as const;
  const styles = ["long", "short"] as const;
  const translation = (lang: string, text: string) => ({
    extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: lang }, { url: "content", valueString: text }
    ] }]
  });
  const tablet = () => ({
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
  });
  const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
  const conditioned = (text: string, value: number | boolean): Wire => fresh({ step: [{ component: [{
    ...tablet(),
    condition: [{ code: { text: "Check both findings" }, text: "Check both findings", extension: [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
      extension: [{ url: "predicate", extension: [
        { url: "kind", valueCode: "all" },
        { url: "conditions", extension: [
          ...typeof value === "boolean" ? [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: "knee swelling" },
            { url: "expected", valueBoolean: value }
          ] : [
            { url: "kind", valueCode: "measurement" }, { url: "name", valueString: "SBP" },
            { url: "operation", valueCode: "lt" }, { url: "value", valueDecimal: value },
            { url: "unit", valueString: "mmHg" }
          ],
          { url: "text", valueString: text }
        ] },
        { url: "conditions", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
          { url: "text", valueString: "dizziness" }, { url: "expected", valueBoolean: true }
        ] }
      ] }]
    }] }]
  }] }] });

  it("requires agreement on the selected condition wording when the observation keys match", () => {
    const input = (text: string, i18n?: Record<string, string>) => fresh(projectCanonicalCourse({
      kind: "course", stages: [{ administrations: [{ kind: "administration",
        amounts: [{ quantity: { value: 1, unit: "tab" } }],
        predicate: { kind: "state", name: "knee swelling", text: "knee swelling", expected: true,
          wording: { role: AdviceArgumentRole.Condition, text, i18n } }
      }] }]
    }).fhirNext);
    const left = input("left knee swelling"), right = input("right knee swelling");
    const translated = input("left knee swelling", { th: "เข่าซ้ายบวม" });
    const thai = input("เข่าซ้ายบวม");
    for (const [a, b, ok] of [[left, right, false], [left, left, true], [translated, thai, true]] as const) {
      const before = structuredClone([a, b]);
      expect(q628220.combineMultilingualDosages({ en: a, th: b }).ok).toBe(ok);
      expect(q628220.combineMultilingualDosages({ th: b, en: a }).ok).toBe(ok);
      expect([a, b]).toStrictEqual(before);
    }
    expect(compareDosages(left, right).status).toBe("indeterminate");
  });

  it("retains waking hours supplied on Timing.code without a Coding", () => {
    const label = "Twice daily during waking hours";
    for (const text of [undefined, "BID"]) {
      const code = { text, _text: translation("en-GB", label) };
      const timing = { code, repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } };
      const wire: Wire = fresh({ step: [{ component: [{ ...tablet(), timing }] }] });
      const native = importCanonicalCourse(wire);
      for (const input of [wire, native, fresh(toFhirR5Dosages(wire))]) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        for (const style of styles) {
          const preview = formatSig(input, style, { ...en, locale: "en-GB" });
          expect(preview.split(label)).toHaveLength(2);
          expect(formatSig(input, style, th)).toContain("during waking hours");
        }
        expect(q628220.hasUntranslatedText(input, "en-GB")).toBe(false);
        expect(q628220.hasUntranslatedText(input, "th")).toBe(true);
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
        ]);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("credits the whole translated boundary display while preserving independently qualified text", () => {
    for (const extra of ["", " at home"]) {
      const contextCode = { text: "First dressing change" + extra, coding: [{
        system: "urn:clinic", code: "dressing", display: "First Dressing Change",
        _display: translation("th", "เปลี่ยนแผลครั้งแรก")
      }] };
      const wire: Wire = fresh({ step: [{ start: { contextCode }, component: [tablet()] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        expect(formatSig(input, "long", th)).toContain(extra ? contextCode.text : "เปลี่ยนแผลครั้งแรก");
        expect(q628220.hasUntranslatedText(input, "th")).toBe(Boolean(extra));
      }
    }
  });

  it("I01 compares independent state text when exact policy sees no separate wording", () => {
    for (const [side, other] of [["left", "right"], ["right", "left"]]) {
      const text = side + " knee swelling";
      const a = conditioned(text, true), b = conditioned(other + " knee swelling", true);
      const before = structuredClone([a, b, exact]);
      expect(importCanonicalCourse(a).stages[0].administrations[0].predicate).toMatchObject({
        kind: "all", conditions: [{ kind: "state", name: "knee swelling", expected: true, text },
          { kind: "state", name: "dizziness", expected: true }]
      });
      expect(q628220.compareDosages(a, b).status).toBe("indeterminate");
      expect(q628220.areDosagesEquivalent(a, b)).toBe(false);
      expect(q628220.compareDosages(a, fresh(a)).status).toBe("equivalent");
      expect(q628220.compareDosages(a, conditioned(text, false)).status).toBe("different");
      expect(q628220.compareDosages(a, b, exact).status).toBe("different");
      expect(q628220.areDosagesEquivalent(a, b, exact)).toBe(false);
      expect(q628220.compareDosages(a, conditioned(text, false), exact).status).toBe("different");
      expect(q628220.compareDosages(a, fresh(a), exact).status).toBe("equivalent");
      expect([a, b, exact]).toStrictEqual(before);
    }
  });

  it("I02 leaves unmatched posture indeterminate under Clinical without hiding cutoff differences", () => {
    for (const [first, second] of [["standing", "seated"], ["seated", "standing"]]) {
      const a = conditioned("SBP < 90 mmHg while " + first, 90);
      const b = conditioned("SBP < 90 mmHg while " + second, 90);
      const before = structuredClone([a, b]);
      expect(q628220.compareDosages(a, b).status).toBe("indeterminate");
      expect(q628220.areDosagesEquivalent(a, b)).toBe(false);
      expect(q628220.compareDosages(a, b, exact).status).toBe("different");
      expect(q628220.compareDosages(a, fresh(a)).status).toBe("equivalent");
      expect(q628220.compareDosages(a, conditioned("SBP < 85 mmHg while " + second, 85)).status)
        .toBe("different");
      expect([a, b]).toStrictEqual(before);
    }
  });

  it("I03 presents the selected second-session description and the relative reference point separately", () => {
    const complete = "Two hours after the second dialysis session.";
    const end = { contextReference: { reference: "Appointment/dialysis", display: "Dialysis session" },
      offsetDuration: { value: 2, unit: "h", code: "h", system: "http://unitsofmeasure.org" } };
    for (const include of ["translated", "scalar", undefined]) {
      const wire: Wire = fresh({ step: [{ component: [tablet()],
        end: include === "translated" ? { ...end, _text: translation("en", complete) } :
          include === "scalar" ? { ...end, text: complete } : end }] });
      const native = importCanonicalCourse(wire);
      expect(native.stages[0].end).toMatchObject({ anchor: "resource-reference", displacement: { value: 2, unit: "h" } });
      for (const input of [wire, native]) {
        const saved = structuredClone(input);
        for (const style of styles) {
          const text = formatSig(input, style, en);
          expect(text).toContain("Timing requires review");
          expect(text.split(complete)).toHaveLength(include ? 2 : 1);
          expect(text.split("2 hours after Dialysis session")).toHaveLength(2);
          expect(text).not.toContain("after Two hours after");
        }
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("I04 compares selected component and header directions even with identical base wording", () => {
    const base = "Apply a thin layer", header = "Apply a light coating", site = "Apply on the left cheek";
    for (const selected of [site, header]) {
      const component = { text: base, _text: translation("en", selected),
        timing: { repeat: { timeOfDay: ["08:00:00"] } } };
      const wire: Wire = fresh({ renderedInstruction: base, _renderedInstruction: translation("en", header),
        step: [{ component: [component] }] });
      const saved = structuredClone(wire);
      for (const style of styles) {
        const text = formatSig(wire, style, en);
        expect(text.split(header)).toHaveLength(2);
        expect(text.split(site)).toHaveLength(selected === site ? 2 : 1);
        expect(text).toContain(style === "short" ? "08:00" : "8:00 am");
        const alone: Wire = fresh({ step: [{ component: [component] }] });
        expect(formatSig(alone, style, en)).toContain(selected);
      }
      expect(wire).toStrictEqual(saved);
    }
  });

  it("keeps an independently selected header when a member base repeats it", () => {
    const coating = "Apply a light coating", site = "Apply on the left cheek";
    for (const base of ["Apply a thin layer", coating]) {
      for (const selected of [site, coating]) {
        const wire: Wire = fresh({ renderedInstruction: base, _renderedInstruction: translation("en", coating),
          step: [{ component: [{ text: coating, _text: translation("en", selected),
            timing: { repeat: { timeOfDay: ["08:00:00"] } } }] }] });
        const saved = structuredClone(wire);
        const imported = q628220.fromFhir(wire, en);
        for (const style of styles) {
          const preview = style === "short" ? imported.shortText : imported.longText;
          for (const text of [formatSig(wire, style, en), preview]) {
            expect(text.split(coating)).toHaveLength(2);
            expect(text.split(site)).toHaveLength(selected === site ? 2 : 1);
            expect(text).not.toContain("Apply a thin layer");
            expect(text).toContain(style === "short" ? "08:00" : "8:00 am");
          }
        }
        expect(wire).toStrictEqual(saved);
      }
    }
  });

  it("shows a selected member matching the plain header once in both previews", () => {
    const coating = "Apply a light coating";
    const wire: Wire = fresh({ renderedInstruction: coating,
      step: [{ component: [{ text: "Apply a thin layer", _text: translation("en", coating),
        timing: { repeat: { timeOfDay: ["08:00:00"] } } }] }] });
    const saved = structuredClone(wire);
    const imported = q628220.fromFhir(wire, en);
    for (const style of styles) {
      const preview = style === "short" ? imported.shortText : imported.longText;
      for (const text of [formatSig(wire, style, en), preview]) {
        expect(text.split(coating)).toHaveLength(2);
        expect(text).not.toContain("Apply a thin layer");
        expect(text).toContain(style === "short" ? "08:00" : "8:00 am");
      }
    }
    expect(wire).toStrictEqual(saved);
  });

  it("I08 keeps the bleeding restriction beside typed menstrual days and audits the same qualifier", () => {
    const stock = "On days 2–4 of the menstrual cycle";
    for (const restricted of [true, false]) {
      const sourceText = stock + (restricted ? ", only while bleeding." : ".");
      const marker = q628220Cycle({ days: [2, 3, 4],
        cycleConcept: { system: "https://www.nlm.nih.gov/mesh", code: "D008597" },
        reason: "missing-or-unresolved-cycle-anchor", sourceText });
      const row: FhirDosage = fresh({ ...tablet(), modifierExtension: [marker] });
      const wire: Wire = fresh({ step: [{ component: [{ ...tablet(), modifierExtension: [marker] }] }] });
      for (const input of [row, wire, importCanonicalCourse(row), importCanonicalCourse(wire)]) {
        const saved = structuredClone(input);
        expect(importCanonicalCourse(input).stages[0].administrations[0].cycleDays)
          .toMatchObject({ days: [2, 3, 4], sourceText });
        const english = formatSig(input, "long", en), thai = formatSig(input, "long", th);
        expect(english).toContain("On days 2-4 of the menstrual cycle");
        expect(thai).toContain("วันที่ 2-4 ของรอบเดือน");
        for (const text of [english, thai])
          expect(text.split("only while bleeding")).toHaveLength(restricted ? 2 : 1);
        expect(english.match(/menstrual cycle/giu)).toHaveLength(1);
        expect(thai).not.toContain("menstrual cycle");
        expect(q628220.hasUntranslatedText(input, "th")).toBe(restricted);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("retains the before-sleep relation at a phase boundary", () => {
    for (const text of ["ก่อนนอน", "bedtime"]) {
      const wire: Wire = fresh({ step: [{ end: { contextCode: { text } }, component: [tablet()] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        expect(formatSig(input, "long", th)).toContain(text === "bedtime" ? "จนถึงนอน" : text);
        if (text === "ก่อนนอน") expect(formatSig(input, "long", en)).toContain(text);
      }
    }
  });

  it("B04 recognizes the whole registered boundary display without hiding added wording", () => {
    const display = "Onset of menstrual cycle (qualifier value)";
    for (const extra of ["", " after clinic confirmation"]) {
      const contextCode = { text: display + extra,
        coding: [{ system: "http://snomed.info/sct", code: "769564007", display }] };
      const wire: Wire = fresh({ step: [{ end: { contextCode }, component: [tablet()] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const saved = structuredClone(input);
        expect(formatSig(input, "long", th)).toContain(extra ? display + extra : "วันแรกที่ประจำเดือนมา");
        expect(q628220.hasUntranslatedText(input, "th")).toBe(Boolean(extra));
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("B07 uses only eligible nested branches when inheriting a known predecessor end", () => {
    const member = (plan: string, phase: string, dose: number) => ({
      kind: "administration" as const, amounts: [{ quantity: { value: dose, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["08:00:00"] } },
      choice: { groupId: "plan", branchId: plan, nested: { groupId: "phase", branchId: phase } }
    });
    for (const canSkip of [false, true]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { start: { anchor: "treatment-day-start", displacement: { value: 0, unit: "d" } },
          end: { anchor: "treatment-day-start", displacement: { value: 2, unit: "d" } },
          administrations: [member("A", "early", 1), member("B", "late", 2)] },
        { administrations: [member("A", "early", 3), member("B", "late", 4),
          ...(canSkip ? [member("A", "late", 5)] : [])] }
      ] };
      const saved = structuredClone(course);
      for (const style of styles) {
        const text = formatSig(course, style, en);
        expect(text).toContain(canSkip ? "After the previous phase" : "From day 3 onward");
        expect(text).not.toContain(canSkip ? "From day 3 onward" : "After the previous phase");
      }
      expect(course).toStrictEqual(saved);
    }
  });

  it("B08 audits a companion-only rate unit without manufacturing a numeric rate", () => {
    const label = "มิลลิลิตรต่อชั่วโมง";
    for (const supplied of [true, false]) {
      const rateQuantity = { _unit: supplied ? translation("th", label) : { id: "metadata-only" } };
      const wire: Wire = fresh({ step: [{ component: [{ timing: tablet().timing,
        doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" }, rateQuantity }] }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const saved = structuredClone(input);
        const amount = importCanonicalCourse(input).stages[0].administrations[0].amounts![0];
        expect(amount.quantity).toMatchObject({ value: 500, unit: "mL" });
        expect(amount.rate?.value).toBeUndefined();
        if (supplied) expect(formatSig(input, "long", th)).toContain(label);
        expect(q628220.hasUntranslatedText(input, "en")).toBe(supplied);
        expect(q628220.hasUntranslatedText(input, "th")).toBe(false);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("B09 audits route directions supplied only through a primitive translation", () => {
    const label = "รับประทานโดยใช้กระบอกป้อนยา";
    for (const supplied of [true, false]) {
      const route = supplied ? { _text: translation("th", label) }
        : { coding: [{ system: "http://snomed.info/sct", code: "26643006" }] };
      const wire: Wire = fresh({ step: [{ component: [{ ...tablet(), route }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const saved = structuredClone(input);
        if (supplied) expect(formatSig(input, "long", th)).toContain(label);
        expect(q628220.hasUntranslatedText(input, "en")).toBe(supplied);
        expect(q628220.hasUntranslatedText(input, "th")).toBe(false);
        expect(input).toStrictEqual(saved);
      }
    }
  });
});

describe("FULL6294756902 clinical openings and admitted doses", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const start = "2027-01-02T00:00:00Z", jan4 = "2027-01-04T00:00:00Z";
  const utc = { orderedAt: start, timeZone: "UTC", limit: 10 };
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const amounts = (value: number, unit = "tab") => [{ quantity: { value, unit } }];
  const induction = (): Member => ({ kind: "administration", amounts: amounts(1),
    schedule: { recurrence: { ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" } } }
  });
  function projected(native: CanonicalCourse) {
    const result = projectCanonicalCourse(native);
    return [native, fresh(result.fhir), fresh(result.fhirNext)];
  }
  type Input = ReturnType<typeof projected>[number];
  function due(input: Input, options: Parameters<typeof nextDueDoses>[1], expected: [string, number][]) {
    const before = structuredClone({ input, options });
    expect(nextDueDoses(input, options)).toEqual(expected.map(([time]) => time));
    expect(nextDueDosesDetailed(input, options).map(dose => [
      dose.time, dose.administration.amounts![0].quantity?.value
    ])).toEqual(expected);
    expect({ input, options }).toStrictEqual(before);
  }

  it("I06 retains a fully dated breakfast visit after a qualified induction cutoff", () => {
    const visit: Member = { kind: "administration", amounts: amounts(2), schedule: {
      explicitEvents: ["2027-01-04"], recurrence: { anchors: [Q628Event.Breakfast] }
    } };
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [induction()] }, { administrations: [visit] }
    ] };
    const options = { ...utc, from: jan4, eventClock: { CM: "08:00" } };
    for (const input of projected(course)) {
      const before = structuredClone(input);
      due(input, options, [["2027-01-04T08:00:00+00:00", 2]]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, ...options, from: start, durationValue: 2, durationUnit: day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(input).toStrictEqual(before);
    }
  });

  it("I07 keeps query-derived step repetition boundaries separate from delayed count origins", () => {
    const course: CanonicalCourse = { kind: "course", stages: [{
      count: 2, end: { anchor: "treatment-start", displacement: { value: 1, unit: day } },
      administrations: [{ kind: "administration", amounts: amounts(1), delayMinutes: 30,
        schedule: { recurrence: { count: 3 } } }]
    }] };
    const orderedAt = "2027-01-02T08:00:00Z";
    for (const input of projected(course)) {
      for (const from of [orderedAt, "2027-01-02T09:00:00Z"]) {
        const options = { from, timeZone: "UTC", limit: 8 };
        due(input, options, []);
        const expected: [string, number][] = [["2027-01-02T08:30:00+00:00", 1], ["2027-01-03T08:30:00+00:00", 1]];
        due(input, { ...options, orderedAt }, from === orderedAt ? expected : expected.slice(1));
      }
      expect(importCanonicalCourse(input).stages[0].administrations[0]).toMatchObject({
        delayMinutes: 30, schedule: { recurrence: { count: 3 } }
      });
    }
  });

  it("I08 reaches an independent treatment start beyond a mixed unresolved stage", () => {
    const visit: Member = { kind: "administration", amounts: amounts(2),
      schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } };
    const dependent: Member = { kind: "administration", amounts: amounts(4),
      schedule: { recurrence: { ...daily, count: 1, clocks: ["20:00:00"] } } };
    const next: Member = { kind: "administration", amounts: amounts(3),
      schedule: { recurrence: { ...daily, count: 1, clocks: ["10:00:00"] } } };
    for (const independent of [true, false]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [induction()] }, { administrations: [visit, dependent] },
        { start: independent ? { anchor: "treatment-start", displacement: { value: 4, unit: day } }
          : { anchor: "previous-phase-next-day" }, administrations: [next] }
      ] };
      for (const input of projected(course)) {
        const before = structuredClone(input), options = { ...utc, from: jan4 };
        const expected: [string, number][] = [["2027-01-04T09:00:00+00:00", 2]];
        if (independent) expected.push(["2027-01-06T10:00:00+00:00", 3]);
        due(input, options, expected);
        const total = calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: day });
        expect(total).toMatchObject({ totalUnits: independent ? 5 : 2, unit: "tab" });
        expect(total.explanation).toContain("were not counted");
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("I09 keeps a qualified bedtime instruction separate from a bare clock qualifier", () => {
    for (const bare of [false, true]) for (const frequency of [1, 2]) {
      const row = {
        method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { ...daily, frequency, timeOfDay: ["22:00:00"], when: [Q628Event["Before Sleep"]] } },
        additionalInstruction: [{ coding: [{ system: "http://snomed.info/sct", code: "21029003",
          display: bare ? "At bedtime" : "30 minutes before bedtime" }] }]
      };
      const options = { ...utc, from: start, limit: 2, eventClock: { HS: "21:00" } };
      for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })]) {
        const before = structuredClone(input);
        due(input, options, frequency === 1
          ? [["2027-01-02T22:00:00+00:00", 1], ["2027-01-03T22:00:00+00:00", 1]]
          : [["2027-01-02T21:00:00+00:00", 1], ["2027-01-02T22:00:00+00:00", 1]]);
        const origins = nextDueDosesDetailed(input, options).map(dose => dose.origins);
        const anchor = { kind: "anchor", code: "HS" }, clock = { kind: "clock", clock: "22:00:00" };
        expect(origins).toEqual(frequency === 1 ? [[anchor, clock], [anchor, clock]] : [[anchor], [clock]]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: frequency, unit: "tab" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        const label = bare ? "" : " 30 minutes before bedtime.";
        expect(en).toBe((frequency === 1 ? "Take 1 tablet once daily at bedtime at 10:00 pm."
          : "Take 1 tablet twice daily at bedtime and at 10:00 pm.") + label);
        expect(th).toBe((frequency === 1 ? "รับประทานครั้งละ 1 เม็ด วันละครั้ง ก่อนนอน เวลา 22:00."
          : "รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง ก่อนนอน และ เวลา 22:00.") + label);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("I10 completes admitted explicit infusions inside each weekly cycle", () => {
    const events = ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z", "2027-01-09T08:00:00Z"];
    for (const capped of [true, false]) {
      const infusion: Member = { kind: "administration", sourceMember: 0, amounts: amounts(250, "mL"),
        schedule: { explicitEvents: events, recurrence: {
          courseLength: { value: 1, unit: "d", comparator: "~" }, occurrenceDuration: 12,
          occurrenceDurationUnit: FhirPeriodUnit.Hour
        } } };
      if (capped) infusion.limits = [{ scope: "period", amount: { value: 250, unit: "mL" },
        period: { value: 24, unit: "h" } }];
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 7, unit: "d" }, cycleCount: 2,
        stages: [{ administrations: [infusion] },
          { start: { anchor: "previous-phase-next-day" }, administrations: [{
            kind: "administration", sourceMember: 1, amounts: amounts(500, "mL"),
            schedule: { recurrence: { ...daily, count: 1, clocks: ["09:00:00"] } }
          }] }
        ] };
      for (const input of projected(course)) {
        const before = structuredClone(input);
        const expected: [string, number][] = [["2027-01-02T08:00:00+00:00", 250]];
        if (!capped) expected.push(["2027-01-02T20:00:00+00:00", 250]);
        expected.push([capped ? "2027-01-03T09:00:00+00:00" : "2027-01-04T09:00:00+00:00", 500],
          ["2027-01-09T08:00:00+00:00", 250], ["2027-01-10T09:00:00+00:00", 500]);
        due(input, { ...utc, from: start }, expected);
        const total = (from: string, durationValue: number) => calculateTotalUnits({
          dosage: input, ...utc, from, durationValue, durationUnit: day
        });
        expect(total("2027-01-03T00:00:00Z", 1).totalUnits).toBe(capped ? 500 : 0);
        expect(total(start, 2)).toMatchObject({ totalUnits: capped ? 750 : 500, unit: "mL" });
        expect(total("2027-01-09T00:00:00Z", 2)).toMatchObject({ totalUnits: 750, unit: "mL" });
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.explicitEvents).toEqual(events);
        expect(input).toStrictEqual(before);
      }
    }
  });
});

describe("FULL6296828592 appointment and clock ownership", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const start = "2027-01-02T00:00:00Z", jan4 = "2027-01-04T00:00:00Z";
  const utc = { orderedAt: start, from: start, timeZone: "UTC", limit: 10 };
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const tab = (value: number): Member => ({ kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }] });
  const induction = (): Member => ({ ...tab(1), schedule: { recurrence: {
    ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" }
  } } });
  const breakfast = (explicitEvents: string[]): Member => ({ ...tab(2), schedule: {
    explicitEvents, recurrence: { anchors: [Q628Event.Breakfast] }
  } });
  const visitOptions = { ...utc, from: jan4, eventClock: { CM: "08:00" } };
  function projected(course: CanonicalCourse) {
    const result = projectCanonicalCourse(course);
    return [course, fresh(result.fhir), fresh(result.fhirNext)];
  }
  type Input = ReturnType<typeof projected>[number];
  function verify(input: Input, options: typeof utc & { eventClock?: Record<string, string> },
    expected: [string, number][], days: number, tablets: number) {
    const before = structuredClone({ input, options });
    expect(nextDueDoses(input, options)).toEqual(expected.map(([time]) => time));
    const doses = nextDueDosesDetailed(input, options);
    expect(doses.map(dose => [dose.time, dose.administration.amounts![0].quantity?.value])).toEqual(expected);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: days, durationUnit: day }))
      .toMatchObject({ totalUnits: tablets, unit: "tab" });
    expect({ input, options }).toStrictEqual(before);
    return doses.map(dose => dose.origins);
  }

  it("I05 keeps a breakfast date and a separate timestamp after a qualified cutoff", () => {
    for (const events of [["2027-01-04", "2027-01-05T09:00:00Z"], ["2027-01-05T09:00:00Z", "2027-01-04"]]) {
      for (const input of projected({ kind: "course", stages: [
        { administrations: [induction()] }, { administrations: [breakfast(events)] }
      ] })) {
        verify(input, visitOptions, [["2027-01-04T08:00:00+00:00", 2], ["2027-01-05T09:00:00+00:00", 2]], 2, 4);
        verify(input, { ...visitOptions, eventClock: { CM: "07:15" } },
          [["2027-01-04T07:15:00+00:00", 2], ["2027-01-05T09:00:00+00:00", 2]], 2, 4);
      }
    }
    for (const input of projected({ kind: "course", stages: [
      { administrations: [induction()] }, { administrations: [{ ...tab(2), schedule: { explicitEvents: ["2027-01-04"] } }] }
    ] })) expect(nextDueDoses(input, visitOptions)).toEqual([]);
  });

  it("I06 lets the located visit complete before NEXT without releasing an undated sibling", () => {
    const later: Member = { ...tab(1), schedule: { recurrence: { ...daily, count: 1, clocks: ["09:00:00"] } } };
    const sibling: Member = { ...tab(4), schedule: { recurrence: { ...daily, count: 1, clocks: ["20:00:00"] } } };
    for (const variant of ["breakfast", "timestamp", "unresolved"]) {
      const visit = variant === "timestamp"
        ? { ...tab(2), schedule: { explicitEvents: ["2027-01-04T08:00:00Z"] } } : breakfast(["2027-01-04"]);
      const mixed = variant === "unresolved";
      for (const input of projected({ kind: "course", stages: [
        { administrations: [induction()] }, { administrations: mixed ? [visit, sibling] : [visit] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [later] }
      ] })) {
        const expected: [string, number][] = [["2027-01-04T08:00:00+00:00", 2]];
        if (!mixed) expected.push(["2027-01-05T09:00:00+00:00", 1]);
        verify(input, visitOptions, expected, 2, mixed ? 2 : 3);
      }
    }
  });

  it("B01 keeps the qualified opening and end of a 24-hour successor with an unrelated hold", () => {
    for (const bedtime of [true, false]) for (const hold of [true, false]) {
      const time = bedtime ? "22:00:00" : "09:00:00";
      const position = bedtime ? Q628Event["Before Sleep"] : Q628Event.Morning;
      const phase: Member = { ...tab(2), ...(hold ? { excludedDates: ["2027-01-04"] } : {}),
        additionalInstructions: [{ coding: [{ system: "http://snomed.info/sct",
          code: bedtime ? "21029003" : "73775008", display: bedtime ? "At bedtime" : "Morning" }] }],
        schedule: { recurrence: { ...daily, clocks: [time], anchors: [position], courseLength: { value: 24, unit: "h" } } }
      };
      for (const input of projected({ kind: "course", stages: [
        { administrations: [{ ...tab(1), schedule: { explicitEvents: ["2027-01-02T08:00:00Z"] } }] },
        { administrations: [phase] },
        { start: { anchor: "previous-phase-end" }, administrations: [{ ...tab(3), schedule: { recurrence: { count: 1 } } }] }
      ] })) {
        verify(input, { ...utc, eventClock: { HS: "21:00", MORN: "08:30" } }, [
          ["2027-01-02T08:00:00+00:00", 1], ["2027-01-02T" + time + "+00:00", 2],
          ["2027-01-03T" + time + "+00:00", 3]
        ], 2, 6);
      }
    }
  });

  it("locates one before-lunch dose at its authored clock", () => {
    for (const input of projected({ kind: "course", stages: [
      { administrations: [{ ...tab(1), schedule: { recurrence: {
        ...daily, clocks: ["11:30:00"], anchors: [Q628Event["Before Lunch"]]
      } } }] }
    ] })) verify(input, { ...utc, limit: 2 },
      [["2027-01-02T11:30:00+00:00", 1], ["2027-01-03T11:30:00+00:00", 1]], 2, 2);
  });

  it("preserves independent dinner and wall-clock doses with default, moved and coincident dinner", () => {
    const anchor = { kind: "anchor", code: "CV" }, clock = { kind: "clock", clock: "22:00:00" };
    for (const source of ["Take 1 tablet with dinner and at 22:00", "Take 1 tablet twice daily with dinner and at 22:00"]) {
      for (const input of views(parseSig(source))) {
        for (const dinner of [undefined, "19:15", "22:00"]) {
          const options = { ...utc, limit: dinner === "22:00" ? 1 : 2, ...(dinner ? { eventClock: { CV: dinner } } : {}) };
          const expected: [string, number][] = [["2027-01-02T22:00:00+00:00", 1]];
          if (dinner !== "22:00") expected.unshift(["2027-01-02T" + (dinner ?? "18:30") + ":00+00:00", 1]);
          expect(verify(input, options, expected, 1, expected.length))
            .toEqual(dinner === "22:00" ? [[anchor, clock]] : [[anchor], [clock]]);
          if (dinner === "22:00") {
            const supply = calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: day });
            if (source.includes("twice daily")) expect(supply.explanation).toContain("Review the clocks");
            else expect(supply.explanation ?? "").not.toContain("Review the clocks");
            expect(verify(input, { ...options, limit: 2 },
              [["2027-01-02T22:00:00+00:00", 1], ["2027-01-03T22:00:00+00:00", 1]], 1, 1))
              .toEqual([[anchor, clock], [anchor, clock]]);
          }
        }
      }
    }
    for (const input of views(parseSig("Take 1 tablet with dinner at 22:00"))) {
      verify(input, { ...utc, limit: 1, eventClock: { CV: "19:15" } }, [["2027-01-02T22:00:00+00:00", 1]], 1, 1);
    }
  });

  it("keeps bare daily dinner or bedtime plus a single clock at one dose unless frequency is two", () => {
    for (const event of [Q628Event.Dinner, Q628Event["Before Sleep"]]) for (const frequency of [1, 2]) {
      const row = { method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { ...daily, frequency, timeOfDay: ["22:00:00"], when: [event] } } };
      for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })]) {
        const earlier = event === Q628Event.Dinner ? "18:30" : "21:00";
        const options = { ...utc, limit: 2, eventClock: { CV: "18:30", HS: "21:00" } };
        const anchor = { kind: "anchor", code: event }, clock = { kind: "clock", clock: "22:00:00" };
        const expected: [string, number][] = frequency === 1
          ? [["2027-01-02T22:00:00+00:00", 1], ["2027-01-03T22:00:00+00:00", 1]]
          : [["2027-01-02T" + earlier + ":00+00:00", 1], ["2027-01-02T22:00:00+00:00", 1]];
        expect(verify(input, options, expected, 1, frequency))
          .toEqual(frequency === 1 ? [[anchor, clock], [anchor, clock]] : [[anchor], [clock]]);
      }
    }
  });

  it("FULL6300431421 I05 keeps exact appointments beside an unresolved dated breakfast range", () => {
    const jan5 = "2027-01-05", appointment = "2027-01-04T09:00:00Z";
    for (const explicitEvents of [[appointment, jan5], [jan5, appointment]]) {
      const visit: Member = { ...tab(2), schedule: { explicitEvents,
        recurrence: { anchors: [Q628Event["After Breakfast"]], offsetMin: 30, offsetMax: 60 } } };
      for (const input of projected({ kind: "course", stages: [
        { administrations: [induction()] }, { administrations: [visit] }
      ] })) {
        verify(input, visitOptions, [["2027-01-04T09:00:00+00:00", 2]], 1, 2);
        const request = { dosage: input, ...visitOptions, durationValue: 2, durationUnit: day };
        const before = structuredClone(request);
        expect(() => calculateTotalUnits(request)).toThrowError(expect.objectContaining({ code: "timing-required" }));
        expect(request).toStrictEqual(before);
      }
    }
  });

  it("FULL6300431421 I06 crosses unresolved NEXT only for a later independent treatment start", () => {
    const first: Member = { ...tab(1), schedule: { recurrence: { ...daily, count: 2, clocks: ["08:00:00"],
      courseLength: { value: 1, unit: "d", comparator: "~" } } } };
    const dependent: Member = { ...tab(4), schedule: { recurrence: { ...daily, count: 1, clocks: ["12:00:00"] } } };
    const last: Member = { ...tab(2), schedule: { recurrence: { ...daily, count: 1, clocks: ["09:00:00"] } } };
    for (const input of projected({ kind: "course", stages: [
      { administrations: [first] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [dependent] },
      { start: { anchor: "treatment-start", displacement: { value: 3, unit: day } }, administrations: [last] }
    ] })) {
      verify(input, utc, [["2027-01-02T08:00:00+00:00", 1], ["2027-01-05T09:00:00+00:00", 2]], 4, 3);
      verify(input, { ...utc, from: "2027-01-05T00:00:00Z" }, [["2027-01-05T09:00:00+00:00", 2]], 1, 2);
    }
  });

  it("FULL6300431421 I07 keeps one morning dose with an equal frequency maximum", () => {
    for (const maxima of [{}, { frequencyMax: 1 }, { periodMax: 1 }, { frequencyMax: 1, periodMax: 1 }]) {
      const member: Member = { ...tab(1), additionalInstructions: [{ coding: [
        { system: "http://snomed.info/sct", code: "73775008", display: "Morning" }
      ] }], schedule: { recurrence: { ...daily, ...maxima, clocks: ["09:00:00"], anchors: [Q628Event.Morning] } } };
      for (const input of projected({ kind: "course", stages: [{ administrations: [member] }] })) {
        verify(input, { ...utc, limit: 2, eventClock: { MORN: "08:30" } },
          [["2027-01-02T09:00:00+00:00", 1], ["2027-01-03T09:00:00+00:00", 1]], 1, 1);
      }
    }
  });

  it("FULL6300431421 I17 keeps an early lunch clock without collapsing two prescribed positions", () => {
    for (const [time, frequency] of [["11:30:00", 1], ["12:30:00", 1], ["11:30:00", 2]] as const) {
      const row = { method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { ...daily, frequency, timeOfDay: [time], when: [Q628Event.Lunch] } } };
      const anchor = { kind: "anchor", code: "CD" }, clock = { kind: "clock", clock: time };
      for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })]) {
        const first = "2027-01-02T" + time + "+00:00";
        const second = frequency === 1 ? "2027-01-03T" + time + "+00:00" : "2027-01-02T12:30:00+00:00";
        expect(verify(input, { ...utc, limit: 2, eventClock: { CD: "12:30" } },
          [[first, 1], [second, 1]], 1, frequency))
          .toEqual(frequency === 1 ? [[anchor, clock], [anchor, clock]] : [[clock], [anchor]]);
      }
    }
  });
});

describe("FULL6302684421 appointment, restart and clock ownership", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const start = "2027-01-02T00:00:00Z";
  const utc = { orderedAt: start, from: start, limit: 10, timeZone: "UTC" };
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const tablet = (value: number): Member => ({ kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }] });
  const induction = (cap: boolean): Member => ({ ...tablet(1), schedule: { recurrence: {
    ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" },
    ...(cap ? { count: 2 } : {})
  } } });
  function forms(course: CanonicalCourse) {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  }
  function verify(input: ReturnType<typeof forms>[number], options: typeof utc & { eventClock?: Record<string, string> },
    expected: [string, number][], days: number, tablets: number | string) {
    const before = structuredClone({ input, options });
    expect(nextDueDoses(input, options)).toEqual(expected.map(([time]) => time));
    const details = nextDueDosesDetailed(input, options);
    expect(details.map(d => [d.time, d.administration.amounts![0].quantity?.value])).toEqual(expected);
    const supply = () => calculateTotalUnits({ dosage: input, ...options, durationValue: days, durationUnit: day });
    if (typeof tablets === "string") expect(supply).toThrowError(expect.objectContaining({ code: tablets }));
    else expect(supply()).toMatchObject({ totalUnits: tablets, unit: "tab" });
    expect({ input, options }).toStrictEqual(before);
  }

  it("admits a counted breakfast appointment without opening its undated sibling", () => {
    const appointment: Member = { ...tablet(2), schedule: { explicitEvents: ["2027-01-04"],
      recurrence: { count: 1, anchors: [Q628Event["After Breakfast"]] } } };
    const sibling: Member = { ...tablet(4), schedule: { recurrence: { ...daily, clocks: ["10:00:00"], count: 1 } } };
    const options = { ...utc, from: "2027-01-04T00:00:00Z", eventClock: { CM: "08:00" }, mealOffsets: { PCM: 30 } };
    for (const first of [induction(false), induction(true)]) {
      for (const administrations of [[appointment], [appointment, sibling]]) {
        for (const input of forms({ kind: "course", stages: [{ administrations: [first] }, { administrations }] }))
          verify(input, options, [["2027-01-04T08:30:00+00:00", 2]], 1, 2);
      }
    }
  });

  it("uses accepted completion or the unresolved cutoff once for a straddling visit list", () => {
    const sibling: Member = { ...tablet(4), schedule: { recurrence: { ...daily, clocks: ["10:00:00"], count: 1 } } };
    const dates = ["2027-01-02T09:00:00Z", "2027-01-03T09:00:00Z"];
    for (const count of [2, 3]) {
      const prior = ["06:00:00", "08:00:00"].map(clock => ({ ...tablet(1), schedule: { recurrence: {
        ...daily, clocks: [clock], sharedCount: { groupId: "induction", count },
        courseLength: { value: 1, unit: "d", comparator: "~" as const } } } }));
      for (const schedule of [{ explicitEvents: dates }, { explicitEvents: dates.slice().reverse() },
        { explicitEvents: dates.map(t => t.slice(0, 10)), recurrence: { clocks: ["09:00:00"] } }]) {
        const visits = { ...tablet(2), schedule };
        const expected: [string, number][] = [["2027-01-02T06:00:00+00:00", 1], ["2027-01-02T08:00:00+00:00", 1]];
        if (count === 2) expected.push(["2027-01-02T09:00:00+00:00", 2], ["2027-01-02T10:00:00+00:00", 4]);
        expected.push(["2027-01-03T09:00:00+00:00", 2]);
        for (const input of forms({ kind: "course", stages: [{ administrations: prior }, { administrations: [sibling, visits] }] })) {
          verify(input, utc, expected, 2, count === 2 ? 10 : 4);
          // The next-day 09:00 visit is due beyond this 24-hour supply window.
          // With no admitted dose inside the window, a still-dependent
          // sibling requires review rather than an estimate of zero.
          verify(input, { ...utc, from: "2027-01-02T08:30:00Z" }, expected.slice(2), 1,
            count === 2 ? 6 : "course-duration-unresolved");
          const supply = calculateTotalUnits({ dosage: input, ...utc, durationValue: 2, durationUnit: day });
          if (count === 3) expect(supply.explanation).toContain("independently dated appointments");
          else expect(supply.explanation ?? "").not.toContain("were not counted");
        }
      }
    }
  });

  it("locates an independently dated meal before applying the administration delay", () => {
    for (const delayMinutes of [-30, 30]) {
      const visit: Member = { ...tablet(2), delayMinutes, schedule: {
        explicitEvents: ["2027-01-04"], recurrence: { anchors: [Q628Event.Breakfast] }
      } };
      for (const input of forms({ kind: "course", stages: [
        { administrations: [induction(false)] }, { administrations: [visit] }
      ] })) verify(input, { ...utc, from: "2027-01-04T00:00:00Z", eventClock: { CM: "08:00" } },
        [[delayMinutes > 0 ? "2027-01-04T08:30:00+00:00" : "2027-01-04T07:30:00+00:00", 2]], 1, 2);
    }
  });

  it("retains the clock beside breakfast when computing a one-to-two daily maximum", () => {
    const dose: Member = { ...tablet(1), schedule: { recurrence: { ...daily, frequencyMax: 2,
      anchors: [Q628Event.Breakfast], clocks: ["20:00:00"] } } };
    for (const dosage of forms({ kind: "course", stages: [{ administrations: [dose] }] })) {
      const result = calculateTotalUnits({ ...utc, dosage, eventClock: { CM: "08:00" }, durationValue: 1, durationUnit: day });
      expect(result).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });

  it("uses one authored afternoon clock for a single daily before-dinner position", () => {
    for (const frequency of [1, 2]) {
      const dose: Member = { ...tablet(1), schedule: { recurrence: { ...daily, frequency,
        anchors: [Q628Event["Before Dinner"]], clocks: ["16:30:00"] } } };
      for (const input of forms({ kind: "course", stages: [{ administrations: [dose] }] }))
        verify(input, { ...utc, limit: 2 }, [["2027-01-02T16:30:00+00:00", 1],
          [frequency === 1 ? "2027-01-03T16:30:00+00:00" : "2027-01-02T18:00:00+00:00", 1]], 1, frequency);
    }
  });

  it("retains the coincident-dose warning for equal daily frequency endpoints", () => {
    const dose: Member = { ...tablet(1), schedule: { recurrence: { ...daily, frequency: 2, frequencyMax: 2,
      anchors: [Q628Event.Dinner], clocks: ["22:00:00"] } } };
    for (const dosage of forms({ kind: "course", stages: [{ administrations: [dose] }] })) {
      const result = calculateTotalUnits({ ...utc, dosage, eventClock: { CV: "22:00" }, durationValue: 1, durationUnit: day });
      expect(result.totalUnits).toBe(1);
      expect(result.explanation).toContain("Review the clocks");
    }
  });

  it("resumes at an independent restart after a linked member closes inside a clipped phase", () => {
    const end = { anchor: "treatment-start" as const, displacement: { value: 1, unit: day } };
    const once = (value: number, clock: string): Member => ({ ...tablet(value),
      schedule: { recurrence: { ...daily, count: 1, clocks: [clock] } } });
    const members: Member[] = [
      { ...tablet(1), sourceMember: 0, phasePredecessors: [], schedule: { recurrence: { ...daily,
        clocks: ["08:00:00"], sharedCount: { groupId: "induction", count: 2 },
        courseLength: { value: 1, unit: "d", comparator: "~" } } } },
      { ...tablet(6), sourceMember: 1, phasePredecessors: [], phaseEnd: end, schedule: { recurrence: { ...daily,
        clocks: ["10:00:00"], sharedCount: { groupId: "linked", count: 1 } } } },
      { ...once(7, "14:00:00"), sourceMember: 2, phasePredecessors: [1], phaseEnd: end }
    ];
    for (const input of forms({ kind: "course", stages: [
      { administrations: members }, { administrations: [once(4, "20:00:00")] },
      { start: { anchor: "treatment-start", displacement: { value: 4, unit: day } }, administrations: [once(3, "10:00:00")] }
    ] })) {
      verify(input, utc, [["2027-01-02T08:00:00+00:00", 1], ["2027-01-02T10:00:00+00:00", 6],
        ["2027-01-02T14:00:00+00:00", 7], ["2027-01-06T10:00:00+00:00", 3]], 6, 17);
      verify(input, { ...utc, from: "2027-01-04T00:00:00Z" }, [["2027-01-06T10:00:00+00:00", 3]], 3, 3);
    }
  });

  it("I03 keeps January's precise appointment beside a later partial breakfast date", () => {
    const at = "2027-01-04T09:00:00Z", month = "2027-02";
    for (const explicitEvents of [[at, month], [month, at]]) {
      const visit: Member = { ...tablet(2), schedule: { explicitEvents, recurrence: { anchors: [Q628Event.Breakfast] } } };
      for (const input of forms({ kind: "course", stages: [
        { administrations: [induction(false)] }, { administrations: [visit] }
      ] })) {
        const options = { ...utc, from: "2027-01-04T00:00:00Z", eventClock: { CM: "08:00" } };
        verify(input, options, [["2027-01-04T09:00:00+00:00", 2]], 1, 2);
        verify(input, options, [["2027-01-04T09:00:00+00:00", 2]], 32, "timing-required");
      }
    }
  });

  it("I04 retains a treatment-relative restart across two unresolved NEXT stages", () => {
    const one = (amount: number, clock: string): Member => ({ ...tablet(amount),
      schedule: { recurrence: { ...daily, count: 1, clocks: [clock] } } });
    for (const input of forms({ kind: "course", stages: [
      { administrations: [induction(true)] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [one(2, "09:00:00")] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [one(3, "12:00:00")] },
      { start: { anchor: "treatment-start", displacement: { value: 5, unit: day } }, administrations: [one(2, "09:00:00")] }
    ] })) {
      verify(input, utc, [["2027-01-02T08:00:00+00:00", 1], ["2027-01-07T09:00:00+00:00", 2]], 6, 3);
      verify(input, { ...utc, from: "2027-01-07T00:00:00Z" }, [["2027-01-07T09:00:00+00:00", 2]], 1, 2);
    }
  });

  it("keeps an independent delayed January visit before a partial February event", () => {
    for (const delayMinutes of [30, -30]) {
      const visit: Member = { ...tablet(2), delayMinutes, schedule: {
        explicitEvents: ["2027-02", "2027-01-04T09:00:00Z"]
      } };
      for (const input of forms({ kind: "course", stages: [
        { administrations: [induction(false)] }, { administrations: [visit] }
      ] })) {
        verify(input, utc, [["2027-01-02T08:00:00+00:00", 1],
          [delayMinutes > 0 ? "2027-01-04T09:30:00+00:00" : "2027-01-04T08:30:00+00:00", 2]], 3, 3);
        verify(input, { ...utc, from: "2027-02-01T00:00:00Z" }, [], 1, "timing-required");
      }
    }
  });

  it("opens the successor at a known post-completion clock only if a missing slot cannot come first", () => {
    for (const anchor of [Q628Event.Morning, Q628Event.Evening]) {
      const first: Member = { ...tablet(1), schedule: { recurrence: { ...daily, clocks: ["20:00:00"], count: 1 } } };
      const next: Member = { ...tablet(2), schedule: { recurrence: { ...daily, frequency: 2,
        anchors: [anchor], clocks: ["22:00:00"], courseLength: { value: 2, unit: "d" } } } };
      for (const input of forms({ kind: "course", stages: [{ administrations: [first] }, { administrations: [next] }] })) {
        if (anchor === Q628Event.Morning) verify(input, utc, [
          ["2027-01-02T20:00:00+00:00", 1], ["2027-01-02T22:00:00+00:00", 2], ["2027-01-03T22:00:00+00:00", 2]
        ], 2, "timing-required");
        else expect(() => nextDueDoses(input, utc)).toThrowError(expect.objectContaining({ code: "timing-required" }));
      }
    }
  });

  it("reports merged daily positions only when the window includes the accepted dose", () => {
    for (const anchors of [[Q628Event.Breakfast, Q628Event["After Breakfast"]], [Q628Event.Dinner]]) {
      const dose: Member = { ...tablet(1), schedule: { recurrence: { ...daily, frequency: 2, anchors,
        ...(anchors.length === 1 ? { clocks: ["22:00:00"] } : {}) } } };
      for (const input of forms({ kind: "course", stages: [{ administrations: [dose] }] })) {
        const options = { ...utc, dosage: input, eventClock: { CM: "08:00", PCM: "08:00", CV: "22:00" } };
        const all = calculateTotalUnits({ ...options, durationValue: 1, durationUnit: day });
        expect(all.totalUnits).toBe(1);
        expect(all.explanation).toContain("Review the clocks");
        const empty = calculateTotalUnits({ ...options, from: "2027-01-02T10:00:00Z", durationValue: 1,
          durationUnit: FhirPeriodUnit.Hour });
        expect(empty.totalUnits).toBe(0);
        expect(empty.explanation ?? "").not.toContain("Review the clocks");
      }
    }
  });

  it("I05 keeps the evening dose after a noon order without inventing a morning time", () => {
    const dose: Member = { ...tablet(1), schedule: { recurrence: {
      ...daily, frequency: 2, count: 2, anchors: [Q628Event.Morning], clocks: ["20:00:00"]
    } } };
    for (const input of forms({ kind: "course", stages: [{ administrations: [dose] }] })) {
      const orderedAt = "2027-01-02T12:00:00Z";
      for (const from of [orderedAt, "2027-01-02T13:00:00Z"])
        verify(input, { ...utc, orderedAt, from, limit: 1 }, [["2027-01-02T20:00:00+00:00", 1]], 1, "timing-required");
      verify(input, { ...utc, orderedAt, from: "2027-01-02T13:00:00Z", limit: 2, eventClock: { MORN: "08:00" } },
        [["2027-01-02T20:00:00+00:00", 1], ["2027-01-03T08:00:00+00:00", 1]], 1, 2);
    }
  });

  it("I13 keeps zero offset and one before-breakfast clock at one daily dose", () => {
    for (const offset of [{ offset: 0 }, {}]) {
      const dose: Member = { ...tablet(1), schedule: { recurrence: {
        ...daily, anchors: [Q628Event["Before Breakfast"]], clocks: ["09:00:00"], ...offset
      } } };
      for (const input of forms({ kind: "course", stages: [{ administrations: [dose] }] })) {
        verify(input, { ...utc, limit: 2 }, [["2027-01-02T09:00:00+00:00", 1], ["2027-01-03T09:00:00+00:00", 1]], 2, 2);
      }
    }
  });
});

describe("daily positions, admitted visits and infusion occupancy", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const daily = { period: 1, periodUnit: day, frequency: 1 };
  const amount = (value: number, unit = "tab"): Member => ({
    kind: "administration", amounts: [{ quantity: { value, unit } }]
  });
  const forms = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };

  it("keeps alternative rinse windows distinct from successive rounds and shared windows", () => {
    for (const [tail, allowed] of [
      ["before 08:00, and after 20:00", [0, 3]],
      ["before 08:00 or after 20:00", [0, 2, 3, 4, 5]],
      ["before 08:00, or after 20:00", [0, 2, 3, 4, 5]],
      ["after 08:00 and before 20:00", [1]],
      ["before 08:00 or after 20:00 and before 22:00", [0, 2, 5]],
      ["after 20:00 and before 22:00 or before 08:00", [0, 2, 5]],
      ["after 06:00 and before 08:00 or after 20:00 and before 22:00", [0, 5]]
    ] as Array<[string, number[]]>) {
      for (const input of views(parseSig("Rinse 10 mL for 30 seconds twice daily " + tail))) {
        const saved = structuredClone(input);
        const pairs = [["07:00", "21:00"], ["09:00", "15:00"], ["06:00", "07:30"],
          ["07:00", "23:00"], ["21:00", "22:00"], ["20:30", "21:00"], ["08:00", "20:00"]];
        for (const [index, rounds] of pairs.entries()) {
          const options = { ...query, limit: 2, frequencyDefaults: { byCode: { BID: rounds }, byFrequency: { "freq:2/d": rounds } } };
          const supply = () => calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: day });
          if (allowed.includes(index)) {
            const expected = rounds.map(t => "2027-01-01T" + t + ":00+00:00");
            expect(nextDueDoses(input, options)).toEqual(expected);
            expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(expected);
            expect(supply()).toMatchObject({ totalUnits: 20, unit: "mL" });
          } else {
            const unresolved = expect.objectContaining({ code: "timing-required" });
            expect(() => nextDueDoses(input, options)).toThrowError(unresolved);
            expect(() => nextDueDosesDetailed(input, options)).toThrowError(unresolved);
            expect(supply).toThrowError(unresolved);
          }
        }
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("compares typed alternative windows by their limits while preserving authored order", () => {
    const parsed = parseSig("Rinse 10 mL for 30 seconds twice daily before 08:00 or after 20:00 and before 22:00");
    const original = parsed.meta.canonical.course!, changed = fresh(original);
    const choices = changed.stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args
      .find(arg => arg.clockAlternatives)!.clockAlternatives!;
    const frame = original.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
    const copy = fresh(frame);
    expect(preservesAdviceFrameFacts(frame, copy)).toBe(true);
    delete copy.args.find(arg => arg.clockAlternatives)!.clockAlternatives;
    expect(preservesAdviceFrameFacts(frame, copy)).toBe(false);
    choices.reverse();
    for (const [index, input] of forms(original).entries()) {
      const reordered = forms(changed)[index];
      expect(compareDosages(input, reordered).status).toBe("equivalent");
      expect(compareDosages(input, reordered, { mode: "structural" }).status).toBe("different");
    }
    choices[0].and![0].time = "23:00:00";
    for (const [index, input] of forms(original).entries())
      expect(compareDosages(input, forms(changed)[index]).status).toBe("different");
  });

  it("counts coordinated offsets and mixed clock lists only under a bare daily interval", () => {
    for (const [tail, times] of [
      ["30 minutes before breakfast and dinner", ["07:30", "18:00"]],
      ["at 8 am, noon and 8 pm", ["08:00", "12:00", "20:00"]],
      ["at 08:00 12:00 20:00", ["08:00", "12:00", "20:00"]],
      ["at 8 am and noon and 8 pm", ["08:00", "12:00", "20:00"]],
      ["at noon, 8 am and 8 pm", ["08:00", "12:00", "20:00"]]
    ] as const) {
      const options = { ...query, eventClock: { CM: "08:00", CV: "18:30" }, limit: times.length };
      for (const input of views(parseSig("Take 1 tablet daily " + tail))) {
        const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
        expect(recurrence?.frequency).toBe(times.length);
        expect(nextDueDoses(input, options).map(time => time.slice(11, 16))).toEqual(times);
        expect(calculateTotalUnits({ ...options, dosage: input, durationUnit: day, durationValue: 1 }).totalUnits).toBe(times.length);
      }
      for (const input of views(parseSig("Take 1 tablet once daily " + tail)))
        expect(() => nextDueDoses(input, options)).toThrowError(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
    }
  });

  it("requires both the finite pause and dialysis when a sibling has an independent date", () => {
    const prefix = "Take 1 tablet daily at 08:00 for 2 doses, then stop for 2 days, then take 2 tablets daily starting at dialysis";
    for (const separate of [true, false]) {
      const parsed = parseSig(prefix + (separate ? " and take 3 tablets on 10 January 2027 at 07:00" : ""));
      for (const input of views(parsed)) {
        const saved = structuredClone(input);
        const step = importCanonicalCourse(input).stages[1];
        const member = step.administrations[0];
        expect(member.phaseStart).toMatchObject({ anchor: "coded-event", contextCode: {
          coding: [expect.objectContaining({ code: "108241001" })] } });
        if (separate) {
          expect(step.start).toBeUndefined();
          expect(member).toMatchObject({ onsetReference: "previous-phase-end", onsetDays: 2 });
          expect(step.administrations[1].schedule?.explicitEvents).toEqual(["2027-01-10"]);
          expect(step.administrations[1].onsetReference).toBeUndefined();
        } else expect(step.start).toMatchObject({ anchor: "previous-phase-end", displacement: { value: 2, unit: "d" } });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toContain("2 days after the end of the previous phase");
        expect(en).toMatch(/dialysis/i);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ฟอกไต");
        expect(() => nextDueDoses(input, query)).toThrow(/RelativeTime: requires a treatment-start offset/);
        expect(() => nextDueDosesDetailed(input, query)).toThrow(/RelativeTime: requires a treatment-start offset/);
        expect(() => calculateTotalUnits({ ...query, dosage: input, durationUnit: day, durationValue: 14 })).toThrow(/RelativeTime: requires a treatment-start offset/);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("inherits both breakfast times without transferring the selected first-phase weekday hold", () => {
    for (const side of ["before", "after"]) {
      const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast for 7 days; skip the " +
        side + "-breakfast dose on Mondays; then take 2 tablets at the same times for 7 days.");
      for (const input of views(parsed)) {
        const saved = structuredClone(input), stages = importCanonicalCourse(input).stages;
        const [first, next] = stages.map(stage => stage.administrations);
        expect(next.map(m => m.choice)).toEqual(first.map(m => m.choice));
        expect(next.map(m => m.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
        expect(next.map(m => m.schedule?.recurrence?.offset)).toEqual([30, 60]);
        const start = "2027-01-04T00:00:00Z";
        for (const [index, member] of first.entries()) {
          const selected = member.choice!, held = side === (index === 0 ? "before" : "after");
          const options = { ...query, orderedAt: start, from: start, eventClock: { CM: "08:00" }, limit: 14,
            alternativeChoices: { [selected.groupId]: selected.branchId } };
          const times = nextDueDosesDetailed(input, options);
          expect(times[0].time.slice(8, 10)).toBe(held ? "05" : "04");
          expect(times[held ? 6 : 7].time).toBe("2027-01-11T" + (index ? "09:00" : "07:30") + ":00+00:00");
          expect(times.slice(held ? 6 : 7).map(dose => dose.administration.amounts![0].quantity?.value)).toEqual(Array(7).fill(2));
          expect(calculateTotalUnits({ ...options, dosage: input, durationUnit: day, durationValue: 14 }).totalUnits)
            .toBe(held ? 20 : 21);
        }
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("counts coordinated clock and meal positions under the interval that governs them", () => {
    for (const [tail, count] of [["daily at 08:00, at 12:00, and at 20:00", 3],
      ["every 1 day before breakfast and dinner", 2]] as const) {
      for (const input of views(parseSig("Take 1 tablet " + tail))) {
        const repeat = importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!;
        expect(repeat).toMatchObject({ ...daily, frequency: count });
        expect(repeat.offset).toBeUndefined();
        expect(calculateTotalUnits({ ...query, dosage: input, durationUnit: day, durationValue: 1 }).totalUnits).toBe(count);
      }
    }
  });

  it("preserves the stated count and refuses extra named positions in a fixed daily schedule", () => {
    const code = "frequency-clock-count-conflict";
    for (const [source, frequency, when] of [
      ["Take 1 tablet once daily before breakfast and dinner", 1, ["ACM", "ACV"]],
      ["กิน 1 เม็ด วันละครั้ง ก่อนอาหารเช้าและเย็น", 1, ["ACM", "ACV"]],
      ["Take 1 tablet twice daily before breakfast, lunch and dinner", 2, ["ACM", "ACD", "ACV"]],
      ["Take 1 tablet once daily before breakfast and at bedtime", 1, ["ACM", "HS"]],
      ["กิน 1 เม็ด วันละครั้ง ก่อนอาหารเช้าและก่อนนอน", 1, ["ACM", "HS"]],
      ["Take 1 tablet once daily with breakfast and after breakfast", 1, ["CM", "PCM"]],
      ["Take 1 tablet once daily in the morning and evening", 1, ["MORN", "EVE"]],
      ["กิน 1 เม็ด วันละครั้ง เช้าและเย็น", 1, ["MORN", "EVE"]]
    ] as const) {
      const parsed = parseSig(source);
      expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency, when });
      expect(parsed.warnings.filter(text => text.indexOf(code) >= 0)).toHaveLength(1);
      expect(lintSig(source).items.some(item => item.issues.some(issue => issue.message.indexOf(code) >= 0))).toBe(true);
      for (const input of views(parsed)) {
        const conflict = expect.objectContaining({ code });
        expect(() => nextDueDoses(input, query)).toThrowError(conflict);
        expect(() => nextDueDosesDetailed(input, query)).toThrowError(conflict);
        expect(() => calculateTotalUnits({ ...query, dosage: input, durationUnit: day, durationValue: 1 }))
          .toThrowError(conflict);
      }
    }
    for (const tail of ["before breakfast or dinner", "before breakfast or at bedtime", "in the morning or evening"]) {
      const parsed = parseSig("Take 1 tablet once daily " + tail);
      expect(parsed.warnings.some(text => text.includes(code))).toBe(false);
      for (const input of views(parsed))
        expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    }
    for (const input of views(parseSig("Take 1 tablet once daily in the morning before breakfast"))) {
      expect(nextDueDoses(input, { ...query, limit: 1 })[0].slice(11, 16)).toBe("07:30");
      expect(calculateTotalUnits({ ...query, dosage: input, durationUnit: day, durationValue: 1 }).totalUnits).toBe(1);
    }
  });

  it("keeps the gargle duration separate from the duration of its food restriction", () => {
    for (const [noun, label] of [["food", "อาหาร"], ["water", "น้ำ"], ["milk", "นม"],
      ["food or drink", "อาหารหรือเครื่องดื่ม"]]) {
      for (const input of views(parseSig("gargle 15 mL for 30 seconds then spit; no " + noun + " for 30 min"))) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.anchors).toBeUndefined();
        expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        const actions = member.syntax!.instructionGraph!.actions;
        expect(actions.map(action => action.predicate.lemma)).toEqual(["gargle", "spit", "avoid"]);
        expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
          quantity: { value: 30, unit: "s" } }));
        expect(actions[2].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance, text: noun }));
        expect(actions[2].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
          quantity: { value: 30, unit: "min" } }));
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Avoid " + noun + " for 30 minutes");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(
          new RegExp("งด" + label + "[^.;]*(?<![\\d.])30\\s*นาที", "u"));
      }
    }
  });

  it("keeps a negative activity, a meal warning and an unclassified statement distinct", () => {
    for (const tail of ["no driving for 2 hours", "no food for 30 min", "no food allergy"]) {
      for (const input of views(parseSig("Take 1 tablet daily; " + tail))) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.anchors).toBeUndefined();
        expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        expect(calculateTotalUnits({ ...query, dosage: input, durationUnit: day, durationValue: 2 }).totalUnits).toBe(2);
        const actions = member.syntax?.instructionGraph?.actions ?? [];
        if (tail.includes("driving")) {
          expect(actions.find(action => action.predicate.lemma === "drive")).toMatchObject({ polarity: "negate" });
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามขับรถ");
        } else if (tail.includes("allergy")) {
          expect(actions.some(action => action.predicate.lemma === "avoid")).toBe(false);
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/no food allergy/i);
        } else expect(actions.find(action => action.predicate.lemma === "avoid")).toBeDefined();
      }
    }
  });

  it("allows a complete PRN modifier before the schedule without taking timing as its reason", () => {
    for (const lead of ["PRN", "as needed", "when needed"]) {
      for (const [tail, first] of [
        ["once daily before breakfast and dinner", "07:30"], ["at 08:00", "08:00"], ["before breakfast", "07:30"]
      ]) {
        const parsed = parseSig("Take 1 tablet " + lead + " " + tail);
        expect(parsed.fhir[0].asNeeded).toBe(true);
        expect(parsed.fhir[0].asNeededFor?.length ?? 0).toBe(0);
        for (const input of views(parsed)) {
          expect(nextDueDoses(input, { ...query, limit: 2 }).map(time => time.slice(8, 16)))
            .toEqual(["01T" + first, "02T" + first]);
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/as needed(?! for)/i);
        }
      }
    }
  });

  it("charges independent PRN meal and clock choices against one local day", () => {
    for (const shifted of [true, false]) {
      const recurrence = { ...daily, clocks: [shifted ? "08:00:00" : "17:30:00"],
        anchors: [Q628Event["After Dinner"]], ...(shifted ? { offset: 30 } : {}) };
      const member = { ...amount(1), asNeeded: true, schedule: { recurrence } };
      const options = { ...query, eventClock: { CV: "18:00" }, limit: 2 };
      const early = shifted ? "08:00" : "17:30";
      const times = ["01", "02"].map(d => "2027-01-" + d + "T" + early + ":00+00:00");
      for (const input of [member, ...forms({ kind: "course", stages: [{ administrations: [member] }] })]) {
        const saved = structuredClone(input);
        expect(nextDueDoses(input, options)).toEqual(times);
        expect(nextDueDosesDetailed(input, options).map(x => x.time)).toEqual(times);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
        const late = { ...options, from: "2027-01-01T12:00:00Z" };
        expect(nextDueDoses(input, late)[0]).toBe(shifted ? "2027-01-01T18:30:00+00:00" : times[0]);
        expect(nextDueDoses(input, { ...late, priorDoseTimes: [times[0]] })[0]).toBe(times[1]);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("retains the daily PRN maximum at a noon cycle cut after the three-hour limit expires", () => {
    const member: Member = { ...amount(1), asNeeded: true, schedule: { recurrence: { ...daily,
      clocks: ["08:00:00", "20:00:00"], occurrenceCap: { period: 3, periodUnit: FhirPeriodUnit.Hour, max: 1 } } } };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member] }],
      cycleInterval: { value: 7, unit: "d" }, cycleCount: 2 };
    for (const zone of ["UTC", "Asia/Bangkok"]) {
      const suffix = zone === "UTC" ? "+00:00" : "+07:00";
      const start = "2027-01-04T12:00:00" + suffix;
      const options = { ...query, from: start, orderedAt: start, timeZone: zone, limit: 9 };
      const expected = ["2027-01-04T20:00:00" + suffix,
        ...["05","06","07","08","09","10","11","12"].map(d => "2027-01-" + d + "T08:00:00" + suffix)];
      for (const input of forms(course)) {
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(x => x.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 8, durationUnit: day }).totalUnits).toBe(9);
      }
    }
  });

  it("binds a rinse lead to its clock after a daily cadence", () => {
    const source = "Rinse 10 mL for 30 seconds twice daily 15 minutes before 08:00 or after 17:00";
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(importCanonicalCourse(input).stages[0].administrations).toHaveLength(1);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      const options = member.syntax!.instructionGraph!.actions[0].args.find(a => a.clockAlternatives)!.clockAlternatives!;
      expect(options).toMatchObject([
        { relation: AdviceRelation.Before, time: "08:00:00", quantity: { value: 15, unit: "min" } },
        { relation: AdviceRelation.After, time: "17:00:00" }
      ]);
      expect(options[1].quantity).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.syntax!.instructionGraph!.actions[0].args.find(a => a.role === AdviceArgumentRole.Duration)?.quantity)
        .toMatchObject({ value: 30, unit: "s" });
    }
  });

  it("closes the first two meal doses before dinner supplies its own cadence", () => {
    const source = "Take 1 tablet twice daily 30 minutes before breakfast and 1 hour after lunch and 30 minutes before dinner once daily";
    const options = { ...query, eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" }, limit: 3 };
    for (const input of views(parseSig(source))) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 1, 1]);
      expect(members.map(m => m.schedule?.recurrence?.frequency)).toEqual([1, 1, 1]);
      const due = ["07:30", "13:00", "17:30"].map(t => "2027-01-01T" + t + ":00+00:00");
      expect(nextDueDoses(input, options)).toEqual(due);
      expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(due);
      expect(calculateTotalUnits({ ...options, dosage: input, durationUnit: day, durationValue: 1 }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
    }
  });

  it.each(["", "Outside clinic hours", "before 08:00 or after 20:00"])(
    "states all live clock limits once beside the supplied time label %s", label => {
      const text = "Call the clinic";
      const graph: CanonicalInstructionGraph = {
        sourceText: text, sourceLocale: "en",
        actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "call", display: "Call" },
          sourceText: text, span: { start: 0, end: text.length },
          args: [
            { role: AdviceArgumentRole.Object, text: "the clinic" },
            { role: AdviceArgumentRole.Time, text: label, clockAlternatives: [
              { relation: AdviceRelation.Before, time: "08:00:00" },
              { relation: AdviceRelation.After, time: "20:00:00" }
            ] },
            { role: AdviceArgumentRole.Time, text: "", clockAlternatives: [
              { relation: AdviceRelation.After, time: "06:00:00",
                and: [{ relation: AdviceRelation.Before, time: "22:00:00" }] }
            ] }
          ] }]
      };
      const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
      for (const input of [row, ...forms(importCanonicalCourse([row]))]) {
        const saved = fresh(input);
        const display = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(display).toMatch(/before 08:00(?::00)? or after 20:00/i);
        expect(display).toMatch(/after 06:00(?::00)? and before 22:00/i);
        if (label === "Outside clinic hours") expect(display).toContain(label);
        for (const hour of ["06", "08", "20", "22"]) expect(display.split(hour + ":00")).toHaveLength(2);
        expect(fresh(input)).toEqual(saved);
      }
    });

  for (const { name, annotated } of [
    { name: "checks a 15-minute lead within one alternative without constraining the other", annotated: false },
    { name: "keeps a 15-minute lead across an intervening clinic annotation", annotated: true }
  ]) it(name, () => {
    const source = "Rinse 10 mL for 30 seconds twice daily 15 minutes before 08:00 or after 17:00";
    const lead = "15 minutes before 08:00 or after 17:00";
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
      actions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" },
        sourceText: source, span: { start: 0, end: source.length },
        args: [{ role: AdviceArgumentRole.Time, text: lead, clockAlternatives: [
          { relation: AdviceRelation.Before, time: "08:00:00", quantity: { value: 15, unit: "min" } },
          { relation: AdviceRelation.After, time: "17:00:00" }
        ] }]
      }]
    };
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { repeat: { ...daily, frequency: 2 } },
      extension: [buildInstructionGraphExtension(graph)!]
    };
    if (!annotated) {
      const hours: CanonicalInstructionGraph = fresh(graph);
      hours.actions[0].args[0].clockAlternatives![0].quantity = { value: 0.25, unit: "h" };
      const alternate = { ...row, extension: [buildInstructionGraphExtension(hours)!] };
      expect(compareDosages([row], [alternate], { mode: "custom", policy: { units: "exact" } }).status)
        .toBe("different");
    }
    const extra = { url: "urn:clinic:round-note", valueString: "First window" };
    if (annotated) {
      const action = row.extension![0].extension!.find(part => part.url === "action")!;
      const argument = action.extension!.find(part => part.url === "argument")!;
      const window = argument.extension!.find(part => part.url === "clockWindowOption")!;
      window.extension!.splice(1, 0, extra);
    }
    for (const input of forms(importCanonicalCourse([row]))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.syntax!.instructionGraph!.actions[0].args.find(a => a.clockAlternatives)?.clockAlternatives)
        .toMatchObject([{ time: "08:00:00", quantity: { value: 15, unit: "min" } }, { time: "17:00:00" }]);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview.match(/08:00/g)).toHaveLength(1);
      expect(preview.match(/17:00/g)).toHaveLength(1);
      if (annotated) {
        const limit = member.syntax!.instructionGraph!.actions[0].args.find(a => a.clockAlternatives)!.clockAlternatives![0];
        expect(limit.windowExtensions).toEqual([extra]);
      }
      for (const clock of ["07:45", "07:50", "07:55", "07:30"]) {
        const rounds = [clock, "18:00"];
        const options = { ...query, limit: 2, frequencyDefaults: { byCode: { BID: rounds }, byFrequency: { "freq:2/d": rounds } } };
        const supply = () => calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: day });
        if (clock === "07:45") {
          const due = ["2027-01-01T07:45:00+00:00", "2027-01-01T18:00:00+00:00"];
          expect(nextDueDoses(input, options)).toEqual(due);
          expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(due);
          expect(supply()).toMatchObject({ totalUnits: 20, unit: "mL" });
        } else {
          const unresolved = expect.objectContaining({ code: "timing-required" });
          expect(() => nextDueDoses(input, options)).toThrowError(unresolved);
          expect(() => nextDueDosesDetailed(input, options)).toThrowError(unresolved);
          expect(supply).toThrowError(unresolved);
        }
      }
    }
  });

  it("honors an early rinse boundary on divided treatment days", () => {
    const parsed = parseSig("Rinse 10 mL for 30 seconds twice daily before 08:00");
    const selected = parsed.meta.canonical.course!.stages[0].administrations[0];
    const member: Member = { ...selected, schedule: { recurrence: { ...daily, frequency: 2, period: 2, frequencyWithinDay: true } } };
    for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
      const rounds = ["07:00", "07:30"];
      const options = { ...query, frequencyDefaults: { byFrequency: { "freq:2/d": rounds } } };
      const due = ["01", "03"].flatMap(d => rounds.map(t => "2027-01-" + d + "T" + t + ":00+00:00"));
      expect(nextDueDoses(input, options)).toEqual(due);
      expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(due);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: day }))
        .toMatchObject({ totalUnits: 20, unit: "mL" });
      const late = { ...query, frequencyDefaults: { byFrequency: { "freq:2/d": ["07:00", "21:00"] } } };
      const unresolved = expect.objectContaining({ code: "timing-required" });
      expect(() => nextDueDoses(input, late)).toThrowError(unresolved);
      expect(() => nextDueDosesDetailed(input, late)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ dosage: input, ...late, durationValue: 2, durationUnit: day })).toThrowError(unresolved);
    }
  });

  it("shares one PRN allowance across generic meal opportunities and a separate clock", () => {
    const member: Member = { ...amount(1), asNeeded: true, schedule: { recurrence: {
      ...daily, anchors: [Q628Event["After Meal"]], clocks: ["22:00:00"] } } };
    const options = { ...query, eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" }, limit: 2 };
    for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
      const due = ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
      expect(nextDueDoses(input, options)).toEqual(due);
      expect(nextDueDosesDetailed(input, options).map(x => x.time)).toEqual(due);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
      const late = { ...options, from: "2027-01-01T21:00:00Z" };
      expect(nextDueDoses(input, late)[0]).toBe("2027-01-01T22:00:00+00:00");
      expect(nextDueDoses(input, { ...late, priorDoseTimes: [due[0]] })[0]).toBe(due[1]);
    }
  });

  it("checks breakfast on expired partial visits only when proving the opening after the admission floor", () => {
    const options = { ...query, eventClock: { CM: "08:00" }, orderedAt: "2027-01-31T00:00:00Z", from: "2027-02-01T00:00:00Z" };
    for (const partial of ["2027-01", "2026", "2027-02"]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 2, clocks: ["08:30:00"],
          courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
        { administrations: [{ ...amount(2), schedule: { recurrence: { anchors: [Q628Event.Breakfast] }, explicitEvents: [partial, "2027-02-04T09:00:00Z"] } }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{ ...amount(6),
          schedule: { recurrence: { ...daily, count: 1, clocks: ["11:00:00"] } } }] }
      ] };
      const expected = ["2027-02-04T09:00:00+00:00"];
      if (partial !== "2027-02") expected.push("2027-02-05T11:00:00+00:00");
      for (const input of forms(course)) {
        const saved = structuredClone(input);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(x => x.time)).toEqual(expected);
        if (partial !== "2027-02") expect(calculateTotalUnits({ ...options, dosage: input,
          from: "2027-02-05T00:00:00Z", durationValue: 1, durationUnit: day }).totalUnits).toBe(6);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("ignores expired partial visits only when proving the opening after the admission floor", () => {
    const options = { ...query, orderedAt: "2027-01-31T00:00:00Z", from: "2027-02-01T00:00:00Z" };
    for (const partial of ["2027-01", "2026", "2027-02"]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 2, clocks: ["08:30:00"],
          courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
        { administrations: [{ ...amount(2), schedule: { explicitEvents: [partial, "2027-02-04T09:00:00Z"] } }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{ ...amount(6),
          schedule: { recurrence: { ...daily, count: 1, clocks: ["11:00:00"] } } }] }
      ] };
      const expected = ["2027-02-04T09:00:00+00:00"];
      if (partial !== "2027-02") expected.push("2027-02-05T11:00:00+00:00");
      for (const input of forms(course)) {
        const saved = structuredClone(input);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(x => x.time)).toEqual(expected);
        if (partial !== "2027-02") expect(calculateTotalUnits({ ...options, dosage: input,
          from: "2027-02-05T00:00:00Z", durationValue: 1, durationUnit: day }).totalUnits).toBe(6);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("counts daily meal lists with selected commas or a trailing lead", () => {
    for (const [tail, times] of [
      ["after breakfast, lunch, dinner", ["08:00", "12:00", "18:00"]],
      ["before breakfast and dinner 30 minutes", ["07:30", "17:30"]],
      ["30 minutes before breakfast and dinner", ["07:30", "17:30"]]
    ] as const) {
      for (const input of views(parseSig("Take 1 tablet every day " + tail))) {
        const repeat = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
        expect(repeat?.frequency).toBe(times.length);
        const options = { ...query, eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" }, limit: times.length };
        expect(nextDueDoses(input, options).map(x => x.slice(11, 16))).toEqual(times);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: day }).totalUnits).toBe(times.length);
      }
    }
  });

  it("preserves a measured lead on an activity phase without coding the phase as exercise", () => {
    for (const phase of ["the end of exercise", "exercise"]) {
      for (const input of views(parseSig("Inhale 2 puffs 30 minutes before " + phase))) {
        const timing = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.activityTiming?.[0];
        expect(timing).toMatchObject({ relation: "before", offset: 30 });
        if (phase === "exercise") expect(timing?.activity.coding?.code).toBeTruthy();
        else {
          expect(timing?.activity.text).toMatch(/end of exercise/i);
          expect(timing?.activity.coding).toBeUndefined();
        }
      }
    }
  });

  it.each(["2027-01-02", "2027-01-02T20:00:00Z"])(
    "charges actual PRN history against a dated opportunity on %s", event => {
      const member: Member = { ...amount(1), asNeeded: true, schedule: {
        explicitEvents: [event], recurrence: { ...daily, clocks: ["20:00:00"] }
      } };
      const later = { ...query, orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T12:00:00Z" };
      for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
        const saved = fresh(input);
        expect(nextDueDoses(input, later)).toEqual(["2027-01-02T20:00:00+00:00"]);
        expect(calculateTotalUnits({ ...later, dosage: input, durationUnit: day, durationValue: 1 }).totalUnits).toBe(1);
        const used = { ...later, priorDoseTimes: ["2027-01-02T08:00:00Z"] };
        expect(nextDueDoses(input, used)).toEqual([]);
        expect(nextDueDosesDetailed(input, used)).toEqual([]);
        expect(calculateTotalUnits({ ...used, dosage: input, durationUnit: day, durationValue: 1 }).totalUnits).toBe(0);
        expect(input).toStrictEqual(saved);
      }
    });

  it("measures the end of a workflow without turning the lead into a course", () => {
    const source = "Take 1 tablet 30 minutes after the end of the dressing change";
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence?.activityTiming).toMatchObject([
        { relation: "after", activity: { text: "end of the dressing change" }, offset: 30 }
      ]);
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/30 minutes after (?:the )?end of the dressing change/i);
      expect(text).not.toContain("for 30 minutes");
    }
  });

  it("keeps a registered morning indication separate from a bare PRN clock", () => {
    const options = { prnReasonMap: { "morning stiffness": { text: "morning stiffness",
      coding: { system: "urn:clinic", code: "STIFF" } } } };
    const parsed = parseSig("Take 1 tablet PRN morning stiffness", options);
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.asNeeded).toBe(true);
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/as needed (?:for )?morning stiffness/i);
    }
    const clock = parseSig("Take 1 tablet PRN morning", options);
    expect(clock.meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
  });

  it("uses optional daily clocks and meals only within the PRN allowance", () => {
    for (const [source, early, late] of [
      ["Take 1 tablet once daily at 08:00 and 20:00 as needed for pain", "08:00", "20:00"],
      ["กิน 1 เม็ด วันละครั้ง เวลา 08:00 และ 20:00 เมื่อปวด", "08:00", "20:00"],
      ["Take 1 tablet once daily before breakfast and dinner as needed for pain", "07:30", "18:00"],
      ["กิน 1 เม็ด วันละครั้ง ก่อนอาหารเช้าและเย็น เมื่อปวด", "07:30", "18:00"]
    ]) {
      for (const input of views(parseSig(source))) {
        const saved = structuredClone(input);
        const options = { ...query, timeZone: "Asia/Bangkok", orderedAt: "2027-01-01T00:00:00+07:00",
          from: "2027-01-01T00:00:00+07:00", limit: 2 };
        const morning = "2027-01-01T" + early + ":00+07:00";
        const next = "2027-01-02T" + early + ":00+07:00";
        expect(nextDueDoses(input, options)).toEqual([morning, next]);
        const later = { ...options, from: "2027-01-01T11:00:00+07:00" };
        expect(nextDueDoses(input, later)).toEqual(["2027-01-01T" + late + ":00+07:00", next]);
        const recorded = { ...later, priorDoseTimes: [morning] };
        expect(nextDueDoses(input, recorded)[0]).toBe(next);
        const detail = nextDueDosesDetailed(input, recorded)[0];
        expect(detail).toMatchObject({ time: next, asNeeded: true, source: { administrationIndex: 0 } });
        expect(detail.administration.schedule?.recurrence?.occurrenceCap).toBeUndefined();
        expect(calculateTotalUnits({ ...options, dosage: input, durationUnit: day, durationValue: 7 }))
          .toMatchObject({ totalUnits: 7, quantityKind: "maximum" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("once daily");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("วันละครั้ง");
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("checks daily PRN frequency and the authored occurrence limit at the same admission", () => {
    for (const [period, periodUnit, max, units, expected] of [
      [1, FhirPeriodUnit.Week, 3, 3, ["04", "05", "06", "11"]],
      [3, FhirPeriodUnit.Hour, 1, 7, ["04", "05", "06", "07"]],
      [1, day, 2, 7, ["04", "05", "06", "07"]]
    ] as const) {
      const occurrenceCap = { period, periodUnit, max };
      const member: Member = { ...amount(1), asNeeded: true, schedule: { recurrence: {
        ...daily, clocks: ["08:00:00", "20:00:00"], occurrenceCap } } };
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member] }] };
      const start = "2027-01-04T00:00:00Z";
      const options = { ...query, from: start, orderedAt: start };
      for (const input of [member, ...forms(course)]) {
        const saved = structuredClone(input);
        const due = expected.map(d => "2027-01-" + d + "T08:00:00+00:00");
        expect(nextDueDoses(input, options)).toEqual(due);
        const details = nextDueDosesDetailed(input, options);
        expect(details.map(d => d.time)).toEqual(due);
        expect(details[0].administration.schedule?.recurrence?.occurrenceCap).toEqual(occurrenceCap);
        expect(calculateTotalUnits({ ...options, dosage: input, durationUnit: day, durationValue: 7 }))
          .toMatchObject({ totalUnits: units, quantityKind: "maximum" });
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("keeps the PRN limit when optimizing a dose range under a separate tablet ceiling", () => {
    const member: Member = {
      kind: "administration", asNeeded: true,
      amounts: [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }],
      limits: [{ scope: "period", amount: { value: 3, unit: "tab" }, period: { value: 1, unit: "d" } }],
      schedule: { recurrence: { ...daily, clocks: ["08:00:00", "20:00:00"],
        occurrenceCap: { period: 1, periodUnit: FhirPeriodUnit.Week, max: 3 } } }
    };
    const start = "2027-01-04T00:00:00Z";
    for (const dosage of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
      const options = { ...query, dosage, from: start, orderedAt: start, durationUnit: day };
      expect(calculateTotalUnits({ ...options, durationValue: 2 }).totalUnits).toBe(4);
      expect(calculateTotalUnits({ ...options, durationValue: 1, priorDoseTimes: ["2027-01-04T07:00:00Z"] }).totalUnits).toBe(0);
    }
  });

  it("partitions the clock and bedtime independently of either breakfast offset", () => {
    const choice = "30 minutes before or 1 hour after breakfast";
    for (const tail of [choice + ", at 2 pm, and at bedtime", "at 2 pm, at bedtime, and " + choice]) {
      for (const input of views(parseSig("Take 1 tablet three times daily: " + tail))) {
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members.map(m => m.schedule?.recurrence?.frequency)).toEqual([2, 1, 1]);
        for (const [i, time] of ["07:30", "09:00"].entries()) {
          const selected = members[i + 1].choice!;
          const options = { ...query, limit: 3, eventClock: { CM: "08:00", HS: "22:00" },
            alternativeChoices: { [selected.groupId]: selected.branchId } };
          expect(nextDueDoses(input, options).map(t => t.slice(11, 16))).toEqual([time, "14:00", "22:00"]);
          expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: day }).totalUnits).toBe(3);
        }
      }
    }
  });

  it("enforces fixed daily counts for equal endpoints and retains a single authored dinner clock", () => {
    for (const maximum of [{ frequencyMax: 1 }, { periodMax: 1 }]) {
      const base = { ...daily, ...maximum };
      for (const input of forms({ kind: "course", stages: [{ administrations: [{ ...amount(1),
        schedule: { recurrence: { ...base, clocks: ["08:00:00", "20:00:00"] } } }] }] })) {
        const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
        expect(() => nextDueDoses(input, query)).toThrowError(conflict);
        expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: day })).toThrowError(conflict);
      }
      for (const input of forms({ kind: "course", stages: [{ administrations: [{ ...amount(1),
        schedule: { recurrence: { ...base, clocks: ["17:30:00"], anchors: [Q628Event["After Dinner"]] } } }] }] })) {
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-01T17:30:00+00:00", "2027-01-02T17:30:00+00:00"]);
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
      }
    }
  });

  const from = "2027-01-03T00:00:00Z";
  it("retains a configured lateral calf definition on the independent second dose", () => {
    const source = "Apply 1 g to the left calf and 2 g to the right";
    for (const definition of [
      { text: "right calf", i18n: { th: "น่องขวาด้านนอก" } },
      { text: "right gastrocnemius", coding: { system: "urn:clinic", code: "calf-r" } }
    ]) {
      const result = parseSig(source, { siteCodeMap: { "right calf": definition } });
      const [left, right] = result.meta.canonical.clauses;
      expect(left.dose).toMatchObject({ value: 1, unit: "g" });
      expect(left.site?.text).toBe("left calf");
      expect(right.dose).toMatchObject({ value: 2, unit: "g" });
      expect(right.site).toMatchObject(definition);
      expect(source.slice(right.site!.range!.start, right.site!.range!.end)).toBe("right");
      expect(result.fhir[1].site?.text).toBe(definition.text);
    }
  });

  it.each(["30 minutes before 8 am", "before 8 am or 8 pm", "before 8 am or before 8 pm"])(
    "retains only the twice-daily cadence for the governed clock phrase %s", tail => {
      const source = "Gargle 10 mL for 30 seconds twice daily " + tail;
      const parsed = parseSig(source);
      for (const input of views(parsed)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 10, unit: "mL" });
        const repeat = member.schedule?.recurrence;
        expect(repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(repeat?.clocks).toBeUndefined();
        expect(repeat?.courseLength).toBeUndefined();
        const action = member.syntax!.instructionGraph!.actions[0];
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
        }));
        const time = action.args.find(a => a.role === AdviceArgumentRole.Time)!;
        expect(time.text).toBe(tail);
        if (tail.startsWith("30")) {
          expect(time).toMatchObject({ relation: AdviceRelation.Before, normalized: "08:00:00",
            quantity: { value: 30, unit: "min" } });
        } else {
          expect(time.clockAlternatives).toMatchObject([
            { relation: AdviceRelation.Before, time: "08:00:00" },
            { relation: AdviceRelation.Before, time: "20:00:00" }
          ]);
        }
      }
    });

  it("checks the actual counted visit start against the preceding course cutoff", () => {
    const options = { ...query, orderedAt: "2027-01-02T08:15:00Z", from: "2027-01-03T08:15:00Z" };
    for (const delayMinutes of [30, 15, 14]) {
      const prior: Member = { ...amount(1), schedule: { recurrence: { ...daily, clocks: ["08:15:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" } } } };
      const visit: Member = { ...amount(2), delayMinutes, schedule: {
        explicitEvents: ["2027-01-03T08:00:00Z"], recurrence: { count: 1 }
      } };
      const next: Member = { ...amount(4), schedule: { recurrence: { ...daily, clocks: ["12:00:00"], count: 1 } } };
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [prior] }, { administrations: [visit] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [next] }
      ] };
      const times = delayMinutes === 14 ? [] :
        [delayMinutes === 15 ? "2027-01-03T08:15:00+00:00" : "2027-01-03T08:30:00+00:00"];
      for (const input of forms(course)) {
        expect(nextDueDoses(input, options)).toEqual(times);
        expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(times);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 2,
          durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(times.length * 2);
      }
    }
  });

  it("charges an early recorded PRN dose against the same local day on a fixed list", () => {
    const member: Member = { ...amount(1), asNeeded: true, schedule: { recurrence: {
      ...daily, clocks: ["20:00:00"] } } };
    for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
      for (const sameDay of [true, false]) {
        const options = { ...query, orderedAt: "2026-12-31T00:00:00Z", from: "2027-01-01T19:56:00Z", limit: 1,
          priorDoseTimes: [sameDay ? "2027-01-01T19:55:00Z" : "2026-12-31T19:55:00Z"] };
        const times = [sameDay ? "2027-01-02T20:00:00+00:00" : "2027-01-01T20:00:00+00:00"];
        expect(nextDueDoses(input, options)).toEqual(times);
        expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(times);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 4,
          durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(sameDay ? 0 : 1);
      }
    }
  });

  it.each([
    [1, "tablet", "tab", "500 mg/125 mg"],
    [1, "tablet", "tab", "500 mg / 125 mg"],
    [1, "tablet", "tab", "500mg/125mg"],
    [1, "tablet", "tab", "500 mg"],
    [2, "capsules", "cap", "250 mg"],
    [1, "tablet", "tab", "500 mg + 125 mg"],
    [5, "mL", "mL", "125 mg/5 mL"],
    [5, "mL", "mL", "125 mg / 5 mL"]
  ] as const)("keeps %i %s as the dose before a product strength (%s, %s)", (value, noun, unit, strength) => {
    const source = "Take " + value + " " + noun + " of " + strength + " twice daily";
    const parsed = parseSig(source);
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.map(a => a.quantity)).toMatchObject([{ value, unit }]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(strength);
      }
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4 * value, unit });
    }
  });

  it.each([
    ["Take 1 tablet of 500/125 mg twice daily", 1, "500/125 mg"],
    ["Take 1 tablet (500 mg) twice daily", 1, "500 mg"],
    ["Take 1 (500 mg) tablet twice daily", 1, "500 mg"],
    ["Take two 250 mg tablets twice daily", 2, "250 mg"],
    ["Take 2 500 mg/125 mg tablets twice daily", 2, "500 mg/125 mg"],
    ["รับประทาน 1 เม็ด (500 มก./125 มก.) วันละ 2 ครั้ง", 1, "500 มก./125 มก."]
  ] as const)("uses only the counted presentation for supply in %s", (source, value, strength) => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].rawText).toContain(strength);
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.map(a => a.quantity)).toMatchObject([{ value, unit: "tab" }]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        // Normalization can space a slash after a dotted abbreviation.
        expect(text.replace(/\s*\/\s*/gu, "/").split(strength)).toHaveLength(2);
      }
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4 * value, unit: "tab" });
    }
  });

  it("keeps a fractional tablet as the dose without converting a standalone mass", () => {
    for (const [amount, value, unit] of [["1/2 tablet of 500 mg", 0.5, "tab"], ["500 mg", 500, "mg"]] as const) {
      for (const input of views(parseSig("Take " + amount + " twice daily"))) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.map(a => a.quantity)).toMatchObject([{ value, unit }]);
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 4 * value, unit });
      }
    }
  });

  it("uses the selected waking event for both the action and the schedule", () => {
    const parsed = parseSig("Gargle 10 mL for 30 seconds after waking");
    const clause = parsed.meta.canonical.clauses[0];
    const frame = clause.instructionGraph!.actions[0];
    const time = frame.args.find(arg => arg.role === AdviceArgumentRole.Time)!;
    expect(time).toMatchObject({ normalized: "WAKE", relation: AdviceRelation.After });
    expect(timeArgumentCoversSingleScheduledEvent(frame, time, clause)).toBe(true);
    expect(timeArgumentCoversSingleScheduledEvent(frame, { ...time, relation: AdviceRelation.Before }, clause)).toBe(false);
    for (const input of views(parsed)) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.match(/after waking/giu)).toHaveLength(1);
    }
  });

  it.each([
    ["the 08:00 dose 30 minutes before breakfast", [false, false]],
    ["the 08:00 dose and hold the dose 30 minutes before breakfast", [true, true]],
    ["the dose 30 minutes before breakfast", [false, true]]
  ] as const)("keeps one measured dose nominal distinct from separate hold targets: %s", (target, held) => {
    const source = "Take 1 tablet at 08:00 and 2 tablets 30 minutes before breakfast. If dizzy, hold " + target + ".";
    for (const input of views(parseSig(source))) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(m => !!m.predicate)).toEqual(held);
      const facts = members.flatMap(m => m.syntax?.instructionGraph?.actions.flatMap(f => f.args) ?? []);
      expect(facts).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, relation: AdviceRelation.Before,
        text: "30 minutes before breakfast", quantity: { value: 30, unit: "min" }
      }));
      expect(facts.some(a => a.role === AdviceArgumentRole.Duration)).toBe(false);
      if (!held[0] && !held[1]) {
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(preview).toContain("hold the 08:00 dose 30 minutes before breakfast");
        expect(preview).not.toContain("before breakfast 30 minutes before breakfast");
      }
    }
  });

  it("retains all three Thai clocks with a registered suffix adjacent to a slash", () => {
    for (const head of ["8 น.", "8น."]) for (const gap of ["", " "]) {
      const parsed = parseSig("รับประทาน 1 เม็ด เวลา " + head + gap + "/20:00/22:00");
      expect(parsed.fhir).toHaveLength(1);
      expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
      expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00", "20:00:00", "22:00:00"]);
    }
  });

  it("normalizes the inflected observation keys while keeping the selected suffix text", () => {
    for (const condition of ["RASH AND ITCHING WORSEN", "rash and itching worsen"]) {
      const parsed = parseSig("Take 1 tablet daily only when " + condition);
      const value = parsed.meta.canonical.clauses[0].clinicalAdjuncts?.condition;
      expect(value).toMatchObject({ kind: "all", conditions: [
        { kind: "state", name: "rash worsens" }, { kind: "state", name: "itching worsens" }
      ] });
    }
  });

  it("checks a timestamped independent visit at its displaced instant exactly once", () => {
    const options = { ...query, orderedAt: "2027-01-02T08:30:00Z", from };
    for (const delayMinutes of [29, 30, 60]) {
      const induction = { ...amount(1), schedule: { recurrence: { ...daily, clocks: ["08:30:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" as const } } } };
      const visit = { ...amount(2), delayMinutes, schedule: { explicitEvents: ["2027-01-03T08:00:00Z"] } };
      for (const input of forms({ kind: "course", stages: [{ administrations: [induction] }, { administrations: [visit] }] })) {
        const expected = delayMinutes === 29 ? [] : ["2027-01-03T" + (delayMinutes === 30 ? "08:30" : "09:00") + ":00+00:00"];
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationUnit: day, durationValue: 1 }).totalUnits).toBe(2 * expected.length);
      }
    }
  });

  it("admits the eligible suffix of an independent list without opening NEXT", () => {
    const options = { ...query, orderedAt: "2027-01-02T00:00:00Z", from, limit: 4 };
    for (const delayMinutes of [0, 29, 30, -30]) {
      const events = ["2027-01-04T09:00:00Z", "2027-01-02T18:00:00Z", "2027-01-02T23:30:00Z"];
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, clocks: ["08:30:00"],
          courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
        { administrations: [{ ...amount(2), delayMinutes, schedule: { explicitEvents: events } }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{ ...amount(6),
          schedule: { recurrence: { ...daily, count: 1, clocks: ["11:00:00"] } } }] }
      ] };
      const expected = [new Date(Date.parse(events[0]) + delayMinutes * 60000).toISOString().slice(0, 19) + "+00:00"];
      if (delayMinutes === 30) expected.unshift("2027-01-03T00:00:00+00:00");
      for (const input of forms(course)) {
        const before = structuredClone(input);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 3, durationUnit: day }).totalUnits)
          .toBe(2 * expected.length);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("settles a finite infusion list at its last admitted start across the cap release hour", () => {
    const start = "2027-01-02T00:00:00Z";
    const options = { ...query, orderedAt: start, from: start, limit: 4 };
    for (const unit of ["mo", "a"]) for (const hour of ["07", "08", "09"]) {
      const yearly = unit === "a";
      const later = (yearly ? "2028-01-02T" : "2027-02-02T") + hour + ":00:00";
      const infusion: Member = { ...amount(250, "mL"), sourceMember: 0,
        limits: [{ scope: "period", amount: { value: 250, unit: "mL" }, period: { value: 1, unit } }],
        schedule: { explicitEvents: ["2027-01-02T08:00:00Z", later + "Z"],
          recurrence: { courseLength: { value: yearly ? 375 : 35, unit: "d", comparator: "~" },
            occurrenceDuration: 12, occurrenceDurationUnit: FhirPeriodUnit.Hour } } };
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: yearly ? 400 : 60, unit: "d" },
        cycleCount: 2, stages: [{ administrations: [infusion] }, { start: { anchor: "previous-phase-next-day" },
          administrations: [{ ...amount(500, "mL"), sourceMember: 1,
            schedule: { recurrence: { ...daily, count: 1, clocks: ["09:00:00"] } } }] }] };
      const expected = ["2027-01-02T08:00:00+00:00"];
      if (hour === "07") expected.push("2027-01-03T09:00:00+00:00");
      else expected.push(later + "+00:00", (yearly ? "2028-01-03" : "2027-02-03") + "T09:00:00+00:00");
      for (const input of forms(course)) {
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(expected);
        for (const durationValue of [2, yearly ? 368 : 33])
          expect(calculateTotalUnits({ ...options, dosage: input, durationValue, durationUnit: day }))
            .toMatchObject({ totalUnits: hour === "07" ? 750 : durationValue === 2 ? 250 : 1000, unit: "mL" });
      }
    }
  });

  it("opens NEXT from admitted infusion occupancy under monthly and yearly limits", () => {
    const options = { ...query, orderedAt: "2027-01-02T00:00:00Z", from };
    for (const unit of ["mo", "a"]) {
      const infusion: Member = { ...amount(250, "mL"), sourceMember: 0,
        limits: [{ scope: "period", amount: { value: 250, unit: "mL" }, period: { value: 1, unit } }],
        schedule: { explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"],
          recurrence: { courseLength: { value: 1, unit: "d", comparator: "~" }, occurrenceDuration: 12,
            occurrenceDurationUnit: FhirPeriodUnit.Hour } } };
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 7, unit: "d" }, cycleCount: 2,
        stages: [{ administrations: [infusion] }, { start: { anchor: "previous-phase-next-day" },
          administrations: [{ ...amount(500, "mL"), sourceMember: 1, schedule: { recurrence: { ...daily, count: 1, clocks: ["09:00:00"] } } }] }] };
      for (const input of forms(course)) {
        expect(nextDueDoses(input, options)).toEqual(["2027-01-03T09:00:00+00:00"]);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: 500, unit: "mL" });
      }
    }
  });

  it("retains an untimed nebulized dose and a quantified repeat lozenge", () => {
    expect(parseSig("Take 1 tablet daily. Nebulize 2.5 mg.").fhir.map(r => r.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 2.5]);
    for (const input of views(parseSig("อมซ้ำ 1 เม็ด หลัง 2 ชั่วโมง"))) {
      const args = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args;
      expect(args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toMatchObject({ value: 1, unit: "tab" });
    }
  });
});

describe("Measured limits, active warnings and lexical techniques", () => {
  it("puts only the adjacent measure on the first alternative and keeps the object intact", () => {
    for (const [measure, value, unit] of [["15 minutes", 15, "min"], ["1 hour", 1, "h"]] as const) {
      const source = "Reinsert the ring " + measure + " before 08:00 or after 17:00";
      for (const input of views(parseSig(source))) {
        const action = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
        const time = action.args.find(arg => arg.role === AdviceArgumentRole.Time)!;
        expect(time.clockAlternatives).toEqual([
          { relation: "before", time: "08:00:00", quantity: { value, unit } },
          { relation: "after", time: "17:00:00" }
        ]);
        expect(time.quantity).toBeUndefined();
        expect(time.text).toBe(measure + " before 08:00 or after 17:00");
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(source);
      }
    }
  });
  it("preserves one active warning when projecting a timed primary procedure", () => {
    const source = "Rinse 10 mL for 30 seconds twice daily before 08:00 or after 17:00. Do not drive";
    const wire = fresh(parseSig(source).fhirNext), saved = structuredClone(wire);
    const r5 = fresh(toFhirR5Dosages(wire));
    expect(r5[0].additionalInstruction?.map(row => row.text)).toEqual(["Do not drive"]);
    for (const input of [wire, r5]) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["rinse", "drive"]);
      const rounds = ["07:00", "18:00"];
      const options = { ...query, limit: 2, frequencyDefaults: { byCode: { BID: rounds }, byFrequency: { "freq:2/d": rounds } } };
      expect(nextDueDoses(input, options).map(x => x.slice(11, 16))).toEqual(rounds);
      expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
    expect(wire).toStrictEqual(saved);
  });
  it("keeps oral technique for affirmative and prohibited doubling without changing neutral doubling", () => {
    for (const lead of ["", "ห้าม"]) for (const verb of ["กิน", "รับประทาน", ""]) {
      const parsed = parseSig(lead + verb + "เพิ่มเป็นสองเท่า");
      for (const input of views(parsed)) {
        const action = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
        expect(action.predicate.lemma).toBe("double");
        expect(action.polarity === "negate").toBe(Boolean(lead));
        const components = action.predicate.semanticComponents!;
        expect(components.find(c => c.role === "operation")?.coding.code).toBe("1305003");
        expect(components.find(c => c.role === "technique")?.coding.code).toBe(verb ? "26643006" : undefined);
      }
    }
    const symptoms = parseSig("Contact the clinic if you experience double vision");
    const graph = symptoms.meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.actions.some(a => a.predicate.lemma === "double")).toBe(false);
  });
});

describe("independent held-dose evidence and unresolved openings", () => {
  it("identifies the hold in the later phase on every unresolved target", () => {
    const source = "Take 1 tablet for 2 days then take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at bedtime. Hold both doses if dizzy.";
    const parsed = parseSig(source);
    const ranges = parsed.meta.canonical.clauses.flatMap(c => c.clinicalAdjuncts?.conditionTarget?.sourceActionRanges ?? []);
    expect(ranges.length).toBeGreaterThan(0);
    for (const range of ranges) expect(source.slice(range.start, range.end)).toBe("Hold both doses");
    const members = parsed.meta.canonical.course!.stages[1].administrations;
    expect(members).toHaveLength(3);
    expect(members.every(m => !m.predicate && m.amounts?.[0].quantity?.value === 1)).toBe(true);
  });
  it("keeps a two-day pause independently of the unresolved end of dialysis", () => {
    const source = "Take 1 tablet daily at 08:00 for 2 doses, then stop for 2 days, then take 2 tablets daily starting at the end of dialysis";
    for (const input of views(parseSig(source))) {
      const step = importCanonicalCourse(input).stages[1];
      expect(step.start).toMatchObject({ anchor: "previous-phase-end", displacement: { value: 2, unit: "d" } });
      expect(step.administrations[0].phaseStart).toMatchObject({ anchor: "unresolved", description: "starting at the end of dialysis" });
      expect(step.administrations[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("2 days after the end of the previous phase");
      expect(text).toContain("end of dialysis");
      expect(() => nextDueDoses(input, query)).toThrow(/RelativeTime|unresolved|timing/i);
    }
  });
});

describe("typed primary procedure limits across round shapes", () => {
  it.each([
    { tail: "once daily 15 minutes before 08:00", valid: ["07:45"], invalid: ["07:55"] },
    { tail: "once daily 15 minutes after 08:00", valid: ["08:15"], invalid: ["08:05"] },
    { tail: "twice daily 15 minutes before 08:00 and after 17:00", valid: ["07:45", "18:00"], invalid: ["07:55", "18:00"] }
  ])("uses the selected lead for $tail", ({ tail, valid, invalid }) => {
    for (const input of views(parseSig("Rinse 10 mL for 30 seconds " + tail))) {
      for (const rounds of [valid, invalid]) {
        const options = { ...query, limit: rounds.length, frequencyDefaults: { byCode: { QD: rounds, BID: rounds },
          byFrequency: { ["freq:" + rounds.length + "/d"]: rounds } } };
        const supply = () => calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day });
        if (rounds === valid) {
          const due = valid.map(clock => "2027-01-01T" + clock + ":00+00:00");
          expect(nextDueDoses(input, options)).toEqual(due);
          expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(due);
          expect(supply()).toMatchObject({ totalUnits: 10 * valid.length, unit: "mL" });
        } else {
          const unresolved = expect.objectContaining({ code: "timing-required" });
          expect(() => nextDueDoses(input, options)).toThrowError(unresolved);
          expect(() => nextDueDosesDetailed(input, options)).toThrowError(unresolved);
          expect(supply).toThrowError(unresolved);
        }
      }
    }
  });
});

describe("cycle pauses after accepted administrations", () => {
  it.each([46, 0])("separates stage cutoff from a %s-hour administration", hours => {
    const member = (branchId: string, value: number, unit: string, duration: number) => ({
      kind: "administration" as const, amounts: [{ quantity: { value, unit } }],
      choice: { groupId: "plan", branchId: "A", nested: { groupId: "branch", branchId } },
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["09:00:00"],
        ...(duration ? { occurrenceDuration: duration, occurrenceDurationUnit: FhirPeriodUnit.Hour } : {}) } }
    });
    const day = (value: number) => ({ anchor: "treatment-day-start" as const, displacement: { value, unit: "d" } });
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 14, unit: "d" }, cycleCount: 2, stages: [
      { start: day(0), end: day(1), administrations: [member("infusion", 500, "mL", hours)] },
      { start: day(1), end: day(2), administrations: [member("oral", 1, "tab", 0)] }
    ] };
    const text = formatSig(course, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("500 mL once daily at 9:00 am");
    expect(text).toContain("1 tablet once daily at 9:00 am");
    if (hours) {
      expect(text).toContain("over 46 hours");
      // The oral branch still has its own valid day 3–14 break.
      expect(text).not.toContain("No doses on days 2–14");
      expect(text.match(/No doses on days 3–14/g)).toHaveLength(1);
      expect(text).toContain("(2): No doses on days 3–14");
    } else {
      expect(text).toContain("No doses on days 2–14");
      expect(text).toContain("No doses on days 3–14");
    }
  });
});

// Independent openings during shared-count treatment courses.
const day = FhirPeriodUnit.Day;
const orderedAt = "2027-01-02T00:00:00Z";
const daily = { frequency: 1, period: 1, periodUnit: day };
const amounts = (value: number) => [{ quantity: { value, unit: "tab" } }];
type Member = CanonicalCourse["stages"][number]["administrations"][number];
const induction = (count: number): Member => ({
  kind: "administration", amounts: amounts(1),
  schedule: { recurrence: { ...daily, clocks: ["08:00:00"], sharedCount: { groupId: "induction", count },
    courseLength: { value: 1, unit: "d", comparator: "~" } } }
});
const appointment = (date: number): Member => ({
  kind: "administration", amounts: amounts(2), schedule: { explicitEvents: [`2027-01-0${date}T09:00:00Z`] }
});
const once = (amount: number, hour: number): Member => ({
  kind: "administration", amounts: amounts(amount),
  schedule: { recurrence: { ...daily, clocks: [hour + ":00:00"], count: 1 } }
});

function check(course: CanonicalCourse, from: number, days: number, points: [string, number][], unresolved: boolean | "waiting") {
  const original = structuredClone(course);
  const projected = projectCanonicalCourse(course);
  const options = { orderedAt, from: `2027-01-0${from}T00:00:00Z`, timeZone: "UTC", limit: 10 };
  for (const input of [course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
    const before = structuredClone(input);
    expect(nextDueDoses(input, options)).toEqual(points.map(([time]) => time));
    expect(nextDueDosesDetailed(input, options).map(item =>
      [item.time, item.administration.amounts?.[0].quantity?.value])).toEqual(points);
    const total = calculateTotalUnits({ dosage: input, ...options, durationValue: days, durationUnit: day });
    expect(total).toMatchObject({ totalUnits: points.reduce((sum, [, quantity]) => sum + quantity, 0), unit: "tab" });
    if (unresolved === "waiting") expect(total.explanation).toContain("waiting for its predecessor");
    else if (unresolved) {
      expect(total.explanation).toContain("independently dated appointments");
      expect(total.explanation).toContain("depend on an uncertain course end were not counted");
    }
    else expect(total.explanation ?? "").not.toContain("were not counted");
    expect(input).toStrictEqual(before);
  }
  expect(course).toStrictEqual(original);
}

it("keeps an absolute appointment beyond an unproved shared induction", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(2)] }, { administrations: [once(4, 20)] },
    { administrations: [appointment(5)] }
  ] }, 5, 1, [["2027-01-05T09:00:00+00:00", 2]], true);
});

it("keeps an independent restart without completing a mixed predecessor", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(2)] }, { administrations: [appointment(4), once(4, 20)] },
    { start: { anchor: "treatment-start", displacement: { value: 4, unit: day } }, administrations: [once(3, 10)] }
  ] }, 4, 3, [["2027-01-04T09:00:00+00:00", 2], ["2027-01-06T10:00:00+00:00", 3]], true);
});

it("keeps a dependent next day closed even after an independent appointment", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(2)] }, { administrations: [appointment(4), once(4, 20)] },
    { start: { anchor: "previous-phase-next-day" }, administrations: [once(3, 10)] }
  ] }, 4, 3, [["2027-01-04T09:00:00+00:00", 2]], true);
});

it("keeps the dependent clock and one appointment when the shared count completes", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(1)] }, { administrations: [once(4, 20)] },
    { administrations: [appointment(5)] }
  ] }, 2, 6, [["2027-01-02T08:00:00+00:00", 1], ["2027-01-02T20:00:00+00:00", 4],
    ["2027-01-05T09:00:00+00:00", 2]], false);
});

it("retains a later visit after an explicit next-day dependency", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(2)] },
    { start: { anchor: "previous-phase-next-day" }, administrations: [once(4, 20)] },
    { administrations: [appointment(5)] }
  ] }, 5, 1, [["2027-01-05T09:00:00+00:00", 2]], true);
});

it("resolves a date at its own clock and leaves a separate timestamp intact", () => {
  check({ kind: "course", stages: [
    { administrations: [induction(2)] },
    { administrations: [{ ...appointment(4), schedule: {
      explicitEvents: ["2027-01-04", "2027-01-05T10:00:00Z"], recurrence: { clocks: ["09:00:00"] }
    } }, once(4, 17)] }
  ] }, 4, 2, [["2027-01-04T09:00:00+00:00", 2], ["2027-01-05T10:00:00+00:00", 2]], true);
});

it("admits an independent visit while a same-stage successor is still waiting", () => {
  check({ kind: "course", stages: [
    { administrations: [{ ...induction(2), sourceMember: 0 },
      { ...once(3, 20), sourceMember: 1, phasePredecessors: [0] }] },
    { administrations: [appointment(4), once(4, 17)] }
  ] }, 4, 1, [["2027-01-04T09:00:00+00:00", 2]], "waiting");
});

it("keeps earlier records in rolling limits without spending a delayed phase's two doses", () => {
  const course: CanonicalCourse = { kind: "course", stages: [
    { administrations: [{ kind: "administration", amounts: amounts(1), delayMinutes: 30,
      schedule: { recurrence: { count: 2 } },
      limits: [{ scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 24, unit: "h" } }] }] },
    { administrations: [once(4, 20)] }
  ], cycleInterval: { value: 7, unit: "d" }, cycleCount: 2 };
  const projected = projectCanonicalCourse(course);
  for (const input of [course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
    for (const times of [["08:20"], ["08:15", "08:20"]]) {
      const options = { orderedAt: "2027-01-02T08:00:00Z", from: "2027-01-02T08:25:00Z", timeZone: "UTC",
        priorDoseTimes: times.map(time => "2027-01-02T" + time + ":00Z"), limit: 5 };
      const expected = ["2027-01-09T08:30:00+00:00"];
      if (times.length === 1) expected.unshift("2027-01-02T08:30:00+00:00");
      expect(nextDueDoses(input, options)).toEqual(expected);
      expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual(expected);
    }
  }
});

it("does not spend the delayed count when the rolling limit still allows one tablet", () => {
  const course: CanonicalCourse = { kind: "course", stages: [
    { administrations: [{ kind: "administration", amounts: amounts(1), delayMinutes: 30,
      schedule: { recurrence: { count: 2 } },
      limits: [{ scope: "period", amount: { value: 3, unit: "tab" }, period: { value: 24, unit: "h" } }] }] },
    { administrations: [once(4, 20)] }
  ], cycleInterval: { value: 7, unit: "d" }, cycleCount: 2 };
  const projected = projectCanonicalCourse(course);
  const options = { orderedAt: "2027-01-02T08:00:00Z", from: "2027-01-02T08:25:00Z", timeZone: "UTC",
    priorDoseTimes: ["2027-01-02T08:15:00Z", "2027-01-02T08:20:00Z"], limit: 5 };
  const expected = ["2027-01-02T08:30:00+00:00", "2027-01-09T08:30:00+00:00"];
  for (const input of [course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
    expect(nextDueDoses(input, options)).toEqual(expected);
    expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual(expected);
  }
});

describe("Relative clock limits on an explicitly quantified action", () => {
  it.each([
    ["Before 8 am or 8 pm, gargle 5 mL for 30 seconds.", "mL", 5, 2],
    ["Before 8 am or before 8 pm, gargle 5 mL for 30 seconds.", "mL", 5, 2],
    ["Before 8 am, gargle 5 mL for 30 seconds.", "mL", 5, 1],
    ["30 minutes before 8 am, gargle 5 mL for 30 seconds.", "mL", 5, 1],
    ["Before 8 am or 8 pm, take 1 tablet.", "tab", 1, 2],
    ["Gargle 5 mL for 30 seconds before 8 am or 8 pm.", "mL", 5, 2],
    ["Before 8 am or 8 pm, rinse 5 mL for 30 seconds.", "mL", 5, 2],
    ["Gargle 5 mL for 30 seconds before 8 am.", "mL", 5, 1],
    ["Take 1 tablet before 8 am.", "tab", 1, 1],
    ["Before 08:00, rinse 5 mL for 30 seconds.", "mL", 5, 1],
    ["ก่อน 8 น. หรือ 20 น. บ้วนปาก 5 มล. นาน 30 วินาที", "mL", 5, 2],
    ["บ้วนปาก 5 มล. นาน 30 วินาที ก่อน 8 น. หรือ 20 น.", "mL", 5, 2],
    ["Gargle 5 mL for 30 seconds 15 minutes before 8 am.", "mL", 5, 1]
  ] as const)("keeps the clock with its governor in %s", (source, unit, value, count) => {
    for (const input of views(parseSig(source))) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value, unit } }]);
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      const action = member.syntax?.instructionGraph?.actions[0];
      const arg = action?.args.find(item => item.role === AdviceArgumentRole.Time);
      if (count === 2) expect(arg?.clockAlternatives).toMatchObject([
        { relation: AdviceRelation.Before, time: "08:00:00" },
        { relation: AdviceRelation.Before, time: "20:00:00" }
      ]);
      else expect(arg).toMatchObject({ relation: AdviceRelation.Before, normalized: "08:00:00" });
      expect(nextDueDoses(input, query)).toEqual([]);
      if (source.indexOf("15 minutes") >= 0) expect(arg?.quantity).toMatchObject({ value: 15, unit: "min" });
      if (source.startsWith("30 minutes")) expect(arg?.quantity).toMatchObject({ value: 30, unit: "min" });
      if (unit === "mL") expect(action?.args.find(item => item.role === AdviceArgumentRole.Duration)?.quantity)
        .toMatchObject({ value: 30, unit: "s" });
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/before (?:0?8:00|8 am)/i);
      expect(text).not.toMatch(/use 8\b|8 mL|8 tablets/i);
    }
  });
});

describe("Clinical clock, guard and laterality ownership", () => {
  it.each([
    ["รับประทาน 1 เม็ด เวลา 08:00/20นาฬิกา", ["08:00:00", "20:00:00"]],
    ["รับประทาน 1 เม็ด เวลา ๒๐นาฬิกา", ["20:00:00"]],
    ["รับประทาน 1 เม็ด เวลา 08:00/๒๐นาฬิกา", ["08:00:00", "20:00:00"]]
  ] as const)("reads complete clock operands in %s", (source, clocks) => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].site).toBeUndefined();
    for (const input of views(parsed)) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence?.clocks).toEqual(clocks);
      expect(nextDueDoses(input, { ...query, limit: clocks.length })).toEqual(
        clocks.map(clock => "2027-01-01T" + clock + "+00:00"));
    }
  });

  it("uses the effective coding system of the configured eye to inherit the anatomical head", () => {
    for (const coding of [{ code: "local-left" }, { code: "local-left", system: "http://snomed.info/sct" }]) {
      const parsed = parseSig("Instill 1 drop in left eye and right 2 drops daily", {
        siteCodeMap: { "left eye": { text: "left eye", coding } }
      });
      const [left, right] = parsed.meta.canonical.clauses;
      expect(left.dose).toMatchObject({ value: 1, unit: "drop" });
      expect(left.site?.coding?.code).toBe("local-left");
      expect(right.dose).toMatchObject({ value: 2, unit: "drop" });
      expect(right.site?.coding?.code).toBe("1290032005");
    }
  });

  it.each(["If rash then call your doctor", "If rash, then call your doctor"])(
    "keeps the link separate from the registered condition in %s", source => {
      for (const input of views(parseSig(source))) {
        const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(graph.actions[0].predicate.lemma).toBe("call");
        expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0,
          condition: { text: "rash", coding: { code: "271807003" } } }]);
      }
    });

  it.each(["before 08:00 or 17:00", "before 08:00 or before 17:00"])(
    "keeps the two reinsert limits as alternatives in %s", phrase => {
      for (const input of views(parseSig("Reinsert the ring " + phrase))) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule).toBeUndefined();
        const action = member.syntax!.instructionGraph!.actions[0];
        expect(action.predicate.lemma).toBe("reinsert");
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Time)?.clockAlternatives).toEqual([
          { relation: "before", time: "08:00:00" }, { relation: "before", time: "17:00:00" }
        ]);
      }
    });
});

describe("Selected clock and repeat boundaries", () => {
  it.each([
    ["Instill 1 drop into the right eye now, then repeat 2 drops every 8 hours", "right eye"],
    ["Instill 1 drop into the right eye now, then repeat 2 drops in the left eye every 8 hours", "left eye"]
  ])("keeps an independent repeated dose in %s", (source, site) => {
    for (const input of views(parseSig(source))) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const [now, repeat] = course.stages.map(s => s.administrations[0]);
      expect(now.amounts).toMatchObject([{ quantity: { value: 1, unit: "drop" } }]);
      expect(repeat.amounts).toMatchObject([{ quantity: { value: 2, unit: "drop" } }]);
      expect(repeat.schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/1 drop[^.]*right eye/i);
      expect(en.slice(en.indexOf("2 drops"))).toContain(site);
    }
  });

  it.each(["take 1 tablet", "gargle 5 mL for 30 seconds"])(
    "never turns a prohibition into a positive dose of eight for %s", directive => {
      for (const input of views(parseSig("Before 8 am or 8 pm, do not " + directive + "."))) {
        const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.length ?? 0).toBe(0);
        const [action] = members[0].syntax!.instructionGraph!.actions;
        expect(action.polarity).toBe("negate");
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity?.value)
          .toBe(directive.startsWith("take") ? 1 : 5);
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Time)?.clockAlternatives)
          .toMatchObject([{ relation: "before", time: "08:00:00" }, { relation: "before", time: "20:00:00" }]);
        expect(nextDueDosesDetailed(input, query)).toEqual([]);
      }
    });

  it.each(["Before 8 am, take 1 tablet and after 9 pm, take 2 tablets.",
    "Before 8 am, take 1 tablet and after 9 pm take 2 tablets."])(
    "binds each separate relative clock to its own amount in %s", source => {
      for (const input of views(parseSig(source))) {
        const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
        expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
        expect(members.map(m => m.syntax?.instructionGraph?.actions[0]?.args.find(arg =>
          arg.role === AdviceArgumentRole.Time))).toMatchObject([
          { relation: "before", normalized: "08:00:00" }, { relation: "after", normalized: "21:00:00" }
        ]);
        for (const member of members) expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      }
    });

  it("keeps the early clock exact only when no relative governor was supplied", () => {
    for (const input of views(parseSig("8 am, take 1 tablet."))) {
      const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1]);
      expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2027-01-01T08:00:00+00:00"]);
    }
    for (const input of views(parseSig("Before 10 am, give 0.5 mL every day."))) {
      const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([0.5]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(members[0].syntax?.instructionGraph?.actions[0].args).toContainEqual(
        expect.objectContaining({ role: "time", relation: "before", normalized: "10:00:00" }));
    }
  });
});

describe("Independent component timing and supplied wording", () => {
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const system = "http://snomed.info/sct";
  const variants = (row: FhirDosage) => {
    const course = importCanonicalCourse([row]);
    return [course, [fresh(row)], fresh(projectCanonicalCourse(course).fhirNext)];
  };

  it("keeps the measured lead on the selected primary when WAKE alone supplies the event", () => {
    for (const measured of [true, false]) {
      const source = measured ? "Take 1 tablet 30 minutes after waking" : "Take 1 tablet after waking";
      const graph: CanonicalInstructionGraph = {
        sourceLocale: "en", sourceText: source, primaryAdministrationSpan: { start: 0, end: 4 },
        primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
        actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "take", display: "Take",
          semanticClass: "administration" }, sourceText: source, span: { start: 0, end: source.length },
          args: [{ role: AdviceArgumentRole.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" } },
            { role: AdviceArgumentRole.Time, text: "waking", normalized: "WAKE", relation: AdviceRelation.After,
              quantity: measured ? { value: 30, unit: "min" } : undefined }] }]
      };
      for (const input of variants({ ...tablet, method: { text: "Take" },
        timing: { repeat: { when: [EventTiming.Wake] } }, extension: [buildInstructionGraphExtension(graph)!] })) {
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(text.match(/1 tablet/gi)).toHaveLength(1);
        expect(text.match(/after waking/gi)).toHaveLength(1);
        if (measured) expect(text).toContain("30 minutes after waking");
        else expect(text).not.toContain("30 minutes");
      }
    }
  });

  it("requires a direct call to name the registered wound finding even when the broader code matches", () => {
    for (const name of ["itching", "wound itch", "wound itching"]) {
      const source = "If " + name + ", call the clinic", start = source.indexOf("call");
      const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
        actions: [{ force: AdviceForce.Instruction, sourceText: source.slice(start),
          span: { start, end: source.length }, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
          args: [{ role: AdviceArgumentRole.Object, text: "the clinic" }] }],
        relations: [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: start - 2 },
          condition: { role: AdviceArgumentRole.Condition, text: "", coding: { system, code: "418363000",
            display: "Wound itching" } } }] };
      for (const input of variants({ ...tablet, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
        additionalInstruction: [{ text: source, _text: withPrimitiveTranslation(undefined, "en", source) }],
        extension: [buildInstructionGraphExtension(graph)!] })) {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.match(/call the clinic/gi)).toHaveLength(1);
        expect(en.match(/if wound itch(?:ing)?\b/gi)).toHaveLength(1);
        if (name === "itching") expect(en).toContain("If itching, call the clinic");
      }
    }
  });

  it("shows both comparisons once for an authored uppercase OR and adds missing thresholds", () => {
    for (const label of ["SBP < 90 mmHg OR pulse < 50 bpm", "low pressure or low pulse"]) {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "",
        actions: [{ force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call",
          semanticClass: "communication" }, sourceText: "", span: { start: 0, end: 0 }, args: [] }],
        relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If " + label,
          condition: { operator: "any", operands: [
            { role: AdviceArgumentRole.Condition, text: "SBP", measurement: { kind: "measurement",
              name: "SBP", operation: "lt", value: 90, unit: "mmHg", text: "SBP < 90 mmHg" } },
            { role: AdviceArgumentRole.Condition, text: "pulse", measurement: { kind: "measurement",
              name: "pulse", operation: "lt", value: 50, unit: "bpm", text: "pulse < 50 bpm" } }
          ] } }] };
      for (const input of variants({ ...tablet, extension: [buildInstructionGraphExtension(graph)!] })) {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.match(/SBP < 90 mmHg or pulse < 50 bpm/gi)).toHaveLength(1);
        expect(en.match(/90 mmHg/g)).toHaveLength(1);
        expect(en.match(/50 bpm/g)).toHaveLength(1);
      }
    }
  });

  it("retains the first recurring evening position beside an independent breakfast choice", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast at 20:00, " +
      "then increase only the 20:00 dose to 2 tablets daily for 7 days";
    for (const input of views(parseSig(source))) {
      const [first, second] = importCanonicalCourse(input).stages;
      const meal = first.administrations.find(a => a.choice)!.choice!;
      const detailed = nextDueDosesDetailed(input, { ...query, eventClock: { CM: "08:00" },
        alternativeChoices: { [meal.groupId]: meal.branchId } });
      expect(detailed.map(d => [d.time, d.administration.amounts?.[0].quantity?.value])).toEqual([
        ["2027-01-01T07:30:00+00:00", 1], ["2027-01-01T20:00:00+00:00", 1],
        ["2027-01-02T07:30:00+00:00", 1], ["2027-01-02T20:00:00+00:00", 1]
      ]);
      const replacement = second.administrations.find(a => a.schedule?.recurrence?.clocks?.[0] === "20:00:00")!;
      expect(replacement.amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
      expect(replacement.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });

  it("applies the unresolved dialysis pause to its own member while the visit retains its date", () => {
    const source = "Take 1 tablet daily at 08:00 for 2 doses, then stop for 2 days, " +
      "then take 2 tablets daily starting at the end of dialysis and take 3 tablets on 10 January 2027 at 07:00";
    for (const input of views(parseSig(source))) {
      const [event, visit] = importCanonicalCourse(input).stages[1].administrations;
      expect(event).toMatchObject({ onsetReference: "previous-phase-end", onsetDays: 2,
        phaseStart: { anchor: "unresolved", description: "starting at the end of dialysis" },
        amounts: [{ quantity: { value: 2 } }] });
      expect(visit.onsetReference).toBeUndefined();
      expect(visit.schedule?.explicitEvents).toEqual(["2027-01-10"]);
      expect(visit.amounts?.[0].quantity?.value).toBe(3);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("2 days after the end of the previous phase");
      expect(text).toContain("end of dialysis");
    }
  });

  it("coalesces aliases at execution precision while retaining genuinely different millisecond positions", () => {
    for (const tail of ["08:00:00.1232", "08:00:00.1241"]) for (const input of variants({ ...tablet,
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00.1231", tail] } } })) {
      if (tail === "08:00:00.1241") {
        expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
      } else {
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
          "2027-01-01T08:00:00.123+00:00", "2027-01-02T08:00:00.123+00:00"
        ]);
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
      }
    }
  });
});

describe("Authored terminology and clinical display qualifications", () => {
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const system = "http://snomed.info/sct";

  it("keeps the selected English wording of a wound indication ahead of its stock alias", () => {
    for (const display of ["Wound itching", "Itching"]) {
      const wire = { step: [{ component: [{ ...tablet, asNeeded: true, asNeededFor: [{ text: "คันแผล",
        coding: [{ system, code: "418363000", display,
          _display: withPrimitiveTranslation(undefined, "en-GB", "Itching around the wound") }] }] }] }] };
      const course = importCanonicalCourse(wire);
      for (const input of [wire, course, fresh(projectCanonicalCourse(course).fhir)]) {
        const wording = formatSig(input, "long", { locale: "en-GB", realizationMode: "normalized" });
        if (display === "Wound itching") expect(wording).toContain("Itching around the wound");
        else expect(wording).toContain("wound itching");
      }
    }
  });

  it("preserves the placement qualifier on a coded forearm and reports missing Thai wording", () => {
    for (const display of ["Left forearm", "Left forearm at the blue mark"]) {
      const wire = { step: [{ component: [{ ...tablet, site: { concept: { coding: [
        { system, code: "66480008", display }
      ] } } }] }] };
      const course = importCanonicalCourse(wire);
      for (const input of [wire, course, fresh(projectCanonicalCourse(course).fhir)]) {
        const qualified = display !== "Left forearm";
        expect(hasUntranslatedText(input, "th")).toBe(qualified);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toMatch(/left forearm/i);
        if (qualified) expect(en).toContain("at the blue mark");
      }
    }
  });

  it("distinguishes a clinic dosing day from an ordinary translated day", () => {
    for (const label of ["day", "clinic dosing day"]) {
      const wire = { step: [{ component: [{ ...tablet, safety: { doseLimit: [{
        scope: "period" as const, valueQuantity: { value: 4, unit: "tablet" },
        period: { value: 1, unit: "day", code: "d", system: "http://unitsofmeasure.org",
          _unit: withPrimitiveTranslation(undefined, "en", label) }
      }] } }] }] };
      const course = importCanonicalCourse(wire);
      for (const input of [wire, course, fresh(projectCanonicalCourse(course).fhir)]) {
        expect(hasUntranslatedText(input, "th")).toBe(label !== "day");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("1 " + label);
      }
    }
  });

  it("separates translated infusion endpoints while keeping the abbreviated range compact", () => {
    for (const [unit, expanded] of [["min", true], ["minutos", true], ["min", false]] as const) {
      const endpoint = (value: number) => ({ value, code: "min", unit,
        _unit: expanded ? withPrimitiveTranslation(undefined, "en", "minutes") : undefined });
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 100, unit: "mL" } }], method: { text: "Infuse" },
        schedule: { recurrence: { count: 1, occurrenceDuration: 15, occurrenceDurationMax: 30,
          occurrenceDurationUnit: FhirPeriodUnit.Minute, occurrenceDurationRange: { low: endpoint(15), high: endpoint(30) } } }
      }] }] };
      const projected = projectCanonicalCourse(course);
      for (const input of [course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
        const short = formatSig(input, "short", { locale: "en", realizationMode: "normalized" });
        expect(short).toContain(expanded ? "over 15 minutes-30 minutes" : "over15min-30min");
        expect(short).toContain("100 mL");
      }
    }
  });

  it("keeps both conjunctive limits without promoting the first hour to a dose", () => {
    for (const input of views(parseSig("Before 8 am and before 8 pm, gargle 5 mL for 30 seconds."))) {
      const members = importCanonicalCourse(input).stages.flatMap(step => step.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 5, unit: "mL" } }]);
      const action = members[0].syntax!.instructionGraph!.actions[0];
      expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject([
        { relation: "before", normalized: "08:00:00" }, { relation: "before", normalized: "20:00:00" }
      ]);
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
    }
  });
});

describe("Ownership of procedure cadence and bounded clocks", () => {
  it.each([
    "repeat 2 blood tests every 6 hours",
    "repeat blood pressure measurement every 6 hours",
    "measure blood pressure every 6 hours",
    "repeat 2 lab tests every 6 hours for 2 days",
    "repeat 2 tests twice daily"
  ])("keeps the medication immediate and the follow-up intact for %s", procedure => {
    for (const input of views(parseSig("Take 1 tablet now, then " + procedure))) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const dose = course.stages[0].administrations[0];
      expect(dose.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      const { provenance, ...timing } = dose.schedule?.recurrence ?? {};
      expect(timing).toEqual({ anchors: ["IMD"] });
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("immediately");
      expect(en).toContain(procedure.split(/ every | twice /)[0]);
      expect(en).toContain(procedure.includes("twice") ? "twice daily" : "every 6 hours");
      expect(en).not.toMatch(/at (?:every|twice)/);
      if (procedure.includes("for 2 days")) expect(en).toContain("for 2 days");
    }
  });

  it.each(["2 tablets", "2 more tablets", "2 additional tablets"])(
    "charges the selected second amount in repeat %s", amount => {
      for (const input of views(parseSig("Take 1 tablet now, repeat " + amount + " every 6 hours"))) {
        const course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(2);
        expect(course.stages[1].administrations[0].amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-01T00:00:00+00:00", "2027-01-01T06:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(31);
      }
    }
  );

  it.each([
    "Take 1 tablet at 8 pm to 10 pm",
    "Take 1 tablet at 8 pm-10 pm",
    "Take 1 tablet at 8 p.m.-10 p.m.",
    "Take 1 tablet at 20:00–22:00",
    "รับประทาน 1 เม็ด เวลา ๒๐นาฬิกา ถึง ๒๒นาฬิกา",
    "รับประทาน 1 เม็ด เวลา 20นาฬิกา-22นาฬิกา"
  ])("does not infer two administrations from the bounds of %s", source => {
    for (const input of views(parseSig(source))) {
      const dose = importCanonicalCourse(input).stages[0].administrations[0];
      const { provenance, ...timing } = dose.schedule?.recurrence ?? {};
      expect(timing).toEqual({ clockWindow: { start: "20:00:00", end: "22:00:00", endInclusive: true } });
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("between 20:00 and 22:00");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("20:00–22:00");
    }
  });

  it.each([
    ["Take 1 tablet daily at 20:00-22:00", 7],
    ["Take 1 tablet every hour at 8 pm to 10 pm", 21],
    ["Take 1 tablet at 8 pm and 10 pm", 14],
    ["รับประทาน 1 เม็ด เวลา ๒๐นาฬิกา/๒๒นาฬิกา", 14],
    ["Take 1 tablet at 8 pm and 2 tablets at 10 pm", 21]
  ] as const)("respects the authored cadence or list in %s", (source, total) => {
    for (const input of views(parseSig(source))) {
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(total);
    }
  });

  it("preserves a choice between two clocks", () => {
    for (const input of views(parseSig("Take 1 tablet at 8 pm or 10 pm"))) {
      expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    }
  });
});

describe("Local monitoring and repeated administrations", () => {
  it.each([
    ["then have 2 blood tests every 6 hours for 3 days", "2 blood tests"],
    ["then check blood pressure every 6 hours for 3 days", "blood pressure"],
    ["then monitor blood pressure every 6 hours", "blood pressure"],
    ["then monitor for bleeding every 6 hours", "bleeding"]
  ])("keeps a separate procedure in %s", (clause, object) => {
    for (const input of views(parseSig("Take 1 tablet now, " + clause))) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain(object + " every 6 hours");
      expect(en).not.toMatch(/then;/i);
      if (clause.includes("3 days")) expect(en).toContain("every 6 hours for 3 days");
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
    }
  });

  it("keeps the recurring check between two medication orders", () => {
    const source = "Take 1 tablet now, then check blood pressure every 6 hours, then take 2 tablets daily";
    for (const input of views(parseSig(source))) {
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(9);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/immediately.*check blood pressure every 6 hours.*2 tablets.*once daily/i);
    }
  });

  it("preserves an observation joined with AND", () => {
    for (const input of views(parseSig("Take 1 tablet now and check blood pressure every 6 hours"))) {
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/check blood pressure every 6 hours/i);
    }
  });

  it.each(["2 more", "2 tablets with water", "2 tablets after exercise"])(
    "keeps the repeated amount and any adjunct in %s", amount => {
      for (const input of views(parseSig("Take 1 tablet now, then repeat " + amount + " every 6 hours"))) {
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(31);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toContain("2 tablets");
        if (amount.includes("water")) expect(en).toContain("with water");
        if (amount.includes("exercise")) expect(en).toContain("after exercise");
      }
    }
  );

  it("keeps the second amount when a Thai connector introduces a dose instead of a clock", () => {
    const source = "รับประทาน 1 เม็ด เวลา ๒๐นาฬิกา ถึง 2 เม็ด เวลา ๒๒นาฬิกา";
    for (const input of views(parseSig(source))) {
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(21);
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-01T20:00:00+00:00", "2027-01-01T22:00:00+00:00"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/1 tablet.*8:00 pm.*2 tablets.*10:00 pm/);
    }
  });
});

describe("Scope of a following administration or prohibition", () => {
  it.each(["take 2", "take 2 more"])("inherits a unit for the new amount in %s", head => {
    for (const input of views(parseSig("Take 1 tablet now, then " + head + " every 6 hours"))) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages[0].administrations[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(stages[1].administrations[0].amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(31);
    }
  });

  it.each(["take 2 tablets", "repeat", "repeat 2 tablets"])(
    "keeps cadence under the prohibition in do not %s", action => {
      for (const input of views(parseSig("Take 1 tablet now, then do not " + action + " every 6 hours"))) {
        expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.toLowerCase()).toContain("do not " + action + " every 6 hours");
        expect(en.match(/every 6 hours/g)).toHaveLength(1);
      }
    }
  );
});

describe("Counted continuations and qualified conditions", () => {
  it.each(["2 more times", "two additional times", "2 further doses", "2 more doses"])(
    "binds the exact number of further occurrences in repeat %s", count => {
      const source = "Take 1 tablet now, then repeat " + count + " every 6 hours";
      for (const input of views(parseSig(source))) {
        const stages = importCanonicalCourse(input).stages;
        expect(stages).toHaveLength(2);
        const continuation = stages[1].administrations[0];
        expect(continuation.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        expect(continuation.schedule?.recurrence).toMatchObject({ count: 2, period: 6, periodUnit: "h" });
        expect(nextDueDoses(input, query)).toEqual([
          "2027-01-01T00:00:00+00:00", "2027-01-01T06:00:00+00:00", "2027-01-01T12:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(3);
      }
    }
  );

  it("preserves the eye while limiting the number of repeats", () => {
    const source = "Instill 1 drop into the right eye now, then repeat 2 more times every 6 hours";
    for (const input of views(parseSig(source))) {
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(3);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/right eye/gi)).toHaveLength(2);
    }
  });

  it.each(["not", "any"] as const)("keeps independently qualified %s wording and accepts its own FHIR translation", operator => {
    const dizziness = { role: AdviceArgumentRole.Condition, text: "dizziness",
      coding: { system: "http://snomed.info/sct", code: "404640003" }, i18n: { th: "เวียนศีรษะ" } };
    const nausea = { ...dizziness, text: "nausea", coding: { ...dizziness.coding, code: "422587007" }, i18n: { th: "คลื่นไส้" } };
    const body = operator === "not" ? "not dizziness" : "dizziness or nausea";
    const en = body + " after dialysis";
    const th = (operator === "not" ? "ไม่เวียนศีรษะ" : "เวียนศีรษะหรือคลื่นไส้") + "หลังฟอกไต";
    const rows = (text?: string, locale = "en", translation?: string, differentOperand = false) => {
      const parent = { text, sourceExtensions: translation ? [{ url: "text", valueString: text,
        _valueString: withPrimitiveTranslation(undefined, "th", translation) }] : undefined };
      const graph: CanonicalInstructionGraph = {
        sourceLocale: locale, sourceText: "", actions: [{
          force: AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication", display: "Call" },
          sourceText: "", args: [], span: { start: 0, end: 0 }
        }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
          condition: operator === "not"
            ? { ...parent, operator, operands: [differentOperand ? nausea : dizziness] }
            : { ...parent, operator, operands: [dizziness, differentOperand ? dizziness : nausea] }
        }]
      };
      const raw = [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
        extension: [buildInstructionGraphExtension(graph)!] }];
      const course = importCanonicalCourse(raw);
      const projected = projectCanonicalCourse(course);
      return [fresh(course), fresh(toFhirR5Dosages(projected.fhirNext)), fresh(projected.fhirNext)];
    };
    const qualified = rows(en), restated = rows(body), omitted = rows();
    const translated = rows(en, "en", th), peer = rows(th, "th");
    const changed = rows(th.replace("หลัง", "ก่อน"), "th"), wrong = rows(th, "th", undefined, true);
    for (let i = 0; i < qualified.length; i++) {
      expect(compareDosages(qualified[i], restated[i]).status).toBe("different");
      expect(compareDosages(restated[i], omitted[i]).status).toBe("equivalent");
      expect(compareDosages(translated[i], peer[i]).status).toBe("equivalent");
      expect(compareDosages(peer[i], translated[i], { primaryLocale: "th", otherLocale: "en" }).status).toBe("equivalent");
      expect(compareDosages(translated[i], changed[i]).status).toBe("different");
      expect(compareDosages(translated[i], wrong[i]).status).toBe("different");
      expect(formatSig(qualified[i], "long", { locale: "en", realizationMode: "normalized" })).toContain(en);
      expect(formatSig(translated[i], "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    }
  });
});

describe("Repeat bound and recurrence ownership", () => {
  it.each([
    "now, then repeat for 2 doses every 6 hours",
    "now. Repeat for two doses q6h",
    "now, repeat for 2 more doses every 6 hours",
    "now; repeat every 6 hours for 2 doses",
    "now; repeat q6h 2 more times",
    "now and repeat every 6 hours 2 more doses"
  ])("keeps one dose now and two later in %s", tail => {
    for (const input of views(parseSig("Take 1 tablet " + tail))) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
      const second = stages[1].administrations[0];
      expect(second.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(second.schedule?.recurrence).toMatchObject({ count: 2, period: 6, periodUnit: "h" });
      expect(second.schedule?.recurrence?.countMax).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual([
        "2027-01-01T00:00:00+00:00", "2027-01-01T06:00:00+00:00", "2027-01-01T12:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(3);
      expect(formatSig(input, "long", { locale: "en" })).toContain("every 6 hours for 2 doses");
      expect(formatSig(input, "long", { locale: "th" })).toContain("ทุก 6 ชั่วโมง จำนวน 2 ครั้ง");
    }
  });

  it("distinguishes an occurrence ceiling from an exact count for the same eye", () => {
    for (const input of views(parseSig("Instill 1 drop in the right eye now. Repeat up to 2 times every 6 hours"))) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const second = stages[1].administrations[0];
      expect(second.schedule?.recurrence).toMatchObject({ countMax: 2, period: 6, periodUnit: "h" });
      expect(second.schedule?.recurrence?.count).toBeUndefined();
      expect(second.amounts).toMatchObject([{ quantity: { value: 1, unit: "drop" } }]);
      const text = formatSig(input, "long", { locale: "en" });
      expect(text.match(/right eye/gi)).toHaveLength(2);
      expect(text).toContain("up to 2 doses");
      expect(formatSig(input, "long", { locale: "th" })).toContain("ไม่เกิน 2 ครั้ง");
    }
  });

  it("distinguishes a course length from an occurrence count", () => {
    for (const [index, input] of views(parseSig("Take 1 tablet now, then repeat for 2 days every 6 hours")).entries()) {
      const second = importCanonicalCourse(input).stages[1].administrations[0];
      expect(second.schedule?.recurrence).toMatchObject({
        period: 6, periodUnit: "h", courseLength: index === 0 ? { value: 2, unit: "d" }
          : { value: 2, unit: "days", system: "http://unitsofmeasure.org", code: "d" }
      });
      expect(second.schedule?.recurrence?.count).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(9);
    }
  });

  it("retains the new amount after the sentence break", () => {
    for (const input of views(parseSig("Take 1 tablet now. Repeat 2 more tablets every 6 hours"))) {
      expect(importCanonicalCourse(input).stages[1].administrations[0].amounts)
        .toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(31);
    }
  });

  it.each(["do not repeat for 2 doses every 6 hours", "repeat 2 blood tests every 6 hours"])(
    "keeps a separate instruction out of supply after a semicolon in %s", instruction => {
      for (const input of views(parseSig("Take 1 tablet now; " + instruction))) {
        expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
        expect(formatSig(input, "long", { locale: "en" }).toLowerCase()).toContain(instruction);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
      }
    }
  );
});

describe("Course bounds beside independent procedures", () => {
  it.each([
    "check blood pressure for 2 days every 6 hours",
    "measure blood pressure for 2 days every 6 hours",
    "measure blood pressure every 6 hours for 2 days",
    "monitor blood pressure for 2 days every 6 hours",
    "have 2 blood tests for 2 days every 6 hours",
    "repeat 2 blood tests for 2 days every 6 hours"
  ])("preserves both bounds without increasing medication supply for %s", procedure => {
    for (const input of views(parseSig("Take 1 tablet now, then " + procedure))) {
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      const en = formatSig(input, "long", { locale: "en" });
      expect(en).toContain(procedure.includes("pressure") ? "blood pressure" : "2 blood tests");
      expect(en.match(/for 2 days/g)).toHaveLength(1);
      expect(en.match(/every 6 hours/g)).toHaveLength(1);
      const th = formatSig(input, "long", { locale: "th" });
      expect(th).toMatch(/2 days|2 วัน/);
      expect(th).toMatch(/6 hours|6 ชั่วโมง/);
    }
  });

  it.each([
    ["the medication", 1, 9],
    ["2 more tablets", 2, 17]
  ] as const)("keeps a bounded repeat of %s attached to the intended dose", (object, amount, total) => {
    for (const input of views(parseSig("Take 1 tablet now, then repeat " + object + " for 2 days every 6 hours"))) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages[1].administrations[0].amounts).toMatchObject([{ quantity: { value: amount, unit: "tab" } }]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(total);
    }
  });

  it("keeps a negated amount and both bounds under the prohibition", () => {
    for (const input of views(parseSig("Take 1 tablet now, do not repeat 2 tablets for 2 days every 6 hours"))) {
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(formatSig(input, "long", { locale: "en" })).toMatch(/do not repeat 2 tablets for 2 days every 6 hours/i);
      const th = formatSig(input, "long", { locale: "th" });
      expect(th).toContain("ห้าม");
      expect(th).toContain("2 วัน");
      expect(th).toMatch(/6 hours|6 ชั่วโมง/);
    }
  });
});


describe("Independent administration facts in bilingual previews", () => {
  const system = "http://snomed.info/sct";
  const fmt = (input: Parameters<typeof formatSig>[0], locale: string) =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });
  const one = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  it("keeps a loading-dose qualifier on either of two equivalent role codings", () => {
    const standard = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered",
      _display: withPrimitiveTranslation(undefined, "en-GB", "Ordered") };
    const local = { system: "urn:clinic:roles", code: "ordered",
      _display: withPrimitiveTranslation(undefined, "en-GB", "Ordered for the loading dose only") };
    for (const coding of [[standard, local], [local, standard], [standard]]) {
      const row = { step: [{ component: [{ doseAndRate: [{ type: { coding }, rateQuantity: { value: 25, unit: "mL/h" } }] }] }] };
      for (const input of [row, fresh(importCanonicalCourse(row)), fresh(toFhirR5Dosages(row))]) {
        const text = fmt(input, "en-GB");
        expect(text).toContain("25 mL/h");
        expect(text.match(/for the loading dose only/giu) ?? []).toHaveLength(coding.length - 1);
      }
    }
  });

  for (const [spelling, clock] of [
    ["๘:๓๐ นาฬิกา", "08:30:00"], ["๘:๓๐:๑๕น.", "08:30:15"], ["๘.๓๐ น.", "08:30:00"],
    ["8:๓๐ นาฬิกา", "08:30:00"], ["๘ นาฬิกา", "08:00:00"], ["8:30 นาฬิกา", "08:30:00"]
  ]) it("keeps one tablet at " + spelling, () => {
    const source = "รับประทาน 1 เม็ด เวลา " + spelling;
    const parsed = parseSig(source);
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual([clock]);
      expect(fmt(input, "th")).toContain("1 เม็ด");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
      expect(nextDueDoses(input, query)[0]).toContain("T" + clock);
    }
  });

  it("keeps ingredient ratios and their volume denominator off the ordered volume", () => {
    for (const strength of ["400/57 mg/5 mL", "250 mg/5 mL"]) {
      for (const input of views(parseSig("Take 5 mL (" + strength + ") twice daily"))) {
        expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity)
          .toMatchObject({ value: 5, unit: "mL" });
        expect(fmt(input, "en")).toContain("Take 5 mL");
        expect(fmt(input, "en")).toContain(strength);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 70, unit: "mL" });
      }
    }
    expect(parseSig("Take 1/2 tablet daily").fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(0.5);
  });

  it("keeps twice-daily BP checks separate from a daily tablet", () => {
    for (const phrase of ["BP", "blood pressure"]) {
      for (const input of views(parseSig("Take 1 tablet daily and check " + phrase + " twice daily"))) {
        expect(fmt(input, "en").toLowerCase()).toContain("check " + phrase.toLowerCase() + " twice daily");
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 3, unit: "tab" });
      }
    }
  });

  it("keeps placement before and after the coded anatomy", () => {
    for (const display of ["opening of the left ear canal", "left ear canal opening"]) {
      const input = { site: { coding: [{ system, code: "368588007", display }] },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] };
      const p = projectCanonicalCourse(importCanonicalCourse(input));
      for (const form of [input, fresh(p.fhirNext), fresh(p.fhir)]) expect(fmt(form, "en")).toContain(display);
    }
  });

  it("honors a laterality provider for bilateral sole lookup and restores stock wording", () => {
    const original = review6314.getInstructionActionLocaleAdapter("en");
    const coding = { system, code: "731075006:272741003=51440002" };
    expect(review6314.getBodySiteText(coding)).toBe("both soles");
    try {
      review6314.registerInstructionActionLocaleAdapter({ ...original,
        bodySiteLaterality: (text, side) => side === "both" ? "each " + text : text });
      expect(review6314.getBodySiteText(coding)).toBe("each sole of foot");
    } finally {
      review6314.registerInstructionActionLocaleAdapter(original);
    }
    expect(review6314.getBodySiteText(coding)).toBe("both soles");
  });

  it("counts independent clock and event positions but accepts a qualified bedtime", () => {
    const conflict = parseSig("Take 1 tablet once daily at 08:00 and at bedtime");
    expect(conflict.warnings.join(" ")).toContain("frequency-clock-count-conflict");
    for (const input of views(conflict)) {
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/frequency-clock-count-conflict/);
    }
    const valid = parseSig("Take 1 tablet once daily at bedtime at 22:00");
    expect(valid.warnings.join(" ")).not.toContain("frequency-clock-count-conflict");
    for (const dosage of views(valid)) expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  });

  it("retains a translated direction supplied independently on a warning", () => {
    const label = "โทรแจ้งคลินิกทุกเช้า";
    const row = fresh(parseSig("May cause drowsiness").fhir[0]);
    row._patientInstruction = withPrimitiveTranslation(undefined, "th", label);
    for (const input of [row, [row], fresh(importCanonicalCourse(row))]) {
      const text = fmt(input, "th");
      expect(text).toContain("ง่วงซึม");
      expect(text.split(label)).toHaveLength(2);
    }
  });

  it("does not present an infusion start window as its stop day", () => {
    const repeat = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, duration: 24,
      durationUnit: FhirPeriodUnit.Hour, boundsDuration: { value: 1, unit: "d" }, timeOfDay: ["09:00:00"] };
    const start = { contextCode: { coding: [{ system: "urn:ezmedicationinput:CodeSystem:course-phase-event",
      code: "treatment-day-start" }] }, offsetDuration: { value: 1, unit: "d" } };
    const wire = { step: [{ start, component: [{ timing: { repeat }, doseAndRate: [{ doseQuantity: { value: 1, unit: "bag" } }] }] }] };
    for (const input of [wire, fresh(importCanonicalCourse(wire))]) {
      const text = fmt(input, "en");
      expect(text).toContain("day 2");
      expect(text).not.toContain("day 2 only");
      expect(text).toContain("9:00 am over 24 hours for 1 day");
    }
  });

  it("does not assign the language of Take to independent method wording", () => {
    const sourceText = "Take 1 tablet";
    const graph = { sourceText, sourceLocale: "en", actions: [{
      predicate: { lemma: "take", display: "Take", semanticClass: "administer" },
      force: AdviceForce.Instruction, args: [], sourceText, span: { start: 0, end: sourceText.length }
    }], relations: [] } as CanonicalInstructionGraph;
    const text = "ป้ายด้วยไม้พันสำลี";
    const row = { ...one, extension: [buildInstructionGraphExtension(graph)!], method: { text } };
    for (const input of [row, fresh(importCanonicalCourse(row))]) {
      expect(fmt(input, "en")).toContain(text);
      expect(hasUntranslatedText(input, "en")).toBe(true);
    }
  });
});

describe("Clock limits, typed conditions and authored alternatives", () => {
  type Frame = CanonicalInstructionGraph["actions"][number];
  type Arg = Frame["args"][number];
  type Option = NonNullable<Arg["clockAlternatives"]>[number];
  const before: Option = { relation: AdviceRelation.Before, time: "09:00:00" };
  const after: Option = { relation: AdviceRelation.After, time: "06:00:00" };
  const action: Frame = { predicate: { lemma: "drive", semanticClass: "activity", display: "Drive" },
    polarity: review6314.AdvicePolarity.Negate, force: AdviceForce.Instruction, args: [], span: { start: 0, end: 0 }, sourceText: "" };
  const row = (graph: CanonicalInstructionGraph): FhirDosage => ({
    extension: [buildInstructionGraphExtension(graph)!], doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
  });
  const dizzy: Arg = { role: AdviceArgumentRole.Condition, text: "", relation: AdviceRelation.If,
    coding: { system: "http://snomed.info/sct", code: "404640003" } };
  type Condition = NonNullable<NonNullable<CanonicalInstructionGraph["relations"]>[number]["condition"]>;
  const bp: Condition = { role: AdviceArgumentRole.Condition, text: "SBP", measurement: {
    kind: "measurement", name: "SBP", operation: "lt", value: 90, unit: "mmHg", text: "SBP < 90 mmHg" } };
  const pulse: Condition = { role: AdviceArgumentRole.Condition, text: "pulse", measurement: {
    kind: "measurement", name: "pulse", operation: "lt", value: 50, unit: "bpm", text: "pulse < 50 bpm" } };

  it("keeps a code-only dizziness trigger on the negative instruction", () => {
    const dose = row({ sourceText: "", sourceLocale: "en", actions: [{ ...action, args: [dizzy] }], relations: [] });
    const p = projectCanonicalCourse(importCanonicalCourse(dose));
    for (const input of [dose, fresh(p.fhir), fresh(p.fhirNext)]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/do not drive if dizziness/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามขับรถถ้าเวียนศีรษะ");
    }
  });
  it("calls the measurement renderer once when retaining qualified source wording", () => {
    const dose = row({ sourceText: "", sourceLocale: "en", actions: [action],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If blood pressure is low", condition: bp }] });
    const stock = review6314.getInstructionActionLocaleAdapter("th");
    let calls = 0;
    try {
      review6314.registerInstructionActionLocaleAdapter({ ...stock, renderConditionMeasurement() {
        calls++;
        return "ความดันตัวบนต่ำกว่า 90 มม.ปรอท";
      } });
      const th = formatSig([dose], "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ความดันตัวบนต่ำกว่า 90 มม.ปรอท");
      expect(calls).toBe(1);
    } finally {
      review6314.registerInstructionActionLocaleAdapter(stock);
    }
  });
  it("replays a complete disjunction once and supplies both missing thresholds on a summary", () => {
    for (const label of ["SBP < 90 mmHg OR pulse < 50 bpm", "low pressure or low pulse"]) {
      const sourceText = "Do not drive if " + label;
      const dose = row({ sourceText, sourceLocale: "en", actions: [{ ...action, sourceText,
        span: { start: 0, end: sourceText.length } }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        text: "if " + label, condition: { operator: "any", operands: [bp, pulse] }, span: { start: 13, end: sourceText.length } }] });
      for (const realizationMode of ["roundtrip", "normalized"] as const) {
        const text = formatSig([dose], "long", { locale: "en", realizationMode });
        expect(text).toContain(sourceText);
        expect(text.match(/SBP < 90 mmHg/giu)).toHaveLength(1);
        expect(text.match(/pulse < 50 bpm/giu)).toHaveLength(1);
      }
    }
  });
  for (const lead of ["", "15 minutes "]) it("binds each measure to its own clock with " + (lead || "no first measure"), () => {
    const phrase = lead + "before 08:00 or 20 minutes after 17:00";
    for (const input of views(parseSig("Reinsert the ring " + phrase))) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      const args = graph.actions[0].args;
      expect(args.find(a => a.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
      const options = args.find(a => a.role === AdviceArgumentRole.Time)?.clockAlternatives;
      expect(options).toHaveLength(2);
      expect(options![0]).toMatchObject({ relation: "before", time: "08:00:00" });
      expect(options![0].quantity).toEqual(lead ? { value: 15, unit: "min" } : undefined);
      expect(options![1]).toMatchObject({ relation: "after", time: "17:00:00", quantity: { value: 20, unit: "min" } });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(phrase);
    }
  });

  const limits = (options: Option[], text = ""): CanonicalCourse => {
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
      predicate: { lemma: "reinsert", display: "Reinsert" }, force: AdviceForce.Instruction,
      sourceText: "", span: { start: 0, end: 0 },
      args: [{ role: AdviceArgumentRole.Object, text: "the ring" },
        { role: AdviceArgumentRole.Time, text, clockAlternatives: options }]
    }] };
    return { kind: "course", stages: [{ administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      syntax: { instructionGraph: graph } as NonNullable<CanonicalCourse["stages"][number]["administrations"][number]["syntax"]> }] }] };
  };
  it("uses the source clock vocabulary for complete Thai wording inside an English preview", () => {
    const text = "ก่อน 8 นาฬิกา หรือ หลัง 17 นาฬิกา";
    const c = limits([{ ...before, time: "08:00:00" }, { ...after, time: "17:00:00" }], text);
    const en = formatSig(c, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).toContain(text);
    expect(en).not.toMatch(/08:00|17:00/u);
  });
  it("compares clock precision without rewriting the given wire value", () => {
    const course = limits([before]);
    for (const time of ["09:00:00.000", "09:00:01", "09:00:00.01"]) {
      const other = limits([{ ...before, time }]);
      const copy = fresh(other);
      expect(compareDosages(course, other).status).toBe(time.endsWith(".000") ? "equivalent" : "different");
      expect(other).toEqual(copy);
    }
  });
  it("attaches identifiers to windows independently of the order of their bounds", () => {
    const policy = { generatedIds: "preserve" as const };
    const original = limits([{ ...after, windowId: "morning", and: [before] }]);
    const swapped = limits([{ ...before, windowId: "morning", and: [after] }]);
    const other = limits([{ ...before, windowId: "evening", and: [after] }]);
    expect(compareDosages(original, swapped, { policy }).status).toBe("equivalent");
    expect(compareDosages(original, other, { policy }).status).toBe("different");
    expect(compareDosages(original, swapped, { policy: { ...policy, ordering: "preserve" } }).status).toBe("different");
  });
  const rinse = (time: Arg, relation?: AdviceRelation): FhirDosage => {
    const sourceText = "Rinse 10 mL once daily";
    const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
      actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" }, relation,
        sourceText, span: { start: 0, end: sourceText.length }, args: [time] }] };
    return { ...row(graph), doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
  };
  const due = (dose: FhirDosage, clock: string) => nextDueDoses([dose], {
    ...query, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } }
  });

  it("uses the primary action's relation only when the Time lacks its own", () => {
    const time = { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00:00" };
    const dose = rinse(time, AdviceRelation.Before);
    expect(() => due(dose, "09:00")).toThrow(/time limits/);
    expect(due(dose, "07:00")[0]).toContain("T07:00:00");
    expect(due(rinse({ ...time, relation: AdviceRelation.After }, AdviceRelation.Before), "09:00")[0]).toContain("T09:00:00");
  });
  it("does not qualify a default round with a partially absent clock window", () => {
    const incomplete = { ...after, windowId: "first", windowExtensions: [{ url: "beforeClockOption",
      _valueTime: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] } }] };
    const first = rinse({ role: AdviceArgumentRole.Time, text: "", clockAlternatives: [incomplete] });
    const alternate = rinse({ role: AdviceArgumentRole.Time, text: "", clockAlternatives: [incomplete, before] });
    expect(() => due(first, "08:00")).toThrow(/time limits/);
    expect(due(alternate, "08:00")[0]).toContain("T08:00:00");
    expect(() => due(alternate, "10:00")).toThrow(/time limits/);
    expect(JSON.stringify(toFhirR5Dosages(importCanonicalCourse(first)))).toContain("data-absent-reason");
  });
});

describe("Counted visits and daily PRN limits", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const daily = { period: 1, periodUnit: day, frequency: 1 };
  const amount = (value: number): Member => ({
    kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }]
  });
  const forms = (course: CanonicalCourse) => {
    const p = projectCanonicalCourse(course);
    return [course, fresh(p.fhir), fresh(p.fhirNext)];
  };
  const appointment = (partial: string, cap?: "count" | "countMax"): CanonicalCourse => ({
    kind: "course", stages: [
      { administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 2, clocks: ["08:30:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
      { administrations: [{ ...amount(2), schedule: {
        recurrence: { anchors: [EventTiming.Breakfast], ...(cap ? { [cap]: 1 } : {}) },
        explicitEvents: [partial, "2027-02-04T09:00:00Z"]
      } }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{ ...amount(6),
        schedule: { recurrence: { ...daily, count: 1, clocks: ["11:00:00"] } } }] }
    ]
  });
  const visit = { ...query, eventClock: { CM: "08:00" }, orderedAt: "2027-01-31T00:00:00Z", from: "2027-02-04T00:00:00Z" };

  it.each(["count", "countMax"] as const)("keeps a dated February visit before March with %s", cap => {
    for (const input of forms(appointment("2027-03", cap))) {
      const expected = ["2027-02-04T09:00:00+00:00", "2027-02-05T11:00:00+00:00"];
      expect(nextDueDoses(input, visit)).toEqual(expected);
      expect(nextDueDosesDetailed(input, visit).map(x => x.time)).toEqual(expected);
      expect(calculateTotalUnits({ ...visit, dosage: input, durationValue: 1, durationUnit: day }).totalUnits).toBe(2);
    }
    for (const input of forms(appointment("2027-02", cap))) {
      expect(nextDueDoses(input, visit)).toEqual([]);
      expect(nextDueDosesDetailed(input, visit)).toEqual([]);
    }
  });

  it("carries uncertainty past the independent appointment only where a later dose could occur", () => {
    for (const input of forms(appointment("2027-02"))) {
      const supply = (from: string) => calculateTotalUnits({ ...visit, dosage: input, from, durationValue: 1, durationUnit: FhirPeriodUnit.Hour });
      expect(nextDueDoses(input, visit)).toEqual(["2027-02-04T09:00:00+00:00"]);
      expect(supply("2027-02-04T08:30:00Z").totalUnits).toBe(2);
      expect(() => supply("2027-02-05T10:30:00Z")).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect(supply("2027-02-05T14:00:00Z").totalUnits).toBe(0);
    }
  });

  it("shares one PRN opportunity on an overlapping 25-hour civil day only within its prescription", () => {
    for (const prn of [true, false]) for (const date of ["06", "07"]) {
      const start = "2027-11-" + date + "T00:00:00-04:00";
      const options = { ...query, from: start, orderedAt: start, timeZone: "America/New_York" };
      const expected = date === "06" ? ["2027-11-06T23:30:00-04:00", "2027-11-07T23:30:00-05:00"]
        : prn ? ["2027-11-07T23:30:00-05:00"] : ["2027-11-07T23:30:00-05:00", "2027-11-07T23:30:00-05:00"];
      for (const dosage of forms({ kind: "course", cycleInterval: { unit: "h", value: 24 }, cycleCount: 2, stages: [
        { administrations: [{ ...amount(1), ...(prn ? { asNeeded: true } : {}), schedule: {
          recurrence: { ...daily, clocks: ["23:30:00"], courseLength: { value: 1, unit: day } }
        } }] }
      ] })) {
        expect(nextDueDoses(dosage, options)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, options).map(x => x.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...options, dosage, durationValue: 3, durationUnit: day }).totalUnits).toBe(expected.length);
      }
    }
  });

  it("offers the single named meal under a higher PRN ceiling without inventing a required second time", () => {
    const options = { ...query, eventClock: { CM: "08:00" }, limit: 2 };
    for (const asNeeded of [true, false]) for (const dosage of forms({
      kind: "course", stages: [{ administrations: [{ ...amount(1), asNeeded, schedule: {
        recurrence: { ...daily, frequency: 2, anchors: [EventTiming["Before Breakfast"]] }
      } }] }]
    })) {
      const supply = () => calculateTotalUnits({ ...options, dosage, durationValue: 1, durationUnit: day });
      if (!asNeeded) {
        const missing = expect.objectContaining({ code: "timing-required" });
        expect(() => nextDueDoses(dosage, options)).toThrowError(missing);
        expect(() => nextDueDosesDetailed(dosage, options)).toThrowError(missing);
        expect(supply).toThrowError(missing);
        continue;
      }
      const expected = ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, options).map(x => x.time)).toEqual(expected);
      expect(supply().totalUnits).toBe(1);
    }
  });
});

describe("Counted transitions and independent tracks", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const daily = { period: 1, periodUnit: day, frequency: 1 };
  const amount = (value: number, sourceMember: number): Member => ({
    kind: "administration", sourceMember, amounts: [{ quantity: { value, unit: "tab" } }]
  });
  const start = { ...query, orderedAt: "2027-01-02T00:00:00Z", eventClock: { CM: "08:00", PCM: "08:00" } };
  const induction: Member = { ...amount(1, 0), schedule: { recurrence: {
    ...daily, count: 2, clocks: ["08:00:00"], courseLength: { value: 12, unit: "h", comparator: "~" }
  } } };
  const next: CanonicalCourse["stages"][number] = { start: { anchor: "previous-phase-next-day" }, administrations: [
    { ...amount(2, 2), schedule: { recurrence: { ...daily, count: 1, clocks: ["13:30:00"] } } }
  ] };
  const forms = (course: CanonicalCourse) => {
    const p = projectCanonicalCourse(course);
    return [course, fresh(p.fhir), fresh(p.fhirNext)];
  };

  it("rules out a next-day start only during the opening day", () => {
    for (const dosage of forms({ kind: "course", stages: [{ administrations: [induction] }, next] })) {
      const supply = (from: string) => calculateTotalUnits({ dosage, ...start, from, durationValue: 1, durationUnit: FhirPeriodUnit.Hour });
      expect(supply("2027-01-02T13:00:00Z").totalUnits).toBe(0);
      expect(() => supply("2027-01-03T13:00:00Z")).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
    }
  });
  for (const field of ["count", "countMax"] as const) it("retains a prior precise appointment before an offset range with " + field, () => {
    const appointment: Member = { ...amount(2, 1), schedule: { explicitEvents: ["2027-01-04T09:00:00Z", "2027-01-05"],
      recurrence: { anchors: [EventTiming["After Breakfast"]], offsetMin: 30, offsetMax: 60, [field]: 2 } } };
    for (const dosage of forms({ kind: "course", stages: [{ administrations: [induction] }, { administrations: [appointment] }] })) {
      const visit = { ...start, from: "2027-01-04T00:00:00Z" };
      const expected = ["2027-01-04T09:00:00+00:00"];
      expect(nextDueDoses(dosage, visit)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, visit).map(dose => dose.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...visit, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(() => calculateTotalUnits({ dosage, ...visit, from: "2027-01-05T00:00:00Z", durationValue: 1, durationUnit: day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
  it("counts an independent noon course beside an unresolved induction", () => {
    const noon = { ...amount(1, 1), schedule: { recurrence: { ...daily, clocks: ["12:00:00"], courseLength: { value: 1, unit: "d" } } } };
    for (const dosage of forms({ kind: "course", trackCycles: [{ members: [1], interval: { value: 1, unit: "d" }, count: 3 }],
      stages: [{ administrations: [induction, noon] }, next] })) {
      const options = { ...start, from: "2027-01-03T00:00:00Z" };
      const expected = ["2027-01-03T12:00:00+00:00", "2027-01-04T12:00:00+00:00"];
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, options).map(dose => dose.time)).toEqual(expected);
      const total = calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day });
      expect(total).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(total.explanation).toMatch(/not counted/i);
      expect(() => calculateTotalUnits({ dosage, ...options, from: "2027-01-05T00:00:00Z", durationValue: 1, durationUnit: day }))
        .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
    }
  });

  it("keeps a surviving visit without opening NEXT when an earlier visit was clipped", () => {
    const prior: Member = { ...amount(1, 0), schedule: { recurrence: {
      ...daily, clocks: ["08:00:00"], count: 2, courseLength: { value: 1, unit: "d", comparator: "~" }
    } } };
    for (const early of [true, false]) {
      const days = early ? ["2027-01-03", "2027-01-02"] : ["2027-01-03", "2027-01-04"];
      for (const schedule of [{ explicitEvents: days.map(date => date + "T09:00:00Z") },
        { explicitEvents: days, recurrence: { clocks: ["09:00:00"] } }]) {
        const visit = { ...amount(2, 1), schedule };
        for (const dosage of forms({ kind: "course", stages: [
          { administrations: [prior] }, { administrations: [visit] }, next
        ] })) {
          const options = { ...start, from: "2027-01-03T00:00:00Z" };
          const times = ["2027-01-03T09:00:00+00:00"];
          if (!early) times.push("2027-01-04T09:00:00+00:00", "2027-01-05T13:30:00+00:00");
          expect(nextDueDoses(dosage, options)).toEqual(times);
          expect(calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: day }).totalUnits)
            .toBe(early ? 2 : 6);
        }
      }
    }
  });

  it("preserves independent supply alongside a clipped chronological track", () => {
    const prior: Member = { ...amount(1, 0), schedule: { recurrence: {
      ...daily, clocks: ["08:00:00"], sharedCount: { groupId: "induction", count: 2 },
      courseLength: { value: 1, unit: "d", comparator: "~" }
    } } };
    const visit: Member = { ...amount(2, 1), schedule: { explicitEvents: ["2027-01-03T09:00:00Z"] } };
    for (const members of [[0, 2], [1]]) for (const dosage of forms({ kind: "course", trackCycles: [
      { members, interval: { value: 1, unit: "wk" }, count: 1 }
    ], stages: [{ administrations: [prior, visit] }, next] })) {
      const params = { dosage, ...start, durationValue: 1, durationUnit: day };
      const total = calculateTotalUnits({ ...params, from: "2027-01-03T00:00:00Z" });
      expect(total).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(total.explanation).toMatch(/not counted/i);
      expect(() => calculateTotalUnits({ ...params, from: "2027-01-04T00:00:00Z" }))
        .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
    }
  });

  it("inherits both meal positions of each choice after a partial dinner adjustment", () => {
    const parsed = parseSig("Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the after-dinner dose to 2 tablets for 7 days, then take 3 tablets at the same times");
    for (const dosage of views(parsed)) for (const after of [false, true]) {
      const options = { ...query, eventClock: { CM: "08:00", CV: "18:00" }, from: "2027-01-15T00:00:00Z",
        alternativeChoices: { "event-choice-1": after ? "branch-2" : "branch-1" }, limit: 2 };
      const due = nextDueDosesDetailed(dosage, options);
      expect(due.map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value])).toEqual(
        (after ? ["09:00", "19:00"] : ["07:30", "17:30"]).map(clock => ["2027-01-15T" + clock + ":00+00:00", 3]));
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }).totalUnits).toBe(6);
    }
  });
});

describe("Independent roles and editable instructions", () => {
  const system = "http://snomed.info/sct";
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const translated = (label: string, locale = "th") => withPrimitiveTranslation(undefined, locale, label);
  const fmt = (input: Parameters<typeof formatSig>[0], locale: string) =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });

  it("distinguishes once weekly weekday choices from two weekly visits in Thai", () => {
    for (const frequency of [undefined, 1, 2]) {
      const row = { ...dose, timing: { repeat: { frequency, period: 1, periodUnit: FhirPeriodUnit.Week,
        dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], timeOfDay: ["08:00:00"] } } };
      expect(fmt(row, "th")).toMatch(frequency === 2
        ? /วันจันทร์\s*และ\s*วันพฤหัสบดี/u : /วันจันทร์\s*หรือ\s*วันพฤหัสบดี/u);
      expect(fmt(row, "en")).toContain(frequency === 2 ? "Monday and Thursday" : "Monday or Thursday");
    }
  });

  it("keeps the configured uncoded right site on the two-drop dose", () => {
    const parsed = parseSig("Instill 1 drop in left eye and right 2 drops daily", {
      siteCodeMap: { "right eye": { text: "right ocular site", i18n: { th: "ตาขวา" } } }
    });
    expect(parsed.items.map(item => [item.fhir.doseAndRate?.[0].doseQuantity?.value, item.fhir.site?.text]))
      .toEqual([[1, "left eye"], [2, "right ocular site"]]);
    expect(parsed.items[1].fhir.site?.coding).toBeUndefined();
  });

  it("keeps the translated site head and a separately supplied landmark", () => {
    const nominal = "ดวงตาข้างซ้าย", target = "เครื่องหมายสีน้ำเงิน";
    const coding = { code: "1290031003", system, display: "left eye", _display: translated(nominal, "th-TH") };
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }], site: {
      text: "left eye", coding: [coding], extension: [{ url: "urn:ezmedicationinput:body-site-spatial-relation",
        extension: [{ url: "relationText", valueString: "around" },
          { url: "target", valueCodeableConcept: { text: "blue mark", _text: translated(target) } }] }]
    } };
    for (const input of [row, fresh(importCanonicalCourse(row))]) {
      const text = fmt(input, "th-TH");
      expect(text.split(nominal)).toHaveLength(2);
      expect(text.split(target)).toHaveLength(2);
    }
    const synonym = { ...dose, site: { text: "left eye", coding: [{ code: coding.code, system, display: "Left eye structure" }] } };
    expect(fmt(synonym, "th")).toContain("ตาซ้าย");
  });

  it("audits selected procedure offset units and preserves untranslated fallback warnings", () => {
    for (const supplied of [true, false]) {
      const start = { contextCode: { text: "dialysis", _text: translated("การฟอกไต") },
        offsetDuration: { value: 2, unit: "shifts", _unit: supplied ? translated("กะ") : undefined } };
      const input = { step: [{ start, component: [dose] }] };
      expect(fmt(input, "th")).toContain(supplied ? "2 กะ" : "2 shifts");
      expect(hasUntranslatedText(input, "th")).toBe(!supplied);
    }
  });

  it("keeps a separate dose and compound unit after a spaced meridiem", () => {
    for (const input of views(parseSig("Take 1 mg/kg at 8 am/2mg/kg at 8 pm"))) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      for (const [index, member] of members.entries()) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: index + 1, unit: "mg/kg" });
        expect(member.schedule?.recurrence?.clocks).toEqual([index === 0 ? "08:00:00" : "20:00:00"]);
      }
    }
  });

  it("binds the repeat count after the start date to the same contraceptive cycle", () => {
    for (const divider of [", ", " "]) {
      const source = "1 cap PV HS on days 16-25 of every 28-day cycle starting 2026-11-01" + divider + "repeat for 3 cycles";
      for (const input of views(parseSig(source))) {
        const events = importCanonicalCourse(input).stages[0].administrations[0].schedule?.explicitEvents;
        expect(events).toHaveLength(30);
        expect([events![0], events![9], events![10], events![29]]).toEqual(["2026-11-16", "2026-11-25", "2026-12-14", "2027-01-20"]);
      }
    }
  });

  it("keeps the inflection on each observation key in a shared predicate", () => {
    for (const input of views(parseSig("Take 1 tablet only when seizures or fever persist"))) {
      const predicate = importCanonicalCourse(input).stages[0].administrations[0].predicate;
      expect(predicate).toMatchObject({ kind: "any", conditions: [
        { name: "seizures persist" }, { name: "fever persists" }
      ] });
    }
  });

  it("keeps a loading-only companion even without a matching translation", () => {
    const label = "For the loading dose only";
    const row = { doseAndRate: [{ type: { _text: translated(label, "en") }, doseQuantity: { value: 2, unit: "tab" } }] };
    for (const input of [row, [row], fresh(importCanonicalCourse(row))]) {
      const th = fmt(input, "th");
      expect(th).toContain("2 เม็ด");
      expect(th).toContain(label);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });

  it("does not drop placement behind a registered eye label", () => {
    const display = "Left eye (lower conjunctival sac)";
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      site: { text: "Left eye", coding: [{ system, code: "1290031003", display }] } };
    for (const input of [row, fresh(importCanonicalCourse(row))]) {
      expect(fmt(input, "en")).toContain(display);
      expect(fmt(input, "th")).toContain(display);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });

  it("preserves a slow injection beside a generic translated route", () => {
    const text = "Slow intravenous injection";
    for (const label of ["ฉีดเข้าทางหลอดเลือดดำ", "ฉีดเข้าทางหลอดเลือดดำช้า ๆ"]) {
      const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }], route: { text,
        coding: [{ system, code: "47625008", display: "Intravenous route" }], _text: translated(label) } };
      const specific = label.includes("ช้า");
      expect(fmt(row, "th")).toContain(specific ? label : text);
      expect(hasUntranslatedText(row, "th")).toBe(!specific);
    }
  });

  it("retains the QD limit as well as both eligible clocks on an as-needed order", () => {
    const row = { ...dose, asNeeded: true, timing: { code: { text: "QD" }, repeat: { timeOfDay: ["08:00:00", "20:00:00"] } } };
    const before = fresh(row);
    for (const input of [row, fresh(importCanonicalCourse(row))]) {
      expect(fmt(input, "en")).toMatch(/once daily.*8:00 am.*8:00 pm.*as needed/i);
      expect(fmt(input, "th")).toMatch(/วันละครั้ง.*08:00.*20:00/u);
      expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/\b1x\/d\b.*08:00.*20:00.*PRN/iu);
    }
    expect(row).toStrictEqual(before);
  });

  it("retains a daypart-qualified indication and still parses a complete cadence", () => {
    const symptom = parseSig("Take 1 tablet PRN morning nausea");
    for (const input of views(symptom)) {
      expect(fmt(input, "en")).toContain("as needed for morning nausea");
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.anchors).toBeUndefined();
    }
    for (const input of views(parseSig("Take 1 tablet PRN morning joint stiffness"))) {
      expect(fmt(input, "en")).toContain("as needed for morning joint stiffness");
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(member.target).toBeUndefined();
    }
    const timing = parseSig("Take 1 tablet PRN every morning");
    expect(timing.fhir[0].timing?.repeat?.when).toEqual([EventTiming.Morning]);
  });

  it("distinguishes a coding translation from an authored Thai reason and a qualified companion", () => {
    for (const [text, code, display, label, expected] of [
      ["ปวดหัวไมเกรน", "37796009", "Migraine", "โรคไมเกรน", "มีอาการไมเกรน"],
      ["Headache", "25064002", undefined, "ปวดศีรษะร่วมกับคลื่นไส้", "ปวดศีรษะร่วมกับคลื่นไส้"]
    ] as const) {
      const row = { ...dose, asNeeded: true, asNeededFor: [{ text, coding: [{ system, code, display, _display: translated(label) }] }] };
      for (const input of [row, fresh(importCanonicalCourse(row))]) expect(fmt(input, "th")).toContain(expected);
    }
  });

  it("uses conditional Thai vocabulary on an empty direction template", () => {
    const suggestions = review6314.suggestSig("", { locale: "th", limit: 3,
      symptomMap: { "breakthrough pain": { conditionI18n: { th: "มีอาการปวดแทรก" } } } });
    expect(suggestions.some(option => option.includes("เมื่อมีอาการปวดแทรก"))).toBe(true);
  });
});

describe("Clock fields, daily positions and counted dose changes", () => {
  const day = FhirPeriodUnit.Day;
  const start = "รับประทาน 1 เม็ด เวลา ";
  it.each(["๘:๓๐:๑๕.๒๕ นาฬิกา", "๘:30:๑๕.25น.", "8:๓๐:15.๒๕"])(
    "keeps fractional seconds separate from the tablet quantity in %s", tail => {
      for (const dosage of views(parseSig(start + tail))) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity?.value).toBe(1);
        expect(member.schedule?.recurrence?.clocks).toEqual(["08:30:15.25"]);
        expect(nextDueDoses(dosage, { ...query, limit: 2 })).toEqual([
          "2027-01-01T08:30:15.250+00:00", "2027-01-02T08:30:15.250+00:00"
        ]);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: day }).totalUnits).toBe(7);
      }
    }
  );

  it.each(["๘:๓๐:๑ นาฬิกา", "๘:๓๐:๑๒๓ นาฬิกา", "๘:๙๙ นาฬิกา"])(
    "keeps one tablet and no executable time for %s", tail => {
      for (const dosage of views(parseSig(start + tail))) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity?.value).toBe(1);
        expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: day }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
      }
    }
  );

  it("distinguishes two daily times from one administration window across an attached Thai connector", () => {
    for (const tail of ["๘:๓๐ถึง๑๐:๓๐", "๘:๓๐นาฬิกาถึง๑๐:๓๐นาฬิกา"]) {
      for (const dosage of views(parseSig(start + tail))) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity?.value).toBe(1);
        expect(member.schedule?.recurrence?.clockWindow).toMatchObject({
          start: "08:30:00", end: "10:30:00", endInclusive: true
        });
        expect(nextDueDoses(dosage, query)).toEqual([]);
      }
    }
    for (const dosage of views(parseSig(start + "๘:๓๐และ๑๐:๓๐"))) {
      expect(nextDueDoses(dosage, { ...query, limit: 2 })).toEqual([
        "2027-01-01T08:30:00+00:00", "2027-01-01T10:30:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: day }).totalUnits).toBe(14);
    }
  });

  it("counts one administration when the clock qualifies the primary bedtime action", () => {
    for (const order of ["at bedtime at 8 pm", "at 8 pm at bedtime"]) {
      const parsed = parseSig("Take the medicine " + order + " daily");
      for (const dosage of views(parsed)) {
        const members = importCanonicalCourse(dosage).stages[0].administrations;
        expect(members).toHaveLength(1);
        expect(members[0].schedule?.recurrence).toMatchObject({
          frequency: 1, period: 1, periodUnit: day, anchors: ["HS"], clocks: ["20:00:00"]
        });
      }
    }
  });

  it("counts a separately timed medication action under a daily period but respects an explicit once-only limit", () => {
    for (const word of ["daily", "once daily"]) {
      const p = parseSig("Take 1 tablet at 08:00 " + word + "; drink the medicine at bedtime");
      for (const dosage of views(p)) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.frequency).toBe(word === "daily" ? 2 : 1);
        const times = () => nextDueDoses(dosage, { ...query, eventClock: { HS: "22:00" } });
        if (word === "daily") expect(times()).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-01T22:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T22:00:00+00:00"
        ]);
        else expect(times).toThrow(/frequency-clock-count-conflict/);
      }
    }
  });

  it("ends the retained choice at the third increased dose and resumes the maintenance clock", () => {
    const p = parseSig("Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 20:00 for 7 days, " +
      "then increase only the 20:00 dose to 2 tablets for 3 doses, then take 1 tablet daily");
    for (const dosage of views(p)) for (const [branch, morning] of [["branch-1", "07:30"], ["branch-2", "09:00"]]) {
      const options = { ...query, limit: 22, eventClock: { CM: "08:00", PCM: "08:00", ACM: "08:00" },
        alternativeChoices: { "event-choice-1": branch } };
      const expected = [];
      for (let date = 1; date <= 12; date++) {
        const prefix = "2027-01-" + (date < 10 ? "0" : "") + date + "T";
        if (date <= 10) expected.push([prefix + morning + ":00+00:00", 1]);
        expected.push([prefix + "20:00:00+00:00", date >= 8 && date <= 10 ? 2 : 1]);
      }
      const details = nextDueDosesDetailed(dosage, options);
      expect(details.map(item => [item.time, item.administration.amounts?.[0].quantity?.value])).toEqual(expected);
      expect(nextDueDoses(dosage, options)).toEqual(expected.map(item => item[0]));
      const tail = { ...options, from: "2027-01-11T00:00:00Z", limit: 2 };
      expect(nextDueDoses(dosage, tail)).toEqual(expected.slice(-2).map(item => item[0]));
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 12, durationUnit: day }))
        .toMatchObject({ totalUnits: 25, unit: "tab", quantityKind: "scheduled" });
    }
  });
});

describe("Guard wording and authored timing on fresh doses", () => {
  type Frame = CanonicalInstructionGraph["actions"][number];
  const action: Frame = {
    predicate: { lemma: "drive", semanticClass: "activity", display: "Drive" },
    polarity: review6314.AdvicePolarity.Negate, force: AdviceForce.Instruction,
    args: [], span: { start: 0, end: 0 }, sourceText: ""
  };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const row = (graph: CanonicalInstructionGraph): FhirDosage => ({
    ...fresh(tablet), extension: [buildInstructionGraphExtension(graph)!]
  });
  const formats = (dose: FhirDosage) => {
    const projected = projectCanonicalCourse(importCanonicalCourse(fresh(dose)));
    return [dose, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const fmt = (input: Parameters<typeof formatSig>[0], locale = "en") =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });

  it("retains the stage action with its dose limit on the correct item and the course", () => {
    const result = review6314.fromFhir({ step: [
      { safety: {
        doseLimit: [{ scope: "administration", valueQuantity: { value: 3, unit: "tab" } }],
        _ifExceeded: withPrimitiveTranslation(undefined, "en", "Call the clinic")
      }, component: [fresh(tablet)] },
      { component: [{ ...fresh(tablet), timing: { repeat: {
        frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"]
      } } }] }
    ] }, { locale: "en" });
    for (const text of [result.items[0].longText, result.longText]) {
      expect(text).toContain("maximum per administration: 3 tablets");
      expect(text.match(/Call the clinic/g)).toHaveLength(1);
    }
    expect(result.items[1].longText).not.toContain("Call the clinic");
  });

  it("preserves a typed measurement translation and the complete activity that qualifies the guard", () => {
    const label = "ความดันตัวบนต่ำกว่า 90 มม.ปรอท";
    const dose = row({ sourceText: "", sourceLocale: "en", actions: [action], relations: [{
      kind: AdviceRelation.If, toActionIndex: 0, text: "If low blood pressure while standing",
      condition: { role: AdviceArgumentRole.Condition, text: "SBP", measurement: {
        kind: "measurement", name: "SBP", operation: "lt", value: 90, unit: "mmHg", text: "SBP < 90 mmHg"
      }, sourceExtensions: [{ url: "measurement", extension: [
        { url: "text", valueString: "SBP < 90 mmHg", _valueString: withPrimitiveTranslation(undefined, "th", label) }
      ] }] },
      conditionTiming: { role: AdviceArgumentRole.Activity, relation: AdviceRelation.After,
        quantity: { value: 30, unit: "min" }, normalized: "WAKE", text: "waking from anesthesia" }
    }] });
    for (const input of formats(dose)) {
      expect(fmt(input)).toContain("30 minutes after waking from anesthesia");
      const th = fmt(input, "th");
      expect(th).toContain("while standing");
      expect(th.split(label)).toHaveLength(2);
      expect(th).not.toContain("SBP < 90 mmHg");
    }
  });

  it("appends a dialysis-day qualification before terminal punctuation without repeating the clock", () => {
    const label = "you feel dizzy 15 minutes before 08:00.";
    const dose = row({ sourceText: "", sourceLocale: "en", actions: [{ ...action, args: [
      { role: AdviceArgumentRole.Condition, relation: AdviceRelation.If, text: "dizziness", i18n: { en: label } }
    ] }], relations: [{ kind: AdviceRelation.If, text: "if dizziness", toActionIndex: 0,
      condition: { role: AdviceArgumentRole.Condition, text: "dizziness" },
      conditionTiming: { role: AdviceArgumentRole.Time, text: "15 minutes before 08:00 on dialysis days",
        relation: AdviceRelation.Before, normalized: "08:00", quantity: { value: 15, unit: "min" }, i18n: { en: "08:00" } }
    }] });
    for (const input of formats(dose)) {
      const text = fmt(input);
      expect(text).toContain("Do not drive if you feel dizzy 15 minutes before 08:00 on dialysis days.");
      expect(text.match(/08:00/g)).toHaveLength(1);
    }
  });

  it("compares the complete measured lead before removing an action time", () => {
    const dose = row({ sourceText: "", sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
      actions: [{ ...action, predicate: { lemma: "take", display: "Take", semanticClass: "administer" },
        polarity: undefined, args: [{ role: AdviceArgumentRole.Time, text: "breakfast",
          relation: AdviceRelation.Before, normalized: "CM", quantity: { value: 30, unit: "min" } }] }] });
    for (const offset of [15, 30]) {
      const timed = { ...fresh(dose), method: { text: "Take" }, timing: { repeat: {
        frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when: [EventTiming["Before Breakfast"]], offset
      } } };
      for (const input of formats(timed)) {
        const text = fmt(input);
        expect(text.match(/30 minutes before breakfast/g)).toHaveLength(1);
        expect(text.includes("15 minutes before breakfast")).toBe(offset === 15);
      }
    }
  });

  it("keeps the original negative finding without a second negation", () => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration",
      amounts: [{ quantity: { value: 1, unit: "tab" } }], predicate: {
        kind: "state", name: "rash", expected: false, text: "No rash",
        finding: { system: "http://snomed.info/sct", code: "271807003", display: "Rash" }
      } }] }] };
    const projected = projectCanonicalCourse(course);
    for (const input of [course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      expect(fmt(input)).toContain("only if not rash");
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toMatchObject({ expected: false });
    }
  });
});

describe("Guard translations, route codings and clock annotations", () => {
  it("uses a complete matching disjunction translation and keeps independent qualifications visible", () => {
    const member = parseSig("Take 1 tablet twice daily. If dizziness or nausea, skip.")
      .meta.canonical.course!.stages[0].administrations[0];
    const selected = member.syntax!.instructionGraph!;
    const tree = selected.relations![0].condition!;
    if (!("operator" in tree)) throw new Error("Expected a disjunction");
    const body = "dizziness while standing or nausea";
    const translated = "เวียนศีรษะขณะยืนหรือคลื่นไส้";
    const operands = tree.operands.map(leaf => {
      if ("operator" in leaf) throw new Error("Expected a state");
      const start = 3 + body.indexOf(leaf.text);
      return { ...leaf, span: { start, end: start + leaf.text.length } };
    });
    for (const extra of ["", " after exercise"]) {
      const edge = "If " + body + extra + ",";
      const sourceText = edge + " skip";
      const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en",
        actions: [{ ...selected.actions[0], span: { start: sourceText.indexOf("skip"), end: sourceText.length },
          sourceText: "skip" }],
        relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: edge, span: { start: 0, end: edge.length },
          condition: { operator: "any", operands, text: body, span: { start: 3, end: body.length + 3 },
            sourceExtensions: [{ url: "text", valueString: body,
              _valueString: withPrimitiveTranslation(undefined, "th", translated) }] } }]
      };
      const dose: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        extension: [buildInstructionGraphExtension(graph)!] };
      review6314.setDosageCondition(dose, fresh(member.predicate!));
      const projected = projectCanonicalCourse(importCanonicalCourse(fresh(dose)));
      for (const input of [dose, fresh(projected.fhir), fresh(projected.fhirNext)]) {
        const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(text).toContain(extra ? body + extra : translated);
        expect(hasUntranslatedText(input, "th")).toBe(Boolean(extra));
      }
    }
  });

  it("recognizes an agreeing source technique in either coding order", () => {
    const sample = "ฉีดเข้าทางหลอดเลือดดำช้า ๆ";
    const en = "Slow intravenous injection";
    const stock = { system: "http://snomed.info/sct", code: "47625008", display: "Intravenous route",
      _display: withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", en), "th", sample) };
    const local = { system: "urn:clinic:technique", code: "iv", display: sample };
    for (const coding of [[stock, local], [local, stock]]) {
      const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }], route: { coding } };
      const p = projectCanonicalCourse(importCanonicalCourse(fresh(dose)));
      for (const input of [dose, fresh(p.fhir), fresh(p.fhirNext)]) {
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(text).toContain(en);
        expect(text).not.toContain(sample);
      }
    }
  });

  it("checks the rendered unit on each independent or conjunctive clock lead", () => {
    for (const position of ["primary", "conjunction", "alternative", "translated", "bare"]) {
      const earlier = { relation: AdviceRelation.After as const, time: "07:00:00" };
      const later = { relation: AdviceRelation.Before as const, time: "09:00:00",
        quantity: position === "bare" ? undefined : { value: 30, unit: position === "translated" ? "min" : "นาที" } };
      const graph: CanonicalInstructionGraph = { sourceText: "", actions: [{
        predicate: { lemma: "reinsert", display: "Reinsert" }, force: AdviceForce.Instruction,
        sourceText: "", span: { start: 0, end: 0 },
        args: [{ role: AdviceArgumentRole.Time, text: "", clockAlternatives:
          position === "conjunction" ? [{ ...earlier, and: [later] }] :
          position === "alternative" ? [earlier, later] : [later] }]
      }] };
      const input = { extension: [buildInstructionGraphExtension(graph)!] };
      const missing = position !== "translated" && position !== "bare";
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("09:00");
      if (position !== "bare") expect(text).toContain(missing ? "30 นาที" : "30 minutes");
      expect(hasUntranslatedText(input, "en")).toBe(missing);
    }
  });

  it("preserves approximate clock annotations without emitting an R6 comparator in the R5 graph", () => {
    const annotation = { url: "urn:test:estimate", valueQuantity: { value: 2, unit: "min", comparator: "~" as const } };
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
      predicate: { lemma: "reinsert", display: "Reinsert" }, force: AdviceForce.Instruction,
      sourceText: "", span: { start: 0, end: 0 },
      args: [{ role: AdviceArgumentRole.Object, text: "the ring" }, { role: AdviceArgumentRole.Time, text: "",
        clockAlternatives: [{ relation: AdviceRelation.Before, time: "09:00:00", windowId: "limited" }] }]
    }] };
    const extension: review6314.FhirR6Extension = buildInstructionGraphExtension(graph)!;
    const fields = [extension];
    for (let index = 0; index < fields.length; index++) fields.push(...fields[index].extension ?? []);
    fields.find(item => item.url === "beforeClockOption")!._valueTime = { id: "clock", extension: [fresh(annotation)] };
    fields.find(item => item.url === "clockWindowOption")!.extension!.push({ ...annotation, url: "urn:test:window" });
    const original = { step: [{ component: [{ extension: [extension],
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] }] }] };
    const saved = JSON.stringify(original);
    const imported = importCanonicalCourse(original);
    const rebuilt = buildInstructionGraphExtension(imported.stages[0].administrations[0].syntax!.instructionGraph)!;
    const r5 = fresh(toFhirR5Dosages(original));
    for (const output of [rebuilt, r5]) {
      const json = JSON.stringify(output);
      expect(json).toContain('"valueTime":"09:00:00"');
      expect(json).toContain("urn:test:estimate");
      expect(json).toContain("urn:test:window");
      expect(json).not.toContain('"comparator":"~"');
    }
    const restored = projectCanonicalCourse(importCanonicalCourse(r5)).fhirNext;
    expect(JSON.stringify(restored).match(/"comparator":"~"/g)).toHaveLength(2);
    expect(JSON.stringify(original)).toBe(saved);
  });
});

describe("Daily clock and event identity", () => {
  it.each([
    { clocks: ["08:00:00", "12:00:00"], configured: undefined, conflict: false },
    { clocks: ["08:00:00", "20:00:00"], configured: undefined, conflict: true },
    { clocks: ["08:00:00", "12:00:00"], configured: "13:00", conflict: true },
    { clocks: ["08:00:00", "13:00:00"], configured: "13:00", conflict: false }
  ])("compares a resolved noon event with $clocks under $configured", ({ clocks, configured, conflict }) => {
    const r5 = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: {
      frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: clocks, when: [EventTiming.Noon]
    } } };
    const course = importCanonicalCourse(fresh(r5));
    const options = { ...query, eventClock: configured ? { [EventTiming.Noon]: configured } : undefined };
    for (const dosage of [course, fresh([r5]), fresh(projectCanonicalCourse(course).fhirNext)]) {
      const supply = () => calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
      const due = () => nextDueDoses(dosage, options);
      const detailed = () => nextDueDosesDetailed(dosage, options).map(dose => dose.time);
      if (conflict) {
        const message = expect.objectContaining({ code: "frequency-clock-count-conflict" });
        expect(supply).toThrow(message);
        expect(due).toThrow(message);
        expect(detailed).toThrow(message);
      } else {
        const expected: string[] = [];
        for (const day of ["01", "02"]) for (const clock of clocks)
          expected.push("2027-01-" + day + "T" + clock + "+00:00");
        expect(due()).toEqual(expected);
        expect(detailed()).toEqual(expected);
        expect(supply()).toMatchObject({ totalUnits: 4, unit: "tab" });
      }
    }
  });
});

describe("Daily daypart clocks and additional positions", () => {
  it.each([1, 2])("checks the actual number of daily positions for frequency %i", frequency => {
    const r5 = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: {
      frequency, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["09:00:00"], when: [EventTiming.Morning]
    } } };
    const course = importCanonicalCourse(fresh(r5));
    const options = { ...query, eventClock: { MORN: "08:00" } };
    const coincident = { ...query, eventClock: { MORN: "09:00" }, limit: 2 };
    for (const dosage of [course, fresh([r5]), fresh(projectCanonicalCourse(course).fhirNext)]) {
      const supply = { ...options, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
      if (frequency === 1) {
        const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
        expect(() => nextDueDoses(dosage, options)).toThrow(conflict);
        expect(() => nextDueDosesDetailed(dosage, options)).toThrow(conflict);
        expect(() => calculateTotalUnits(supply)).toThrow(conflict);
        const expected = ["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"];
        expect(nextDueDoses(dosage, coincident)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, coincident).map(dose => dose.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...supply, ...coincident })).toMatchObject({ totalUnits: 2, unit: "tab" });
      } else {
        const expected = ["2027-01-01T08:00:00+00:00", "2027-01-01T09:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T09:00:00+00:00"];
        expect(nextDueDoses(dosage, options)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, options).map(dose => dose.time)).toEqual(expected);
        expect(calculateTotalUnits(supply)).toMatchObject({ totalUnits: 4, unit: "tab" });
      }
    }
  });
});

describe("Independent clinical wording in course interchange", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const after: Option = { relation: AdviceRelation.After, time: "07:00:00" };
  const before: Option = { relation: AdviceRelation.Before, time: "09:00:00" };
  type Option = NonNullable<CanonicalInstructionGraph["actions"][number]["args"][number]["clockAlternatives"]>[number];
  const rinse = (option: Option, warning = false) => {
    const graph: CanonicalInstructionGraph = {
      sourceText: "Rinse 10 mL once daily", sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
      actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" },
        sourceText: "Rinse 10 mL once daily", span: { start: 0, end: 22 },
        args: [{ role: AdviceArgumentRole.Time, text: "", clockAlternatives: [option] }] }]
    };
    if (warning) {
      graph.sourceText += ". Do not swallow";
      graph.actions.push({ force: AdviceForce.Warning, polarity: review6314.AdvicePolarity.Negate,
        predicate: { lemma: "swallow", display: "Swallow" }, sourceText: "Do not swallow",
        span: { start: 24, end: 38 }, args: [] });
    }
    return { extension: [buildInstructionGraphExtension(graph)!], timing: { repeat: daily },
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }] };
  };

  it("distinguishes a missing clock bound without changing the order policy for complete bounds", () => {
    const open = rinse(after);
    const incomplete = rinse({ ...after, windowId: "early", windowExtensions: [{ url: "beforeClockOption",
      _valueTime: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] } }] });
    const atEight = { ...query, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
    expect(nextDueDoses([open], atEight)[0]).toContain("T08:00:00");
    expect(() => nextDueDoses([incomplete], atEight)).toThrow(/time limits/);
    expect(compareDosages([incomplete], [open]).status).toBe("different");
    expect(compareDosages([rinse({ ...after, and: [before] })], [rinse({ ...before, and: [after] })]).status)
      .toBe("equivalent");
  });

  it("compares independent companion-only observation contexts on a Boolean condition", () => {
    const order = (position: string): review6314.FhirR6DosageInstruction => ({
      step: [{ component: [{ timing: { repeat: daily }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        condition: [{ code: { coding: [{ system: "urn:ezmedicationinput:CodeSystem:medication-condition", code: "expression" }] },
          _text: withPrimitiveTranslation(undefined, "en", "Low blood pressure and dizziness while " + position),
          extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
            extension: [{ url: "predicate", extension: [{ url: "kind", valueCode: "all" },
              { url: "conditions", extension: [{ url: "kind", valueCode: "measurement" },
                { url: "name", valueString: "SBP" }, { url: "operation", valueCode: "lt" },
                { url: "value", valueDecimal: 90 }, { url: "unit", valueString: "mmHg" }, { url: "text", valueString: "SBP < 90 mmHg" }] },
              { url: "conditions", extension: [{ url: "kind", valueCode: "state" },
                { url: "name", valueString: "dizziness" }, { url: "text", valueString: "dizziness" }, { url: "expected", valueBoolean: true }] }
            ] }] }] }]
      }] }]
    });
    const standing = order("standing"), seated = order("seated");
    expect(compareDosages(standing, seated)).toMatchObject({ status: "indeterminate" });
    expect(review6314.combineMultilingualDosages({ en: seated, th: standing }).ok).toBe(false);
    expect(compareDosages(standing, order("standing")).status).toBe("equivalent");
  });

  it("retains an equivalent Coding's waking-hours restriction and audits its own language", () => {
    const label = "Twice daily during waking hours";
    const order = (display: string) => ({ step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: {
        repeat: { ...daily, frequency: 2 }, code: { coding: [
          { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" },
          { system: "urn:clinic:schedules", code: "B2", display, _display: review6314.withPrimitiveLanguage(undefined, "en") }
        ] }
      }
    }] }] });
    const wire = order(label);
    for (const value of [wire, fresh(toFhirR5Dosages(wire))]) {
      for (const style of ["short", "long"] as const) {
        expect(formatSig(value, style, { locale: "th", realizationMode: "normalized" })).toContain(label);
      }
      expect(hasUntranslatedText(value, "th")).toBe(true);
      expect(nextDueDoses(value, { ...query, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
      ]);
    }
    expect(hasUntranslatedText(order("Twice daily"), "th")).toBe(false);
    expect(hasUntranslatedText(order("Clinic twice daily"), "th")).toBe(false);
    for (const qualified of ["At the clinic twice daily", "Clinic twice daily while awake", "If dizzy, twice daily"]) {
      const input = order(qualified);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(qualified);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });

  it("adds the independent rinse warning alongside unrelated advice only once", () => {
    const wire = { step: [{ component: [{ ...rinse(after, true), additionalInstruction: [{ text: "Use the cup" }] }] }] };
    const rows = toFhirR5Dosages(wire);
    for (const values of [rows, toFhirR5Dosages(fresh(toDosageDetails(rows)))]) {
      expect(values[0].additionalInstruction?.map(row => row.text)).toEqual(["Use the cup", "Do not swallow"]);
      const member = importCanonicalCourse(values).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions.map(frame => frame.predicate.lemma)).toEqual(["rinse", "swallow"]);
    }
  });

  it("keeps an id-only header companion with its translated single row", () => {
    const text = "Use the enclosed applicator", thai = "ใช้หลอดสอดยาที่ให้มา";
    const row = { text, _text: withPrimitiveTranslation(undefined, "th", thai) };
    const wire = toDosageDetails([row], undefined, { _renderedInstruction: { id: "order" } });
    expect(wire._renderedInstruction?.id).toBe("order");
    const rendered = formatSig(fresh(wire), "long", { locale: "th", realizationMode: "normalized" });
    expect(rendered).toContain(thai);
    expect(rendered).not.toContain(text);
  });
});
