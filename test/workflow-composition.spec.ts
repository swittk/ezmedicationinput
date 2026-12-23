import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit, formatSig,
  parseSig as parsePublicSig, importCanonicalCourse, nextDueDoses, calculateTotalUnits, toFhirR5Dosages } from "../src/index";
import { canonicalToFhir } from "../src/fhir";
import { createBoundaryPlan, takeBoundaryParsedState } from "../src/regimen/planner";
import { parseSig } from "./helpers/r5-parser";

function clause(input: string) {
  const parsed = parseSig(input);
  return { parsed, clause: parsed.meta.canonical.clauses[0] };
}

describe("compositional workflow and regimen scope", () => {
  it("lets an explicit daily frequency refine a period-only daily cadence default", () => {
    const { parsed, clause: value } = clause("apply to between fingers every day, twice daily");
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(value?.schedule).toMatchObject({
      timingCode: "BID",
      frequency: 2,
      period: 1,
      periodUnit: "d"
    });
    expect(value?.site?.spatialRelation?.relationText).toBe("between");
    expect(parsed.longText).toBe("Apply the medication twice daily between the fingers.");
  });

  it("keeps bedtime application, overnight retention, and morning wash in semantic order", () => {
    const input = "apply to web spaces before sleep, leave overnight, then wash thoroughly in the morning";
    const { parsed, clause: value } = clause(input);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(value?.site).toMatchObject({ text: "interdigital spaces" });
    expect(value?.schedule?.when).toEqual([EventTiming["Before Sleep"]]);

    const actions = value?.instructionGraph?.actions ?? [];
    expect(actions.map((action) => action.predicate.lemma)).toEqual(["leave", "wash"]);
    expect(actions[0]?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Duration,
      conceptId: "overnight"
    }));
    expect(actions[1]?.relation).toBe(AdviceRelation.In);
    expect(actions[1]?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Manner, conceptId: "thoroughly" }),
      expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "morning" })
    ]));
    expect(value?.instructionGraph?.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: AdviceRelation.Then, administrationSource: true, toActionIndex: 0,
        implicit: true, span: { start: 32, end: 33 }, text: ","
      }),
      expect.objectContaining({
        kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1,
        span: { start: 49, end: 55 }, text: ", then"
      })
    ]));
    expect(parsed.longText).toBe(
      "Apply the medication at bedtime to the interdigital spaces; then leave on overnight; then wash thoroughly in the morning."
    );
    expect(formatSig(parsed.fhir, "long", { locale: "th" })).toBe(
      "ทาบริเวณระหว่างร่องนิ้ว ก่อนนอน จากนั้นทิ้งไว้ข้ามคืน จากนั้นล้างให้ทั่วตอนเช้า."
    );
  });

  it("does not invent a morning wash when the optional phrase is absent", () => {
    const input = "apply to web spaces before sleep, leave overnight, then wash thoroughly";
    const { parsed, clause: value } = clause(input);
    const wash = value?.instructionGraph?.actions.find((action) => action.predicate.lemma === "wash");
    expect(wash?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Manner,
      conceptId: "thoroughly"
    }));
    expect(wash?.args.some((arg) => arg.role === AdviceArgumentRole.Time)).toBe(false);
    expect(parsed.longText).toBe(
      "Apply the medication at bedtime to the interdigital spaces; then leave on overnight; then wash thoroughly."
    );
  });

  it("keeps action coordination out of the site and scopes comma-delimited bedtime to the regimen", () => {
    const input = "apply to scalp and shampoo thoroughly once daily, leave on for 15 minutes, then wash off, before sleep";
    const { parsed, clause: value } = clause(input);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(value?.site).toMatchObject({
      text: "scalp",
      coding: { code: "41695006" }
    });
    expect(value?.schedule).toMatchObject({
      timingCode: "QD",
      frequency: 1,
      period: 1,
      periodUnit: "d",
      when: [EventTiming["Before Sleep"]]
    });

    const actions = value?.instructionGraph?.actions ?? [];
    expect(actions.map((action) => action.predicate.lemma)).toEqual(["shampoo", "leave", "rinse"]);
    expect(actions[0]?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Manner,
      conceptId: "thoroughly"
    }));
    expect(actions[1]).toMatchObject({ relation: AdviceRelation.For });
    expect(actions[1]?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Duration,
      quantity: { value: 15, unit: "min" }
    }));
    expect(actions[2]?.relation).toBeUndefined();
    expect(parsed.longText).toBe(
      "Apply the medication once daily at bedtime to the scalp and shampoo thoroughly; leave on for 15 minutes; then wash off."
    );
  });

  it("preserves concurrent coordinated anatomy without introducing procedural actions", () => {
    const parsed = parseSig("apply to scalp and forehead bid");
    expect(parsed.items.map(item => item.fhir.site?.text)).toEqual(["scalp", "forehead"]);
    for (const item of parsed.items) {
      expect(item.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    }
    expect(parsed.meta.canonical.clauses.every(clause =>
      !clause.instructionGraph?.actions.length)).toBe(true);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("scopes a terminal eye-drop precaution before FHIR while retaining its local action provenance", () => {
    const input = "instill 1 drop in left eye and 2 drops in right eye twice daily; do not touch dropper tip to eye";
    const parsed = parseSig(input);
    expect(parsed.items).toHaveLength(2);
    const [left, right] = parsed.items;
    const leftClause = left.meta.canonical.clauses[0];
    const rightClause = right.meta.canonical.clauses[0];
    const tailStart = input.indexOf("do not touch");

    for (const item of parsed.items) {
      expect(item.fhir.additionalInstruction).toEqual([
        expect.objectContaining({ text: "Do not touch dropper tip to eye" })
      ]);
      expect(item.longText).toContain("Do not touch dropper tip to eye.");
    }
    const inherited = leftClause.additionalInstructions?.[0];
    const local = rightClause.additionalInstructions?.[0];
    expect(inherited?.frames?.[0]).toMatchObject({
      polarity: AdvicePolarity.Negate,
      predicate: { lemma: "touch" },
      span: { start: tailStart, end: input.length }
    });
    // Both projected clauses retain the one actual authored warning occurrence.
    const inheritedFrame = inherited?.frames?.[0], localFrame = local?.frames?.[0];
    expect(inheritedFrame?.authoredOccurrenceId).toBeTruthy();
    expect(inheritedFrame?.authoredOccurrenceId).toBe(localFrame?.authoredOccurrenceId);
    expect(inheritedFrame).toEqual(localFrame);
    expect(inheritedFrame?.sourceText).toBe(input.slice(tailStart));
    expect(leftClause.span.end).toBeLessThanOrEqual(tailStart);
    expect(rightClause.instructionGraph?.actions[0]).toMatchObject({
      polarity: AdvicePolarity.Negate,
      predicate: { lemma: "touch" },
      span: { start: tailStart, end: input.length }
    });
    // The inherited graph carries the same source occurrence; it does not
    // manufacture a local action or move its provenance into the left dose.
    expect(leftClause.instructionGraph?.actions.find(action => action.predicate.lemma === "touch"))
      .toMatchObject({ polarity: AdvicePolarity.Negate, sourceText: input.slice(tailStart),
        span: { start: tailStart, end: input.length } });
    expect(canonicalToFhir(leftClause).additionalInstruction)
      .toEqual(left.fhir.additionalInstruction);
  });

  it("keeps an undelimited morning relation local to the procedural action", () => {
    const { clause: value } = clause("wash thoroughly in the morning");
    expect(value?.schedule).toBeUndefined();
    const wash = value?.instructionGraph?.actions[0];
    expect(wash?.predicate.lemma).toBe("wash");
    expect(wash?.relation).toBe(AdviceRelation.In);
    expect(wash?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Manner, conceptId: "thoroughly" }),
      expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "morning" })
    ]));
  });
});

