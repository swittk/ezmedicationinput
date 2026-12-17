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
        // The frequency round does not supply an observed cleaning time.
        // The written local dependency is preserved but sets no due instant.
        expect(nextDueDoses(input, checks)).toEqual([]);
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
      expect(nextDueDoses(course, timing)).toEqual(["2027-01-04T09:00:00+00:00"]);
      expect(nextDueDosesDetailed(course, timing).map(x => x.administration.amounts?.[0].quantity?.value)).toEqual([2]);
      expect(calculateTotalUnits({ ...timing, ...oneDay, dosage: course }).totalUnits).toBe(2);
    }
  });

  it("caps coded and numeric PRN opportunities once a day while keeping the late clock eligible", () => {
    for (const numeric of [false, true]) {
      const row = { ...dose, asNeeded: true, timing: {
        ...(!numeric ? { code: { coding: [{ system, code: "QD" }] } } : {}),
        repeat: { ...(numeric ? daily : {}), timeOfDay: ["08:00:00", "20:00:00"] }
      } };
      for (const input of [row, fresh([row]), fresh({ step: [{ component: [row] }] }), importCanonicalCourse(row)]) {
        const expected = ["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"];
        const options = { ...timing, limit: 2 };
        expect(calculateTotalUnits({ ...options, ...oneDay, dosage: input }).totalUnits).toBe(1);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(nextDueDosesDetailed(input, options).map(x => x.time)).toEqual(expected);
        const late = { ...options, from: "2027-01-04T12:00:00Z" };
        expect(nextDueDoses(input, late)[0]).toBe("2027-01-04T20:00:00+00:00");
        expect(nextDueDoses(input, { ...late, priorDoseTimes: [expected[0]] })[0]).toBe(expected[1]);
      }
    }
  });
});

