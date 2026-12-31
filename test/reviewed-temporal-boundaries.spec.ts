import { administrationFromClause, clauseForAdministration, courseFromAdministrations } from "../src/canonical/compile";
import { canonicalFromFhir, canonicalToFhir } from "../src/fhir";
import * as review6314 from "../src/index";
import { primaryInstructionOwnership, timeArgumentCoversSingleScheduledEvent } from "../src/instruction-graph-ownership";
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
        expect(en).toMatch(/\b(?:after 06:00(?::00)?\s+and\s+before 08:00|before 08:00(?::00)?\s+and\s+after 06:00)\b/iu);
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
    // With dizziness the 8 PM dose may be the chosen skip, so it is not confirmed due.
    for (const input of views(parsed))
      expect(nextDueDoses(input, { ...query, limit: 2, evaluateCondition: () => true }).map(time => time.slice(8, 16)))
        .toEqual(["01T08:00", "02T08:00"]);
  });

  it("distinguishes the clock list of a daily interval from an explicit count in both languages", () => {
    for (const [source, expected] of [
      ["Take 1 tablet every day at 08:00/20:00", ["08:00", "20:00"]],
      ["Take 1 tablet every day at 08:00, 12:00, and 20:00", ["08:00", "12:00", "20:00"]],
      ["กิน 1 เม็ด ทุก วัน เวลา 08:00 และ 20:00", ["08:00", "20:00"]],
      ["กิน 1 เม็ด ทุกวัน เวลา 08:00และ20:00", ["08:00", "20:00"]],
      ["กิน 1 เม็ด ทุกวัน เวลา ๐๘:๐๐และ๒๐:๐๐", ["08:00", "20:00"]],
      ["กิน 1 เม็ด ทุกวัน เวลา 08:00และ12:00และ20:00", ["08:00", "12:00", "20:00"]]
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
        const due = order === "unmeasured" ? [
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00",
          "2027-01-03T08:00:00+00:00", "2027-01-04T08:00:00+00:00"
        ] : [];
        expect(nextDueDoses(input, checks)).toEqual(due);
        expect(nextDueDosesDetailed(input, checks).map(item => item.time)).toEqual(due);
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
          expect(until![1]).toMatch(/\b(?:08:00(?::00)?|8(?::00)?\s*am)\s+on monday\b/iu);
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
        // The untimed February visit leaves January's doses as a subtotal.
        verify(input, options, [["2027-01-04T09:00:00+00:00", 2]], 32, 2);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 32, durationUnit: day }))
          .toMatchObject({ totalUnits: 2, incomplete: true, quantityKind: "scheduled" });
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
      if (source.startsWith("30 minutes")) expect(text).toMatch(/30 minutes before (?:0?8:00|8 am)/i);
      else if (source.includes("15 minutes")) expect(text).toMatch(/15 minutes before (?:0?8:00|8 am)/i);
      else expect(text).toMatch(/before (?:0?8:00|8 am)/i);
      if (count === 2) expect(text).toMatch(/before (?:0?8:00(?::00)?|8 am)\s+or\s+(?:before )?(?:20:00(?::00)?|8 pm)\b/i);
      expect(text).not.toMatch(/use 8\b|8 mL|8 tablets/i);
      if (unit === "mL") {
        expect(text).toMatch(/(?<![\d.])5\s*mL\b/iu);
        if (/gargle/iu.test(source)) expect(text).toMatch(/\bgargle\b[^.;]*?(?<![\d.])5\s*mL\b/iu);
      }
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
      expect(now.target).toMatchObject({ text: "right eye", coding: [{ code: "1290032005" }] });
      expect(repeat.target).toMatchObject({ text: site, coding: [{ code: site === "left eye" ? "1290031003" : "1290032005" }] });
      expect(en).toBe("Instill 1 drop immediately in the right eye. Then instill 2 drops every 8 hours in the " + site + ".");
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
    for (const useText of [true, false]) for (const name of ["itching", "wound itch", "wound itching"]) {
      const source = "If " + name + ", call the clinic", start = source.indexOf("call");
      const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
        actions: [{ force: AdviceForce.Instruction, sourceText: source.slice(start),
          span: { start, end: source.length }, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
          args: [{ role: AdviceArgumentRole.Object, text: "the clinic" }] }],
        relations: [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: start - 2 },
          condition: { role: AdviceArgumentRole.Condition, text: useText ? "wound itching" : "", coding: { system, code: "418363000",
            display: useText ? undefined : "Wound itching" } } }] };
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
      expect(visit.schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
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
    "Take 1 tablet at 8:00-10:00 pm",
    "Take 1 tablet at 8:00–10:00pm",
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
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      for (const [index, clock] of ["20:00", "22:00"].entries()) {
        const choice = members[index].choice!;
        const selected = { ...query, limit: 1, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const due = nextDueDosesDetailed(input, selected);
        expect(due).toHaveLength(1);
        expect(due[0].time).toBe("2027-01-01T" + clock + ":00+00:00");
        expect(due[0].administration.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      }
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
      expect(nextDueDoses(input, query)).toEqual([
        "2027-01-01T00:00:00+00:00", "2027-01-01T06:00:00+00:00", "2027-01-01T12:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(3);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/right eye/gi)).toHaveLength(2);
      expect(nextDueDosesDetailed(input, query).map(d => d.administration.target?.coding?.[0].code))
        .toEqual(["1290032005", "1290032005", "1290032005"]);
      expect(en).toMatch(/\bthen instill [^.]*every 6 hours for 2 doses in the right eye\b/iu);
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
    const common = body + " around dialysis", before = th.replace("หลัง", "ก่อน");
    const beforeDialysis = rows(common, "en", before), afterDialysis = rows(common, "en", th);
    const matching = rows(common, "en", before), unqualified = rows(common);
    for (let i = 0; i < beforeDialysis.length; i++) {
      const x = beforeDialysis[i], y = afterDialysis[i];
      expect(formatSig(x, "long", { locale: "th", realizationMode: "normalized" })).toContain(before);
      expect(formatSig(y, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
      expect(compareDosages(x, matching[i], { mode: "clinical" }).status).toBe("equivalent");
      expect(compareDosages(x, unqualified[i]).status).toBe("indeterminate");
      expect(compareDosages(unqualified[i], x).status).toBe("indeterminate");
      expect(compareDosages(x, y, { mode: "clinical" }).status).toBe("indeterminate");
      expect(compareDosages(y, x, { mode: "clinical" }).status).toBe("indeterminate");
    }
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
  it("retains an unresolved dialysis session beside its supplied end offset", () => {
    const text = "Two hours after the second dialysis session";
    const end = { text, offsetDuration: { value: 2, unit: "h", code: "h" } };
    const wire = { step: [{ component: [one], end }] };
    for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
      expect(importCanonicalCourse(input).stages[0].end?.anchor).toBe("unresolved");
      expect(fmt(input, "en")).toMatch(/Timing requires review/i);
      expect(fmt(input, "en")).toContain(text);
      expect(fmt(input, "en")).toContain("2 hours");
      expect(fmt(input, "th")).toContain(text);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });

  it("compares a persistent rash with its projected observation name", () => {
    const predicate = { kind: "state" as const, name: "rash persists", expected: true, text: "rash",
      wording: { role: AdviceArgumentRole.Condition, aspect: "persists" as const, text: "rash",
        coding: { system, code: "271807003" } } };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [
      { kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }], predicate }
    ] }] };
    const projected = fresh(projectCanonicalCourse(course).fhirNext);
    expect(compareDosages(course, projected).status).toBe("equivalent");
    expect(compareDosages(projected, course).status).toBe("equivalent");
    projected.step![0].component![0].condition![0].details!.text = "rash persists after treatment";
    expect(compareDosages(course, projected).status).toBe("indeterminate");
  });

  it("audits a Thai ordered rate separately from its loading-dose qualifier", () => {
    const stock = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" };
    const standard = { ...stock, _display: withPrimitiveTranslation(undefined, "th", "ที่สั่ง") };
    const english = "Ordered for the loading dose only", thai = "ขนาดยาเริ่มต้นเท่านั้น";
    const clinic = { system: "urn:clinic:roles", code: "loading" };
    const local = { ...clinic, _display: withPrimitiveTranslation(undefined, "en", english) };
    const translated = { ...clinic, _display: withPrimitiveTranslation(local._display, "th", thai) };
    const cases: [review6314.FhirR6CodeableConcept, string | undefined][] = [
      [{ coding: [{ ...stock, display: "ที่สั่ง" }] }, undefined],
      [{ coding: [standard] }, undefined],
      [{ coding: [standard, local] }, english],
      [{ coding: [local, standard] }, english],
      [{ coding: [standard, { ...clinic, display: english }] }, english],
      [{ coding: [translated, standard] }, thai],
      [{ coding: [stock, translated], _text: standard._display }, thai],
      [{ coding: [stock], text: thai, _text: review6314.withPrimitiveLanguage(undefined, "th") }, thai]
    ];
    for (const [type, expected] of cases) {
      const wire = { step: [{ component: [{ doseAndRate: [{ type, rateQuantity: { value: 25, unit: "mL/h" } }] }] }] };
      for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
        const text = fmt(input, "th");
        expect(text).toContain("25 mL/h");
        if (expected) expect(text.split(expected)).toHaveLength(2);
        expect(hasUntranslatedText(input, "th")).toBe(expected === english);
        if (type.coding?.[0] === standard && type.coding.length === 1)
          expect(hasUntranslatedText(input, "en")).toBe(false);
      }
    }
  });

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
    for (const [strength, volume] of [
      ["400/57 mg/5 mL", 5], ["250 mg/5 mL", 5], ["250 mg/5 mL", 2.5]
    ] as const) {
      for (const input of views(parseSig("Take " + volume + " mL (" + strength + ") twice daily"))) {
        expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity)
          .toMatchObject({ value: volume, unit: "mL" });
        expect(fmt(input, "en")).toContain("Take " + volume + " mL");
        expect(fmt(input, "en")).toContain(strength);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: volume * 14, unit: "mL" });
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

  it("retains bilateral soles from the display of the shared sole code without doubling the total dose", () => {
    for (const display of ["both soles", "sole of the foot"]) {
      const site = { coding: [{ system, code: "731075006", display }] };
      const row = { method: { text: "Apply" }, site,
        doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } };
      const wire = { step: [{ component: [{ ...row, site: { concept: site } }] }] };
      const paired = display === "both soles";
      for (const input of [fresh(row), fresh(wire), importCanonicalCourse(row)]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.targetCount).toBe(paired ? 2 : undefined);
        expect(fmt(input, "en").includes("both soles")).toBe(paired);
        expect(fmt(input, "th").includes("ฝ่าเท้าทั้งสองข้าง")).toBe(paired);
        expect(hasUntranslatedText(input, "th")).toBe(false);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "g" });
      }
    }
  });

  it("counts both soles independently of a placement restriction on the shared code", () => {
    const display = "Both soles (avoiding broken skin)";
    const site = { coding: [{ system, code: "731075006", display }] };
    for (const [unit, perTarget] of [["spray", true], ["spray", false], ["g", false]] as const) {
      const row = { site, doseAndRate: [{ doseQuantity: { value: 1, unit } }],
        modifierExtension: perTarget ? [{
          url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation", valueCode: "per-target"
        }] : undefined,
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } };
      const wire = { step: [{ component: [{ ...row, site: { concept: site } }] }] };
      for (const input of [fresh(row), fresh(wire), importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
        expect(importCanonicalCourse(input).stages[0].administrations[0].targetCount).toBe(2);
        expect(fmt(input, "en").match(/avoiding broken skin/giu)).toHaveLength(1);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: perTarget ? 4 : 2, unit });
      }
    }
  });

  it("honors a laterality provider for bilateral sole lookup and restores stock wording", () => {
    const original = review6314.getInstructionActionLocaleAdapter("en");
    const coding = { system, code: "731075006:272741003=51440002" };
    expect(review6314.getBodySiteText(coding)).toBe("both soles");
    try {
      review6314.registerInstructionActionLocaleAdapter({ ...original, bodySiteDisplay: () => "sole of foot" });
      expect(review6314.getBodySiteText(coding)).toBe("both soles");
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
  it("keeps a missing lead unit on its own alternative when a measured window changes", () => {
    const unknown = { ...before, quantity: { value: 15 } };
    const measured = (value: number) => ({ ...before, quantity: { value, unit: "min" },
      and: [{ ...after, time: "08:00:00" }] });
    const a = limits([unknown, measured(15)]);
    const known = { ...before, quantity: { value: 15, unit: "min" } };
    const converted = { ...before, quantity: { value: 900, unit: "s" } };
    expect(compareDosages(limits([known]), limits([converted]), { policy: { units: "exact" } }).status).toBe("different");
    // The unresolved lead may match 20 minutes, leaving 15 minutes for the measured alternative.
    const earlier = { ...before, quantity: { value: 20, unit: "min" } };
    expect(compareDosages(limits([unknown, known]), limits([converted, earlier]),
      { policy: { ordering: "multiset" } }).status).toBe("indeterminate");
    for (const ordering of ["clinical", "multiset"] as const) {
      const options = { policy: { ordering } };
      expect(compareDosages(limits([known]), limits([converted]), options).status).toBe("equivalent");
      expect(compareDosages(a, limits([measured(15), known]), options).status).toBe("indeterminate");
      expect(compareDosages(a, limits([measured(15), fresh(unknown)]), options).status).toBe("indeterminate");
      expect(compareDosages(a, limits([fresh(unknown), measured(20)]), options).status).toBe("different");
      expect(compareDosages(limits([measured(20), fresh(unknown)]), a, options).status).toBe("different");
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
    expect(due(dose, "07:55")[0]).toContain("T07:55:00");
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

  it("releases NEXT after a completed multi-event appointment member with phaseStart", () => {
    const prior: Member = { ...amount(1, 0), schedule: { recurrence: {
      ...daily, clocks: ["08:00:00"], count: 2, courseLength: { value: 1, unit: "d", comparator: "~" }
    } } };
    const visit: Member = {
      ...amount(2, 1),
      phaseStart: { anchor: "treatment-start", displacement: { value: 2, unit: day } },
      schedule: { explicitEvents: ["2027-01-04T09:00:00Z", "2027-01-05T09:00:00Z"] }
    };
    const nextDay: Stage = {
      start: { anchor: "previous-phase-next-day" },
      administrations: [{ ...amount(1, 2), schedule: { recurrence: { ...daily, clocks: ["09:00:00"], count: 1 } } }]
    };
    for (const dosage of forms({ kind: "course", stages: [
      { administrations: [prior] }, { administrations: [visit] }, nextDay
    ] })) {
      const options = { ...start, from: "2027-01-03T00:00:00Z" };
      expect(nextDueDoses(dosage, options)).toEqual([
        "2027-01-04T09:00:00+00:00",
        "2027-01-05T09:00:00+00:00",
        "2027-01-06T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 4, durationUnit: day }).totalUnits).toBe(5);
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
      expect(fmt(input, "en")).toMatch(/once daily.*8:00 am or 8:00 pm.*as needed/i);
      expect(fmt(input, "th")).toMatch(/วันละครั้ง.*08:00 หรือ 20:00/u);
      expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/\b1x\/d\b.*08:00.*20:00.*PRN/iu);
    }
    expect(row).toStrictEqual(before);
  });

  it("distinguishes a single daily PRN allowance from two required times", () => {
    for (const asNeeded of [false, true]) {
      const row = { ...dose, asNeeded, timing: { repeat: { frequency: asNeeded ? 1 : 2,
        period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00", "20:00:00"] } } };
      expect(fmt(row, "en")).toContain(asNeeded ? "8:00 am or 8:00 pm" : "8:00 am, 8:00 pm");
      expect(fmt(row, "th")).toContain(asNeeded ? "08:00 หรือ 20:00" : "08:00, 20:00");
    }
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
  it("recognizes an attached dotted clock after the Thai time marker", () => {
    for (const dosage of views(parseSig(start.trimEnd() + "08.30"))) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity?.value).toBe(1);
      expect(member.schedule?.recurrence?.clocks).toEqual(["08:30:00"]);
    }
  });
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

describe("independent timing positions across openings and alternatives", () => {
  const day = FhirPeriodUnit.Day;
  const timing = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3 };
  const oneDay = { durationValue: 1, durationUnit: day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";

  it("retains an independently dated member after a qualified cutoff without opening NEXT", () => {
    const one = (value: number) => [{ quantity: { value, unit: "tab" } }];
    for (const anchor of ["treatment-start", "treatment-day-start"] as const) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ kind: "administration", amounts: one(1), schedule: { recurrence: {
          ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" }
        } } }] },
        { administrations: [{ kind: "administration", amounts: one(2), schedule: { recurrence: {
          ...daily, count: 1, clocks: ["09:00:00"] } }, phaseStart: { anchor, displacement: { value: 2, unit: day } } }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{ kind: "administration", amounts: one(4),
          schedule: { recurrence: { ...daily, count: 1, clocks: ["13:00:00"] } } }] }
      ] };
      const before = structuredClone(course);
      expect(nextDueDoses(course, timing)).toEqual(["2027-01-04T09:00:00+00:00"]);
      expect(nextDueDosesDetailed(course, timing).map(x => x.administration.amounts?.[0].quantity?.value)).toEqual([2]);
      expect(calculateTotalUnits({ ...timing, ...oneDay, dosage: course }).totalUnits).toBe(2);
      expect(course).toStrictEqual(before);
    }
  });

  it("caps coded and numeric PRN opportunities once a day while keeping the late clock eligible", () => {
    for (const numeric of [false, true]) {
      const row = { ...dose, asNeeded: true, timing: {
        ...(!numeric ? { code: { coding: [{ system, code: "QD" }] } } : {}),
        repeat: { ...(numeric ? daily : {}), timeOfDay: ["08:00:00", "20:00:00"] }
      } };
      for (const input of [row, fresh([row]), fresh({ step: [{ component: [row] }] }), importCanonicalCourse(row)]) {
        const before = structuredClone(input);
        const expected = ["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"];
        const options = { ...timing, limit: 2 };
        expect(calculateTotalUnits({ ...options, ...oneDay, dosage: input }).totalUnits).toBe(1);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(x => x.time)).toEqual(expected);
        const late = { ...options, from: "2027-01-04T12:00:00Z" };
        expect(nextDueDoses(input, late)[0]).toBe("2027-01-04T20:00:00+00:00");
        expect(nextDueDoses(input, { ...late, priorDoseTimes: [expected[0]] })[0]).toBe(expected[1]);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("resolves clinic event collisions before rejecting extra daily positions", () => {
    for (const clock of [true, false]) {
      const row = { ...dose, timing: { repeat: { ...daily, when: [EventTiming.Morning, EventTiming.Breakfast],
        ...(clock ? { timeOfDay: ["08:00:00"] } : {}) } } };
      for (const input of [row, fresh([row]), fresh({ step: [{ component: [row] }] }), importCanonicalCourse(row)]) {
        const before = structuredClone(input);
        const options = { ...timing, eventClock: { MORN: "08:00", CM: "08:00" }, limit: 1 };
        expect(nextDueDoses(input, options)).toEqual(["2027-01-04T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...options, ...oneDay }).totalUnits).toBe(1);
        const separated = { ...options, eventClock: { MORN: "08:00", CM: "09:00" } };
        expect(() => nextDueDoses(input, separated)).toThrow(/frequency-clock-count-conflict/);
        expect(() => calculateTotalUnits({ dosage: input, ...separated, ...oneDay }))
          .toThrow(/frequency-clock-count-conflict/);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("carries the original weekday set through a named replacement into the following phase", () => {
    for (const days of ["every Monday Wednesday and Friday ", ""]) {
      const parsed = parseSig("Take 1 tablet " + days + "30 minutes before or 1 hour after breakfast for 2 weeks, " +
        "then increase only the before-breakfast dose to 2 tablets for 2 weeks, then take 1 tablet at the same times for 2 weeks.");
      for (const input of views(parsed)) {
        const stages = importCanonicalCourse(input).stages;
        expect(stages).toHaveLength(3);
        for (const member of stages[2].administrations)
          expect(member.schedule?.recurrence?.dayOfWeek).toEqual(days ? ["mon", "wed", "fri"] : undefined);
      }
    }
  });
});

describe("independent timing position controls", () => {
  const day = FhirPeriodUnit.Day;
  const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  it("keeps the third phase off non-treatment days for either chosen meal branch", () => {
    const parsed = parseSig("Take 1 tablet every Monday Wednesday and Friday 30 minutes before or 1 hour after breakfast for 2 weeks, " +
      "then increase only the before-breakfast dose to 2 tablets for 2 weeks, then take 3 tablets at the same times for 2 weeks.");
    for (const input of views(parsed)) for (const [branch, clock] of [["branch-1", "07:30"], ["branch-2", "09:00"]]) {
      const settings = { ...options, from: "2027-02-01T00:00:00Z", limit: 8,
        eventClock: { CM: "08:00", ACM: "08:00", PCM: "08:00" },
        alternativeChoices: { "event-choice-1": branch } };
      const expected = ["01", "03", "05", "08", "10", "12"].map(d => "2027-02-" + d + "T" + clock + ":00+00:00");
      expect(nextDueDoses(input, settings)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...settings, durationValue: 14, durationUnit: day }).totalUnits).toBe(18);
    }
  });

  it("keeps local QD text distinct from a registered daily ceiling", () => {
    const dosage = { asNeeded: true, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: {
      code: { coding: [{ system: "https://clinic.example/local", code: "QD" }] },
      repeat: { timeOfDay: ["08:00:00", "20:00:00"] }
    } };
    expect(nextDueDoses(dosage, options)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }).totalUnits).toBe(2);
  });

  it("does not open an undated sibling merely because a measured member has a treatment-relative start", () => {
    const amounts = (value: number) => [{ quantity: { value, unit: "tab" } }];
    const daily = { frequency: 1, period: 1, periodUnit: day };
    const first = { kind: "administration" as const, amounts: amounts(1), schedule: { recurrence: {
      ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" as const }
    } } };
    const early = { kind: "administration" as const, amounts: amounts(2), schedule: { recurrence: {
      ...daily, count: 1, clocks: ["09:00:00"] } },
      phaseStart: { anchor: "treatment-start" as const, displacement: { value: 2, unit: day } } };
    const other = { kind: "administration" as const, amounts: amounts(4), schedule: { recurrence: {
      ...daily, count: 1, clocks: ["14:00:00"] } } };
    for (const administrations of [[early, other], [other, early]]) {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [first] }, { administrations }] };
      const start = { ...options, from: "2027-01-06T00:00:00Z" };
      expect(nextDueDoses(course, start)).toEqual(["2027-01-06T09:00:00+00:00"]);
      expect(nextDueDosesDetailed(course, start).map(r => r.administration.amounts?.[0].quantity?.value)).toEqual([2]);
    }
  });
});

describe("opening and recurrence origin remain distinct after an approximate cutoff", () => {
  const day = FhirPeriodUnit.Day;
  const from = "2027-01-05T00:00:00Z";
  const options = { from, timeZone: "UTC", limit: 4 };
  const make = (offset: number): CanonicalCourse => ({ kind: "course", stages: [
    { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day, clocks: ["08:00:00"],
        courseLength: { value: 3, unit: "d", comparator: "~" } } } }] },
    { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
      phaseStart: { anchor: "treatment-start", displacement: { value: offset, unit: day } },
      schedule: { recurrence: { frequency: 1, period: 2, periodUnit: day, clocks: ["09:00:00"],
        courseLength: { value: 5, unit: "d" } } } }] }
  ] });

  it("retains the original two-day phase rhythm when only its later occurrences are admitted", () => {
    const dosage = make(2);
    const known = { ...options, orderedAt: "2027-01-02T00:00:00Z" };
    const expected = ["2027-01-06T09:00:00+00:00", "2027-01-08T09:00:00+00:00"];
    expect(nextDueDoses(dosage, known)).toEqual(expected);
    expect(nextDueDosesDetailed(dosage, known).map(row => row.time)).toEqual(expected);
    expect(calculateTotalUnits({ dosage, ...known, durationValue: 7, durationUnit: day }).totalUnits).toBe(4);
  });

  it("does not invent a treatment-relative opening from the query time", () => {
    const dosage = make(4);
    expect(nextDueDoses(dosage, options).some(t => t.includes("T09:00:00"))).toBe(false);
  });
});