describe("oral procedure amount and elapsed duration across cadence", () => {
  const query = {
    from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC",
    durationValue: 2, durationUnit: "d" as const, limit: 4,
    frequencyDefaults: { byFrequency: { "freq:2/d": ["09:00", "17:00"] } },
    eventClock: { AC: "08:30", PC: "09:00" }
  };
  it.each([
    { source: "Swish 10 mL for 30 seconds after meals then spit", locale: "en", dose: 10,
      duration: "for 30 seconds", localTime: "meals", spit: true },
    { source: "Swish 10 mL twice daily for 30 seconds after meals then spit", locale: "en", dose: 10,
      duration: "for 30 seconds", frequency: 2, anchors: ["PC"], clocks: ["09:00", "17:00"], spit: true },
    { source: "Gargle 10 mL BID for 30 seconds before meals then spit", locale: "en", dose: 10,
      duration: "for 30 seconds", frequency: 2, anchors: ["AC"], clocks: ["09:00", "17:00"], spit: true },
    { source: "Swish 10 mL for 30 seconds after meals then spit, twice daily", locale: "en", dose: 10,
      duration: "for 30 seconds", frequency: 2, localTime: "meals", clocks: ["08:00", "20:00"], spit: true },
    { source: "Swish 10 mL BID for 30 seconds then spit", locale: "en", dose: 10,
      duration: "for 30 seconds", frequency: 2, spit: true },
    { source: "Swish 10 mL B.I.D. for 30 seconds then spit", locale: "en", dose: 10,
      duration: "for 30 seconds", frequency: 2, spit: true },
    { source: "Rinse mouth 15 mL for about 30 seconds after breakfast", locale: "en", dose: 15,
      duration: "for about 30 seconds", comparator: "~", localTime: "breakfast" },
    { source: "Rinse mouth 15 mL twice daily for 30 seconds after taking medication then spit", locale: "en", dose: 15,
      duration: "for 30 seconds", frequency: 2, localActivity: "taking medication", totalUnits: 60, spit: true },
    { source: "Rinse mouth 15 mL for 30 seconds after taking medication then spit, twice daily", locale: "en", dose: 15,
      duration: "for 30 seconds", frequency: 2, localActivity: "taking medication", totalUnits: 60, spit: true },
    { source: "Rinse mouth 15 mL twice daily for 30 seconds after brushing teeth then spit", locale: "en", dose: 15,
      duration: "for 30 seconds", frequency: 2, localActivity: "brushing teeth", totalUnits: 60, spit: true,
      options: { instructionConceptMap: { "brushing teeth": { role: AdviceArgumentRole.Activity, display: "brushing teeth" } } } },
    { source: "Rinse mouth 15 mL for 30 seconds after brushing teeth then spit, twice daily", locale: "en", dose: 15,
      duration: "for 30 seconds", frequency: 2, localActivity: "brushing teeth", totalUnits: 60, spit: true,
      options: { instructionConceptMap: { "brushing teeth": { role: AdviceArgumentRole.Activity, display: "brushing teeth" } } } },
    { source: "Swish 10 mL twice daily for 30 seconds to 1 minute after meals then spit", locale: "en", dose: 10,
      duration: "for 30 seconds to 1 minute", mixedDuration: true, frequency: 2, anchors: ["PC"], spit: true },
    { source: "Swish 10 mL twice daily for the next 30 minutes after meals", locale: "en", dose: 10,
      frequency: 2, anchors: ["PC"], courseLength: { value: 30, unit: "min" } },
    { source: "Swish 10 mL twice daily for 3 days after meals", locale: "en", dose: 10,
      frequency: 2, anchors: ["PC"], courseLength: { value: 3, unit: "d" } },
    { source: "Swish 10 mL twice daily for 30 minutes from now", locale: "en", dose: 10,
      frequency: 2, anchors: ["IMD"], courseLength: { value: 30, unit: "min" } },
    { source: "กลั้วปาก 10 มล. นาน 30 วินาที หลังอาหาร แล้วบ้วนทิ้ง", locale: "th", dose: 10,
      duration: "นาน 30 วินาที", localTime: "อาหาร", spit: true },
    { source: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที หลังอาหาร แล้วบ้วนทิ้ง", locale: "th", dose: 10,
      duration: "นาน 30 วินาที", frequency: 2, anchors: ["PC"], clocks: ["09:00", "17:00"], spit: true },
    { source: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที แล้วบ้วนทิ้ง", locale: "th", dose: 10,
      duration: "นาน 30 วินาที", frequency: 2, spit: true }
  ])("preserves each clinical owner in $source", row => {
    const parsed = parsePublicSig(row.source, { locale: row.locale, ...row.options });
    expect(parsed.fhirNext.renderedInstruction).toBe(row.source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: row.dose, unit: "mL" });
      expect(member.schedule?.recurrence?.frequency).toBe(row.frequency);
      expect(member.schedule?.recurrence?.anchors).toEqual(row.anchors);
      const courseLength = member.schedule?.recurrence?.courseLength;
      if (row.courseLength) {
        expect(courseLength?.value).toBe(row.courseLength.value);
        expect(courseLength?.code ?? courseLength?.unit).toBe(row.courseLength.unit);
      } else expect(courseLength).toBeUndefined();
      if (row.frequency) expect(member.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d" });
      const actions = member.syntax?.instructionGraph?.actions ?? [];
      const primary = actions.find(action => ["swish", "gargle", "rinse_mouth"].includes(action.predicate.lemma));
      expect(primary).toBeDefined();
      expect(primary!.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
        .toMatchObject({ value: row.dose, unit: "mL" });
      const durations = primary!.args.filter(arg => arg.role === AdviceArgumentRole.Duration);
      if (row.duration) {
        expect(durations).toHaveLength(1);
        expect(durations[0].quantity).toEqual(row.mixedDuration ? undefined : {
          value: 30, unit: "s", ...(row.comparator ? { comparator: row.comparator } : {})
        });
        expect(durations[0].text).toBe(row.duration);
        expect(durations[0].span).toEqual({
          start: row.source.indexOf(row.duration), end: row.source.indexOf(row.duration) + row.duration.length
        });
        expect(durations[0].relation).toBe(AdviceRelation.For);
      } else expect(durations).toEqual([]);
      if (row.localTime) expect(primary!.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Time, text: row.localTime, relation: AdviceRelation.After })
      ]));
      if (row.localActivity) {
        expect(primary!.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Activity, text: row.localActivity,
            relation: AdviceRelation.After, span: {
              start: row.source.indexOf(row.localActivity),
              end: row.source.indexOf(row.localActivity) + row.localActivity.length
            } })
        ]));
        expect(primary!.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toEqual([]);
      }
      const disposal = actions.filter(action => action.predicate.lemma === "spit");
      expect(disposal).toHaveLength(row.spit ? 1 : 0);
      if (row.spit) {
        expect(actions.indexOf(primary!)).toBeLessThan(actions.indexOf(disposal[0]));
        expect(member.syntax?.instructionGraph?.relations).toEqual(expect.arrayContaining([
          expect.objectContaining({ kind: "then" })
        ]));
      }
      if (row.frequency && row.duration) {
        expect(calculateTotalUnits({ dosage: input, ...query }))
          .toMatchObject({ totalUnits: row.totalUnits ?? 40, unit: "mL", quantityKind: "scheduled" });
      }
      if (row.clocks) expect(nextDueDoses(input, query)).toEqual(
        ["2026-12-01", "2026-12-02"].flatMap(day => row.clocks!.map(clock => day + "T" + clock + ":00+00:00"))
      );
      expect(JSON.stringify(input)).toBe(before);
    }
  });


  it("keeps a leading oral cadence with its elapsed duration before a quantified After reference", () => {
    const source = "Gargle 10 mL BID for 30 seconds after taking 1 tablet";
    const duration = "for 30 seconds";
    const parsed = parsePublicSig(source, { locale: "en" });
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["gargle", "take"]);
      expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, text: duration,
          quantity: { value: 30, unit: "s" }, relation: AdviceRelation.For,
          span: { start: source.indexOf(duration), end: source.indexOf(duration) + duration.length } })
      ]));
      expect(graph?.actions[1].args).toMatchObject([
        { role: AdviceArgumentRole.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" } }
      ]);
      expect(graph?.relations).toMatchObject([
        { kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1, text: "after" }
      ]);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps the measured oral administration when its cadence follows the elapsed duration", () => {
    const source = "Rinse mouth 15 mL for 30 seconds twice daily after inhaling 2 puffs";
    const duration = "for 30 seconds";
    const parsed = parsePublicSig(source, { locale: "en" });
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth", "inhale"]);
      expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 15, unit: "mL" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, text: duration,
          quantity: { value: 30, unit: "s" }, relation: AdviceRelation.For,
          span: { start: source.indexOf(duration), end: source.indexOf(duration) + duration.length } })
      ]));
      expect(graph?.actions[1].args).toMatchObject([
        { role: AdviceArgumentRole.Amount, text: "2 puffs", quantity: { value: 2, unit: "puff" } }
      ]);
      expect(graph?.relations).toMatchObject([
        { kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1, text: "after" }
      ]);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 60, unit: "mL", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { source: "Swish 10 mL BID for 30 seconds if sore throat then spit", locale: "en",
      duration: "for 30 seconds", reason: "sore throat", marker: "then" },
    { source: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที เมื่อเจ็บคอ แล้ว บ้วนทิ้ง", locale: "th",
      duration: "นาน 30 วินาที", reason: "เจ็บคอ", marker: "แล้ว" }
  ])("keeps the selected oral PRN reason separate from disposal: $source", row => {
    const parsed = parsePublicSig(row.source, { locale: row.locale });
    const saved = JSON.stringify(parsed);
    expect(parsed.fhirNext.renderedInstruction).toBe(row.source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.asNeeded).toBe(true);
      expect(member.syntax?.prn?.reason?.text).toBe(row.reason);
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["swish", "spit"]);
      expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" },
          relation: AdviceRelation.For, text: row.duration,
          span: { start: row.source.indexOf(row.duration), end: row.source.indexOf(row.duration) + row.duration.length } })
      ]));
      expect(graph?.relations).toMatchObject([
        { kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1, text: row.marker }
      ]);
      expect(calculateTotalUnits({ dosage: input, from: "2027-01-01T00:00:00Z",
        orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 20, unit: "mL", quantityKind: "maximum" });
      expect(course.instruction).toBe(row.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps the semicolon-delimited condition on the call instruction", () => {
    const source = "Swish 10 mL BID for 30 seconds; if sore throat then call your doctor";
    const parsed = parsePublicSig(source, { locale: "en" }), saved = JSON.stringify(parsed);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(Boolean(member.asNeeded)).toBe(false);
      expect(member.syntax?.prn?.reason).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["swish", "call"]);
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, text: "for 30 seconds", quantity: { value: 30, unit: "s" }
      }));
      expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Object, text: "your doctor"
      }));
      expect(graph?.relations).toMatchObject([
        { kind: AdviceRelation.If, toActionIndex: 1, text: "if sore throat then" }
      ]);
      expect(graph?.relations?.[0].fromActionIndex).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, from: "2027-01-01T00:00:00Z",
        orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 20, unit: "mL", quantityKind: "scheduled" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { locale: "en", source: "Gargle 10 mL BID for 30 seconds after your breathing treatment",
      duration: "for 30 seconds", unregistered: "your breathing treatment" },
    { locale: "en", source: "Swish 10 mL twice daily for 30 seconds before toothbrushing",
      duration: "for 30 seconds", unregistered: "toothbrushing" },
    { locale: "th", source: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที หลังทำกายภาพ",
      duration: "นาน 30 วินาที", unregistered: "ทำกายภาพ" }
  ])("keeps a complete measured procedure before $unregistered", row => {
    const parsed = parsePublicSig(row.source, { locale: row.locale });
    const durationStart = row.source.indexOf(row.duration);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" },
        span: { start: durationStart, end: durationStart + row.duration.length }
      }));
      expect(formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" }))
        .toContain(row.unregistered);
    }
  });

  it("keeps a complete mixed elapsed range when a course unit is unavailable at one endpoint", () => {
    const duration = "for between 30 seconds and 1 minute";
    const source = `Swish 10 mL twice daily ${duration} from now`;
    const parsed = parsePublicSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, text: duration,
        span: { start: source.indexOf(duration), end: source.indexOf(duration) + duration.length }
      }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(duration);
    }
  });

  it("keeps the quantified reference's own timing with that event", () => {
    const source = "Gargle 10 mL BID for 30 seconds before taking 1 tablet every 8 hours";
    const parsed = parsePublicSig(source, { locale: "en" }), saved = JSON.stringify(parsed);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["gargle", "take"]);
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, text: "for 30 seconds", quantity: { value: 30, unit: "s" }
      }));
      expect(graph?.actions[1].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, text: "every 8 hours",
          span: { start: source.indexOf("every 8 hours"), end: source.length } })
      ]));
      expect(graph?.relations).toMatchObject([
        { kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 1, text: "before" }
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query }))
        .toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "scheduled" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps an explicitly sequenced quantified action as a separate regimen phase", () => {
    const parsed = parsePublicSig("Gargle 10 mL BID for 30 seconds, then take 1 tablet every 8 hours", { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const [gargle, tablet] = stages.map(stage => stage.administrations[0]);
      expect(gargle.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(gargle.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(tablet.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(tablet.schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
    }
  });

  it("keeps a trailing cadence on the independently quantified right action", () => {
    const source = "Rinse mouth 15 mL for 30 seconds after inhaling 2 puffs BID";
    const parsed = parsePublicSig(source, { locale: "en" });
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "puff" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.syntax?.instructionGraph?.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 15, unit: "mL" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, text: "for 30 seconds",
          quantity: { value: 30, unit: "s" } })
      ]));
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains an explicitly measured medication after the oral procedure", () => {
    const source = "Gargle 10 mL for 30 seconds after taking 1 tablet";
    const parsed = parsePublicSig(source, { locale: "en" });
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const [member] = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const actions = member.syntax?.instructionGraph?.actions ?? [];
      const gargle = actions.find(action => action.predicate.lemma === "gargle")!;
      const take = actions.find(action => action.predicate.lemma === "take")!;
      expect(gargle.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, text: "for 30 seconds",
          quantity: { value: 30, unit: "s" } })
      ]));
      expect(gargle.args.filter(arg => arg.role === AdviceArgumentRole.Activity)).toEqual([]);
      expect(take.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } })
      ]));
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("planner reuse of selected oral procedure evidence", () => {
  it("retains an independently authored PRN after the interleaved elapsed action", () => {
    const source = "Gargle 10 mL BID for 30 seconds as needed for sore throat";
    const options = { locale: "en" };
    const plan = createBoundaryPlan(source, options);
    const state = takeBoundaryParsedState(plan, 0, source.length, source)!;
    expect(plan.selectedHpsgSign).toBeDefined();
    expect(state.selectedHpsgSign).toBe(plan.selectedHpsgSign);
    const selected = state.selectedHpsgSign!;
    const frames = selected.synsem.valence.instructionActions ?? [];
    expect(frames).toHaveLength(1);
    const [frame] = frames;
    expect(frame.sourceText).toBe(source);
    expect(frame.span).toEqual({ start: 0, end: source.length });
    expect(frame.args).toEqual(expect.arrayContaining([
      expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" },
        span: { start: source.indexOf("10 mL"), end: source.indexOf("10 mL") + "10 mL".length }
      }),
      expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" },
        span: { start: source.indexOf("for 30 seconds"), end: source.indexOf("for 30 seconds") + "for 30 seconds".length }
      })
    ]));
    const start = source.indexOf("BID");
    expect(selected.synsem.valence.temporal?.recurrenceRanges).toContainEqual({ start, end: start + 3 });
    expect(selected.synsem.head.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(selected.synsem.valence.prn).toMatchObject({
      enabled: true, sourceRange: { start: source.indexOf("as needed"), end: source.length },
      reasonText: "sore throat"
    });

    const parsed = parsePublicSig(source, options);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.asNeeded).toBeTruthy();
      const wording = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(wording).toContain("for 30 seconds");
      expect(wording).toContain("as needed for sore throat");
    }
  });

  it("keeps the planner's raw consequent while the clause attaches its fronted condition", () => {
    const lead = "If dizzy, ";
    const consequent = "do not start the clinic exercise until bedtime";
    const source = lead + consequent;
    const options = { locale: "en" };
    const parsed = parsePublicSig(source, options);
    const span = { start: 0, end: source.length, text: source };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.sourceText).toBe(source);
      expect(member.syntax?.instructionGraph?.opaqueSpans).toEqual([span]);
      expect(member.syntax?.instructionGraph?.actions).toEqual([]);
      expect(member.amounts ?? []).toHaveLength(0);
      expect(member.schedule?.recurrence).toBeUndefined();
      expect(member.asNeeded).not.toBeTruthy();
      const wording = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(wording.replace(/\.$/u, "")).toBe(source);
    }
  });

  it.each([undefined, { locale: "" }])("takes full-source Thai tokens with locale options %o", options => {
    const source = "หยอดตาขวาครั้งละ 1 หยด ทุก 6 ชั่วโมง";
    const plan = createBoundaryPlan(source, options);
    const rewritten = source.replace("6", "8");
    expect(takeBoundaryParsedState(plan, 0, source.length, rewritten)).toBeUndefined();

    const state = takeBoundaryParsedState(plan, 0, source.length, source);
    expect(plan.selectedHpsgSign).toBeDefined();
    expect(state?.selectedHpsgSign).toBe(plan.selectedHpsgSign);
    expect(state?.primaryClause).toMatchObject({
      dose: { value: 1, unit: "drop" },
      route: { code: "54485002" },
      schedule: { period: 6, periodUnit: "h" }
    });
  });

});