describe("independent timing position controls", () => {
  const day = FhirPeriodUnit.Day;
  const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  it("keeps both BID permissions across three offered clocks, including a later query", () => {
    const input = { asNeeded: true, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: {
      code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] },
      repeat: { timeOfDay: ["08:00:00", "12:00:00", "20:00:00"] }
    } };
    for (const dosage of [input, fresh([input]), fresh({ step: [{ component: [input] }] }), importCanonicalCourse(input)]) {
      const request = { ...options, limit: 3 };
      const expected = ["2027-01-04T08:00:00+00:00", "2027-01-04T12:00:00+00:00", "2027-01-05T08:00:00+00:00"];
      expect(nextDueDoses(dosage, request)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, request).map(r => r.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...request, durationValue: 1, durationUnit: day }).totalUnits).toBe(2);
      const later = { ...request, from: "2027-01-04T15:00:00Z" };
      expect(nextDueDoses(dosage, { ...later, priorDoseTimes: [expected[0]] })[0]).toBe("2027-01-04T20:00:00+00:00");
      expect(nextDueDoses(dosage, { ...later, priorDoseTimes: expected.slice(0, 2) })[0]).toBe(expected[2]);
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

describe("selected meal positions after a named amount change", () => {
  const opening = "Take 1 tablet every Monday Wednesday and Friday ";
  const selected = "30 minutes before or 1 hour after breakfast for 2 weeks";
  const change = ", then increase only the before-breakfast dose to 2 tablets";
  const later = " for 2 weeks, then take 3 tablets at the same times for 2 weeks.";
  const request = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-18T00:00:00Z",
    timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 6 };
  const span = { durationValue: 14, durationUnit: FhirPeriodUnit.Day };

  it.each([["after", "09:00", 6], ["before", "07:00", 12]] as const)(
    "retains all weekdays, branches and the later selected time with the second option %s breakfast",
    (relation, clock, unchanged) => {
      const parsed = parseSig(opening + selected.replace("after", relation) + change + later);
      for (const input of views(parsed)) {
        const { stages } = importCanonicalCourse(input);
        expect(stages).toHaveLength(3);
        expect(() => nextDueDoses(input, request)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
        for (const [i, first] of stages[0].administrations.entries()) {
          const choice = first.choice!;
          const alternativeChoices = { [choice.groupId]: choice.branchId };
          const position = i ? clock : "07:30";
          for (const [stage, days] of [[1, ["18", "20", "22", "25", "27", "29"]],
            [2, ["01", "03", "05", "08", "10", "12"]]] as const) {
            const members = stages[stage].administrations;
            expect(members).toHaveLength(2);
            const member = members.find(m => m.choice?.branchId === choice.branchId)!;
            expect(member.choice?.groupId).toBe(choice.groupId);
            expect(member.schedule?.recurrence?.dayOfWeek).toEqual(["mon", "wed", "fri"]);
            const month = stage === 1 ? "2027-01-" : "2027-02-";
            const settings = { ...request, alternativeChoices, from: month + days[0] + "T00:00:00Z" };
            const expected = days.map(d => month + d + "T" + position + ":00+00:00");
            expect(nextDueDoses(input, settings)).toEqual(expected);
            expect(nextDueDosesDetailed(input, settings).map(row => row.time)).toEqual(expected);
            expect(calculateTotalUnits({ dosage: input, ...settings, ...span }).totalUnits)
              .toBe(stage === 2 ? 18 : i ? unchanged : 12);
          }
        }
      }
    });

  it("lets an explicitly rescheduled occurrence select its own weekdays after the new amount", () => {
    const head = opening + "before breakfast for 2 weeks";
    for (const [text, days, total] of [["", ["mon", "wed", "fri"], 12],
      [" on Tuesdays", ["tue"], 4], [" on Mondays and Thursdays", ["mon", "thu"], 8]] as const) {
      for (const dosage of views(parseSig(head + change + text + later))) {
        const { stages } = importCanonicalCourse(dosage);
        for (const index of [1, 2]) expect(stages[index].administrations[0].schedule?.recurrence?.dayOfWeek).toEqual(days);
        expect(calculateTotalUnits({ dosage, ...request, ...span }).totalUnits).toBe(total);
      }
    }
  });
});

describe("displaced Events of one Amount", () => {
  it.each(["before", "before breakfast"])("keeps the leading weekdays across %s and the second displacement", before => {
    const source = "Take 1 tablet every Monday Wednesday and Friday 30 minutes " + before +
      " and 1 hour after breakfast for 2 weeks, then increase only the before-breakfast dose to 2 tablets" +
      " for 2 weeks, then take 3 tablets at the same times for 2 weeks.";
    const order = "2027-01-04T00:00:00Z";
    for (const dosage of views(parseSig(source))) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(3);
      for (const [phase, dates, total] of [[0, ["01-04", "01-06", "01-08", "01-11", "01-13", "01-15"], 12],
        [1, ["01-18", "01-20", "01-22", "01-25", "01-27", "01-29"], 18],
        [2, ["02-01", "02-03", "02-05", "02-08", "02-10", "02-12"], 36]] as const) {
        const rows = stages[phase].administrations;
        expect(rows).toHaveLength(2);
        expect(rows.every(row => !row.choice)).toBe(true);
        const request = { orderedAt: order, from: "2027-" + dates[0] + "T00:00:00Z", timeZone: "UTC",
          eventClock: { CM: "08:00" }, limit: 12 };
        const expected: string[] = [];
        for (const d of dates) for (const at of ["07:30", "09:00"]) expected.push("2027-" + d + "T" + at + ":00+00:00");
        expect(nextDueDoses(dosage, request)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, request).map(row => row.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...request, durationValue: 14, durationUnit: FhirPeriodUnit.Day })
          .totalUnits).toBe(total);
      }
    }
  });

  it("shares the daily count over both signed positions", () => {
    const source = "Take 1 tablet twice daily 30 minutes before and 1 hour after breakfast for 2 weeks";
    for (const dosage of views(parseSig(source))) {
      const from = "2027-01-04T00:00:00Z";
      const request = { orderedAt: from, from, timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2 };
      expect(nextDueDoses(dosage, request)).toEqual(["2027-01-04T07:30:00+00:00", "2027-01-04T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...request, durationValue: 14, durationUnit: FhirPeriodUnit.Day })
        .totalUnits).toBe(28);
    }
  });
});

