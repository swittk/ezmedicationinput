import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, formatSig,
  parseSig as parsePublicSig, importCanonicalCourse, nextDueDoses, calculateTotalUnits } from "../src/index";
import { canonicalToFhir } from "../src/fhir";
import { getProceduralActionProgram } from "../src/hpsg/procedural-context";
import { parseInstructionActionProgram } from "../src/instruction-action-parser";
import { parseClauseState } from "../src/parser";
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
    expect(value?.instructionGraph?.relations?.[0]).toMatchObject({
      kind: AdviceRelation.Then,
      fromActionIndex: 0,
      toActionIndex: 1
    });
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
      "Apply the medication once daily at bedtime to the scalp; then shampoo thoroughly; leave on for 15 minutes; then wash off."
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
        expect.objectContaining({ text: "do not touch dropper tip to eye" })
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
    expect(inherited?.evidence?.some(evidence =>
      evidence.rule === "hpsg.cx.regimen.trailing-shared-negative-instruction" &&
      evidence.spans.some(span => span.start === tailStart && span.text === input.slice(tailStart))
    )).toBe(true);
    expect(local?.evidence?.some(evidence =>
      evidence.rule === "hpsg.cx.regimen.trailing-shared-negative-instruction"
    )).toBe(false);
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
    expect(plan.metrics).toMatchObject({ actionScans: 1, clauseProbes: 0 });
    const state = takeBoundaryParsedState(plan, 0, source.length, source)!;
    const program = getProceduralActionProgram({ state, options });
    const [frame] = program.frames;
    expect(frame.sourceText).toBe("Gargle 10 mL BID for 30 seconds");
    const start = source.indexOf("BID");
    expect(program.interleavedCadences?.get(frame)).toEqual({ start, end: start + 3 });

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
    const raw = parseInstructionActionProgram(source, 0, options);
    const state = parseClauseState(source, options, undefined, raw);
    const scoped = getProceduralActionProgram({ state, options });
    const span = { start: 0, end: source.length, text: source };
    expect(scoped.opaqueSpans).toEqual([span]);
    expect(scoped.frontedConditionSpans).toEqual([span]);
    expect(raw.opaqueSpans).toEqual([{ start: lead.length, end: source.length, text: consequent }]);
  });

  it.each([undefined, { locale: "" }])("takes full-source Thai tokens with locale options %o", options => {
    const source = "หยอดตาขวาครั้งละ 1 หยด ทุก 6 ชั่วโมง";
    const plan = createBoundaryPlan(source, options);
    expect(plan.metrics.clauseProbes).toBe(0);
    const rewritten = source.replace("6", "8");
    expect(takeBoundaryParsedState(plan, 0, source.length, rewritten)).toBeUndefined();

    const state = takeBoundaryParsedState(plan, 0, source.length, source);
    expect(state?.primaryClause).toMatchObject({
      dose: { value: 1, unit: "drop" },
      route: { code: "54485002" },
      schedule: { period: 6, periodUnit: "h" }
    });
  });

});