describe("032 selected temporal references and procedure PRN", () => {
  it.each([
    {
      locale: "en", head: "Gargle 10 mL", action: "gargle", amount: 10, cadence: "BID", duration: "for 30 seconds",
      link: "before", relation: AdviceRelation.Before, reference: "taking 1 tablet at 7 pm", referenceAction: "take",
      referenceAmount: { value: 1, unit: "tab" }, clock: "7 pm", clockLead: AdviceRelation.On, disposal: ""
    },
    {
      locale: "en", head: "Rinse mouth 15 mL", action: "rinse_mouth", amount: 15, cadence: "twice daily",
      duration: "for 30 seconds", link: "after", relation: AdviceRelation.After, reference: "inhaling 2 puffs 7 pm",
      referenceAction: "inhale", referenceAmount: { value: 2, unit: "puff" }, clock: "7 pm", disposal: ", then spit out"
    },
    {
      locale: "th", head: "กลั้วปาก 10 มล.", action: "swish", amount: 10, cadence: "วันละ 2 ครั้ง", duration: "นาน 30 วินาที",
      link: "หลัง", relation: AdviceRelation.After, reference: "สูด 2 พัฟ เวลา 19.00 น.", referenceAction: "inhale",
      referenceAmount: { value: 2, unit: "puff" }, clock: "19.00 น", clockLead: AdviceRelation.On, disposal: " แล้วบ้วนทิ้ง"
    }
  ])("keeps the exact clock on $referenceAction and both cadence orders on $action", row => {
    for (const qualifier of [`${row.cadence} ${row.duration}`, `${row.duration} ${row.cadence}`]) {
      const source = `${row.head} ${qualifier} ${row.link} ${row.reference}${row.disposal}`;
      const parsed = parsePublicSig(source, { locale: row.locale });
      expect(parsed.meta.leftoverText).toBeUndefined();
      const clockStart = source.indexOf(row.clock);
      const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const [member] = members;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: row.amount, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        const graph = member.syntax?.instructionGraph;
        const actions = [row.action, row.referenceAction];
        if (row.disposal) actions.push("spit");
        expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(actions);
        expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
        }));
        expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Amount, quantity: row.referenceAmount
        }));
        expect(graph?.actions[1].args.filter(arg => arg.role === AdviceArgumentRole.Time)).toEqual([
          expect.objectContaining({ role: AdviceArgumentRole.Time, text: row.clock, normalized: "19:00:00",
            relation: row.clockLead, span: { start: clockStart, end: clockStart + row.clock.length } })
        ]);
        const edges = [expect.objectContaining({ kind: row.relation, fromActionIndex: 0, toActionIndex: 1 })];
        if (row.disposal) edges.push(expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 2 }));
        expect(graph?.relations).toEqual(edges);
        expect(formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" }).split(row.clock)).toHaveLength(2);
        expect(nextDueDoses(input, query)).toEqual(["2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: row.amount * 2, unit: "mL", quantityKind: "scheduled" });
      }
    }
  });

  it.each([
    {
      locale: "en", procedure: "Rinse mouth 15 mL for 30 seconds twice daily", action: "rinse_mouth", amount: 15,
      link: "after", relation: AdviceRelation.After, reference: "inhaling 2 puffs", verb: "inhale",
      referenceAmount: { value: 2, unit: "puff" }, cadence: "daily", clock: "7 pm", clockLead: "at",
      suffix: "", sequel: ", then spit out"
    },
    {
      locale: "th", procedure: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที", action: "swish", amount: 10,
      link: "หลัง", relation: AdviceRelation.After, reference: "สูด 2 พัฟ", verb: "inhale",
      referenceAmount: { value: 2, unit: "puff" }, cadence: "วันละครั้ง", clock: "19.00 น", clockLead: "เวลา",
      suffix: ".", sequel: " แล้วบ้วนทิ้ง"
    }
  ])("preserves the order of the referenced cadence and clock in $locale", row => {
    const clockText = `${row.clockLead} ${row.clock}${row.suffix}`;
    for (const trailingCadence of [false, true]) {
      const timing = trailingCadence ? `${clockText} ${row.cadence}` : `${row.cadence} ${clockText}`;
      const source = `${row.procedure} ${row.link} ${row.reference} ${timing}${row.sequel}`;
      const parsed = parsePublicSig(source, { locale: row.locale });
      expect(parsed.meta.leftoverText).toBeUndefined();
      const span = (text: string) => {
        const start = source.lastIndexOf(text);
        return { start, end: start + text.length };
      };
      const cadence = expect.objectContaining({ role: AdviceArgumentRole.Time, text: row.cadence, span: span(row.cadence) });
      const clock = expect.objectContaining({
        role: AdviceArgumentRole.Time, text: row.clock, normalized: "19:00:00",
        relation: AdviceRelation.On, span: span(row.clock)
      });
      const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const [member] = members;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: row.amount, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        const graph = member.syntax?.instructionGraph;
        expect(graph?.actions.map(action => action.predicate.lemma)).toEqual([row.action, row.verb, "spit"]);
        expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
        }));
        expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Amount, quantity: row.referenceAmount
        }));
        expect(graph?.actions[1].args.filter(arg => arg.role === AdviceArgumentRole.Time))
          .toEqual(trailingCadence ? [clock, cadence] : [cadence, clock]);
        expect(graph?.relations).toEqual([
          expect.objectContaining({ kind: row.relation, fromActionIndex: 0, toActionIndex: 1 }),
          expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 2 })
        ]);
        const preview = formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" }).toLowerCase();
        const referenceTiming = trailingCadence ? timing : `${row.cadence} ${row.clockLead} ${row.clock}`;
        expect(preview).toContain(`${row.reference} ${referenceTiming}`);
        expect(nextDueDoses(input, query)).toEqual(["2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: row.amount * 2, unit: "mL", quantityKind: "scheduled" });
      }
    }
  });

  it.each([
    {
      source: "Rinse mouth 15 mL for 30 seconds twice daily after inhaling 2 puffs at 7 am, 1 pm, and 7 pm, then spit out",
      locale: "en", procedure: "rinse_mouth", amount: 15, reference: "inhale", referenceAmount: { value: 2, unit: "puff" },
      times: [["7 am", "07:00:00"], ["1 pm", "13:00:00"], ["7 pm", "19:00:00"]],
      relation: AdviceRelation.After, disposal: true, preview: "at 7 am, 1 pm, and 7 pm"
    },
    {
      source: "Gargle 10 mL BID for 30 seconds before taking 1 tablet at 7 am and at 7 pm",
      locale: "en", procedure: "gargle", amount: 10, reference: "take", referenceAmount: { value: 1, unit: "tab" },
      times: [["7 am", "07:00:00"], ["7 pm", "19:00:00"]],
      relation: AdviceRelation.Before, disposal: false, preview: "at 7 am and at 7 pm"
    },
    {
      source: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที หลังสูด 2 พัฟ เวลา 07.00 น. และ 19.00 น. แล้วบ้วนทิ้ง",
      locale: "th", procedure: "swish", amount: 10, reference: "inhale", referenceAmount: { value: 2, unit: "puff" },
      times: [["07.00 น", "07:00:00"], ["19.00 น", "19:00:00"]],
      relation: AdviceRelation.After, disposal: true, preview: "เวลา 07.00 น. และ 19.00 น"
    }
  ])("keeps all authored clocks on the $locale temporal reference to $reference", row => {
    const parsed = parsePublicSig(row.source, { locale: row.locale });
    expect(parsed.meta.leftoverText).toBeUndefined();
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: row.amount, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      const actions = row.disposal ? [row.procedure, row.reference, "spit"] : [row.procedure, row.reference];
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(actions);
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
      }));
      expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: row.referenceAmount
      }));
      expect(graph?.actions[1].args.filter(arg => arg.role === AdviceArgumentRole.Time))
        .toEqual(row.times.map(([text, normalized]) => {
          const start = row.source.indexOf(text);
          return expect.objectContaining({ text, normalized, relation: AdviceRelation.On,
            span: { start, end: start + text.length } });
        }));
      const relations = [expect.objectContaining({ kind: row.relation, fromActionIndex: 0, toActionIndex: 1 })];
      if (row.disposal) relations.push(expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 2 }));
      expect(graph?.relations).toEqual(relations);
      expect(formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" }).split(row.preview)).toHaveLength(2);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: row.amount * 2, unit: "mL", quantityKind: "scheduled" });
    }
  });

  it("keeps a separately authored clock list executable after a temporal reference", () => {
    const parsed = parsePublicSig(
      "Gargle 10 mL BID for 30 seconds after inhaling 2 puffs at 7 am and 7 pm; then take 1 tablet at 6 am and 6 pm",
      { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const gargle = stages[0].administrations[0];
      expect(gargle.schedule?.recurrence?.clocks).toBeUndefined();
      expect(gargle.syntax?.instructionGraph?.actions[1].args.filter(arg => arg.role === AdviceArgumentRole.Time)
        .map(arg => arg.normalized)).toEqual(["07:00:00", "19:00:00"]);
      expect(stages[1].administrations[0]).toMatchObject({
        amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { clocks: ["06:00:00", "18:00:00"] } }
      });
    }
  });

  it("keeps a separately authored cadence and clock beyond the timed reference", () => {
    const parsed = parsePublicSig(
      "Rinse mouth 15 mL twice daily for 30 seconds after inhaling 2 puffs daily at 7 pm; then take 1 tablet daily at 8 pm",
      { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages[0].administrations[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(stages[0].administrations[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(stages[1].administrations[0]).toMatchObject({
        amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d", clocks: ["20:00:00"] } }
      });
    }
  });

  it("keeps the exact clock of an independent phase after the quantified reference", () => {
    const parsed = parsePublicSig(
      "Rinse mouth 15 mL twice daily for 30 seconds after inhaling 2 puffs at 7 pm; then take 1 tablet at 8 pm",
      { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const rinse = stages[0].administrations[0];
      expect(rinse.schedule?.recurrence?.clocks).toBeUndefined();
      expect(rinse.syntax?.instructionGraph?.actions[1].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, normalized: "19:00:00"
      }));
      expect(stages[1].administrations[0]).toMatchObject({
        amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { clocks: ["20:00:00"] } }
      });
    }
  });

  it("keeps the cadence on the quantified event that follows the reference link", () => {
    const source = "Rinse mouth 15 mL for 30 seconds after inhaling 2 puffs BID";
    const parsed = parsePublicSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "puff" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.syntax?.instructionGraph?.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 15, unit: "mL" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" } })
      ]));
    }
  });

  it.each([
    {
      locale: "en", procedure: "Gargle 10 mL BID for 30 seconds", lemma: "gargle", amount: 10,
      duration: "for 30 seconds", link: "after", kind: AdviceRelation.After,
      reference: "inhaling 2 puffs BID", verb: "inhale", quantity: { value: 2, unit: "puff" }, timing: "BID",
      connector: " and then ", sequel: "spit", sequelLemma: "spit", renderedProcedure: "gargle 10 ml", renderedSequel: "spit out"
    },
    {
      locale: "en", procedure: "Gargle 10 mL for 30 seconds BID", lemma: "gargle", amount: 10,
      duration: "for 30 seconds", link: "after", kind: AdviceRelation.After,
      reference: "taking 1 tablet every 8 hours", verb: "take", quantity: { value: 1, unit: "tab" }, timing: "every 8 hours",
      connector: ", then ", sequel: "spit out", sequelLemma: "spit", renderedProcedure: "gargle 10 ml", renderedSequel: "spit out"
    },
    {
      locale: "en", procedure: "Rinse mouth 15 mL for 30 seconds twice daily", lemma: "rinse_mouth", amount: 15,
      duration: "for 30 seconds", link: "before", kind: AdviceRelation.Before,
      reference: "inhaling 2 puffs", verb: "inhale", quantity: { value: 2, unit: "puff" },
      connector: ", then ", sequel: "spit", sequelLemma: "spit", renderedProcedure: "rinse mouth 15 ml", renderedSequel: "spit out"
    },
    {
      locale: "th", procedure: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที", lemma: "swish", amount: 10,
      duration: "นาน 30 วินาที", link: "หลัง", kind: AdviceRelation.After,
      reference: "สูด 2 พัฟ วันละ 3 ครั้ง", verb: "inhale", quantity: { value: 2, unit: "puff" }, timing: "วันละ 3 ครั้ง",
      connector: " แล้ว", sequel: "บ้วนทิ้ง", sequelLemma: "spit", renderedProcedure: "กลั้วปาก 10 มิลลิลิตร", renderedSequel: "บ้วนทิ้ง"
    },
    {
      locale: "en", procedure: "Gargle 10 mL BID for 30 seconds", lemma: "gargle", amount: 10,
      duration: "for 30 seconds", link: "after", kind: AdviceRelation.After,
      reference: "inhaling 2 puffs BID", verb: "inhale", quantity: { value: 2, unit: "puff" }, timing: "BID",
      connector: ", then ", sequel: "call your doctor", sequelLemma: "call", condition: "if pain persists",
      renderedProcedure: "gargle 10 ml", renderedSequel: "call your doctor"
    },
    {
      locale: "en", procedure: "Rinse mouth 15 mL for 30 seconds twice daily", lemma: "rinse_mouth", amount: 15,
      duration: "for 30 seconds", link: "after", kind: AdviceRelation.After,
      reference: "taking 1 tablet every 8 hours", verb: "take", quantity: { value: 1, unit: "tab" }, timing: "every 8 hours",
      connector: ", then ", sequel: "seek medical advice", sequelLemma: "consult",
      renderedProcedure: "rinse mouth 15 ml", renderedSequel: "consult a doctor"
    },
    {
      locale: "th", procedure: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที", lemma: "swish", amount: 10,
      duration: "นาน 30 วินาที", link: "หลัง", kind: AdviceRelation.After,
      reference: "สูด 2 พัฟ วันละ 3 ครั้ง", verb: "inhale", quantity: { value: 2, unit: "puff" }, timing: "วันละ 3 ครั้ง",
      connector: " แล้ว", sequel: "ปรึกษาแพทย์", sequelLemma: "consult",
      renderedProcedure: "กลั้วปาก 10 มิลลิลิตร", renderedSequel: "ปรึกษาแพทย์"
    }
  ])("sequences $sequel after the measured procedure through $reference", row => {
    const source = `${row.procedure} ${row.link} ${row.reference}${row.connector}${row.sequel}`;
    const inputText = row.condition ? `${source} ${row.condition}` : source;
    const parsed = parsePublicSig(inputText, { locale: row.locale });
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: row.amount, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual([row.lemma, row.verb, row.sequelLemma]);
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, text: row.duration, quantity: { value: 30, unit: "s" }
      }));
      expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: row.quantity
      }));
      expect(graph?.actions[1].args.filter(arg => arg.role === AdviceArgumentRole.Time))
        .toMatchObject(row.timing ? [{ text: row.timing }] : []);
      // A provider can select the complete "and then" marker or its "then"
      // head. Either must bind the same endpoints and its exact source span.
      const selected = graph?.relations?.find(edge => edge.kind === AdviceRelation.Then)?.text;
      const marker = row.connector === " and then " && selected === "then" ? "then" : row.connector.trim();
      const connectorStart = source.indexOf(marker, source.indexOf(row.reference) + row.reference.length);
      const expectedRelations = [
        expect.objectContaining({ kind: row.kind, fromActionIndex: 0, toActionIndex: 1, text: row.link }),
        expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 2,
          text: marker, span: { start: connectorStart, end: connectorStart + marker.length } })
      ];
      if (row.condition) {
        expectedRelations.push(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: 2, text: row.condition
        }));
        expect(graph?.relations?.find(relation => relation.kind === AdviceRelation.If)?.fromActionIndex).toBeUndefined();
        expect(member.asNeeded).toBeFalsy();
        expect(member.predicate).toBeUndefined();
      }
      expect(graph?.relations).toHaveLength(expectedRelations.length);
      expect(graph?.relations).toEqual(expect.arrayContaining(expectedRelations));
      const sequence = graph?.relations?.find(relation => relation.kind === AdviceRelation.Then);
      expect(source.slice(sequence!.span!.start, sequence!.span!.end)).toBe(sequence!.text);
      const preview = formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" }).toLowerCase();
      expect(preview).toContain(row.renderedProcedure);
      expect(preview.split(row.renderedSequel)).toHaveLength(2);
      expect(preview.indexOf(row.renderedProcedure)).toBeLessThan(preview.indexOf(row.renderedSequel));
      if (row.timing) expect(preview).toContain(row.timing.toLowerCase());
      if (row.condition) expect(preview).toContain(row.condition);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: row.amount * 2, unit: "mL", quantityKind: "scheduled" });
    }
  });

  it("does not turn a measured reference into an independent prescription in its normalized labels", () => {
    const parsed = parsePublicSig("Gargle 10 mL BID for 30 seconds after inhaling 2 puffs BID and then spit");
    const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
      timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day };
    for (const locale of ["en", "th"]) {
      const label = formatSig(parsed.fhirNext, "long", { locale, realizationMode: "normalized" });
      const cold = parsePublicSig(label, { locale });
      const course = cold.meta.canonical.course!;
      expect(calculateTotalUnits({ dosage: course, ...query })).toMatchObject({ totalUnits: 40, unit: "mL" });
      const graph = course.stages.flatMap(stage => stage.administrations)
        .find(member => member.amounts?.some(amount => amount.quantity?.unit === "mL"))?.syntax?.instructionGraph;
      const link = graph?.relations?.find(relation => relation.kind === AdviceRelation.After);
      expect(graph?.actions[link!.toActionIndex]?.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
        .toMatchObject({ value: 2, unit: "puff" });
      expect(graph?.relations?.some(relation => relation.kind === AdviceRelation.Then &&
        graph.actions[relation.toActionIndex]?.predicate.lemma === "spit")).toBe(true);
    }
  });

  it.each(["", " after inhaling 2 puffs BID"])("keeps a separately sequenced regimen phase with reference %j", reference => {
    const parsed = parsePublicSig(`Gargle 10 mL BID for 30 seconds${reference}, then take 1 tablet every 8 hours`,
      { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const [gargle, tablet] = stages.map(stage => stage.administrations[0]);
      expect(gargle.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(gargle.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(tablet.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(tablet.schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
    }
  });

  it.each([
    { locale: "en", prefix: "Swish 10 mL BID for 30 seconds", indication: "if sore throat",
      separator: " ", action: "swish", duration: "for 30 seconds", sequence: "then", disposal: "spit",
      count: "twice daily", reason: "sore throat", preview: "then spit out" },
    { locale: "en", prefix: "Swish 10 mL B.I.D. for 30 seconds", indication: "if sore throat",
      separator: ", ", action: "swish", duration: "for 30 seconds", sequence: "then", disposal: "spit",
      count: "twice daily", reason: "sore throat", preview: "then spit out" },
    { locale: "en", prefix: "Gargle 10 mL twice daily for 30 seconds", indication: "as needed for sore throat",
      separator: " ", action: "gargle", duration: "for 30 seconds", sequence: "then", disposal: "spit",
      count: "twice daily", reason: "sore throat", preview: "then spit out" },
    { locale: "th", prefix: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที", indication: "เมื่อเจ็บคอ",
      separator: " ", action: "swish", duration: "นาน 30 วินาที", sequence: "แล้ว", disposal: "บ้วนทิ้ง",
      count: "วันละ 2 ครั้ง", reason: "เจ็บคอ", preview: "จากนั้นบ้วนทิ้ง" },
    { locale: "th", prefix: "กลั้วปาก 10 มล. วันละ 2 ครั้ง นาน 30 วินาที", indication: "เมื่อเจ็บคอ",
      separator: ", ", action: "swish", duration: "นาน 30 วินาที", sequence: "แล้ว", disposal: "บ้วนทิ้ง",
      count: "วันละ 2 ครั้ง", reason: "เจ็บคอ", preview: "จากนั้นบ้วนทิ้ง" },
    { locale: "en", prefix: "Gargle 10 mL BID for 30 seconds after inhaling 2 puffs BID", indication: "if sore throat",
      separator: " ", action: "gargle", duration: "for 30 seconds", sequence: "then", disposal: "spit",
      count: "twice daily", reason: "sore throat", preview: "then spit out",
      reference: { lemma: "inhale", quantity: { value: 2, unit: "puff" }, timing: "BID", relation: AdviceRelation.After } },
    { locale: "en", prefix: "Rinse mouth 15 mL for 30 seconds twice daily after taking 1 tablet every 8 hours",
      indication: "as needed for sore throat", separator: ", ", action: "rinse_mouth", amount: 15,
      duration: "for 30 seconds", sequence: "then", disposal: "spit out",
      count: "twice daily", reason: "sore throat", preview: "then spit out",
      reference: { lemma: "take", quantity: { value: 1, unit: "tab" }, timing: "every 8 hours", relation: AdviceRelation.After } },
    { locale: "th", prefix: "กลั้วปาก 10 มล. นาน 30 วินาที วันละ 2 ครั้ง หลังสูด 2 พัฟ วันละ 3 ครั้ง",
      indication: "เมื่อเจ็บคอ", separator: " ", action: "swish", duration: "นาน 30 วินาที", sequence: "แล้ว", disposal: "บ้วนทิ้ง",
      count: "วันละ 2 ครั้ง", reason: "เจ็บคอ", preview: "จากนั้นบ้วนทิ้ง",
      reference: { lemma: "inhale", quantity: { value: 2, unit: "puff" }, timing: "วันละ 3 ครั้ง", relation: AdviceRelation.After } }
  ])("keeps the indication and disposal for $prefix with separator $separator", row => {
    const source = `${row.prefix} ${row.indication}${row.separator}${row.sequence} ${row.disposal}`;
    const parsed = parsePublicSig(source, { locale: row.locale });
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const [clause] = parsed.meta.canonical.clauses;
    const indicationStart = source.indexOf(row.indication);
    const indicationEnd = indicationStart + row.indication.length;
    const durationStart = source.indexOf(row.duration);
    expect(clause.evidence).toContainEqual(expect.objectContaining({ lexicalCategory: "prn",
      spans: [{ start: indicationStart, end: indicationEnd, text: row.indication }] }));
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      const amount = row.amount ?? 10;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(member.asNeeded).toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(member.syntax?.prn?.reason?.text).toBe(row.reason);
      const graph = member.syntax?.instructionGraph;
      const expectedActions = row.reference ? [row.action, row.reference.lemma, "spit"] : [row.action, "spit"];
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(expectedActions);
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" },
        span: { start: durationStart, end: durationStart + row.duration.length }
      }));
      const relations = [];
      if (row.reference) {
        expect(graph?.actions[1].args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: row.reference.quantity }),
          expect.objectContaining({ role: AdviceArgumentRole.Time, text: row.reference.timing })
        ]));
        relations.push(expect.objectContaining({ kind: row.reference.relation, fromActionIndex: 0, toActionIndex: 1 }));
      }
      relations.push(expect.objectContaining({
        kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: expectedActions.length - 1,
        text: expect.stringContaining(row.sequence)
      }));
      expect(graph?.relations).toEqual(relations);
      // The selected connector may own its lexical token or the surrounding
      // separator; either keeps the complete authored connector at its source.
      const connector = graph!.relations![relations.length - 1];
      const sequenceStart = source.indexOf(row.sequence, indicationEnd);
      expect(connector.span).toBeDefined();
      const connectorSpan = connector.span!;
      expect(connectorSpan.start).toBeGreaterThanOrEqual(indicationEnd);
      expect(connectorSpan.start).toBeLessThanOrEqual(sequenceStart);
      expect(connectorSpan.end).toBeGreaterThanOrEqual(sequenceStart + row.sequence.length);
      expect(connectorSpan.end).toBeLessThanOrEqual(source.lastIndexOf(row.disposal));
      expect(connector.text).toBe(source.slice(connectorSpan.start, connectorSpan.end).trim());
      const wording = formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" });
      for (const phrase of [row.duration, row.count, row.reason, row.preview]) expect(wording.split(phrase)).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: amount * 2, unit: "mL", quantityKind: "maximum" });
    }
  });

  it("keeps the preceding medication PRN outside a following withholding scope", () => {
    const source = "1 tab po PC PRN constipation, take with plenty of water, do not take when having fever";
    const parsed = parsePublicSig(source);
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!,
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const [member] = course.stages[0].administrations;
      expect(course.instruction).toBe(source);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toEqual([EventTiming["After Meal"]]);
      expect(member.asNeeded).toBe(true);
      expect(member.syntax?.prn?.reason?.coding).toMatchObject({ code: "14760008" });
      expect(member.predicate).toMatchObject({ kind: "not",
        condition: { kind: "state", finding: { code: "386661006" } } });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("as needed for constipation");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ใช้เมื่อท้องผูก");
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2026-12-01T08:30:00+00:00", "2026-12-01T13:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps the selected PRN out of generated temporal-reference patient text", () => {
    const source = "Rinse mouth 15 mL for 30 seconds twice daily after taking 1 tablet every 8 hours as needed for sore throat, then spit out";
    const parsed = parsePublicSig(source, { locale: "en" });
    const prnStart = source.indexOf("as needed");
    expect(parsed.meta.canonical.clauses[0].prn?.evidence).toContainEqual(expect.objectContaining({
      lexicalCategory: "prn",
      spans: [{ start: prnStart, end: source.indexOf(", then"), text: "as needed for sore throat" }]
    }));
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!,
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.asNeeded).toBe(true);
      expect(member.predicate).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.sourceText).toBe(source);
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth", "take", "spit"]);
      expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
      }));
      expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" }
      }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split("as needed for sore throat")).toHaveLength(2);
      expect(th.split("ใช้เมื่อเจ็บคอ")).toHaveLength(2);
      expect(th).not.toContain("as needed for sore throat");
      expect(en.split("spit out")).toHaveLength(2);
      expect(th.split("บ้วนทิ้ง")).toHaveLength(2);
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 30, unit: "mL", quantityKind: "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps an independent symptomatic instruction and a symptom's own progression", () => {
    const advice = parsePublicSig("Swish 10 mL BID for 30 seconds; if sore throat then call your doctor");
    const symptom = parsePublicSig("Take 1 tablet if pain improves then returns");
    for (const input of [advice.meta.canonical.course!, structuredClone(advice.fhir), structuredClone(advice.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.asNeeded).toBeFalsy();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["swish", "call"]);
      expect(graph?.relations).toMatchObject([{
        kind: AdviceRelation.If, toActionIndex: 1, text: "if sore throat then",
        condition: { text: "sore throat", coding: { code: "267102003" } }
      }]);
      expect(formatSig(input, "long", { realizationMode: "normalized" }))
        .toBe("Swish 10 mL for 30 seconds twice daily. If sore throat, call your doctor.");
    }
    expect(symptom.meta.canonical.clauses[0].prn?.reason?.text).toBe("pain improves then returns");
  });

  it.each([
    { condition: "if sore throat", sequel: "call your doctor", lemma: "call" },
    { condition: "if temperature is over 38 C", sequel: "spit", lemma: "spit" }
  ])("keeps $condition on the selected advice after a measured reference", row => {
    const parsed = parsePublicSig(`Gargle 10 mL BID for 30 seconds after inhaling 2 puffs BID ${row.condition} then ${row.sequel}`,
      { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.asNeeded).toBeFalsy();
      expect(member.predicate).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["gargle", "inhale", row.lemma]);
      expect(graph?.relations).toEqual([
        expect.objectContaining({ kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 }),
        expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: 2, text: expect.stringContaining(row.condition) })
      ]);
    }
  });

  it.each([
    {
      source: "Gargle 10 mL BID for 30 seconds before 9 am then spit",
      locale: "en", action: "gargle", amount: 10, clock: "09:00:00", authoredClock: "9 am",
      relation: AdviceRelation.Before, wording: "before 09:00:00", disposal: "spit out"
    },
    {
      source: "Rinse mouth 15 mL for 30 seconds twice daily after 8 pm, then spit out",
      locale: "en", action: "rinse_mouth", amount: 15, clock: "20:00:00", authoredClock: "8 pm",
      relation: AdviceRelation.After, wording: "after 20:00:00", disposal: "spit out"
    },
    {
      source: "กลั้วปาก 10 มล. นาน 30 วินาที วันละ 2 ครั้ง หลัง 20.00 น. แล้วบ้วนทิ้ง",
      locale: "th", action: "swish", amount: 10, clock: "20:00:00", authoredClock: "20.00 น",
      relation: AdviceRelation.After, wording: "หลัง20:00:00", disposal: "บ้วนทิ้ง"
    }
  ])("keeps a $relation clock local to $action and its independent daily cadence", row => {
    const parsed = parsePublicSig(row.source, { locale: row.locale });
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0]?.leftovers).toEqual([]);
    const clockStart = row.source.indexOf(row.authoredClock);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: row.amount, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.schedule?.recurrence?.clockWindow).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual([row.action, "spit"]);
      expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, relation: row.relation, normalized: row.clock,
          span: { start: clockStart, end: clockStart + row.authoredClock.length } })
      ]));
      expect(graph?.relations).toEqual([
        expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1 })
      ]);
      const preview = formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" });
      expect(preview.split(row.wording)).toHaveLength(2);
      expect(preview.split(row.disposal)).toHaveLength(2);
    }
  });

  it("keeps an independently authored exact clock executable", () => {
    const exactProcedure = parsePublicSig("Gargle 10 mL for 30 seconds at 9 am", { locale: "en" });
    const separatePhase = parsePublicSig(
      "Gargle 10 mL twice daily for 30 seconds before 9 am; then take 1 tablet at 8 pm", { locale: "en" });
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 1 };
    expect(nextDueDoses(exactProcedure.fhir, query)).toEqual(["2026-12-01T09:00:00+00:00"]);
    for (const input of [separatePhase.meta.canonical.course!,
      structuredClone(separatePhase.fhir), structuredClone(separatePhase.fhirNext)]) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages[0].administrations[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(stages[1].administrations[0]).toMatchObject({
        amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { clocks: ["20:00:00"] } }
      });
    }
  });

  it("distinguishes action coordination from coordination inside the indication", () => {
    const action = parsePublicSig("Swish 10 mL BID for 30 seconds as needed for mouth pain and spit");
    const symptoms = parsePublicSig("Swish 10 mL BID for 30 seconds if sore throat or mouth pain then spit");
    const [actionClause] = action.meta.canonical.clauses;
    const [symptomClause] = symptoms.meta.canonical.clauses;
    expect(actionClause.prn?.reason?.text).toBe("mouth pain");
    expect(actionClause.instructionGraph?.actions.map(frame => frame.predicate.lemma)).toEqual(["swish", "spit"]);
    expect(actionClause.instructionGraph?.relations).toBeUndefined();
    expect(symptomClause.prn?.reasons?.map(reason => reason.text)).toEqual(["sore throat", "mouth pain"]);
    expect(symptomClause.instructionGraph?.relations).toEqual([expect.objectContaining({
      kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1, text: "then"
    })]);
    for (const parsed of [action, symptoms]) {
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.asNeeded).toBe(true);
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        const wording = formatSig(input, "long", { realizationMode: "normalized" });
        expect(wording).toContain("mouth pain");
        expect(wording.split("spit out")).toHaveLength(2);
      }
    }
  });
});