describe("displaced Event timing under an independent frequency", () => {
  const source = "30 minutes before and 1 hour after breakfast";
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 2, eventClock: { CM: "08:00" },
    durationValue: 14, durationUnit: FhirPeriodUnit.Day };
  const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });

  it.each(["once daily", "QD"])("retains both displacements for review with %s", cadence => {
    const parsed = parseSig("Take 1 tablet " + cadence + " " + source + " for 2 weeks");
    expect(parsed.warnings.some(w => w.includes("frequency-clock-count-conflict"))).toBe(true);
    for (const dosage of views(parsed)) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["ACM", "PCM"] });
      expect(first.schedule?.recurrence?.offset).toBeUndefined();
      expect(first.schedule?.code?.text).toBe(source);
      for (const style of ["short", "long"] as const) for (const locale of ["en", "th"] as const) {
        const label = formatSig(dosage, style, { locale, realizationMode: "normalized" });
        expect(label).toContain(locale === "en" ? "Timing requires review" : "ต้องตรวจสอบช่วงเวลา");
        expect(label).toContain(source);
      }
      expect(() => nextDueDoses(dosage, query)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(conflict);
    }
  });

  it.each(["once daily", "twice daily"])("keeps both offsets inside the %s warning", cadence => {
    const parsed = parseSig("Do not take 1 tablet " + cadence + " " + source + " for 2 weeks");
    for (const dosage of views(parsed)) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{ polarity: "negate" }]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(source);
      expect(nextDueDoses(dosage, query)).toEqual([]);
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
  function independentProcedure(name: typeof formNames[number], code: string, display: string) {
    const rows: FhirDosage[] = [
      { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: { ...daily, timeOfDay: ["12:00:00"] } } },
      { method: { coding: [{ system: "http://snomed.info/sct", code, display }] } }
    ];
    return name === "native" ? importCanonicalCourse(rows) : name === "R5" ? fresh(rows) : fresh({ step: [{ component: rows }] });
  }
  it.each(formNames)("O01 retains an undated quantity-free Wash beside known tablet supply in %s", name => {
    const input = independentProcedure(name, "785900008", "Wash");
    const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 2 };
    const total = outcome(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: day }));
    console.log("C41-O01", JSON.stringify({ name, total }));
    expect(total).toMatchObject({ totalUnits: 2, unit: "tab" });
    const course = importCanonicalCourse(input);
    expect(course.stages.some(stage => stage.administrations.some(member => member.method?.coding?.some(coding => coding.code === "785900008")))).toBe(true);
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

it.each(["native", "R5", "R6"] as const)(
  "FULL6332001022 O01 preserves a timed Wash appointment without dispensing medication in %s", name => {
    function methodInput(code: string, display: string) {
      const rows: FhirDosage[] = [{
        method: { coding: [{ system: "http://snomed.info/sct", code, display }] },
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["07:00:00"] } }
      }];
      return name === "native" ? importCanonicalCourse(rows)
        : name === "R5" ? fresh(rows) : fresh({ step: [{ component: rows }] });
    }
    const options = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z",
      timeZone: "UTC", limit: 2 };
    const wash = methodInput("785900008", "Wash");
    expect(calculateTotalUnits({ dosage: wash, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 0, quantityKind: "scheduled" });
    expect(nextDueDoses(wash, options))
      .toEqual(["2027-01-02T07:00:00+00:00", "2027-01-03T07:00:00+00:00"]);
    expect(nextDueDosesDetailed(wash, options).every(dose => !dose.administration.amounts?.length)).toBe(true);
    expect(formatSig(wash, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/wash/i);
    expect(formatSig(wash, "long", { locale: "th", realizationMode: "normalized" })).toContain("ล้าง");
    const apply = methodInput("738991002", "Apply");
    expect(() => calculateTotalUnits({ dosage: apply, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
);