it("retains a finite repeat count touching the Thai cycle period", async () => {
  const { recognizeCycles } = await import("../src/hpsg/rules/timing-rules");
  for (const gap of ["", " "]) {
    const text = "D1 ทุก 28 วัน" + gap + "จำนวน 3 รอบ";
    expect(recognizeCycles(text)).toMatchObject([{ sourceText: text, days: [1], periodDays: 28,
      repeatCount: 3, cycles: 3, events: [], error: "missing-or-unresolved-cycle-anchor" }]);
  }
});

it("shares a trailing meridiem only with an unmarked twelve-hour start", () => {
  for (const [window, start, end] of [
    ["8:00 am-10:00 pm", "08:00:00", "22:00:00"],
    ["12:15-1:00 am", "00:15:00", "01:00:00"],
    ["11:30-1:00 pm", "11:30:00", "13:00:00"],
    ["08:00-10:00", "08:00:00", "10:00:00"]
  ]) {
    const course = parseSig("Take 1 tablet at " + window).meta.canonical.course!;
    expect(course.stages[0].administrations[0].schedule?.recurrence?.clockWindow)
      .toEqual({ start, end, endInclusive: true });
  }
});

describe("Measured meal offsets beside explicit daily clocks", () => {
  const options = { from: "2027-01-03T00:00:00Z", orderedAt: "2027-01-03T00:00:00Z",
    timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2 };
  const schedules = (clock: string, event = EventTiming["Before Breakfast"]) => {
    const row: FhirDosage = { timing: { repeat: { frequency: 1, period: 1, periodUnit: day,
      timeOfDay: [clock], when: [event], offset: 30 } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
    return [importCanonicalCourse(row), row, fresh([row]), fresh({ step: [{ component: [row] }] })];
  };

  it.each([
    [EventTiming["Before Breakfast"], "07:30:00"],
    [EventTiming["After Breakfast"], "08:30:00"]
  ] as const)("counts the resolved %s dose once and retains both origins", (event, clock) => {
    const times = ["03", "04"].map(date => "2027-01-" + date + "T" + clock + "+00:00");
    for (const dosage of schedules(clock, event)) {
      expect(nextDueDoses(dosage, options)).toEqual(times);
      const details = nextDueDosesDetailed(dosage, options);
      expect(details.map(dose => dose.time)).toEqual(times);
      for (const dose of details) {
        expect(dose.origins).toHaveLength(2);
        expect(dose.origins).toEqual(expect.arrayContaining([
          { kind: "anchor", code: event, event: "CM" }, { kind: "clock", clock }
        ]));
      }
      const supply = calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: day });
      expect(supply).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(supply.quantityKind).not.toBe("maximum");
    }
  });

  it("resolves the configured fixed-offset time zone without borrowing a UTC query date", () => {
    const start = "2027-01-02T17:00:00Z";
    const settings = { from: start, orderedAt: start, limit: 1,
      config: { timeZone: "Etc/GMT-7", eventClock: { CM: "08:00" } } };
    for (const dosage of schedules("07:30:00")) {
      expect(nextDueDoses(dosage, settings)).toEqual(["2027-01-03T07:30:00+07:00"]);
      expect(calculateTotalUnits({ dosage, ...settings, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
    }
  });

  it.each([
    ["Asia/Bangkok", "2027-01-02T17:00:00Z", "2027-01-03T07:30:00+07:00", "2027-01-04T07:30:00+07:00"],
    ["America/New_York", "2027-03-13T05:00:00Z", "2027-03-13T07:30:00-05:00", "2027-03-14T07:30:00-04:00"]
  ])("counts the same breakfast instant on each civil date in %s", (timeZone, start, first, second) => {
    const settings = { ...options, timeZone, from: start, orderedAt: start };
    for (const dosage of schedules("07:30:00")) {
      expect(nextDueDoses(dosage, settings)).toEqual([first, second]);
      const details = nextDueDosesDetailed(dosage, settings);
      expect(details.map(dose => dose.time)).toEqual([first, second]);
      expect(details.map(dose => dose.origins?.length)).toEqual([2, 2]);
      expect(calculateTotalUnits({ dosage, ...settings, durationValue: 2, durationUnit: day }).totalUnits).toBe(2);
    }
  });

  it("detects a new clock disagreement on the second source day of a measured recurrence", () => {
    const start = "2027-11-06T04:00:00Z";
    const settings = { from: start, orderedAt: start, limit: 2,
      config: { timeZone: "America/New_York", eventClock: { CM: "02:15" } } };
    for (const dosage of schedules("01:45:00")) {
      const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
      expect(nextDueDoses(dosage, { ...settings, limit: 1 })).toEqual(["2027-11-06T01:45:00-04:00"]);
      expect(calculateTotalUnits({ dosage, ...settings, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
      expect(() => nextDueDoses(dosage, settings)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, settings)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...settings, durationValue: 2, durationUnit: day }))
        .toThrowError(conflict);
    }
  });

  it("rechecks two oppositely shifted events when the clocks fall back", () => {
    const start = "2027-11-06T04:00:00Z";
    const settings = { from: start, orderedAt: start, limit: 2,
      config: { timeZone: "America/New_York", eventClock: { WAKE: "01:15", CM: "02:15" } } };
    const row: FhirDosage = { timing: { repeat: { frequency: 1, period: 1, periodUnit: day,
      when: [EventTiming.Wake, EventTiming["Before Breakfast"]], offset: 30 } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
    for (const dosage of [importCanonicalCourse(row), row, fresh([row]), fresh({ step: [{ component: [row] }] })]) {
      const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
      expect(nextDueDoses(dosage, { ...settings, limit: 1 })).toEqual(["2027-11-06T01:45:00-04:00"]);
      expect(calculateTotalUnits({ dosage, ...settings, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
      expect(() => nextDueDoses(dosage, settings)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, settings)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...settings, durationValue: 2, durationUnit: day }))
        .toThrowError(conflict);
    }
  });

  it.each([
    ["07:31:00", "08:00", "UTC"],
    ["07:31:00", "08:00", "Asia/Bangkok"],
    ["07:30:00.001", "08:00", "UTC"],
    ["23:45:00", "00:15", "UTC"],
    ["01:45:00", "02:15", "America/New_York"]
  ])("retains the conflict for %s beside breakfast at %s in %s", (clock, breakfast, timeZone) => {
    const from = "2027-11-07T04:00:00Z";
    const settings = { from, orderedAt: from, limit: 2, config: { timeZone, eventClock: { CM: breakfast } } };
    const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
    for (const dosage of schedules(clock)) {
      expect(() => nextDueDoses(dosage, settings)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, settings)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...settings, durationValue: 2, durationUnit: day }))
        .toThrowError(conflict);
    }
  });
});

describe("Selected choice paths and actual daily opportunities", () => {
  const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC" };
  const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const event = ["2027-01-04T08:00:00Z", "2027-01-04T20:00:00Z", "2027-01-05T08:00:00Z"];
  const times = event.map(t => t.replace("Z", "+00:00"));
  const forms = (course: CanonicalCourse) => {
    const wire = projectCanonicalCourse(course);
    return [course, fresh(wire.fhir), fresh(wire.fhirNext)];
  };

  it.each([[system, "QD", 1], [system, "BID", 2], ["https://clinic.example/local", "QD", 2]] as const)(
    "applies only a registered daily PRN allowance to explicit events without a repeat (%s %s)",
    (codingSystem, code, units) => {
      const row: FhirDosage = { ...dose, asNeeded: true, timing: { code: { coding: [{ system: codingSystem, code }] }, event } };
      const expected = units === 1 ? [times[0], times[2]] : times;
      for (const dosage of [row, fresh([row]), fresh({ step: [{ component: [row] }] }), importCanonicalCourse(row)]) {
        expect(nextDueDoses(dosage, options)).toEqual(expected);
        const details = nextDueDosesDetailed(dosage, options);
        expect(details.map(x => x.time)).toEqual(expected);
        expect(details[0].administration.schedule?.recurrence?.occurrenceCap).toBeUndefined();
        const late = { ...options, from: "2027-01-04T12:00:00Z" };
        expect(nextDueDoses(dosage, late)[0]).toBe(times[1]);
        expect(nextDueDoses(dosage, { ...late, priorDoseTimes: [times[0]] })[0]).toBe(expected[1]);
        expect(calculateTotalUnits({ dosage, ...options, durationUnit: day, durationValue: 1 }).totalUnits).toBe(units);
      }
    });

  it.each([["daily", 2], ["once daily", 1], ["QD", 1]] as const)(
    "keeps the asserted PRN allowance distinct from the daily interval (%s)", (cadence, amount) => {
      const source = "Take 1 tablet " + cadence + " at 08:00 and 20:00 as needed for pain";
      for (const dosage of views(parseSig(source))) {
        const query = { ...options, limit: 2 };
        const expected = amount === 1 ? [times[0], times[2]] : [times[0], times[1]];
        const due = nextDueDoses(dosage, query);
        expect(due).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(x => x.time)).toEqual(expected);
        expect(nextDueDoses(dosage, { ...query, from: "2027-01-04T12:00:00Z", priorDoseTimes: [times[0]] })[0]).toBe(expected[1]);
        expect(calculateTotalUnits({ dosage, ...query, durationUnit: day, durationValue: 1 }))
          .toMatchObject({ totalUnits: amount, quantityKind: "maximum" });
      }
    });

  it.each([true, false])("borrows a counted completion only within the same nested path (same %s)", same => {
    const choice = (groupId: string) => ({ groupId: "plan", branchId: "A", nested: { groupId, branchId: "active" } });
    const member = (group: string, clock: string, count?: number) => ({ kind: "administration" as const,
      choice: choice(group), amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day, clocks: [clock], count } }
    });
    const course: CanonicalCourse = { kind: "course", stages: [
      { end: { anchor: "treatment-day-start", displacement: { value: 1, unit: "d" } },
        administrations: [member("evening", "08:00:00")] },
      { administrations: [member("evening", "20:00:00"), member(same ? "evening" : "morning", "08:00:00", 3)] }
    ] };
    const query = { ...options, alternativeChoices: { plan: "A", morning: "active", evening: "active" }, limit: 8 };
    for (const dosage of forms(course)) {
      const expected = ["04T08", "05T08", "05T20", "06T08", "06T20", "07T08",
        ...(same ? [] : ["07T20", "08T20"])].map(t => "2027-01-" + t + ":00:00+00:00");
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, query).map(d => d.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 6, durationUnit: day }).totalUnits).toBe(same ? 6 : 9);
    }
  });

  it.each(["weekday", "date"])("ignores a clock disagreement on a held fall-back day (%s)", hold => {
    const start = "2027-11-06T04:00:00Z";
    const query = { from: start, orderedAt: start, limit: 2, timeZone: "America/New_York", eventClock: { CM: "02:15" } };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration",
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      ...(hold === "date" ? { excludedDates: ["2027-11-07"] } : { excludedWeekdays: [FhirDayOfWeek.Sunday] }),
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day, clocks: ["01:45:00"],
        anchors: [EventTiming["Before Breakfast"]], offset: 30 } }
    }] }] };
    const expected = ["2027-11-06T01:45:00-04:00", "2027-11-08T01:45:00-05:00"];
    for (const dosage of forms(course)) {
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, query).map(d => d.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: day }).totalUnits).toBe(2);
    }
  });

  it.each([false, true])("keeps a retained alternative beside an independent count, dated=%s", dated => {
    const dose = (clock: string, count?: number, start?: string) => ({ kind: "administration" as const,
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day, clocks: [clock], count,
        ...(start ? { calendarWindow: { start } } : {}) } }
    });
    const morning = { ...dose(dated ? "09:00:00" : "08:00:00"), choice: { groupId: "meal", branchId: "before" } };
    const course: CanonicalCourse = { kind: "course", stages: [
      { end: { anchor: "treatment-day-start", displacement: { value: 1, unit: "d" } },
        administrations: [morning, dose(dated ? "08:00:00" : "20:00:00")] },
      { administrations: [morning, dated ? dose("08:00:00", 2, "2027-01-05") : dose("18:00:00", 2)] }
    ] };
    const query = { ...options, alternativeChoices: { meal: "before" }, limit: 7 };
    const expected = (dated
      ? ["04T08", "04T09", "05T08", "05T09", "06T08", "06T09", "07T09"]
      : ["04T08", "04T20", "05T08", "05T18", "06T08", "06T18", "07T08"])
      .map(t => "2027-01-" + t + ":00:00+00:00");
    for (const dosage of forms(course)) {
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, query).map(d => d.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: day }).totalUnits).toBe(7);
    }
  });

  it("keeps the evening continuation on its own counted path beside a longer branch", () => {
    const member = (groupId: string, clock: string, count?: number) => ({
      kind: "administration" as const, amounts: [{ quantity: { value: 1, unit: "tab" } }],
      choice: { groupId: "plan", branchId: "A", nested: { groupId, branchId: "active" } },
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day, clocks: [clock], count } }
    });
    const course: CanonicalCourse = { kind: "course", stages: [
      { end: { anchor: "treatment-day-start", displacement: { value: 1, unit: "d" } },
        administrations: [member("short", "08:00:00")] },
      { administrations: [member("short", "20:00:00"), member("short", "08:00:00", 2), member("long", "12:00:00", 4)] }
    ] };
    const query = { ...options, alternativeChoices: { plan: "A", short: "active", long: "active" }, limit: 12 };
    for (const dosage of forms(course)) {
      const expected = ["04T08", "05T08", "05T12", "05T20", "06T08", "06T12", "07T12", "08T12"]
        .map(t => "2027-01-" + t + ":00:00+00:00");
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, query).map(d => d.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 6, durationUnit: day }).totalUnits).toBe(8);
    }
  });

  it("still checks the entire eligible fall-back day after its first clock", () => {
    const row: FhirDosage = { ...dose, timing: { repeat: { frequency: 1, period: 1, periodUnit: day,
      timeOfDay: ["01:45:00"], when: [EventTiming["Before Breakfast"]], offset: 30 } } };
    const start = "2027-11-06T04:00:00Z";
    const query = { from: "2027-11-07T06:00:00Z", orderedAt: start, limit: 1, timeZone: "America/New_York", eventClock: { CM: "02:15" } };
    for (const dosage of [row, fresh([row]), fresh({ step: [{ component: [row] }] }), importCanonicalCourse(row)]) {
      const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
      expect(() => nextDueDoses(dosage, query)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(conflict);
    }
  });
});