describe("measured procedure sequel ownership", () => {
  it.each(["eat", "do not eat"])("keeps Then on the gargle before %s", sequel => {
    const source = "Gargle 10 mL BID for 30 seconds after taking 1 tablet, then " + sequel + " for 30 minutes";
    const parsed = parsePublicSig(source, { locale: "en" }), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical!.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const graph = members[0].syntax!.instructionGraph!;
      const gargle = graph.actions.findIndex(action => action.predicate.lemma === "gargle");
      const take = graph.actions.findIndex(action => action.predicate.lemma === "take");
      const eat = graph.actions.findIndex(action => action.predicate.lemma === "eat-food");
      expect(gargle).toBeGreaterThanOrEqual(0); expect(take).toBeGreaterThanOrEqual(0); expect(eat).toBeGreaterThanOrEqual(0);
      expect(graph.actions[eat].polarity).toBe(sequel === "eat" ? undefined : AdvicePolarity.Negate);
      expect(graph.actions[take].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" }
      }));
      expect(graph.actions[gargle].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" } })
      ]));
      expect(graph.actions[eat].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "min" }
      }));
      expect(graph.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: AdviceRelation.After, fromActionIndex: gargle, toActionIndex: take }),
        expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: gargle, toActionIndex: eat })
      ]));
      expect(graph.relations).not.toContainEqual(expect.objectContaining({
        kind: AdviceRelation.Then, fromActionIndex: take, toActionIndex: eat
      }));
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.toLowerCase()).toContain(locale === "en" ? "gargle 10 ml" : "กลั้วคอ 10");
        const cold = parsePublicSig(text, { locale }).meta.canonical.course!;
        const recipients = cold.stages.flatMap(stage => stage.administrations);
        expect(recipients.flatMap(member => member.amounts?.map(amount => amount.quantity) ?? []))
          .toEqual([expect.objectContaining({ value: 10, unit: "mL" })]);
        const rebound = recipients.find(member => member.amounts?.length)?.syntax?.instructionGraph;
        expect(rebound?.actions.find(action => action.predicate.lemma === "eat-food")?.polarity)
          .toBe(sequel === "eat" ? undefined : AdvicePolarity.Negate);
        const referenced = rebound?.relations?.find(link => link.kind === AdviceRelation.After)?.toActionIndex;
        expect(referenced === undefined ? undefined : rebound?.actions[referenced]?.predicate.lemma).toBe("take");
        expect(text).toContain(locale === "en" ? "30 minutes" : "30 นาที");
        if (sequel !== "eat") expect(text).toContain(locale === "en" ? "do not eat" : "ห้ามรับประทานอาหาร");
      }
      const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "scheduled" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("measured rinse with elapsed duration and an independent conditional call", () => {
  it("keeps the rinse amount and elapsed seconds in separate clinical roles", () => {
    const source = "Rinse 10 mL twice daily for 30 seconds when pain starts, please call your doctor";
    const parsed = parsePublicSig(source);
    const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    const inputs = [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
    const query = {
      from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
      frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
    };
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of inputs) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(member.route).toBeUndefined();
      expect(member.site).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.sourceText).toBe(source);
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["rinse", "call"]);
      const rinse = graph!.actions[0];
      expect(rinse.args.filter(arg => arg.role === AdviceArgumentRole.Amount)).toEqual([
        expect.objectContaining({ quantity: { value: 10, unit: "mL" }, text: "10 mL" })
      ]);
      expect(rinse.args.filter(arg => arg.role === AdviceArgumentRole.Duration)).toEqual([
        expect.objectContaining({ quantity: { value: 30, unit: "s" }, text: "for 30 seconds",
          relation: AdviceRelation.For, span: { start: 24, end: 38 } })
      ]);
      expect(rinse.args.some(arg => arg.role === AdviceArgumentRole.Site)).toBe(false);
      expect(graph?.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: AdviceRelation.When, toActionIndex: 1,
          condition: expect.objectContaining({ text: "pain starts", span: { start: 44, end: 55 } }) })
      ]));
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english.split("10 mL")).toHaveLength(2);
      expect(english.split("30 seconds")).toHaveLength(2);
      expect(english).toContain("call your doctor");
      expect(thai).toContain("10 มิลลิลิตร");
      expect(thai).toContain("30 วินาที");
      expect(thai).toContain("โทรติดต่อแพทย์ของคุณ");
      expect(nextDueDoses(input, query)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1,
        durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 20, unit: "mL" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
