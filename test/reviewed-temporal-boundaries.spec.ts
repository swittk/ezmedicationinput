import { parseInstructionActions as qParseInstructionActions, hasUntranslatedText as qHasUntranslatedText } from "../src";
import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, projectCanonicalCourse, toDosageDetails, toFhirR5Dosages,
  EventTiming, nextDueDosesDetailed, type CanonicalCourse, type CanonicalInstructionGraph, type FhirDosage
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

  it("keeps both Thai amounts beside a three-token clock and a dash", () => {
    const source = "กิน 1 เม็ด เวลา 8:00 น. - 2 เม็ด เวลา 20:00 น.", parsed = parseSig(source);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.map(member => [member.amounts?.[0].quantity?.value, member.schedule?.recurrence?.clocks]))
        .toEqual([[1, ["08:00:00"]], [2, ["20:00:00"]]]);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 6, unit: "tab", quantityKind: "scheduled" });
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
          .toContain(locale === "en" ? "2 tablets" : "2 เม็ด");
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
      // Neither the boundary itself nor the evening round is before 08:00.
      const review = expect.objectContaining({ code: "timing-required" });
      expect(() => nextDueDoses(input, query)).toThrowError(review);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(review);
      const clocks = ["06:00", "07:30"];
      const early = { ...query, frequencyDefaults: { byCode: { BID: clocks }, byFrequency: { "freq:2/d": clocks } } };
      expect(nextDueDoses(input, early)).toEqual(["2027-01-01T06:00:00+00:00", "2027-01-01T07:30:00+00:00",
        "2027-01-02T06:00:00+00:00", "2027-01-02T07:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...early, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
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
      expect(graph.actions.find(action => action.predicate.lemma === "apply")?.args)
        .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Material, conceptId: "gel",
          coding: expect.objectContaining({ code: "385100002" }) }));
      expect(graph.actions.find(action => action.predicate.lemma === "rinse")?.args)
        .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" } }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).not.toMatch(/^Apply 10 mL/u);
      expect(en).toContain("gel");
      expect(en).toContain("rinse 10 mL");
      expect(th).toContain("เจล");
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

// Exact current 032 measured-Time producer controls (4c5b4ae3).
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
});

describe("Counted visits across partial months", () => {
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
});

describe("Civil-day limits across elapsed cycles", () => {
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

  it("keeps distinct PRN opportunities when the authored course intentionally overlaps its next cycle", () => {
    for (const dosage of forms({ kind: "course", cycleInterval: { unit: "d", value: 1 }, cycleCount: 3, stages: [
      { administrations: [{ ...amount(1), asNeeded: true, schedule: {
        recurrence: { ...daily, clocks: ["08:00:00"], courseLength: { value: 2, unit: day } }
      } }] }
    ] })) {
      const first = "2027-01-01T08:00:00+00:00", second = "2027-01-02T08:00:00+00:00";
      const third = "2027-01-03T08:00:00+00:00";
      const expected = [first, second, second, third, third];
      expect(nextDueDoses(dosage, { ...query, limit: 5 })).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, { ...query, limit: 5 }).map(x => x.time)).toEqual(expected);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 3, durationUnit: day }).totalUnits).toBe(5);
    }
  });
});