describe("Independent appointment precision and selected round limits", () => {
  const day = FhirPeriodUnit.Day;
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const visit = { ...query, orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-04T00:00:00Z",
    eventClock: { CM: "08:00", CV: "18:00" } };
  const at = "2027-01-04T09:00:00Z";
  const uncertain = expect.objectContaining({ code: "timing-required" });
  const courses = (explicitEvents: string[], meals = false) => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { ...daily, clocks: ["08:00:00"],
          courseLength: { value: 1, unit: "d", comparator: "~" } } }
      }] },
      { administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
        schedule: { explicitEvents, recurrence: meals
          ? { ...daily, frequency: 3, anchors: [EventTiming["After Meal"]] } : undefined }
      }] }
    ] };
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };

  it.each([true, false])("keeps a timestamp beside a partial event without all three required meal clocks, reversed %s", reversed => {
    for (const dosage of courses(reversed ? ["2027-02", at] : [at, "2027-02"], true)) {
      const expected = ["2027-01-04T09:00:00+00:00"];
      expect(nextDueDoses(dosage, visit)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, visit).map(d => d.time)).toEqual(expected);
      expect(calculateTotalUnits({ ...visit, dosage, durationValue: 1, durationUnit: day }).totalUnits).toBe(2);
      const from = "2027-02-01T00:00:00Z";
      expect(nextDueDoses(dosage, { ...visit, from })).toEqual([]);
      expect(() => calculateTotalUnits({ ...visit, dosage, from, durationValue: 1, durationUnit: day })).toThrowError(uncertain);
    }
  });

  it.each(["2027-02", "2027"])("requires timing only inside the unresolved visit period %s", partial => {
    for (const dosage of courses([partial])) {
      const options = { ...visit, from: "2027-02-05T12:00:00Z" };
      expect(nextDueDoses(dosage, options)).toEqual([]);
      expect(nextDueDosesDetailed(dosage, options)).toEqual([]);
      const supply = (from: string) => calculateTotalUnits({ ...visit, dosage, from, durationValue: 1, durationUnit: day });
      expect(supply("2028-01-01T00:00:00Z").totalUnits).toBe(0);
      expect(() => supply(options.from)).toThrowError(uncertain);
    }
  });

  it("does not close an unlocated visit at midnight after a precise appointment", () => {
    for (const dosage of courses([at, "2027-01-05"])) {
      expect(nextDueDoses(dosage, visit)).toEqual(["2027-01-04T09:00:00+00:00"]);
      const supply = (from: string) => calculateTotalUnits({ ...visit, dosage, from, durationValue: 1, durationUnit: FhirPeriodUnit.Hour });
      expect(supply("2027-01-04T09:00:00Z").totalUnits).toBe(2);
      expect(supply("2027-01-06T00:00:00Z").totalUnits).toBe(0);
      expect(() => supply("2027-01-05T12:00:00Z")).toThrowError(uncertain);
    }
  });

  const subtotal = expect.stringContaining("Subtotal only. An appointment without a resolved time was not counted.");

  it("reports the known quantity beside an unresolved appointment date", () => {
    for (const dosage of courses([at, "2027-01-05"])) {
      const result = calculateTotalUnits({ ...visit, dosage, from: "2027-01-04T09:00:00Z", durationValue: 2, durationUnit: day });
      expect(result).toMatchObject({ totalUnits: 2, explanation: subtotal });
    }
  });

  it("keeps an earlier phase's quantity when the later appointment has no time", () => {
    for (const dosage of courses(["2027-01-04"])) {
      const result = calculateTotalUnits({ ...visit, dosage, from: "2027-01-02T00:00:00Z", durationValue: 3, durationUnit: day });
      expect(result).toMatchObject({ totalUnits: 1, explanation: subtotal });
      expect(() => calculateTotalUnits({ ...visit, dosage, durationValue: 1, durationUnit: day })).toThrowError(uncertain);
    }
  });

  it("keeps the single real dose on a spring-forward day", () => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: {
      ...daily, timeOfDay: ["02:30:00"], when: [EventTiming["Before Breakfast"]], offset: 60 } } };
    const spring = { from: "2027-03-13T05:00:00Z", orderedAt: "2027-03-13T05:00:00Z", limit: 3,
      timeZone: "America/New_York", eventClock: { CM: "03:30" } };
    for (const dosage of [row, importCanonicalCourse(row)]) {
      expect(nextDueDoses(dosage, spring)).toEqual(["2027-03-13T02:30:00-05:00",
        "2027-03-14T01:30:00-05:00", "2027-03-15T02:30:00-04:00"]);
      expect(calculateTotalUnits({ ...spring, dosage, durationValue: 3, durationUnit: day }).totalUnits).toBe(3);
    }
  });

  it("keeps authored rounds when a capped course cannot place its optional upper rounds", () => {
    const sourceText = "Rinse 10 mL before 8 am";
    const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en",
      primaryOwnership: { administrationActionIndex: 0 }, actions: [{ force: AdviceForce.Sequence,
        predicate: { lemma: "rinse", display: "Rinse" }, sourceText, span: { start: 0, end: sourceText.length },
        args: [{ role: AdviceArgumentRole.Time, text: "8 am", normalized: "08:00", relation: AdviceRelation.Before }] }] };
    const base = importCanonicalCourse({ extension: [buildInstructionGraphExtension(graph)!],
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { repeat: { ...daily, frequencyMax: 2, boundsDuration: { value: 2, unit: "d" } } } });
    const course: CanonicalCourse = { ...base, cycleInterval: { value: 1, unit: "d" }, cycleCount: 2,
      stages: [{ ...base.stages[0], administrations: [{
        ...(base.stages[0].administrations[0] as Extract<CanonicalCourse["stages"][number]["administrations"][number], { kind: "administration" }>),
        limits: [{ scope: "period", amount: { value: 100, unit: "mL" }, period: { value: 24, unit: "h" } }] }] }] };
    const result = calculateTotalUnits({ dosage: course, orderedAt: "2027-01-01T00:00:00Z",
      from: "2027-01-01T00:00:00Z", timeZone: "UTC", durationValue: 4, durationUnit: day,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["07:00"], "freq:2/d": ["08:00", "20:00"] } } });
    expect(result.totalUnits).toBeGreaterThan(0);
    expect(result.explanation).toContain("Scheduled subtotal only.");
  });

  it.each(["8:00", "08:00:00"])("honors primary limits without rewriting the supplied clock %s", normalized => {
    const sourceText = "Rinse 10 mL before 8 am";
    const graph: CanonicalInstructionGraph = {
      sourceText, sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
      actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" },
        sourceText, span: { start: 0, end: sourceText.length }, args: [
          { role: AdviceArgumentRole.Time, text: "8 am", normalized, relation: AdviceRelation.Before }
        ] }]
    };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!],
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }], timing: { repeat: daily } };
    for (const dosage of [fresh(row), fresh(toDosageDetails([row]))]) {
      const due = (clock: string) => nextDueDoses(dosage, {
        ...query, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } }
      });
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph?.actions[0]
        .args[0].normalized).toBe(normalized);
      expect(due("07:00")[0]).toContain("T07:00:00");
      expect(() => due("09:00")).toThrow(/time limits/);
    }
  });
});

it("closes each independently opened recurrence at the next authored restart", () => {
  const member: Member = {
    kind: "administration", amounts: amounts(2),
    phaseStart: { anchor: "treatment-start", displacement: { value: 2, unit: day } },
    schedule: { recurrence: { ...daily, clocks: ["09:00:00"] } }
  };
  const course: CanonicalCourse = { kind: "course", stages: [
    { administrations: [induction(2)] }, { administrations: [member, once(4, 20)] },
    { start: { anchor: "treatment-start", displacement: { value: 4, unit: day } }, administrations: [once(3, 10)] }
  ] };
  const p = projectCanonicalCourse(course);
  for (const dosage of [course, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext))]) {
    const opts = { orderedAt, from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 6 };
    const points = ["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00", "2027-01-06T10:00:00+00:00"];
    expect(nextDueDoses(dosage, opts)).toEqual(points);
    expect(nextDueDosesDetailed(dosage, opts).map(d => [d.time, d.administration.amounts?.[0].quantity?.value]))
      .toEqual([[points[0], 2], [points[1], 2], [points[2], 3]]);
    expect(calculateTotalUnits({ dosage, ...opts, durationValue: 3, durationUnit: day }).totalUnits).toBe(7);
  }
});

it.each([true, false])("keeps later meals available under the daily PRN cap with a dated event %s", dated => {
  for (const asNeeded of [true, false]) {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: amounts(1), asNeeded, schedule: {
        ...(dated ? { explicitEvents: ["2027-01-02"] } : {}),
        recurrence: { ...daily, anchors: [EventTiming["Before Meal"]], courseLength: { value: 1, unit: "d" } }
      }
    }] }] };
    const p = projectCanonicalCourse(course);
    for (const dosage of [course, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext))]) {
      for (const recorded of [false, true]) {
        const opts = {
          orderedAt, from: "2027-01-02T12:00:00Z", limit: 3, timeZone: "UTC",
          eventClock: { CM: "08:00", CD: "12:30", CV: "18:30" },
          ...(recorded ? { priorDoseTimes: ["2027-01-02T08:00:00Z"] } : {})
        };
        const due = asNeeded && !recorded ? ["2027-01-02T12:30:00+00:00"] : [];
        expect(nextDueDoses(dosage, opts)).toEqual(due);
        expect(nextDueDosesDetailed(dosage, opts).map(d => d.time)).toEqual(due);
        expect(calculateTotalUnits({ ...opts, dosage, durationValue: 1, durationUnit: day }).totalUnits).toBe(due.length);
      }
    }
  }
});



describe("Exact procedural appointments on distinct alternative branches", () => {
  const q = { ...query, eventClock: { NOON: "12:00" } };
  it.each([
    ["Wash the wound at 07:00 or 17:00.", false, false, false],
    ["Wash the wound daily at 07:00 or at 17:00.", false, true, false],
    ["Take 1 tablet at noon. Wash the wound at 07:00 or 17:00.", true, false, false],
    ["Take 1 tablet at noon. Wash the wound once daily at 07:00 or at 17:00.", true, true, false],
    ["Wash the wound at 07:00 or 17:00. Take 1 tablet at noon.", true, false, false],
    ["Take 1 tablet at noon. Apply to the wound daily at 07:00 or 17:00.", true, true, true],
    ["รับประทาน 1 เม็ด ตอนเที่ยง. ล้างแผลเวลา 07:00 หรือ 17:00", true, false, false],
    ["ล้างแผลเวลา 07:00 หรือ เวลา 17:00", false, false, false]
  ] as const)("keeps exact procedure choices and separate medication rounds in %s", (source, tablet, daily, requiresDose) => {
    for (const input of views(parseSig(source))) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      const choices = members.filter(member => member.choice);
      expect(choices).toHaveLength(2);
      expect(choices[0].choice!.groupId).toBe(choices[1].choice!.groupId);
      expect(choices[0].choice!.branchId).not.toBe(choices[1].choice!.branchId);
      expect(members.filter(member => !member.choice)).toHaveLength(tablet ? 1 : 0);
      if (tablet) expect(members.find(member => !member.choice)?.amounts?.[0].quantity)
        .toMatchObject({ value: 1, unit: "tab" });
      expect(() => nextDueDoses(input, q)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(() => calculateTotalUnits({ ...q, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      for (const [i, member] of choices.entries()) {
        expect(member.amounts).toBeUndefined();
        expect(member.method).toBeDefined();
        expect(member.target).toBeDefined();
        const at = i ? "17:00" : "07:00";
        expect(member.schedule?.recurrence?.clocks).toEqual([at + ":00"]);
        if (daily) expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        const { groupId, branchId } = member.choice!;
        const selected = { ...q, alternativeChoices: { [groupId]: branchId } };
        expect(nextDueDoses(input, selected).filter(x => x.startsWith("2027-01-01")).map(x => x.slice(11, 16)))
          .toEqual(tablet ? [at, "12:00"].sort() : [at]);
        const supply = (days: number) => calculateTotalUnits({
          ...selected, dosage: input, durationValue: days, durationUnit: FhirPeriodUnit.Day
        });
        if (requiresDose) expect(() => supply(1)).toThrowError(expect.objectContaining({ code: "missing-dose" }));
        else {
          expect(supply(1)).toMatchObject(tablet ? { totalUnits: 1, unit: "tab" } : { totalUnits: 0 });
          expect(supply(2)).toMatchObject(tablet ? { totalUnits: 2, unit: "tab" } : { totalUnits: 0 });
        }
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(" or ");
      expect(th).toContain("หรือ");
      for (const clock of ["07:00", "17:00"]) expect(th.split(clock)).toHaveLength(2);
      expect(en.split("7:00 am")).toHaveLength(2);
      expect(en.split("5:00 pm")).toHaveLength(2);
    }
  });
  it("keeps additive Wash appointments and a supplemental oral rinse distinct", () => {
    for (const input of views(parseSig("Wash the wound at 07:00 and 17:00.")))
      expect(nextDueDoses(input, { ...q, limit: 2 }).map(x => x.slice(11, 16))).toEqual(["07:00", "17:00"]);
    for (const input of views(parseSig("Rinse mouth at 07:00 or 17:00."))) {
      expect(nextDueDoses(input, q)).toEqual([]);
      expect(importCanonicalCourse(input).stages[0].administrations).toHaveLength(1);
    }
  });
});

describe("Procedural clock alternatives after an independent medication", () => {
  const times = { ...query, eventClock: { NOON: "12:00" }, limit: 2 };
  it.each([
    "Take 1 tablet at noon. Wash the wound before 08:00 or after 17:00.",
    "Take 1 tablet at 12:00. Wash the wound before 08:00 or after 17:00.",
    "รับประทาน 1 เม็ด เวลา 12:00 น. ล้างแผลก่อน 08:00 หรือ หลัง 17:00",
    "Take 1 tablet at noon. Apply to the wound before 08:00 or after 17:00."
  ])("keeps the tablet at noon and both limits on the procedure for %s", source => {
    for (const input of views(parseSig(source))) {
      expect(nextDueDoses(input, times)).toEqual(["2027-01-01T12:00:00+00:00", "2027-01-02T12:00:00+00:00"]);
      expect(calculateTotalUnits({ ...times, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2 });
      const bounds = importCanonicalCourse(input).stages.some(stage => stage.administrations.some(member =>
        member.syntax?.instructionGraph?.actions.some(action => action.args.some(arg =>
          arg.role === AdviceArgumentRole.Time && arg.clockAlternatives?.length === 2 &&
          arg.clockAlternatives[0].relation === AdviceRelation.Before && arg.clockAlternatives[0].time === "08:00:00" &&
          arg.clockAlternatives[1].relation === AdviceRelation.After && arg.clockAlternatives[1].time === "17:00:00"))));
      expect(bounds).toBe(true);
      for (const locale of ["en", "th"]) {
        const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(label.split("08:00")).toHaveLength(2);
        expect(label.split("17:00")).toHaveLength(2);
        const procedure = label.match(locale === "en"
          ? /\b(?:wash|apply)\b[^.;\n]*/giu : /(?:^|[.;])\s*(?:ล้าง|ทา(?!น))[^.;\n]*/gu);
        expect(procedure).toHaveLength(1);
        expect(procedure![0]).toMatch(locale === "en"
          ? /\bbefore\s+08:00(?::00)?\s+or\s+after\s+17:00(?::00)?\b/iu
          : /ก่อน\s*08:00(?::00)?\s*หรือ\s*หลัง\s*17:00(?::00)?/u);
        const tablet = label.match(locale === "en"
          ? /\btake\b[^.;\n]*\btablet\b[^.;\n]*/giu : /(?:รับประทาน|ทาน)[^.;\n]*เม็ด[^.;\n]*/gu);
        expect(tablet).toHaveLength(1);
        expect(tablet![0]).not.toMatch(/08:00|17:00/u);
      }
    }
  });
  it("retains a real second medication appointment beyond the procedural limits", () => {
    const source = "Take 1 tablet at noon. Wash the wound before 08:00 or after 17:00. Take 2 tablets at 19:00.";
    for (const input of views(parseSig(source))) {
      expect(nextDueDoses(input, times)).toEqual(["2027-01-01T12:00:00+00:00", "2027-01-01T19:00:00+00:00"]);
      expect(calculateTotalUnits({ ...times, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 6 });
    }
  });
});

describe("Independent procedure appointments after an oral dose", () => {
  it.each([
    "Take 1 tablet at noon. Wash the wound at 07:00.",
    "Take 1 tablet at noon. Wash the wound daily at 07:00.",
    "Take 1 tablet at noon; apply to the wound once daily at 07:00.",
    "รับประทาน 1 เม็ด ตอนเที่ยง. ล้างแผลเวลา 07:00",
    "รับประทาน 1 เม็ด เวลา 12:00 น. ล้างแผลเวลา 07:00",
    "รับประทาน 1 เม็ด เวลา 12:00 ล้างแผลเวลา 07:00",
    "รับประทาน 1 เม็ด ตอนเที่ยง ล้างแผลเวลา 07:00",
    "รับประทาน 1 เม็ด เวลา 12:00 น. ล้างแผลทุกวันเวลา 07:00",
  ])("keeps the procedure time off the tablet for %s", source => {
    for (const input of views(parseSig(source))) {
      const stages = importCanonicalCourse(input).stages;
      const members = stages[0].administrations;
      expect(stages).toHaveLength(1);
      expect(members).toHaveLength(2);
      const [dose, procedure] = members;
      expect(dose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(procedure.amounts).toBeUndefined();
      expect(procedure.schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
      expect(dose.schedule?.recurrence?.clocks ?? []).not.toContain("07:00:00");
      const times = { ...query, eventClock: { NOON: "12:00" }, limit: 2 };
      expect(nextDueDoses(input, times)).toEqual(["2027-01-01T07:00:00+00:00", "2027-01-01T12:00:00+00:00"]);
      const supply = () => calculateTotalUnits({ ...times, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
      if (source.includes("apply")) expect(supply).toThrowError(expect.objectContaining({ code: "missing-dose" }));
      else expect(supply()).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });
});

it.each([
  "Take 1 tablet at noon. Wash the wound once daily before 08:00 or after 17:00.",
  "Take 1 tablet at noon. Wash the wound once daily, before 08:00 or after 17:00.",
  "รับประทาน 1 เม็ด ตอนเที่ยง. ล้างแผลวันละครั้งก่อน08:00หรือหลัง17:00",
  "รับประทาน 1 เม็ด เวลา 12:00 น. ล้างแผลวันละครั้งก่อน08:00หรือหลัง17:00",
  "รับประทาน 1 เม็ด เวลา 12:00 ล้างแผลวันละครั้งก่อน08:00หรือหลัง17:00",
])("gives the later procedure its own bounded round in %s", source => {
  for (const input of views(parseSig(source))) {
    const stages = importCanonicalCourse(input).stages;
    const members = stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[1].amounts).toBeUndefined();
    expect(members[1].syntax?.instructionGraph?.actions.some(action => action.args.some(arg =>
      arg.clockAlternatives?.length === 2 && arg.clockAlternatives[0].relation === AdviceRelation.Before &&
      arg.clockAlternatives[1].relation === AdviceRelation.After))).toBe(true);
    const times = { ...query, eventClock: { NOON: "12:00" }, limit: 2,
      frequencyDefaults: { byCode: { QD: ["07:30"] }, byFrequency: { "freq:1/d": ["07:30"] } } };
    expect(nextDueDoses(input, times)).toEqual(["2027-01-01T07:30:00+00:00", "2027-01-01T12:00:00+00:00"]);
    expect(() => nextDueDoses(input, { ...times, frequencyDefaults: { byCode: { QD: ["12:00"] }, byFrequency: { "freq:1/d": ["12:00"] } } }))
      .toThrow(/time limits/);
  }
});

it.each([
  "ล้างแผลวันละครั้งก่อน08:00หรือหลัง17:00 รับประทาน 1 เม็ด เวลา 12:00",
  "ล้างแผลวันละครั้งก่อน 08:00 หรือหลัง 17:00 น. รับประทาน 1 เม็ด เวลา 12:00",
  "Wash the wound once daily before 08:00 or after 17:00. Take 1 tablet at noon.",
])("keeps the first procedure's limits before a measured dose in %s", source => {
  for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].amounts).toBeUndefined();
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const times = { ...query, eventClock: { NOON: "12:00" }, limit: 2,
      frequencyDefaults: { byCode: { QD: ["07:30"] }, byFrequency: { "freq:1/d": ["07:30"] } } };
    expect(nextDueDoses(input, times)).toEqual(["2027-01-01T07:30:00+00:00", "2027-01-01T12:00:00+00:00"]);
  }
});
it.each(["Take 1 tablet daily. Use at 08:00.", "Take 1 tablet daily. Take at 08:00."])(
  "keeps a timing-only continuation on the same dose in %s", source => {
    for (const input of views(parseSig(source))) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });

describe("Independent administrations with a fronted limit", () => {
  it.each([
    ["Take 1 tablet daily, before 08:00 take 2 tablets.", true],
    ["Take 1 tablet daily, after 17:00 take 2 tablets.", true],
    ["Take 1 tablet daily, before 08:00, take 2 tablets.", true],
    ["Wash the wound daily, before 08:00 take 2 tablets.", false],
    ["ล้างแผลวันละครั้ง, ก่อน 08:00 รับประทาน 2 เม็ด", false],
    ["รับประทาน 1 เม็ด วันละครั้ง, หลัง 17:00 รับประทาน 2 เม็ด", true],
  ] as const)("keeps a fronted limit on the following dose in %s", (source, firstDose) => {
    for (const dosage of views(parseSig(source))) {
      const members = importCanonicalCourse(dosage).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity?.value).toBe(firstDose ? 1 : undefined);
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(members[1].target).toBeUndefined();
      expect(members[0].schedule?.recurrence?.frequency).toBe(1);
      expect(members[1].schedule?.recurrence?.frequency).toBeUndefined();
      expect(members[1].schedule?.recurrence?.clocks).toBeUndefined();
      const clause = members[1].syntax!, graph = clause.instructionGraph!;
      const primary = primaryInstructionOwnership(graph, clause).administrationActionIndex;
      expect(primary).toBeDefined();
      expect(graph.actions[primary!].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time,
        relation: source.includes("08:00") ? AdviceRelation.Before : AdviceRelation.After,
        normalized: source.includes("08:00") ? "08:00:00" : "17:00:00"
      }));
    }
  });
});

describe("Positioned text-only daily PRN allowance", () => {
  const standard = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const supplied = (
    code: NonNullable<FhirDosage["timing"]>["code"],
    repeat: NonNullable<NonNullable<FhirDosage["timing"]>["repeat"]> = {}
  ): FhirDosage => ({
    asNeeded: true,
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { code, repeat: {
      timeOfDay: ["08:00:00", "20:00:00"],
      boundsPeriod: { start: "2027-01-02T00:00:00Z", end: "2027-01-02T23:59:59Z" },
      ...repeat
    } }
  });
  const independentViews = (row: FhirDosage) => {
    const canonical = importCanonicalCourse(row);
    return [row, fresh(canonical), fresh(projectCanonicalCourse(canonical).fhirNext)];
  };
  const query = { orderedAt: "2027-01-02T00:00:00Z",
    from: "2027-01-02T12:00:00Z", timeZone: "UTC", limit: 3 };
  const recorded = { ...query, priorDoseTimes: ["2027-01-02T08:00:00Z"] };
  const later = ["2027-01-02T20:00:00+00:00"];
  const remaining = (input: Parameters<typeof nextDueDoses>[0], capped: boolean) => {
    const noPrior = nextDueDoses(input, query);
    const noPriorDetails = nextDueDosesDetailed(input, query);
    const noPriorSupply = calculateTotalUnits({ ...query, dosage: input,
      durationValue: 1, durationUnit: FhirPeriodUnit.Day });
    const withPrior = nextDueDoses(input, recorded);
    const withPriorDetails = nextDueDosesDetailed(input, recorded);
    const withPriorSupply = calculateTotalUnits({ ...recorded, dosage: input,
      durationValue: 1, durationUnit: FhirPeriodUnit.Day });
    expect(noPrior).toEqual(later);
    expect(noPriorDetails.map(dose => dose.time)).toEqual(later);
    expect(noPriorDetails[0]).toMatchObject({ asNeeded: true,
      administration: { amounts: [{ quantity: { value: 1, unit: "tab" } }] } });
    expect(noPriorSupply).toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "maximum" });
    expect(withPrior).toEqual(capped ? [] : later);
    expect(withPriorDetails.map(dose => dose.time)).toEqual(capped ? [] : later);
    expect(withPriorSupply).toMatchObject({ totalUnits: capped ? 0 : 1, unit: "tab", quantityKind: "maximum" });
  };

  it.each(["QD", "qd"])("uses the displayed daily PRN allowance for text %s after a recorded dose", text => {
    for (const input of independentViews(supplied({ text }))) {
      remaining(input, true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/once daily.*8:00 am or 8:00 pm.*as needed/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/วันละครั้ง.*08:00 หรือ 20:00.*เมื่อจำเป็น/u);
    }
  });

  it("keeps a standard QD coding as the positioned daily PRN allowance", () => {
    for (const input of independentViews(supplied({ coding: [{ system: standard, code: "QD" }] }))) {
      remaining(input, true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/once daily.*8:00 am or 8:00 pm.*as needed/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/วันละครั้ง.*08:00 หรือ 20:00.*เมื่อจำเป็น/u);
    }
  });

  it("does not derive a daily PRN cap from text beside a foreign-system QD coding", () => {
    const row = supplied({ text: "qd", coding: [{ system: "https://clinic.example/timing", code: "QD" }] });
    for (const input of independentViews(row)) {
      remaining(input, false);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/qd.*8:00 am, 8:00 pm.*as needed/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/qd.*08:00, 20:00.*เมื่อจำเป็น/u);
    }
  });

  it("keeps a twice-daily coding authoritative over the daily text on positioned PRN", () => {
    const row = supplied({ text: "qd", coding: [{ system: standard, code: "BID" }] });
    for (const input of independentViews(row)) {
      remaining(input, false);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/twice daily.*8:00 am, 8:00 pm.*as needed/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/วันละ 2 ครั้ง.*08:00, 20:00.*เมื่อจำเป็น/u);
    }
  });

  it("keeps the explicit two-per-day PRN recurrence beside daily text", () => {
    const row = supplied({ text: "qd" }, { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day });
    for (const input of independentViews(row)) {
      remaining(input, false);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/twice daily.*8:00 am, 8:00 pm.*as needed/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/วันละ 2 ครั้ง.*08:00, 20:00.*เมื่อจำเป็น/u);
    }
  });
});

describe("C35 owned visit dates, PRN cycles and inherited positions", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day, hour = FhirPeriodUnit.Hour;
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const amount = (value: number): Member => ({ kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }] });
  const forms = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const options = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 4 };
  const appointment = (partial: string, cap: "count" | "countMax"): CanonicalCourse => ({
    kind: "course", stages: [
      { administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 2, clocks: ["08:30:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
      { administrations: [{ ...amount(1), schedule: {
        recurrence: { [cap]: 1 }, explicitEvents: [partial, "2027-01-04T09:00:00Z"]
      } }] }
    ]
  });
  it.each(["count", "countMax"] as const)("excludes a wholly expired partial visit before the %s appointment", cap => {
    const query = { ...options, from: "2027-01-04T00:00:00Z" };
    const observed = forms(appointment("2026-12", cap)).map(dosage => ({
      due: nextDueDoses(dosage, query),
      detail: nextDueDosesDetailed(dosage, query).map(row => row.time),
      units: calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day }).totalUnits,
      dates: importCanonicalCourse(dosage).stages[1].administrations[0].schedule?.explicitEvents
    }));
    expect(observed).toEqual([0, 1, 2].map(() => ({
      due: ["2027-01-04T09:00:00+00:00"], detail: ["2027-01-04T09:00:00+00:00"],
      units: 1, dates: ["2026-12", "2027-01-04T09:00:00Z"]
    })));
  });
  it.each(["count", "countMax"] as const)("keeps an overlapping partial month unresolved for %s", cap => {
    const query = { ...options, from: "2027-01-04T00:00:00Z" };
    for (const dosage of forms(appointment("2027-01", cap))) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    }
  });
  const cycles = (track: boolean, rolling = false): CanonicalCourse => ({
    kind: "course",
    ...(track ? { trackCycles: [{ members: [0], interval: { value: 12, unit: "h" }, count: 2 }] }
      : { cycleInterval: { value: 12, unit: "h" }, cycleCount: 2 }),
    stages: [{ administrations: [{
      ...amount(1), sourceMember: 0, asNeeded: true,
      schedule: { recurrence: { ...daily, clocks: ["08:00:00", "20:00:00"],
        courseLength: { value: 18, unit: "h" },
        ...(rolling ? { occurrenceCap: { max: 1, period: 24, periodUnit: hour } } : {}) } }
    }] }]
  });
  it.each([false, true])("keeps both independent allowances with track=%s", track => {
    const observed = forms(cycles(track)).map(dosage => ({
      due: nextDueDoses(dosage, options),
      detail: nextDueDosesDetailed(dosage, options).map(row => row.time),
      units: calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }).totalUnits
    }));
    const due = ["2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"];
    expect(observed).toEqual([0, 1, 2].map(() => ({ due, detail: due, units: 2 })));
  });
  it.each([false, true])("charges morning history only to its cycle with track=%s", track => {
    const query = { ...options, from: "2027-01-02T19:00:00Z", priorDoseTimes: ["2027-01-02T08:00:00Z"] };
    const observed = forms(cycles(track)).map(dosage => ({
      due: nextDueDoses(dosage, query),
      detail: nextDueDosesDetailed(dosage, query).map(row => row.time),
      units: calculateTotalUnits({ dosage, ...query, durationValue: 5, durationUnit: hour }).totalUnits
    }));
    const due = ["2027-01-02T20:00:00+00:00"];
    expect(observed).toEqual([0, 1, 2].map(() => ({ due, detail: due, units: 1 })));
  });
  it.each([false, true])("spends the second cycle's allowance on its own recorded use with track=%s", track => {
    const query = { ...options, from: "2027-01-02T19:00:00Z",
      priorDoseTimes: ["2027-01-02T08:00:00Z", "2027-01-02T18:30:00Z"] };
    for (const dosage of forms(cycles(track))) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 5, durationUnit: hour }).totalUnits).toBe(0);
    }
  });
  it("retains actual history in a separately authored rolling cap", () => {
    const query = { ...options, from: "2027-01-02T19:00:00Z", priorDoseTimes: ["2027-01-02T08:00:00Z"] };
    for (const dosage of forms(cycles(false, true))) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 5, durationUnit: hour }).totalUnits).toBe(0);
    }
  });
  it("shares a civil-day cap when an elapsed repeat overlaps only at the daylight-saving transition", () => {
    const query = { ...options, orderedAt: "2027-11-07T00:00:00-04:00", from: "2027-11-07T00:00:00-04:00",
      timeZone: "America/New_York" };
    for (const track of [false, true]) {
      const course: CanonicalCourse = { kind: "course",
        ...(track ? { trackCycles: [{ members: [0], interval: { value: 24, unit: "h" }, count: 2 }] }
          : { cycleInterval: { value: 24, unit: "h" }, cycleCount: 2 }),
        stages: [{ administrations: [{ ...amount(1), sourceMember: 0, asNeeded: true, schedule: {
          recurrence: { ...daily, clocks: ["23:30:00"], courseLength: { value: 1, unit: day } }
        } }] }] };
      for (const dosage of forms(course)) {
        expect(nextDueDoses(dosage, query)).toEqual(["2027-11-07T23:30:00-05:00"]);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: day }).totalUnits).toBe(1);
      }
    }
  });
  it("inherits the replaced independent evening clock beside the original breakfast choice", () => {
    const parsed = parseSig("Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 20:00 for 7 days, " +
      "then increase only the 20:00 dose to 2 tablets for 7 days, then take 3 tablets at the same times for 7 days.");
    const query = { ...options, from: "2027-01-16T00:00:00Z", eventClock: { CM: "08:00", ACM: "08:00", PCM: "08:00" }, limit: 2 };
    for (const dosage of views(parsed)) {
      const course = importCanonicalCourse(dosage);
      const middle = course.stages[1].administrations;
      const last = course.stages[2].administrations;
      expect(last).toHaveLength(3);
      expect(middle.filter(row => row.choice).map(row => row.choice)).toEqual(last.filter(row => row.choice).map(row => row.choice));
      expect(last.find(row => !row.choice)?.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      for (const before of [true, false]) {
        const selected = { ...query, alternativeChoices: { "event-choice-1": before ? "branch-1" : "branch-2" } };
        expect(nextDueDosesDetailed(dosage, selected).map(row => [row.time, row.administration.amounts?.[0].quantity?.value]))
          .toEqual([["2027-01-16T" + (before ? "07:30" : "09:00") + ":00+00:00", 3], ["2027-01-16T20:00:00+00:00", 3]]);
        expect(calculateTotalUnits({ dosage, ...selected, durationValue: 7, durationUnit: day }).totalUnits).toBe(42);
      }
    }
  });
  it("retains a clock-only replacement in the following same-times phase", () => {
    const parsed = parseSig("Take 1 tablet at 08:00 and 20:00 for 7 days, then increase only the 20:00 dose to 2 tablets for 7 days, " +
      "then take 3 tablets at the same times for 7 days.");
    for (const dosage of views(parsed)) {
      const query = { ...options, from: "2027-01-16T00:00:00Z", limit: 2 };
      expect(nextDueDosesDetailed(dosage, query).map(row => [row.time, row.administration.amounts?.[0].quantity?.value]))
        .toEqual([["2027-01-16T08:00:00+00:00", 3], ["2027-01-16T20:00:00+00:00", 3]]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: day }).totalUnits).toBe(42);
    }
  });
  it.each(["treatment-start", "previous-phase-next-day"] as const)("retains a named %s Coding and its supplied metadata", anchor => {
    const system = anchor === "treatment-start" ? "http://hl7.org/fhir/evidence-variable-event"
      : "urn:ezmedicationinput:CodeSystem:course-phase-event";
    const coding = { system, code: anchor, display: "Start of induction", version: "clinic-2",
      _display: { id: "named-boundary", extension: [{ url: "urn:clinic:label-note", valueString: "retained" }] } };
    const other = { system: "urn:clinic:visit", code: "induction", display: "Induction" };
    const course: CanonicalCourse = { kind: "course", stages: [{
      start: { anchor, contextCode: { text: "Start of induction", coding: [coding, other], i18n: { th: "เริ่มช่วงนำ" } } },
      administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 1, clocks: ["08:00:00"] } } }]
    }] };
    const projected = projectCanonicalCourse(course);
    expect(projected.fhirNext.step?.[0].start?.contextCode?.coding).toEqual([coding, other]);
    for (const dosage of [fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const imported = importCanonicalCourse(dosage).stages[0].start!;
      expect(imported.anchor).toBe(anchor);
      expect(imported.contextCode?.coding).toEqual([coding, other]);
    }
  });
  it("adds the required boundary identity beside a compatible clinic Coding without replacing it", () => {
    const coding = { system: "urn:clinic:visit", code: "induction", display: "Induction" };
    const course: CanonicalCourse = { kind: "course", stages: [{
      start: { anchor: "treatment-start", displacement: { value: 0, unit: "d" }, contextCode: { coding: [coding] } },
      administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 1, clocks: ["08:00:00"] } } }]
    }] };
    const projected = projectCanonicalCourse(course);
    expect(projected.fhirNext.step?.[0].start?.contextCode?.coding).toEqual([coding, {
      system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start", display: "Start of Treatment"
    }]);
    expect(nextDueDoses(projected.fhirNext, options)).toEqual(["2027-01-02T08:00:00+00:00"]);
    const unlabeled: CanonicalCourse = { ...course, stages: [{ ...course.stages[0], start: { anchor: "treatment-start" } }] };
    expect(projectCanonicalCourse(unlabeled).fhirNext.step?.[0].start?.contextCode?.coding).toEqual([{
      system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start", display: "Start of Treatment"
    }]);
  });
});
describe("Daily actual-use reservations across overlapping PRN cycles", () => {
  const day = FhirPeriodUnit.Day;
  const forms = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const course = (count: number, maximum: number, track: boolean): CanonicalCourse => ({
    kind: "course",
    ...(track ? { trackCycles: [{ members: [0], interval: { value: 1, unit: day }, count }] }
      : { cycleInterval: { value: 1, unit: day }, cycleCount: count }),
    stages: [{ administrations: [{ kind: "administration", sourceMember: 0,
      amounts: [{ quantity: { value: 1, unit: "tab" } }], asNeeded: true,
      schedule: { recurrence: { frequency: maximum, period: 1, periodUnit: day,
        clocks: maximum === 1 ? ["08:00:00"] : ["08:00:00", "20:00:00"],
        courseLength: { value: count + 1, unit: day } } } }] }]
  });
  const query = { orderedAt: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 3 };
  it.each([false, true])("assigns three recorded uses to three eligible daily allowances with track=%s", track => {
    const options = { ...query, from: "2027-01-04T07:00:00Z",
      priorDoseTimes: ["2027-01-03T05:00:00Z", "2027-01-04T05:00:00Z",
        "2027-01-04T06:00:00Z", "2027-01-04T06:30:00Z"] };
    const due = ["2027-01-05T08:00:00+00:00", "2027-01-05T08:00:00+00:00", "2027-01-05T08:00:00+00:00"];
    for (const dosage of forms(course(3, 1, track))) {
      expect(nextDueDoses(dosage, options)).toEqual(due);
      expect(nextDueDosesDetailed(dosage, options).map(row => row.time)).toEqual(due);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 17, durationUnit: FhirPeriodUnit.Hour }).totalUnits)
        .toBe(0);
    }
  });
  it("honors a two-use daily quota before assigning history to the next course", () => {
    const options = { ...query, from: "2027-01-03T07:30:00Z", limit: 2,
      priorDoseTimes: ["2027-01-03T05:00:00Z", "2027-01-03T06:00:00Z", "2027-01-03T07:00:00Z"] };
    const due = ["2027-01-03T08:00:00+00:00", "2027-01-04T08:00:00+00:00"];
    for (const dosage of forms(course(2, 2, false))) {
      expect(nextDueDoses(dosage, options)).toEqual(due);
      expect(nextDueDosesDetailed(dosage, options).map(row => row.time)).toEqual(due);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 16, durationUnit: FhirPeriodUnit.Hour }).totalUnits)
        .toBe(1);
    }
  });
  it("preserves the multiplicity of simultaneous recorded administrations", () => {
    const options = { ...query, from: "2027-01-03T07:00:00Z", limit: 2,
      priorDoseTimes: ["2027-01-03T05:00:00Z", "2027-01-03T05:00:00Z"] };
    const due = ["2027-01-04T08:00:00+00:00", "2027-01-04T08:00:00+00:00"];
    for (const dosage of forms(course(2, 1, false))) {
      expect(nextDueDoses(dosage, options)).toEqual(due);
      expect(nextDueDosesDetailed(dosage, options).map(row => row.time)).toEqual(due);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 17, durationUnit: FhirPeriodUnit.Hour }).totalUnits)
        .toBe(0);
    }
  });
});


describe("C37 ordinary clinical ownership", () => {
  const day = FhirPeriodUnit.Day, week = FhirPeriodUnit.Week;
  const twoDays = { ...query, durationValue: 2, durationUnit: day };
  const daily = { frequency: 1, period: 1, periodUnit: day, timeOfDay: ["08:00:00"] };
  const independent = (row: FhirDosage) => {
    const wire = { step: [{ component: [{ ...row,
      ...(row.site ? { site: { concept: row.site } } : {}) }] }] };
    return [fresh(row), fresh(wire), importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))];
  };

  it.each([
    ["Both soles (avoiding broken skin)", 2],
    ["Sole of foot", undefined]
  ] as const)("counts only the paired anatomy stated by %s", (text, targets) => {
    const row: FhirDosage = {
      site: { text, coding: [{ system: "http://snomed.info/sct", code: "731075006", display: "both soles" }] },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "spray" } }],
      modifierExtension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation", valueCode: "per-target" }],
      timing: { repeat: daily }
    };
    for (const input of independent(row)) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].targetCount).toBe(targets);
      expect(calculateTotalUnits({ ...twoDays, dosage: input })).toMatchObject({ totalUnits: targets ? 4 : 2, unit: "spray" });
      const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (targets) expect(label).toContain("avoiding broken skin");
    }
  });

  it.each([undefined, 1])("retains the stated once-daily allowance with period %s", period => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true,
      timing: { repeat: { frequency: 1, period, periodUnit: day, timeOfDay: ["08:00:00", "20:00:00"] } } };
    for (const input of independent(row)) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/once daily/i);
      expect(th).toContain("วันละครั้ง");
      expect(en).toMatch(/8:00|08:00/);
      expect(en).toMatch(/20:00|8:00 pm/);
      expect(th).toContain("08:00"); expect(th).toContain("20:00");
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.frequency).toBe(1);
      expect(calculateTotalUnits({ ...twoDays, dosage: input })).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"
      ]);
      const afterMorning = { ...query, from: "2027-01-01T12:00:00Z", limit: 1 };
      expect(nextDueDoses(input, afterMorning)).toEqual(["2027-01-01T20:00:00+00:00"]);
      expect(nextDueDoses(input, { ...afterMorning, priorDoseTimes: ["2027-01-01T08:00:00Z"] }))
        .toEqual(["2027-01-02T08:00:00+00:00"]);
    }
  });

  it.each([undefined, 1])("keeps a non-PRN daily count conflict visible with period %s", period => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period, periodUnit: day, timeOfDay: ["08:00:00", "20:00:00"] } } };
    for (const input of independent(row)) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.clocks)
        .toEqual(["08:00:00", "20:00:00"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/once daily/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("วันละครั้ง");
      expect(() => nextDueDoses(input, { ...query, limit: 3 }))
        .toThrowError(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
      expect(() => calculateTotalUnits({ ...twoDays, dosage: input }))
        .toThrowError(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
    }
  });

  it("retains independent PRN opportunities when no daily count was supplied", () => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true,
      timing: { repeat: { periodUnit: day, timeOfDay: ["08:00:00", "20:00:00"] } } };
    for (const input of independent(row)) {
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...twoDays, dosage: input })).toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });

  it("spends an explicitly supplied twice-daily PRN count across three eligible clocks", () => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true,
      timing: { repeat: { frequency: 2, periodUnit: day, timeOfDay: ["08:00:00", "12:00:00", "20:00:00"] } } };
    for (const input of independent(row)) {
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T12:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...twoDays, dosage: input })).toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });

  it("keeps breakfast and dinner on each referenced alternate Monday", () => {
    const parsed = parseSig("Take 1 tablet before breakfast and dinner for 7 days; then take 2 tablets at the same times every other Monday.");
    const options = { ...query, from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", limit: 18,
      eventClock: { CM: "08:00", CV: "20:00", ACM: "07:30", ACV: "19:30" } };
    for (const input of views(parsed)) {
      expect(nextDueDoses(input, options).slice(14)).toEqual([
        "2027-01-11T07:30:00+00:00", "2027-01-11T19:30:00+00:00",
        "2027-01-25T07:30:00+00:00", "2027-01-25T19:30:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 35, durationUnit: day }))
        .toMatchObject({ totalUnits: 22, unit: "tab" });
    }
  });
  it("retains both referenced doses on each alternate Monday", () => {
    const source = "Take 1 tablet at 08:00 and 20:00 for 7 days; then take 2 tablets at the same times every other Monday.";
    const parsed = parseSig(source);
    const options = { ...query, from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", limit: 18 };
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input);
      const next = course.stages[1].administrations[0];
      expect(next.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(next.schedule?.recurrence).toMatchObject({ frequency: 2, period: 2, periodUnit: "wk",
        dayOfWeek: ["mon"], clocks: ["08:00:00", "20:00:00"] });
      expect(nextDueDoses(input, options).slice(14)).toEqual([
        "2027-01-11T08:00:00+00:00", "2027-01-11T20:00:00+00:00",
        "2027-01-25T08:00:00+00:00", "2027-01-25T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 35, durationUnit: day }))
        .toMatchObject({ totalUnits: 22, unit: "tab" });
    }
  });

  it.each([undefined, 1])("keeps an independent weekly allowance with count %s", frequency => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
      timing: { repeat: { frequency, period: 2, periodUnit: week, dayOfWeek: [FhirDayOfWeek.Monday], timeOfDay: ["08:00:00", "20:00:00"] } } };
    const options = { ...query, from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", limit: 2 };
    for (const input of independent(row)) {
      expect(nextDueDoses(input, options)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-18T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 28, durationUnit: day }).totalUnits).toBe(4);
    }
  });

  it("counts the tablet supply while retaining a separate quantity-free wash reminder", () => {
    for (const source of ["Take 1 tablet at noon. Wash the wound at 07:00.",
      "รับประทาน 1 เม็ด ตอนเที่ยง. ล้างแผลเวลา 07:00"]) {
      for (const input of views(parseSig(source))) {
        const options = { ...twoDays, dosage: input, eventClock: { NOON: "12:00" }, limit: 2 };
        expect(nextDueDoses(input, options)).toEqual(["2027-01-01T07:00:00+00:00", "2027-01-01T12:00:00+00:00"]);
        expect(calculateTotalUnits(options)).toMatchObject({ totalUnits: 2, unit: "tab" });
      }
    }
  });

  it.each([
    ["785900008", "Wash", false], ["738991002", "Apply", true], ["738990001", "Administer", true]
  ] as const)("keeps independently supplied %s quantity ownership", (code, display, missing) => {
    const row: FhirDosage = { method: { coding: [{ system: "http://snomed.info/sct", code, display }] },
      timing: { repeat: daily } };
    for (const input of independent(row)) {
      expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2027-01-01T08:00:00+00:00"]);
      const total = () => calculateTotalUnits({ ...twoDays, dosage: input });
      if (missing) expect(total).toThrowError(expect.objectContaining({ code: "missing-dose" }));
      else expect(total()).toMatchObject({ totalUnits: 0 });
    }
  });

  it("localizes the daily conflict without changing its stable diagnostic identity", () => {
    const source = "กิน 1 เม็ด วันละครั้ง เวลา 08:00 และ 20:00";
    const parsed = parseSig(source, { locale: "th" });
    const warnings = parsed.warnings.filter(text => text.includes("frequency-clock-count-conflict"));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/เวลาที่กำหนด|เวลารับยา/);
    expect(warnings[0]).not.toContain("More distinct clocks");
    expect(() => nextDueDoses(parsed.fhirNext, query)).toThrowError(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
    const english = parseSig("Take 1 tablet once daily at 08:00 and 20:00", { locale: "en" });
    expect(english.warnings.find(text => text.includes("frequency-clock-count-conflict"))).toContain("More distinct clocks");
  });

  it.each([
    "Take 1 tablet at noon. Instill 1 mL in both eyes daily. Hold the left eye if rash.",
    "Instill 1 mL in both eyes daily. Take 1 tablet at noon. Hold the left eye if rash."
  ])("retains the actual later hold range in %s", source => {
    const parsed = parseSig(source);
    const recipient = parsed.meta.canonical.clauses.find(clause => clause.clinicalAdjuncts?.conditionTarget?.allocationUnresolved);
    const target = recipient?.clinicalAdjuncts?.conditionTarget;
    expect(target?.allocationUnresolved).toBe(true);
    const ranges = (value: typeof target): Array<{ start: number; end: number }> => {
      const result = [...(value?.sourceActionRanges ?? [])];
      for (const member of value?.members ?? []) result.push(...ranges(member));
      return result;
    };
    const selected = ranges(target);
    expect(selected.length).toBeGreaterThan(0);
    for (const range of selected) {
      expect(range.start).toBeGreaterThanOrEqual(source.indexOf("Hold"));
      expect(range.end).toBeLessThanOrEqual(source.length);
      expect(source.slice(range.start, range.end)).toMatch(/Hold|left eye|right eye/i);
    }
    expect(parsed.meta.canonical.course!.stages
      .map(stage => stage.administrations.find(member => member.conditionAllocationUnresolved))
      .find(member => member !== undefined)?.amounts?.[0].quantity)
      .toMatchObject({ value: 1, unit: "mL" });
  });
});

import { bodySiteWordingIncludesTarget as c37CountedWording } from "../src/body-site-target";

describe("C37 counted anatomical wording", () => {
  const sct = "http://snomed.info/sct";
  it.each([
    ["731075006", ["soles", "both soles", "sole of feet", "soles of feet"]],
    ["362804005", ["heels", "both heels"]],
    ["181178004", ["both ear canals", "each ear canal", "both external auditory canals", "each external auditory canal"]],
    ["40638003", ["both eyes", "each eye", "ตาทั้งสองข้าง", "ตา ๒ ข้าง"]],
    ["34338003", ["both ears", "หูทั้งสองข้าง"]],
    ["244506005", ["both nostrils", "รูจมูกข้างละ"]]
  ] as const)("keeps the authored paired aliases for %s", (code, aliases) => {
    for (const alias of aliases) {
      expect(c37CountedWording(alias, { system: sct, code }, undefined, 2)).toBe(true);
      expect(c37CountedWording("Apply to " + alias + " avoiding broken skin",
        { system: sct, code }, undefined, 2)).toBe(true);
      expect(c37CountedWording(alias, { system: sct, code }, undefined, 3)).toBe(false);
    }
  });

  it("requires both the typed anatomical identity and an authored paired target", () => {
    expect(c37CountedWording("both soles", { system: sct, code: "362804005" }, undefined, 2)).toBe(false);
    expect(c37CountedWording("sole of foot", { system: sct, code: "731075006" },
      { system: sct, code: "731075006" }, 2)).toBe(false);
    expect(c37CountedWording("right eye", { system: sct, code: "1290032005" }, undefined, 2)).toBe(false);
    expect(c37CountedWording("left eye", { system: sct, code: "1290031003" }, undefined, 2)).toBe(false);
    expect(c37CountedWording("both soles", { system: "urn:clinic:sites", code: "731075006" },
      undefined, 2)).toBe(false);
  });

  it("keeps the uncounted coded-label and supplied-coding paths", () => {
    expect(c37CountedWording("right eye", { system: sct, code: "1290032005" })).toBe(true);
    expect(c37CountedWording("sole of foot", { system: sct, code: "731075006" })).toBe(true);
    expect(c37CountedWording("the selected site", { system: sct, code: "731075006" },
      { system: sct, code: "731075006" })).toBe(true);
  });

  it("preserves each eye's independent taper across native and fresh wire views", () => {
    const parsed = parseSig("1 drop OD q2h x7d then qid; 1 drop OS qid x1mo then bid", { locale: "en" });
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(3);
      expect(course.stages.map(stage => stage.administrations.map(member =>
        member.target?.coding?.[0].code))).toEqual([
        ["1290032005", "1290031003"], ["1290032005", "1290031003"], ["1290032005", "1290031003"]
      ]);
      expect(course.stages.map(stage => stage.administrations.map(member => {
        const r = member.schedule?.recurrence;
        return [r?.frequency, r?.period, r?.periodUnit];
      }))).toEqual([
        [[undefined, 2, "h"], [4, 1, "d"]],
        [[4, 1, "d"], [4, 1, "d"]],
        [[4, 1, "d"], [2, 1, "d"]]
      ]);
      for (const stage of course.stages) for (const member of stage.administrations) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        expect(member.targetCount).toBeUndefined();
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/right eye/i); expect(en).toMatch(/left eye/i);
      expect(th).toContain("ตาขวา"); expect(th).toContain("ตาซ้าย");
      const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", frequencyDefaults: { byFrequency: {
          "freq:2/d": ["08:00", "20:00"], "freq:4/d": ["08:00", "12:00", "16:00", "20:00"]
        } } };
      expect(nextDueDoses(input, { ...options, limit: 4 })).toEqual([
        "2027-01-01T00:00:00+00:00", "2027-01-01T02:00:00+00:00",
        "2027-01-01T04:00:00+00:00", "2027-01-01T06:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...options, dosage: input,
        durationValue: 7, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 112, unit: "drop" });
      const detailed = (from: string, limit: number) => nextDueDosesDetailed(input, { ...options, from, limit })
        .map(dose => [dose.time, dose.administration.target?.coding?.[0]?.code,
          dose.administration.amounts?.[0]?.quantity?.value]);
      const right = "1290032005", left = "1290031003";
      expect(detailed("2027-01-07T20:00:00Z", 11)).toEqual([
        ["2027-01-07T20:00:00+00:00", right, 1], ["2027-01-07T20:00:00+00:00", left, 1],
        ["2027-01-07T22:00:00+00:00", right, 1],
        ["2027-01-08T08:00:00+00:00", right, 1], ["2027-01-08T08:00:00+00:00", left, 1],
        ["2027-01-08T12:00:00+00:00", right, 1], ["2027-01-08T12:00:00+00:00", left, 1],
        ["2027-01-08T16:00:00+00:00", right, 1], ["2027-01-08T16:00:00+00:00", left, 1],
        ["2027-01-08T20:00:00+00:00", right, 1], ["2027-01-08T20:00:00+00:00", left, 1]
      ]);
      expect(detailed("2027-01-31T16:00:00Z", 10)).toEqual([
        ["2027-01-31T16:00:00+00:00", right, 1], ["2027-01-31T16:00:00+00:00", left, 1],
        ["2027-01-31T20:00:00+00:00", right, 1], ["2027-01-31T20:00:00+00:00", left, 1],
        ["2027-02-01T08:00:00+00:00", right, 1], ["2027-02-01T08:00:00+00:00", left, 1],
        ["2027-02-01T12:00:00+00:00", right, 1], ["2027-02-01T16:00:00+00:00", right, 1],
        ["2027-02-01T20:00:00+00:00", right, 1], ["2027-02-01T20:00:00+00:00", left, 1]
      ]);
    }
  });
});

describe("C38 daily allowance identity and selected replacement positions", () => {
  const day = FhirPeriodUnit.Day, hour = FhirPeriodUnit.Hour;
  const start = "2027-01-01T00:00:00Z";
  const q = { orderedAt: start, from: start, timeZone: "UTC", limit: 3 };
  const forms = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const parsedForms = (source: string) => {
    const parsed = parseSig(source);
    return [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)];
  };
  const cycleCourse = (split: boolean, track: boolean): CanonicalCourse => {
    const member: CanonicalCourse["stages"][number]["administrations"][number] = {
      kind: "administration", sourceMember: 0, phaseOrigin: { value: 0, unit: day },
      amounts: [{ quantity: { value: 1, unit: "tab" } }], asNeeded: true,
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day,
        clocks: ["08:00:00", "20:00:00"], courseLength: { value: 3, unit: day } } }
    };
    const cut = { anchor: "treatment-start" as const, displacement: { value: 12, unit: hour } };
    return { kind: "course",
      ...(track ? { trackCycles: [{ members: [0], interval: { value: 1, unit: day }, count: 2 }] }
        : { cycleInterval: { value: 1, unit: day }, cycleCount: 2 }),
      stages: split ? [{ end: cut, administrations: [member] }, { start: cut, administrations: [member] }]
        : [{ administrations: [member] }]
    };
  };
  it.each([false, true])("retains one daily use across a noon stage cut with track cycles %s", track => {
    for (const split of [false, true]) for (const dosage of forms(cycleCourse(split, track))) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages.map(stage => stage.administrations[0].sourceMember)).toEqual(split ? [0, 0] : [0]);
      const expected = ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
      expect(nextDueDoses(dosage, q)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, q).map(dose => dose.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...q, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(calculateTotalUnits({ dosage, ...q, durationValue: 2, durationUnit: day }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
      const used = { ...q, from: "2027-01-01T07:30:00Z", priorDoseTimes: ["2027-01-01T07:00:00Z"], limit: 2 };
      expect(nextDueDoses(dosage, used)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...used, durationValue: 16, durationUnit: hour }))
        .toMatchObject({ totalUnits: 0 });
      const late = { ...used, from: "2027-01-01T19:00:00Z" };
      expect(nextDueDoses(dosage, late)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...late, durationValue: 4, durationUnit: hour }))
        .toMatchObject({ totalUnits: 0 });
    }
  });
  it.each([["once", 1], ["twice", 2]] as const)(
    "shares the complete %s-daily PRN allowance across clock and meal daughters", (cadence, maximum) => {
      const source = "Take 1 tablet " + cadence + " daily as needed at 08:00 and 30 minutes before or 1 hour after dinner";
      for (const dosage of parsedForms(source)) {
        const members = importCanonicalCourse(dosage).stages[0].administrations;
        expect(members).toHaveLength(3);
        const shared = members[0].schedule?.recurrence?.sharedCount;
        expect(shared?.sameAdministration).toBe(true);
        expect(members.map(member => member.schedule?.recurrence?.sharedCount?.groupId))
          .toEqual([shared!.groupId, shared!.groupId, shared!.groupId]);
        expect(members.map(member => member.schedule?.recurrence?.frequency)).toEqual([maximum, maximum, maximum]);
        const choices = members.filter(member => member.choice);
        expect(choices).toHaveLength(2);
        for (const [index, member] of choices.entries()) {
          const { groupId, branchId } = member.choice!;
          const selected = { ...q, eventClock: { CV: "18:00", ACV: "18:00", PCV: "18:00" }, limit: 2,
            alternativeChoices: { [groupId]: branchId } };
          const expected = ["2027-01-01T08:00:00+00:00", maximum === 1
            ? "2027-01-02T08:00:00+00:00" : "2027-01-01T" + (index === 0 ? "17:30" : "19:00") + ":00+00:00"];
          expect(nextDueDoses(dosage, selected)).toEqual(expected);
          expect(nextDueDosesDetailed(dosage, selected).map(dose => dose.time)).toEqual(expected);
          expect(calculateTotalUnits({ dosage, ...selected, durationValue: 1, durationUnit: day }))
            .toMatchObject({ totalUnits: maximum, unit: "tab" });
          if (maximum === 1) {
            const used = { ...selected, from: "2027-01-01T07:00:00Z", priorDoseTimes: ["2027-01-01T06:00:00Z"] };
            expect(nextDueDoses(dosage, used)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"]);
            expect(calculateTotalUnits({ dosage, ...used, durationValue: 16, durationUnit: hour })).toMatchObject({ totalUnits: 0 });
          }
        }
        for (const locale of ["en", "th"]) {
          const text = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
          expect(text).toMatch(locale === "en" ? /\b0?8(?::00)?\s*am\b/i : /0?8[.:]00/);
          expect(text).toContain(locale === "en" ? "as needed" : "เมื่อจำเป็น");
          expect(text).toContain(locale === "en" ? "dinner" : "อาหารเย็น");
        }
      }
    });
  it("keeps independently supplied PRN administrations on independent allowances", () => {
    const rows: FhirDosage[] = [
      { asNeeded: true, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: day, timeOfDay: ["08:00:00"] } } },
      { asNeeded: true, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: day, when: [EventTiming["Before Dinner"]], offset: 30 } } }
    ];
    for (const dosage of [rows, fresh(toDosageDetails(rows))]) {
      const selected = { ...q, limit: 2, eventClock: { CV: "18:00", ACV: "18:00" } };
      expect(nextDueDoses(dosage, selected)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T17:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...selected, durationValue: 1, durationUnit: day })).toMatchObject({ totalUnits: 2 });
    }
  });
  it("retains the uniquely replaced independent bedtime event for a following same-times phase", () => {
    const source = "Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at bedtime for 7 days, " +
      "then increase only the bedtime dose to 2 tablets for 7 days, then take 3 tablets at the same times for 7 days.";
    for (const dosage of parsedForms(source)) {
      const course = importCanonicalCourse(dosage), last = course.stages[2].administrations;
      expect(last).toHaveLength(3);
      expect(last.find(member => !member.choice)?.schedule?.recurrence?.anchors).toEqual([EventTiming["Before Sleep"]]);
      const choices = course.stages[0].administrations.filter(member => member.choice);
      for (const [index, member] of choices.entries()) {
        const { groupId, branchId } = member.choice!;
        const selected = { ...q, from: "2027-01-15T00:00:00Z", eventClock: { CM: "08:00", HS: "22:00" },
          limit: 2, alternativeChoices: { [groupId]: branchId } };
        expect(nextDueDosesDetailed(dosage, selected).map(dose => [dose.time, dose.administration.amounts?.[0]?.quantity?.value]))
          .toEqual([["2027-01-15T" + (index === 0 ? "07:30" : "09:00") + ":00+00:00", 3],
            ["2027-01-15T22:00:00+00:00", 3]]);
        expect(calculateTotalUnits({ dosage, ...selected, durationValue: 7, durationUnit: day }))
          .toMatchObject({ totalUnits: 42, unit: "tab" });
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(locale === "en" ? "3 tablets" : "3 เม็ด");
        expect(text).toContain(locale === "en" ? "bedtime" : "ก่อนนอน");
      }
    }
  });
  it("treats identical supplied daypart qualifiers as one position without ignoring a different qualifier", () => {
    const concept = (code: string) => ({ coding: [{
      system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept", code
    }] });
    for (const qualifiers of [["morning"], ["morning", "morning"], ["morning", "evening"]]) {
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: day,
          timeOfDay: ["07:00:00"], when: [EventTiming.Morning] } },
        additionalInstruction: qualifiers.map(concept) };
      for (const dosage of [[row], fresh(toDosageDetails([row]))]) {
        const selected = { ...q, eventClock: { MORN: "08:00" }, limit: 1 };
        if (qualifiers.indexOf("evening") >= 0) {
          expect(() => nextDueDoses(dosage, selected)).toThrow(/frequency-clock-count-conflict/);
          expect(() => calculateTotalUnits({ dosage, ...selected, durationValue: 1, durationUnit: day }))
            .toThrow(/frequency-clock-count-conflict/);
        } else {
          expect(nextDueDoses(dosage, selected)).toEqual(["2027-01-01T07:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage, ...selected, durationValue: 1, durationUnit: day })).toMatchObject({ totalUnits: 1 });
        }
      }
    }
  });
});


describe("dated administration offset ownership under provisional timing", () => {
  for (const provisional of [true, false]) it("keeps the dated member offset with " + (provisional ? "provisional" : "executable") + " timing", () => {
    const instant = "2027-01-04T08:00:00Z";
    const provisionalUrl = "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing";
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { event: [instant], repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      modifierExtension: [
        { url: "urn:ezmedicationinput:StructureDefinition:medication-administration-offset",
          valueQuantity: { value: 15, unit: "min", system: "http://unitsofmeasure.org", code: "min" } },
        ...(provisional ? [{ url: provisionalUrl, valueBoolean: true }] : [])
      ]
    };
    const course = courseFromAdministrations([administrationFromClause(canonicalFromFhir(row))], "");
    // This offset is relative to the authored dated administration, not the treatment start.
    expect(course.stages[0].start).toBeUndefined();
    expect(course.stages[0].administrations[0].delayMinutes).toBe(15);
    const wire = projectCanonicalCourse(course);
    const datedQuery = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
      timeZone: "UTC", limit: 2, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
    for (const input of [course, fresh(wire.fhir), fresh(wire.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.delayMinutes).toBe(15);
      const timing = provisional ? member.provisionalSchedule : member.schedule;
      expect(timing?.explicitEvents).toEqual([instant]);
      const clause = clauseForAdministration(member);
      expect((provisional ? clause.provisionalSchedule : clause.schedule)?.administrationOffsetMinutes).toBe(15);
      for (const locale of ["en", "th"] as const) for (const style of ["short", "long"] as const) {
        const offset = locale === "en" ? /15\s*(?:min|minutes)/i : /15\s*นาที/u;
        expect(formatSig(input, style, { locale, realizationMode: "normalized" })).toMatch(offset);
      }
      if (provisional) {
        expect(member.schedule).toBeUndefined();
        expect(nextDueDoses(input, datedQuery)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...datedQuery, durationValue: 1,
          durationUnit: FhirPeriodUnit.Day })).toThrow(expect.objectContaining({ code: "timing-required" }));
      } else {
        expect(member.provisionalSchedule).toBeUndefined();
        expect(nextDueDoses(input, datedQuery)).toEqual(["2027-01-04T08:15:00+00:00"]);
        expect(nextDueDosesDetailed(input, datedQuery).map(dose => dose.time)).toEqual(["2027-01-04T08:15:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...datedQuery, durationValue: 1,
          durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 1, unit: "tab" });
      }
    }
  });
});

import { ParserState as AppointmentPhaseState } from "../src/parser-state";
import { scopeSequentialPhaseSemantics, type RegimenGraph as AppointmentRegimenGraph } from "../src/regimen/regimen";
import { administrationFromClause as appointmentAdministration, courseFromAdministrations as appointmentCourse } from "../src/canonical/compile";

describe("FULL6329123948 appointment admission and retained event offsets", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const start = "2027-01-02T00:00:00Z", jan4 = "2027-01-04T00:00:00Z";
  const options = { orderedAt: start, from: jan4, timeZone: "UTC", limit: 5 };
  const tab = (value: number): Member => ({
    kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }]
  });
  const induction = (): Member => ({ ...tab(1), schedule: { recurrence: {
    frequency: 1, period: 1, periodUnit: day, clocks: ["08:00:00"],
    courseLength: { value: 1, unit: "d", comparator: "~" }
  } } });
  const forms = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  it("reports an overlapping date-only appointment as unresolved supply and disjoint dates as zero", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [induction()] },
      { administrations: [{ ...tab(2), schedule: { explicitEvents: ["2027-01-04"] } }] }
    ] };
    for (const dosage of forms(course)) {
      expect(nextDueDoses(dosage, options)).toEqual([]);
      expect(nextDueDosesDetailed(dosage, options)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      for (const from of ["2027-01-03T00:00:00Z", "2027-01-05T00:00:00Z"])
        expect(calculateTotalUnits({ dosage, ...options, from, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: 0, unit: "tab" });
      expect(importCanonicalCourse(dosage).stages[1].administrations[0].schedule?.explicitEvents)
        .toEqual(["2027-01-04"]);
    }
  });
  it("locates a dated PRN breakfast without assuming induction has completed", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [induction()] }, { administrations: [{ ...tab(2), asNeeded: true,
        schedule: { explicitEvents: ["2027-01-04"], recurrence: { anchors: [EventTiming.Breakfast] } } }] }
    ] };
    const query = { ...options, eventClock: { CM: "09:00" } };
    for (const dosage of forms(course)) {
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T09:00:00+00:00"]);
      expect(nextDueDosesDetailed(dosage, query).map(d => d.administration.amounts?.[0].quantity?.value)).toEqual([2]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day })).toMatchObject({ totalUnits: 2 });
    }
  });

  it("keeps an independently located clock on that appointment executable", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [induction()] }, { administrations: [{ ...tab(2),
        schedule: { explicitEvents: ["2027-01-04"], recurrence: { clocks: ["09:00:00"] } } }] }
    ] };
    for (const dosage of forms(course)) {
      expect(nextDueDoses(dosage, options)).toEqual(["2027-01-04T09:00:00+00:00"]);
      expect(nextDueDosesDetailed(dosage, options).map(row =>
        [row.time, row.administration.amounts?.[0].quantity?.value]))
        .toEqual([["2027-01-04T09:00:00+00:00", 2]]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });
  it("takes the earliest independent opening beside a later absolute calendar start in either order", () => {
    const visit: Member = { ...tab(2), schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } };
    const calendar: Member = { ...tab(3), schedule: { recurrence: {
      frequency: 1, period: 1, periodUnit: day, count: 1, clocks: ["20:00:00"],
      calendarWindow: { start: "2027-01-04T20:00:00Z" }
    } } };
    for (const members of [[visit, calendar], [calendar, visit]]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [induction()] }, { administrations: members }
      ] };
      for (const dosage of forms(course)) {
        const due = [["2027-01-04T09:00:00+00:00", 2], ["2027-01-04T20:00:00+00:00", 3]];
        expect(nextDueDoses(dosage, options)).toEqual(due.map(row => row[0]));
        expect(nextDueDosesDetailed(dosage, options).map(row =>
          [row.time, row.administration.amounts?.[0].quantity?.value])).toEqual(due);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: 5, unit: "tab" });
      }
    }
  });
  it("does not lend an isolated appointment opening to an undated sibling", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [induction()] }, { administrations: [
        { ...tab(2), schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } },
        { ...tab(4), schedule: { recurrence: {
          frequency: 1, period: 1, periodUnit: day, count: 1, clocks: ["20:00:00"]
        } } }
      ] }
    ] };
    for (const dosage of forms(course)) {
      expect(nextDueDoses(dosage, options)).toEqual(["2027-01-04T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    const visit: Member = { ...tab(2), schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } };
    const calendar: Member = { ...tab(3), schedule: { recurrence: {
      frequency: 1, period: 1, periodUnit: day, count: 1, clocks: ["20:00:00"],
      calendarWindow: { start: "2027-01-04T20:00:00Z" }
    } } };
    const undated: Member = { ...tab(4), schedule: { recurrence: {
      frequency: 1, period: 1, periodUnit: day, count: 1, clocks: ["12:00:00"]
    } } };
    // An unrelated dated sibling cannot erase the earlier independent visit,
    // or lend that visit's opening to an undated noon administration.
    for (const members of [[visit, calendar, undated], [undated, calendar, visit]]) {
      const mixed: CanonicalCourse = { kind: "course", stages: [
        { administrations: [induction()] }, { administrations: members }
      ] };
      for (const dosage of forms(mixed)) {
        expect(nextDueDosesDetailed(dosage, options).map(row =>
          [row.time, row.administration.amounts?.[0].quantity?.value]))
          .toEqual([["2027-01-04T09:00:00+00:00", 2], ["2027-01-04T20:00:00+00:00", 3]]);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: 5, unit: "tab" });
      }
    }
  });
  it("removes the excluded meal's lead from a same-times clock successor", () => {
    const first = "1 tablet twice daily 30 minutes before breakfast and at 20:00 for 7 days";
    const next = "2 tablets at the same times except the before-breakfast dose for 7 days";
    const source = first + "; then " + next, nextStart = first.length + 7;
    const states = [new AppointmentPhaseState(first, []), new AppointmentPhaseState(next, [])];
    // The phase owner receives the already selected common donor positions.
    states[0].primaryClause.dose = { value: 1, unit: "tab" };
    states[0].primaryClause.schedule = {
      frequency: 2, period: 1, periodUnit: day, duration: 7, durationUnit: day,
      when: [EventTiming["Before Breakfast"]], offset: 30, timeOfDay: ["20:00:00"]
    };
    states[1].primaryClause.dose = { value: 2, unit: "tab" };
    states[1].primaryClause.schedule = { timingReference: "previous", duration: 7, durationUnit: day };
    states[1].primaryClause.clinicalAdjuncts = {
      conditionTarget: { localException: true, when: [EventTiming["Before Breakfast"]] }
    };
    states[1].primaryClause.raw = { text: next, start: nextStart, end: source.length };
    const segments = [
      { text: first, start: 0, end: first.length },
      { text: next, start: nextStart, end: source.length }
    ];
    const graph: AppointmentRegimenGraph = {
      phases: [{ id: 0, members: [0] }, { id: 1, members: [1] }],
      sequences: [{ from: 0, to: 1, relation: {
        from: 0, to: 1, kind: "sequence", connectorKind: "conjunction",
        rule: "typed-regimen-sequence", range: { start: first.length, end: nextStart }
      } }]
    };
    scopeSequentialPhaseSemantics(states, segments, graph, source);
    expect(states[1].primaryClause.schedule).toMatchObject({
      frequency: 1, period: 1, periodUnit: day, timeOfDay: ["20:00:00"]
    });
    expect(states[1].primaryClause.clinicalAdjuncts?.conditionTarget).toBeUndefined();
    const typed = appointmentCourse(states.map((state, index) =>
      appointmentAdministration(state.primaryClause, undefined, index + 1)), source);
    for (const dosage of forms(typed)) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages).toHaveLength(2);
      const successor = course.stages[1].administrations;
      expect(successor).toHaveLength(1);
      expect(successor[0].amounts?.[0]?.quantity?.value).toBe(2);
      expect(successor[0].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      expect(successor[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(successor[0].schedule?.recurrence?.offset).toBeUndefined();
      expect(successor[0].schedule?.recurrence?.offsetMin).toBeUndefined();
      expect(successor[0].schedule?.recurrence?.offsetMax).toBeUndefined();
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
        timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2 };
      expect(nextDueDoses(dosage, query)).toEqual([
        "2027-01-08T20:00:00+00:00", "2027-01-09T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: day }))
        .toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  });
});

import { remainingDosePositions as remainingMealPositions } from "../src/regimen/coordination-scope";
describe("FULL6329123948 selected local event-offset ownership", () => {
  type Clause = Parameters<typeof remainingMealPositions>[0];
  const clause = (text: string, schedule?: Clause["schedule"]): Clause => ({
    kind: "administration", rawText: text, raw: { text, start: 0, end: text.length }, schedule,
    leftovers: [], evidence: [], confidence: 1
  });
  const exception = () => ({
    ...clause("2 tablets at the same times except the before-breakfast dose"),
    clinicalAdjuncts: { conditionTarget: { localException: true as const, when: [EventTiming["Before Breakfast"]] } }
  });
  it("removes only an excluded Event's scalar or ranged lead from retained clock positions", () => {
    for (const offset of [{ offset: 30 }, { offsetMin: 30, offsetMax: 60 }]) {
      const donor = clause("1 tablet before breakfast and at 20:00", {
        frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
        when: [EventTiming["Before Breakfast"]], timeOfDay: ["20:00:00"], ...offset
      });
      const retained = remainingMealPositions(exception(), [{ primaryClause: donor }]);
      expect(retained).toHaveLength(1);
      expect(retained![0]?.timeOfDay).toEqual(["20:00:00"]);
      expect(retained![0]?.when).toBeUndefined();
      expect(retained![0]?.offset).toBeUndefined();
      expect(retained![0]?.offsetMin).toBeUndefined();
      expect(retained![0]?.offsetMax).toBeUndefined();
    }
  });
  it("retains independently supplied clock offsets and offsets on an Event that remains", () => {
    const meal = clause("1 tablet 30 minutes before breakfast", {
      when: [EventTiming["Before Breakfast"]], offset: 30
    });
    const clock = clause("1 tablet with a separately supplied clock displacement", {
      timeOfDay: ["20:00:00"], offset: 15
    });
    const keptClock = remainingMealPositions(exception(), [{ primaryClause: meal }, { primaryClause: clock }]);
    expect(keptClock).toHaveLength(2);
    expect(keptClock![0]).toBeUndefined();
    expect(keptClock![1]).toMatchObject({ timeOfDay: ["20:00:00"], offset: 15 });
    const clockException: Clause = {
      ...clause("2 tablets at the same times except the 20:00 dose"),
      clinicalAdjuncts: { conditionTarget: { localException: true, timeOfDay: ["20:00:00"] } }
    };
    const keptMeal = remainingMealPositions(clockException, [{ primaryClause: {
      ...meal, schedule: { ...meal.schedule, timeOfDay: ["20:00:00"] }
    } }]);
    expect(keptMeal).toHaveLength(1);
    expect(keptMeal![0]).toMatchObject({ when: [EventTiming["Before Breakfast"]], offset: 30 });
    expect(keptMeal![0]?.timeOfDay).toBeUndefined();
  });
});

describe("known timing remains visible without becoming executable", () => {
  const provisional = { url: "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing",
    valueBoolean: true };
  const dose = [{ doseQuantity: { value: 1, unit: "tab" } }];
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
    timeZone: "UTC", limit: 2 };

  it("retains both provisional R6 period offsets through the R5 timing carrier", () => {
    const offsets = { startOffset: { value: 1, unit: "h", code: "h", system: "http://unitsofmeasure.org" },
      endOffset: { value: 6, unit: "h", code: "h", system: "http://unitsofmeasure.org" } };
    const source: q628220.FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: dose, timing: { repeat: { ...daily, frequency: 2, ...offsets } },
      modifierExtension: [provisional]
    }] }] };
    const r5 = fresh(toFhirR5Dosages(source));
    expect(r5[0].timing).toBeUndefined();
    const repeat = r5[0].modifierExtension?.find(marker => marker.url === provisional.url)?.valueTiming?.repeat;
    expect(repeat).not.toHaveProperty("startOffset");
    expect(repeat).not.toHaveProperty("endOffset");
    for (const input of [source, importCanonicalCourse(source), r5, fresh(toDosageDetails(r5))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule).toBeUndefined();
      expect(member.provisionalSchedule?.recurrence).toMatchObject({ ...daily, frequency: 2, ...offsets });
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(en).toMatch(/Dosing starts 1 hour after the period begins/iu);
        expect(en).toMatch(/No doses during the final 6 hours of each period/iu);
        expect(th).toContain("เริ่มให้ยาหลังเริ่มรอบ 1 ชั่วโมง");
        expect(th).toContain("งดยาในช่วง 6 ชั่วโมงสุดท้ายของแต่ละรอบ");
      }
      expect(nextDueDoses(input, options)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 1,
        durationUnit: FhirPeriodUnit.Day })).toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("retains a provisional menstrual-cycle restriction in the direct writer and every preview", () => {
    const constraint = { days: [2, 3, 4],
      cycleConcept: { system: "https://www.nlm.nih.gov/mesh", code: "D008597" },
      reason: "missing-or-unresolved-cycle-anchor" as const,
      sourceText: "On days 2–4 of the menstrual cycle" };
    const marker = q628220Cycle(constraint);
    const source: FhirDosage = { doseAndRate: dose,
      timing: { repeat: { ...daily, when: [EventTiming["After Meal"]] } },
      modifierExtension: [provisional, marker] };
    const clause = canonicalFromFhir(source);
    expect(clause.schedule).toBeUndefined();
    expect(clause.provisionalSchedule?.cycleDayConstraint).toMatchObject(constraint);
    const direct = fresh(canonicalToFhir(clause));
    expect(direct.modifierExtension).toContainEqual(marker);
    const native = importCanonicalCourse(source);
    const projected = projectCanonicalCourse(native);
    for (const input of [source, direct, native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule).toBeUndefined();
      expect(member.cycleDays).toMatchObject(constraint);
      for (const style of ["short", "long"] as const) {
        expect(formatSig(input, style, { locale: "en", realizationMode: "normalized" }))
          .toContain("days 2-4 of the menstrual cycle");
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
          .toContain("วันที่ 2-4 ของรอบเดือน");
      }
      expect(() => nextDueDoses(input, options))
        .toThrow(expect.objectContaining({ code: "unresolved-cycle-eligibility" }));
    }
  });

  it("uses the same daily PRN clock alternatives with an omitted or explicit period", () => {
    for (const period of [undefined, 1]) for (const asNeeded of [true, false]) {
      const source: FhirDosage = { doseAndRate: dose, asNeeded,
        timing: { repeat: { frequency: 1, periodUnit: FhirPeriodUnit.Day,
          ...(period === undefined ? {} : { period }), timeOfDay: ["08:00:00", "20:00:00"] } } };
      const native = importCanonicalCourse(source);
      const r6 = fresh(projectCanonicalCourse(native).fhirNext);
      for (const input of [source, native, r6]) {
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          if (asNeeded) expect(text).toMatch(locale === "en" ? /(?:08:00|8:00 am)\s+or\s+(?:20:00|8:00 pm)/iu
            : /08:00\s*หรือ\s*20:00/u);
          else expect(text).not.toMatch(locale === "en" ? /\bor\b/iu : /หรือ/u);
        }
        if (asNeeded) {
          expect(nextDueDoses(input, options)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2,
            durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 2, quantityKind: "maximum" });
        }
      }
    }
  });
});


describe("FULL6332001022 clinical phase provenance and procedure supply", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const hour = FhirPeriodUnit.Hour;
  const formNames = ["native", "R5", "R6"] as const;
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const tab = (value: number): Member => ({ kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }] });
  function form(course: CanonicalCourse, name: typeof formNames[number]) {
    if (name === "native") return course;
    const projected = projectCanonicalCourse(course);
    return fresh(name === "R5" ? projected.fhir : projected.fhirNext);
  }
  function outcome<T>(run: () => T): T | { error: string } {
    try { return run(); }
    catch (error) { return { error: (error as { code?: string }).code ?? String(error) }; }
  }
  const start = "2027-01-02T00:00:00Z";
  const phase = (fixed: boolean): CanonicalCourse => ({ kind: "course", stages: [
    { ...(fixed ? { end: { anchor: "treatment-start" as const, displacement: { value: 1, unit: day } } } : {}),
      administrations: [{ ...tab(1), schedule: { recurrence: { ...daily, clocks: ["12:00:00"], ...(fixed ? {} : { count: 1 }) } } }] },
    { ...(fixed ? { start: { anchor: "previous-phase-end" as const } } : {}),
      administrations: [{ ...tab(2), delayMinutes: 30, schedule: { recurrence: { count: 3 } } }] }
  ] });
  it.each([false, true])("requires a clinical end for a delayed member in reverse order=%s", reverse => {
    const administrations: Member[] = [
      { ...tab(1), sourceMember: 1, schedule: { recurrence: { ...daily, clocks: ["12:00:00"], courseLength: { value: 1, unit: day } } } },
      { ...tab(2), sourceMember: 2, phasePredecessors: [1], delayMinutes: 30, schedule: { recurrence: { count: 3 } } }
    ];
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: reverse ? administrations.reverse() : administrations }] };
    const query = { from: start, timeZone: "UTC", limit: 3 };
    const noon = "2027-01-02T12:00:00+00:00";
    expect(nextDueDoses(course, query)).toEqual([noon]);
    expect(nextDueDoses(course, { ...query, orderedAt: start })).toEqual([noon, "2027-01-03T00:30:00+00:00"]);
  });

  it("admits the second PRN clock only when the frequency permits it", () => {
    const due = (frequencyMax?: number) => nextDueDoses({
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }], asNeeded: true,
      timing: { repeat: { ...daily, frequencyMax, timeOfDay: ["08:00:00", "20:00:00"] } }
    }, { from: start, timeZone: "UTC", limit: 2 });
    expect(due(2)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
    expect(due()).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"]);
  });

  it.each(formNames)("I02 does not locate a delayed successor from the query in %s", name => {
    const input = form(phase(true), name);
    for (const from of ["2027-01-02T08:00:00Z", "2027-01-02T09:00:00Z"]) {
      const options = { from, timeZone: "UTC", limit: 4 };
      const due = outcome(() => nextDueDoses(input, options));
      const detail = outcome(() => nextDueDosesDetailed(input, options).map(d => [d.time, d.administration.amounts?.[0].quantity?.value]));
      const total = outcome(() => calculateTotalUnits({ ...options, dosage: input, durationValue: 2, durationUnit: day }));
      console.log("C41-I02", JSON.stringify({ name, from, due, detail, total }));
      expect(due).toEqual(["2027-01-02T12:00:00+00:00"]);
      expect(detail).toEqual([["2027-01-02T12:00:00+00:00", 1]]);
      expect(total).toMatchObject({ error: "timing-required" });
    }
  });
  it.each(formNames)("I02 retains an ordered opening and an accepted predecessor completion in %s", name => {
    const ordered = form(phase(true), name);
    const options = { from: "2027-01-02T08:00:00Z", orderedAt: start, timeZone: "UTC", limit: 4 };
    expect(nextDueDoses(ordered, options)).toEqual(["2027-01-02T12:00:00+00:00", "2027-01-03T00:30:00+00:00"]);
    const accepted = form(phase(false), name);
    expect(nextDueDoses(accepted, { ...options, orderedAt: undefined }))
      .toEqual(["2027-01-02T12:00:00+00:00", "2027-01-02T12:30:00+00:00"]);
  });
  function restartCourse(): CanonicalCourse {
    const one = (value: number, clock: string): Member => ({ ...tab(value), schedule: {
      recurrence: { ...daily, count: 1, clocks: [clock] }
    } });
    return { kind: "course", stages: [
      { administrations: [{ ...tab(1), schedule: { recurrence: { ...daily, clocks: ["08:00:00"], count: 2,
        courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [one(2, "09:00:00")] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [one(3, "12:00:00")] },
      { start: { anchor: "treatment-start", displacement: { value: 5, unit: day } }, administrations: [one(2, "09:00:00")] }
    ] };
  }
  it.each(formNames)("M06 closes prior unresolved supply at the independently authored restart in %s", name => {
    const input = form(restartCourse(), name);
    const options = { orderedAt: start, from: "2027-01-07T00:00:00Z", timeZone: "UTC", limit: 2 };
    const total = outcome(() => calculateTotalUnits({ ...options, dosage: input, durationValue: 8, durationUnit: hour }));
    console.log("C41-M06", JSON.stringify({ name, total }));
    expect(total).toMatchObject({ totalUnits: 0 });
    expect(nextDueDoses(input, options)).toEqual(["2027-01-07T09:00:00+00:00"]);
    expect(nextDueDosesDetailed(input, options).map(d => [d.time, d.administration.amounts?.[0].quantity?.value]))
      .toEqual([["2027-01-07T09:00:00+00:00", 2]]);
    expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 10, durationUnit: hour }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  });
  it.each(formNames)("M06 retains the unresolved diagnostic before the independent restart in %s", name => {
    const input = form(restartCourse(), name);
    expect(() => calculateTotalUnits({ dosage: input, orderedAt: start, from: "2027-01-06T00:00:00Z",
      timeZone: "UTC", durationValue: 8, durationUnit: hour }))
      .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
  });
  function independentProcedure(name: typeof formNames[number], code: string | undefined, display: string) {
    const rows: FhirDosage[] = [
      { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: { ...daily, timeOfDay: ["12:00:00"] } } },
      { method: code ? { coding: [{ system: "http://snomed.info/sct", code, display }] } : { text: display } }
    ];
    return name === "native" ? importCanonicalCourse(rows) : name === "R5" ? fresh(rows) : fresh({ step: [{ component: rows }] });
  }
  it.each(formNames)("keeps a text-only Wash separate from tablet supply in %s", name => {
    const dosage = independentProcedure(name, undefined, "Wash");
    expect(calculateTotalUnits({ dosage, orderedAt: start, from: start, timeZone: "UTC",
      durationValue: 2, durationUnit: day })).toMatchObject({ totalUnits: 2, unit: "tab" });
  });
  it.each(formNames)("O01 retains an undated quantity-free Wash beside known tablet supply in %s", name => {
    const input = independentProcedure(name, "785900008", "Wash");
    const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 2 };
    const total = outcome(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: day }));
    console.log("C41-O01", JSON.stringify({ name, total }));
    expect(total).toMatchObject({ totalUnits: 2, unit: "tab" });
    const course = importCanonicalCourse(input);
    expect(course.stages.some(stage => stage.administrations.some(member =>
      member.method?.coding?.some(coding => coding.code === "785900008")))).toBe(true);
    expect(nextDueDoses(input, options)).toEqual(["2027-01-02T12:00:00+00:00", "2027-01-03T12:00:00+00:00"]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/wash/i);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ล้าง");
  });
  it.each(formNames)("O01 keeps unresolved medication timing distinct from quantity-free procedures in %s", name => {
    for (const [code, display] of [["738991002", "Apply"], ["738990001", "Administer"]]) {
      const input = independentProcedure(name, code, display);
      expect(() => calculateTotalUnits({ dosage: input, orderedAt: start, from: start, timeZone: "UTC",
        durationValue: 2, durationUnit: day })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
});

it("FULL6332001022 I02 retains a relative phase origin as unlocated until a clinical opening is supplied", () => {
  const day = FhirPeriodUnit.Day;
  const course: CanonicalCourse = { kind: "course", stages: [
    { administrations: [] },
    { administrations: [{ kind: "administration", phaseOrigin: { value: 1, unit: day }, delayMinutes: 30,
      amounts: [{ quantity: { value: 2, unit: "tab" } }], schedule: { recurrence: { count: 3 } } }] }
  ] };
  const projected = projectCanonicalCourse(course);
  for (const input of [course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
    const options = { from: "2027-01-02T08:00:00Z", timeZone: "UTC", limit: 1 };
    expect(nextDueDoses(input, options)).toEqual([]);
    expect(nextDueDoses(input, { ...options, orderedAt: "2027-01-02T00:00:00Z" }))
      .toEqual(["2027-01-03T00:30:00+00:00"]);
  }
});

describe("known supply beside an appointment without a clock", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const stage = (value: number, schedule: object) => ({ administrations: [{
    kind: "administration" as const, amounts: [{ quantity: { value, unit: "tab" } }], schedule }] });
  const options = { orderedAt: "2027-01-02T00:00:00Z", timeZone: "UTC", eventClock: { CM: "08:00" },
    durationUnit: FhirPeriodUnit.Day };
  const induction = { ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d" as const, comparator: "~" as const } };

  it("counts the located visit beside a shared allowance", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      stage(1, { recurrence: { ...induction, sharedCount: { groupId: "induction", count: 2 } } }),
      stage(2, { explicitEvents: ["2027-01-04T09:00:00Z", "2027-01-05"] })
    ] };
    expect(calculateTotalUnits({ ...options, dosage: course, from: "2027-01-04T09:00:00Z", durationValue: 2 }))
      .toMatchObject({ totalUnits: 2, quantityKind: "scheduled",
        explanation: expect.stringContaining("Subtotal only.") });
  });

  it("counts a later cycle after an unlocated visit", () => {
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "wk" }, cycleCount: 2,
      stages: [stage(1, { recurrence: induction }), stage(2, { explicitEvents: ["2027-01-03"] })] };
    expect(calculateTotalUnits({ ...options, dosage: course, from: "2027-01-03T00:00:00Z", durationValue: 9 }))
      .toMatchObject({ totalUnits: 1, explanation: expect.stringContaining("Subtotal only.") });
  });
});

describe("limits that name separate rounds", () => {
  const rounds = (source: string, clocks: string[]) => nextDueDoses(parseSig(source).fhir, {
    orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
    frequencyDefaults: { byCode: { BID: clocks } }
  });

  it("pairs measured ranges with the clocks that satisfy them", () => {
    expect(rounds("Rinse 10 mL twice daily 1 to 2 hours before 8 am and 1 to 2 hours after 12 pm",
      ["06:30", "13:30"])).toEqual(["2027-01-01T06:30:00+00:00", "2027-01-01T13:30:00+00:00"]);
  });

  it("closes a window written with its upper bound first", () => {
    const source = "Rinse 10 mL twice daily before 11 am, after 8 am, or before 10 pm, after 8 pm";
    expect(rounds(source, ["09:00", "21:00"])).toHaveLength(2);
    expect(() => rounds(source, ["06:30", "13:30"])).toThrowError();
  });
});

describe("PR #16 0.3.2 clock-qualified meal choice", () => {
  it("keeps clock-qualified generic meal choice at frequency 1", () => {
    const choice = parseSig("Take 1 tablet daily at 08:00 with or after meals");
    expect(choice.items.map(item => item.fhir.timing?.repeat)).toEqual([
      { frequency: 1, period: 1, periodUnit: "d", timeOfDay: ["08:00:00"] },
      { frequency: 1, period: 1, periodUnit: "d", when: ["C"] },
      { frequency: 1, period: 1, periodUnit: "d", when: ["PC"] }
    ]);

    const breakfast = parseSig("Take 1 tablet daily at 08:00 with or after breakfast");
    expect(breakfast.items.map(item => item.fhir.timing?.repeat?.frequency)).toEqual([1, 1, 1]);

    const control = parseSig("Take 1 tablet daily at 08:00 with meals");
    expect(control.items.map(item => item.fhir.timing?.repeat)).toEqual([
      { frequency: 1, period: 1, periodUnit: "d", timeOfDay: ["08:00:00"] }
    ]);
  });
});

describe("AgentBoard #58330 cumulative maximum enforcement", () => {
  it.each([
    { max: 6, expectedSupply: 0, expectedDueCount: 0, contradictory: true },
    { max: 20, expectedSupply: 20, expectedDueCount: 2, contradictory: false },
    { max: 60, expectedSupply: 30, expectedDueCount: 3, contradictory: false }
  ])("handles no more than $max mg/48h consistently across canonical, R5, and R6", ({ max, expectedSupply, expectedDueCount, contradictory }) => {
    const start = "2027-01-01T00:00:00Z";
    const parsed = parseSig(`Give 30 mg/48h by mouth in 3 divided doses, no more than ${max} mg/48h.`);
    const r6 = parsed.fhir;
    const r5 = toFhirR5Dosages(r6);
    const canonical = parsed.meta.canonical.course ?? parsed.meta.canonical.administration;
    for (const input of [canonical, r6, r5]) {
      const supply = () => calculateTotalUnits({ dosage: input as any, from: start, durationValue: 48,
        durationUnit: FhirPeriodUnit.Hour, timeZone: "UTC" });
      // Each divided 10 mg dose exceeds 6 mg/48h, so no amount is eligible.
      if (contradictory) expect(supply).toThrow(/maximum/i);
      else expect(supply()).toMatchObject({ totalUnits: expectedSupply, unit: "mg" });
      const due = nextDueDoses(input as any, { from: start, start, until: "2027-01-03T00:00:00Z", count: 10, timeZone: "UTC" } as any);
      const inFirst48h = due.filter((iso: string) => Date.parse(iso) < Date.parse("2027-01-03T00:00:00Z"));
      expect(inFirst48h).toHaveLength(expectedDueCount);
    }
  });
});
