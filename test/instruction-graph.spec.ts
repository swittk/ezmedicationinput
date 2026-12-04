import { parseInstructionActionProgram } from "../src/instruction-action-parser";
import { resolveBodySitePhrase } from "../src/body-site-grammar";
import { primaryActionCoveredByCanonicalClause } from "../src/instruction-graph-ownership";
import { isNegatedEventListSeparator } from "../src/event-timing-expression";
import { lexInput } from "../src/lexer/lex";
import { buildAdditionalInstructionFramesFromCoding, matchComposedAdviceCodings, parseAdditionalInstructions } from "../src/advice";
import { BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL } from "../src/body-site-target";
import { deserializeCanonicalContext, parserStateFromFhir, TIMING_ADMINISTRATION_DURATION_EXTENSION_URL, TIMING_EVENT_WINDOW_EXTENSION_URL, TIMING_CLOCK_WINDOW_EXTENSION_URL } from "../src/fhir";
import { courseFromR6 } from "../src/adapters/canonical-course";
import { AdviceArgumentRole, AdviceForce, AdviceModality, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit, type AdviceFrame, type AdviceArgument, type CanonicalSigClause, type CanonicalInstructionRelation, type CanonicalInstructionGraph, type CanonicalAdditionalInstructionExpr, type FhirExtension, type MedicationCondition, type FhirDosage, type FhirR6DosageInstruction, type ParseOptions } from "../src/types";
import { describe, expect, it } from "vitest";
import { getMedicationLexerLocalePack, registerMedicationLexerLocalePack } from "../src/lexer/locale";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter, getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/index";
import { buildActionExtension, buildInstructionGraphExtension, parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import adviceRulesSource from "../src/advice-rules.json";
import adviceTerminology from "../src/advice-terminology.json";
import { setDosageCondition, withDosageEditProvenance, getDosageSourceOwnership, DOSAGE_RENDERED_INSTRUCTION_R5_URL } from "../src/dosage-course";
import { buildInstructionGraph, refreshInstructionGraphDerivedState, instructionGraphAdministrationTechnique, realizeInstructionAction, instructionGraphRichPrimaryAction,
  instructionGraphRoundTripPrimaryAction, instructionGraphSourceConflictsWithDose, realizeRichPrimaryWithCanonicalDose
} from "../src/instruction-graph";
import { formatCanonicalClause } from "../src/format";
import { formatCanonicalCourse } from "../src/canonical/format-course";
import { getQuantityComparator } from "../src/fhir-quantity-operator";
import { resolveSigLocalization } from "../src/i18n";
import { buildMedicationInstructionActionCodeSystem, buildMedicationInstructionConceptCodeSystem, formatSig, fromFhirDosage, getMedicationInstructionAction, getMedicationInstructionConcept, listMedicationInstructionActions, listMedicationInstructionConcepts, resolveMedicationInstructionAction as resolvePublicAction, resolveMedicationInstructionSequenceAction, resolveMedicationInstructionConcept as resolvePublicConcept, parseInstructionActions, realizeInstructionGraph, getDosageCondition, toDosageDetails, toFhirR5Dosages } from "../src/index";
import { medicationInstructionActionCodings, resolveMedicationInstructionAction, resolveMedicationInstructionActionForMethod, resolveMedicationInstructionActionByMethod } from "../src/instruction-action-terminology";
import { medicationInstructionConceptCodings, getMedicationInstructionConcept as getInternalInstructionConcept } from "../src/instruction-concept-terminology";
import { parseSig, parseSigAsync } from "./helpers/r5-parser";
import { parseSig as parsePublicSig, nextDueDoses, calculateTotalUnits, importCanonicalCourse, projectCanonicalCourse, TIMING_OFFSET_MIN_EXTENSION_URL, TIMING_OFFSET_MAX_EXTENSION_URL } from "../src/index";

describe("procedural instruction graph", () => {
  it.each([
    ["If you experience blurred or double vision, stop use and consult a doctor", ["stop", "consult"]],
    ["If you experience double vision, stop using the medicine and consult a doctor", ["stop", "consult"]],
    ["Double vision", []]
  ])("never interprets a recognized diplopia noun phrase as a doubled-dose action: %s", (source, expected) => {
    const actions = parseInstructionActions(source);
    expect(actions.map(action => action.predicate.lemma)).toEqual(expected);
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses.flatMap(clause =>
      clause.instructionGraph?.actions.map(action => action.predicate.lemma) ?? []
    )).not.toContain("double");
    if (expected.length) {
      expect(parsed.longText.toLowerCase()).toContain("double vision");
      expect(parsed.longText.toLowerCase()).toContain("stop");
      expect(parsed.longText.toLowerCase()).toContain("consult");
    }
  });

  it.each([
    ["Double the dose", "affirm"],
    ["Double the number of drops", "affirm"],
    ["Do not double the dose", "negate"],
    ["Do not double your next dose", "negate"]
  ])("keeps deliberate positive and negative dose-doubling directives: %s", (source, polarity) => {
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe("double");
    expect(actions[0].polarity ?? "affirm").toBe(polarity);
    expect(actions[0].sourceText).toMatch(/double/iu);
    const extension = buildInstructionGraphExtension({ sourceText: source, actions })!;
    expect(parseInstructionGraphExtension([extension])?.actions[0].predicate.lemma).toBe("double");
  });

  it("retains the typed amount in a negated administration instruction", () => {
    const source = "Do not chew 1 tablet";
    const action = parseInstructionActions(source)[0];
    expect(action.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" }
    }));
    expect(realizeInstructionAction(action, "en")).toBe("Do not chew 1 tablet");
    expect(realizeInstructionAction(action, "th")).toBe("ห้ามเคี้ยว 1 เม็ด");
    const input = "Swallow 1 tablet whole; do not chew 1 tablet";
    const parsed = parsePublicSig(input);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(formatSig(parsed.fhir, "long", { locale: "th" })).toContain("ห้ามเคี้ยว 1 เม็ด");
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it.each(["Chew gum", "Do not chew tablets"])("does not invent an amount for %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses.length).toBeGreaterThan(0);
    expect(parsed.fhir.length).toBeGreaterThan(0);
    if (source === "Do not chew tablets") {
      const chew = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
        .find(action => action.predicate.lemma === "chew");
      expect(chew).toMatchObject({ polarity: AdvicePolarity.Negate,
        args: expect.arrayContaining([expect.objectContaining({ text: "tablets" })]) });
    }
    expect(parsed.meta.canonical.clauses.every(clause => clause.dose === undefined)).toBe(true);
    expect(parsed.fhir.every(row => !row.doseAndRate?.length)).toBe(true);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([
    ["Do not rub eyes", "Do not rub the eye"],
    ["Do not dab skin", "Do not dab the skin"],
    ["Do not massage scalp", "Do not massage the scalp"],
    ["Do not lather scalp", "Do not lather the scalp"],
    ["Do not apply skin", "Do not apply to the skin"],
    ["Do not reapply skin", "Do not reapply to the skin"]
  ])("realizes reconstructed site prohibitions with the verb's actual attachment: %s", (source, expected) => {
    const action = parseInstructionActions(source)[0]!;
    expect(action.polarity).toBe("negate");
    expect(action.relation).toBeUndefined();
    expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site }));
    // Unlike graph realization with an unchanged English source, generating
    // one action from structured data calls the locale adapter directly.
    expect(realizeInstructionAction(action, "en")).toBe(expected);
    const extension = buildInstructionGraphExtension({ sourceText: source, actions: [action] })!;
    const recovered = parseInstructionGraphExtension([extension])!.actions[0];
    expect(realizeInstructionAction(recovered, "en")).toBe(expected);
  });

  it("preserves graph action order, relation indices, and coding translations through FHIR", () => {
    const parsed = parseSig("wash hands then wait 5 minutes");
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions).toHaveLength(2);
    expect(graph?.relations?.[0]).toMatchObject({ fromActionIndex: 0, toActionIndex: 1 });
    graph!.actions[0].sequenceIndex = 9;
    graph!.actions[1].sequenceIndex = 1;
    graph!.actions[0].args[0].coding = {
      system: "https://example.test/site",
      code: "hands",
      display: "Hands",
      i18n: { th: "มือ" }
    };

    const extension = buildInstructionGraphExtension(graph)!;
    const argumentCoding = extension.extension?.find(item => item.url === "action")
      ?.extension?.find(item => item.url === "argument")
      ?.extension?.find(item => item.url === "coding")?.valueCoding;
    expect(argumentCoding?.i18n).toBeUndefined();
    expect(argumentCoding?._display?.extension).toContainEqual(
      expect.objectContaining({
        url: "http://hl7.org/fhir/StructureDefinition/translation"
      })
    );
    expect(Object.entries(argumentCoding ?? {}).every(([, value]) => value !== undefined)).toBe(true);
    const restored = parseInstructionGraphExtension([extension])!;
    expect(restored.actions.map((action) => action.predicate.lemma)).toEqual(["wash", "wait"]);
    expect(restored.relations?.[0]).toMatchObject({ fromActionIndex: 0, toActionIndex: 1 });
    expect(restored.actions[0].args[0].coding?.i18n).toEqual({ th: "มือ" });
  });

  it.each([
    "Wait five minutes between eye drops",
    "Take 1 tab each evening; do not crush",
    "Gargle 10 mL for 30 seconds then spit twice daily"
  ])("emits nested FHIR-standard Coding with no undefined or inline i18n fields: %s", source => {
    const graph = parseSig(source).meta.canonical.clauses[0]?.instructionGraph;
    const extension = buildInstructionGraphExtension(graph);
    expect(extension).toBeDefined();
    let observedCodings = 0;
    const visit = (part: NonNullable<typeof extension>): void => {
      const coding = part.valueCoding;
      if (coding) {
        observedCodings += 1;
        expect(coding.i18n).toBeUndefined();
        expect(Object.values(coding).some(value => value === undefined)).toBe(false);
      }
      for (const child of part.extension ?? []) visit(child);
    };
    visit(extension!);
    expect(observedCodings).toBeGreaterThan(0);
  });

  it("rebases primary administration spans with the rest of a later batch segment", () => {
    const input = "1 tab po daily | wash hands before instill 1 drop od";
    const parsed = parseSig(input);
    const graph = parsed.items[1]?.meta.canonical.clauses[0]?.instructionGraph;
    const start = input.indexOf("instill");
    expect(graph?.primaryAdministrationSpan).toEqual({ start, end: start + "instill".length });
    expect(graph?.actions.every((action) => action.span.start >= parsed.meta.segments[1].range.start)).toBe(true);
  });

  it("retains administration duration when rich graph realization owns the English sentence", () => {
    const parsed = parseSig("squeeze 1 cm ribbon cream onto each spot");
    const dosage = {
      ...parsed.fhir,
      timing: {
        repeat: {
          duration: 30,
          durationUnit: "min" as const
        }
      }
    };
    expect(formatSig(dosage, "long", { locale: "en" })).toContain("over 30 minutes");
  });

  it("preserves opaque text next to understood actions through FHIR", () => {
    const parsed = parseSig("shake bottle before use and sing a song");
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;

    expect(graph?.actions.map((action) => action.predicate.lemma)).toEqual(["shake"]);
    expect(graph?.opaqueSpans?.map((span) => span.text)).toEqual(["sing a song"]);
    expect(realizeInstructionGraph(graph!, "en")).toBe("Shake bottle before use; sing a song");
    expect(parsed.longText).toContain("Shake bottle before use; sing a song.");

    const restored = fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph;
    expect(restored?.opaqueSpans?.map((span) => span.text)).toEqual(["sing a song"]);
  });

  it.each([
    ["Take 1 tablet twice daily but skip morning dose on dialysis days.", "on dialysis days"],
    ["Take 1 tablet daily; hold dose on dialysis days.", "on dialysis days"],
    ["Take 1 tablet twice daily; skip the evening dose only on dialysis days.", "on dialysis days"],
    ["Use one drop twice daily; wipe excess with clean tissue after instillation.", "with clean tissue after instillation"]
  ])("keeps complete source-backed clinical qualifiers visible: %s", (source, advice) => {
    const parsed = parseSig(source);
    const rendered = parsed.longText.toLowerCase();
    expect(rendered).toContain(advice);
    expect(rendered).not.toContain("then but");
    expect(parsed.meta.canonical.clauses[0]?.rawText).toBe(source);
    const restored = fromFhirDosage(parsed.fhir).meta.normalized;
    expect(restored.instructionGraph?.sourceText).toBe(source);
  });

  it.each([
    ["Take 1 tablet daily; hold dose if nausea develops.", "if nausea develops"],
    ["Use one drop in both eyes twice daily; do not touch dropper tip to eye.", "do not touch dropper tip to eye"]
  ])("keeps already-correct conditional or prohibition advice exactly once: %s", (source, advice) => {
    const rendered = parseSig(source).longText.toLowerCase();
    expect(rendered.split(advice)).toHaveLength(2);
  });

  it("does not turn negated dietary advice into a medication meal schedule", () => {
    const parsed = parseSig("Take 1 tablet daily. Do not skip meals during therapy.");
    const rendered = parsed.longText.toLowerCase();
    expect(parsed.fhir.timing?.repeat?.when ?? []).not.toContain("C");
    expect(rendered).toContain("do not skip meals");
    expect(rendered).toContain("during therapy");

    const explicitMeal = parseSig("Take 1 tablet daily with meals. Do not skip meals.");
    expect(explicitMeal.fhir.timing?.repeat?.when ?? []).toContain("C");
    expect(explicitMeal.longText.toLowerCase()).toContain("do not skip meals");
  });

  it("keeps a fasting-day hold qualifier attached to the hold instruction", () => {
    const parsed = parseSig("Take 1 tablet daily, but hold on fasting days.");
    const rendered = parsed.longText.toLowerCase();
    expect(rendered).toContain("hold on fasting days");
    expect(rendered.match(/hold on fasting days/gu) ?? []).toHaveLength(1);
    expect(rendered).not.toContain("then days");
    expect(rendered).not.toMatch(/hold on fasting[.;]/u);
    const hold = parsed.meta.canonical.clauses[0]?.instructionGraph?.actions
      .find((action) => action.predicate.lemma === "hold");
    expect(hold?.sourceText).toBe("hold on fasting days");
    expect(hold?.args).toContainEqual(expect.objectContaining({
      role: "time",
      text: "fasting days"
    }));
    expect(parsed.meta.canonical.clauses[0]?.instructionGraph?.opaqueSpans ?? [])
      .not.toContainEqual(expect.objectContaining({ text: "days" }));
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      frequency: 1,
      period: 1,
      periodUnit: "d"
    });
    expect(fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph?.sourceText)
      .toBe(parsed.input);

    const independentException = parseSig("Take 1 tablet twice daily, except on dialysis days.");
    expect(independentException.longText.toLowerCase()).toContain("except on dialysis days");
  });

  it.each([
    "Take 1 tablet twice daily but skip morning dose on dialysis days.",
    "Take 1 tablet daily, but hold on fasting days."
  ])("keeps adversative withholding distinct from a temporal sequence: %s", (source) => {
    const parsed = parseSig(source);
    const rendered = parsed.longText.toLowerCase();
    expect(rendered).toMatch(/\bbut\b.*(?:skip|hold|withhold).*on (?:dialysis|fasting) days/u);
    expect(rendered).not.toMatch(/\bthen\b.*(?:skip|hold|withhold).*on (?:dialysis|fasting) days/u);
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.opaqueSpans)
      .toContainEqual(expect.objectContaining({ text: "but" }));
    const restored = fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph;
    expect(restored?.opaqueSpans).toContainEqual(expect.objectContaining({ text: "but" }));
    expect(realizeInstructionGraph(restored!, "en", { position: "post" })?.toLowerCase())
      .toMatch(/^but (?:skip|hold|withhold).*on (?:dialysis|fasting) days$/u);
  });

  it("keeps Thai press and pump surfaces semantically distinct", () => {
    const press = parseSig("กด 10 วินาที", { locale: "th" });
    expect(press.meta.canonical.clauses[0]?.instructionGraph?.actions[0]?.predicate.lemma).toBe("press");

    const pump = parseSig("กดหัวปั๊ม 1 ครั้ง", { locale: "th" });
    expect(pump.meta.canonical.clauses[0]?.instructionGraph?.actions[0]?.predicate.lemma).toBe("pump");
    expect(pump.meta.canonical.clauses[0]?.instructionGraph?.coverage).toMatchObject({
      complete: true, opaqueCharacters: 0, ratio: 1
    });
  });

  it("advances argument parsing past complete multi-token quantity units", () => {
    const measured = parseInstructionActions("measure 1 cm ribbon cream")[0];
    expect(measured?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({
        role: "amount",
        quantity: { value: 1, unit: "cm ribbon" }
      }),
      expect.objectContaining({ role: "material", conceptId: "cream", text: "cream" })
    ]));

    const mixed = parseInstructionActions("mix 1 fingertip unit ointment water")[0];
    expect(mixed?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({
        role: "theme",
        conceptId: "ointment",
        quantity: { value: 1, unit: "FTU" }
      }),
      expect.objectContaining({ role: "substance", conceptId: "water" })
    ]));
  });

  it("models workflow duration and time arguments without contaminating medication timing", () => {
    const leave = parseSig("leave on for 10 minutes then rinse");
    const leaveGraph = leave.meta.canonical.clauses[0]?.instructionGraph;
    expect(leaveGraph?.actions.map((action) => action.predicate.lemma)).toEqual(["leave", "rinse"]);
    expect(leaveGraph?.actions[0]?.args[0]).toMatchObject({
      role: "duration",
      quantity: { value: 10, unit: "min" }
    });
    expect(realizeInstructionGraph(leaveGraph!, "en")).toBe("Leave on for 10 minutes; then rinse");

    const rinse = parseSig("rinse in the morning");
    const rinseAction = rinse.meta.canonical.clauses[0]?.instructionGraph?.actions[0];
    expect(rinseAction).toMatchObject({
      predicate: { lemma: "rinse" },
      relation: "in"
    });
    expect(rinseAction?.args[0]).toMatchObject({ role: "time", normalized: "the morning" });
  });

  it.each([
    ["a minute", "for a minute", { start: 26, end: 38 }],
    ["one minute", "for one minute", { start: 26, end: 40 }],
    ["1 minute", "for 1 minute", { start: 26, end: 38 }]
  ] as const)("keeps wait-for %s as a one-minute procedural duration", (duration, sourceText, span) => {
    const source = `Take 1 tablet daily; wait for ${duration} before drinking`;
    const parsed = parseSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    const graph = clause?.instructionGraph;
    const wait = graph?.actions.find((action) => action.predicate.lemma === "wait");
    const proceduralDuration = wait?.args.find((arg) => arg.role === "duration");

    expect(parsed.items).toHaveLength(1);
    expect(clause?.dose).toEqual({ value: 1, unit: "tab" });
    expect(clause?.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(clause?.schedule?.duration).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(wait?.sourceText).toBe(`wait for ${duration} before drinking`);
    expect(proceduralDuration).toMatchObject({
      role: "duration",
      text: sourceText,
      quantity: { value: 1, unit: "min" },
      span
    });
    expect(wait?.args.some((arg) => arg.role === "amount")).toBe(false);
    expect(realizeInstructionGraph(graph!, "en")).toBe("Wait 1 minute before drinking");
    expect(parsed.longText).toContain("Wait 1 minute before drinking.");
    expect(parsed.longText).not.toContain("Wait for.");

    const restored = fromFhirDosage(parsed.fhir).meta.normalized;
    const restoredWait = restored.instructionGraph?.actions.find(
      (action) => action.predicate.lemma === "wait"
    );
    expect(restored.schedule?.duration).toBeUndefined();
    expect(restoredWait?.args).toContainEqual(expect.objectContaining({
      role: "duration",
      quantity: { value: 1, unit: "min" },
      span
    }));
  });

  it("exposes the package-owned action CodeSystem vocabulary and exact external mappings", () => {
    const actions = listMedicationInstructionActions();
    expect(actions.length).toBeGreaterThan(10);
    expect(getMedicationInstructionAction("pour")).toMatchObject({
      code: "pour",
      semanticClass: "transfer",
      display: "Pour"
    });
    expect(getMedicationInstructionAction("pour")?.externalCodings).toContainEqual(
      expect.objectContaining({
        system: "https://en-word.net/", version: "2025", code: "oewn-02073479-v"
      })
    );
    expect(getMedicationInstructionAction("rinse")?.externalCodings).toContainEqual(
      expect.objectContaining({ system: "http://snomed.info/sct", code: "782155003" })
    );

    const codeSystem = buildMedicationInstructionActionCodeSystem();
    expect(codeSystem).toMatchObject({
      resourceType: "CodeSystem",
      status: "active",
      content: "complete"
    });
    expect(codeSystem.concept).toContainEqual(
      expect.objectContaining({ code: "pour", display: "Pour" })
    );
  });

  it("recognizes declarative multiword/default actions even when HPSG left them opaque", () => {
    const parsed = parseSig("wipe lesion then wait 5 minutes then rinse");
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions.map((action) => action.predicate.lemma)).toEqual([
      "wipe",
      "wait",
      "rinse"
    ]);
    expect(graph?.actions[0]?.args[0]).toMatchObject({
      role: "site",
      coding: { system: "http://snomed.info/sct", code: "95324001" }
    });
    expect(graph?.actions[1]?.args[0]).toMatchObject({
      role: "duration",
      quantity: { value: 5, unit: "min" }
    });
    expect(graph?.opaqueSpans).toBeUndefined();
    expect(realizeInstructionGraph(graph!, "en")).toBe(
      "Wipe the lesion; then wait 5 minutes; then rinse"
    );
  });

  it("recognizes longer caller-configured action surfaces and aliases before generic verbs", () => {
    const options = {
      instructionActionMap: {
        "apply a thin layer of ointment": {
          code: "coat-thin",
          semanticClass: "procedure",
          display: "Apply thin coating",
          procedural: true,
          aliases: ["spread a thin layer of ointment"],
          localeAliases: { en: ["apply an even coating of ointment"] }
        }
      }
    };
    for (const phrase of [
      "apply a thin layer of ointment",
      "spread a thin layer of ointment",
      "apply an even coating of ointment"
    ]) {
      const frames = parseInstructionActions(phrase, 0, options);
      expect(frames[0]?.predicate.lemma).toBe("coat-thin");
      expect(frames[0]?.span).toMatchObject({ start: 0, end: phrase.length });
      const parsed = parseSig(phrase, options);
      expect(parsed.meta.canonical.clauses[0]?.instructionGraph?.actions[0]?.predicate.lemma)
        .toBe("coat-thin");
      const wire = buildInstructionGraphExtension({
        sourceText: phrase, actions: frames
      })!;
      expect(parseInstructionGraphExtension([wire])?.actions[0]?.predicate.lemma)
        .toBe("coat-thin");
    }
    expect(parseInstructionActions("apply", 0, options)[0]?.predicate.lemma).toBe("apply");
  });

  it("supports caller-owned procedural actions and preserves their coding and labels through FHIR", () => {
    const options = {
      instructionActionMap: {
        zap: {
          code: "phototreat",
          semanticClass: "procedure",
          display: "Phototreat",
          i18n: { th: "ฉายแสง" },
          coding: {
            system: "http://example.org/action",
            code: "P1",
            display: "Phototreat"
          },
          procedural: true
        }
      }
    };
    const parsed = parseSig("zap lesion then rinse", options);
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions.map((action) => action.predicate.lemma)).toEqual([
      "phototreat",
      "rinse"
    ]);
    expect(graph?.actions[0]?.predicate).toMatchObject({
      display: "Phototreat",
      i18n: { th: "ฉายแสง" }
    });
    expect(graph?.actions[0]?.predicate.codings).toEqual([
      expect.objectContaining({
        system: "http://example.org/action",
        code: "P1",
        display: "Phototreat"
      })
    ]);

    const restored = fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph;
    expect(restored?.actions[0]?.predicate).toMatchObject({
      lemma: "phototreat",
      display: "Phototreat",
      i18n: { th: "ฉายแสง" },
      codings: [
        expect.objectContaining({
          system: "http://example.org/action",
          code: "P1"
        })
      ]
    });
    expect(realizeInstructionGraph(restored!, "en")).toContain("Phototreat the lesion");
    expect(realizeInstructionGraph(restored!, "th")).toContain("ฉายแสงรอยโรค");
  });

  it("uses longest action aliases from the declarative terminology", () => {
    const frames = parseInstructionActions("shake well bottle then rinse off with water");
    expect(frames.map((frame) => frame.predicate.lemma)).toEqual(["shake", "rinse"]);
    expect(frames[0]?.args[0]).toMatchObject({ role: "container", normalized: "bottle" });
  });

  it("parses colloquial Thai sequencing into coded actions without opaque glue", () => {
    const parsed = parseSig("เช็ดรอยโรคแล้วรอ 5 นาทีแล้วล้างด้วยน้ำ", { locale: "th" });
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions.map((action) => action.predicate.lemma)).toEqual([
      "wipe",
      "wait",
      "rinse"
    ]);
    expect(graph?.opaqueSpans).toBeUndefined();
    expect(graph?.actions[0]?.args[0]).toMatchObject({
      role: "site",
      coding: { system: "http://snomed.info/sct", code: "95324001" }
    });
    expect(graph?.actions[1]?.args[0]).toMatchObject({
      role: "duration",
      quantity: { value: 5, unit: "min" }
    });
    expect(graph?.actions[2]?.args[0]).toMatchObject({
      role: "substance",
      coding: { system: "http://snomed.info/sct", code: "11713004" }
    });
    expect(graph?.actions[2]?.args[0]?.codings).toContainEqual(
      expect.objectContaining({
        system: "http://snomed.info/sct",
        code: "11713004"
      })
    );
    expect(realizeInstructionGraph(graph!, "th")).toBe(
      "เช็ดรอยโรค จากนั้นรอ 5 นาที จากนั้นล้างด้วยน้ำ"
    );
    expect(realizeInstructionGraph(graph!, "en")).toBe(
      "Wipe the lesion; then wait 5 minutes; then rinse with water"
    );
  });

  it("supports caller-owned argument concepts and preserves them through FHIR", () => {
    const parsed = parseSig("zap magicgel then rinse", {
      instructionActionMap: {
        zap: {
          code: "phototreat",
          semanticClass: "procedure",
          display: "Phototreat",
          i18n: { th: "ฉายแสง" },
          coding: { system: "http://example.org/action", code: "P1", display: "Phototreat" }
        }
      },
      instructionConceptMap: {
        magicgel: {
          code: "magic-gel",
          role: "substance",
          display: "magic gel",
          i18n: { th: "เจลวิเศษ" },
          coding: { system: "http://example.org/concept", code: "MG", display: "Magic gel" }
        }
      }
    });
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions[0]?.args[0]).toMatchObject({
      role: "substance",
      conceptId: "magic-gel",
      coding: { system: "http://example.org/concept", code: "MG" },
      i18n: { en: "magic gel", th: "เจลวิเศษ" }
    });
    const restored = fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph;
    expect(restored?.actions[0]?.args[0]).toMatchObject({
      conceptId: "magic-gel",
      coding: { system: "http://example.org/concept", code: "MG" },
      i18n: { en: "magic gel", th: "เจลวิเศษ" }
    });
    expect(realizeInstructionGraph(restored!, "en")).toContain("Phototreat magic gel");
    expect(realizeInstructionGraph(restored!, "th")).toContain("ฉายแสงเจลวิเศษ");
  });

  it("publishes the package-owned concept terminology as a FHIR CodeSystem", () => {
    expect(listMedicationInstructionConcepts().length).toBeGreaterThan(10);
    expect(getMedicationInstructionConcept("water")).toMatchObject({
      code: "water",
      role: "substance",
      display: "water"
    });
    expect(getMedicationInstructionConcept("water")?.externalCodings).toContainEqual(
      expect.objectContaining({ system: "http://snomed.info/sct", code: "11713004" })
    );
    const codeSystem = buildMedicationInstructionConceptCodeSystem();
    expect(codeSystem).toMatchObject({
      resourceType: "CodeSystem",
      status: "active",
      content: "complete"
    });
    // Mapped SNOMED CT concepts are not duplicated in the fallback CodeSystem.
    expect(codeSystem.concept.some((concept) => concept.code === "water")).toBe(false);
    expect(codeSystem.concept.some((concept) => concept.code === "57368009")).toBe(false);
    expect(getMedicationInstructionConcept("57368009")?.coding).toMatchObject({
      system: "http://snomed.info/sct", code: "57368009"
    });
    for (const [name, code] of [
      ["syringe", "61968008"], ["needle", "79068005"],
      ["bottle", "68276009"], ["food", "255620007"]
    ]) {
      expect(getMedicationInstructionConcept(name)?.coding).toMatchObject({
        system: "http://snomed.info/sct", code
      });
      expect(codeSystem.concept.some((concept) => concept.code === name)).toBe(false);
    }
    expect(parseInstructionActions("shake bottle")[0]?.args[0]?.coding).toMatchObject({
      system: "http://snomed.info/sct", code: "68276009"
    });
  });


  it("distinguishes clause-leading procedural conditions from PRN and round-trips relation coverage", () => {
    const parsed = parseSig("if irritation occurs stop use");
    expect(parsed.fhir.asNeededFor).toBeUndefined();
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    expect(graph?.actions[0]).toMatchObject({
      predicate: { lemma: "stop" },
      args: [expect.objectContaining({ role: "activity", conceptId: "use" })]
    });
    expect(graph?.relations).toEqual([
      expect.objectContaining({
        kind: "if",
        toActionIndex: 0,
        text: "if irritation occurs"
      })
    ]);
    expect(graph?.coverage).toMatchObject({
      understoodCharacters: 28,
      opaqueCharacters: 0,
      complete: true
    });
    expect(graph?.coverage?.ratio).toBe(1);
    expect(realizeInstructionGraph(graph!, "en")).toBe("if irritation occurs, stop use");

    const restored = fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph;
    expect(restored?.relations).toEqual(graph?.relations?.map(relation => ({ ...relation,
      sourceKindCoding: { system: "http://snomed.info/sct", code: "421803000", display: "If - dosing instruction fragment" }
    })));
    expect(restored?.coverage).toEqual(graph?.coverage);
  });

  it("keeps classic medication conditional shorthand as PRN", () => {
    const parsed = parseSig("1 tab po if pain", { context: { dosageForm: "tablet" } });
    expect(parsed.fhir.asNeeded).toBe(true);
    expect(parsed.fhir.asNeededFor?.[0]?.coding?.[0]?.code).toBe("22253000");
  });

  it("tracks complete semantic coverage for colloquial Thai action sequences", () => {
    const parsed = parseSig("เช็ดรอยโรคแล้วรอ 5 นาทีแล้วล้างด้วยน้ำ", { locale: "th" });
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.coverage).toMatchObject({ opaqueCharacters: 0, complete: true, ratio: 1 });
    expect(graph?.relations?.map((relation) => relation.kind)).toEqual(["then", "then"]);
  });


  it("accepts only terminology-valid semantic resolver proposals for opaque spans", () => {
    const requests: string[] = [];
    let observedRange: { start: number; end: number } | undefined;
    let observedOpaque: string | undefined;
    const parsed = parseSig("shake bottle before use and croon a song", {
      instructionActionMap: {
        sing: {
          code: "sing",
          semanticClass: "activity",
          display: "Sing",
          i18n: { th: "ร้องเพลง" },
          procedural: true
        }
      },
      instructionConceptMap: {
        "a song": {
          code: "song",
          role: "object",
          display: "a song",
          i18n: { th: "เพลง" }
        }
      },
      instructionSemanticResolvers: (request) => {
        requests.push(request.sourceText);
        observedRange = { ...request.range };
        observedOpaque = request.existingGraph.opaqueSpans?.[0]?.text;
        return {
          actions: [
            {
              action: "sing",
              range: { start: 0, end: 12 },
              confidence: 0.91,
              args: [
                {
                  role: "object",
                  range: { start: 6, end: 12 },
                  concept: "a song"
                }
              ]
            }
          ]
        };
      }
    });

    expect(requests).toEqual(["croon a song"]);
    expect(observedRange).toEqual({ start: 28, end: 40 });
    expect(observedOpaque).toBe("croon a song");
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions.map((action) => action.predicate.lemma)).toEqual(["shake", "sing"]);
    expect(graph?.opaqueSpans).toBeUndefined();
    expect(graph?.coverage).toMatchObject({
      opaqueCharacters: 0,
      ratio: 1,
      complete: true
    });
    expect(graph?.actions[1]).toMatchObject({
      origin: "semantic-resolver",
      confidence: 0.91,
      predicate: { lemma: "sing", display: "Sing", i18n: { th: "ร้องเพลง" } },
      args: [expect.objectContaining({ conceptId: "song", normalized: "a song" })]
    });

    const restored = fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph;
    expect(restored?.actions[1]).toMatchObject({
      origin: "semantic-resolver",
      confidence: 0.91,
      predicate: { lemma: "sing", display: "Sing" }
    });
  });

  it("rejects unregistered or out-of-bounds semantic proposals without hiding opaque text", () => {
    const unregistered = parseSig("croon a song", {
      instructionSemanticResolvers: () => ({
        actions: [{ action: "invented-action", range: { start: 0, end: 12 } }]
      })
    });
    expect(unregistered.meta.canonical.clauses[0]?.instructionGraph?.actions).toEqual([]);
    expect(unregistered.meta.canonical.clauses[0]?.instructionGraph?.opaqueSpans?.[0]?.text).toBe("croon a song");

    const outOfBounds = parseSig("croon a song", {
      instructionActionMap: {
        sing: { code: "sing", semanticClass: "activity", display: "Sing", procedural: true }
      },
      instructionSemanticResolvers: () => ({
        actions: [{ action: "sing", range: { start: 0, end: 100 } }]
      })
    });
    expect(outOfBounds.meta.canonical.clauses[0]?.instructionGraph?.actions).toEqual([]);
    expect(outOfBounds.meta.canonical.clauses[0]?.instructionGraph?.opaqueSpans?.[0]?.text).toBe("croon a song");
  });

  it("supports asynchronous model-backed semantic resolvers without changing parseSig sync safety", async () => {
    const options = {
      instructionActionMap: {
        hum: { code: "hum", semanticClass: "activity", display: "Hum", procedural: true }
      },
      instructionSemanticResolvers: async (request: any) => ({
        actions: [{ action: "hum", range: { start: 0, end: request.sourceText.length }, confidence: 0.8 }]
      })
    };

    expect(() => parseSig("murmur quietly", options)).toThrow(/parseSigAsync/);
    const parsed = await parseSigAsync("murmur quietly", options);
    const action = parsed.meta.canonical.clauses[0]?.instructionGraph?.actions[0];
    expect(action).toMatchObject({
      origin: "semantic-resolver",
      confidence: 0.8,
      predicate: { lemma: "hum" }
    });
    expect(parsed.meta.canonical.clauses[0]?.instructionGraph?.coverage).toMatchObject({
      opaqueCharacters: 0,
      complete: true,
      ratio: 1
    });
  });

  it("does not mistake resolver-thrown message text for the local async-resolver sentinel", () => {
    const parsed = parseSig("murmur quietly", {
      instructionSemanticResolvers: () => {
        throw new Error("resolver says use parseSigAsync for a different reason");
      }
    });
    expect(parsed.warnings).toContain(
      "Instruction semantic resolver failed; opaque clinician text was preserved."
    );
    expect(parsed.meta.canonical.clauses[0]?.instructionGraph?.opaqueSpans?.[0]?.text).toBe("murmur quietly");
  });

  it("lets caller-owned actions select declarative argument and realization families", () => {
    const parsed = parseSig("twirl bottle before use", {
      instructionActionMap: {
        twirl: {
          code: "twirl-device",
          semanticClass: "prepare_device",
          display: "Twirl",
          procedural: true,
          argumentParser: "container-activity",
          realizer: "container-activity"
        }
      }
    });
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions[0]).toMatchObject({
      predicate: { lemma: "twirl-device" },
      args: [
        expect.objectContaining({ role: "container", conceptId: "bottle" }),
        expect.objectContaining({ role: "activity", conceptId: "use" })
      ]
    });
    expect(realizeInstructionGraph(graph!, "en")).toBe("Twirl bottle before use");
    const restored = fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph;
    expect(restored?.actions[0]?.predicate.realizer).toBe("container-activity");
    expect(realizeInstructionGraph(restored!, "en")).toBe("Twirl bottle before use");
  });

  it("models Thai separable patch replacement as a scoped procedural program rather than PRN", () => {
    const parsed = parseSig(
      "หากฝันชัดเจนให้เอาแผ่นแปะออกก่อนนอนแล้วแปะแผ่นใหม่ตอนเช้า",
      { locale: "th" }
    );
    const clause = parsed.meta.canonical.clauses[0];
    const graph = clause?.instructionGraph;
    expect(parsed.fhir.asNeeded).not.toBe(true);
    expect(graph?.actions.map((action) => action.predicate.lemma)).toEqual(["remove", "apply_patch"]);
    expect(graph?.actions[0]).toMatchObject({
      relation: "before",
      args: [
        expect.objectContaining({ conceptId: "patch" }),
        expect.objectContaining({ role: "time", normalized: "HS" })
      ]
    });
    expect(graph?.actions[1]?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ conceptId: "new_patch" }),
      expect.objectContaining({ role: "time", conceptId: "morning" })
    ]));
    expect(graph?.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: 1 }),
      expect.objectContaining({ kind: "if", toActionIndex: 0, text: "หากฝันชัดเจน" }),
      expect.objectContaining({ kind: "if", toActionIndex: 1, text: "หากฝันชัดเจน" })
    ]));
    expect(graph?.relations?.filter(relation => relation.kind === "if").map(relation => relation.toActionIndex))
      .toEqual([0, 1]);
    expect(graph?.coverage).toMatchObject({ opaqueCharacters: 0, complete: true, ratio: 1 });
    const expected = "หากฝันชัดเจนให้เอาแผ่นแปะออกก่อนนอน จากนั้นหากฝันชัดเจนให้แปะแผ่นใหม่ตอนเช้า";
    expect(parsed.longText).toBe(expected + ".");
    const typed = structuredClone(graph!);
    const sequence = typed.relations!.find(relation => relation.kind === AdviceRelation.Then)!;
    delete sequence.text;
    delete sequence.span;
    const restored = parseInstructionGraphExtension(
      JSON.parse(JSON.stringify([buildInstructionGraphExtension(typed)!]))
    )!;
    expect(realizeInstructionGraph(restored, "th")).toBe(expected);
  });

  it("keeps the selected MIX medication amount distinct from its local reconstitution vehicle", () => {
    const parsed = parseSig("ผสมยา 1 ซองกับน้ำ 120 มิลลิลิตร แล้วดื่มทันที", { locale: "th" });
    const clause = parsed.meta.canonical.clauses[0];
    const mix = clause?.instructionGraph?.actions.find((action) => action.predicate.lemma === "mix");
    expect(clause?.dose).toMatchObject({ value: 1, unit: "sachet" });
    const owner = clause!.instructionGraph!.primaryOwnership!.dose!;
    expect(clause!.instructionGraph!.actions[owner.actionIndex].args[owner.argumentIndex])
      .toMatchObject({ role: "theme", quantity: { value: 1, unit: "sachet" } });
    expect(mix?.args.filter(argument => argument.role === "amount")).toEqual([]);
    expect(mix?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({
        role: "theme", conceptId: "product", quantity: { value: 1, unit: "sachet" }
      }),
      expect.objectContaining({
        role: "substance", conceptId: "water", quantity: { value: 120, unit: "mL" }
      })
    ]));
    expect(clause?.schedule?.when).toEqual(["IMD"]);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.longText).toBe("ผสมยา 1 ซองกับน้ำ 120 มิลลิลิตร จากนั้นดื่มทันที.");
  });

  it("fails open to preserved opaque text when an async semantic resolver throws", async () => {
    const parsed = await parseSigAsync("sing a song", {
      instructionSemanticResolvers: async () => {
        throw new Error("model unavailable");
      }
    });
    expect(parsed.meta.canonical.clauses[0]?.instructionGraph?.opaqueSpans?.[0]?.text).toBe("sing a song");
    expect(parsed.warnings).toContain(
      "Instruction semantic resolver failed; opaque clinician text was preserved."
    );
  });

  it("keeps a Thai bruised-site injection prohibition complete and bilingual through R5", () => {
    const source = "ฉีดอินซูลิน 5 ยูนิตใต้ผิวหนังที่หน้าท้องหรือต้นขา สลับตำแหน่งทุกครั้ง ห้ามฉีดบริเวณที่ช้ำ";
    const parsed = parseSig(source, { locale: "th" });
    const clause = parsed.meta.canonical.clauses[0];
    const graph = clause?.instructionGraph;
    const prohibition = graph?.actions.find((action) =>
      action.predicate.lemma === "inject" && action.polarity === "negate"
    );

    expect(clause?.dose).toEqual({ value: 5, unit: "U" });
    expect(clause?.route?.code).toBe("34206005");
    expect(clause?.administrationTargetGroup).toMatchObject({
      coordination: "disjunction",
      targets: [
        { coding: { code: "302553009" } },
        { coding: { code: "68367000" } }
      ]
    });
    expect(prohibition).toMatchObject({
      sourceText: "ห้ามฉีดบริเวณที่ช้ำ",
      args: [{
        role: "site",
        text: "บริเวณที่ช้ำ",
        i18n: {
          en: "the area where there is bruising",
          th: "บริเวณที่ช้ำ"
        }
      }]
    });
    expect(realizeInstructionGraph(graph!, "en")).toContain(
      "Do not inject on the area where there is bruising"
    );
    expect(realizeInstructionGraph(graph!, "th")).toContain("ห้ามฉีดบริเวณที่ช้ำ");
    expect(formatSig(parsed.fhir, "long", { locale: "en" })).toContain(
      "Do not inject on the area where there is bruising"
    );
    expect(parsed.fhir.text).toContain("ห้ามฉีดบริเวณที่ช้ำ");
    expect(parsed.fhir.text).not.toContain("จากนั้นอินซูลิน");

    const restored = fromFhirDosage(parsed.fhir).meta.normalized;
    const restoredProhibition = restored.instructionGraph?.actions.find((action) =>
      action.predicate.lemma === "inject" && action.polarity === "negate"
    );
    expect(restoredProhibition).toMatchObject({
      args: [{
        role: "site",
        text: "บริเวณที่ช้ำ",
        i18n: {
          en: "the area where there is bruising",
          th: "บริเวณที่ช้ำ"
        }
      }]
    });
    expect(restored.instructionGraph?.sourceText).toBe(source);
  });

  it("keeps an ordinary Thai open-wound topical prohibition typed and localized", () => {
    const source = "ทาครีมบางๆ ที่ผื่น วันละ 2 ครั้ง ห้ามทาบริเวณแผลเปิด";
    const parsed = parseSig(source, { locale: "th" });
    const clause = parsed.meta.canonical.clauses[0];
    const prohibition = clause?.instructionGraph?.actions.find((action) =>
      action.predicate.lemma === "apply" && action.polarity === "negate"
    );

    expect(clause?.route?.code).toBe("6064005");
    expect(clause?.site).toMatchObject({ text: "rash" });
    expect(clause?.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(prohibition).toMatchObject({
      sourceText: "ห้ามทาบริเวณแผลเปิด",
      args: [{
        role: "site",
        text: "บริเวณแผลเปิด",
        conceptId: "open-wound",
        i18n: { en: "open wounds", th: "แผลเปิด" }
      }]
    });
    expect(realizeInstructionGraph(clause!.instructionGraph!, "en")).toBe(
      "Do not apply to open wounds"
    );
    expect(realizeInstructionGraph(clause!.instructionGraph!, "th")).toBe("ห้ามทาบริเวณแผลเปิด");
    expect(formatSig(parsed.fhir, "long", { locale: "en" })).toContain("Do not apply to open wounds");
    expect(parsed.fhir.text).toContain("ห้ามทาบริเวณแผลเปิด");

    const restored = fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph;
    expect(restored?.actions[0]?.args[0]).toMatchObject({
      role: "site",
      text: "บริเวณแผลเปิด",
      conceptId: "open-wound",
      i18n: { en: "open wounds", th: "แผลเปิด" }
    });
  });

  it("uses the typed site-relative construction for a nearby Thai bruised-site phrase", () => {
    const source = "ทาครีมบางๆ ที่ต้นขาที่ช้ำ วันละ 2 ครั้ง";
    const parsed = parseSig(source, { locale: "th" });
    const clause = parsed.meta.canonical.clauses[0];

    expect(clause?.route?.code).toBe("6064005");
    expect(clause?.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(clause?.site).toMatchObject({
      text: "thigh",
      coding: { code: "68367000" },
      restrictions: [{
        relation: "where",
        sourceText: "ที่ช้ำ",
        predicate: { text: "ช้ำ", lemma: "bruised", form: "state" }
      }]
    });
    expect(parsed.fhir.site?.extension).toEqual(expect.arrayContaining([
      expect.objectContaining({
        extension: expect.arrayContaining([
          expect.objectContaining({ url: "predicateLemma", valueString: "bruised" })
        ])
      })
    ]));
    expect(formatSig(parsed.fhir, "long", { locale: "en" })).toContain(
      "the thigh where there is bruising"
    );
    expect(parsed.fhir.text).toContain("ต้นขาที่ช้ำ");

    const restored = fromFhirDosage(parsed.fhir).meta.normalized;
    expect(restored.site?.restrictions?.[0]).toMatchObject({
      sourceText: "ที่ช้ำ",
      predicate: { text: "ช้ำ", lemma: "bruised", form: "state" }
    });
  });

  it("preserves an unknown qualified prohibition site as one complete editable argument", () => {
    const source = "ฉีด 5 ยูนิตใต้ผิวหนัง ห้ามฉีดบริเวณที่มีรอยสักใหม่";
    const parsed = parseSig(source, { locale: "th" });
    const prohibition = parsed.meta.canonical.clauses[0]?.instructionGraph?.actions.find((action) =>
      action.predicate.lemma === "inject" && action.polarity === "negate"
    );

    expect(prohibition?.sourceText).toBe("ห้ามฉีดบริเวณที่มีรอยสักใหม่");
    expect(prohibition?.args).toEqual([
      expect.objectContaining({
        role: "site",
        text: "บริเวณที่มีรอยสักใหม่",
        normalized: "บริเวณที่มีรอยสักใหม่"
      })
    ]);
    expect(realizeInstructionGraph(parsed.meta.canonical.clauses[0].instructionGraph!, "en"))
      .toContain("บริเวณที่มีรอยสักใหม่");
    expect(parsed.fhir.text).toContain("ห้ามฉีดบริเวณที่มีรอยสักใหม่");
    expect(fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph?.sourceText).toBe(source);
  });

});


it("preserves a complete opaque complement instead of producing hybrid Thai action text", () => {
  const source = "Apply 0.5 g to either arm or leg, not both; rotate which site each night.";
  const parsed = parseSig(source);
  const th = formatSig(parsed.fhir, "long", { locale: "th" });
  expect(th).toContain("Rotate which site each night");
  expect(th).not.toContain("สลับwhich");
  const fromR5 = fromFhirDosage(parsed.fhir).meta.normalized;
  expect(fromR5.instructionGraph?.actions[0]?.sourceText).toBe("rotate which site each night");
  expect(formatSig(parsed.fhirNext, "long", { locale: "th" }))
    .toContain("Rotate which site each night");

  // Fully typed instructions continue to translate, rather than suddenly
  // falling back to English as a response to an unrelated opaque object.
  const translated = parseSig("Shake bottle before use, then rinse with water.");
  expect(formatSig(translated.fhir, "long", { locale: "th" }))
    .toContain("เขย่าขวดก่อนใช้");
  expect(formatSig(translated.fhir, "long", { locale: "th" }))
    .toContain("ล้างด้วยน้ำ");
});


describe("nominal medication-slot omission valence", () => {
  it.each([
    ["งดมื้อเย็น", [false, true]],
    ["งดมื้อเช้า", [true, false]],
    ["งดยามื้อเย็น", [false, true]],
    ["avoid the evening dose", [false, true]]
  ] as const)("binds a selected medication-slot reference to only its matching dose: %s", (action, target) => {
    const input = "ฉีดอินซูลิน 5 ยูนิตก่อนอาหารเช้า และ 8 ยูนิตก่อนอาหารเย็น " + action + " หากน้ำตาลต่ำกว่า 70";
    const parsed = parseSig(input);
    const rows = parsed.items.map(item => item.fhir);
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([5, 8]);
    expect(rows.map(row => row.timing?.repeat?.when)).toEqual([["ACM"], ["ACV"]]);
    expect(rows.map(row => Boolean(getDosageCondition(row)))).toEqual([...target]);
    rows.forEach((row, index) => {
      if (target[index]) expect(getDosageCondition(row)).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: "glucose", operation: "lt", value: 70 }
      });
    });
    expect(toFhirR5Dosages(toDosageDetails(rows)).map(getDosageCondition))
      .toEqual(rows.map(getDosageCondition));
    expect(parsed.meta.canonical.clauses.map(clause => clause.rawText).join(" "))
      .toContain(action);
  });

  it.each([
    "งดอาหารเย็น", "งดอาหารมื้อเย็น", "งดน้ำ", "avoid dinner", "hold your breath"
  ])("does not reinterpret a non-medication avoidance object as withholding: %s", action => {
    const input = "Inject 5 units before breakfast and 8 units before dinner; " + action + " if glucose below 70";
    const parsed = parseSig(input);
    const rows = parsed.items.map(item => item.fhir);
    expect(rows).toHaveLength(2);
    expect(rows.map(getDosageCondition)).toEqual([undefined, undefined]);
    expect(rows.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([5, 8]);
  });
});


describe("qualified non-executable counseling remains source-faithful", () => {
  it.each([
    "Take 1 tablet twice daily but skip morning dose on dialysis days",
    "Take 1 tablet twice daily; hold the morning dose on dialysis days"
  ])("does not present an unqualified withholding directive: %s", source => {
    const parsed = parseSig(source);
    const instruction = parsed.meta.canonical.clauses[0]?.instructionGraph?.actions
      .find(action => action.predicate.semanticClass === "withhold-administration" ||
        action.predicate.lemma === "hold");
    expect(instruction?.sourceText).toContain("dialysis days");
    expect(instruction?.args.some(arg => arg.role === "time" &&
      arg.text?.includes("dialysis days"))).toBe(true);
    const en = formatSig(parsed.fhir, "long", { locale: "en" });
    expect(en).toContain("dialysis days");
    expect(en).not.toMatch(/withhold(?: administration)? (?:the )?morning dose\.(?!.*dialysis days)/i);
    expect(fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph?.sourceText)
      .toBe(source);
  });
});

describe("unresolved procedural adjuncts remain conditional in patient text", () => {
  it.each([
    "Take 1 tablet twice daily; skip morning dose on dialysis days.",
    "Take 1 tablet twice daily but skip morning dose on dialysis days.",
    "Take 1 tablet twice daily; hold morning dose on dialysis days."
  ])("keeps the complete non-executable schedule qualifier: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.timing?.repeat?.frequency).toBe(2);
    expect(parsed.meta.canonical.clauses[0]?.patientInstruction).toContain("on dialysis days");
    if (source.includes(";"))
      expect(parsed.meta.canonical.clauses[0]?.patientInstruction).not.toContain("Take 1 tablet");
    const display = formatSig(parsed.fhir, "long", { locale: "en" });
    expect(display).toMatch(/(?:skip|hold|withhold(?: administration)?)(?: the)? morning dose on dialysis days/i);
    const directives = display.split(/[.!?]/u).filter(sentence =>
      /(?:skip|hold|withhold(?: administration)?)(?: the)? morning dose/iu.test(sentence));
    expect(directives).toHaveLength(1);
    expect(directives.every(sentence => /on dialysis days/iu.test(sentence))).toBe(true);
    expect(parsed.input).toBe(source);
  });
});

describe("source-backed duration valence for procedural rinsing", () => {
  it.each([
    ["one minute", 1],
    ["a minute", 1],
    ["1 minute", 1],
    ["two minutes", 2]
  ] as const)("resolves quantified rinse duration as a procedural argument: %s", (phrase, duration) => {
    const source = `Take 1 tablet daily; rinse for ${phrase} then spit`;
    const parsed = parseSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    const rinse = clause.instructionGraph?.actions.find(action => action.predicate.lemma === "rinse");
    const quantity = rinse?.args.find(arg => arg.role === "duration");

    expect(clause.dose).toEqual({ value: 1, unit: "tab" });
    expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(clause.schedule?.duration).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(parsed.fhir.asNeeded).not.toBe(true);
    expect(clause.prn).toBeUndefined();
    expect(quantity).toMatchObject({
      role: "duration",
      text: `for ${phrase}`,
      quantity: { value: duration, unit: "min" }
    });
    expect(clause.additionalInstructions?.some(instruction =>
      /^rinse for\.?$/i.test(instruction.text ?? "")
    )).not.toBe(true);
    const english = formatSig(parsed.fhir, "long", { locale: "en" });
    expect(english).toMatch(new RegExp(`Rinse(?: the mouth)? for (?:${duration} (?:min|minute)|${phrase})`, "i"));
    expect(english).toMatch(/then spit/i);
    expect(english).not.toMatch(/Rinse for\. Rinse/i);
    const restored = fromFhirDosage(parsed.fhir).meta.normalized;
    expect(restored.instructionGraph?.actions.find(a => a.predicate.lemma === "rinse")
      ?.args.some(a => a.role === "duration" && a.quantity?.value === duration))
      .toBe(true);
  });

  it("keeps rinse-with substance separate from quantified duration", () => {
    const parsed = parseSig("Take 1 tablet daily; rinse with water then spit");
    const rinse = parsed.meta.canonical.clauses[0]?.instructionGraph?.actions
      .find(action => action.predicate.lemma === "rinse");
    expect(rinse?.args.some(arg => arg.role === "duration")).toBe(false);
    expect(formatSig(parsed.fhir, "long", { locale: "en" })).toMatch(/rinse with water/i);
  });

  it.each([
    ["Rinse with water for 30 seconds then spit", "water", undefined],
    ["Rinse with water 30 seconds then spit", "water", undefined],
    ["Rinse with 15 mL water 30 seconds then spit", "15 mL water", 15]
  ] as const)("retains the site-relation duration beside its material: %s", (source, materialText, volume) => {
    const parsed = parsePublicSig(source);
    const parsedBefore = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].schedule?.duration).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].dose).toBeUndefined();
    const note: FhirExtension = { url: "urn:review:site-relation-duration-note", valueString: "keep this note" };
    const r5: FhirDosage[] = JSON.parse(JSON.stringify(parsed.fhir));
    r5[0].extension = [...(r5[0].extension ?? []), note];
    const r6: FhirR6DosageInstruction = JSON.parse(JSON.stringify(parsed.fhirNext));
    r6.extension = [...(r6.extension ?? []), note];
    for (const [kind, input] of [
      ["native", parsed.meta.canonical.course!], ["r5", r5], ["r6", r6]
    ] as const) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.sourceText).toBe(source);
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["rinse", "spit"]);
      const args = graph!.actions[0].args;
      expect(args).toHaveLength(2);
      const material = args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
      const duration = args.find(arg => arg.role === AdviceArgumentRole.Duration)!;
      expect(material).toMatchObject({ text: materialText, normalized: "water", conceptId: "water",
        relation: AdviceRelation.With });
      expect(material.quantity).toEqual(volume === undefined ? undefined : { value: volume, unit: "mL" });
      expect(duration).toMatchObject({ quantity: { value: 30, unit: "s" } });
      expect(material.span!.end).toBeLessThanOrEqual(duration.span!.start);
      for (const arg of [material, duration]) {
        expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(`Rinse for 30 seconds with ${materialText}; then spit out.`);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(`ล้างเป็นเวลา 30 วินาทีด้วย${volume === undefined ? "น้ำ" : "15 มิลลิลิตรน้ำ"} จากนั้นบ้วนทิ้ง.`);
      const projected = projectCanonicalCourse(course);
      for (const dosage of projected.fhir) {
        expect(dosage.timing?.repeat?.boundsDuration).toBeUndefined();
        expect(dosage.doseAndRate).toBeUndefined();
      }
      if (kind === "r5") expect(projected.fhir[0].extension).toContainEqual(note);
      if (kind === "r6") expect(projected.fhirNext.extension).toContainEqual(note);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });

  it("keeps a bare site-relation duration out of the opaque nominal", () => {
    const source = "Rinse 30 seconds then spit";
    const parsed = parsePublicSig(source);
    const parsedBefore = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].schedule?.duration).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.sourceText).toBe(source);
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["rinse", "spit"]);
      expect(graph!.actions[0].args).toHaveLength(1);
      expect(graph!.actions[0].args[0]).toMatchObject({ role: AdviceArgumentRole.Duration,
        text: "30 seconds", quantity: { value: 30, unit: "s" }, span: { start: 6, end: 16 } });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Rinse for 30 seconds; then spit out.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ล้างเป็นเวลา 30 วินาที จากนั้นบ้วนทิ้ง.");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });

  it.each([
    ["Rinse for one minute then spit", "rinse", "Rinse for 1 minute", "ล้างเป็นเวลา 1 นาที"],
    ["Rinse mouth for one minute then spit", "rinse_mouth", "Rinse mouth for 1 minute", "บ้วนปาก นาน 1 นาที"]
  ] as const)("keeps separate non-dosed rinse and mouth-rinse duration: %s", (source, lemma, english, thai) => {
    const parsed = parseSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    const action = clause.instructionGraph?.actions.find(frame => frame.predicate.lemma === lemma);
    expect(clause.rawText).toBe(source);
    expect(parsed.fhir.doseAndRate).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?.boundsDuration).toBeUndefined();
    expect(parsed.fhir.asNeeded).not.toBe(true);
    expect(action?.args).toContainEqual(expect.objectContaining({
      role: "duration",
      text: "for one minute",
      quantity: { value: 1, unit: "min" }
    }));
    expect(formatSig(parsed.fhir, "long", { locale: "en" })).toContain(english);
    expect(formatSig(parsed.fhir, "long", { locale: "th" })).toContain(thai);
    expect(fromFhirDosage(parsed.fhir).meta.normalized.instructionGraph?.actions
      .find(frame => frame.predicate.lemma === lemma)?.args.some(arg =>
        arg.role === "duration" && arg.quantity?.value === 1)).toBe(true);
  });
});


describe("qualified medication withholding remains source-faithful", () => {
  it.each([
    "Take 1 tablet twice daily; skip morning dose on dialysis days",
    "Take 1 tablet twice daily but skip morning dose on dialysis days"
  ])("preserves unresolved post-action qualifier rather than inventing unconditional withhold: %s", source => {
    const parsed = parseSig(source);
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph;
    expect(graph?.actions.some(a => a.sourceText.includes("on dialysis days"))).toBe(true);
    const displayed = formatSig(parsed.fhir, "long", { locale: "en" });
    expect(displayed).toContain("on dialysis days");
    expect(displayed).not.toMatch(/withhold(?: administration)? morning dose\.$/i);
    expect(parsed.input).toBe(source);
  });
});


describe("negated dietary advice cannot schedule the medication", () => {
  it.each([
    ["Take 1 tablet daily. Do not miss meals.", "miss meals"],
    ["Take 1 tablet daily. Never miss meals.", "miss meals"],
    ["Take 1 tablet daily. Never skip meals.", "skip meals"],
    ["Take 1 tablet daily. Do not miss breakfast.", "miss breakfast"],
    ["Take 1 tablet daily. Do not miss any meals.", "miss any meals"],
    ["Take 1 tablet daily. Never miss a meal.", "miss a meal"]
  ] as const)("retains negated meal advice without inventing medication timing: %s", (source, advice) => {
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.timing?.repeat?.when).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?.frequency).toBe(1);
    expect(parsed.meta.canonical.clauses[0]?.rawText).toBe(source);
    expect(parsed.longText.toLowerCase()).toContain(advice.toLowerCase());
    const strict = toFhirR5Dosages(toDosageDetails([parsed.fhir]))[0];
    expect(strict.timing?.repeat?.when).toBeUndefined();
    expect(strict.timing?.repeat?.frequency).toBe(1);
  });

  it("retains positive administration meal timing, independent of dietary negative advice", () => {
    const meal = parseSig("Take one tablet with meals");
    expect(meal.fhir.timing?.repeat?.when).toContain("C");
    const breakfast = parseSig("Take one tablet after breakfast");
    expect(breakfast.fhir.timing?.repeat?.when).toContain("PCM");
    const alreadyCovered = parseSig("Take 1 tablet daily. Do not skip meals");
    expect(alreadyCovered.fhir.timing?.repeat?.when).toBeUndefined();
  });
});

// Authoritative procedure codes: HL7 Vulcan RWD ExampleDialysisProcedureCodes
// (SNOMED International 2023-01-31), and HL7 AU Core Procedure-dialysis.
// These are procedure EVENTS, not SCT 1231460007 (administration method).
describe("coded procedural timing rather than administration-method homographs", () => {
  const SNOMED = "http://snomed.info/sct";
  it.each([
    ["Take 1 tablet after dialysis.", "108241001", "after"],
    ["Take 1 tablet before dialysis.", "108241001", "before"],
    ["Take 1 tablet after hemodialysis.", "302497006", "after"],
    ["Take 1 tablet after haemodialysis.", "302497006", "after"],
    ["Take 1 tablet before peritoneal dialysis.", "71192002", "before"],
    ["รับประทาน 1 เม็ดหลังฟอกไต", "108241001", "after"],
    ["รับประทาน 1 เม็ดก่อนฟอกเลือด", "302497006", "before"],
    ["รับประทาน 1 เม็ดหลังล้างไตทางช่องท้อง", "71192002", "after"]
  ])("preserves procedure %s and its relative timing through native/strict FHIR", (source, code, relation) => {
    const parsed = parseSig(source);
    const expected = { relation, activity: { coding: { system: SNOMED, code } } };
    expect(parsed.meta.canonical.clauses[0]?.schedule?.activityTiming).toContainEqual(expect.objectContaining({
      relation,
      activity: expect.objectContaining({ coding: expect.objectContaining({ system: SNOMED, code }) })
    }));
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.method?.coding?.some(c => c.code === "1231460007")).toBeFalsy();
    for (const row of [parsed.fhir, ...toFhirR5Dosages(toDosageDetails([parsed.fhir]))]) {
      const restored = fromFhirDosage(row).meta.canonical.clauses[0]?.schedule?.activityTiming;
      expect(restored?.[0]).toMatchObject(expected);
    }
  });

  it.each([
    "Take 1 tablet after the dialysis session.",
    "Take 1 tablet after dialysis sessions."
  ])("uses the same noun construction with determiners and inflection: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0]?.schedule?.activityTiming?.[0]).toMatchObject({
      relation: "after", activity: { coding: { system: SNOMED, code: "108241001" } }
    });
  });

  it("keeps a separate procedural warning from changing the medication schedule", () => {
    const parsed = parseSig("Take 1 tablet daily. Do not drive after dialysis.");
    expect(parsed.fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(parsed.meta.canonical.clauses[0]?.schedule?.activityTiming).toBeUndefined();
    expect(parsed.longText.toLowerCase()).toContain("dialysis");
    expect(parsed.longText.toLowerCase()).toMatch(/(?:not|avoid).*driv/);
  });

  it("does not turn a negated administration into a positive procedure-relative schedule", () => {
    const parsed = parseSig("Do not take after dialysis.");
    expect(parsed.meta.canonical.clauses[0]?.schedule?.activityTiming).toBeUndefined();
    expect(parsed.longText.toLowerCase()).toContain("not");
  });

  it("composes a caller-registered activity without a built-in dialysis phrase rule", () => {
    const parsed = parseSig("Take 1 tablet before physiotherapy.", {
      instructionConceptMap: {
        physiotherapy: {
          role: AdviceArgumentRole.Activity,
          display: "physiotherapy",
          coding: { system: "https://example.test/procedures", code: "physiotherapy" }
        }
      }
    });
    expect(parsed.meta.canonical.clauses[0]?.schedule?.activityTiming?.[0]).toMatchObject({
      relation: "before",
      activity: { coding: { system: "https://example.test/procedures", code: "physiotherapy" } }
    });
  });

  it("keeps dialysis as a true administration method when it is the directive head", () => {
    const parsed = parseSig("dialysis daily");
    expect(parsed.fhir.method?.coding?.[0]).toMatchObject({ system: SNOMED, code: "1231460007" });
    expect(parsed.meta.canonical.clauses[0]?.schedule?.activityTiming).toBeUndefined();
  });

  it("does not map a dialysis-day qualifier to an invented procedure occurrence", () => {
    const parsed = parseSig("Take 1 tablet on dialysis days.");
    expect(parsed.longText.toLowerCase()).toContain("dialysis");
    expect(parsed.meta.canonical.clauses[0]?.schedule?.activityTiming).toBeUndefined();
    expect(parsed.fhir.method?.coding?.some(c => c.code === "108241001" || c.code === "302497006")).toBeFalsy();
  });
});


describe("registered activity-day adjunct membership and exclusion", () => {
  it.each([
    ["on dialysis days", false], ["only on dialysis days", false],
    ["on hemodialysis days", false], ["except on dialysis days", true],
    ["except dialysis days", true], ["เฉพาะวันฟอกไต", false],
    ["ในวันฟอกไต", false], ["ยกเว้นวันฟอกไต", true]
  ] as const)("uses caller day membership rather than an invented calendar: %s", (adjunct, excluded) => {
    const source = "Take 1 tablet at 08:00 for 7 days " + adjunct + ".";
    const parsed = parsePublicSig(source);
    expect(parsed.fhir).toHaveLength(1);
    const condition = getDosageCondition(parsed.fhir[0]);
    expect(condition).toMatchObject(excluded ? { kind: "not", condition: { kind: "text" } } : { kind: "text" });
    expect(parsed.meta.canonical.clauses[0].schedule?.activityTiming).toBeUndefined();
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const base = { orderedAt: "2026-11-02T00:00:00+07:00", from: "2026-11-02T00:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 2 };
      // The public callback evaluates the complete predicate, not just its
      // leaf. Supply day membership and honor the retained NOT explicitly.
      const evaluates = (member: boolean) => (predicate: MedicationCondition) =>
        predicate.kind === "not" ? !member : member;
      const enabled = nextDueDoses(dosage, { ...base, evaluateCondition: evaluates(!excluded) });
      const disabled = nextDueDoses(dosage, { ...base, evaluateCondition: evaluates(excluded) });
      expect(enabled[0]).toBe("2026-11-02T08:00:00+07:00");
      expect(disabled).toEqual([]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("composes a caller-registered activity with the same day-noun construction", () => {
    const parsed = parsePublicSig("Take 1 tablet at 08:00 on physiotherapy days.", {
      instructionConceptMap: { physiotherapy: {
        role: AdviceArgumentRole.Activity, display: "physiotherapy",
        coding: { system: "https://example.test/procedures", code: "physiotherapy" }
      } }
    });
    expect(getDosageCondition(parsed.fhir[0])).toMatchObject({ kind: "text" });
    expect(parsed.fhir[0].timing?.repeat?.dayOfWeek).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].schedule?.activityTiming).toBeUndefined();
  });

  it("does not change ordinary weekdays, procedure-relative timing, or unrelated warnings", () => {
    const weekday = parsePublicSig("Take 1 tablet on Monday.");
    expect(weekday.fhir[0].timing?.repeat?.dayOfWeek).toEqual(["mon"]);
    expect(getDosageCondition(weekday.fhir[0])).toBeUndefined();
    const after = parsePublicSig("Take 1 tablet after dialysis.");
    expect(after.meta.canonical.clauses[0].schedule?.activityTiming?.[0].relation).toBe("after");
    expect(getDosageCondition(after.fhir[0])).toBeUndefined();
    const warning = parsePublicSig("Take 1 tablet daily. Do not drive on dialysis days.");
    expect(getDosageCondition(warning.fhir[0])).toBeUndefined();
    expect(warning.fhir[0].timing?.repeat?.frequency).toBe(1);
  });

  it("keeps the day condition on the independently specified evening dose", () => {
    const source = "Take 1 tablet at 08:00 for 7 days. Take half a tablet at 20:00 for 7 days only on dialysis days.";
    const parsed = parsePublicSig(source);
    expect(parsed.fhir).toHaveLength(2);
    expect(getDosageCondition(parsed.fhir[0])).toBeUndefined();
    expect(getDosageCondition(parsed.fhir[1])).toMatchObject({ kind: "text" });
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const on = (value: boolean) => nextDueDoses(dosage, {
        orderedAt: "2026-11-02T00:00:00+07:00", from: "2026-11-02T00:00:00+07:00",
        timeZone: "Asia/Bangkok", evaluateCondition: () => value, limit: 4
      }).filter(stamp => stamp.startsWith("2026-11-02")).map(stamp => stamp.slice(11,16));
      expect(on(false)).toEqual(["08:00"]);
      expect(on(true)).toEqual(["08:00", "20:00"]);
    }
  });
});


describe("standard instruction terminology", () => {
  it.each([
    ["doctor", "158965000"], ["household-spoon", "303514007"],
    ["applicator", "408101000"], ["inhaler", "334980009"], ["spacer", "464036000"],
    ["medication-tablet", "732936001"], ["medication-capsule", "732937005"],
    ["cream", "385099005"], ["ointment", "385101003"], ["gel", "385100002"],
    ["patch", "733005001"], ["open-wound", "59091005"],
    ["drinking-activity", "30953006"], ["exercise", "256235009"],
    ["swimming", "20461001"], ["bathing", "129002005"], ["sweating", "415691001"],
    ["intercourse", "364316005"], ["morning", "73775008"], ["noon", "71997007"],
    ["afternoon", "422133006"], ["evening", "3157002"], ["night", "2546009"],
    ["bedtime", "21029003"], ["gently", "418449005"], ["immediacy", "88694003"],
    ["transdermal-patch", "466056002"], ["small_amount", "769398002"],
    ["overnight", "255270004"], ["application", "129425003"],
    ["medication-administration", "18629005"], ["drink-product", "226465004"],
    ["alcoholic-beverage", "53527002"], ["ethanol", "419442005"]
  ])("uses the standard concept without a duplicate local coding: %s", (name, code) => {
    const concept = getMedicationInstructionConcept(name)!;
    expect(concept.code).toBe(name);
    expect(getMedicationInstructionConcept(code, "http://snomed.info/sct")?.code).toBe(name);
    expect(getMedicationInstructionConcept(code, "http://example.test/unrelated")).toBeUndefined();
    const codings = medicationInstructionConceptCodings(concept);
    expect(codings).toContainEqual(
      expect.objectContaining({ system: "http://snomed.info/sct", code })
    );
    expect(codings.every(value => value.system !== "urn:ezmedicationinput:CodeSystem:medication-instruction-concept")).toBe(true);
    expect(buildMedicationInstructionConceptCodeSystem().concept
      .some(value => value.code === name)).toBe(false);
  });

  it.each([
    ["administer", "418283001"], ["use", "419385000"], ["place", "421066005"],
    ["shampoo", "420606003"], ["sprinkle", "422219000"], ["stop", "421286000"],
    ["complete-course", "420604000"], ["remove", "129303008"], ["replace", "282089006"],
    ["measure", "129266000"], ["cut", "360314001"], ["nebulize", "56251003"],
    ["rinse_mouth", "59611000087105"], ["call", "420942008"],
    ["soak", "42691000"],
    ["consult", "129430004"]
  ])("uses the standard action without changing the grammar identity: %s", (name, code) => {
    const action = getMedicationInstructionAction(name)!;
    expect(action.code).toBe(name);
    expect(medicationInstructionActionCodings(action)).toEqual([
      expect.objectContaining({ system: "http://snomed.info/sct", code })
    ]);
    expect(buildMedicationInstructionActionCodeSystem().concept
      .some(value => value.code === name)).toBe(false);
  });


  it("keeps the local withhold-administration predicate while retaining the SNOMED hold fragment", () => {
    const definition = getMedicationInstructionAction("withhold-administration")!;
    expect(medicationInstructionActionCodings(definition)).toEqual([
      expect.objectContaining({
        system: "urn:ezmedicationinput:CodeSystem:medication-instruction-action",
        code: "withhold-administration"
      })
    ]);
    expect(definition.semanticComponents).toContainEqual(expect.objectContaining({
      role: "operation",
      coding: expect.objectContaining({ system: "http://snomed.info/sct", code: "421139008" })
    }));
    expect(buildMedicationInstructionActionCodeSystem().concept.some(
      item => item.code === "withhold-administration"
    )).toBe(true);
  });

  it("uses mapped external action codes directly while retaining caller-supplied additional codes", () => {
    const apply = getMedicationInstructionAction("apply")!;
    expect(medicationInstructionActionCodings(apply))
      .toEqual(apply.externalCodings);
    expect(buildMedicationInstructionActionCodeSystem().concept
      .some(value => value.code === "apply")).toBe(false);
    const first = { system: "http://snomed.info/sct", code: "417924000" };
    const second = { system: "http://snomed.info/sct", code: "738991002" };
    expect(medicationInstructionActionCodings({
      ...apply, coding: first, externalCodings: [second]
    })).toEqual([expect.objectContaining(first), expect.objectContaining(second)]);
  });

  it("uses the standard open-wound site and nebulization method in ordinary dosage output", () => {
    const topical = parsePublicSig("Apply 1 g cream to open wounds BID");
    expect(topical.fhir[0].site?.coding).toContainEqual(expect.objectContaining({
      system: "http://snomed.info/sct", code: "59091005"
    }));
    const nebulized = parsePublicSig("Nebulize 2 mL BID");
    expect(nebulized.fhir[0].method?.coding).toContainEqual(expect.objectContaining({
      system: "http://snomed.info/sct", code: "56251003"
    }));
    expect(nebulized.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "mL" });
    expect(nebulized.fhir[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
  });

  it("codes a generic patch as a presentation unit, and explicitly transdermal patches as devices", () => {
    const generic = parseInstructionActions("Remove patch")[0];
    const specialized = parseInstructionActions("Remove transdermal patch")[0];
    expect(generic.args.find(arg => arg.conceptId === "patch")?.coding).toMatchObject({
      system: "http://snomed.info/sct", code: "733005001"
    });
    expect(specialized.args.find(arg => arg.conceptId === "transdermal-patch")?.coding)
      .toMatchObject({ system: "http://snomed.info/sct", code: "466056002" });
    expect(getMedicationInstructionConcept("patch")?.aliases).not.toContain("transdermal patch");
    expect(generic.args.some(arg => arg.coding?.code === "466056002")).toBe(false);
    const restored = parseInstructionGraphExtension([
      buildInstructionGraphExtension({
        sourceText: "Remove transdermal patch", actions: [specialized]
      })!
    ])!;
    expect(restored.actions[0].args.find(arg => arg.conceptId === "transdermal-patch")?.coding)
      .toMatchObject({ system: "http://snomed.info/sct", code: "466056002" });
  });

  it("does not conflate explicitly named ethanol and alcoholic beverages with ambiguous alcohol", () => {
    const beverage = parseInstructionActions("Avoid alcoholic beverages")[0];
    const ethanol = parseInstructionActions("Use ethanol")[0];
    expect(beverage?.args.find(arg => arg.conceptId === "alcoholic-beverage")?.coding)
      .toMatchObject({ system: "http://snomed.info/sct", code: "53527002" });
    expect(ethanol?.args.find(arg => arg.conceptId === "ethanol")?.coding)
      .toMatchObject({ system: "http://snomed.info/sct", code: "419442005" });
    expect(getMedicationInstructionConcept("alcohol")?.coding).toBeUndefined();
  });

  it("does not replace a general hold action with a medication-withholding code", () => {
    const frame = parseInstructionActions("Hold breath for 10 seconds")[0];
    expect(frame.predicate.lemma).toBe("hold");
    expect(frame.predicate.codings?.some(coding => coding.code === "421139008")).toBe(false);
    expect(getMedicationInstructionConcept("patch")?.coding?.code).not.toBe("385114002");
  });

  it.each([
    ["Remove the applicator", "remove", "129303008", "applicator", "408101000"],
    ["Call doctor", "call", "420942008", "doctor", "158965000"],
    ["Measure 1 cm ribbon cream", "measure", "129266000", "cream", "385099005"],
    ["Replace the patch", "replace", "282089006", "patch", "733005001"]
  ])("retains standard action and object codings through the graph wire format: %s",
      (source, verb, actionCode, noun, objectCode) => {
    const graph = parseSig(source).meta.canonical.clauses[0].instructionGraph!;
    const reloaded = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
    for (const candidate of [graph, reloaded]) {
      const action = candidate.actions.find(value => value.predicate.lemma === verb)!;
      expect(action.predicate.codings).toContainEqual(expect.objectContaining({
        system: "http://snomed.info/sct", code: actionCode
      }));
      expect(action.args.find(arg => arg.conceptId === noun)?.coding).toMatchObject({
        system: "http://snomed.info/sct", code: objectCode
      });
    }
    expect(realizeInstructionGraph(reloaded, "en")).toBe(realizeInstructionGraph(graph, "en"));
    expect(realizeInstructionGraph(reloaded, "th")).toBe(realizeInstructionGraph(graph, "th"));
  });
});


describe("continuation directive ownership", () => {
  it.each([
    "If symptoms continue, consult doctor",
    "If symptoms CONTINUE, consult doctor",
    "Consult doctor if symptoms continue",
    "1 tab PO QD; if symptoms continue, consult doctor"
  ])("keeps symptom persistence out of medication actions: %s", source => {
    const frames = parseInstructionActions(source);
    expect(frames.some(frame => frame.predicate.lemma === "continue-treatment")).toBe(false);
    expect(frames.some(frame => frame.predicate.lemma === "consult")).toBe(true);
    const parsed = parsePublicSig(source);
    expect(parsed.longText).not.toContain("continue taking medication");
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["Continue", "Continue treatment", "Take 1 tab daily; then continue", "Do not continue"])(
    "retains a continuation directive: %s", source => {
      expect(parseInstructionActions(source).some(frame =>
        frame.predicate.lemma === "continue-treatment")).toBe(true);
    }
  );
});


describe("composed instruction concepts", () => {
  it.each([
    ["Drink plenty of water", "plenty-of-water", "11713004", "plenty"],
    ["Replace new patch", "new_patch", "733005001", "new"],
    ["Rinse with clean water", "clean_water", "11713004", "clean"],
    ["Avoid other medications", "other-medications", "763158003", "other"]
  ])("preserves independently coded constituents of %s", (source, concept, headCode, qualifier) => {
    const parsed = parsePublicSig(source);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    const arg = graph.actions.flatMap(frame => frame.args).find(value => value.conceptId === concept)!;
    expect(arg).toBeDefined();
    expect(arg.coding).toBeUndefined();
    expect(arg.codings ?? []).toEqual([]);
    expect(arg.components).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "head", coding: expect.objectContaining({
        system: "http://snomed.info/sct", code: headCode
      }) }),
      expect.objectContaining({ text: qualifier })
    ]));
    expect(buildMedicationInstructionConceptCodeSystem().concept.some(value => value.code === concept)).toBe(false);
    for (const dosage of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      const restored = parseInstructionGraphExtension(dosage.extension)!;
      const copy = restored.actions.flatMap(frame => frame.args).find(value => value.conceptId === concept)!;
      expect(copy.components).toEqual(JSON.parse(JSON.stringify(arg.components)));
      expect(copy.text).toBe(arg.text);
      expect(realizeInstructionGraph(restored, "en")).toBe(realizeInstructionGraph(graph, "en"));
      expect(realizeInstructionGraph(restored, "th")).toBe(realizeInstructionGraph(graph, "th"));
    }
    if (concept === "plenty-of-water") {
      expect(arg.quantity?.value).toBeUndefined();
      expect(arg.components?.find(value => value.role === "amount")?.coding).toBeUndefined();
    }
  });

  it("reuses internal constituent definitions and preserves an explicitly supplied expression as one coding", () => {
    const first = getInternalInstructionConcept("new_patch")!;
    expect(getInternalInstructionConcept("new_patch")).toBe(first);
    const publicValue = getMedicationInstructionConcept("new_patch");
    expect(publicValue).toEqual(first);
    expect(Object.isFrozen(first)).toBe(false);
    expect(getMedicationInstructionConcept("new_patch")?.components?.[0].coding?.code).toBe("733005001");
    const expression = "22253000:363698007=(78883009:272741003=24028007)";
    const frames = parseInstructionActions("Avoid toe discomfort", 0, {
      instructionConceptMap: {
        "toe discomfort": { code: "toe-discomfort", role: AdviceArgumentRole.Object,
          coding: { system: "http://snomed.info/sct", code: expression },
          components: [{ role: "head", text: "pain", coding: { system: "http://snomed.info/sct", code: "22253000" } }]
        }
      }
    });
    const graph = { sourceText: "Avoid toe discomfort", actions: frames };
    const restored = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
    expect(restored.actions[0].args[0].coding?.code).toBe(expression);
    expect(restored.actions[0].args[0].components?.[0].coding?.code).toBe("22253000");
  });
});


describe("field-matched international medication terminology", () => {
  const edqm = "http://standardterms.edqm.eu";
  it.each([
    ["medication-tablet", "15054000"],
    ["medication-capsule", "15012000"],
    ["patch", "15036000"],
    ["bottle", "30008000"],
    ["applicator", "30002000"],
    ["inhaler", "30026500"]
  ])("preserves standard EDQM equivalence alongside existing SNOMED: %s", (name, code) => {
    const concept = getMedicationInstructionConcept(name)!;
    const codings = medicationInstructionConceptCodings(concept);
    expect(codings[0]?.system).toBe("http://snomed.info/sct");
    expect(codings).toContainEqual(expect.objectContaining({ system: edqm, code }));
    expect(getMedicationInstructionConcept(code, edqm)?.code).toBe(name);
    codings[1]!.code = "edited";
    expect(medicationInstructionConceptCodings(getMedicationInstructionConcept(name)!)[1]?.code).toBe(code);
    expect(buildMedicationInstructionConceptCodeSystem().concept.some(value => value.code === name)).toBe(false);
  });

  it.each([
    ["Use the applicator", "applicator", "30002000"],
    ["Shake the bottle before use", "bottle", "30008000"],
    ["Clean the inhaler", "inhaler", "30026500"],
    ["Replace patch", "patch", "15036000"]
  ])("retains correctly typed EDQM device/unit coding across R5 storage: %s", (source, conceptId, code) => {
    const parsed = parsePublicSig(source);
    const graph = parsed.meta.canonical.clauses[0]?.instructionGraph!;
    const arg = graph.actions.flatMap(action => action.args).find(value => value.conceptId === conceptId);
    expect(arg?.codings).toContainEqual(expect.objectContaining({ system: edqm, code }));
    const reopened = parseInstructionGraphExtension(toFhirR5Dosages(parsed.fhirNext)[0].extension)!;
    const copied = reopened.actions.flatMap(action => action.args).find(value => value.conceptId === conceptId);
    expect(copied?.codings).toContainEqual(expect.objectContaining({ system: edqm, code }));
  });

  it("maps exact eye-drop administration activity as a procedure, not an eye-drop container", () => {
    const concept = getMedicationInstructionConcept("eye_drop_administration")!;
    expect(medicationInstructionConceptCodings(concept)).toEqual([
      expect.objectContaining({ system: "http://snomed.info/sct", code: "225698005" })
    ]);
    expect(concept.role).toBe(AdviceArgumentRole.Activity);
  });
});


describe("HL7 entity handling as exact composed instructions", () => {
  const system = "http://terminology.hl7.org/CodeSystem/v3-EntityHandling";
  it.each([
    "Shake before use",
    "Shake well before use",
    "Shake the bottle before use",
    "เขย่าก่อนใช้"
  ])("codes the actual preparation instruction, not just its verb: %s", source => {
    const parsed = parsePublicSig(source);
    const code = { system, code: "SBU" };
    const dosage = parsed.fhir[0];
    expect(dosage.additionalInstruction).toContainEqual(expect.objectContaining({
      coding: expect.arrayContaining([expect.objectContaining(code)])
    }));
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions.some(action => action.predicate.lemma === "shake" &&
      action.relation === "before" && action.args.some(arg => arg.conceptId === "use"))).toBe(true);
    const saved = toFhirR5Dosages(parsed.fhirNext)[0];
    expect(saved.additionalInstruction).toContainEqual(expect.objectContaining({
      coding: expect.arrayContaining([expect.objectContaining(code)])
    }));
    expect(fromFhirDosage(saved).meta.canonical.clauses[0].additionalInstructions)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ coding: expect.objectContaining(code) })
      ]));
  });
  it("keeps the actual shake timing relation in both output languages", () => {
    const result = parsePublicSig("Shake after use");
    expect(result.meta.canonical.clauses[0].instructionGraph?.actions[0]?.relation).toBe("after");
    expect(result.longText).toContain("Shake after use");
    expect(formatSig(result.fhir[0], "long", { locale: "th" })).toContain("หลังใช้");
  });

  it.each([
    "Shake",
    "Shake after use",
    "Shake before first use",
    "Do not shake",
    "Do not shake before use",
    "Remain upright for 30 minutes",
    "Keep bottle upright"
  ])("does not invent the entity-handling instruction for %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.fhir.flatMap(dosage => dosage.additionalInstruction?.flatMap(
      entry => entry.coding ?? []) ?? []).some(coding =>
      coding.system === system && coding.code === "SBU")).toBe(false);
  });
});


describe("HL7 product handling instructions", () => {
  it.each([
    ["protect-from-light", "Protect from light", "PRTL", "Protect from Light", "เก็บให้พ้นแสง"],
    ["store-dry", "Store in a dry place", "DRY", "dry", "เก็บในที่แห้ง"],
    ["store-upright", "Store upright", "UPR", "upright", "เก็บภาชนะในแนวตั้ง"],
    ["refrigerate-4-8", "Refrigerate at 4-8°C", "REF", "Refrigerated temperature", "เก็บที่อุณหภูมิ 4-8 องศาเซลเซียส"]
  ] as const)("keeps HL7 coding.display distinct from the clinician-facing %s action", (
    actionCode, source, code, display, thai
  ) => {
    const definition = getMedicationInstructionAction(actionCode)!;
    expect(definition.display).toBe(source);
    expect(definition.i18n?.th).toBe(thai);
    expect(definition.coding).toMatchObject({
      system: "http://terminology.hl7.org/CodeSystem/v3-EntityHandling", code, display
    });
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0]?.instructionGraph?.actions.some(frame =>
      frame.predicate.lemma === actionCode &&
      frame.predicate.codings?.some(coding => coding.system === definition.coding?.system &&
        coding.code === code && coding.display === display)
    )).toBe(true);
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.additionalInstruction?.flatMap(value => value.coding ?? []))
        .toContainEqual(expect.objectContaining({
          system: definition.coding?.system, code, display
        }));
      expect(row.text?.toLowerCase()).toContain(source.toLowerCase());
    }
  });

  it.each([
    ["Do not shake", "PSA", "do not shake", "Do not shake", "ห้ามเขย่า"],
    ["Protect from light", "PRTL", "Protect from Light", "Protect from light", "เก็บให้พ้นแสง"],
    ["Keep in a dry environment", "DRY", "dry", "Store in a dry place", "เก็บในที่แห้ง"],
    ["Keep bottle upright", "UPR", "upright", "Store upright", "เก็บภาชนะในแนวตั้ง"],
    ["Refrigerate at 4-8°C", "REF", "Refrigerated temperature", "Refrigerate at 4-8°C", "เก็บที่อุณหภูมิ 4-8 องศาเซลเซียส"]
  ])("matches the authoritative HL7 EntityHandling Coding.display for %s", (source, code, display, original, thai) => {
    const dosages = parsePublicSig(source).fhir;
    const relevant = dosages.flatMap(row => row.additionalInstruction ?? [])
      .find(instruction => instruction.coding?.some(coding =>
        coding.system === "http://terminology.hl7.org/CodeSystem/v3-EntityHandling" && coding.code === code
      ));
    expect(relevant).toBeDefined();
    expect(relevant?.coding).toContainEqual(expect.objectContaining({ code, display }));
    expect(relevant?.text).toBe(original);
    const definition = adviceRulesSource.rules.find(rule => rule.definition.code === code)?.definition;
    expect(definition?.thai).toBe(thai);
    expect(definition?.text).toBe(original);
  });

  it.each([
    ["Do not shake", "PSA"],
    ["Protect from light", "PRTL"],
    ["Keep in a dry environment", "DRY"],
    ["Keep bottle upright", "UPR"],
    ["Refrigerate at 4-8°C", "REF"]
  ])("preserves the exact handling meaning of %s", (source, code) => {
    const parsed = parsePublicSig(source);
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.additionalInstruction?.some(instruction => instruction.coding?.some(coding =>
        coding.system === "http://terminology.hl7.org/CodeSystem/v3-EntityHandling" && coding.code === code
      ))).toBe(true);
    }
  });

  it("does not turn patient positioning, site care, or a different temperature into product-handling codes", () => {
    for (const source of ["Remain upright after taking", "Keep ear dry", "Refrigerate at 2-8°C", "Shake before use"]) {
      const codes = parsePublicSig(source).fhir.flatMap(row =>
        row.additionalInstruction?.flatMap(instruction => instruction.coding?.map(coding => coding.code) ?? []) ?? []);
      expect(codes.some(code => ["UPR", "DRY", "REF", "PSA"].includes(code ?? ""))).toBe(false);
    }
  });
});


describe("standards-first instruction relationships and event referents", () => {
  it.each([
    [AdviceRelation.With, "421463005"],
    [AdviceRelation.Before, "421718005"],
    [AdviceRelation.During, "421994004"],
    [AdviceRelation.Then, "421067001"],
    [AdviceRelation.Until, "421548005"],
    [AdviceRelation.If, "421803000"],
    [AdviceRelation.When, "420974001"],
    [AdviceRelation.To, "421035004"]
  ])("encodes %s with its exact SNOMED dosing-fragment coding", (kind, code) => {
    const graph = {
      sourceText: "use",
      actions: [{
        force: AdviceForce.Instruction, relation: kind,
        predicate: { lemma: "use" },
        args: [{ role: AdviceArgumentRole.Activity, relation: kind, text: "use" }],
        span: { start: 0, end: 3 }, sourceText: "use"
      }],
      relations: [{ kind, toActionIndex: 0 }]
    };
    const extension = buildInstructionGraphExtension(graph)!;
    const action = extension.extension?.find(child => child.url === "action")!;
    const argument = action.extension?.find(child => child.url === "argument")!;
    const edge = extension.extension?.find(child => child.url === "graphRelation")!;
    for (const [entry, field] of [[action, "relation"], [argument, "relation"], [edge, "kind"]] as const) {
      expect(entry.extension?.find(part => part.url === field + "Coding")?.valueCoding)
        .toMatchObject({ system: "http://snomed.info/sct", code });
      expect(entry.extension?.some(part => part.url === field)).not.toBe(true);
    }
    const reopened = parseInstructionGraphExtension([extension])!;
    expect(reopened.actions[0]?.relation).toBe(kind);
    expect(reopened.actions[0]?.args[0]?.relation).toBe(kind);
    expect(reopened.relations?.[0]?.kind).toBe(kind);
  });

  it("codes broken-skin as a clinical finding component, not an anatomical site structure", () => {
    const concept = getMedicationInstructionConcept("broken-skin")!;
    expect(concept.components?.[0]?.coding).toMatchObject({
      system: "http://snomed.info/sct",
      code: "247442005", display: "Broken skin (disorder)"
    });
    expect(concept.coding).toBeUndefined();
    expect(medicationInstructionConceptCodings(concept)).toEqual([]);
  });

  it.each([AdviceRelation.Before, AdviceRelation.After])(
    "uses HL7 %s only for actual linked actions", (relation) => {
    const action = {
      force: AdviceForce.Instruction, predicate: { lemma: "use" },
      args: [], span: { start: 0, end: 3 }, sourceText: "use"
    };
    const graph = {
      actions: [action, { ...action, span: { start: 10, end: 13 } }],
      relations: [{ kind: relation, fromActionIndex: 0, toActionIndex: 1 }]
    };
    const extension = buildInstructionGraphExtension(graph)!;
    const kind = extension.extension?.find(entry => entry.url === "graphRelation")
      ?.extension?.find(entry => entry.url === "kindCoding")?.valueCoding;
    expect(kind).toMatchObject({
      system: "http://hl7.org/fhir/action-relationship-type", code: relation
    });
    expect(parseInstructionGraphExtension([extension])?.relations).toEqual(
      graph.relations.map(entry => ({ ...entry, sourceKindCoding: kind }))
    );

    const independent = buildInstructionGraphExtension({
      actions: [{ ...action, relation }]
    })!;
    const embedded = independent.extension?.find(entry => entry.url === "action");
    if (relation === AdviceRelation.Before) {
      expect(embedded?.extension?.find(entry => entry.url === "relationCoding")?.valueCoding)
        .toMatchObject({ system: "http://snomed.info/sct", code: "421718005" });
    } else {
      expect(embedded?.extension?.find(entry => entry.url === "relationCoding")?.valueCoding)
        .toMatchObject({ system: "http://snomed.info/sct", code: "255234002" });
    }
  });

  it("keeps non-equivalent English relations as typed local structures", () => {
    const extension = buildInstructionGraphExtension({
      actions: [{ force: AdviceForce.Instruction, relation: AdviceRelation.Unless,
        predicate: { lemma: "hold" }, args: [], span: { start: 0, end: 4 }, sourceText: "hold" }]
    })!;
    const relation = extension.extension?.find(child => child.url === "action")
      ?.extension?.find(child => child.url === "relation");
    expect(relation?.valueCode).toBe("unless");
    expect(parseInstructionGraphExtension([extension])?.actions[0]?.relation)
      .toBe(AdviceRelation.Unless);
  });

  it.each([
    ["each-dose", 2], ["each-injection", 2], ["each-use", 2],
    ["each-administration", 2], ["first-use", 2],
    ["after-first-administration", 2], ["before_first_use", 3]
  ] as const)(
    "persists compositional SNOMED qualifiers instead of a made-up whole-phrase coding for %s",
    (conceptId, componentCount) => {
      const concept = getMedicationInstructionConcept(conceptId)!;
      expect(concept.components?.length).toBe(componentCount);
      expect(concept.components?.every(part => part.coding?.system === "http://snomed.info/sct"))
        .toBe(true);
      expect(medicationInstructionConceptCodings(concept)).toEqual([]);
      const graph = {
        actions: [{
          force: AdviceForce.Instruction, predicate: { lemma: "use" },
          args: [{ role: AdviceArgumentRole.Activity, text: concept.display,
            conceptId, components: concept.components }],
          span: { start: 0, end: 3 }, sourceText: "use"
        }]
      };
      const restored = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
      expect(restored.actions[0]?.args[0]?.components).toEqual(concept.components);
    }
  );
});


describe("preserve complete local codes alongside standard constituents", () => {
  it("keeps a full bottle-tip coding and its standard-coded head through strict R5", () => {
    const parsed = parsePublicSig("Wipe bottle tip after each use");
    const original = parsed.items[0].meta.canonical.clauses[0]?.instructionGraph?.actions[0]!;
    const restored = fromFhirDosage(toFhirR5Dosages(parsed.fhirNext)[0])
      .meta.normalized.instructionGraph?.actions[0]!;
    for (const action of [original, restored]) {
      expect(action.predicate.codings).toContainEqual(expect.objectContaining({
        system: "urn:ezmedicationinput:CodeSystem:medication-instruction-action",
        code: "wipe"
      }));
      const tip = action.args.find(arg => arg.conceptId === "bottle-tip")!;
      expect(tip.coding).toMatchObject({
        system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
        code: "bottle-tip"
      });
      expect(tip.components?.[0].coding).toMatchObject({
        system: "http://snomed.info/sct", code: "68276009"
      });
    }
    expect(buildMedicationInstructionConceptCodeSystem().concept)
      .toContainEqual(expect.objectContaining({ code: "bottle-tip" }));
  });

  it("keeps the coded swallowed-whole instruction even with accompanying water", () => {
    const parsed = parsePublicSig("Do not chew the capsule. Swallow whole with water.");
    for (const dosage of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(dosage.additionalInstruction?.flatMap(row => row.coding?.map(c => c.code) ?? []))
        .toContain("418693002");
    }
  });
});


describe("authoritative occlusive topical route and complete technique", () => {
  it("adds the whole technique while retaining route, method, dressing, and local action codings", () => {
    const parsed = parsePublicSig("Apply ointment then cover with occlusive dressing");
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.route?.coding).toEqual(expect.arrayContaining([
        expect.objectContaining({ system: "http://snomed.info/sct", code: "6064005" }),
        expect.objectContaining({ system: "http://terminology.hl7.org/CodeSystem/v3-RouteOfAdministration",
          code: "OCDRESTA" })
      ]));
      expect(row.method?.coding).toEqual(expect.arrayContaining([
        expect.objectContaining({ system: "http://snomed.info/sct", code: "738991002" }),
        expect.objectContaining({ system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
          code: "C38286" }),
        expect.objectContaining({ system: "http://snomed.info/sct",
          code: "447056002" })
      ]));
      const action = fromFhirDosage(row).meta.normalized.instructionGraph?.actions
        .find(item => item.predicate.lemma === "cover");
      expect(action?.predicate.codings).toContainEqual(expect.objectContaining({
        system: "urn:ezmedicationinput:CodeSystem:medication-instruction-action", code: "cover"
      }));
      const dressing = action?.args.find(arg => arg.conceptId === "occlusive_dressing");
      expect(dressing?.codings).toEqual(expect.arrayContaining([
        expect.objectContaining({
          system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
          code: "occlusive_dressing"
        }),
        expect.objectContaining({ system: "https://www.nlm.nih.gov/mesh", code: "D009779" })
      ]));
      expect(dressing?.components?.[0]?.coding?.code).toBe("333453004");
    }
    for (const source of [
      "Do not cover ointment with occlusive dressing",
      "Take 1 tablet and cover with occlusive dressing"
    ]) {
      const dosage = parsePublicSig(source).fhir[0];
      expect(dosage.route?.coding?.some(c => c.code === "OCDRESTA")).not.toBe(true);
      expect(dosage.method?.coding?.some(c => c.code === "C38286")).not.toBe(true);
    }
  });
});

describe("selected optional action meaning", () => {
  it("keeps optional covering distinct from an unconditional occlusive administration technique", () => {
    const source = "Apply ointment; may cover with occlusive dressing";
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    const graph = clause.instructionGraph!;
    expect(clause.prn?.enabled).not.toBe(true);
    expect(graph.actions).toHaveLength(1);
    expect(graph.actions[0]).toMatchObject({
      modality: "may", predicate: { lemma: "cover", realizer: "object-amount-material" },
      span: { start: 16, end: 49 }, sourceText: "may cover with occlusive dressing"
    });
    expect(graph.actions[0].args[0]).toMatchObject({
      role: AdviceArgumentRole.Material, conceptId: "occlusive_dressing",
      components: [{ coding: { code: "333453004" } }, { text: "occlusive" }]
    });
    expect(clause.additionalInstructions?.[0].frames?.[0].args).toEqual(graph.actions[0].args);
    const lexical = parseInstructionActions(source).find(action => action.predicate.lemma === "cover")!;
    const selected = clause.additionalInstructions![0].frames![0];
    for (const candidates of [[lexical, selected], [selected, lexical]]) {
      const composed = buildInstructionGraph(source, { ...clause, additionalInstructions: [] },
        undefined, undefined, { frames: candidates })!;
      expect(composed.actions).toHaveLength(1);
      expect(composed.actions[0]).toMatchObject({ modality: "may", span: { start: 16, end: 49 },
        predicate: { lemma: "cover", realizer: "object-amount-material" } });
      expect(composed.actions[0].args).toEqual(lexical.args);
    }
    const native = parsed.meta.canonical.course!;
    expect(formatSig(native, "long", { locale: "en" })).toBe(
      "Apply the medication topically. May cover with an occlusive dressing.");
    expect(formatSig(native, "long", { locale: "th" })).toBe("ทา. อาจปิดคลุมด้วยแผ่นปิดแบบทึบ.");
    for (const input of [native, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const snapshot = JSON.stringify(input);
      const imported = importCanonicalCourse(input);
      expect(imported.stages[0].administrations[0].syntax?.additionalInstructions?.[0].frames?.[0])
        .toMatchObject({ modality: "may", span: { start: 16, end: 49 },
          predicate: { lemma: "cover", realizer: "object-amount-material" } });
      expect(imported.instruction).toBe(source);
      expect(formatSig(input, "long", { locale: "en", instructionTextMode: "normalized" }))
        .toBe("Apply the medication topically. May cover with an occlusive dressing.");
      expect(formatSig(input, "long", { locale: "th", instructionTextMode: "normalized" }))
        .toBe("ทา. อาจปิดคลุมด้วยแผ่นปิดแบบทึบ.");
      const projected = projectCanonicalCourse(imported);
      for (const row of [projected.fhir[0], toFhirR5Dosages(projected.fhirNext)[0]]) {
        expect(row.additionalInstruction).toHaveLength(1);
        expect(row.additionalInstruction?.[0].text).toBe("May cover with an occlusive dressing");
        expect(deserializeCanonicalContext(row).additionalInstructions?.[0].frames?.[0])
          .toMatchObject({ modality: "may", span: { start: 16, end: 49 }, predicate: { lemma: "cover" } });
        expect(row.route?.coding?.map(coding => coding.code)).toEqual(["6064005"]);
        expect(row.method?.coding?.map(coding => coding.code)).toEqual(["738991002"]);
        expect(row.asNeeded).not.toBe(true);
        const actions = fromFhirDosage(row).meta.normalized.instructionGraph?.actions;
        expect(actions).toHaveLength(1);
        expect(actions?.[0]).toMatchObject({ modality: "may", predicate: { lemma: "cover" },
          sourceText: "may cover with occlusive dressing" });
        expect(actions?.[0].args[0].codings).toContainEqual(expect.objectContaining({
          system: "https://www.nlm.nih.gov/mesh", code: "D009779"
        }));
      }
      expect(JSON.stringify(input)).toBe(snapshot);
    }
  });

  it("preserves an independently supplied patient instruction beside a selected ordered program", () => {
    const source = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. " +
      "Skip the drops in the left eye on Mondays. Skip the drops in the right eye on Fridays. May cause drowsiness.";
    const parsed = parsePublicSig(source);
    const patientInstruction = "Use the independent clinic schedule.";
    const current = JSON.parse(JSON.stringify(parsed.fhir)) as FhirDosage[];
    const row = current.find(value => value.additionalInstruction?.length === 3)!;
    row.patientInstruction = patientInstruction;
    row._patientInstruction = { id: "independent-patient-instruction" };
    const before = JSON.stringify(current);
    const projected = projectCanonicalCourse(importCanonicalCourse(current));
    for (const input of [current, JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const projection = projectCanonicalCourse(importCanonicalCourse(input));
      const selected = projection.fhir.find(value => value.additionalInstruction?.length === 3)!;
      expect(selected.patientInstruction).toBe(patientInstruction);
      expect(selected._patientInstruction).toEqual({ id: "independent-patient-instruction" });
      expect(toFhirR5Dosages(projection.fhirNext).find(value => value.additionalInstruction?.length === 3)?.patientInstruction)
        .toBe(patientInstruction);
      for (const locale of ["en", "th"] as const) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(patientInstruction);
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "roundtrip" })).toContain(patientInstruction);
    }
    expect(JSON.stringify(current)).toBe(before);
  });

  it.each([
    ["Shake well then measure 5 mL with a dosing syringe.",
      "Shake well then measure 5 mL with a dosing syringe", ["shake", "measure"]],
    ["Wipe the lesion then wait 5 minutes then rinse.",
      "Wipe the lesion then wait 5 minutes then rinse", ["wipe", "wait", "rinse"]]
  ])("preserves every procedure step in the standard patient instruction: %s", (source, patientInstruction, lemmas) => {
    const parsed = parsePublicSig(source as string), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const inputBefore = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages.flatMap(stage => stage.administrations)[0];
      expect(member.patientInstruction).toBe(patientInstruction);
      expect(member.syntax?.instructionGraph?.actions.map(frame => frame.predicate.lemma)).toEqual(lemmas);
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir[0].patientInstruction).toBe(patientInstruction);
      expect(projected.fhirNext.step?.[0]?.component?.[0]?.patientInstruction).toBe(patientInstruction);
      expect(toFhirR5Dosages(JSON.parse(JSON.stringify(projected.fhirNext)))[0].patientInstruction)
        .toBe(patientInstruction);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["Apply ointment then cover with occlusive dressing if instructed", "if instructed"],
    ["Take 1 tablet at 08:00 daily for 2 days; hold the morning dose unless you are able to swallow; call the clinic.",
      "only if you are able to swallow"],
    ["Remove contact lenses before instilling eye drops", "before instilling eye drops"]
  ])("retains uncovered conditional or temporal program meaning: %s", (source, qualifier) => {
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain(qualifier);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.some(member => Boolean(member.patientInstruction))).toBe(true);
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps incomplete instruction ranges and distinct typed occurrences outside graph ownership", () => {
    const source = "Instill 1 drop in the left eye daily. Skip the drops in the left eye on Mondays.";
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses.find(value => value.additionalInstructions?.some(
      instruction => instruction.frames?.some(frame => frame.predicate.lemma === "withhold-administration")
    ))!;
    const instruction = clause.additionalInstructions!.find(value => value.frames?.some(
      frame => frame.predicate.lemma === "withhold-administration"
    ))!;
    const graph = clause.instructionGraph!;
    const render = (value: CanonicalAdditionalInstructionExpr) => formatCanonicalClause(
      { ...clause, additionalInstructions: [value] }, "long", { locale: "en" }, { realizationMode: "normalized" });
    expect(render(instruction).match(/(?:Skip|Withhold)\b/gu)).toHaveLength(1);
    const frame = instruction.frames![0];
    const opaqueText = `${instruction.text}; follow the supplied clinic card`;
    const partial: CanonicalAdditionalInstructionExpr = {
      text: opaqueText, frames: [frame], evidence: [{
        rule: "selected-partial-instruction", lexicalCategory: "instruction", spans: [{
          start: frame.span.start, end: frame.span.start + opaqueText.length, text: opaqueText
        }]
      }]
    };
    const rendered = render(partial);
    expect(rendered).toContain("follow the supplied clinic card");
    expect(rendered.match(/(?:Skip|Withhold)\b/gu)).toHaveLength(1);
    const other = { ...frame, span: { start: frame.span.end + 1, end: frame.span.end + 1 + frame.sourceText.length } };
    const selected: CanonicalAdditionalInstructionExpr = {
      text: frame.sourceText, frames: [other], evidence: [{
        rule: "independent-selected-instruction", lexicalCategory: "instruction", spans: [{
          ...other.span, text: other.sourceText
        }]
      }]
    };
    expect(render(selected).match(/(?:Skip|Withhold)\b/gu)).toHaveLength(2);
    for (const distinct of [
      { ...frame, force: AdviceForce.Caution },
      { ...frame, predicate: { ...frame.predicate, codings: [{ system: "urn:clinic:actions", code: "independent" }] } },
      { ...frame, predicate: { ...frame.predicate, display: "Clinic-selected holding instruction" } },
      { ...frame, predicate: { ...frame.predicate, i18n: { en: "Clinic-selected holding instruction" } } }
    ]) expect(render({ ...instruction, frames: [distinct] }).match(/(?:Skip|Withhold)\b/gu)).toHaveLength(2);
    expect(clause.instructionGraph).toBe(graph);
  });

  it("retains advice annotations and the code-only template beside an uncoded selected frame", () => {
    const source = "Apply ointment; may cover with occlusive dressing";
    const native = parsePublicSig(source).meta.canonical.course!;
    const supplied = {
      id: "optional-cover", text: "May cover with an occlusive dressing",
      _text: { id: "authored-text" },
      coding: [{ system: "urn:clinic:labels", display: "Optional dressing",
        extension: [{ url: "urn:clinic:label-note", valueString: "reviewed" }] }],
      extension: [{ id: "advice-note", url: "urn:clinic:advice-note", valueString: "retain" }]
    };
    const coded = { id: "independent-coded-advice", coding: [{
      system: "http://terminology.hl7.org/CodeSystem/v3-EntityHandling", code: "PSA",
      _code: { id: "coded-identity" }
    }], extension: [{ url: "urn:clinic:coded-note", valueString: "retain" }] };
    native.stages[0].administrations[0].additionalInstructions = [supplied, coded];
    const before = JSON.stringify(native);
    const initial = projectCanonicalCourse(native);
    for (const input of [JSON.parse(JSON.stringify(initial.fhir)), JSON.parse(JSON.stringify(initial.fhirNext))]) {
      const snapshot = JSON.stringify(input);
      const imported = importCanonicalCourse(input);
      const selected = imported.stages[0].administrations[0].syntax?.additionalInstructions;
      expect(selected?.[0].frames?.[0]).toMatchObject({ modality: "may", predicate: { lemma: "cover" } });
      expect(selected?.[1].frames?.[0]).toMatchObject({ polarity: "negate", predicate: { lemma: "shake" } });
      const projected = projectCanonicalCourse(imported);
      for (const row of [projected.fhir[0], toFhirR5Dosages(projected.fhirNext)[0]]) {
        expect(row.additionalInstruction).toHaveLength(2);
        expect(row.additionalInstruction?.[0]).toMatchObject({
          id: supplied.id, text: supplied.text, _text: supplied._text, coding: supplied.coding
        });
        expect(row.additionalInstruction?.[0].extension).toContainEqual(supplied.extension[0]);
        expect(row.additionalInstruction?.[0].extension?.filter(field =>
          field.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph")).toHaveLength(1);
        const carrier = row.additionalInstruction?.[0].extension?.find(field =>
          field.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph");
        expect(carrier?.extension?.map(field => field.url)).toEqual(["action"]);
        expect(row.additionalInstruction?.[1]).toEqual(coded);
        expect(formatSig(row, "long", { locale: "en", instructionTextMode: "normalized" }))
          .toBe("Apply the medication topically. May cover with an occlusive dressing. Do not shake.");
      }
      expect(JSON.stringify(input)).toBe(snapshot);
    }
    expect(JSON.stringify(native)).toBe(before);
  });
});

describe("qualified composite technique ownership", () => {
  it("keeps a modal continuation inside its existing descriptive complement", () => {
    const source = "Causes drowsiness which may continue the next day.";
    expect(parseInstructionActions(source).some(frame => frame.predicate.lemma === "continue-treatment")).toBe(false);
    for (const source of ["May continue", "Wait 1 hour then may continue"]) {
      const frames = parseInstructionActions(source);
      const continuation = frames.find(frame => frame.predicate.lemma === "continue-treatment");
      expect(continuation).toMatchObject({ modality: "may", force: AdviceForce.Warning });
      expect(continuation?.sourceText.toLowerCase()).toBe("may continue");
    }
  });

  it.each(["may", "can", "might", "could"])("retains the registered %s action prefix as an optional warning", modality => {
    const source = `${modality} cover with occlusive dressing`;
    const [frame] = parseInstructionActions(source);
    expect(frame).toMatchObject({ modality, force: AdviceForce.Warning,
      predicate: { lemma: "cover" }, span: { start: 0, end: source.length } });
    expect(frame.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Material,
      conceptId: "occlusive_dressing" }));
  });

  it("uses the registered lexer provider for an optional action prefix", () => {
    const original = getMedicationLexerLocalePack("en");
    registerMedicationLexerLocalePack({ locale: "en", apply: (tokens, input) =>
      (original?.apply(tokens, input) ?? tokens).map((token, index) => token.lower === "clinicmay"
        ? { ...token, index, canonical: "may" } : { ...token, index }) });
    try {
      const source = "clinicmay cover with occlusive dressing";
      const [frame] = parseInstructionActions(source);
      expect(frame).toMatchObject({ modality: "may", force: AdviceForce.Warning,
        predicate: { lemma: "cover" }, span: { start: 0, end: source.length }, sourceText: source });
      expect(realizeInstructionAction(frame, "en")).toBe("May cover with an occlusive dressing");
      expect(realizeInstructionAction(frame, "th")).toBe("อาจปิดคลุมด้วยแผ่นปิดแบบทึบ");
    } finally {
      registerMedicationLexerLocalePack(original ?? { locale: "en", apply: tokens =>
        tokens.map((token, index) => ({ ...token, index })) });
    }
  });

  it.each([
    ["Swish 10 mL mouthwash, then spit out if nauseated", undefined,
      "Swish 10 mL; then spit out if nauseated."],
    ["Swish 10 mL mouthwash, then may spit out", "may",
      "Swish 10 mL; then may spit out."]
  ])("preserves the selected qualification without an unconditional route: %s", (source, modality, english) => {
    const parsed = parsePublicSig(source!);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["swish", "spit"]);
    expect(graph.actions[1].modality).toBe(modality);
    if (modality) expect(graph.actions[1].force).toBe(AdviceForce.Warning);
    else expect(graph.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.If, toActionIndex: 1, text: "if nauseated"
    }));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const snapshot = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", instructionTextMode: "normalized" })).toBe(english);
      const thai = formatSig(input, "long", { locale: "th", instructionTextMode: "normalized" });
      if (modality) expect(thai).toBe("กลั้วปาก 10 มิลลิลิตร จากนั้นอาจบ้วนทิ้ง.");
      else expect(thai).toContain("if nauseated");
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      for (const row of [projected.fhir[0], toFhirR5Dosages(projected.fhirNext)[0]]) {
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 10, unit: "mL" });
        expect(row.asNeeded).not.toBe(true);
        expect(row.route?.coding?.some(coding => ["SWISHSPIT", "C38302"].includes(coding.code ?? ""))).not.toBe(true);
        const recovered = fromFhirDosage(row).meta.normalized.instructionGraph!;
        expect(recovered.actions[1].modality).toBe(modality);
        if (!modality) expect(recovered.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: 1 }));
      }
      expect(JSON.stringify(input)).toBe(snapshot);
    }
  });

  it("requires an unqualified typed Cover action for the complete topical technique", () => {
    const source = "Apply ointment then cover with occlusive dressing if instructed";
    const cover = parseInstructionActions("cover with occlusive dressing")[0];
    const graph = buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en",
      actions: [cover], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if instructed" }] })!;
    const row: FhirDosage = { text: source,
      route: { coding: [{ system: "http://snomed.info/sct", code: "6064005" }] },
      method: { coding: [{ system: "http://snomed.info/sct", code: "738991002" }] }, extension: [graph] };
    const native = importCanonicalCourse([row]);
    const initial = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(initial.fhir)), JSON.parse(JSON.stringify(initial.fhirNext))]) {
      const snapshot = JSON.stringify(input);
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      for (const output of [projected.fhir[0], toFhirR5Dosages(projected.fhirNext)[0]]) {
        expect(output.route?.coding?.map(coding => coding.code)).toEqual(["6064005"]);
        expect(output.method?.coding?.map(coding => coding.code)).toEqual(["738991002"]);
        expect(output.asNeeded).not.toBe(true);
        expect(formatSig(output, "long", { locale: "en", instructionTextMode: "normalized" })).toContain("if instructed");
      }
      expect(JSON.stringify(input)).toBe(snapshot);
    }
  });

  it("keeps ordinary unqualified and conditional advice at its existing wire owner", () => {
    const source = "Take 1 tablet once daily. Do not crush. Do not chew. Do not drive if dizzy.";
    const parsed = parsePublicSig(source);
    const instructions = parsed.meta.canonical.clauses[0].additionalInstructions ?? [];
    const driveRow = instructions.findIndex(instruction => instruction.frames?.some(frame => frame.predicate.lemma === "drive"));
    expect(driveRow).toBeGreaterThanOrEqual(0);
    const selected = instructions[driveRow].frames!.find(frame => frame.predicate.lemma === "drive")!;
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(row.additionalInstruction?.length).toBe(instructions.length);
      const owned = parseInstructionGraphExtension(row.additionalInstruction![driveRow].extension ?? []);
      expect(owned?.actions).toHaveLength(1);
      expect(JSON.parse(JSON.stringify(owned!.actions[0].predicate))).toEqual({
        ...JSON.parse(JSON.stringify(selected.predicate)),
        codings: selected.predicate.codings!.map(coding => ({ ...coding, _display: { extension: [{
          url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
            { url: "lang", valueCode: "th" }, { url: "content", valueString: "ขับรถ" }
          ]
        }] } }))
      });
      expect(owned!.actions[0]).toMatchObject({ args: selected.args,
        polarity: selected.polarity, span: selected.span, sourceText: selected.sourceText });
      expect(owned!.actions[0].modality).toBe(selected.modality);
      expect(owned!.coverage?.complete).not.toBe(true);
      expect(owned!.relations ?? []).toHaveLength(0);
      const graph = parseInstructionGraphExtension(row.extension ?? [])!;
      const driveIndex = graph.actions.findIndex(frame => frame.predicate.lemma === "drive");
      expect(graph.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: driveIndex })
      ]));
      for (const [index, instruction] of instructions.entries()) {
        if (!instruction.coding?.code) continue;
        expect(row.additionalInstruction![index]).toMatchObject({ text: instruction.text,
          coding: [expect.objectContaining({ code: instruction.coding.code })] });
      }
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});

describe("standard coded oromucosal swish-and-swallow technique", () => {
  it("adds the complete liquid technique without changing the original swallow method", () => {
    const parsed = parsePublicSig("Swish 10 mL nystatin then swallow");
    expect(instructionGraphAdministrationTechnique(parsed.meta.canonical.clauses[0])?.route?.text)
      .toBe("Swish and swallow, oromucosal");
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.route?.coding).toEqual(expect.arrayContaining([
        expect.objectContaining({ system: "http://snomed.info/sct", code: "26643006" }),
        expect.objectContaining({
          system: "http://terminology.hl7.org/CodeSystem/v3-RouteOfAdministration",
          code: "SWISHSWAL"
        }),
        expect.objectContaining({
          system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
          code: "C38303"
        })
      ]));
      expect(row.method?.coding).toContainEqual(
        expect.objectContaining({ system: "http://snomed.info/sct", code: "738995006" })
      );
      expect(row.doseAndRate?.[0]?.doseQuantity?.value).toBe(10);
      expect(row.route?.text).toBe("by mouth");
      expect(fromFhirDosage(row).meta.normalized.instructionGraph?.actions
        .map(action => action.predicate.lemma)).toEqual(["swish", "swallow"]);
    }
    for (const source of [
      "Swish 5mL and swallow the tablet",
      "Take 1 tablet then swish 5mL and swallow",
      "Swish 5mL then spit and swallow",
      "Swish 5mL then spit"
    ]) {
      expect(parsePublicSig(source).fhir[0]?.route?.coding
        ?.some(coding => coding.code === "SWISHSWAL")).not.toBe(true);
    }
  });
});

describe("standard coded oromucosal swish-and-spit technique", () => {
  it("preserves both technique codes and the typed local instructions, excluding swallow or negated actions", () => {
    const parsed = parsePublicSig("Swish 10 mL for 30 seconds and spit out");
    expect(instructionGraphAdministrationTechnique(parsed.meta.canonical.clauses[0])?.route?.text)
      .toBe("swish and spit, oromucosal");
    for (const row of [parsed.fhir[0], toFhirR5Dosages(parsed.fhirNext)[0]]) {
      expect(row.route?.coding).toEqual(expect.arrayContaining([
        expect.objectContaining({
          system: "http://terminology.hl7.org/CodeSystem/v3-RouteOfAdministration",
          code: "SWISHSPIT"
        }),
        expect.objectContaining({
          system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl",
          code: "C38302"
        })
      ]));
      const actions = fromFhirDosage(row).meta.normalized.instructionGraph?.actions;
      expect(actions?.map(action => action.predicate.lemma)).toEqual(["swish", "spit"]);
      expect(actions?.find(action => action.predicate.lemma === "spit")
        ?.predicate.codings).toContainEqual(expect.objectContaining({
          system: "urn:ezmedicationinput:CodeSystem:medication-instruction-action",
          code: "spit"
        }));
    }
    for (const source of ["swish 10mL then swallow", "Gargle 10 mL then spit",
      "Do not swish and spit",
      "Take 1 tablet and swish 5 mL mouthwash then spit",
      "Apply 5 mL lotion then swish and spit"]) {
      const route = parsePublicSig(source).fhir[0]?.route;
      expect(route?.coding?.some(coding => coding.code === "SWISHSPIT")).not.toBe(true);
    }
  });
});


describe("qualified quantities keep their meaning in action graph realization", () => {
  it.each([
    ["approximately ", "~", "approximately ", "ประมาณ "],
    ["at least ", ">=", "at least ", "อย่างน้อย "],
    ["at most ", "<=", "at most ", "ไม่เกิน "],
    ["more than ", ">", "more than ", "มากกว่า "],
    ["less than ", "<", "less than ", "น้อยกว่า "],
    ["~", "~", "approximately ", "ประมาณ "],
    [">=", ">=", "at least ", "อย่างน้อย "],
    ["<=", "<=", "at most ", "ไม่เกิน "]
  ] as const)("retains %s on the primary rich amount through source, graph and FHIR", (prefix, comparator, en, th) => {
    const source = `squeeze ${prefix}1 cm ribbon cream onto each spot`;
    for (const [locale, expected] of [["en", en], ["th", th]] as const) {
      const parsed = parsePublicSig(source, { locale });
      const clause = parsed.meta.canonical.clauses[0];
      expect(clause.dose).toMatchObject({ value: 1, unit: "cm ribbon", comparator });
      const graph = clause.instructionGraph!;
      const action = graph.actions.find(value => value.predicate.lemma === "squeeze")!;
      const quantity = action.args.find(value => value.role === AdviceArgumentRole.Amount)?.quantity;
      expect(quantity).toMatchObject({ value: 1, unit: "cm ribbon", comparator });
      const qualifiedAmount = expected + (locale === "th" ? "1 ซม." : "1 cm ribbon");
      expect(parsed.longText).toContain(qualifiedAmount);
      expect(parsed.longText).toContain(locale === "th" ? "ครีม" : "cream");
      expect(parsed.longText).toContain(locale === "th" ? "จุดที่มีอาการ" : "spot");
      expect(clause.rawText).toBe(source);
      const extension = buildInstructionGraphExtension(graph)!;
      expect(JSON.stringify(extension)).toContain("http://ema.europa.eu/fhir/extension/comparator");
      const restored = parseInstructionGraphExtension([JSON.parse(JSON.stringify(extension))])!;
      expect(restored.actions.find(value => value.predicate.lemma === "squeeze")?.args
        .find(value => value.role === AdviceArgumentRole.Amount)?.quantity?.comparator).toBe(comparator);
      expect(realizeInstructionAction(restored.actions.find(value => value.predicate.lemma === "squeeze")!, locale))
        .toContain(qualifiedAmount);
      expect(fromFhirDosage(parsed.fhir[0], { locale }).longText).toContain(qualifiedAmount);
    }
  });

  it("retains qualifiers on dose-defining action arguments and does not confuse AT MOST with a location", () => {
    for (const [prefix, comparator, expected] of [
      ["approximately ", "~", "ประมาณ "],
      ["at most ", "<=", "ไม่เกิน "],
      [">=", ">=", "อย่างน้อย "]
    ] as const) {
      const source = `Dissolve ${prefix}2 tablets in water`;
      const parsed = parsePublicSig(source, { locale: "th" });
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 2, unit: "tab", comparator });
      expect(parsed.longText).toContain(`${expected}2`);
      expect(parsed.longText).toContain("น้ำ");
      expect(getQuantityComparator(parsed.fhirNext.step[0].component[0].doseAndRate?.[0].doseQuantity)).toBe(comparator);
    }
  });

  it.each([
    { comparator: "~" as const }, { comparator: "<=" as const },
    { value: 2 }, { unit: "g" }, { range: { low: 1, high: 2 } }
  ])("does not replay a stale graph quantity over the canonical edit %j", (edit) => {
    const parsed = parsePublicSig("squeeze 1 cm ribbon cream onto each spot");
    const clause = structuredClone(parsed.meta.canonical.clauses[0]);
    const graph = clause.instructionGraph!;
    // A structured saved graph may declare its primary span. Both selectors
    // must honor canonical editing, regardless of which display mode is used.
    graph.primaryAdministrationSpan = { ...graph.actions[0].span };
    expect(instructionGraphRichPrimaryAction(clause)).toBeDefined();
    expect(instructionGraphRoundTripPrimaryAction(clause)).toBeDefined();
    const source = JSON.stringify(graph);
    const edited = { ...clause, dose: { ...clause.dose!, ...edit } };
    // Raw source replay is disallowed, but the selected rich event still owns
    // its material and target when its display copy uses the edited quantity.
    const rich = instructionGraphRichPrimaryAction(edited)!;
    expect(rich).toBe(graph.actions[0]);
    expect(instructionGraphRoundTripPrimaryAction(edited)).toBeUndefined();
    const current = realizeRichPrimaryWithCanonicalDose(rich, edited, "en");
    expect(current).toContain("cream");
    expect(current).toContain("each spot");
    if ("value" in edit) expect(current).toMatch(/^Squeeze 2 cm /u);
    if ("unit" in edit) expect(current).toMatch(/^Squeeze 1 g /u);
    if ("range" in edit) expect(current).toMatch(/^Squeeze 1-2 cm /u);
    expect(JSON.stringify(graph)).toBe(source);
    if ("comparator" in edit) {
      const roundtrip = formatCanonicalClause(edited, "long", { locale: "en" }, {
        realizationMode: "roundtrip"
      });
      expect(roundtrip).toContain(edit.comparator === "~" ? "approximately 1" : "at most 1");
      expect(roundtrip).toContain("cream");
      expect(roundtrip).toContain("each spot");
      expect(roundtrip).not.toContain("Squeeze 1 cm ribbon");
      const thai = formatCanonicalClause(edited, "long", resolveSigLocalization("th"), {
        realizationMode: "roundtrip"
      });
      expect(thai).toContain(edit.comparator === "~" ? "ประมาณ 1" : "ไม่เกิน 1");
      expect(thai).toContain("ครีม");
      expect(thai).not.toContain("บีบครีม 1 ซม.");
      expect(JSON.stringify(graph)).toBe(source);
    }
    // The retained graph still owns its original source dose.
    expect(graph.actions[0].args.find(value =>
      value.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(1);
  });
});


describe("source-owned action amounts remain editable across the whole graph", () => {
  it.each([
    ["Dissolve 2 tablets in water and drink 5 mL", 3, ["water", "drink 5 mL"], ["2 tablets"]],
    ["Take 1 tablet of amoxicillin, drink 5 mL", 2, ["amoxicillin", "drink 5 mL"], ["1 tablet"]],
    ["Take 1 tablet, then take 2 tablets", 2, ["take 2 tablets"], ["Take 1 tablet"]],
    ["Dissolve 2 tablets in water, stir, then drink", 3, ["water", "stir", "drink"], ["2 tablets"]]
  ] as const)(
    "replaces only the primary dose without erasing independent actions: %s",
    (source, editedDose, retained, removed) => {
      const graph = { sourceText: source, sourceLocale: "en",
        actions: parseInstructionActions(source) };
      expect(graph.actions.length).toBeGreaterThan(1);
      const clause = structuredClone(parsePublicSig("Take 1 tablet").meta.canonical.clauses[0]);
      clause.dose = { value: editedDose, unit: "tab" };
      const snapshot = JSON.stringify(graph);
      expect(instructionGraphSourceConflictsWithDose({ ...clause, instructionGraph: graph })).toBe(true);
      for (const locale of ["en", "th"]) for (const mode of [false, true]) {
        const text = realizeInstructionGraph(graph, locale, {
          omitCanonicalAdministration: clause,
          preferSourceText: mode, roundtripSafe: mode
        })!;
        for (const phrase of retained) {
          if (locale === "en") expect(text.toLowerCase()).toContain(phrase.toLowerCase());
          else {
            const expected: Record<string, RegExp> = {
              water: /น้ำ/, "drink 5 mL": /ดื่ม\s*5\s*มิลลิลิตร/,
              amoxicillin: /amoxicillin/, "take 2 tablets": /รับประทาน\s*2\s*เม็ด/,
              stir: /คน/, drink: /ดื่ม/
            };
            expect(text).toMatch(expected[phrase]);
          }
        }
        if (source.startsWith("Dissolve"))
          expect(text.toLowerCase()).toContain(locale === "en" ? "dissolve" : "ละลาย");
        for (const phrase of removed) {
          expect(text.toLowerCase()).not.toContain(phrase.toLowerCase());
          const oldDose = /\b(\d+) tablets?\b/iu.exec(phrase)?.[1];
          if (locale === "th" && oldDose)
            expect(text).not.toMatch(new RegExp("(?:^|[^0-9.,+-])" + oldDose + "\\s*เม็ด", "u"));
        }
      }
      expect(JSON.stringify(graph)).toBe(snapshot);
      // The later, independently authored amount remains in its source graph.
      if (source.includes("5 mL")) expect(graph.actions.at(-1)?.args.some(arg =>
        arg.role === AdviceArgumentRole.Amount && arg.quantity?.value === 5)).toBe(true);
    }
  );

  it("does not confuse a later identical-unit amount with an edited primary amount", () => {
    const source = "Take 1 tablet, then take 2 tablets";
    const actions = parseInstructionActions(source);
    const clause = { ...parsePublicSig("Take 2 tablets").meta.canonical.clauses[0] };
    clause.dose = { value: 2, unit: "tab" };
    const graph = { sourceText: source, sourceLocale: "en", actions };
    const text = realizeInstructionGraph(graph, "en", {
      omitCanonicalAdministration: clause, preferSourceText: true
    })!;
    expect(text).not.toContain("Take 1 tablet");
    expect(text).toContain("take 2 tablets");
    expect(instructionGraphSourceConflictsWithDose({
      ...clause, instructionGraph: graph
    })).toBe(true);
    // An explicit primary span may instead identify the later action.
    const last = actions[1];
    graph.actions = actions;
    const targeted = { ...graph, primaryAdministrationSpan: { ...last.span } };
    const editedClause = { ...clause, dose: { value: 3, unit: "tab" } };
    const selected = realizeInstructionGraph(targeted, "en", {
      omitCanonicalAdministration: editedClause
    })!;
    expect(selected).toContain("Take 1 tablet");
    expect(selected).not.toMatch(/take 2 tablets/iu);
  });

  it("does not treat a later independent dose as a mismatch when the primary is unchanged", () => {
    const source = "Take 1 tablet, then drink 5 mL";
    const graph = { sourceText: source, sourceLocale: "en",
      actions: parseInstructionActions(source) };
    const clause = parsePublicSig("Take 1 tablet").meta.canonical.clauses[0];
    expect(instructionGraphSourceConflictsWithDose({
      ...clause, instructionGraph: graph
    })).toBe(false);
    const text = realizeInstructionGraph(graph, "en", {
      omitCanonicalAdministration: clause, preferSourceText: true
    })!;
    expect(text).toContain("drink 5 mL");
  });

  it("retains an untranslated drug name without reviving a superseded dose in Thai", () => {
    const source = "Take 1 tablet of amoxicillin, drink 5 mL";
    const graph = { sourceText: source, sourceLocale: "en",
      actions: parseInstructionActions(source) };
    const clause = parsePublicSig("Take 2 tablets").meta.canonical.clauses[0];
    const original = JSON.stringify(graph);
    const text = realizeInstructionGraph(graph, "th", {
      omitCanonicalAdministration: clause, preferSourceText: true
    })!;
    expect(text).toContain("amoxicillin");
    expect(text).not.toContain("1 tablet");
    expect(text).toContain("5");
    expect(JSON.stringify(graph)).toBe(original);
  });
});

describe("adversarial independent graph quantity and dose-owner edits", () => {
  it.each([
    ["Dissolve 2 tablets in 100 mL water, wait 5 minutes, then drink",
      3, "tab", ["100 mL", "5 minutes", "water"], ["2 tablets"]],
    ["Dissolve 2 tablets in 100 mL solvent",
      3, "tab", ["100 mL", "solvent"], ["2 tablets"]],
    ["Swish 10 mL for 5 minutes",
      11, "mL", ["5 minutes"], ["10 mL"]],
    ["Take 1 tablet, then drink 5 mL",
      3, "mL", ["drink 5 mL"], ["1 tablet"]],
    ["Take 1 tablet, then take 2 tablets",
      3, "tab", ["take 2 tablets"], ["Take 1 tablet"]]
  ] as const)("preserves separately quantified arguments after editing the primary amount: %s",
    (source, amount, unit, retained, removed) => {
      const parsed = parsePublicSig(source);
      const clause = { ...parsed.meta.canonical.clauses[0] };
      const graph = clause.instructionGraph?.actions.length
        ? clause.instructionGraph
        : { sourceText: source, sourceLocale: "en",
          actions: parseInstructionActions(source) };
      const saved = JSON.stringify(graph);
      clause.dose = { value: amount, unit };
      const editedPublic = source.startsWith("Dissolve") ? JSON.parse(JSON.stringify(parsed.fhirNext)) : undefined;
      if (editedPublic) editedPublic.step[0].component[0].doseAndRate[0].doseQuantity.value = amount;
      for (const locale of ["en", "th"] as const) {
        const rendered = realizeInstructionGraph(graph, locale, {
          omitCanonicalAdministration: clause, preferSourceText: true
        }) ?? "";
        const long = formatCanonicalClause({ ...clause, instructionGraph: graph },
          "long", resolveSigLocalization(locale), {
            realizationMode: "roundtrip"
          });
        for (const remove of removed) {
          expect(rendered.toLowerCase()).not.toContain(remove.toLowerCase());
          expect(long.toLowerCase()).not.toContain(remove.toLowerCase());
        }
        for (const item of retained) if (locale === "en") {
          expect(rendered.toLowerCase()).toContain(item.toLowerCase());
          expect(long.toLowerCase()).toContain(item.toLowerCase());
        }
        if (locale === "th") {
          if (source.includes("100 mL water")) {
            expect(rendered).toContain("100 มิลลิลิตร");
            expect(long).toContain("100 มิลลิลิตร");
          } else if (source.includes("100 mL")) {
            expect(rendered).toMatch(/100 (?:mL|มิลลิลิตร)/u);
            expect(long).toMatch(/100 (?:mL|มิลลิลิตร)/u);
          }
          if (source.includes("5 minutes")) {
            expect(rendered).toContain("5 นาที");
            expect(long).toContain("5 นาที");
          }
        }
        if (source.startsWith("Dissolve")) {
          expect(long).toContain(locale === "en" ? "Dissolve 3 tablets" : "ละลาย3 เม็ด");
          const expected = source.includes("water")
            ? locale === "en"
              ? "Dissolve 3 tablets in 100 mL water; then wait 5 minutes. Drink the medication orally."
              : "ละลาย3 เม็ดในน้ำ 100 มิลลิลิตร จากนั้นรอ 5 นาที. ดื่ม."
            : locale === "en" ? "Dissolve 3 tablets in 100 mL solvent." : "ละลาย3 เม็ดในsolvent 100 มิลลิลิตร.";
          const originalPublic = JSON.stringify(editedPublic);
          expect(formatSig(editedPublic, "long", { locale, realizationMode: "roundtrip" })).toBe(expected);
          expect(JSON.stringify(editedPublic)).toBe(originalPublic);
        } else expect(long).toContain(String(amount));
        if (source === "Take 1 tablet, then drink 5 mL") {
          expect(long).toMatch(locale === "en" ? /Take 3 mL/u : /(?:รับประทาน|ใช้ยา) 3 มิลลิลิตร/u);
          expect(long).toContain(locale === "en" ? "5 mL" : "5 มิลลิลิตร");
        }
      }
      expect(JSON.stringify(graph)).toBe(saved);
      // An independent mixing Substance/Duration never inherits the
      // changed tablet dose or loses its original numeric quantity.
      if (source.includes("100 mL")) expect(graph.actions.some(action =>
        action.args.some(arg => arg.quantity?.value === 100))).toBe(true);
      if (source.includes("5 minutes")) expect(graph.actions.some(action =>
        action.args.some(arg => arg.quantity?.value === 5 &&
          arg.role === AdviceArgumentRole.Duration))).toBe(true);
    }
  );

  it("preserves the dose-defining preparation when the primary administration span is a later verb", () => {
    const source = "Dissolve 2 tablets in 100 mL water, wait 5 minutes, then drink";
    const parsed = parsePublicSig(source);
    const clause = structuredClone(parsed.meta.canonical.clauses[0]);
    const graph = clause.instructionGraph!;
    expect(graph.primaryAdministrationSpan).toMatchObject({ start: 57, end: 62 });
    const original = JSON.stringify(graph);
    clause.dose = { value: 3, unit: "tab" };
    for (const locale of ["en", "th"] as const) {
      const display = formatCanonicalClause(clause, "long",
        resolveSigLocalization(locale), { realizationMode: "roundtrip" });
      expect(display).toContain(locale === "en" ? "Dissolve 3 tablets" : "ละลาย3 เม็ด");
      expect(display).not.toContain("2 tablets");
      expect(display).toContain(locale === "en" ? "100 mL" : "100 มิลลิลิตร");
      expect(display).toContain(locale === "en" ? "5 minutes" : "5 นาที");
    }
    expect(JSON.stringify(graph)).toBe(original);
  });

  it("does not assign an edited unit to a later independent matching-unit action", () => {
    const source = "Take 1 tablet, then drink 5 mL";
    const graph = { sourceText: source, sourceLocale: "en",
      actions: parseInstructionActions(source) };
    const clause = { ...parsePublicSig("Take 3 mL").meta.canonical.clauses[0] };
    clause.dose = { value: 3, unit: "mL" };
    const unchanged = JSON.stringify(graph);
    const text = realizeInstructionGraph(graph, "en", {
      omitCanonicalAdministration: clause, preferSourceText: true
    });
    expect(text).not.toContain("1 tablet");
    expect(text).toContain("drink 5 mL");
    expect(JSON.stringify(graph)).toBe(unchanged);
  });
});

describe("review 17: original action ownership and source quantity mirrors", () => {
  it("removes a superseded Theme quantity, not its medication name or independent mixing volume", () => {
    const source = "Dissolve 2 tablets of amoxicillin in 100 mL water";
    const parsed = parsePublicSig(source);
    const clause = { ...parsed.meta.canonical.clauses[0] };
    const graph = clause.instructionGraph!;
    const sourceGraph = JSON.stringify(graph);
    const original = graph.actions[0];
    expect(original.args.some(arg => arg.role === AdviceArgumentRole.Theme &&
      arg.quantity?.value === 2 && arg.text?.includes("amoxicillin"))).toBe(true);
    expect(original.args.some(arg => arg.role === AdviceArgumentRole.Substance &&
      arg.quantity?.value === 100)).toBe(true);
    clause.dose = { value: 3, unit: "tab" };
    for (const locale of ["en", "th"]) {
      const realized = realizeInstructionGraph(graph, locale, {
        omitCanonicalAdministration: clause, preferSourceText: true
      })!;
      expect(realized).toContain("amoxicillin");
      expect(realized).not.toContain("2 tablets");
      expect(realized).not.toContain("2 เม็ด");
      expect(realized).toContain("100");
      const formatted = formatCanonicalClause(clause, "long",
        resolveSigLocalization(locale), { realizationMode: "roundtrip" });
      expect(formatted).toContain("3");
      expect(formatted).not.toContain("2 tablets");
      expect(formatted).toContain("amoxicillin");
      expect(formatted).toContain("100");
    }
    expect(JSON.stringify(graph)).toBe(sourceGraph);
  });

  it("retains the original dose action when both method and unit are edited on a spanless graph", () => {
    const source = "Take 1 tablet, then drink 100 mL water";
    const graph = { sourceText: source, sourceLocale: "en",
      actions: parseInstructionActions(source) };
    expect(graph.actions).toHaveLength(2);
    const saved = JSON.stringify(graph);
    const clause = { ...parsePublicSig("Take 1 tablet").meta.canonical.clauses[0] };
    const changed = parsePublicSig("Drink 5 mL").meta.canonical.clauses[0];
    clause.dose = changed.dose;
    clause.method = changed.method;
    for (const locale of ["en", "th"]) {
      const display = realizeInstructionGraph(graph, locale, {
        omitCanonicalAdministration: clause, preferSourceText: true
      })!;
      expect(display).not.toContain("1 tablet");
      expect(display).toContain("100");
      const complete = formatCanonicalClause({
        ...clause, instructionGraph: graph
      }, "long", resolveSigLocalization(locale), {
        realizationMode: "roundtrip"
      });
      expect(complete).not.toContain("1 tablet");
      expect(complete).toContain("5");
      expect(complete).toContain("100");
    }
    expect(JSON.stringify(graph)).toBe(saved);
    expect(graph.actions[1].args.some(arg =>
      arg.role === AdviceArgumentRole.Amount && arg.quantity?.value === 100)).toBe(true);
  });
});


describe("review 18: comparator-only graph quantities remain editable", () => {
  it.each(["~", "<", "<=", ">", ">="] as const)(
    "round-trips a partial source-backed %s Quantity without inventing a number",
    comparator => {
      const parsed = parsePublicSig("Dissolve 2 tablets in water, then drink");
      const sourceGraph = parsed.meta.canonical.clauses[0].instructionGraph!;
      const before = JSON.stringify(sourceGraph);
      const graph = JSON.parse(before) as typeof sourceGraph;
      const action = graph.actions.find(value => value.predicate.lemma === "dissolve")!;
      const amount = action.args.find(arg => arg.role === AdviceArgumentRole.Amount)!;
      const sourceText = graph.sourceText;
      const text = amount.text;
      amount.quantity = { comparator };
      const encoded = buildInstructionGraphExtension(graph)!;
      const reimported = parseInstructionGraphExtension([encoded])!;
      const restored = reimported.actions.find(value =>
        value.predicate.lemma === "dissolve")!.args.find(arg =>
        arg.role === AdviceArgumentRole.Amount)!;
      expect(restored.quantity).toEqual({ comparator });
      expect(restored.quantity?.value).toBeUndefined();
      expect(restored.text).toBe(text);
      expect(reimported.sourceText).toBe(sourceText);
      expect(parseInstructionGraphExtension([JSON.parse(JSON.stringify(encoded))])
        ?.actions.find(value => value.predicate.lemma === "dissolve")
        ?.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
        .toEqual({ comparator });
      expect(JSON.stringify(sourceGraph)).toBe(before);
    }
  );

  it("does not drop a known qualifier when an amount has a partial unit but no value", () => {
    const sourceGraph = parsePublicSig("Dissolve 2 tablets in water, then drink")
      .meta.canonical.clauses[0].instructionGraph!;
    const before = JSON.stringify(sourceGraph);
    const graph = JSON.parse(before) as typeof sourceGraph;
    const amount = graph.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Amount)!;
    amount.quantity = { unit: "mg", comparator: "~" };
    const restored = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
    expect(restored.actions[0].args.find(arg =>
      arg.role === AdviceArgumentRole.Amount)?.quantity).toEqual({
        unit: "mg", comparator: "~"
      });
    expect(restored.sourceText).toBe(graph.sourceText);
    expect(JSON.stringify(sourceGraph)).toBe(before);
  });
});

describe("review 20: edited canonical administration cannot steal an independent action", () => {
  it("retains a later source-backed Drink 5 mL when a prior Take 1 tablet is edited to Drink 5 mL", () => {
    const original = "Take 1 tablet, then drink 5 mL";
    const graph = { sourceText: original, sourceLocale: "en",
      actions: parseInstructionActions(original) };
    const unchanged = JSON.stringify(graph);
    const edited = parsePublicSig("Drink 5 mL").meta.canonical.clauses[0];
    expect(edited.dose).toMatchObject({ value: 5, unit: "mL" });
    for (const locale of ["en", "th"]) {
      const display = realizeInstructionGraph(graph, locale, {
        omitCanonicalAdministration: edited, preferSourceText: true
      })!;
      expect(display).toContain("5");
      if (locale === "en") expect(display).toContain("drink 5 mL");
      else expect(display).toContain("ดื่ม");
      expect(display).not.toContain("1 tablet");
      const whole = formatCanonicalClause({
        ...edited, instructionGraph: graph
      }, "long", resolveSigLocalization(locale), {
        realizationMode: "roundtrip"
      });
      const administrations = locale === "en"
        ? whole.match(/drink\s*5\s*mL/giu)
        : whole.match(/ดื่ม\s*5\s*มิลลิลิตร/gu);
      expect(administrations).toHaveLength(2);
      expect(whole).not.toContain("1 tablet");
    }
    expect(JSON.stringify(graph)).toBe(unchanged);
    expect(graph.actions[1].args.some(arg => arg.role === AdviceArgumentRole.Amount &&
      arg.quantity?.value === 5 && arg.quantity?.unit === "mL")).toBe(true);
  });

  it("still omits the true original canonical primary, not an unrelated later dose", () => {
    const original = "Take 1 tablet, then drink 5 mL";
    const graph = { sourceText: original, sourceLocale: "en",
      actions: parseInstructionActions(original) };
    const clause = parsePublicSig("Take 1 tablet").meta.canonical.clauses[0];
    const text = realizeInstructionGraph(graph, "en", {
      omitCanonicalAdministration: clause, preferSourceText: true
    })!;
    expect(text).not.toContain("Take 1 tablet");
    expect(text).toContain("drink 5 mL");

    // An explicit source primary span can identify that the Drink action
    // really was the canonical administration. In that case, only THAT
    // source-backed action is eligible for omission.
    const targeted = {
      ...graph, primaryAdministrationSpan: { ...graph.actions[1].span }
    };
    const drink = parsePublicSig("Drink 5 mL").meta.canonical.clauses[0];
    const realized = realizeInstructionGraph(targeted, "en", {
      omitCanonicalAdministration: drink, preferSourceText: true
    })!;
    expect(realized).toContain("Take 1 tablet");
    expect(realized).not.toContain("drink 5 mL");
    expect(JSON.stringify(graph)).toContain("drink 5 mL");
  });
});


describe("November 16 explicit primary action owner", () => {
  it("omits the selected second administration with unchanged canonical dose", () => {
    const source = "Take 1 tablet, then take 2 tablets";
    const actions = parseInstructionActions(source);
    const clause = parsePublicSig("Take 2 tablets").meta.canonical.clauses[0];
    const graph = { sourceText: source, sourceLocale: "en", actions,
      primaryAdministrationSpan: { ...actions[1].span } };
    const snapshot = JSON.stringify(graph);
    for (const preferSourceText of [false, true]) {
      const text = realizeInstructionGraph(graph, "en", {
        omitCanonicalAdministration: clause, preferSourceText
      }) ?? "";
      expect(text).toContain("Take 1 tablet");
      expect(text.toLowerCase()).not.toContain("take 2 tablets");
    }
    const whole = formatCanonicalClause({ ...clause, instructionGraph: graph },
      "long", resolveSigLocalization("en"), { realizationMode: "roundtrip" });
    expect(whole.toLowerCase().match(/take 2 tablets/g)).toHaveLength(1);
    expect(whole.toLowerCase()).toContain("take 1 tablet");
    expect(JSON.stringify(graph)).toBe(snapshot);
  });
});


describe("November 16 rich amountless primary remains dose-editable", () => {
  it("retains an edited canonical dose beside an amountless rich Drink action in EN/TH", () => {
    const source = "Dissolve 2 tablets in water, then drink slowly";
    const actions = parseInstructionActions(source);
    const drink = actions.find(action => action.predicate.lemma === "drink")!;
    drink.args = [{ role: AdviceArgumentRole.Manner, text: "slowly", normalized: "slowly" }];
    const graph = { sourceText: source, sourceLocale: "en", actions,
      primaryAdministrationSpan: { ...drink.span } };
    const clause = { ...parsePublicSig("Drink 2 tablets").meta.canonical.clauses[0] };
    clause.dose = { value: 3, unit: "tab" };
    clause.instructionGraph = graph;
    expect(instructionGraphRichPrimaryAction(clause)).toBeDefined();
    const original = JSON.stringify(graph);
    for (const locale of ["en", "th"] as const) {
      const text = formatCanonicalClause(clause, "long", resolveSigLocalization(locale));
      expect(text).toContain("3");
      if (locale === "en") expect(text.toLowerCase()).toContain("slowly");
      else expect(text).toContain("เม็ด");
      expect(text).not.toContain("2 tablets");
    }
    expect(JSON.stringify(graph)).toBe(original);
  });
});


describe("review 2026-11-16 19h: incomplete graph quantities do not invent amounts", () => {
  it.each(["en", "th"] as const)(
    "uses recognizable source argument text for a comparator-only quantity in %s", locale => {
      const graph = parseInstructionActions("Dissolve 2 tablets in water, then drink slowly");
      const frame = structuredClone(graph.find(a => a.predicate.lemma === "dissolve")!);
      const amount = frame.args.find(a => a.role === AdviceArgumentRole.Amount)!;
      amount.quantity = { comparator: "<=", unit: "mg" };
      const original = JSON.stringify(frame);
      const realized = realizeInstructionAction(frame, locale);
      expect(realized).not.toMatch(/(?:<=|≤)\s*mg/u);
      // An incomplete edited quantity uses the intact authored argument;
      // retaining its tablet unit is essential even in a Thai realization.
      expect(realized).toContain("2 tablets");
      expect(JSON.stringify(frame)).toBe(original);
    }
  );
});


describe("indexed instruction metadata import",()=>{
  it("keeps first-value ownership, repeated children and externally edited input visible",()=>{
    const source="Dissolve 2 tablets in water, then drink slowly";
    const actions=parseInstructionActions(source);
    const wire=buildInstructionGraphExtension({sourceText:source,sourceLocale:"en",actions})!;
    const first=wire.extension!.find(item=>item.url==="action")!;
    const lemma=first.extension!.find(item=>item.url==="predicateLemma")!;
    const original=lemma.valueString;
    const originalArguments = actions[0].args;
    const authored = [
      { role: AdviceArgumentRole.Theme, text: "2 tablets", quantity: { value: 2, unit: "tab" } },
      { role: AdviceArgumentRole.Substance, text: "water", conceptId: "water",
        coding: { system: "http://snomed.info/sct", code: "11713004" } },
      { role: AdviceArgumentRole.Amount, text: "2 tablets", quantity: { value: 2, unit: "tab" } }
    ];
    expect(originalArguments).toMatchObject(authored);
    expect(parseInstructionGraphExtension([wire])!.actions[0].args).toMatchObject(authored);
    const duplicateWire=structuredClone(wire);
    const duplicateFirst=duplicateWire.extension!.find(item=>item.url==="action")!;
    duplicateFirst.extension!.push({url:"predicateLemma",valueString:"not-the-owner"});
    duplicateFirst.extension!.push({url:"__proto__",valueString:"ordinary unknown metadata"});
    expect(parseInstructionGraphExtension([duplicateWire])?.actions.map(action=>action.predicate.lemma))
      .toEqual(actions.map(action=>action.predicate.lemma));
    // Each external edit is an independent submitted value.
    const editedWire=structuredClone(duplicateWire);
    const editedFirst=editedWire.extension!.find(item=>item.url==="action")!;
    editedFirst.extension!.find(item=>item.url==="predicateLemma")!.valueString="edited-source-action";
    expect(parseInstructionGraphExtension([editedWire])?.actions[0].predicate.lemma).toBe("edited-source-action");
    expect(original).toBe("dissolve");
    expect(parseInstructionGraphExtension([editedWire])?.actions[0].args).toMatchObject(authored);
  });
});


describe("November 17 review: institution dose action owns prior quantitative instruction", () => {
  const options = {
    instructionActionMap: {
      disperse: {
        code: "disperse",
        display: "Disperse",
        semanticClass: "procedure",
        procedural: true,
        acceptsAmount: true,
        definesDose: true,
        argumentParser: "amount-material-destination" as const,
        realizer: "amount-material-destination" as const,
      },
    },
  };
  it("detects the custom earlier amount owner when the final drink action owns the administration", () => {
    const source = "Disperse 2 tablets in water, then drink slowly";
    const parsed = parsePublicSig(source, options);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.instructionGraph?.actions[0]?.predicate.lemma).toBe("disperse");
    expect(clause.instructionGraph?.primaryAdministrationSpan).toEqual({
      start: source.indexOf("drink"), end: source.indexOf("drink") + "drink".length
    });
    const changed = { ...clause, dose: { ...clause.dose!, value: 3 } };
    expect(instructionGraphSourceConflictsWithDose(changed, options)).toBe(true);
    const unchanged = { ...clause, dose: { ...clause.dose!, value: 2 } };
    expect(instructionGraphSourceConflictsWithDose(unchanged, options)).toBe(false);
    for (const locale of ["en", "th"]) {
      const rendered = formatCanonicalClause(changed, "long", resolveSigLocalization(locale), options);
      expect(rendered).not.toContain("Disperse 2 tablets in water, then drink slowly");
      expect(rendered).not.toContain("2 tablets");
      expect(rendered).toContain(locale === "en" ? "3 tablets" : "3 เม็ด");
      expect(rendered).toContain(locale === "en" ? "water" : "น้ำ");
      expect(rendered.toLowerCase()).toContain(locale === "en" ? "drink" : "ดื่ม");
    }
  });
});


describe("PR14 new review: R5 roundtrip source-dose provenance", () => {
  it("retains original HPSG-owned Thai wording for an unchanged parser item", () => {
    const source = "ล้างมือก่อนหยอดตา หยอดตาขวา 1 หยด แล้วหลับตา";
    const parsed = parsePublicSig(source, { locale: "th" });
    const row = parsed.items[0].fhir;
    expect(formatSig(row, "long", { locale: "th", realizationMode: "roundtrip" }))
      .toBe(source);
    expect(row.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  });
  it("checks each freshly submitted external R5 dose against its source", () => {
    const source="ล้างมือก่อนหยอดตา หยอดตาขวา 1 หยด แล้วหลับตา";
    // The authoritative persisted top-level R5 row owns the saved edit
    // fingerprint; per-item parser previews intentionally do not.
    const row=structuredClone(parsePublicSig(source,{locale:"th"}).fhir[0]);
    const show=()=>formatSig(structuredClone(row),"long",{locale:"th",realizationMode:"roundtrip"});
    expect(show()).toBe(source);
    const dose=row.doseAndRate?.[0]?.doseQuantity;
    if(!dose)throw new Error("authored dose missing");
    dose.value=2;
    const changed=show();
    expect(changed).not.toBe(source);
    expect(changed).toMatch(/(?:2|สอง)\s*หยด/u);
    expect(changed).not.toMatch(/(?:1|หนึ่ง)\s*หยด/u);
    dose.value=1;
    expect(show()).toBe(source);
  });

  it("displays a newly introduced dose in an imported amountless Thai R5 row", () => {
    const source = "ผสมน้ำแล้วดื่ม";
    const row = parsePublicSig(source, { locale: "th" }).items[0].fhir;
    const changed = { ...row, doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }] };
    const text = formatSig(changed, "long", { locale: "th", realizationMode: "roundtrip" });
    expect(text).toMatch(/(?:2|สอง)/u);
    expect(text).toMatch(/(?:เม็ด|tablet)/u);
    expect(text).not.toBe(source);
  });
});

describe("PR14 new review: amountless authored source with a later canonical dose",()=>{
  for(const [source,locale] of [
    ["Mix with water then swallow","en"],
    ["ผสมน้ำแล้วดื่ม","th"]
  ] as const){
    it("retains a canonical quantity added to amountless "+locale+" source",()=>{
      const parsed=parsePublicSig(source);
      const clause=parsed.meta.canonical.clauses[0];
      expect(clause.instructionGraph?.actions.length).toBeGreaterThan(0);
      expect(clause.dose?.value).toBeUndefined();
      const edited={...clause,dose:{value:1,unit:"tab"}};
      const output=formatCanonicalClause(edited,"long",resolveSigLocalization(locale),
        {realizationMode:"roundtrip",locale});
      expect(output).not.toBe(source);
      expect(output).toMatch(/(?:1|one|หนึ่ง)/ui);
      expect(output).toMatch(/(?:tablet|tab|เม็ด)/ui);
      expect(instructionGraphSourceConflictsWithDose(edited)).toBe(true);
    });
  }
  it("does not treat an empty dose object as an authored administered quantity",()=>{
    const clause=parsePublicSig("Mix with water then swallow").meta.canonical.clauses[0];
    expect(instructionGraphSourceConflictsWithDose({...clause,dose:{}})).toBe(false);
  });
});


describe("round 27: action heads and complements keep separate quantities", () => {
  it("composes the typed event adjunct after a negated action in both locales", () => {
    const frame = parseInstructionActions("Do not mix with milk before each dose")[0];
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject({
      conceptId: "each-dose", relation: AdviceRelation.Before
    });
    const en = realizeInstructionAction(frame, "en");
    const th = realizeInstructionAction(frame, "th");
    expect(en).toBe("Do not mix with milk before each dose");
    expect(th).toMatch(/ห้ามผสม(?:ด้วย|กับ)(?:milk|นม)ก่อนการให้ยาแต่ละครั้ง/u);
    expect(th).toContain("ก่อนการให้ยาแต่ละครั้ง");
    expect(en.match(/before each dose/gu)).toHaveLength(1);
    expect(th.match(/ก่อนการให้ยาแต่ละครั้ง/gu)).toHaveLength(1);
  });
  it.each(["Swallow whole with 200 mL water", "Take with 200 mL water", "Drink with 200 mL water"])(
    "retains accompaniment quantity without promoting it to a medication dose: %s", source => {
      const frame = parseInstructionActions(source)[0];
      expect(frame.args.filter(arg => arg.role === AdviceArgumentRole.Amount)).toEqual([]);
      expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Substance)).toMatchObject({
        text: "200 mL water", quantity: { value: 200, unit: "mL" }
      });
      const parsed = parsePublicSig(source);
      expect(parsed.meta.canonical.clauses[0].dose?.value).toBeUndefined();
      expect(parsed.fhirNext.step[0].component[0].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    });
  it("keeps destination quantity separate while retaining licensed leading and postdestination amounts", () => {
    const onlyDestination = parseInstructionActions("Dilute to 10 mL")[0];
    expect(onlyDestination.args.filter(arg => arg.role === AdviceArgumentRole.Amount)).toEqual([]);
    expect(realizeInstructionAction(onlyDestination, "en")).toBe("Dilute to 10 mL");
    const diluted = parseInstructionActions("Dilute 1 mL to 10 mL")[0];
    expect(diluted.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toMatchObject({ value: 1, unit: "mL" });
    expect(realizeInstructionAction(diluted, "en")).toBe("Dilute 1 mL to 10 mL");
    const swallowed = parseInstructionActions("Swallow 1 tablet with 200 mL water")[0];
    expect(swallowed.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toMatchObject({ value: 1, unit: "tab" });
    const poured = parseInstructionActions("Pour into the cup 5 mL")[0];
    expect(poured.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(realizeInstructionAction(poured, "en")).toBe("Pour 5 mL into the cup");
  });
});


describe("round29 action scope and external graph preservation", () => {
  it.each(["Swallow whole with 200 mL water", "Swallow 1 tablet whole with 200 mL water"])(
    "keeps the quantified accompaniment separate from the direct object: %s", source => {
      const frame = parseInstructionActions(source)[0];
      expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Substance)).toMatchObject({
        relation: AdviceRelation.With, quantity: { value: 200, unit: "mL" }
      });
      const expected = source.includes("1 tablet") ? "Swallow 1 tablet whole with 200 mL water"
        : "Swallow whole with 200 mL water";
      expect(realizeInstructionAction(frame, "en")).toBe(expected);
      expect(realizeInstructionAction(frame, "th")).toMatch(/^กลืน.*ทั้งเม็ดร่วมกับ200 มิลลิลิตรน้ำ$/u);
      const graph = { sourceText: source, actions: [frame] };
      const reopened = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
      expect(realizeInstructionAction(reopened.actions[0], "en")).toBe(expected);
      const withoutRelation = { ...reopened.actions[0] };
      delete withoutRelation.relation;
      expect(realizeInstructionAction(withoutRelation, "en")).toBe(expected);
    });

  it("keeps a partial mixing amount as source text in both locale realizers", () => {
    const frame = structuredClone(parseInstructionActions("Mix with 100 mL water")[0]);
    const substance = frame.args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
    substance.text = "about 100 mL water";
    substance.quantity = { comparator: "~", unit: "mL" };
    const saved = buildInstructionGraphExtension({ sourceText: frame.sourceText, actions: [frame] })!;
    const restored = parseInstructionGraphExtension([saved])!.actions[0];
    const before = JSON.stringify(restored);
    for (const locale of ["en", "th"]) {
      expect(realizeInstructionAction(restored, locale)).toContain("about 100 mL water");
    }
    expect(JSON.stringify(restored)).toBe(before);
    const complete = parseInstructionActions("Mix with 100 mL water")[0];
    expect(realizeInstructionAction(complete, "en")).toBe("Mix with 100 mL water");
    expect(realizeInstructionAction(complete, "th")).toContain("น้ำ 100 มิลลิลิตร");
  });

  it("negation governs the complete qualified dilution target", () => {
    const frame = parseInstructionActions("Do not dilute to more than 10 mL before each dose")[0];
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Destination)).toMatchObject({
      relation: AdviceRelation.To, quantity: { value: 10, unit: "mL", comparator: ">" }
    });
    expect(realizeInstructionAction(frame, "en")).toBe("Do not dilute to more than 10 mL before each dose");
    const th = realizeInstructionAction(frame, "th");
    expect(th).toMatch(/^ห้ามเจือจาง.*มากกว่า 10 มิลลิลิตร.*ก่อนการให้ยาแต่ละครั้ง$/u);
    expect(th.match(/ก่อนการให้ยาแต่ละครั้ง/gu)).toHaveLength(1);
    expect(realizeInstructionAction(parseInstructionActions("Dilute to 10 mL")[0], "en")).toBe("Dilute to 10 mL");
  });

  it("retains an independent stopping result after material and destination complements", () => {
    const frame = parseInstructionActions("Dilute with water to 10 mL until clear")[0];
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Result)).toMatchObject({
      relation: AdviceRelation.Until, text: "clear"
    });
    expect(realizeInstructionAction(frame, "en")).toBe("Dilute with water to 10 mL until clear");
    expect(realizeInstructionAction(frame, "th")).toMatch(/จนกว่า.*clear$/u);
    const saved = buildInstructionGraphExtension({ sourceText: frame.sourceText, actions: [frame] })!;
    expect(realizeInstructionAction(parseInstructionGraphExtension([saved])!.actions[0], "en"))
      .toBe("Dilute with water to 10 mL until clear");
    const beforeDose = parseInstructionActions("Dilute with water to 10 mL before each dose")[0];
    expect(realizeInstructionAction(beforeDose, "en")).toBe("Dilute with water to 10 mL before each dose");
  });

  it("uses the externally edited method without losing the dose or water accompaniment", () => {
    const source = parsePublicSig("Swallow 1 tablet with 200 mL water").fhir[0];
    const replacement = parsePublicSig("Chew 1 tablet").fhir[0].method;
    const saved = JSON.parse(JSON.stringify(source));
    saved.method = replacement;
    const before = JSON.stringify(saved);
    const codeOnlyEdit = JSON.parse(JSON.stringify(source));
    codeOnlyEdit.method.coding = [{ system: "http://snomed.info/sct", code: "738992009" }];
    const codeOnlyMethod = JSON.parse(JSON.stringify(codeOnlyEdit));
    codeOnlyMethod.method = { coding: codeOnlyEdit.method.coding };
    for (const input of [saved, JSON.parse(JSON.stringify(saved)), codeOnlyEdit, codeOnlyMethod]) {
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const en = formatSig(input, "long", { locale: "en", realizationMode });
        const th = formatSig(input, "long", { locale: "th", realizationMode });
        expect(en).toMatch(/^Chew (?:1|one) tablet with 200 mL water\b/iu);
        expect(en).not.toMatch(/\bswallow\b/iu);
        expect(th).toMatch(/^เคี้ยว.*1 เม็ด.*200 มิลลิลิตรน้ำ/u);
        expect(th).not.toContain("กลืน");
      }
      expect(fromFhirDosage(input).longText).toMatch(/^Chew (?:1|one) tablet with 200 mL water\b/iu);
    }
    expect(JSON.stringify(saved)).toBe(before);
    expect(formatSig(source, "long", { locale: "en", realizationMode: "roundtrip" })).toContain("Swallow 1 tablet");
  });

  it.each([false, true])("uses a known method coding beside a local translation (standard first %s)", standardFirst => {
    const source = JSON.parse(JSON.stringify(parsePublicSig("Swallow 1 tablet with 200 mL water").fhir[0]));
    const standard = { system: "http://snomed.info/sct", code: "738992009" };
    const local = { system: "urn:clinic:method", code: "local-translation" };
    source.method.coding = standardFirst ? [standard, local] : [local, standard];
    const before = JSON.stringify(source);
    for (const realizationMode of ["normalized", "roundtrip"] as const) {
      expect(formatSig(source, "long", { locale: "en", realizationMode }))
        .toMatch(/^Chew (?:1|one) tablet with 200 mL water\b/iu);
    }
    expect(fromFhirDosage(source, { locale: "th" }).longText).toMatch(/^เคี้ยว.*1 เม็ด.*200 มิลลิลิตรน้ำ/u);
    expect(JSON.stringify(source)).toBe(before);
  });

  it("renders a coded method without a saved graph and keeps compatible or qualified source verbs", () => {
    const coding = { system: "http://snomed.info/sct", code: "738992009" };
    const source = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      method: { text: "Swallow", coding: [coding] } };
    const before = JSON.stringify(source);
    expect(formatSig(source, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/^Chew 1 tablet/u);
    expect(fromFhirDosage(source, { locale: "th" }).longText).toMatch(/^เคี้ยว.*1 เม็ด/u);
    expect(JSON.stringify(source)).toBe(before);
    const compatible = { ...source, method: { text: "Drink",
      coding: [{ system: "http://snomed.info/sct", code: "738995006" }] } };
    expect(formatSig(compatible, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/^Drink 1 tablet/u);
    const qualified = { ...source, method: { text: "Swallow whole", coding: compatible.method.coding } };
    expect(formatSig(qualified, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/^Swallow whole 1 tablet/u);
  });

  it("keeps an annotated unknown method system unresolved through public import", () => {
    const system = "http://snomed.info/sct";
    const annotation = { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason",
      valueCode: "unknown" }] };
    for (const coding of [
      { code: "738992009", _system: annotation },
      { system, code: "738992009", _system: annotation },
      { code: "738992009" }
    ]) {
      const row: FhirDosage = { method: { coding: [coding] },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
      const unknown = !coding.system && coding._system !== undefined;
      const before = structuredClone(row), course = importCanonicalCourse(row);
      for (const input of [course, structuredClone(row), structuredClone(projectCanonicalCourse(course).fhirNext)]) {
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe(unknown ? "Use 1 tablet." : "Chew 1 tablet.");
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].method?.coding).toEqual([coding]);
      }
      const loaded = fromFhirDosage(row, { locale: "en", realizationMode: "normalized" });
      expect(loaded.longText).toBe(unknown ? "Use 1 tablet." : "Chew 1 tablet.");
      expect(loaded.meta.canonical.clauses[0].method?.coding?._system).toEqual(coding._system);
      expect(resolveMedicationInstructionActionByMethod(coding, { instructionActionMap: {
        "clinic chew": { code: "clinic-chew", display: "Clinic chew",
          administrationMethod: { system, code: "738992009" } }
      } })?.code).toBe(unknown ? undefined : "clinic-chew");
      expect(row).toStrictEqual(before);
    }
  });

  it("preserves declared coding annotations through graph import and projection", () => {
    const frame = structuredClone(parseInstructionActions("Swallow 1 tablet")[0]);
    const coding = frame.predicate.codings![0];
    coding.userSelected = true;
    coding._userSelected = { id: "chosen" };
    coding._code = { id: "code-annotation" };
    const graph = { sourceText: frame.sourceText, actions: [frame] };
    const reopened = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
    expect(reopened.actions[0].predicate.codings![0]).toMatchObject({
      code: coding.code, system: coding.system, userSelected: true,
      _userSelected: { id: "chosen" }, _code: { id: "code-annotation" }
    });
  });
});

describe("round30 method and current timing ownership", () => {
  const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const method = (text: string, code: string) => ({
    text, coding: [{ system: "http://snomed.info/sct", code }]
  });

  it("replaces a conflicting known method head while retaining compatible and unfamiliar authored phrases", () => {
    const base = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
    for (const [text, code, expected] of [
      ["Swallow whole", "738992009", "Chew"],
      ["Swallow whole", "738995006", "Swallow whole"],
      ["กลืนทั้งเม็ด", "738992009", "Chew"],
      ["กลืนทั้งเม็ด", "738995006", "กลืนทั้งเม็ด"],
      ["Swallowing whole", "738992009", "Chew"],
      ["Swallowtail whole", "738992009", "Swallowtail whole"],
      ["Unfamiliar authored technique", "738992009", "Unfamiliar authored technique"]
    ]) {
      const input = { ...base, method: method(text, code) };
      const before = JSON.stringify(input);
      const rendered = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(rendered).toMatch(new RegExp("^" + expected + " 1 tablet"));
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  function primaryWithTime(value: string, when?: EventTiming) {
    // Parse the complete source so its structured-clock ownership is real;
    // adding a graph clock to a clockless source would instead be independent.
    return copy(parsePublicSig("Swallow 1 tablet with 200 mL water " +
      (when ? "at bedtime" : "at " + value)).fhir[0]);
  }

  it("applies a current event when both method and timing change on the selected primary", () => {
    const input = primaryWithTime("HS", EventTiming["Before Sleep"]);
    input.method = method("Chew", "738992009");
    input.timing!.repeat!.when = [EventTiming.Morning];
    const before = JSON.stringify(input);
    for (const realizationMode of ["normalized", "roundtrip"] as const) {
      const en = formatSig(input, "long", { locale: "en", realizationMode });
      const th = formatSig(input, "long", { locale: "th", realizationMode });
      expect(en).toMatch(/^Chew (?:1|one) tablet with 200 mL water/iu);
      expect(en).toMatch(/morning/iu);
      expect(en).not.toMatch(/bedtime|\bHS\b/iu);
      expect(th).toContain("เคี้ยว");
      expect(th).toContain("เช้า");
      expect(th).not.toContain("ก่อนนอน");
    }
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each([false, true])("uses the current clock set once with an event also present %s", withEvent => {
    const input = primaryWithTime("08:00");
    input.timing!.repeat!.timeOfDay = ["09:00:00", "17:00:00"];
    if (withEvent) {
      input.timing!.repeat!.when = [EventTiming.Morning];
      const graph = copy(parseInstructionGraphExtension(input.extension)!);
      graph.actions[0].args.push({ role: AdviceArgumentRole.Time, text: "morning", normalized: EventTiming.Morning });
      const marker = buildInstructionGraphExtension(graph)!;
      input.extension = input.extension!.map(item => item.url === marker.url ? marker : item);
    }
    const before = JSON.stringify(input);
    for (const realizationMode of ["normalized", "roundtrip"] as const) {
      const en = formatSig(input, "long", { locale: "en", realizationMode });
      const th = formatSig(input, "long", { locale: "th", realizationMode });
      expect(en).not.toMatch(/08:00|8:00 am/u);
      expect(en.match(/9:00 am/gu)).toHaveLength(1);
      expect(en.match(/5:00 pm/gu)).toHaveLength(1);
      expect(th).not.toContain("08:00");
      expect(th.match(/09:00/gu)).toHaveLength(1);
      expect(th.match(/17:00/gu)).toHaveLength(1);
      expect(/morning/iu.test(en)).toBe(withEvent);
      expect(th.includes("เช้า")).toBe(withEvent);
    }
    expect(JSON.stringify(input)).toBe(before);
  });

  it("realizes a qualified amount from its typed daughter without losing manner or accompaniment", () => {
    const frame = parseInstructionActions("Swallow at most 1 tablet whole with 200 mL water")[0];
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Amount)).toMatchObject({
      text: "at most 1 tablet", quantity: { value: 1, unit: "tab", comparator: "<=" }
    });
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Substance)).toMatchObject({
      relation: AdviceRelation.With, quantity: { value: 200, unit: "mL" }
    });
    const th = realizeInstructionAction(frame, "th");
    expect(th).toMatch(/^กลืน.*ไม่เกิน 1 เม็ด.*ทั้งเม็ด.*200 มิลลิลิตรน้ำ/u);
    expect(th).not.toContain("Swallow");
    expect(realizeInstructionAction(frame, "en")).toBe("Swallow at most 1 tablet whole with 200 mL water");
    const reopened = parseInstructionGraphExtension([buildInstructionGraphExtension({
      sourceText: frame.sourceText, actions: [frame]
    })!])!;
    expect(realizeInstructionAction(reopened.actions[0], "th")).toBe(th);
  });
});

describe("round31 edited action ownership", () => {
  it.each([
    ["Do not swallow more than 1 tablet", "Do not swallow more than 1 tablet", "มากกว่า 1 เม็ด"],
    ["Do not swallow 2 tablets", "Do not swallow 2 tablets", "2 เม็ด"]
  ])("retains the typed amount in %s", (source, expected, thaiAmount) => {
    const action = parseInstructionActions(source)[0];
    const before = JSON.stringify(action);
    expect(realizeInstructionAction(action, "en")).toBe(expected);
    expect(realizeInstructionAction(action, "th")).toContain(thaiAmount);
    expect(realizeInstructionAction(action, "th")).toMatch(/^ห้ามกลืน/u);
    expect(JSON.stringify(action)).toBe(before);
  });

  it.each([false, true])("moves the water accompaniment to the edited method (dose edited %s)", editDose => {
    const original = parsePublicSig("Swallow 1 tablet whole with 200 mL water").fhir[0];
    const row = JSON.parse(JSON.stringify(original));
    row.method = parsePublicSig("Chew 1 tablet").fhir[0].method;
    if (editDose) row.doseAndRate[0].doseQuantity.value = 2;
    const before = JSON.stringify(row);
    for (const input of [row, toDosageDetails([row])]) {
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const en = formatSig(input, "long", { locale: "en", realizationMode });
        const th = formatSig(input, "long", { locale: "th", realizationMode });
        expect(en).toMatch(editDose ? /^Chew 2 tablets?/u : /^Chew (?:1|one) tablet/u);
        expect(en).toContain("with 200 mL water");
        expect(en.match(/200 mL/gu)).toHaveLength(1);
        expect(en).not.toMatch(/\bswallow\b|\bwhole\b/iu);
        expect(en.match(/\bChew\b/giu)).toHaveLength(1);
        expect(th.match(/เคี้ยว/gu)).toHaveLength(1);
        expect(th).toContain(editDose ? "2 เม็ด" : "1 เม็ด");
        expect(th).toContain("200 มิลลิลิตรน้ำ");
        expect(th).not.toMatch(/กลืน|ทั้งเม็ด/u);
      }
    }
    expect(JSON.stringify(row)).toBe(before);
    expect(formatSig(original, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/Swallow.*whole/u);
  });

  it("preserves a preparation clock when the separate primary clock changes", () => {
    const source = "Dissolve 2 tablets in water at 08:00 then drink at 09:00";
    const actions = parseInstructionActions(source);
    const drink = actions.find(action => action.predicate.lemma === "drink")!;
    const graph = { sourceText: source, sourceLocale: "en", actions, primaryAdministrationSpan: drink.span };
    const initial: FhirDosage = {
      text: source, method: { text: "Drink" }, doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
      timing: { repeat: { timeOfDay: ["09:00:00"] } },
      extension: [buildInstructionGraphExtension(graph)!]
    };
    const row = JSON.parse(JSON.stringify(withDosageEditProvenance([initial], source)[0]));
    expect(getDosageSourceOwnership(row)?.clocks).toBe(true);
    row.timing.repeat.timeOfDay = ["10:00:00"];
    const before = JSON.stringify(row), r6 = toDosageDetails([row]);
    for (const input of [row, r6, JSON.parse(JSON.stringify(toFhirR5Dosages(r6)))]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Dissolve 2 tablets");
      expect(en).toContain("08:00");
      expect(en).toContain("10:00");
      expect(en).not.toMatch(/0?9:00/u);
      expect(th).toContain("08:00");
      expect(th).toContain("10:00");
      expect(th).not.toContain("09:00");
    }
    expect(JSON.stringify(row)).toBe(before);
  });
});

describe("round31 method-bound manner control", () => {
  it("keeps an independent manner when a typed source method qualifier is superseded", () => {
    const clause = structuredClone(parsePublicSig("Swallow 1 tablet whole with 200 mL water").meta.canonical.clauses[0]);
    const graph = clause.instructionGraph!, frame = graph.actions[0];
    frame.args.push({ role: AdviceArgumentRole.Manner, text: "slowly", normalized: "slowly" });
    clause.method = parsePublicSig("Chew 1 tablet").meta.canonical.clauses[0].method;
    const before = JSON.stringify(graph);
    const current = realizeRichPrimaryWithCanonicalDose(frame, clause, "en");
    expect(current).toMatch(/^Chew 1 tablet slowly with 200 mL water$/u);
    expect(current).not.toContain("whole");
    expect(JSON.stringify(graph)).toBe(before);
  });
});

describe("round32 action meaning combinations", () => {
  it("keeps prohibition, amount and Without activity together in both locales", () => {
    const source = "Do not swallow 1 tablet without chewing";
    const frame = parseInstructionActions(source)[0];
    expect(frame).toMatchObject({ polarity: "negate", relation: AdviceRelation.Without });
    expect(frame.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } }),
      expect.objectContaining({ role: AdviceArgumentRole.Activity, normalized: "chew" })
    ]));
    const before = JSON.stringify(frame);
    const saved = parseInstructionGraphExtension([buildInstructionGraphExtension({
      sourceText: source, sourceLocale: "en", actions: [frame]
    })!])!;
    for (const action of [frame, saved.actions[0]]) {
      expect(realizeInstructionAction(action, "en")).toBe("Do not swallow 1 tablet without chewing");
      expect(realizeInstructionAction(action, "th")).toMatch(/^ห้ามกลืน 1 เม็ด.*โดยไม่เคี้ยว$/u);
    }
    expect(realizeInstructionAction(parseInstructionActions("Do not swallow 1 tablet")[0], "en"))
      .toBe("Do not swallow 1 tablet");
    expect(JSON.stringify(frame)).toBe(before);
  });

  it.each(["if", "unless"])("retains a dilution's %s condition after all material complements", connector => {
    const source = "Dilute 1 mL with saline to 10 mL " + connector + " given by nebulizer";
    const parsed = parsePublicSig(source);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    const tail = connector + " given by nebulizer";
    expect(graph.actions[0].sourceText).toBe("Dilute 1 mL with saline to 10 mL");
    expect(graph.relations).toContainEqual(expect.objectContaining({
      kind: connector, toActionIndex: 0, text: expect.stringContaining(tail),
      span: expect.objectContaining({ end: source.length })
    }));
    const recovered = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
    for (const candidate of [graph, recovered]) for (const locale of ["en", "th"]) {
      const text = realizeInstructionGraph(candidate, locale)!;
      expect(text).toContain(locale === "en" ? "1 mL" : "1 มิลลิลิตร");
      expect(text).toContain(locale === "en" ? "10 mL" : "10 มิลลิลิตร");
      expect(text).toContain(tail);
      expect(text.match(new RegExp(connector + " given by nebulizer", "g"))).toHaveLength(1);
    }
  });

  it.each([
    [AdviceRelation.Before, "before breakfast", "ก่อนอาหารเช้า"],
    [AdviceRelation.After, "after breakfast", "หลังอาหารเช้า"],
    [undefined, "at 08:00", "เวลา 08:00"]
  ] as const)("preserves a Mix Time relation %s", (relation, english, thai) => {
    const frame = parseInstructionActions("Mix")[0];
    frame.relation = relation;
    frame.sourceText = "";
    frame.args = [relation ? { role: AdviceArgumentRole.Time, text: "breakfast",
      normalized: "breakfast", i18n: { en: "breakfast", th: "อาหารเช้า" } }
      : { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00" }];
    const recovered = parseInstructionGraphExtension([buildInstructionGraphExtension({ actions: [frame] })!])!;
    for (const action of [frame, recovered.actions[0]]) {
      expect(realizeInstructionAction(action, "en")).toBe("Mix " + english);
      expect(realizeInstructionAction(action, "th")).toContain(thai);
    }
  });

  it("composes independent material and temporal daughters once", () => {
    const frame = parseInstructionActions("Mix with water before breakfast")[0];
    expect(realizeInstructionAction(frame, "en")).toBe("Mix with water before breakfast");
    const dilution = parseInstructionActions("Dilute 1 mL with saline to 10 mL before use")[0];
    expect(realizeInstructionAction(dilution, "en")).toMatch(/1 mL.*saline.*10 mL.*before use/u);
    expect(realizeInstructionAction(dilution, "en").match(/before/gu)).toHaveLength(1);
  });

  it("uses an externally edited site on a rich primary while keeping an independent action site", () => {
    const source = "Instill 1 drop into right eye";
    const original = parsePublicSig(source).fhir[0];
    const primary = parseInstructionActions(source)[0];
    primary.args.push({ role: AdviceArgumentRole.Manner, text: "gently",
      normalized: "gently", i18n: { en: "gently", th: "เบาๆ" } });
    const warning = parseInstructionActions("Do not touch right eye")[0];
    warning.span = { start: source.length + 2, end: source.length + 24 };
    warning.sequenceIndex = 1;
    const extension = buildInstructionGraphExtension({
      sourceText: source + "; Do not touch right eye", sourceLocale: "en",
      primaryAdministrationSpan: { start: 0, end: 7 }, actions: [primary, warning]
    })!;
    const row = JSON.parse(JSON.stringify(original));
    row.extension = row.extension.filter((item: { url: string }) => item.url !== extension.url);
    row.extension.push(extension);
    row.site = parsePublicSig("Instill 1 drop into left eye").fhir[0].site;
    const before = JSON.stringify(row);
    for (const input of [row, toDosageDetails([row])]) for (const realizationMode of ["normalized", "roundtrip"] as const) {
      const en = formatSig(input, "long", { locale: "en", realizationMode });
      const th = formatSig(input, "long", { locale: "th", realizationMode });
      expect(en).toMatch(/^Instill.*gently.*left eye/u);
      expect(en).toMatch(/Do not touch (?:the )?right eye/u);
      expect(en.match(/right eye/gu)).toHaveLength(1);
      expect(th).toMatch(/^หยอด.*เบาๆ.*ตาซ้าย/u);
      expect(th).toContain("ห้ามสัมผัสตาขวา");
      expect(th.match(/ตาขวา/gu)).toHaveLength(1);
    }
    expect(JSON.stringify(row)).toBe(before);
  });
});

describe("round32 source clock ownership", () => {
  it.each([
    [false, "dose", true, false],
    [false, "add", true, true],
    [false, "mirror", true, false],
    [true, "dose", true, false],
    [true, "replace", false, true],
    [true, "delete", false, false]
  ] as const)("retains only clocks still owned after external edit (structured %s, edit %s)",
    (structured, edit, eight, ten) => {
    const source = "Swallow 1 tablet whole at 08:00";
    const row = JSON.parse(JSON.stringify(parsePublicSig("Swallow 1 tablet whole").fhir[0]));
    const graph = parseInstructionGraphExtension(row.extension)!;
    graph.sourceText = source;
    graph.actions[0].sourceText = source;
    graph.actions[0].span.end = source.length;
    graph.actions[0].args.push({ role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00" });
    const graphUrl = buildInstructionGraphExtension(graph)!.url;
    // This fixture authors a new complete source, not an edit of the helper
    // parser's clockless source. Establish its initial wire baseline once.
    row.extension = row.extension.filter((item: { url: string }) =>
      item.url !== graphUrl && item.url !== DOSAGE_RENDERED_INSTRUCTION_R5_URL);
    row.extension.push(buildInstructionGraphExtension(graph)!);
    if (structured) row.timing = { repeat: { timeOfDay: ["08:00:00"] } };
    row.text = source;
    const saved = JSON.parse(JSON.stringify(withDosageEditProvenance([row], source)[0]));
    expect(getDosageSourceOwnership(saved)?.clocks).toBe(structured);
    saved.doseAndRate[0].doseQuantity.value = 2;
    if (edit === "add" || edit === "mirror")
      saved.timing = { repeat: { timeOfDay: [edit === "mirror" ? "08:00:00" : "10:00:00"] } };
    if (edit === "replace") saved.timing.repeat.timeOfDay = ["10:00:00"];
    if (edit === "delete") delete saved.timing.repeat.timeOfDay;
    const before = JSON.stringify(saved);
    const r6 = toDosageDetails([saved]);
    for (const input of [saved, r6, JSON.parse(JSON.stringify(toFhirR5Dosages(r6)))]) {
      for (const locale of ["en", "th"]) for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode });
        expect(text).toContain(locale === "en" ? "2 tablets" : "2 เม็ด");
        expect(/(?:^|[^0-9:])0?8:00(?::00)?(?:\s*a\.?m\.?(?![\p{L}\p{N}])|(?![0-9:]|\s*[ap]\.?m\.?))/iu.test(text), locale + " " + realizationMode + " " +
          (input === saved ? "R5" : input === r6 ? "R6" : "R5-from-R6") + ": " + text).toBe(eight);
        expect(/(?:^|[^0-9:])10:00(?::00)?(?:\s*a\.?m\.?(?![\p{L}\p{N}])|(?![0-9:]|\s*[ap]\.?m\.?))/iu.test(text)).toBe(ten);
        if (edit === "mirror") expect(text.match(/(?:^|[^0-9:])0?8:00(?::00)?(?![0-9:])/gu)).toHaveLength(1);
      }
    }
    expect(JSON.stringify(saved)).toBe(before);
  });
});

describe("round32 source event ownership", () => {
  it.each([
    [false, "dose", true, false],
    [false, "add", true, true],
    [true, "dose", true, false],
    [true, "replace", false, true],
    [true, "delete", false, false]
  ] as const)("retains independent graph events after external edit (structured %s, edit %s)",
    (structured, edit, morning, evening) => {
    const source = "Swallow 1 tablet whole in the morning";
    const row = JSON.parse(JSON.stringify(parsePublicSig("Swallow 1 tablet whole").fhir[0]));
    const graph = parseInstructionGraphExtension(row.extension)!;
    graph.sourceText = source;
    graph.actions[0].sourceText = source;
    graph.actions[0].span.end = source.length;
    graph.actions[0].args.push({ role: AdviceArgumentRole.Time, text: "morning", normalized: EventTiming.Morning });
    const extension = buildInstructionGraphExtension(graph)!;
    row.extension = row.extension.filter((item: { url: string }) =>
      item.url !== extension.url && item.url !== DOSAGE_RENDERED_INSTRUCTION_R5_URL);
    row.extension.push(extension);
    if (structured) row.timing = { repeat: { when: [EventTiming.Morning] } };
    row.text = source;
    const saved = JSON.parse(JSON.stringify(withDosageEditProvenance([row], source)[0]));
    expect(getDosageSourceOwnership(saved)?.events).toBe(structured);
    saved.doseAndRate[0].doseQuantity.value = 2;
    if (edit === "add") saved.timing = { repeat: { when: [EventTiming.Evening] } };
    if (edit === "replace") saved.timing.repeat.when = [EventTiming.Evening];
    if (edit === "delete") delete saved.timing.repeat.when;
    const before = JSON.stringify(saved), r6 = toDosageDetails([saved]);
    for (const input of [saved, r6, JSON.parse(JSON.stringify(toFhirR5Dosages(r6)))]) {
      for (const locale of ["en", "th"]) for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode });
        expect(text).toContain(locale === "en" ? "2 tablets" : "2 เม็ด");
        expect(text.includes(locale === "en" ? "morning" : "เช้า"), locale + " " + realizationMode + " " +
          (input === saved ? "R5" : input === r6 ? "R6" : "R5-from-R6") + ": " + text).toBe(morning);
        expect(text.includes(locale === "en" ? "evening" : "เย็น")).toBe(evening);
      }
    }
    expect(JSON.stringify(saved)).toBe(before);
  });
});

describe("round32 natural clock daughters", () => {
  it.each(["08:00", "8 am"])("types the complete %s daughter using the shared clock grammar", clock => {
    const source = "Swallow 1 tablet whole at " + clock;
    const parsed = parsePublicSig(source);
    const action = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(action.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Time, text: clock, normalized: "08:00:00"
    }));
    expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Object)).toEqual([]);
    const initial = formatSig(parsed.fhirNext, "long", { locale: "en", realizationMode: "normalized" });
    expect(initial.match(/\b(?:08:00(?::00)?|8:00(?::00)?\s*am)\b/giu)).toHaveLength(1);
    expect(initial).not.toMatch(/\b(?:20:00(?::00)?|0?8:00(?::00)?\s*pm)\b/iu);
  });

  it.each(["delete", "replace"] as const)("honors a %s edit on freshly parsed R6 rich clock source", edit => {
    const raw = JSON.parse(JSON.stringify(parsePublicSig("Swallow 1 tablet whole at 08:00").fhirNext));
    const component = raw.step[0].component[0];
    component.doseAndRate[0].doseQuantity.value = 2;
    if (edit === "delete") delete component.timing.repeat.timeOfDay;
    else component.timing.repeat.timeOfDay = ["10:00:00"];
    const before = JSON.stringify(raw);
    for (const input of [raw, JSON.parse(JSON.stringify(toFhirR5Dosages(raw)))]) {
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(locale === "en" ? "2 tablets" : "2 เม็ด");
        expect(text).not.toMatch(/(?:^|[^0-9:])0?8:00(?::00)?(?![0-9:])/u);
        expect(text.includes("10:00")).toBe(edit === "replace");
      }
    }
    expect(JSON.stringify(raw)).toBe(before);
  });
});

it("round32: later-stage saved R5 rows retain their own source clock ownership", () => {
  const parsed = parsePublicSig("Swallow 1 tablet whole at 08:00 daily for 2 days then swallow 2 tablets whole at 09:00 daily");
  expect(parsed.fhir).toHaveLength(2);
  const rows = JSON.parse(JSON.stringify(parsed.fhir));
  expect(getDosageSourceOwnership(rows[1])?.clocks).toBe(true);
  rows[1].doseAndRate[0].doseQuantity.value = 3;
  delete rows[1].timing.repeat.timeOfDay;
  const before = JSON.stringify(rows);
  for (const locale of ["en", "th"]) {
    const local = formatSig(rows[1], "long", { locale, realizationMode: "normalized" });
    expect(local).toContain(locale === "en" ? "3 tablets" : "3 เม็ด");
    expect(local).not.toMatch(/(?:^|[^0-9:])0?9:00(?::00)?(?![0-9:])/u);
    const whole = formatSig(toDosageDetails(rows), "long", { locale, realizationMode: "normalized" });
    expect(whole).toMatch(/(?:^|[^0-9:])0?8:00(?::00)?(?![0-9:])/u);
    expect(whole).not.toMatch(/(?:^|[^0-9:])0?9:00(?::00)?(?![0-9:])/u);
    expect(whole).toContain(locale === "en" ? "3 tablets" : "3 เม็ด");
    const stages = whole.split(locale === "en" ? ". then " : ". จากนั้น ");
    expect(stages).toHaveLength(2);
    const [firstStage, secondStage] = stages;
    expect(firstStage).toMatch(locale === "en" ? /1 tablet[^.]*8:00 am/u : /1 เม็ด[^.]*08:00/u);
    expect(secondStage).toContain(locale === "en" ? "3 tablets" : "3 เม็ด");
    expect(secondStage).not.toMatch(/(?:^|[^0-9:])0?[89]:00(?::00)?(?![0-9:])/u);
  }
  expect(JSON.stringify(rows)).toBe(before);
});


describe("round56: authored administration and independent advice", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const marker = { url: "urn:round56:authored-note", valueString: "keep this annotation" };

  it.each([
    ["both eyes", "81745001", "both eyes", 2],
    ["ตาทั้งสองข้าง", "81745001", "both eyes", 2],
    ["left eye", "81745001", "left eye", 1],
    ["both eyes", "1290032005", "right eye", 1]
  ] as const)("keeps compatible site detail and correct multiplicity: %s / %s", (text, code, expected, targets) => {
    const site = { text, coding: [{ system: "http://snomed.info/sct", code }], extension: [marker] };
    const raw: FhirR6DosageInstruction = { step: [{ component: [{
      site: { concept: fresh(site) }, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      timing: { repeat: { count: 1, frequency: 1, period: 1, periodUnit: "d" } }
    }] }] };
    for (const input of [raw, fresh(toFhirR5Dosages(raw))]) {
      const before = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].targetCount ?? 1).toBe(targets);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(expected);
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-01-01T08:00:00Z", from: "2026-01-01T08:00:00Z",
        durationValue: 1, durationUnit: "d", timeZone: "UTC" }).totalUnits).toBe(1);
      expect(toFhirR5Dosages(input)[0].site).toEqual(site);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["authored-and-hold", "authored-only", "structured-and-hold"] as const)(
    "attaches the live guard to its administration: %s", variant => {
      const structured = variant === "structured-and-hold", hold = variant !== "authored-only";
      const row: FhirDosage = { text: "Swallow 1 tablet whole", extension: [fresh(marker)],
        ...(hold ? { additionalInstruction: [{ text: "Otherwise hold" }] } : {}),
        ...(structured ? { doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }] } : {}) };
      setDosageCondition(row, { kind: "measurement", name: "systolic BP", operation: "gt", value: 160, text: "SBP > 160" });
      const r6: FhirR6DosageInstruction = { step: [{ component: [{
        text: row.text, extension: [fresh(marker)],
        ...(hold ? { additionalInstruction: [{ text: "Otherwise hold" }] } : {}),
        ...(structured ? { doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }] } : {}),
        condition: [{ code: { coding: [{ system: "urn:ezmedicationinput:CodeSystem:medication-condition",
          code: "measurement", display: "systolic BP" }], text: "systolic BP" },
          operation: "gt", valueQuantity: { value: 160 } }]
      }] }] };
      for (const input of [[row], r6, fresh(toFhirR5Dosages(r6))]) {
        const before = JSON.stringify(input);
        for (const locale of ["en", "th"]) for (const realizationMode of ["normalized", "roundtrip"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode });
          const separator = locale === "en" ? "; original directions: " : "; ข้อความเดิม: ";
          const [current, original] = text.split(separator);
          const active = current.replace(locale === "en" ? /^Current: /u : /^ปัจจุบัน: /u, "");
          if (original !== undefined) expect(original).toBe(row.text);
          expect(active.match(/systolic BP > 160/gu)).toHaveLength(1);
          const condition = locale === "en" ? "only if systolic BP > 160" : "เฉพาะเมื่อ systolic BP > 160";
          if (!structured) expect(active).toContain("Swallow 1 tablet whole " + condition + ".");
          else expect(active).toMatch(locale === "en"
            ? /(?:^|\.\s*)Use 2 tablets only if systolic BP > 160\.(?=\s|$)/u
            : /(?:^|\.\s*)ใช้(?:ครั้งละ)? 2 เม็ด เฉพาะเมื่อ systolic BP > 160\.(?=\s|$)/u);
          if (hold) {
            expect(active).toMatch(/(?:^|\.\s*)Otherwise hold\.?$/u);
            expect(active).not.toContain("Otherwise hold " + condition);
          } else expect(active).not.toContain("Otherwise hold");
        }
        expect(toFhirR5Dosages(input)[0].extension).toContainEqual(marker);
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it.each([false, true])("keeps explicit dates beside graph warnings: %s", dated => {
    const extension = buildInstructionGraphExtension({ sourceText: "Do not crush", sourceLocale: "en",
      actions: fresh(parseInstructionActions("Do not crush")) })!;
    const raw: FhirR6DosageInstruction = { step: [{ component: [{
      ...(dated ? { timing: { event: ["2026-12-05T09:00:00-05:00"] } } : {}), extension: [extension, fresh(marker)]
    }] }] };
    for (const input of [raw, fresh(toFhirR5Dosages(raw))]) {
      const before = JSON.stringify(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Do not crush."); expect(th).toContain("ห้ามบด.");
      if (dated) {
        expect(en).toContain("2026-12-05T09:00:00-05:00");
        expect(th).toContain("5/12/2569 เวลา 09:00:00-05:00");
      } else { expect(en).toBe("Do not crush."); expect(th).toBe("ห้ามบด."); }
      expect(toFhirR5Dosages(input)[0].extension).toContainEqual(extension);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["upper", "lower", "both"] as const)("renders the live %s range with its whole qualifier", kind => {
    const row = fresh(parsePublicSig("Swallow 1 tablet whole").fhir[0]);
    const range = { ...(kind !== "upper" ? { low: { value: 1, unit: "tab", extension: [fresh(marker)] } } : {}),
      ...(kind !== "lower" ? { high: { value: 2, unit: "tab", extension: [fresh(marker)] } } : {}) };
    row.doseAndRate = [{ doseRange: range }];
    const raw = fresh(parsePublicSig("Swallow 1 tablet whole").fhirNext);
    raw.step[0].component[0].doseAndRate = [{ doseRange: fresh(range) }];
    for (const input of [[row], raw, fresh(toFhirR5Dosages(raw))]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(kind === "upper" ? "Swallow at most 2 tablets whole." : kind === "lower"
          ? "Swallow at least 1 tablet whole." : "Swallow 1-2 tablets whole.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(kind === "upper" ? "กลืน ไม่เกิน 2 เม็ดทั้งเม็ด." : kind === "lower"
          ? "กลืน อย่างน้อย 1 เม็ดทั้งเม็ด." : "กลืน 1-2 เม็ดทั้งเม็ด.");
      expect(toFhirR5Dosages(input)[0].doseAndRate?.[0].doseRange).toEqual(range);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([AdviceRelation.Before, AdviceRelation.After])("keeps a distinct second temporal relation: %s", relation => {
    const source = "Apply a new patch after breakfast and " +
      (relation === AdviceRelation.Before ? "before 10:00" : "after breakfast");
    const frame = fresh(parseInstructionActions("Apply a new patch")[0]);
    frame.sourceText = source; frame.relation = AdviceRelation.After;
    frame.args[0].i18n = { th: "แผ่นแปะใหม่" };
    frame.args.push({ role: AdviceArgumentRole.Time, text: "breakfast", normalized: EventTiming.Breakfast,
      relation: AdviceRelation.After, i18n: { th: "อาหารเช้า" } },
      relation === AdviceRelation.Before
        ? { role: AdviceArgumentRole.Time, text: "10:00", relation, i18n: { th: "10:00" } }
        : { role: AdviceArgumentRole.Time, text: "breakfast", normalized: EventTiming.Breakfast, relation,
          i18n: { th: "อาหารเช้า" } });
    const extension = buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: [frame] })!;
    const row: FhirDosage = { extension: [extension, fresh(marker)] };
    for (const input of [[row], toDosageDetails(fresh([row]))]) {
      const before = JSON.stringify(input);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(locale === "en" ? "after breakfast" : "หลังอาหารเช้า");
        if (relation === AdviceRelation.Before) expect(text).toContain(locale === "en" ? "before 10:00" : "ก่อน10:00");
        else expect(text.match(locale === "en" ? /after breakfast/gu : /หลังอาหารเช้า/gu)).toHaveLength(1);
      }
      expect(toFhirR5Dosages(input)[0].extension).toContainEqual(extension);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("round57 independent graph and calendar meaning", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (row: FhirDosage) => {
    const r6 = toDosageDetails([row]);
    return [row, r6, fresh(toFhirR5Dosages(r6))];
  };
  it.each([
    { name: "none", bounds: undefined, en: "Do not crush.", th: "ห้ามบด." },
    { name: "end", bounds: { end: "2026-12-10" }, en: "Use the medication through 10 Dec 2026. Do not crush.", th: "ใช้ยา ถึงวันที่ 10/12/2569. ห้ามบด." },
    { name: "start", bounds: { start: "2026-12-03" }, en: "Use the medication starting 3 Dec 2026. Do not crush.", th: "ใช้ยา ตั้งแต่วันที่ 3/12/2569. ห้ามบด." },
    { name: "both", bounds: { start: "2026-12-03", end: "2026-12-10" }, en: "Use the medication from 3 Dec 2026 through 10 Dec 2026. Do not crush.", th: "ใช้ยา ตั้งแต่วันที่ 3/12/2569 ถึงวันที่ 10/12/2569. ห้ามบด." }
  ])("keeps $name calendar bounds beside independent graph advice", ({ bounds, en, th }) => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      ...(bounds ? { timing: { repeat: { boundsPeriod: bounds } } } : {}),
      extension: [buildInstructionGraphExtension({ sourceText: "Do not crush", sourceLocale: "en",
        actions: parseInstructionActions("Do not crush") })!]
    }] }] };
    const before = fresh(source), rows = fresh(toFhirR5Dosages(source));
    for (const input of [source, rows]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
    }
    expect(toDosageDetails(rows).step[0].component[0].timing?.repeat?.boundsPeriod).toEqual(bounds);
    expect(source).toEqual(before);
  });

  it.each(["Dilute 1 mL at 08:00", "Dilute 1 mL at 08:00 if the solution is too thick",
    "Dilute 1 mL with water at 08:00 if the solution is too thick"])("keeps the bounded clock daughter: %s", text => {
    const parsed = parsePublicSig(text), before = fresh(parsed.fhirNext);
    const conditional = text.includes(" if ");
    for (const rows of [fresh(parsed.fhir), fresh(toFhirR5Dosages(parsed.fhirNext))]) {
      const graph = parseInstructionGraphExtension(rows[0].extension)!;
      const frame = graph.actions[0], time = frame.args.find(arg => arg.role === AdviceArgumentRole.Time);
      expect(time).toMatchObject({ text: "08:00", normalized: "08:00:00" });
      expect(frame.args.some(arg => arg.role === AdviceArgumentRole.Destination && arg.text === "08:00")).toBe(false);
      expect(text.slice(time!.span!.start, time!.span!.end)).toBe("08:00");
      if (conditional) {
        expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", text: "if the solution is too thick" }));
        expect(frame.span.end).toBeLessThan(text.indexOf("if the solution"));
      }
    }
    expect(parsed.longText).toContain("at 08:00:00");
    if (conditional) expect(parsed.longText).toContain("if the solution is too thick");
    expect(parsed.fhirNext).toEqual(before);
  });
  it("keeps a dilution quantity as a destination beside its condition", () => {
    const text = "Dilute 1 mL to 10 mL if the solution is too thick";
    const frame = parseInstructionActions(text)[0];
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Destination)?.quantity).toMatchObject({ value: 10, unit: "mL" });
    expect(frame.args.some(arg => arg.role === AdviceArgumentRole.Time)).toBe(false);
    expect(parsePublicSig(text).longText).toBe(text + ".");
  });

  it.each([AdviceRelation.After, AdviceRelation.Before])("retains an Activity's own relation: %s", relation => {
    const frame = fresh(parseInstructionActions("Swallow before bedtime")[0]);
    frame.sourceText = ""; frame.relation = AdviceRelation.Before;
    frame.args = [
      { role: AdviceArgumentRole.Time, text: "bedtime", normalized: "HS", relation: AdviceRelation.Before, i18n: { th: "ก่อนนอน" } },
      { role: AdviceArgumentRole.Activity, text: "eating", normalized: "eating", relation, i18n: { th: "รับประทานอาหาร" } }
    ];
    const before = fresh(frame), marker = buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!;
    const reopened = parseInstructionGraphExtension([fresh(marker)])!.actions[0];
    for (const input of [frame, reopened]) {
      expect(realizeInstructionAction(input, "en")).toBe("Swallow before sleep " + (relation === AdviceRelation.After ? "after" : "before") + " eating");
      expect(realizeInstructionAction(input, "th")).toBe("กลืนก่อนนอน" + (relation === AdviceRelation.After ? "หลัง" : "ก่อน") + "รับประทานอาหาร");
    }
    expect(frame).toEqual(before);
  });

  it.each([false, true])("keeps the edited patch dose on Amount with independentObject=%s", independent => {
    const text = "Apply 1 patch of estradiol at bedtime";
    const frame = fresh(parseInstructionActions("Apply patch at bedtime")[0]);
    frame.sourceText = text; frame.span = { start: 0, end: text.length };
    frame.args = [
      { role: AdviceArgumentRole.Object, text: independent ? "estradiol" : "1 patch of estradiol",
        normalized: independent ? "estradiol" : "1 patch of estradiol",
        quantity: independent ? { value: 20, unit: "mg" } : { value: 1, unit: "patch" },
        span: { start: 6, end: text.indexOf(" at ") } },
      { role: AdviceArgumentRole.Amount, text: "1 patch", quantity: { value: 1, unit: "patch" }, span: { start: 6, end: 13 } },
      { role: AdviceArgumentRole.Time, text: "bedtime", normalized: "HS", relation: AdviceRelation.On, i18n: { th: "ก่อนนอน" } }
    ];
    const row: FhirDosage = { method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 2, unit: "patch" } }],
      extension: [buildInstructionGraphExtension({ sourceText: text, sourceLocale: "en", primaryAdministrationSpan: frame.span, actions: [frame] })!] };
    const before = fresh(row);
    for (const input of views(row)) for (const locale of ["en", "th"]) {
      const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
      const patchUnit = locale === "th" ? "แผ่นแปะ" : "patches";
      expect(preview.split("2 " + patchUnit)).toHaveLength(2);
      expect(preview).not.toContain(locale === "th" ? "1 แผ่นแปะ" : "1 patch");
      expect(preview).toContain("estradiol");
      if (independent) expect(preview).toContain("20 mg");
    }
    expect(row).toEqual(before);
    expect(parseInstructionGraphExtension(row.extension)?.actions[0]).toMatchObject(frame);
  });

  it("keeps equal priming and administration amounts as separate events", () => {
    const frame = fresh(parseInstructionActions("Prime with 2 sprays")[0]); frame.sourceText = "";
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 2, unit: "spray" } }], route: { text: "intranasal" },
      extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
    const before = fresh(row);
    for (const input of views(row)) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split(/\.\s*/u).filter(Boolean).sort())
        .toEqual(["Prime with 2 sprays", "Use 2 sprays via nasal route"]);
      expect(th.split(/\.\s*/u).filter(Boolean).sort())
        .toEqual(["พ่นครั้งละ 2 พ่น ทางจมูก", "เตรียมอุปกรณ์พ่น 2 พ่น"].sort());
    }
    expect(row).toEqual(before);
  });
  it("still selects a dose-defining missing head from a spanless graph", () => {
    const frame = fresh(parseInstructionActions("Swallow 2 tablets before bedtime")[0]); frame.sourceText = "";
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
      extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
    const result = fromFhirDosage(fresh(row), { locale: "en", realizationMode: "normalized" });
    expect(instructionGraphRichPrimaryAction(result.meta.canonical.clauses[0])?.predicate.lemma).toBe("swallow");
    expect(result.longText).toMatch(/^Swallow\b/u);
    expect(result.longText).not.toContain("Use");
  });

  it.each(["where the surface feels rough", ""])("retains an untranslated authored site restriction: %s", sourceText => {
    const row: FhirDosage = { method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site: { text: "skin", extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-body-site-restriction", extension: [
        { url: "relation", valueCode: "where" }, { url: "sourceText", valueString: sourceText },
        { url: "predicateText", valueString: "rough" }, { url: "predicateForm", valueCode: "state" }
      ] }] } };
    const before = fresh(row);
    for (const input of views(row)) expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ทาครั้งละ 1 g ที่ผิวหนัง (" + (sourceText || "where rough") + ").");
    expect(row).toEqual(before);
  });
});


describe("round58 graph fidelity and current typed arguments", () => {
  const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
  const marker = (frame: AdviceFrame) => buildInstructionGraphExtension({
    sourceText: "", sourceLocale: "en", primaryAdministrationSpan: frame.span, actions: [frame]
  })!;
  const graphChild = (extensions: FhirExtension[] | undefined) => extensions!
    .find(item => item.url.endsWith("medication-instruction-graph"))!
    .extension!.find(item => item.url === "action")!;
  const views = (row: FhirDosage) => {
    const r6 = toDosageDetails([row]);
    return [[row], r6, fresh(toFhirR5Dosages(r6))] as const;
  };
  const preparation = (): AdviceFrame => ({
    ...fresh(parseInstructionActions("Dilute with water")[0]), sourceText: ""
  });
  const material = () => ({
    role: AdviceArgumentRole.Material, relation: AdviceRelation.With,
    text: "100 mL sterile water", normalized: "sterile water",
    i18n: { th: "น้ำปราศจากเชื้อ" }, quantity: { value: 100, unit: "mL" }
  });

  it.each(["r5", "r6"] as const)("retains opaque action children through the public graph codec and fresh %s projections", kind => {
    const action = fresh(parseInstructionActions("Swallow 1 tablet before bedtime")[0]);
    const known = marker(action);
    const unknown: FhirExtension = { url: "urn:round58:opaque-action", id: "kept-child", extension: [
      { url: "note", valueString: "preserve supplied action note" },
      { url: "nested", extension: [{ url: "zero", valueInteger: 0 }, { url: "flag", valueBoolean: false }] }
    ] };
    const supplied = fresh(known);
    graphChild([supplied]).extension!.push(unknown);
    const row = { method: { text: "Swallow" },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], extension: [supplied] } satisfies FhirDosage;
    const input = kind === "r5" ? [row] : { step: [{ component: [row] }] };
    const before = JSON.stringify(input);
    const parsed = parseInstructionGraphExtension(row.extension)!;
    const rebuilt = buildInstructionGraphExtension(parsed)!;
    expect(graphChild([rebuilt]).extension).toContainEqual(unknown);
    expect(graphChild([rebuilt]).extension!.filter(child => child.url !== unknown.url))
      .toEqual(graphChild([known]).extension);
    expect(buildInstructionGraphExtension(parseInstructionGraphExtension([known]))).toEqual(known);
    const rebuiltRow = { ...row, extension: [rebuilt] };
    const rebuiltInput = kind === "r5" ? [rebuiltRow] : { step: [{ component: [rebuiltRow] }] };
    for (const submitted of [input, rebuiltInput]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(submitted));
      const savedR5 = fresh(toFhirR5Dosages(fresh(projected.fhirNext)));
      for (const extensions of [projected.fhir[0].extension,
        projected.fhirNext.step![0].component[0].extension, savedR5[0].extension]) {
        expect(graphChild(extensions).extension).toContainEqual(unknown);
      }
      for (const wire of [projected.fhir, projected.fhirNext, savedR5]) {
        expect(formatSig(wire, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("1 tablet before sleep");
        expect(formatSig(wire, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("1 เม็ดก่อนนอน");
      }
    }
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each(["measured material", "unit-only destination"] as const)(
    "retains the preparation target without duplicating its quantity: %s", variant => {
      const frame: AdviceFrame = { ...preparation(),
        relation: variant === "measured material" ? AdviceRelation.With : AdviceRelation.To,
        args: variant === "measured material" ? [material()] : [{
          role: AdviceArgumentRole.Destination, relation: AdviceRelation.To,
          text: "100 mL", normalized: "mL", quantity: { value: 100, unit: "mL" }
        }] };
      const row: FhirDosage = { extension: [marker(frame)] };
      const before = JSON.stringify(row);
      for (const input of views(row)) {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toBe(variant === "measured material"
          ? "Dilute with 100 mL sterile water." : "Dilute to 100 mL.");
        expect(th).toContain("100 มิลลิลิตร");
        if (variant === "measured material") expect(th).toContain("น้ำปราศจากเชื้อ");
        expect(en.match(/100 mL/gu)).toHaveLength(1);
        expect(th.match(/100 มิลลิลิตร/gu)).toHaveLength(1);
      }
      expect(JSON.stringify(row)).toBe(before);
    });

  it.each([
    [AdviceRelation.Before, true], [AdviceRelation.Before, false],
    [AdviceRelation.After, true], [AdviceRelation.After, false]
  ] as const)("retains the temporal relation once for %s 08:00 (inline=%s)", (relation, inline) => {
    const frame: AdviceFrame = { ...preparation(), relation: inline ? relation : undefined,
      args: [{ ...material(), text: "sterile water", quantity: undefined },
        { role: AdviceArgumentRole.Time, relation, text: "08:00", normalized: "08:00" }] };
    const row: FhirDosage = { extension: [marker(frame)] };
    const before = JSON.stringify(row);
    const enExpected = "Dilute with sterile water " + relation + " 08:00";
    const thRelation = relation === AdviceRelation.Before ? "ก่อน" : "หลัง";
    expect(realizeInstructionAction(frame, "en")).toBe(enExpected);
    expect(realizeInstructionAction(frame, "th")).toContain(thRelation + "08:00");
    for (const input of views(row)) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(enExpected + ".");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("น้ำปราศจากเชื้อ");
      expect(th.match(new RegExp(thRelation + "08:00", "gu"))).toHaveLength(1);
      expect(th.match(new RegExp(thRelation, "gu"))).toHaveLength(1);
    }
    expect(JSON.stringify(row)).toBe(before);
  });

  it.each([
    ["external only", undefined, false], ["external matching display", "Sip gently", false],
    ["explicit method priority", undefined, true], ["explicit method despite external display", "Sip gently", true]
  ] as const)("resolves a code-only configured action while preserving method precedence: %s", (_name, display, explicit) => {
    const coding = { system: "http://snomed.info/sct", code: "421521009", ...(display ? { display } : {}) };
    const instructionActionMap: NonNullable<ParseOptions["instructionActionMap"]> = {
      "sip gently": { code: "sip-gently", display: "Sip gently", i18n: { th: "จิบเบา ๆ" },
        externalCodings: [{ system: coding.system, code: coding.code }] },
      ...(explicit ? { "swallow carefully": { code: "swallow-carefully", display: "Swallow carefully",
        i18n: { th: "กลืนอย่างระมัดระวัง" }, administrationMethod: { system: coding.system, code: coding.code } } } : {})
    };
    const options = { instructionActionMap };
    const row: FhirDosage = { method: { coding: [coding] }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
    const before = JSON.stringify(row);
    expect(resolveMedicationInstructionActionByMethod(coding, options)?.code)
      .toBe(explicit ? "swallow-carefully" : "sip-gently");
    expect(fromFhirDosage(row, { ...options, locale: "en", realizationMode: "normalized" }).longText)
      .toBe((explicit ? "Swallow carefully" : "Sip gently") + " 1 tablet.");
    expect(fromFhirDosage(row, { ...options, locale: "th", realizationMode: "normalized" }).longText)
      .toContain(explicit ? "กลืนอย่างระมัดระวัง" : "จิบเบา ๆ");
    expect(projectCanonicalCourse(importCanonicalCourse(row)).fhir[0].method?.coding).toEqual([coding]);
    expect(JSON.stringify(row)).toBe(before);
  });

  it.each(["changed", "unchanged", "graph-only"] as const)(
    "uses the current Site translation in a fresh rich primary: %s", variant => {
      const siteCoding = { system: "http://snomed.info/sct", code: "39937001", display: "Skin" };
      const frame: AdviceFrame = { ...fresh(parseInstructionActions("Apply 1 g thinly to skin")[0]),
        sourceText: "" };
      frame.args = frame.args.map(arg => arg.role === AdviceArgumentRole.Site ? {
        ...arg, text: "skin", normalized: "skin", coding: siteCoding, codings: [siteCoding],
        i18n: { th: "ผิวหนังเดิม" }
      } : arg);
      const text = variant === "changed" ? "ผิวหนังใหม่" : "ผิวหนังเดิม";
      const row: FhirDosage = { method: { text: "Apply" },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
        site: { text: "skin", coding: [siteCoding], ...(variant !== "graph-only" ? {
          _text: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
            { url: "lang", valueCode: "th" }, { url: "content", valueString: text }
          ] }] }
        } : {}) }, extension: [marker(frame)] };
      const before = JSON.stringify(row);
      for (const input of views(row)) {
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Apply 1 g thinly to skin.");
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(th).toContain("1 g");
        expect(th).toContain("บางๆ");
        // A missing structured translation does not delete matching graph-only wording.
        expect(th).toContain(text);
        if (variant === "changed") expect(th).not.toContain("ผิวหนังเดิม");
        expect(parseInstructionGraphExtension(toFhirR5Dosages(input)[0].extension)!
          .actions[0].args.find(arg => arg.role === AdviceArgumentRole.Site)?.i18n?.th).toBe("ผิวหนังเดิม");
      }
      expect(JSON.stringify(row)).toBe(before);
    });
});


describe("round58 cadence prose ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    ["three times daily", 1], ["twice daily", 2], ["Twice Daily", 1]
  ] as const)("keeps cadence prose %s subordinate to the current %s-per-day facts", (text, frequency) => {
    const code = { id: "authored-cadence-label", text,
      extension: [{ url: "https://example.test/timing-label-note", valueString: "retain authored label" }] };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code, repeat: { frequency, period: 1, periodUnit: "d" } } };
    const native: FhirR6DosageInstruction = { step: [{ component: [fresh(row)] }] };
    const before = fresh({ row, native });
    const saved = fresh(toFhirR5Dosages(native));
    const reopened = fresh(toDosageDetails(saved));
    for (const input of [row, native, saved, reopened]) {
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
        const rendered = formatSig(input, style, { locale, realizationMode: "normalized" });
        const cadence = locale === "th" ? frequency === 1 ? "วันละครั้ง" : "วันละ 2 ครั้ง"
          : style === "short" ? `${frequency}x/d` : frequency === 1 ? "once daily" : "twice daily";
        expect(rendered.split(cadence)).toHaveLength(2);
        if (locale === "en" && style === "long" && frequency === 2)
          expect(rendered.match(/twice daily/gu)).toHaveLength(1);
        else expect(rendered.toLowerCase()).not.toContain(text.toLowerCase());
      }
    }
    expect(saved[0].timing?.code).toEqual(code);
    expect(reopened.step![0].component[0].timing?.code).toEqual(code);
    expect(toDosageDetails([fresh(row)]).step![0].component[0].timing?.code).toEqual(code);
    expect({ row, native }).toEqual(before);
  });

  it("retains recognized cadence prose when there is no typed recurrence to replace it", () => {
    const code = { text: "twice daily", id: "label-without-repeat" };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { code } };
    const native: FhirR6DosageInstruction = { step: [{ component: [fresh(row)] }] };
    const before = fresh({ row, native });
    const saved = fresh(toFhirR5Dosages(native));
    const reopened = fresh(toDosageDetails(saved));
    for (const input of [row, native, saved, reopened]) {
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale, realizationMode: "normalized" }).match(/twice daily/gu)).toHaveLength(1);
    }
    expect(saved[0].timing).toEqual({ code });
    expect(reopened.step![0].component[0].timing).toEqual({ code });
    expect(toDosageDetails([fresh(row)]).step![0].component[0].timing).toEqual({ code });
    expect({ row, native }).toEqual(before);
  });
});


describe("round59 graph argument fidelity and current action coverage", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const actionChild = (marker: FhirExtension) => marker.extension!.find(entry => entry.url === "action")!;
  const waterArgument = (marker: FhirExtension) => actionChild(marker).extension!
    .find(entry => entry.url === "argument" && entry.extension?.some(child =>
      child.url === "text" && child.valueString === "water"))!;

  it.each(["r5", "r6"] as const)("retains opaque argument children through the public codec and fresh %s projections", kind => {
    const frame = fresh(parseInstructionActions("Mix with water")[0]);
    const water = frame.args.find(arg => arg.text === "water")!;
    water.quantity = { value: 100, unit: "mL" };
    const graph = { sourceText: "", sourceLocale: "en", actions: [frame] };
    const known = buildInstructionGraphExtension(graph)!;
    const supplied = fresh(known);
    const opaque: FhirExtension = { url: "https://example.test/clinic-argument-provenance", id: "water-note",
      extension: [{ url: "source", valueString: "authored water provenance" },
        { url: "flag", valueBoolean: false }, { url: "zero", valueInteger: 0 },
        { url: "nested", extension: [{ url: "value", valueString: "retain this complete child" }] }] };
    waterArgument(supplied).extension!.push(opaque);
    const row: FhirDosage = { extension: [supplied] };
    const input = kind === "r5" ? [row] : { step: [{ component: [row] }] };
    const before = fresh(input);
    const decoded = parseInstructionGraphExtension(row.extension)!;
    const rebuilt = buildInstructionGraphExtension(decoded)!;
    expect(waterArgument(rebuilt).extension).toContainEqual(opaque);
    expect(waterArgument(rebuilt).extension!.filter(entry => entry.url !== opaque.url))
      .toEqual(waterArgument(known).extension);
    expect(buildInstructionGraphExtension(parseInstructionGraphExtension([known]))).toEqual(known);
    expect(decoded.actions[0].args.find(arg => arg.text === "water")).toMatchObject({
      relation: AdviceRelation.With, quantity: { value: 100, unit: "mL" }
    });
    for (const submitted of [input, kind === "r5" ? [{ extension: [rebuilt] }] :
      { step: [{ component: [{ extension: [rebuilt] }] }] }]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(submitted));
      const saved = fresh(toFhirR5Dosages(fresh(projected.fhirNext)));
      for (const extensions of [projected.fhir[0].extension,
        projected.fhirNext.step![0].component[0].extension, saved[0].extension]) {
        const marker = extensions!.find(entry => entry.url.endsWith("medication-instruction-graph"))!;
        expect(waterArgument(marker).extension).toContainEqual(opaque);
      }
      for (const wire of [projected.fhir, projected.fhirNext, saved]) {
        const rendered = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
        expect(rendered).toContain("water");
        expect(rendered).toContain("100 mL");
      }
    }
    expect(input).toEqual(before);
  });

  it.each([
    ["more than half a tablet", 0.5, ">"],
    ["more than half of a tablet", 0.5, ">"],
    ["more than 0.5 tablet", 0.5, ">"],
    ["at most a quarter of a tablet", 0.25, "<="]
  ] as const)("keeps the prohibited qualified amount and source span: %s", (amount, value, comparator) => {
    const source = "Do not swallow " + amount;
    const frame = parseInstructionActions(source)[0];
    expect(frame.polarity).toBe(AdvicePolarity.Negate);
    const argument = frame.args.find(arg => arg.role === AdviceArgumentRole.Amount)!;
    expect(argument?.quantity).toEqual({ value, unit: "tab", comparator });
    expect(argument.text).toBe(amount);
    expect(source.slice(argument.span!.start, argument.span!.end)).toBe(amount);
    const marker = buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: [frame] })!;
    const reopened = parseInstructionGraphExtension([fresh(marker)])!.actions[0];
    expect(reopened.polarity).toBe(AdvicePolarity.Negate);
    expect(reopened.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
      .toMatchObject({ value, unit: "tab", comparator });
    for (const graph of [{ sourceText: source, sourceLocale: "en", actions: [frame] },
      parseInstructionGraphExtension([fresh(marker)])!]) {
      expect(realizeInstructionGraph(graph, "en")).toBe(source);
      expect(realizeInstructionGraph(graph, "th")).toBe(comparator === ">"
        ? "ห้ามกลืน มากกว่า 0.5 เม็ด"
        : "ห้ามกลืน ไม่เกิน 0.25 เม็ด");
    }
  });

  it.each(["Take 1 tablet", "Take 1 tablet slowly", "Take 1 tablet if SBP > 160"])(
    "omits only a covered bare primary after a fresh dose edit: %s", source => {
      const parsed = parsePublicSig(source);
      const original = fresh(toFhirR5Dosages(parsed.fhir)[0]);
      const conditionAt = source.indexOf(" if");
      const graph = { sourceText: source, sourceLocale: "en",
        primaryAdministrationSpan: { start: 0, end: conditionAt >= 0 ? conditionAt : source.length },
        actions: fresh(parseInstructionActions(source)),
        coverage: { complete: true, ratio: 1, understoodCharacters: source.length, opaqueCharacters: 0 } };
      const marker = buildInstructionGraphExtension(graph)!;
      original.extension = (original.extension ?? []).filter(entry => !entry.url.endsWith("medication-instruction-graph"));
      original.extension.push(marker);
      const edited = fresh(original);
      edited.doseAndRate![0].doseQuantity!.value = 2;
      const before = fresh(edited);
      for (const input of [[edited], toDosageDetails([fresh(edited)]),
        fresh(toFhirR5Dosages(toDosageDetails([fresh(edited)])))]) {
        for (const locale of ["en", "th"]) {
          const rendered = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(rendered).toContain(locale === "en" ? "2 tablets" : "2 เม็ด");
          expect(rendered.match(locale === "en"
            ? /(?:^|[^0-9.])2 tablets(?![A-Za-z0-9])/gu
            : /(?:^|[^0-9.])2 เม็ด/gu)).toHaveLength(1);
          expect(rendered).not.toContain(locale === "en" ? "1 tablet" : "1 เม็ด");
          expect(rendered).not.toMatch(locale === "en" ? /[.]\s*Take[.]/u : /[.]\s*รับประทาน[.]/u);
          if (source.includes("slowly")) expect(rendered).toContain("slowly");
          if (conditionAt >= 0) expect(rendered.match(/SBP > 160/gu)).toHaveLength(1);
        }
      }
      expect(edited).toEqual(before);
      expect(edited.extension).toContainEqual(marker);
      expect(formatSig([original], "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("1 tablet");
    });
});


describe("round62 selected action ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([["mix", false], ["mix", true], ["clinic-mix", false], ["clinic-mix", true]] as const)(
    "retains the selected procedure dose with shared code %s (selected first %s)", (code, selectedFirst) => {
    const selected = { code, display: "Disperse", semanticClass: "procedure",
      procedural: true, acceptsAmount: true, definesDose: true,
      argumentParser: "amount-material-destination" as const, realizer: "amount-material-destination" as const };
    const other = { ...getMedicationInstructionAction("mix")!, code, display: "Blend",
      aliases: [], definesDose: false };
    const options: ParseOptions = { instructionActionMap: selectedFirst
      ? { disperse: selected, blend: other } : { blend: other, disperse: selected } };
    const beforeOptions = JSON.stringify(options);
    const parsed = parsePublicSig("Disperse 2 tablets in water", options);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toEqual({ value: 2, unit: "tab" });
    expect(clause.instructionGraph!.actions).toHaveLength(1);
    const action = clause.instructionGraph!.actions[0];
    expect(action.predicate).toMatchObject({ lemma: code, display: "Disperse", semanticClass: "procedure" });
    if (code === "clinic-mix") expect(clause.evidence.some(item => item.rule === "hpsg.lex.patientInstruction.procedure")).toBe(true);
    expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Amount).map(arg => arg.quantity))
      .toEqual([{ value: 2, unit: "tab" }]);
    const values = [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toDosageDetails(fresh(parsed.fhir)))];
    for (const input of values) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(course.stages[0].administrations[0].amounts).toMatchObject([
        { quantity: { value: 2, unit: "tab" } },
      ]);
      expect(JSON.stringify(input)).toBe(before);
    }
    for (const row of [parsed.fhir[0], parsed.fhirNext.step![0].component[0]])
      expect(row.doseAndRate).toMatchObject([{ doseQuantity: { value: 2, unit: "tab" } }]);
    expect(parsed.longText).toBe("Disperse 2 tablets in water.");
    const edited = fresh(parsed.fhir);
    edited[0].doseAndRate![0].doseQuantity!.value = 3;
    const beforeEdit = JSON.stringify(edited), r6 = toDosageDetails(edited);
    for (const input of [edited, fresh(r6), fresh(toFhirR5Dosages(r6))])
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        expect(formatSig(input, "long", { ...options, locale: "en", realizationMode }))
          .toBe("Disperse 3 tablets in water.");
        // This selected head has no declared Thai label. Its shared code
        // cannot borrow the unrelated built-in Mix translation.
        expect(formatSig(input, "long", { ...options, locale: "th", realizationMode }))
          .toBe("Disperse 3 เม็ดในน้ำ.");
      }
    expect(JSON.stringify(edited)).toBe(beforeEdit);
    expect(JSON.stringify(options)).toBe(beforeOptions);
  });

  it.each([false, true])("retains the selected Thai action label through saved roundtrip display (custom %s)", custom => {
    const options: ParseOptions | undefined = custom ? { instructionActionMap: {
      rinse: { ...getMedicationInstructionAction("rinse")!, i18n: { th: "ชะล้าง" }, roundtripI18n: undefined }
    } } : undefined;
    const beforeOptions = JSON.stringify(options);
    const parsed = parsePublicSig("Take 1 tablet daily; rinse with water", options);
    expect(parsed.meta.canonical.clauses[0].instructionGraph!.actions.find(action => action.predicate.lemma === "rinse")?.predicate)
      .toMatchObject({ display: "Rinse", i18n: { th: custom ? "ชะล้าง" : "ล้าง" } });
    const edited = fresh(parsed.fhir);
    edited[0].doseAndRate![0].doseQuantity!.value = 2;
    const r6 = toDosageDetails(edited);
    for (const input of [edited, fresh(r6), fresh(toFhirR5Dosages(r6))]) {
      const before = JSON.stringify(input);
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        const label = custom ? "ชะล้าง" : realizationMode === "roundtrip" ? "ล้างออก" : "ล้าง";
        const take = realizationMode === "normalized" ? "รับประทานครั้งละ" : "รับประทาน";
        // The saved frame owns its translation without the original parse options.
        expect(formatSig(input, "long", { locale: "th", realizationMode }))
          .toBe(`${take} 2 เม็ด วันละครั้ง. ${label}ด้วยน้ำ.`);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(options)).toBe(beforeOptions);
  });

  it.each((["none", "minimal", "procedure"] as const).flatMap(kind => [
    { kind, source: "Take 1 tablet at onset of pain, call your doctor" },
    { kind, source: "Take 1 tablet when pain begins then call your doctor" }
  ]))(
    "keeps the built-in dose's pain onset beside an independent call ($kind collision): $source", ({ kind, source }) => {
      const options: ParseOptions | undefined = kind === "none" ? undefined : { instructionActionMap: {
        "custom-mix": kind === "minimal"
          ? { code: "take", display: "Custom mix", procedural: true, definesDose: false }
          : { ...getMedicationInstructionAction("mix")!, code: "take", display: "Custom mix",
            aliases: [], procedural: true, definesDose: false,
            primaryAdministrationHead: false, administrationMethod: undefined },
      } };
      const beforeOptions = JSON.stringify(options);
      const parsed = parsePublicSig(source, options);
      expect(parsed.meta.canonical.clauses).toHaveLength(1);
      const clause = parsed.meta.canonical.clauses[0];
      expect(clause.dose).toEqual({ value: 1, unit: "tab" });
      expect(clause.prn).toMatchObject({ enabled: true, reason: {
        text: "pain", triggerPhase: "onset",
        coding: { system: "http://snomed.info/sct", code: "22253000", display: "Pain" },
      } });
      expect(clause.instructionGraph!.actions).toHaveLength(1);
      const call = clause.instructionGraph!.actions[0];
      expect(call.predicate.lemma).toBe("call");
      expect(call.relation).toBeUndefined();
      expect(call.args).toEqual([{ role: AdviceArgumentRole.Object, text: "your doctor", normalized: "your doctor" }]);
      const values = [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
        fresh(toDosageDetails(fresh(parsed.fhir)))];
      for (const input of values) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        expect(course.stages[0].administrations[0]).toMatchObject({
          amounts: [{ quantity: { value: 1, unit: "tab" } }], asNeeded: true,
        });
        expect(JSON.stringify(input)).toBe(before);
      }
      for (const row of [parsed.fhir[0], parsed.fhirNext.step![0].component[0]]) {
        expect(row.doseAndRate).toMatchObject([{ doseQuantity: { value: 1, unit: "tab" } }]);
        expect(row.asNeeded).toBe(true);
        expect(row.asNeededFor).toMatchObject([{ text: "pain",
          coding: [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain" }],
          extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-prn-trigger-phase", valueCode: "onset" }],
        }]);
      }
      expect(parsed.longText).toBe("Take 1 tablet orally at onset of pain; then call your doctor.");
      expect(JSON.stringify(options)).toBe(beforeOptions);
    });
});

describe("round59 stored action codes keep their selected lexical meaning", () => {
  const configured = { ...getMedicationInstructionAction("mix")!, code: "take", aliases: [],
    display: "Custom mix", procedural: true, definesDose: false };
  it.each([false, true])("keeps both dosage alternatives with a distinct configured code collision (%s)", custom => {
    const options: ParseOptions | undefined = custom ? { instructionActionMap: { "custom-mix": configured } } : undefined;
    const source = "Take 1 tablet in the morning or take 2 tablets at bedtime";
    const result = parsePublicSig(source, options);
    expect(result.meta.canonical.clauses).toHaveLength(2);
    const administrations = result.meta.canonical.course.stages[0].administrations;
    expect(administrations).toHaveLength(2);
    expect(administrations.map(item => item.amounts![0].quantity?.value)).toEqual([1, 2]);
    expect(administrations.map(item => item.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    expect(administrations.map(item => item.choice)).toEqual([
      { groupId: "choice-1", branchId: "branch-1" }, { groupId: "choice-1", branchId: "branch-2" }
    ]);
    expect(result.longText).toContain("Choose one:");
    expect(result.longText).toContain("1 tablet orally in the morning");
    expect(result.longText).toContain("2 tablets orally at bedtime");
    expect(result.longText).not.toContain("Custom mix");
  });
  it.each(["custom-mix", "take"])("retains the configured procedural meaning of its authored surface: %s", surface => {
    const options: ParseOptions = { instructionActionMap: { [surface]: configured } };
    const source = surface + " with water";
    const frame = parseInstructionActions(source, 0, options)[0];
    expect(frame.predicate).toMatchObject({ lemma: "take", semanticClass: "prepare", display: "Custom mix" });
    expect(frame.args).toContainEqual(expect.objectContaining({ text: "water", relation: AdviceRelation.With }));
    const result = parsePublicSig(source, options);
    expect(result.longText.toLowerCase()).toContain("custom mix with water");
    expect(result.meta.canonical.course.stages[0].administrations[0].amounts).toBeUndefined();
    const savedGraph = parseInstructionGraphExtension([buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!])!;
    expect(realizeInstructionGraph(savedGraph, "en")).toContain("Custom mix with water");
  });
});


describe("round61 independent Time relation coverage", () => {
  it.each([AdviceRelation.Until, AdviceRelation.During, AdviceRelation.In, AdviceRelation.On, undefined])(
    "retains the scheduled morning beside an independent %s relation", relation => {
      const original = parseInstructionActions("Hold the eyelid")[0];
      const frame = { ...original, args: [...original.args, {
        role: AdviceArgumentRole.Time, text: "morning", normalized: EventTiming.Morning,
        relation, i18n: { en: "morning", th: "ตอนเช้า" }
      }] };
      const graph = { sourceText: "", sourceLocale: "en", actions: [frame], primaryAdministrationSpan: frame.span };
      const clause = { ...parsePublicSig("in the morning").meta.canonical.clauses[0],
        sourceHasStructuredEvents: false, instructionGraph: graph };
      const before = JSON.stringify(graph);
      const coversPoint = relation === undefined || relation === AdviceRelation.In || relation === AdviceRelation.On;
      for (const locale of ["en", "th"]) {
        const coverage = { singleScheduledEvent: false };
        const text = realizeRichPrimaryWithCanonicalDose(frame, clause, locale, undefined, coverage);
        expect(text).toContain(locale === "en" ? "morning" : "เช้า");
        expect(coverage.singleScheduledEvent).toBe(coversPoint);
        const preview = formatCanonicalClause(clause, "long", resolveSigLocalization(locale), { realizationMode: "normalized" });
        expect(preview.match(locale === "en" ? /morning/gu : /เช้า/gu)).toHaveLength(coversPoint ? 1 : 2);
        if (relation === AdviceRelation.Until) expect(text).toContain(locale === "en" ? "until" : "จนกว่า");
        if (relation === AdviceRelation.During) expect(text).toContain(locale === "en" ? "during" : "ระหว่าง");
        if (!coversPoint) {
          const directional = relation === AdviceRelation.Until
            ? locale === "en" ? "until the morning" : "จนกว่าตอนเช้า"
            : locale === "en" ? "during the morning" : "ระหว่างตอนเช้า";
          expect(preview.split(directional)).toHaveLength(2);
          const scheduled = preview.replace(directional, "");
          expect(scheduled.match(locale === "en" ? /in the morning/gu : /ตอนเช้า/gu)).toHaveLength(1);
        }
      }
      expect(JSON.stringify(graph)).toBe(before);
    });
});


describe("round62 review: instruction argument ownership", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (row: FhirDosage) => {
    const r6 = fresh(toDosageDetails([fresh(row)]));
    return [fresh(row), r6, fresh(toFhirR5Dosages(r6))];
  };

  it.each(["Dilute 1 mL at 08:00 with saline to 10 mL", "Dilute 1 mL with saline to 10 mL at 08:00"])(
    "keeps material and destination complements on either side of a clock: %s", source => {
      const frame = parseInstructionActions(source)[0];
      expect(frame.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: 1, unit: "mL" }) }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "08:00:00" }),
        expect.objectContaining({ relation: AdviceRelation.With }),
        expect.objectContaining({ relation: AdviceRelation.To, quantity: expect.objectContaining({ value: 10, unit: "mL" }) })
      ]));
      const graph = { sourceText: "", sourceLocale: "en", actions: [{ ...fresh(frame), sourceText: "" }] };
      const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
      for (const value of views(row)) for (const locale of ["en", "th"]) {
        const text = formatSig(value, "long", { locale, realizationMode: "normalized" });
        expect(text.match(locale === "en" ? /(?:^|[^0-9])1 mL/gu : /(?:^|[^0-9])1 มิลลิลิตร/gu)).toHaveLength(1);
        expect(text.match(locale === "en" ? /10 mL/gu : /10 มิลลิลิตร/gu)).toHaveLength(1);
        expect(text.match(/08:00/gu)).toHaveLength(1);
        expect(text.match(/saline/gu)).toHaveLength(1);
      }
    });

  it.each([false, true])("selects exact case-sensitive saved proposal codes independently of map order: %s", reverse => {
    const lower = { code: "clinic-rinse", display: "Rinse gently", semanticClass: "prepare", procedural: true };
    const upper = { code: "CLINIC-RINSE", display: "Rinse thoroughly", semanticClass: "prepare", procedural: true };
    const source = "Agitate bottle";
    for (const [code, display] of [["clinic-rinse", "Rinse gently"], ["CLINIC-RINSE", "Rinse thoroughly"]]) {
      const options: ParseOptions = {
        instructionActionMap: reverse ? { thorough: upper, gentle: lower } : { gentle: lower, thorough: upper },
        instructionSemanticResolvers: request => request.sourceText === source ? { actions: [{
          action: code, range: { start: 0, end: source.length },
          args: [{ role: AdviceArgumentRole.Container, range: { start: 8, end: 14 }, concept: "bottle" }]
        }] } : undefined
      };
      const parsed = parsePublicSig(source, options);
      const action = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
      expect(action.predicate).toMatchObject({ lemma: code, display });
      expect(action.predicate.codings).toContainEqual(expect.objectContaining({ code }));
      const saved = parseInstructionGraphExtension([buildInstructionGraphExtension({
        sourceText: "", sourceLocale: "en", actions: [fresh(action)]
      })!])!;
      expect(saved.actions[0].predicate.lemma).toBe(code);
      expect(realizeInstructionGraph(saved, "en")).toContain(display);
    }
  });

  it.each(["at 10:00", "daily"])("localizes an unchanged typed amount independently of opaque manner: %s", timing => {
    const source = "Swallow 1 tablet slowly with water " + timing;
    const options = { locale: "th", realizationMode: "normalized" as const };
    for (const parseOptions of [undefined, options]) {
      const parsed = parsePublicSig(source, parseOptions), before = fresh(parsed.fhir);
      const primary = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
      expect(primary.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" },
        span: { start: 8, end: 16 }
      }));
      if (parseOptions) {
        expect(parsed.longText).toContain("1 เม็ด");
        expect(parsed.longText).not.toContain("tablet");
      }
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir[0]),
        fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const original = fresh(input);
        const text = formatSig(input, "long", options);
        expect(text.match(/\b1 เม็ด/gu)).toHaveLength(1);
        expect(text).not.toContain("tablet");
        expect(text).toContain("กลืน");
        expect(text).toContain("slowly");
        expect(text).toContain("น้ำ");
        expect(text).toContain(timing === "daily" ? "วันละครั้ง" : "10:00");
        expect(input).toEqual(original);
      }
      expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "roundtrip" })).toBe(source);
      const roundtrip = { locale: "en", realizationMode: "roundtrip" as const };
      if (!parseOptions) expect(formatSig(fresh(parsed.fhir), "long", roundtrip)).toBe(source);
      else {
        const previews = [formatSig(fresh(parsed.fhir[0]), "long", roundtrip),
          formatSig(fresh(parsed.fhir), "long", roundtrip),
          formatSig(fresh(parsed.fhirNext), "long", roundtrip),
          fromFhirDosage(fresh(parsed.fhir[0]), roundtrip).longText];
        for (const text of previews) {
          expect(text.match(/\b1 tablet\b/gu)).toHaveLength(1);
          expect(text).toContain("slowly");
          expect(text).toContain(timing === "daily" ? "once daily" : "10:00");
        }
      }
      expect(parsed.fhir).toEqual(before);
    }
  });

  it.each([
    ["after a light meal with water", "with water after a light meal", "ร่วมกับน้ำหลังa light meal"],
    ["after a light meal", "after a light meal", "หลังa light meal"],
    ["before a light meal with water", "with water before a light meal", "ร่วมกับน้ำก่อนa light meal"],
    ["with water after a light meal", "with water after a light meal", "ร่วมกับน้ำหลังa light meal"],
    ["with water before a light meal", "with water before a light meal", "ร่วมกับน้ำก่อนa light meal"],
    ["with water", "with water", "ร่วมกับน้ำ"]
  ])("keeps each independently governed meal and water complement once: %s", (tail, enTail, thTail) => {
    const source = "Swallow 1 tablet " + tail;
    const graph = { sourceText: source, actions: parseInstructionActions(source) };
    const before = JSON.stringify(graph);
    expect(realizeInstructionGraph(graph, "en")).toBe("Swallow 1 tablet " + enTail);
    expect(realizeInstructionGraph(graph, "th")).toBe("กลืน 1 เม็ด" + thTail);
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    for (const input of [importCanonicalCourse(row), JSON.parse(JSON.stringify([row])),
      JSON.parse(JSON.stringify(toDosageDetails([row])))]) {
      const saved = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Swallow 1 tablet " + enTail + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("กลืน 1 เม็ด" + thTail + ".");
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(graph)).toBe(before);
  });

  it.each([
    ["a clinic meal", "a clinic meal"],
    ["the clinic meal", "clinic meal"]
  ])("retains a caller-selected meal nominal before its separate water complement: %s", (nominal, alias) => {
    const source = "Swallow 1 tablet after " + nominal + " with water";
    const options: ParseOptions = { instructionConceptMap: {
      [alias]: { code: "clinic-meal", role: AdviceArgumentRole.MealState,
        display: "clinic meal", i18n: { th: "อาหารของคลินิก" } }
    } };
    const graph = { sourceText: source, actions: parseInstructionActions(source, 0, options) };
    expect(graph.actions).toHaveLength(1);
    expect(graph.actions[0].sourceText).toBe(source);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.MealState, conceptId: "clinic-meal"
    }));
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Substance, conceptId: "water", relation: AdviceRelation.With
    }));
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    for (const input of [importCanonicalCourse(row), ...views(row)]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Swallow 1 tablet with water after clinic meal.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("กลืน 1 เม็ดร่วมกับน้ำหลังอาหารของคลินิก.");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retires a neutral edited clock while preserving a directional clock constraint", () => {
    const source = "Swallow 1 tablet slowly with water at 10:00";
    const parsed = parsePublicSig(source), original = fresh(parsed.fhir[0]);
    const graph = fresh(parsed.meta.canonical.clauses[0].instructionGraph!);
    const primary = graph.actions.find(action => action.predicate.lemma === "swallow")!;
    expect(primary.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "10:00:00" }));
    primary.args.push({ role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00", relation: AdviceRelation.After });
    const marker = buildInstructionGraphExtension(graph)!;
    original.extension = [...(original.extension ?? []).filter(extension => extension.url !== marker.url), marker];
    const saved = fresh(withDosageEditProvenance([original], source)[0]);
    saved.timing!.repeat!.timeOfDay = ["11:00:00"];
    const before = fresh(saved);
    for (const value of views(saved)) for (const locale of ["en", "th"]) {
      const text = formatSig(value, "long", { locale, realizationMode: "normalized" });
      expect(text.match(locale === "en" ? /after 08:00/gu : /หลัง08:00/gu)).toHaveLength(1);
      expect(text.match(/11:00/gu)).toHaveLength(1);
      expect(text).not.toContain("10:00");
      expect(importCanonicalCourse(value).stages[0].administrations[0].amounts![0].quantity)
        .toMatchObject({ value: 1, unit: "tab" });
      expect(text).toContain(locale === "en" ? "Swallow" : "กลืน");
      // The owned Amount localizes independently; the uncoded manner stays verbatim.
      expect(text).toContain(locale === "en" ? "slowly 1 tablet" : "slowly 1 เม็ด");
      if (locale === "th") expect(text).not.toContain("tablet");
    }
    expect(saved).toEqual(before);
    expect(saved.extension).toContainEqual(marker);
  });
});

describe("round63 instruction complement and saved coding ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    ["Dilute before 08:00 to 10 mL", undefined, undefined],
    ["Dilute 1 mL before 08:00 to 10 mL", 1, undefined],
    ["Dilute before 08:00 with 100 mL saline to 10 mL", undefined, 100]
  ] as const)("keeps complement quantities outside the head Amount: %s", (source, expected, vehicle) => {
    const frame = parseInstructionActions(source)[0];
    const amounts = frame.args.filter(arg => arg.role === AdviceArgumentRole.Amount);
    expect(amounts.map(arg => arg.quantity?.value)).toEqual(expected === undefined ? [] : [expected]);
    expect(frame.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Destination, quantity: expect.objectContaining({ value: 10, unit: "mL" })
    }));
    const beforeTime = frame.args.filter(arg => arg.role === AdviceArgumentRole.Time && arg.relation === AdviceRelation.Before);
    expect(beforeTime).toHaveLength(1);
    expect(beforeTime[0].text).toBe("08:00");
    const rendered = realizeInstructionAction({ ...frame, sourceText: "" }, "en");
    expect(rendered.match(/10 mL/gu)).toHaveLength(1);
    expect(rendered.match(/before 08:00/gu)).toHaveLength(1);
    if (vehicle !== undefined) {
      expect(frame.args).toContainEqual(expect.objectContaining({ relation: AdviceRelation.With,
        quantity: expect.objectContaining({ value: vehicle, unit: "mL" }) }));
      expect(rendered.match(/100 mL/gu)).toHaveLength(1);
    }
    if (expected !== undefined) expect(rendered.match(/(?:^|[^0-9])1 mL/gu)).toHaveLength(1);
  });

  it("keeps an administration amount following a temporal adjunct", () => {
    const frame = parseInstructionActions("Take before meals 5 mL")[0];
    expect(frame.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: 5, unit: "mL" })
    }));
  });

  it.each([false, true])("reconciles the selected preparation before an amountless drink (selected first %s)", selectedFirst => {
    const selected = { code: "clinic-mix", display: "Disperse", semanticClass: "procedure",
      procedural: true, acceptsAmount: true, definesDose: true,
      argumentParser: "amount-material-destination" as const, realizer: "amount-material-destination" as const };
    const other = { ...getMedicationInstructionAction("mix")!, code: "clinic-mix", display: "Blend",
      aliases: [], definesDose: false };
    const options: ParseOptions = { instructionActionMap: selectedFirst
      ? { disperse: selected, blend: other } : { blend: other, disperse: selected } };
    const source = "Disperse 2 tablets in water, then drink slowly";
    const parsed = parsePublicSig(source, options);
    const wire = fresh(parsed.fhirNext);
    wire.step![0].component[0].doseAndRate![0].doseQuantity!.value = 3;
    const before = fresh(wire);
    for (const input of [wire, fresh(toFhirR5Dosages(wire))]) {
      const text = formatSig(input, "long", { ...options, locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/Disperse 3 tablets in water/u);
      expect(text).toMatch(/drink slowly/iu);
      expect(text).not.toMatch(/2 tablets|drink 3 tablets/iu);
      expect(text.match(/3 tablets/gu)).toHaveLength(1);
    }
    expect(wire).toEqual(before);
  });

  it.each([false, true].flatMap(translated => [false, true].map(opaque => ({ translated, opaque }))))(
    "retains saved Coding display metadata (translations $translated, opaque $opaque)", ({ translated, opaque }) => {
    const frame = fresh(parseInstructionActions("Swallow 1 tablet")[0]);
    frame.predicate.codings = [{ system: "urn:test:action", code: "swallow", display: "Swallow",
      _display: { id: "clinic-label", ...(opaque ? { extension: [{ url: "urn:test:display", valueInteger: 7 }] } : {}) },
      ...(translated ? { i18n: { th: "กลืน" } } : {}) }];
    const source = { sourceText: "", sourceLocale: "en", actions: [frame] };
    const before = fresh(source);
    const first = buildInstructionGraphExtension(source)!;
    const rebuilt = buildInstructionGraphExtension(parseInstructionGraphExtension([first])!)!;
    for (const value of [first, rebuilt]) {
      const action = value.extension!.find(item => item.url === "action")!;
      const coding = action.extension!.find(item => item.url === "predicateCoding")!.valueCoding!;
      expect(coding._display?.id).toBe("clinic-label");
      if (opaque) expect(coding._display?.extension).toContainEqual({ url: "urn:test:display", valueInteger: 7 });
      const translation = coding._display?.extension?.find(item => item.url === "http://hl7.org/fhir/StructureDefinition/translation");
      if (translated) expect(translation?.extension).toEqual(expect.arrayContaining([
        { url: "lang", valueCode: "th" }, { url: "content", valueString: "กลืน" }
      ]));
      else expect(translation).toBeUndefined();
    }
    expect(source).toEqual(before);
  });

  it("does not create display metadata when the coding has none", () => {
    const frame = fresh(parseInstructionActions("Swallow 1 tablet")[0]);
    frame.predicate.codings = [{ system: "urn:test:action", code: "swallow", display: "Swallow" }];
    const value = buildInstructionGraphExtension({ sourceText: "", actions: [frame] })!;
    const action = value.extension!.find(item => item.url === "action")!;
    expect(action.extension!.find(item => item.url === "predicateCoding")!.valueCoding!._display).toBeUndefined();
  });
});


describe("round65 structured cadence and action ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([undefined, 90])("retains frequency and authored seconds in both locale previews (%s)", periodMax => {
    const repeat = { frequency: 2, period: 60, ...(periodMax ? { periodMax } : {}), periodUnit: "s" as const };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }], timing: { repeat } };
    const r6 = toDosageDetails([row]);
    for (const input of [row, fresh(r6), importCanonicalCourse(row)]) {
      const before = fresh(input);
      expect(formatSig(input, "long", { locale: "en" }))
        .toContain(periodMax ? "twice every 60 to 90 seconds" : "twice every 60 seconds");
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale: "th" }))
          .toContain(periodMax ? "2 ครั้ง ทุก 60 ถึง 90 วินาที" : "2 ครั้ง ทุก 60 วินาที");
      expect(input).toEqual(before);
    }
    expect(row.timing!.repeat).toEqual(repeat);
    expect(r6.step![0].component[0].timing!.repeat).toEqual(repeat);
  });

  it.each([false, true])("keeps a mixing vehicle and container in either saved argument order (%s)", reverse => {
    const frame = fresh(parseInstructionActions("Mix powder with water")[0]);
    frame.sourceText = "";
    frame.args = [
      { role: AdviceArgumentRole.Theme, text: "powder", normalized: "powder", i18n: { en: "the powder", th: "ผงยา" } },
      { role: AdviceArgumentRole.Substance, text: "water", normalized: "water", i18n: { en: "water", th: "น้ำ" },
        relation: AdviceRelation.With, quantity: { value: 100, unit: "mL" } },
      { role: AdviceArgumentRole.Container, text: "cup", normalized: "cup", i18n: { en: "a cup", th: "ถ้วย" }, relation: AdviceRelation.In }
    ];
    if (reverse) [frame.args[1], frame.args[2]] = [frame.args[2], frame.args[1]];
    const marker = buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!;
    const before = fresh(marker), reopened = parseInstructionGraphExtension([fresh(marker)])!.actions[0];
    const en = realizeInstructionAction(reopened, "en"), th = realizeInstructionAction(reopened, "th");
    expect(en).toContain("the powder");
    expect(en.match(/with 100 mL water/gu)).toHaveLength(1);
    expect(en.match(/in a cup/gu)).toHaveLength(1);
    expect(th).toContain("ผงยา");
    expect(th).toContain("น้ำ 100 มิลลิลิตร");
    expect(th).toContain("ในถ้วย");
    expect(marker).toEqual(before);
  });

  it.each([false, true])("keeps a selected site's relation beside an independent application instrument (material first=%s)", materialFirst => {
    const frame = fresh(parseInstructionActions("Apply cream")[0]);
    frame.sourceText = ""; frame.relation = AdviceRelation.With; frame.predicate.realizer = "default";
    frame.args = [
      { role: AdviceArgumentRole.Theme, text: "cream", normalized: "cream", i18n: { en: "the cream", th: "ครีม" } },
      { role: AdviceArgumentRole.Site, text: "rash", normalized: "rash", i18n: { en: "the rash", th: "ผื่น" }, relation: AdviceRelation.To },
      { role: AdviceArgumentRole.Material, text: "cotton swab", normalized: "cotton swab", i18n: { en: "a cotton swab", th: "สำลี" }, relation: AdviceRelation.With }
    ];
    if (materialFirst) [frame.args[1], frame.args[2]] = [frame.args[2], frame.args[1]];
    const marker = buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!;
    const before = fresh(marker), reopened = parseInstructionGraphExtension([fresh(marker)])!.actions[0];
    const en = realizeInstructionAction(reopened, "en"), th = realizeInstructionAction(reopened, "th");
    expect(en).toContain("the cream"); expect(en).toContain("to the rash"); expect(en).toContain("with a cotton swab");
    expect(th).toContain("ครีม"); expect(th).toContain("ผื่น"); expect(th).toContain("สำลี");
    expect(marker).toEqual(before);
  });

  it("does not replace an explicit primary with a later equal-valued independent action", () => {
    const source = "Take 1 tablet, then drink 5 mL with water";
    const actions = parseInstructionActions(source);
    const marker = buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en",
      primaryAdministrationSpan: actions[0].span, actions })!;
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 5, unit: "mL" } }], extension: [marker] };
    const before = fresh(row), imported = fromFhirDosage(row);
    expect(instructionGraphRichPrimaryAction(imported.meta.canonical.clauses[0])).toBeUndefined();
    for (const input of [row, fresh(toDosageDetails([row]))]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.match(/5 mL/gu)).toHaveLength(2);
      expect(text.toLowerCase()).toContain("drink 5 ml with water");
      expect(text).not.toContain("1 tablet");
    }
    expect(row).toEqual(before);
  });
});

describe("round65 composed meal-state ownership", () => {
  it("uses registered water wording while retaining an opaque qualification", () => {
    const plain = parseSig("Take 1 tablet with water");
    expect(formatSig(plain.meta.canonical.course!, "long", { locale: "th" })).toContain("น้ำ");
    const qualified = parseSig("Take 1 tablet with cool water");
    expect(formatSig(qualified.meta.canonical.course!, "long", { locale: "th" })).toContain("cool water");
  });
  it.each(["empty stomach", "an empty stomach"])("retains coded %s and its independent water adjunct once", nominal => {
    const source = "Take 1 tablet on " + nominal + " with water; wait 30 minutes before food, drink, or other meds";
    const parsed = parseSig(source), clause = parsed.meta.canonical.clauses[0];
    expect(clause.additionalInstructions?.some(instruction => instruction.coding?.code === "717154004")).toBe(true);
    expect(clause.additionalInstructions?.flatMap(instruction => instruction.frames ?? []).flatMap(frame => frame.args))
      .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance, conceptId: "water" }));
    const original = JSON.stringify([parsed.fhir, parsed.fhirNext]);
    for (const value of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const en = formatSig(value, "long", { locale: "en" });
      expect(en.match(/1 tablet/giu)).toHaveLength(1);
      expect(en).toContain("empty stomach");
      expect(en).toContain("water");
      expect(en).toMatch(/wait 30 minutes before food, drink or other medicines/iu);
      const th = formatSig(value, "long", { locale: "th" });
      expect(th.match(/1 เม็ด/gu)).toHaveLength(1);
      expect(th).toContain("ท้องว่าง");
      expect(th).toContain("น้ำ");
      expect(th).not.toMatch(/Take|tablet|stomach|water/iu);
      expect(th).toContain("30 นาที");
    }
    expect(JSON.stringify([parsed.fhir, parsed.fhirNext])).toBe(original);
  });
});

describe("round66 persisted primary action and amount ownership", () => {
  const options: ParseOptions = { instructionActionMap: { disperse: {
    code: "disperse", display: "Disperse", semanticClass: "prepare",
    i18n: { th: "กระจายยา" }, procedural: true, acceptsAmount: true, definesDose: true,
    argumentParser: "amount-material-destination", realizer: "amount-material-destination"
  } } };
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each(["drink slowly", "swallow slowly with water at 10:00"])(
    "retains the original quantity owner when reopening a configured preparation before %s", ending => {
      const parsed = parsePublicSig("Disperse 2 tablets in 100 mL water, then " + ending, options);
      const binding = { ...(ending.startsWith("swallow") ? { administrationActionIndex: 1 } : {}),
        dose: { actionIndex: 0, argumentIndex: 0 } };
      expect(parsed.meta.canonical.clauses[0].instructionGraph?.primaryOwnership).toEqual(binding);
      for (const rows of [parsed.fhir, toFhirR5Dosages(parsed.fhirNext)])
        expect(parseInstructionGraphExtension(rows[0].extension)?.primaryOwnership).toEqual(binding);
      const rows = fresh(parsed.fhir), r6 = fresh(parsed.fhirNext);
      rows[0].doseAndRate![0].doseQuantity!.value = 3;
      r6.step![0].component[0].doseAndRate![0].doseQuantity!.value = 3;
      for (const input of [rows, r6]) {
        const before = JSON.stringify(input);
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toMatch(locale === "en" ? /^Disperse 3 tablets/u : /^กระจายยา\s*3 เม็ด/u);
          expect(text.match(locale === "en" ? /3 tablets/gu : /3 เม็ด/gu)).toHaveLength(1);
          expect(text).not.toContain(locale === "en" ? "2 tablets" : "2 เม็ด");
          expect(text).toContain(locale === "en" ? "100 mL" : "100 มิลลิลิตร");
          const swallow = ending.startsWith("swallow");
          const administrationStart = text.search(locale === "en"
            ? (swallow ? /\bswallow\b/iu : /\bdrink\b/iu)
            : (swallow ? /กลืน/u : /ดื่ม/u));
          expect(administrationStart).toBeGreaterThan(0);
          if (swallow) {
            expect(text.slice(administrationStart)).toMatch(/(?:^|[^\d:])10:00(?::00)?(?: am)?(?![\d:])/u);
            expect(text.slice(0, administrationStart)).not.toMatch(/(?:^|[^\d:])10:00(?::00)?(?: am)?(?![\d:])/u);
          }
        }
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it("retains separate owners and unknown graph metadata through reordered marker fields and a fresh edit", () => {
    const source = "Disperse 2 tablets in 100 mL water, then swallow slowly with water at 10:00";
    const rows = fresh(parsePublicSig(source, options).fhir);
    const marker = rows[0].extension!.find(field => field.extension?.some(child => child.url === "primaryOwnership"))!;
    const ownership = marker.extension!.find(field => field.url === "primaryOwnership")!;
    ownership.id = "retained-source-owner";
    ownership.extension!.push({ url: "https://example.org/owner-note", valueString: "original source binding" });
    ownership.extension!.reverse();
    marker.extension!.push({ url: "https://example.org/graph-note", valueString: "keep this metadata" });
    // Scalar child order is independent of the repeated action/argument order.
    marker.extension = marker.extension!.filter(field => field !== ownership).concat(ownership);
    const savedMarker = fresh(marker);
    rows[0].doseAndRate![0].doseQuantity!.value = 3;
    const before = fresh(rows), r6 = fresh(toDosageDetails(rows));
    const reopened = fresh(toFhirR5Dosages(r6));
    for (const current of [rows, reopened]) {
      expect(current[0].extension!.find(field => field.url === marker.url)).toEqual(savedMarker);
      const graph = parseInstructionGraphExtension(current[0].extension)!;
      expect(graph.primaryOwnership).toMatchObject({ administrationActionIndex: 1, dose: { actionIndex: 0, argumentIndex: 0 } });
      expect(graph.actions[1].predicate.lemma).toBe("swallow");
      expect(graph.actions[0].args[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      const rebuilt = buildInstructionGraphExtension(graph)!.extension!.filter(field => field.url === "primaryOwnership");
      expect(rebuilt).toHaveLength(1);
      expect(rebuilt[0].id).toBe("retained-source-owner");
      expect(rebuilt[0].extension).toContainEqual({ url: "https://example.org/owner-note", valueString: "original source binding" });
      const text = formatSig(current, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/^Disperse 3 tablets in 100 mL water/u);
      expect(text.match(/3 tablets/gu)).toHaveLength(1);
      expect(text).toContain("10:00");
    }
    expect(rows).toEqual(before);
  });

  it("remaps the same owners when an existing semantic resolver inserts an earlier action", () => {
    const source = "local procedure; Disperse 2 tablets in 100 mL water, then swallow slowly with water at 10:00";
    const parsed = parsePublicSig(source, { ...options, instructionSemanticResolvers: request => ({
      actions: [{ action: "cover", range: { start: 0, end: request.sourceText.length }, args: [{
        role: AdviceArgumentRole.Object, range: { start: 0, end: request.sourceText.length }, concept: "occlusive dressing"
      }] }]
    }) });
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["cover", "disperse", "swallow"]);
    expect(graph.primaryOwnership).toEqual({ administrationActionIndex: 2, dose: { actionIndex: 1, argumentIndex: 0 } });
    const rows = fresh(parsed.fhir);
    rows[0].doseAndRate![0].doseQuantity!.value = 3;
    for (const input of [rows, fresh(toDosageDetails(rows))]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/disperse 3 tablets in 100 mL water/iu);
      expect(text.match(/3 tablets/gu)).toHaveLength(1);
      expect(text.toLowerCase()).toContain("swallow slowly with water");
      expect(text).toContain("10:00");
    }
  });

  it("keeps resolved absence distinct from an older graph with no binding record", () => {
    const graph = parsePublicSig("Do not dissolve 2 tablets in 100 mL water").meta.canonical.clauses[0].instructionGraph!;
    expect(graph.primaryOwnership).toEqual({});
    const marker = buildInstructionGraphExtension(graph)!;
    expect(marker.extension!.find(field => field.url === "primaryOwnership")).toEqual({
      url: "primaryOwnership", extension: [{ url: "resolved", valueBoolean: true }]
    });
    expect(parseInstructionGraphExtension([fresh(marker)])?.primaryOwnership).toEqual({});
    const legacy = fresh(marker);
    legacy.extension = legacy.extension!.filter(field => field.url !== "primaryOwnership");
    const reopened = parseInstructionGraphExtension([legacy])!;
    expect(reopened.primaryOwnership).toBeUndefined();
    expect(realizeInstructionGraph(reopened, "en")).toBe("Do not dissolve 2 tablets in 100 mL water");
  });

  it.each(["Dissolve", "Disperse"])("keeps an independent preparation clock when the %s amount owner is not the administration head", verb => {
    const parsed = parsePublicSig(verb + " 2 tablets in 100 mL water at 08:00, then drink at 10:00", options);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.schedule?.timeOfDay).toEqual(["10:00:00"]);
    expect(clause.instructionGraph?.primaryOwnership?.administrationActionIndex).toBeUndefined();
    expect(clause.instructionGraph?.primaryOwnership?.dose).toBeDefined();
    expect(clause.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Time, normalized: "08:00:00"
    }));
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const administrationStart = text.search(locale === "en" ? /\bdrink\b/iu : /ดื่ม/u);
        expect(administrationStart).toBeGreaterThan(0);
        const preparation = text.slice(0, administrationStart), administration = text.slice(administrationStart);
        const preparationClock = /(?:^|[^\d:])0?8:00(?::00)?(?: am\b|(?!\s*[ap]m\b))(?![\d:])/giu;
        const administrationClock = /(?:^|[^\d:])10:00(?::00)?(?: am\b|(?!\s*[ap]m\b))(?![\d:])/giu;
        expect(preparation.match(preparationClock)).toHaveLength(1);
        expect(preparation).not.toMatch(administrationClock);
        expect(administration.match(administrationClock)).toHaveLength(1);
        expect(administration).not.toMatch(preparationClock);
        expect(preparation).toContain(locale === "en" ? "100 mL" : "100 มิลลิลิตร");
      }
  });
});


describe("round67 review timing and graph preservation", () => {
  const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
  const graphMarker = (frame: AdviceFrame) => buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!;
  const savedViews = (row: FhirDosage) => [fresh([row]), fresh(toDosageDetails([row]))];

  it.each([EventTiming.Morning, EventTiming.Night])("keeps the offset range beside alternate %s cadence", when => {
    const input: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: {
        period: 2, periodUnit: "d", when: [when], extension: [
          { url: TIMING_OFFSET_MIN_EXTENSION_URL, valueDecimal: 15 },
          { url: TIMING_OFFSET_MAX_EXTENSION_URL, valueDecimal: 30 }
        ]
      } }
    }] }] };
    const before = fresh(input);
    for (const wire of [input, fresh(toFhirR5Dosages(input))]) {
      const en = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(wire, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("every other day"); expect(en).toContain("15–30 minutes");
      expect(en).toContain(when === EventTiming.Morning ? "morning" : "night");
      expect(th).toContain("วันเว้นวัน"); expect(th).toContain("15–30 นาที");
      expect(th).toContain(when === EventTiming.Morning ? "เช้า" : "กลางคืน");
    }
    expect(input).toEqual(before);
  });

  it.each([AdviceRelation.Before, AdviceRelation.After])("keeps a complete %s clock before a dilution destination", relation => {
    const source = "Dilute 1 mL with saline " + relation + " 08:00 to 10 mL";
    const frame = parseInstructionActions(source)[0];
    expect(frame.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, relation, normalized: "08:00:00" }));
    expect(frame.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Destination, relation: AdviceRelation.To,
      quantity: { value: 10, unit: "mL" } }));
    expect(frame.args.filter(arg => arg.role === AdviceArgumentRole.Amount)).toEqual([
      expect.objectContaining({ quantity: { value: 1, unit: "mL" } })
    ]);
    const marker = graphMarker(frame), before = fresh(marker);
    for (const wire of savedViews({ extension: [marker] })) {
      const text = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("to 10 mL"); expect(text).toContain(relation + " 08:00");
      expect(text.match(/08:00/gu)).toHaveLength(1);
    }
    expect(marker).toEqual(before);
  });

  it.each([false, true])("retains an explicit material translation without normalized (named=%s)", named => {
    const frame: AdviceFrame = { ...fresh(parseInstructionActions("Dilute with water")[0]), sourceText: "",
      relation: named ? AdviceRelation.With : AdviceRelation.To, args: [{
        role: named ? AdviceArgumentRole.Material : AdviceArgumentRole.Destination,
        relation: named ? AdviceRelation.With : AdviceRelation.To,
        text: named ? "100 mL sterile water" : "100 mL", quantity: { value: 100, unit: "mL" },
        ...(named ? { i18n: { th: "น้ำปราศจากเชื้อ" } } : {})
      }] };
    const row: FhirDosage = { extension: [graphMarker(frame)] }, before = fresh(row);
    for (const wire of savedViews(row)) {
      const th = formatSig(wire, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.match(/100 มิลลิลิตร/gu)).toHaveLength(1);
      if (named) expect(th).toContain("น้ำปราศจากเชื้อ");
      else expect(th).not.toContain("น้ำ");
    }
    expect(row).toEqual(before);
  });

  it.each(["dilute", "mix", "dissolve"].flatMap(action =>
    ["coding", "authored", "translated"].map(wording => ({ action, wording }))))(
    "retains supplied argument wording before the Coding fallback: $action ($wording)", ({ action, wording }) => {
    const coding = { system: "urn:clinic:materials", code: "water", display: "Water" };
    const expected = wording === "authored" ? "sterile water" : wording === "translated" ? "sterile diluent" : "water";
    const frame: AdviceFrame = { force: AdviceForce.Sequence, predicate: { lemma: action },
      span: { start: 0, end: 0 }, sourceText: "", relation: AdviceRelation.With, args: [{
        role: AdviceArgumentRole.Substance, relation: AdviceRelation.With, coding,
        text: wording === "authored" ? "sterile water" : "",
        ...(wording === "translated" ? { i18n: { en: "sterile diluent" } } : {})
      }] };
    const row: FhirDosage = { extension: [graphMarker(frame)] };
    const before = fresh(row);
    expect(parseInstructionGraphExtension(row.extension)?.actions[0].args[0].coding).toEqual(coding);
    for (const input of savedViews(row)) {
      const snapshot = JSON.stringify(input);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toContain(action);
      expect(text).toContain("with " + expected);
      expect(JSON.stringify(input)).toBe(snapshot);
    }
    expect(row).toEqual(before);
  });

  it.each(["quantity", "named", "partial"] as const)("renders an additional mixing material once: %s", variant => {
    const frame = fresh(parseInstructionActions("Mix the medication with water")[0]);
    frame.sourceText = "";
    frame.args.push({ role: AdviceArgumentRole.Material, relation: AdviceRelation.With,
      text: variant === "quantity" ? "5 mL" : variant === "named" ? "5 mL syrup" : "some syrup",
      quantity: { unit: "mL", ...(variant === "partial" ? {} : { value: 5 }) },
      ...(variant === "named" ? { normalized: "syrup", i18n: { th: "น้ำเชื่อม" } } : {})
    });
    for (const wire of savedViews({ extension: [graphMarker(frame)] })) for (const locale of ["en", "th"] as const) {
      const text = formatSig(wire, "long", { locale, realizationMode: "normalized" });
      if (variant === "partial") expect(text).toContain("some syrup");
      else {
        expect(text.match(locale === "en" ? /5 mL/gu : /5 มิลลิลิตร/gu)).toHaveLength(1);
        if (locale === "th") expect(text).not.toContain("5 mL");
        if (variant === "named") expect(text).toContain(locale === "en" ? "syrup" : "น้ำเชื่อม");
      }
    }
  });

  it("retains an annotated relation Coding through the public graph codec", () => {
    const actions = parseInstructionActions("Wash hands then apply cream");
    const marker = buildInstructionGraphExtension({ sourceText: "", actions, relations: [{
      kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 1
    }] })!;
    const relation = marker.extension!.find(field => field.url === "graphRelation")!;
    const coding = relation.extension!.find(field => field.url === "kindCoding")!.valueCoding!;
    coding.id = "ordered-relation";
    coding.extension = [{ url: "https://example.org/relation-note", valueString: "retain note" }];
    const before = fresh(marker), decoded = parseInstructionGraphExtension([marker])!;
    const rebuilt = buildInstructionGraphExtension(decoded)!;
    expect(rebuilt).toEqual(before);
    const changed = fresh(decoded);
    changed.relations![0].kind = AdviceRelation.After;
    const replacement = buildInstructionGraphExtension(changed)!;
    const saved = replacement.extension!.find(field => field.url === "graphRelation")!.extension!;
    expect(saved.find(field => field.url === "kindCoding")!.valueCoding?.code).toBe("after");
    expect(saved.find(field => field.url === "sourceKindCoding")!.valueCoding).toEqual(coding);
    expect(parseInstructionGraphExtension([replacement])!.relations![0].kind).toBe(AdviceRelation.After);
    expect(marker).toEqual(before);
  });

  it("keeps current graph quantities and their annotations on an unchanged rebuild", () => {
    const marker = graphMarker(parseInstructionActions("Swallow 2 tablets whole")[0]);
    const amount = marker.extension!.find(field => field.url === "action")!.extension!
      .find(field => field.url === "argument" && field.extension!.some(child => child.url === "role" && child.valueCode === "amount"))!;
    const quantity = amount.extension!.find(field => field.url === "quantity")!;
    const value = quantity.extension!.find(field => field.url === "value")!;
    value.id = "measured-amount";
    value._valueDecimal = { extension: [{ url: "https://example.org/decimal-note", valueString: "retain decimal note" }] };
    quantity.extension!.push({ url: "https://example.org/quantity-note", valueString: "retain quantity note" });
    const original = fresh(marker), decoded = parseInstructionGraphExtension([marker])!;
    expect(buildInstructionGraphExtension(decoded)).toEqual(original);
    const rebuilt = buildInstructionGraphExtension(decoded)!;
    const rebuiltQuantity = rebuilt.extension!.find(field => field.url === "action")!.extension!
      .find(field => field.url === "argument" && field.extension!.some(child => child.url === "role" && child.valueCode === "amount"))!
      .extension!.find(field => field.url === "quantity")!;
    expect(rebuiltQuantity.extension).toContainEqual(value);
    expect(rebuiltQuantity.extension!.find(field => field.url === "value")?.valueDecimal).toBe(2);
    expect(rebuiltQuantity.extension).toContainEqual({ url: "https://example.org/quantity-note", valueString: "retain quantity note" });
    const pending = [rebuilt];
    while (pending.length) {
      const field = pending.pop()!;
      const hasValue = Object.keys(field).some(key => key.startsWith("value") && field[key as keyof FhirExtension] !== undefined);
      const hasChildren = Boolean(field.extension?.length);
      expect(hasValue !== hasChildren).toBe(true);
      if (field.extension) pending.push(...field.extension);
    }
    const reopened = parseInstructionGraphExtension([rebuilt])!;
    expect(reopened.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Amount)!.quantity?.value).toBe(2);
    expect(buildInstructionGraphExtension(reopened)).toEqual(rebuilt);
    expect(marker).toEqual(original);
  });
});


describe("round67 relation Coding follows current action linkage", () => {
  it.each([
    [AdviceRelation.Before, true], [AdviceRelation.After, true],
    [AdviceRelation.Before, false], [AdviceRelation.After, false]
  ] as const)("reselects %s Coding when the saved linked state %s changes", (kind, linked) => {
    const actions = parseInstructionActions("Wash hands then apply cream");
    const marker = buildInstructionGraphExtension({ sourceText: "", actions, relations: [{ kind,
      ...(linked ? { fromActionIndex: 0 } : {}), toActionIndex: 1,
      text: linked ? kind + " applying cream" : kind + " meals"
    }] })!;
    const fields = marker.extension!.find(field => field.url === "graphRelation")!.extension!;
    const sourceCoding = fields.find(field => field.url === "kindCoding")?.valueCoding;
    if (sourceCoding) {
      sourceCoding.id = "authored-relation";
      sourceCoding.extension = [{ url: "https://example.org/source-note", valueString: "retain source annotation" }];
    }
    const before = JSON.parse(JSON.stringify(marker));
    const decoded = parseInstructionGraphExtension([marker])!;
    const changed = JSON.parse(JSON.stringify(decoded)) as typeof decoded;
    if (linked) delete changed.relations![0].fromActionIndex;
    else changed.relations![0].fromActionIndex = 0;
    changed.relations![0].text = linked ? kind + " meals" : kind + " applying cream";
    const rebuilt = buildInstructionGraphExtension(changed)!;
    const actual = rebuilt.extension!.find(field => field.url === "graphRelation")!.extension!;
    const activeCoding = actual.find(field => field.url === "kindCoding")?.valueCoding;
    if (!linked) expect(activeCoding).toEqual({ system: "http://hl7.org/fhir/action-relationship-type",
      code: kind, display: kind === AdviceRelation.Before ? "Before" : "After" });
    else expect(activeCoding).toEqual({ system: "http://snomed.info/sct",
      code: kind === AdviceRelation.Before ? "421718005" : "255234002",
      display: kind === AdviceRelation.Before ? "Before - dosing instruction fragment" : "After" });
    if (sourceCoding) expect(actual.find(field => field.url === "sourceKindCoding")?.valueCoding).toEqual(sourceCoding);
    const reopened = parseInstructionGraphExtension([rebuilt])!.relations![0];
    expect(reopened.kind).toBe(kind);
    expect(reopened.fromActionIndex).toBe(linked ? undefined : 0);
    expect(marker).toEqual(before);
  });
});


describe("round68 preparation quantities beside independent clinical limits", () => {
  it.each([
    ...["maximum", "max"].map(lead => ({
      source: "Dissolve 2 tablets in 100 mL water, " + lead +
        " 4 tablets per day, then drink daily only if systolic BP > 160",
      materialText: "100 mL water", condition: true
    })),
    { source: "ละลาย2เม็ดในน้ำ100มล., ไม่เกิน4เม็ด/วัน, แล้วดื่มวันละครั้ง",
      materialText: "น้ำ100มล", condition: false }
  ])("keeps the delimited maximum outside the material on fresh dose edits: $source", ({ source, materialText, condition }) => {
    const parsed = parsePublicSig(source, { context: { dosageForm: "effervescent tablet" } });
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 2, unit: "tab" });
    expect(clause.schedule?.maxDosePerPeriod).toEqual([{ amount: 4, unit: "tab", period: 1, periodUnit: "d" }]);
    const graph = clause.instructionGraph!, owner = graph.primaryOwnership!.dose!;
    expect(graph.actions[owner.actionIndex].args[owner.argumentIndex].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(graph.actions[owner.actionIndex].args.find(arg => arg.role === AdviceArgumentRole.Substance))
      .toMatchObject({ text: materialText, quantity: { value: 100, unit: "mL" } });
    const original = JSON.stringify([parsed.fhir, parsed.fhirNext]);
    const rows: FhirDosage[] = JSON.parse(JSON.stringify(parsed.fhir));
    const r6: FhirR6DosageInstruction = JSON.parse(JSON.stringify(parsed.fhirNext));
    rows[0].doseAndRate![0].doseQuantity!.value = 3;
    r6.step![0].component[0].doseAndRate![0].doseQuantity!.value = 3;
    for (const input of [rows, r6]) {
      const before = JSON.stringify(input);
      const current = Array.isArray(input) ? input : toFhirR5Dosages(input);
      expect(current[0].maxDosePerPeriod).toEqual([expect.objectContaining({
        numerator: expect.objectContaining({ value: 4, unit: "tab" }),
        denominator: expect.objectContaining({ value: 1, unit: "d" })
      })]);
      if (condition) expect(getDosageCondition(current[0])).toMatchObject({ kind: "measurement", value: 160 });
      else expect(getDosageCondition(current[0])).toBeUndefined();
      for (const realizationMode of ["normalized", "roundtrip"] as const)
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode });
          expect(text.match(locale === "en" ? /(?:^|[^0-9.])3 tablets?(?![a-z])/gu : /(?:^|[^0-9.])3 เม็ด/gu)).toHaveLength(1);
          expect(text).not.toMatch(locale === "en" ? /(?:^|[^0-9.])2 tablets?(?![a-z])/u : /(?:^|[^0-9.])2 เม็ด/u);
          expect(text.match(locale === "en" ? /100 mL/gu : /100 มิลลิลิตร/gu)).toHaveLength(1);
          if (condition) {
            expect(text.match(/160/gu)).toHaveLength(1);
            const drink = text.search(locale === "en" ? /\bdrink\b/iu : /ดื่ม/u);
            expect(drink).toBeGreaterThan(0);
            expect(text.slice(0, drink)).not.toContain("160");
            expect(text.slice(drink).split(/[.;]/u)[0]).toMatch(/>\s*160/u);
          }
          expect(text).toContain(locale === "en" ? "maximum: 4 tablets per 1 day" : "สูงสุด 4 เม็ดต่อ 1 วัน");
        }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify([parsed.fhir, parsed.fhirNext])).toBe(original);
  });

  it.each([
    ["Dissolve at most 2 tablets in 100 mL water, then drink daily", "<=", undefined],
    ["Dissolve 2 tablets in water, up to 100 mL, then drink daily", undefined, "<="]
  ] as const)("keeps comparator quantities on their owned dose or material: %s", (source, doseComparator, materialComparator) => {
    const parsed = parsePublicSig(source), clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toEqual({ value: 2, unit: "tab", ...(doseComparator ? { comparator: doseComparator } : {}) });
    expect(clause.schedule?.maxDosePerPeriod).toBeUndefined();
    const material = clause.instructionGraph!.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
    expect(material.quantity).toEqual({ value: 100, unit: "mL", ...(materialComparator ? { comparator: materialComparator } : {}) });
    const text = formatSig(parsed.meta.canonical.course, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain(doseComparator ? "Dissolve at most 2 tablets in 100 mL" : "Dissolve 2 tablets in at most 100 mL");
    if (materialComparator) expect(text).not.toContain("at most 2 tablets");
    if (doseComparator) expect(text).not.toContain("at most 100 mL");
  });
});


describe("round68 graph relation metadata and precise realization", () => {
  const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
  const marker = (frame: AdviceFrame) => buildInstructionGraphExtension({
    sourceText: "", sourceLocale: "en", primaryAdministrationSpan: frame.span, actions: [frame]
  })!;
  const selectedNode = (graph: FhirExtension, slot: "frame" | "argument") => {
    const action = graph.extension!.find(field => field.url === "action")!;
    return slot === "frame" ? action : action.extension!.find(field => field.url === "argument")!;
  };

  it.each(["frame", "argument"] as const)("retains annotated %s relation Coding on unchanged and changed public codec values", slot => {
    const frame = parseInstructionActions("Mix with water")[0];
    frame.relation = AdviceRelation.With;
    frame.args[0].relation = AdviceRelation.With;
    const supplied = marker(frame), node = selectedNode(supplied, slot);
    const relation = node.extension!.find(field => field.url === "relationCoding")!;
    relation.valueCoding = { ...relation.valueCoding!, id: "supplied-relation", version: "authored-version",
      _code: { id: "supplied-code", extension: [{ url: "https://example.org/relation-note", valueBoolean: false }] },
      extension: [{ url: "https://example.org/relation-source", valueString: "retain this original annotation" }] };
    const originalCoding = fresh(relation.valueCoding), before = fresh(supplied);
    const decoded = parseInstructionGraphExtension([supplied])!;
    const rebuilt = buildInstructionGraphExtension(decoded)!;
    expect(selectedNode(rebuilt, slot).extension!.find(field => field.url === "relationCoding")?.valueCoding)
      .toEqual(originalCoding);
    for (const next of [AdviceRelation.Before]) {
      const edited = fresh(decoded), owner = slot === "frame" ? edited.actions[0] : edited.actions[0].args[0];
      owner.relation = next;
      const changed = buildInstructionGraphExtension(edited)!, fields = selectedNode(changed, slot).extension!;
      expect(fields.find(field => field.url === "relationCoding")?.valueCoding?.code)
        .toBe("421718005");
      expect(fields.filter(field => field.url === "sourceRelationCoding")).toEqual([
        { url: "sourceRelationCoding", valueCoding: originalCoding }
      ]);
      expect(buildInstructionGraphExtension(parseInstructionGraphExtension([fresh(changed)]))).toEqual(changed);
    }
    expect(supplied).toEqual(before);
  });

  it.each(["early morning", "morning"])("covers only the complete graph event expression: %s", expression => {
    const frame = parseInstructionActions("Swallow 1 tablet whole")[0];
    frame.args.push({ role: AdviceArgumentRole.Time, text: expression, normalized: expression });
    const row: FhirDosage = { method: { text: "Swallow" },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { when: [EventTiming.Morning] } }, extension: [marker(frame)] };
    for (const input of [fresh([row]), fresh(toDosageDetails([row]))]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.match(/\bmorning\b/gu)).toHaveLength(expression === "early morning" ? 2 : 1);
      if (expression === "early morning") {
        expect(text).toContain("early morning");
        expect(text).toContain("in the morning");
      }
    }
  });

  it.each([false, true])("renders the first mixing companion quantity once with a named material=%s", named => {
    const frame = parseInstructionActions("Mix powder with water")[0];
    frame.sourceText = "";
    frame.args = [{ role: AdviceArgumentRole.Theme, text: "powder", normalized: "powder" }, {
      role: AdviceArgumentRole.Material, relation: AdviceRelation.With,
      text: named ? "sterile water" : "100 mL", quantity: { value: 100, unit: "mL" },
      ...(named ? { normalized: "sterile water", i18n: { th: "น้ำปราศจากเชื้อ" } } : {})
    }];
    const row: FhirDosage = { extension: [marker(frame)] };
    for (const input of [fresh([row]), fresh(toDosageDetails([row]))])
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(/100\s*(?:mL|มิลลิลิตร)/gu)).toHaveLength(1);
        if (named) expect(text).toContain(locale === "en" ? "sterile water" : "น้ำปราศจากเชื้อ");
      }
  });
});


describe("round68 fresh graph cadence authority", () => {
  const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
  it.each([
    "Swallow 1 tablet whole twice daily; do not crush",
    "Dissolve 2 tablets in 100 mL water, then drink twice daily"
  ])("keeps live cadence over unverified graph wording while preserving verified source: %s", source => {
    const parsed = parsePublicSig(source), clause = parsed.meta.canonical.clauses[0];
    expect(clause.instructionGraph?.primaryOwnership?.dose).toBeDefined();
    for (const frequency of [1, 2]) {
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: clause.dose!.value, unit: clause.dose!.unit } }],
        timing: { repeat: { frequency, period: 1, periodUnit: "d" } },
        // Plain Drink is carried by method; its redundant action is absent
        // from the auxiliary graph. Preserve that submitted clinical head.
        ...(source.startsWith("Dissolve") ? { method: fresh(parsed.fhir[0].method) } : {}),
        extension: [buildInstructionGraphExtension(clause.instructionGraph)!] };
      if (source.startsWith("Dissolve")) expect(row.method).toMatchObject({ text: "Drink" });
      const before = JSON.stringify(row), native = importCanonicalCourse(row), r6 = toDosageDetails([row]);
      for (const input of [row, native, r6, fresh(toFhirR5Dosages(r6))]) {
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "roundtrip" });
        expect(preview).toContain(frequency === 1 ? "once daily" : "twice daily");
        if (frequency === 1) expect(preview).not.toContain("twice daily");
        if (source.startsWith("Swallow")) {
          expect(preview).toContain("Swallow 1 tablet whole");
          expect(preview.toLowerCase()).toContain("do not crush");
        } else {
          const drinkIndex = preview.search(/\bDrink\b/iu);
          expect(drinkIndex).toBeGreaterThan(0);
          const preparation = preview.slice(0, drinkIndex), administration = preview.slice(drinkIndex);
          expect(preparation).toContain("Dissolve 2 tablets");
          expect(preparation).toContain("100 mL water");
          expect(preparation).not.toMatch(/once daily|twice daily/u);
          expect(administration).toContain(frequency === 1 ? "once daily" : "twice daily");
        }
      }
      expect(JSON.stringify(row)).toBe(before);
      expect(JSON.stringify(r6)).toContain(source);
    }
    // Positive fingerprints retain the existing roundtrip preview: exact
    // Swallow source or the preparation's explicit administration wording.
    const verifiedPreview = source.startsWith("Swallow") ? source
      : "Dissolve 2 tablets in 100 mL water. Drink the medication orally twice daily.";
    for (const verified of [parsed.fhir, fresh(parsed.fhir)])
      expect(formatSig(verified, "long", { locale: "en", realizationMode: "roundtrip" })).toBe(verifiedPreview);
  });
});


describe("round70 quantified vehicle nominal ownership", () => {
  it.each([
    { source: "Dilute 1 mL with a 100 mL bag of saline", nominal: "bag of saline", amount: 100 },
    { source: "Dilute 1 mL with saline 100 mL", nominal: "saline", amount: 100 },
    { source: "Dilute 1 mL to 10 mL", nominal: "mL", amount: 10 }
  ])("keeps the complete vehicle beside its independent volume: $source", ({ source, nominal, amount }) => {
    const parsed = parsePublicSig(source), graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    const vehicle = graph.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Destination)!;
    expect(vehicle.normalized).toBe(nominal);
    expect(vehicle.relation).toBe(nominal === "mL" ? AdviceRelation.To : AdviceRelation.With);
    expect(vehicle.quantity).toEqual({ value: amount, unit: "mL" });
    expect(source).toContain(vehicle.text);
    expect(graph.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
      .toEqual({ value: 1, unit: "mL" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Dilute 1 mL");
      expect(en).toContain(amount + " mL");
      expect(th).toContain("เจือจาง 1 มิลลิลิตร");
      expect(th).toContain(amount + " มิลลิลิตร");
      if (nominal !== "mL") {
        expect(en).toContain(`with ${amount} mL ${nominal}`);
        expect(th).toContain(`พร้อม${amount} มิลลิลิตร${nominal}`);
      } else {
        expect(en).toBe("Dilute 1 mL to 10 mL.");
        expect(th).toBe("เจือจาง 1 มิลลิลิตรไปยัง10 มิลลิลิตร.");
      }
    }
  });
});


describe("round71 current method identity across shared action codes", () => {
  it.each([false, true])("honors a fresh Chew method and its selected bound manners (reversed %s)", reversed => {
    const swallow = { ...getMedicationInstructionAction("swallow")!, code: "clinic-ingest", aliases: [],
      methodBoundMannerConcepts: ["whole"] };
    const chew = { ...getMedicationInstructionAction("chew")!, code: "clinic-ingest", aliases: [] };
    const options: ParseOptions = { instructionActionMap: reversed ? { chew, swallow } : { swallow, chew } };
    const source = "Swallow 1 tablet whole", parsed = parsePublicSig(source, options);
    const original = JSON.stringify(parsed.fhir);
    const row = JSON.parse(original)[0] as FhirDosage;
    row.method = JSON.parse(JSON.stringify(parsePublicSig("Chew 1 tablet", options).fhir[0].method));
    expect(row.method?.coding?.[0].code).toBe("738992009");
    const before = JSON.stringify(row), r6 = toDosageDetails([row]);
    const saved = JSON.parse(JSON.stringify(toFhirR5Dosages(r6))) as FhirDosage[];
    for (const input of [row, r6, saved])
      for (const realizationMode of ["normalized", "roundtrip"] as const) {
        expect(formatSig(input, "long", { ...options, locale: "en", realizationMode }))
          .toBe("Chew 1 tablet orally.");
        expect(formatSig(input, "long", { ...options, locale: "th", realizationMode }))
          .toBe("เคี้ยว 1 เม็ด.");
      }
    expect(JSON.stringify(row)).toBe(before);
    expect(saved[0].method).toEqual(row.method);
    expect(JSON.stringify(saved)).toContain(source);
    expect(JSON.stringify(parsed.fhir)).toBe(original);
    expect(formatSig(parsed.fhir, "long", { ...options, locale: "en", realizationMode: "normalized" }))
      .toBe("Swallow 1 tablet whole.");
  });
});


describe("round72 scoped graph quantity warnings", () => {
  it("keeps a saved typed Rub amount under negation", () => {
    const source = "Do not rub more than 1 g";
    const frame = { ...parseInstructionActions(source)[0], args: [{ role: AdviceArgumentRole.Amount,
      text: "more than 1 g", quantity: { value: 1, unit: "g", comparator: ">" as const },
      span: { start: 11, end: source.length } }] };
    expect(frame.predicate.realizer).toBe("result");
    expect(frame.polarity).toBe(AdvicePolarity.Negate);
    expect(realizeInstructionAction(frame, "en")).toBe("Do not rub more than 1 g");
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: source, sourceLocale: "en", actions: [frame]
    })!] };
    const before = JSON.stringify(row), r6 = toDosageDetails([row]);
    expect(parseInstructionGraphExtension(row.extension)?.actions[0].args[0].quantity)
      .toEqual({ value: 1, unit: "g", comparator: ">" });
    for (const input of [row, JSON.parse(JSON.stringify(r6)), JSON.parse(JSON.stringify(toFhirR5Dosages(r6)))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not rub more than 1 g.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามถู มากกว่า 1 g.");
    }
    expect(JSON.stringify(row)).toBe(before);
  });
});


it("round72 keeps authored priming before the freshly edited administration", () => {
  const source = "Prime with 2 sprays, then spray 1 spray";
  const parsed = parsePublicSig(source), row: FhirDosage = JSON.parse(JSON.stringify(parsed.fhir[0]));
  row.doseAndRate![0].doseQuantity!.value = 3;
  const before = JSON.stringify(row), r6 = toDosageDetails([row]);
  for (const input of [row, r6, JSON.parse(JSON.stringify(toFhirR5Dosages(r6)))]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Prime with 2 sprays; then spray 3 sprays.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("เตรียมอุปกรณ์พ่น 2 พ่น จากนั้นพ่นครั้งละ 3 พ่น.");
  }
  expect(JSON.stringify(row)).toBe(before);
  expect(JSON.stringify(r6)).toContain(source);
});


describe("round73 selected negated site attachment", () => {
  it.each(["clinic-wash", "apply"])("keeps Wash attachment when its registered code is %s", code => {
    const definition = { ...getMedicationInstructionAction("wash")!, code };
    const options: ParseOptions = { instructionActionMap: { wash: definition }, locale: "th" };
    const source = "ห้ามล้างผิวหนัง", parsed = parsePublicSig(source, options);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions[0].predicate).toMatchObject({ display: "Wash", semanticClass: "cleanse",
      realizer: "site-relation", realizerConfig: { locales: { en: { directSiteObject: true } } } });
    expect(graph.actions[0].args[0].coding?.code).toBe("181469002");
    const before = JSON.stringify(parsed.fhir);
    const r6 = toDosageDetails(parsed.fhir), saved = JSON.parse(JSON.stringify(toFhirR5Dosages(r6)));
    for (const input of [parsed.fhir, r6, saved]) {
      expect(formatSig(input, "long", { ...options, locale: "en", realizationMode: "normalized" }))
        .toMatch(/^Do not Wash the /u);
      expect(formatSig(input, "long", { ...options, locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามล้างผิวหนัง.");
    }
    expect(JSON.stringify(parsed.fhir)).toBe(before);
    expect(JSON.stringify(saved)).toContain(source);
    // A registered identity owns Wash; the stock action retains English case inflection.
    expect(realizeInstructionAction(parseInstructionActions("Do not wash the skin.")[0], "en"))
      .toMatch(/^Do not wash the /u);
  });
});

describe("round73 registered Time beside an oral procedure duration", () => {
  it.each([false, true])("keeps the built-in mouth-rinsing amount, duration and accepted Time (%s)", timed => {
    const source = "Mouthwash fifteen millilitres thirty seconds" + (timed ? " lights-out" : "");
    const requests: string[] = [];
    const parsed = parsePublicSig(source, { unitMap: { s: "s" }, instructionSemanticResolvers: request => {
      requests.push(request.sourceText);
      if (request.sourceText !== source) return undefined;
      return { actions: [{ action: "rinse_mouth", range: { start: 0, end: source.length }, args: [
        { role: AdviceArgumentRole.Amount, range: { start: 10, end: 29 }, quantity: { value: 15, unit: "mL" } },
        { role: AdviceArgumentRole.Duration, range: { start: 30, end: 44 }, quantity: { value: 30, unit: "s" } },
        ...(timed ? [{ role: AdviceArgumentRole.Time, range: { start: 45, end: source.length }, concept: "bedtime" }] : [])
      ] }] };
    } });
    expect(requests).toContain(source);
    const frame = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(frame.predicate.realizer).toBe("amount-duration");
    for (const [role, phrase] of [[AdviceArgumentRole.Amount, "fifteen millilitres"],
      [AdviceArgumentRole.Duration, "thirty seconds"], ...(timed ? [[AdviceArgumentRole.Time, "lights-out"]] : [])]) {
      const range = frame.args.find(arg => arg.role === role)!.span!;
      expect(source.slice(range.start, range.end)).toBe(phrase);
    }
    expect(frame.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 15, unit: "mL" } }),
      expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" } })
    ]));
    if (timed) expect(frame.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "bedtime" }));
    const before = JSON.stringify(parsed.fhir), r6 = toDosageDetails(parsed.fhir);
    for (const input of [JSON.parse(before), JSON.parse(JSON.stringify(r6)), JSON.parse(JSON.stringify(toFhirR5Dosages(r6)))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Rinse mouth 15 mL for 30 seconds" + (timed ? " at bedtime." : "."));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("บ้วนปาก 15 มิลลิลิตร นาน 30 วินาที" + (timed ? "ก่อนนอน." : "."));
    }
    expect(JSON.stringify(parsed.fhir)).toBe(before);
  });
});

it("round73 retains the schedule-owned bedtime beside a gargling duration", () => {
  const parsed = parsePublicSig("Gargle 10 mL for 30 seconds at bedtime");
  expect(parsed.meta.canonical.clauses[0].schedule?.when).toEqual([EventTiming["Before Sleep"]]);
  expect(formatSig(parsed.fhir, "long", { locale: "en", realizationMode: "normalized" }))
    .toBe("Gargle 10 mL for 30 seconds at bedtime.");
  expect(formatSig(parsed.fhir, "long", { locale: "th", realizationMode: "normalized" }))
    .toBe("กลั้วคอ 10 มิลลิลิตร นาน 30 วินาทีก่อนนอน.");
});
describe("round74 independent material and time owners", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (frame: AdviceFrame) => {
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
    const r6 = toDosageDetails([row]);
    return [[row], r6, fresh(toFhirR5Dosages(r6))] as const;
  };

  it.each([false, true])("keeps measured mixing container wording with separate noun=%s", separateNoun => {
    const container: AdviceFrame["args"][number] = {
      role: AdviceArgumentRole.Container, relation: AdviceRelation.In,
      text: "a 100 mL bottle", quantity: { value: 100, unit: "mL" },
      ...(separateNoun ? { normalized: "bottle" } : {})
    };
    const frame: AdviceFrame = { ...fresh(parseInstructionActions("Mix the tablet")[0]), sourceText: "",
      args: [{ role: AdviceArgumentRole.Theme, text: "the tablet" }, container] };
    for (const input of views(frame)) {
      const before = JSON.stringify(input);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const [current, original] = text.split(locale === "en" ? "; original directions: " : "; ข้อความเดิม: ");
        expect(current.match(/[0-9]+/gu)).toEqual(["100"]);
        expect(current).toContain(locale === "en" ? "100 mL" : "100 มิลลิลิตร");
        if (separateNoun) {
          expect(original).toBeUndefined();
          expect(current).toContain("bottle");
        } else {
          expect(original).toBe("a 100 mL bottle.");
          expect(current).not.toContain("bottle");
        }
      }
      const rows = Array.isArray(input) ? input : toFhirR5Dosages(input);
      expect(parseInstructionGraphExtension(rows[0].extension)?.actions[0].args
        .find(argument => argument.role === AdviceArgumentRole.Container)).toMatchObject(container);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["Dilute", "Mix"])("separates opaque measured material from current quantities for %s", action => {
    const frame: AdviceFrame = { ...fresh(parseInstructionActions(action + " with water")[0]), sourceText: "",
      args: [{ role: AdviceArgumentRole.Material, relation: AdviceRelation.With,
        text: "100 mL sterile water", quantity: { value: 100, unit: "mL" } }] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
    for (const value of [100, 50, 1100]) {
      const submitted = fresh(row);
      const savedArgument = submitted.extension![0].extension!.find(item => item.url === "action")!
        .extension!.find(item => item.url === "argument")!;
      savedArgument.extension!.find(item => item.url === "quantity")!.extension!
        .find(item => item.url === "value")!.valueDecimal = value;
      const before = JSON.stringify(submitted), r6 = toDosageDetails([submitted]);
      for (const input of [[submitted], r6, fresh(toFhirR5Dosages(r6))]) for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const separator = locale === "en" ? "; original directions: " : "; ข้อความเดิม: ";
        const [current, original] = text.split(separator);
        expect(original).toBe("100 mL sterile water.");
        expect(current).toContain(locale === "en" ? value + " mL" : value + " มิลลิลิตร");
        expect(current.match(/[0-9]+/gu)).toEqual([String(value)]);
        if (locale === "en") expect(current).toBe("Current: " + action + " with " + value + " mL");
      }
      expect(JSON.stringify(submitted)).toBe(before);
      expect(parseInstructionGraphExtension(toFhirR5Dosages(r6)[0].extension)?.actions[0].args[0])
        .toMatchObject({ text: "100 mL sterile water", quantity: { value, unit: "mL" } });
    }
  });

  it("retains opaque mixing companions under their original-directions label", () => {
    const frame: AdviceFrame = { ...fresh(parseInstructionActions("Mix with water")[0]), sourceText: "",
      args: [
        { role: AdviceArgumentRole.Substance, relation: AdviceRelation.With, text: "100 mL sterile water",
          quantity: { value: 100, unit: "mL" } },
        { role: AdviceArgumentRole.Material, relation: AdviceRelation.With, text: "50 mL saline",
          quantity: { value: 50, unit: "mL" } }
      ] };
    for (const input of views(frame)) for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      const [current, original] = text.split(locale === "en" ? "; original directions: " : "; ข้อความเดิม: ");
      expect(original).toBe("100 mL sterile water; 50 mL saline.");
      expect(current.match(/[0-9]+/gu)).toEqual(["100", "50"]);
    }
  });

  it.each(["bare quantity", "separate label"])("localizes the measured material with %s", kind => {
    const frame: AdviceFrame = { ...fresh(parseInstructionActions("Dilute with water")[0]), sourceText: "",
      args: [{ role: AdviceArgumentRole.Material, relation: AdviceRelation.With,
        text: kind === "bare quantity" ? "100 mL" : "100 mL sterile water",
        ...(kind === "separate label" ? { normalized: "sterile water", i18n: { th: "น้ำปราศจากเชื้อ" } } : {}),
        quantity: { value: 100, unit: "mL" } }] };
    for (const input of views(frame)) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(kind === "bare quantity" ? "Dilute with 100 mL." : "Dilute with 100 mL sterile water.");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.match(/100 มิลลิลิตร/gu)).toHaveLength(1);
      if (kind === "separate label") expect(th).toContain("น้ำปราศจากเชื้อ");
    }
  });

  it("retains distinct times that share the frame relation and deduplicates the same time", () => {
    const time = (text: string, thai: string) => ({ role: AdviceArgumentRole.Time, relation: AdviceRelation.Before,
      text, normalized: text, i18n: { th: thai } });
    const frame: AdviceFrame = { ...fresh(parseInstructionActions("Swallow 1 tablet before breakfast")[0]), sourceText: "",
      relation: AdviceRelation.Before, args: [
        { role: AdviceArgumentRole.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" } },
        time("breakfast", "อาหารเช้า"), time("dinner", "อาหารเย็น"), time("breakfast", "อาหารเช้า")
      ] };
    for (const input of views(frame)) for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text.match(locale === "en" ? /before breakfast/gu : /ก่อนอาหารเช้า/gu)).toHaveLength(1);
      expect(text.match(locale === "en" ? /before dinner/gu : /ก่อนอาหารเย็น/gu)).toHaveLength(1);
      expect(text.match(locale === "en" ? /1 tablet/gu : /1 เม็ด/gu)).toHaveLength(1);
    }
  });

  it("keeps a later water quantity off the medication head after WITH breakfast", () => {
    const source = "Take with breakfast and with 200 mL water", actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0].args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
    expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance,
      relation: AdviceRelation.With, normalized: "water", quantity: { value: 200, unit: "mL" } }));
    for (const input of views(actions[0])) for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text).toContain(locale === "en" ? "with 200 mL water" : "200 มิลลิลิตรน้ำ");
      expect(text).toContain(locale === "en" ? "breakfast" : "อาหารเช้า");
    }
    expect(parsePublicSig(source).meta.canonical.clauses[0].dose).toBeUndefined();
    const positive = parseInstructionActions("Take with breakfast 1 tablet")[0];
    expect(positive.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount,
      quantity: { value: 1, unit: "tab" } }));
  });
});


it("round74 retains distinct saved Time quantities with the same normalized unit", () => {
  const source = parseInstructionActions("Rinse eyes after breakfast")[0];
  const frame: AdviceFrame = { ...source, sourceText: "", relation: AdviceRelation.After,
    args: [...source.args.filter(arg => arg.role !== AdviceArgumentRole.Time), ...[1, 2, 1].map(value => ({
      role: AdviceArgumentRole.Time, relation: AdviceRelation.After, text: value + " hours", normalized: "h",
      quantity: { value, unit: "h" } }))] };
  const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
  const before = JSON.stringify(row), r6 = toDosageDetails([row]);
  for (const input of [[row], r6, JSON.parse(JSON.stringify(toFhirR5Dosages(r6)))]) for (const locale of ["en", "th"]) {
    const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
    for (const phrase of locale === "en" ? ["after 1 hour", "after 2 hours"] : ["หลัง1 ชั่วโมง", "หลัง2 ชั่วโมง"])
      expect(text.split(phrase)).toHaveLength(2);
    expect(text.match(/[0-9]+/gu)).toEqual(["1", "2"]);
  }
  expect(JSON.stringify(row)).toBe(before);
  expect(parseInstructionGraphExtension(toFhirR5Dosages(r6)[0].extension)?.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => arg.quantity))
    .toEqual([{ value: 1, unit: "h" }, { value: 2, unit: "h" }, { value: 1, unit: "h" }]);
});


describe("round74 event daughters beside an oral procedure duration", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    ["Rinse mouth 15 mL for 30 seconds after meals", "en", "C", AdviceRelation.After, "after food", "หลังอาหาร"],
    ["Rinse mouth 15 mL for 30 seconds before meals", "en", "C", AdviceRelation.Before, "before food", "ก่อนอาหาร"],
    ["Rinse mouth 15 mL for 30 seconds at bedtime", "en", "HS", AdviceRelation.On, "at bedtime", "ก่อนนอน"],
    ["บ้วนปาก 15 มล. นาน 30 วินาที หลังอาหาร", "th", "C", AdviceRelation.After, "after food", "หลังอาหาร"],
    ["บ้วนปาก 15 มล. นาน 30 วินาที ก่อนอาหาร", "th", "C", AdviceRelation.Before, "before food", "ก่อนอาหาร"],
    ["บ้วนปาก 15 มล. นาน 30 วินาที ก่อนนอน", "th", "HS", AdviceRelation.Before, "before sleep", "ก่อนนอน"]
  ] as const)("retains the typed amount, duration and local event: %s", (source, sourceLocale, event, relation, english, thai) => {
    const parsed = parsePublicSig(source, { locale: sourceLocale }), native = parsed.meta.canonical.course!;
    const frame = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(frame.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 15, unit: "mL" } }),
      expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" } }),
      expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: event, relation })
    ]));
    expect(native.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
    expect(native.stages[0].administrations[0].schedule?.recurrence?.courseLength).toBeUndefined();
    const note = { url: "urn:round74:oral-procedure-note", valueString: "retain the original clinical annotation" };
    const rows = fresh(parsed.fhir);
    (rows[0].extension ??= []).push(note);
    const before = JSON.stringify(rows), r6 = fresh(toDosageDetails(rows)), saved = fresh(toFhirR5Dosages(r6));
    for (const locale of ["en", "th"]) {
      const options = { locale, realizationMode: "normalized" as const };
      for (const text of [formatCanonicalCourse(native, "long", options),
        ...[rows, fresh(parsed.fhirNext), r6, saved].map(input => formatSig(input, "long", options))]) {
        expect(text).toBe(locale === "en"
          ? "Rinse mouth 15 mL for 30 seconds " + english + "."
          : "บ้วนปาก 15 มิลลิลิตร นาน 30 วินาที" + thai + ".");
      }
    }
    expect(formatSig(parsed.fhir, "long", { locale: sourceLocale, realizationMode: "roundtrip" })).toBe(source);
    expect(parseInstructionGraphExtension(saved[0].extension)?.sourceText).toBe(source);
    expect(saved[0].extension).toContainEqual(note);
    expect(JSON.stringify(rows)).toBe(before);
    const changed = fresh(saved);
    changed[0].doseAndRate![0].doseQuantity!.value = 10;
    for (const input of [changed, fresh(toDosageDetails(changed)), fresh(toFhirR5Dosages(toDosageDetails(changed)))])
      for (const locale of ["en", "th"]) {
        const current = formatSig(input, "long", { locale, realizationMode: "normalized" })
          .split(locale === "en" ? "; original directions: " : "; ข้อความเดิม: ")[0];
        expect(current).toContain(locale === "en" ? "10 mL for 30 seconds " + english : "10 มิลลิลิตร นาน 30 วินาที" + thai);
        expect(current).not.toContain(locale === "en" ? "15 mL" : "15 มิลลิลิตร");
      }
  });

  it("keeps a current schedule-owned meal event authoritative beside the procedure duration", () => {
    const parsed = parsePublicSig("Gargle 15 mL for 30 seconds after meals");
    expect(parsed.meta.canonical.clauses[0].schedule?.when).toEqual([EventTiming["After Meal"]]);
    const changed = fresh(parsed.fhir);
    changed[0].timing!.repeat!.when = [EventTiming["Before Meal"]];
    for (const input of [changed, fresh(toDosageDetails(changed)), fresh(toFhirR5Dosages(toDosageDetails(changed)))]) {
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split("; original directions: ")[0];
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split("; ข้อความเดิม: ")[0];
      expect(english).toContain("15 mL for 30 seconds before meals");
      expect(english).not.toMatch(/after (?:meals|food)/u);
      expect(thai).toContain("15 มิลลิลิตร นาน 30 วินาที ก่อนอาหาร");
      expect(thai).not.toContain("หลังอาหาร");
    }
  });
});


describe("round75 coordinated Time daughters", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const afterBreakfast = ["CM", AdviceRelation.After, "after breakfast", "หลังอาหารเช้า"] as const;
  const afterDinner = ["CV", AdviceRelation.After, "after dinner", "หลังอาหารเย็น"] as const;
  const bedtime = ["HS", AdviceRelation.On, "at bedtime", "ก่อนนอน"] as const;
  it.each([
    ["Rinse mouth 15 mL for 30 seconds after breakfast and after dinner", "en", 15, 30, [afterBreakfast, afterDinner]],
    ["Rinse mouth 15 mL for 30 seconds after breakfast and at bedtime", "en", 15, 30, [afterBreakfast, bedtime]],
    ["บ้วนปาก 15 มล. นาน 30 วินาที หลังอาหารเช้า และ ก่อนนอน", "th", 15, 30,
      [afterBreakfast, ["HS", AdviceRelation.Before, "before sleep", "ก่อนนอน"]]],
    ["Swish 10 mL for 30 seconds after breakfast and dinner", "en", 10, 30, [afterBreakfast, afterDinner]],
    ["Rinse mouth 15 mL for 30 seconds before breakfast, after lunch and dinner", "en", 15, 30,
      [["CM", AdviceRelation.Before, "before breakfast", "ก่อนอาหารเช้า"],
        ["CD", AdviceRelation.After, "after lunch", "หลังอาหารกลางวัน"], afterDinner]],
    ["Rinse mouth 15 mL after breakfast and after dinner", "en", 15, undefined, [afterBreakfast, afterDinner]],
    ["Rinse mouth 15 mL for 30 seconds at 08:00 and 20:00", "en", 15, 30,
      [["08:00:00", AdviceRelation.On, "at 08:00:00", "เวลา 08:00:00"],
        ["20:00:00", AdviceRelation.On, "at 20:00:00", "เวลา 20:00:00"]]],
    ["Rinse mouth 15 mL for 30 seconds after breakfast", "en", 15, 30, [afterBreakfast]]
  ] as const)("keeps each typed Time and its nearest relation: %s", (source, sourceLocale, amount, duration, expected) => {
    const parsed = parsePublicSig(source, { locale: sourceLocale });
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions).toHaveLength(1);
    const frame = graph.actions[0], times = frame.args.filter(arg => arg.role === AdviceArgumentRole.Time);
    expect(times.map(arg => [arg.normalized, arg.relation])).toEqual(expected.map(([event, relation]) => [event, relation]));
    for (const time of times) expect(source.slice(time.span!.start, time.span!.end)).toBe(time.text);
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toEqual({ value: amount, unit: "mL" });
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
      .toEqual(duration === undefined ? undefined : { value: duration, unit: "s" });
    const note = { url: "urn:round75:time-annotation", valueString: "retain each clinical time" };
    const rows = fresh(parsed.fhir);
    (rows[0].extension ??= []).push(note);
    const before = JSON.stringify(rows), r6 = fresh(toDosageDetails(rows)), saved = fresh(toFhirR5Dosages(r6));
    for (const input of [rows, parsed.meta.canonical.course!, fresh(parsed.fhirNext), r6, saved]) {
      for (const locale of ["en", "th"]) {
        const current = formatSig(input, "long", { locale, realizationMode: "normalized" })
          .split(locale === "en" ? "; original directions: " : "; ข้อความเดิม: ")[0];
        for (const [, , english, thai] of expected)
          expect(current.split(locale === "en" ? english : thai), current).toHaveLength(2);
        expect(current).toContain(locale === "en" ? amount + " mL" : amount + " มิลลิลิตร");
        if (duration !== undefined) expect(current).toContain(locale === "en" ? "30 seconds" : "30 วินาที");
      }
    }
    expect(formatSig(parsed.fhir, "long", { locale: sourceLocale, realizationMode: "roundtrip" })).toBe(source);
    const reopened = parseInstructionGraphExtension(saved[0].extension)!;
    expect(reopened.sourceText).toBe(source);
    expect(reopened.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Time)
      .map(arg => [arg.normalized, arg.relation])).toEqual(expected.map(([event, relation]) => [event, relation]));
    expect(saved[0].extension).toContainEqual(note);
    expect(JSON.stringify(rows)).toBe(before);
  });

  it("projects the complete current primary event list once after a fresh structured edit", () => {
    const source = "Gargle 15 mL for 30 seconds after breakfast and after dinner";
    const parsed = parsePublicSig(source), changed = fresh(parsed.fhir);
    expect(parsed.meta.canonical.clauses[0].schedule?.when).toEqual([EventTiming["After Breakfast"], EventTiming["After Dinner"]]);
    expect(parsed.meta.canonical.clauses[0].instructionGraph!.actions[0].args
      .filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => arg.normalized)).toEqual(["CM", "CV"]);
    for (const rows of [parsed.fhir, changed]) {
      const edited = rows === changed;
      if (edited) rows[0].timing!.repeat!.when = [EventTiming["Before Breakfast"], EventTiming["Before Dinner"]];
      const before = JSON.stringify(rows), r6 = fresh(toDosageDetails(rows)), saved = fresh(toFhirR5Dosages(r6));
      for (const input of [rows, importCanonicalCourse(rows), r6, saved]) for (const locale of ["en", "th"]) {
        const current = formatSig(input, "long", { locale, realizationMode: "normalized" })
          .split(locale === "en" ? "; original directions: " : "; ข้อความเดิม: ")[0];
        for (const meal of locale === "en" ? ["breakfast", "dinner"] : ["อาหารเช้า", "อาหารเย็น"])
          expect(current.split((locale === "en" ? edited ? "before " : "after " : edited ? "ก่อน" : "หลัง") + meal)).toHaveLength(2);
        expect(current).toContain(locale === "en" ? "15 mL for 30 seconds" : "15 มิลลิลิตร นาน 30 วินาที");
        if (edited) expect(current).not.toMatch(locale === "en" ? /after breakfast|after dinner/u : /หลังอาหารเช้า|หลังอาหารเย็น/u);
      }
      expect(parseInstructionGraphExtension(saved[0].extension)?.sourceText).toBe(source);
      expect(JSON.stringify(rows)).toBe(before);
    }
  });

  it("keeps a separately owned preparation clock and both material quantities during an event-list edit", () => {
    const source = "Dilute 15 mL with 100 mL water at 08:00 then Gargle for 30 seconds after breakfast and after dinner";
    const parsed = parsePublicSig(source), changed = fresh(parsed.fhir);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["dilute", "gargle"]);
    expect(graph.actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 15, unit: "mL" } }),
      expect.objectContaining({ role: AdviceArgumentRole.Destination, quantity: { value: 100, unit: "mL" } }),
      expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "08:00:00" })
    ]));
    changed[0].timing!.repeat!.when = [EventTiming["Before Breakfast"], EventTiming["Before Dinner"]];
    const before = JSON.stringify(changed), r6 = fresh(toDosageDetails(changed)), saved = fresh(toFhirR5Dosages(r6));
    for (const input of [changed, importCanonicalCourse(changed), r6, saved]) for (const locale of ["en", "th"]) {
      const current = formatSig(input, "long", { locale, realizationMode: "normalized" })
        .split(locale === "en" ? "; original directions: " : "; ข้อความเดิม: ")[0];
      expect(current.split("08:00")).toHaveLength(2);
      expect(current).toContain(locale === "en" ? "15 mL" : "15 มิลลิลิตร");
      expect(current).toContain(locale === "en" ? "100 mL" : "100 มิลลิลิตร");
      expect(current).toContain(locale === "en" ? "30 seconds" : "30 วินาที");
      for (const event of locale === "en" ? ["before breakfast", "before dinner"] : ["ก่อนอาหารเช้า", "ก่อนอาหารเย็น"])
        expect(current.split(event)).toHaveLength(2);
      expect(current).not.toMatch(locale === "en" ? /after breakfast|after dinner/u : /หลังอาหารเช้า|หลังอาหารเย็น/u);
    }
    expect(parseInstructionGraphExtension(saved[0].extension)?.sourceText).toBe(source);
    expect(JSON.stringify(changed)).toBe(before);
  });

  it("retains independently owned local Times when a fresh repeat adds multiple events", () => {
    const source = "Rinse mouth 15 mL for 30 seconds after breakfast and after dinner";
    const parsed = parsePublicSig(source), changed = fresh(parsed.fhir);
    expect(parsed.meta.canonical.clauses[0].schedule?.when).toBeUndefined();
    changed[0].timing = { repeat: { when: [EventTiming.Morning, EventTiming.Evening] } };
    const r6 = fresh(toDosageDetails(changed)), saved = fresh(toFhirR5Dosages(r6));
    for (const input of [changed, importCanonicalCourse(changed), r6, saved]) for (const locale of ["en", "th"]) {
      const current = formatSig(input, "long", { locale, realizationMode: "normalized" })
        .split(locale === "en" ? "; original directions: " : "; ข้อความเดิม: ")[0];
      for (const event of locale === "en" ? ["after breakfast", "after dinner", "morning", "evening"]
        : ["หลังอาหารเช้า", "หลังอาหารเย็น", "ตอนเช้า", "ตอนเย็น"])
        expect(current.split(event), current).toHaveLength(2);
    }
    expect(parseInstructionGraphExtension(saved[0].extension)?.sourceText).toBe(source);
  });

});


it.each([false, true])("round76 retains every saved point Time and its explicit direction (%s)", directional => {
  const original = parseInstructionActions("Apply 1 patch")[0];
  const frame: AdviceFrame = { ...original, sourceText: "", relation: undefined,
    args: [...original.args, ...["08:00", "20:00", "08:00"].map(time => ({
      role: AdviceArgumentRole.Time, text: time, normalized: time,
      ...(directional ? { relation: time === "08:00" ? AdviceRelation.Before : AdviceRelation.After } : {})
    }))] };
  const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
  const before = JSON.stringify(row), r6 = toDosageDetails([row]);
  for (const input of [[row], importCanonicalCourse(row), JSON.parse(JSON.stringify(r6)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(r6)))]) for (const locale of ["en", "th"]) {
    const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
    for (const [index, time] of ["08:00", "20:00"].entries()) {
      const relation = directional ? locale === "en" ? index === 0 ? "before " : "after "
        : index === 0 ? "ก่อน" : "หลัง" : locale === "en" ? "at " : "เวลา ";
      expect(text.split(relation + time), text).toHaveLength(2);
      expect(text.split(time)).toHaveLength(2);
    }
  }
  expect(parseInstructionGraphExtension(toFhirR5Dosages(r6)[0].extension)?.actions[0].args
    .filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => [arg.normalized, arg.relation]))
    .toEqual(["08:00", "20:00", "08:00"].map(time => [time,
      directional ? time === "08:00" ? AdviceRelation.Before : AdviceRelation.After : undefined]));
  expect(JSON.stringify(row)).toBe(before);
});


describe("scoped action conditions and independent complements", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    [AdviceRelation.On, "at 08:00", "เวลา 08:00"],
    [AdviceRelation.Before, "before 08:00", "ก่อน08:00"],
    [AdviceRelation.After, "after 08:00", "หลัง08:00"]
  ] as const)("retains the selected %s clock on a negated patch instruction", (relation, enTime, thTime) => {
    const frame: AdviceFrame = {
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "apply_patch", display: "Apply", i18n: { th: "แปะ" }, realizer: "object-time" },
      args: [
        { role: AdviceArgumentRole.Object, text: "new patch", i18n: { en: "new patch", th: "แผ่นใหม่" } },
        { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00", relation }
      ],
      sourceText: "", span: { start: 0, end: 0 }, sequenceIndex: 0
    };
    const graph = { sourceText: "", sourceLocale: "en", actions: [frame] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    const r6 = toDosageDetails([fresh(row)]);
    for (const [locale, clock, body] of [
      ["en", enTime, "Do not Apply new patch"], ["th", thTime, "ห้ามแปะแผ่นใหม่"]
    ]) {
      for (const text of [
        realizeInstructionGraph(graph, locale),
        ...[fresh([row]), fresh(r6)].map(input => formatSig(input, "long", { locale, realizationMode: "normalized" }))
      ]) {
        expect(text).toContain(body);
        expect(text).toContain(clock);
        expect(text?.split("08:00")).toHaveLength(2);
      }
    }
  });

  it("renders the selected clock once when negated Mix already consumes it", () => {
    const frame = parseInstructionActions("Do not mix with milk at 08:00")[0];
    expect(frame.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Time, relation: AdviceRelation.On, normalized: "08:00:00"
    }));
    for (const locale of ["en", "th"]) {
      const text = realizeInstructionAction(frame, locale);
      expect(text.split("08:00")).toHaveLength(2);
      expect(text).toContain(locale === "en" ? "Do not mix with milk" : "ห้ามผสม");
    }
  });

  it.each([false, true])("keeps a saved target-indexed condition with source offsets=%s", withSpan => {
    const condition = "if able to swallow", source = condition + ", Swallow 1 tablet whole";
    const frame = parseInstructionActions("Swallow 1 tablet whole", condition.length + 2)[0];
    const marker = buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: [frame],
      primaryAdministrationSpan: frame.span,
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: condition,
        ...(withSpan ? { span: { start: 0, end: condition.length } } : {}) }] })!;
    const graph = parseInstructionGraphExtension([fresh(marker)])!;
    expect(graph.relations?.[0].span).toEqual(withSpan ? { start: 0, end: condition.length } : undefined);
    for (const locale of ["en", "th"])
      expect(realizeInstructionGraph(graph, locale)?.toLowerCase().split(condition)).toHaveLength(2);
    const row: FhirDosage = { method: { text: "Swallow" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [fresh(marker)] };
    const r6 = toDosageDetails([fresh(row)]);
    for (const input of [fresh([row]), fresh(r6), fresh(toFhirR5Dosages(fresh(r6)))])
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(condition), text).toHaveLength(2);
      }
  });

  it.each(["breakfast", "08:00"])("retains a dilution destination after the temporal complement %s", event => {
    const source = "Dilute 1 mL with saline before " + event + " to 10 mL";
    const parsed = parsePublicSig(source), frame = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
    const marker = buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: [frame] })!;
    for (const action of [frame, parseInstructionGraphExtension([fresh(marker)])!.actions[0]]) {
      expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount,
        quantity: expect.objectContaining({ value: 1, unit: "mL" }) }));
      expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Destination,
        relation: AdviceRelation.To, quantity: expect.objectContaining({ value: 10, unit: "mL" }) }));
      expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, relation: AdviceRelation.Before }));
      expect(realizeInstructionAction(action, "en")).toContain("10 mL");
    }
    expect(parsed.longText).toContain("10 mL");
  });
});


describe("complete action time realization", () => {
  it.each(["morning of surgery", "the morning", "MORN"])(
    "retains a daily Morning anchor unless the complete Time matches it (%s)", time => {
      const action = parseInstructionActions("Take 1 tablet")[0];
      const frame: AdviceFrame = { ...action, sourceText: "", args: [
        ...action.args, { role: AdviceArgumentRole.Time, text: time, normalized: time }
      ] };
      const graph = { sourceText: "", sourceLocale: "en", actions: [frame], primaryAdministrationSpan: frame.span };
      const row: FhirDosage = { method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: "d", when: [EventTiming.Morning] } },
        extension: [buildInstructionGraphExtension(graph)!] };
      const details = toDosageDetails([row]);
      for (const input of [[row], importCanonicalCourse(row), details, toFhirR5Dosages(details)]) {
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toContain("1 tablet");
        expect(en).toContain("once daily");
        expect(en.match(/in the morning/gu)).toHaveLength(1);
        if (time === "morning of surgery") {
          expect(en).toContain(time);
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(th).toContain(time);
          expect(th).toContain("ตอนเช้า");
        }
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence)
          .toMatchObject({ frequency: 1, period: 1, periodUnit: "d", anchors: [EventTiming.Morning] });
      }
    });

  it.each([
    ["08:00", undefined, "at 08:00"],
    ["the morning", undefined, "in the morning"],
    ["08:00", AdviceRelation.Before, "before 08:00"]
  ] as const)("uses the selected point or daypart relation for a new patch (%s, %s)", (time, relation, expected) => {
    const frame: AdviceFrame = {
      ...parseInstructionActions("Apply new patch")[0], sourceText: "", span: { start: 0, end: 0 },
      predicate: { lemma: "apply_patch", display: "Apply", i18n: { th: "แปะ" }, realizer: "object-time" },
      args: [
        { role: AdviceArgumentRole.Object, text: "new patch", i18n: { en: "new patch", th: "แผ่นใหม่" } },
        { role: AdviceArgumentRole.Time, text: time, normalized: time, relation }
      ]
    };
    const graph = { sourceText: "", sourceLocale: "en", actions: [frame] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    for (const text of [realizeInstructionGraph(graph, "en"),
      ...[[row], toDosageDetails([row])].map(input =>
        formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))]) {
      expect(text).toContain("Apply new patch " + expected);
    }
  });
});


describe("required graph conditions beside independent Boolean guards", () => {
  const sbp: MedicationCondition = { kind: "measurement", name: "SBP", operation: "gt", value: 160, text: "SBP > 160" };
  const pulse: MedicationCondition = { kind: "measurement", name: "pulse", operation: "gt", value: 100, text: "pulse > 100" };
  it.each([
    ["standalone", sbp, "Take 1 tablet orally only if SBP > 160."],
    ["conjunction", { kind: "all", conditions: [sbp, pulse] }, "Take 1 tablet orally only if SBP > 160 and pulse > 100."],
    ["disjunction", { kind: "any", conditions: [sbp, pulse] }, "If SBP > 160, take 1 tablet orally only if SBP > 160 or pulse > 100."],
    ["negated disjunction", { kind: "not", condition: { kind: "any", conditions: [
      { kind: "not", condition: sbp }, { kind: "not", condition: pulse }
    ] } }, "Take 1 tablet orally unless not (SBP > 160) or not (pulse > 100)."],
  ] as const)("retains the separately required condition with a %s", (_name, condition, expected) => {
    const source = "Take 1 tablet if SBP > 160";
    const marker = buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en",
      actions: parseInstructionActions("Take 1 tablet"),
      primaryAdministrationSpan: { start: 0, end: 13 },
      primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if SBP > 160" }],
      coverage: { complete: true, ratio: 1, understoodCharacters: source.length, opaqueCharacters: 0 }
    })!;
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      route: { coding: [{ system: "http://snomed.info/sct", code: "26643006" }] }, extension: [marker] };
    setDosageCondition(row, JSON.parse(JSON.stringify(condition)) as MedicationCondition);
    for (const input of [[row], toDosageDetails([row]), importCanonicalCourse([row])]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(expected);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("independent primary graph rendering owners", () => {
  it.each([
    ["Rinse mouth with water at 08:00", "rinse_mouth", AdviceArgumentRole.Substance, "water", "with water", "ด้วยน้ำ", AdviceRelation.With, undefined],
    ["Rinse mouth without mouthwash at 08:00", "rinse_mouth", AdviceArgumentRole.Substance, "mouthwash", "without mouthwash", "โดยไม่ใช้mouthwash", AdviceRelation.Without, undefined],
    ["Rinse the mouth with water at 08:00", "rinse", AdviceArgumentRole.Substance, "water", "with water", "ด้วยน้ำ", AdviceRelation.With, undefined],
    ["Rinse the mouth without mouthwash at 08:00", "rinse", AdviceArgumentRole.Substance, "mouthwash", "without mouthwash", "โดยไม่ใช้mouthwash", AdviceRelation.Without, undefined],
    ["Gargle with water at 08:00", "gargle", AdviceArgumentRole.Substance, "water", "with water", "ด้วยน้ำ", AdviceRelation.With, undefined],
    ["Rinse mouth with 10 mL water at 08:00", "rinse_mouth", AdviceArgumentRole.Substance, "water", "with 10 mL water", "ด้วย10 มิลลิลิตรน้ำ", AdviceRelation.With, 10],
    ["Rinse mouth with syringe at 08:00", "rinse_mouth", AdviceArgumentRole.Object, "syringe", "with syringe", "ด้วยกระบอกฉีดยา", AdviceRelation.With, undefined],
    ["บ้วนปากด้วยน้ำ เวลา 08:00", "rinse_mouth", AdviceArgumentRole.Substance, "water", "with water", "ด้วยน้ำ", AdviceRelation.With, undefined]
  ] as const)("retains a rinse-family accompaniment and its independent clock: %s",
    (source, lemma, role, nominal, en, th, relation, quantity) => {
      const action = parseInstructionActions(source)[0];
      expect(action.predicate.lemma).toBe(lemma);
      const companion = action.args.find(arg => arg.role === role && arg.normalized === nominal)!;
      expect(companion).toBeDefined();
      expect(companion.relation ?? action.relation).toBe(relation);
      expect(companion.text).not.toContain("08:00");
      if (quantity !== undefined) expect(companion.quantity).toEqual({ value: quantity, unit: "mL" });
      if (nominal === "mouthwash") expect(companion.coding).toBeUndefined();
      expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Amount)).toEqual(quantity === undefined ? [] : [
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: quantity, unit: "mL" } })
      ]);
      expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toEqual([
        expect.objectContaining({ text: "08:00", normalized: "08:00:00", relation: AdviceRelation.On })
      ]);
      const parsed = parsePublicSig(source);
      expect(parsed.meta.canonical.clauses).toHaveLength(1);
      expect(parsed.meta.canonical.clauses[0].dose).toEqual(quantity === undefined ? undefined : { value: quantity, unit: "mL" });
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext])
        for (const locale of ["en", "th"]) {
          const before = JSON.stringify(input);
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toContain(locale === "en" ? en : th);
          expect(text.match(/(?:^|[^0-9:])0?8:00(?::00)?(?:\s*am\b|(?![0-9:]|\s*[ap]m\b))/giu)).toHaveLength(1);
          expect(text).not.toMatch(/\bTake\b|รับประทาน/u);
          if (quantity !== undefined)
            expect(text.match(locale === "en" ? /10 mL/gu : /10 มิลลิลิตร/gu)).toHaveLength(1);
          expect(JSON.stringify(input)).toBe(before);
        }
      expect(parsed.input).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
    }
  );

  it.each([
    ["Rinse mouth", "with water", "before breakfast", "water", AdviceRelation.With, AdviceRelation.Before,
      undefined, "Rinse mouth with water before breakfast.", "บ้วนปากด้วยน้ำก่อนอาหารเช้า."],
    ["Rinse the mouth", "with water", "before breakfast", "water", AdviceRelation.With, AdviceRelation.Before,
      undefined, "Rinse the mouth with water before breakfast.", "ล้างปากด้วยน้ำก่อนอาหารเช้า."],
    ["Rinse the mouth", "without mouthwash", "before breakfast", "mouthwash", AdviceRelation.Without, AdviceRelation.Before,
      undefined, "Rinse the mouth without mouthwash before breakfast.", "ล้างปากโดยไม่ใช้mouthwashก่อนอาหารเช้า."],
    ["Gargle", "with 10 mL water", "after breakfast", "water", AdviceRelation.With, AdviceRelation.After,
      10, "Gargle with 10 mL water after breakfast.", "กลั้วคอด้วย10 มิลลิลิตรน้ำหลังอาหารเช้า."],
    ["Rinse mouth", "without mouthwash", "before breakfast", "mouthwash", AdviceRelation.Without, AdviceRelation.Before,
      undefined, "Rinse mouth without mouthwash before breakfast.", "บ้วนปากโดยไม่ใช้mouthwashก่อนอาหารเช้า."]
  ] as const)("keeps %s %s independent of meal-adjunct order",
    (head, companionText, eventText, nominal, companionRelation, eventRelation, quantity, en, th) => {
      for (const source of [`${head} ${companionText} ${eventText}`, `${head} ${eventText} ${companionText}`]) {
        const action = parseInstructionActions(source)[0];
        const companion = action.args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
        expect(companion).toMatchObject({ normalized: nominal, relation: companionRelation });
        expect(companion.quantity).toEqual(quantity === undefined ? undefined : { value: quantity, unit: "mL" });
        expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Amount)).toEqual(quantity === undefined ? [] : [
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: quantity, unit: "mL" } })
      ]);
        const time = action.args.find(arg => arg.role === AdviceArgumentRole.Time)!;
        expect(time.normalized).toBe(EventTiming.Breakfast);
        expect(time.relation ?? action.relation).toBe(eventRelation);
        const parsed = parsePublicSig(source);
        expect(parsed.meta.canonical.clauses).toHaveLength(1);
        expect(parsed.meta.canonical.clauses[0].dose).toEqual(quantity === undefined ? undefined : { value: quantity, unit: "mL" });
        const marker = { url: "urn:clinic:procedure-note", valueString: "Keep this annotation" };
        const fresh: FhirDosage = { extension: [marker, buildInstructionGraphExtension({
          sourceText: source, sourceLocale: "en", actions: [action]
        })!] };
        const freshR6 = toDosageDetails([fresh]);
        for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, [fresh], freshR6]) {
          const before = JSON.stringify(input);
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
          expect(JSON.stringify(input)).toBe(before);
        }
        const returned = toFhirR5Dosages(freshR6)[0];
        expect(returned.extension).toContainEqual(marker);
        expect(parseInstructionGraphExtension(returned.extension)?.sourceText).toBe(source);
        expect(parsed.input).toBe(source);
        expect(parsed.fhirNext.renderedInstruction).toBe(source);
      }
    }
  );

  it("keeps a bare procedure volume as the head Amount on either side of the meal adjunct", () => {
    for (const source of ["Gargle with 10 mL after breakfast", "Gargle after breakfast with 10 mL"]) {
      const action = parseInstructionActions(source)[0];
      expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount,
        quantity: { value: 10, unit: "mL" } }));
      expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Substance)).toEqual([]);
      const time = action.args.find(arg => arg.role === AdviceArgumentRole.Time)!;
      expect(time.normalized).toBe(EventTiming.Breakfast);
      expect(time.relation ?? action.relation).toBe(AdviceRelation.After);
      const parsed = parsePublicSig(source);
      expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 10, unit: "mL" });
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/^Gargle 10 mL after breakfast\.$/u);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toMatch(/^กลั้วคอ.*10 มิลลิลิตร.*หลังอาหารเช้า\.$/u);
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
    }
  });

  it.each([
    ["Wash the face at 08:00", false, false],
    ["Wash on the face at 08:00", true, false],
    ["Rinse the mouth at 08:00", false, false],
    ["Rinse the mouth at 08:00 with 10 mL water", false, true],
    ["Rinse the mouth with 10 mL water at 08:00", false, true]
  ] as const)("keeps the clock's relation off the direct Site: %s", (source, siteOn, material) => {
    const action = parseInstructionActions(source)[0];
    const site = action.args.find(arg => arg.role === AdviceArgumentRole.Site)!;
    expect(site.relation).toBe(siteOn ? AdviceRelation.On : undefined);
    expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toHaveLength(1);
    const parsed = parsePublicSig(source);
    if (siteOn) {
      const currentSite = parsed.meta.canonical.clauses[0].site!;
      expect(currentSite.text).toMatch(/^(?:the )?face$/u);
      if (currentSite.range) expect(source.slice(currentSite.range.start, currentSite.range.end)).not.toContain("at");
    }
    if (material) {
      expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance,
        normalized: "water", relation: AdviceRelation.With, quantity: { value: 10, unit: "mL" } }));
      expect(parsed.meta.canonical.clauses[0].dose).toBeUndefined();
    }
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext])
      for (const locale of ["en", "th"]) {
        const before = JSON.stringify(input), text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(source.startsWith("Wash") ? locale === "en" ? "face" : "ใบหน้า" :
          locale === "en" ? "mouth" : "ปาก");
        expect(text.match(/(?:^|[^0-9:])0?8:00(?::00)?(?:\s*am\b|(?![0-9:]|\s*[ap]m\b))/giu)).toHaveLength(1);
        if (siteOn) expect(text).toMatch(locale === "en" ? /on (?:the )?face/u : /บนใบหน้า/u);
        else expect(text).not.toMatch(locale === "en" ? /(?:Wash|Rinse) on /u : /ล้าง(?:บน|บริเวณ)/u);
        expect(text).not.toMatch(/at at|เวลา\s*เวลา/u);
        if (material) expect(text).toContain(locale === "en" ? "with 10 mL water" : "ด้วย10 มิลลิลิตรน้ำ");
        expect(JSON.stringify(input)).toBe(before);
      }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([
    ["Rinse the mouth at breakfast", [EventTiming.Breakfast]],
    ["Rinse the mouth at 08:00 and at 20:00", ["08:00:00", "20:00:00"]],
    ["Rinse the mouth at breakfast and at bedtime", [EventTiming.Breakfast, "bedtime"]]
  ] as const)("keeps event and clock relations off the direct Site: %s", (source, times) => {
    const action = parseInstructionActions(source)[0];
    expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => arg.normalized)).toEqual(times);
    expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Time)
      .every(arg => (arg.relation ?? action.relation) === AdviceRelation.On)).toBe(true);
    const parsed = parsePublicSig(source);
    if (times.some(time => time === "bedtime")) {
      expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "bedtime" }));
      expect(parsed.meta.canonical.clauses[0].schedule?.when).toEqual([EventTiming.Breakfast, EventTiming["Before Sleep"]]);
    }
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext])
      for (const locale of ["en", "th"]) {
        const before = JSON.stringify(input);
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        if (locale === "en") expect(text).toMatch(/^Rinse (?:the )?mouth(?:[ .])/u);
        else expect(text).toContain("ปาก");
        expect(text).not.toMatch(locale === "en" ? /Rinse on /u : /ล้าง(?:บน|บริเวณ)/u);
        if (times[0] === "08:00:00") {
          expect(text.match(/(?:^|[^0-9:])0?8:00(?::00)?(?:\s*am\b|(?![0-9:]|\s*[ap]m\b))/giu)).toHaveLength(1);
          expect(text.match(/(?:^|[^0-9:])(?:20:00(?::00)?(?![0-9:]|\s*[ap]m\b)|0?8:00(?::00)?\s*pm\b)/giu)).toHaveLength(1);
        } else {
          expect(text.match(locale === "en" ? /breakfast/gu : /อาหารเช้า/gu)).toHaveLength(1);
          if (times.length > 1) expect(text.match(locale === "en" ? /bedtime/gu : /ก่อนนอน/gu)).toHaveLength(1);
        }
        expect(JSON.stringify(input)).toBe(before);
      }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("retains the administered rinse volume and elapsed minute", () => {
    const source = "Rinse mouth 10 mL for 1 minute", parsed = parsePublicSig(source);
    const action = parseInstructionActions(source)[0];
    expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount,
      quantity: { value: 10, unit: "mL" } }));
    expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
      quantity: { value: 1, unit: "min" } }));
    expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 10, unit: "mL" });
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Rinse mouth 10 mL for 1 minute.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("บ้วนปาก 10 มิลลิลิตร นาน 1 นาที.");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([
    ["Do not rinse mouth with mouthwash at 08:00", "mouthwash", "with mouthwash", "ด้วยmouthwash"],
    ["Do not rinse the mouth with water at 08:00", "water", "with water", "ด้วยน้ำ"],
    ["Do not gargle 10 mL for 1 minute", undefined, "10 mL for 1 minute", "10 มิลลิลิตร นาน 1 นาที"]
  ] as const)("retains the complete negated rinse-family action: %s", (source, material, en, th) => {
    const action = parseInstructionActions(source)[0];
    expect(action.polarity).toBe(AdvicePolarity.Negate);
    if (material) {
      const companion = action.args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
      expect(companion.normalized).toBe(material);
      expect(companion.relation ?? action.relation).toBe(AdviceRelation.With);
    } else {
      expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount,
        quantity: { value: 10, unit: "mL" } }));
      expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
        quantity: { value: 1, unit: "min" } }));
    }
    const parsed = parsePublicSig(source);
    if (!material) {
      expect(parsed.meta.canonical.course?.stages.flatMap(stage =>
        stage.administrations.flatMap(administration => administration.amounts ?? []))).toEqual([]);
      expect(parsed.fhir.flatMap(row => row.doseAndRate ?? [])).toEqual([]);
      expect(parsed.fhirNext.step.flatMap(step => step.component.flatMap(component => component.doseAndRate ?? []))).toEqual([]);
    }
    for (const locale of ["en", "th"]) {
      const expected = locale === "en" ? en : th;
      const direct = realizeInstructionAction(action, locale);
      expect(direct).toMatch(locale === "en" ? /^Do not /u : /^ห้าม/u);
      expect(direct).toContain(expected);
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const before = JSON.stringify(input);
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en" ? /^Do not /u : /^ห้าม/u);
        expect(text).toContain(expected);
        if (material) {
          expect(text.match(/(?:^|[^0-9:])08:00(?::00)?(?![0-9:]|\s*[ap]m\b)/gu)).toHaveLength(1);
          const complete = locale === "en"
            ? /^Do not rinse (?:the )?mouth with (?:mouthwash|water) at 08:00(?::00)?\.$/u
            : material === "mouthwash" ? /^ห้ามบ้วนปากด้วยmouthwash เวลา 08:00(?::00)?\.$/u
              : /^ห้ามล้างปากด้วยน้ำ เวลา 08:00(?::00)?\.$/u;
          expect(text).toMatch(complete);
        } else expect(text.match(locale === "en" ? /10 mL/gu : /10 มิลลิลิตร/gu)).toHaveLength(1);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([AdviceRelation.With, AdviceRelation.Without])("retains a rinse substance's %s attachment beside its clock", relation => {
    for (const explicit of [false, true]) {
      const frame: AdviceFrame = { ...parseInstructionActions("Rinse the mouth")[0], sourceText: "",
        relation: explicit ? AdviceRelation.On : relation, args: [
          { role: AdviceArgumentRole.Site, text: "mouth", normalized: "mouth", i18n: { th: "ปาก" } },
          { role: AdviceArgumentRole.Substance, text: "mouthwash", normalized: "mouthwash",
            i18n: { th: "น้ำยาบ้วนปาก" }, ...(explicit ? { relation } : {}) },
          { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00", relation: AdviceRelation.On }
        ] };
      const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", actions: [frame] })!] };
      for (const locale of ["en", "th"]) {
        const expected = locale === "en" ? `Rinse mouth ${relation} mouthwash at 08:00`
          : `ล้างปาก${relation === AdviceRelation.Without ? "โดยไม่ใช้" : "ด้วย"}น้ำยาบ้วนปาก เวลา 08:00`;
        expect(realizeInstructionAction(frame, locale)).toBe(expected);
        for (const input of [[row], toDosageDetails([row]), importCanonicalCourse([row])]) {
          const before = JSON.stringify(input);
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(expected + ".");
          expect(JSON.stringify(input)).toBe(before);
        }
      }
    }
  });

  it.each(["site-first inherited", "theme-first inherited", "site-first explicit"])(
    "retains the medication and the complete locative target for %s", variant => {
      const site = { role: AdviceArgumentRole.Site, text: "left forearm", normalized: "left forearm",
        i18n: { th: "แขนซ้าย" }, ...(variant === "site-first explicit" ? { relation: AdviceRelation.On } : {}) };
      const theme = { role: AdviceArgumentRole.Theme, text: "cream", normalized: "cream", i18n: { th: "ครีม" } };
      for (const withClock of [false, true]) {
        const ordered = variant === "theme-first inherited" ? [theme, site] : [site, theme];
        const frame: AdviceFrame = { ...parseInstructionActions("Apply cream to the left forearm")[0],
          sourceText: "", relation: AdviceRelation.On,
          args: [...ordered, ...(withClock ? [{ role: AdviceArgumentRole.Time, text: "08:00",
            normalized: "08:00", relation: AdviceRelation.On }] : [])] };
        const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", actions: [frame] })!] };
        for (const locale of ["en", "th"]) {
          const expected = (locale === "en" ? "Apply cream on left forearm" : "ทาครีมบนแขนซ้าย") +
            (withClock ? locale === "en" ? " at 08:00" : " เวลา 08:00" : "");
          expect(realizeInstructionAction(frame, locale)).toBe(expected);
          for (const input of [[row], toDosageDetails([row]), importCanonicalCourse([row])]) {
            const before = JSON.stringify(input);
            expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(expected + ".");
            expect(JSON.stringify(input)).toBe(before);
          }
        }
      }
    }
  );

  it.each(["breakfast and your clinic appointment", "breakfast and lunch", "breakfast or lunch"])(
    "retains the whole temporal complement: %s", complement => {
      const source = "Dilute 1 mL before " + complement;
      const parsed = parsePublicSig(source);
      const action = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
      const times = action.args.filter(arg => arg.role === AdviceArgumentRole.Time);
      if (complement === "breakfast and lunch") {
        expect(times.map(arg => [arg.normalized, arg.relation])).toEqual([
          [EventTiming.Breakfast, AdviceRelation.Before], [EventTiming.Lunch, AdviceRelation.Before]
        ]);
      } else if (complement === "breakfast or lunch") {
        expect(times).toEqual([expect.objectContaining({
          role: AdviceArgumentRole.Time, text: complement, normalized: complement, relation: AdviceRelation.Before
        })]);
        expect(action.args.some(arg => arg.role === AdviceArgumentRole.Activity)).toBe(false);
      } else {
        expect(times).toEqual([]);
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Activity, text: complement, normalized: complement, relation: AdviceRelation.Before
        }));
      }
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext])
        for (const locale of ["en", "th"]) {
          const before = JSON.stringify(input);
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toContain(locale === "en" ? "Dilute 1 mL" : "เจือจาง 1 มิลลิลิตร");
          expect(text).toContain(complement === "breakfast and lunch"
            ? locale === "en" ? "before breakfast before lunch" : "ก่อนอาหารเช้าก่อนอาหารกลางวัน"
            : (locale === "en" ? "before " : "ก่อน") + complement);
          expect(JSON.stringify(input)).toBe(before);
        }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
    }
  );

  it.each(["hands", "the hand"])("preserves the number of the washed site: %s", site => {
    const source = "Wash " + site;
    const frame = parseInstructionActions(source)[0];
    expect(frame.args[0]).toMatchObject({ role: AdviceArgumentRole.Site, text: site,
      coding: { code: "85562004" } });
    expect(realizeInstructionAction(frame, "en")).toBe(source);
    expect(realizeInstructionAction(frame, "th")).toBe("ล้างมือ");
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext])
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(site === "hands" ? "Wash the hands." : "Wash the hand.");
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([
    { warning: "Do not touch tube tip to the eye", primaryRole: AdviceArgumentRole.Object,
      targetRole: AdviceArgumentRole.Site, enTarget: "the eye", thTarget: "ตา" },
    { warning: "ห้ามให้ปลายหลอดสัมผัสดวงตา", primaryRole: AdviceArgumentRole.Theme,
      targetRole: AdviceArgumentRole.Object, enTarget: "ดวงตา", thTarget: "ดวงตา" }
  ])("retains negative contact participants beside a current dose: $warning", entry => {
    const source = "1 drop OD QID x7d; " + entry.warning;
    const parsed = parsePublicSig(source);
    const action = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
      .find(frame => frame.predicate.lemma === "touch" && frame.polarity === AdvicePolarity.Negate)!;
    expect(action.args[0]).toMatchObject({ role: entry.primaryRole, conceptId: "tube-tip" });
    expect(action.args[1].role).toBe(entry.targetRole);
    const native = importCanonicalCourse(parsed.fhirNext);
    expect(native.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
    expect(native.stages[0].administrations[0].target).toMatchObject({
      coding: [{ system: "http://snomed.info/sct", code: "1290032005" }]
    });
    for (const locale of ["en", "th"]) {
      const target = locale === "en" ? entry.enTarget : entry.thTarget;
      const primary = locale === "en" ? "tube tip" : "ปลายหลอด";
      const direct = realizeInstructionAction(action, locale);
      expect(direct).toContain(primary);
      expect(direct).toContain(target);
      expect(direct).toMatch(locale === "en" ? /^Do not touch/u : /^ห้ามสัมผัส/u);
      for (const input of [parsed.fhir, parsed.fhirNext, native]) {
        const before = JSON.stringify(input);
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(locale === "en" ? "1 drop" : "1 หยด");
        const start = text.indexOf(locale === "en" ? "Do not touch" : "ห้าม");
        expect(start).toBeGreaterThanOrEqual(0);
        const warning = text.slice(start);
        expect(warning).toContain(primary);
        expect(warning).toContain(target);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each([false, true])("retains explicit accompaniment under a negated medication action (milk=%s)", accompanied => {
    const source = "Do not swallow the tablet" + (accompanied ? " with milk" : "");
    const frame = parseInstructionActions(source)[0];
    const before = JSON.stringify(frame);
    if (accompanied) expect(frame.args).toContainEqual(expect.objectContaining({ text: "milk", relation: AdviceRelation.With }));
    for (const locale of ["en", "th"]) {
      const text = realizeInstructionAction(frame, locale);
      expect(text).toContain(locale === "en" ? "Do not swallow" : "ห้ามกลืน");
      expect(text).toContain(locale === "en" ? "tablet" : "ยาเม็ด");
      if (accompanied) expect(text).toContain(locale === "en" ? "milk" : "นม");
      else expect(text).not.toContain("milk");
    }
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: [frame] })!] };
    for (const input of [row, toDosageDetails([row])]) for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text).toContain(locale === "en" ? "Do not swallow" : "ห้ามกลืน");
      if (accompanied) expect(text).toContain(locale === "en" ? "milk" : "นม");
      else expect(text).not.toContain("milk");
    }
    expect(JSON.stringify(frame)).toBe(before);
  });

  it.each(["clock", "event", "duration only", "clock only"] as const)("retains Rinse duration and %s independently", kind => {
    const source = "Rinse the mouth for 1 minute at 08:00";
    const frame: AdviceFrame = { ...parseInstructionActions("Rinse mouth")[0], sourceText: "", args: [
      { role: AdviceArgumentRole.Site, text: "mouth", normalized: "mouth", i18n: { th: "ปาก" } },
      ...(kind === "clock only" ? [] : [{ role: AdviceArgumentRole.Duration, text: "1 minute", quantity: { value: 1, unit: "min" } }]),
      ...(kind === "duration only" ? [] : [{ role: AdviceArgumentRole.Time,
        text: kind === "event" ? "breakfast" : "08:00", normalized: kind === "event" ? EventTiming.Breakfast : "08:00",
        relation: kind === "event" ? AdviceRelation.Before : AdviceRelation.On }])
    ] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: [frame] })!] };
    if (kind !== "duration only") expect(parseInstructionGraphExtension(row.extension)!.actions[0].args
      .find(arg => arg.role === AdviceArgumentRole.Time)?.relation).toBe(kind === "event" ? AdviceRelation.Before : AdviceRelation.On);
    for (const input of [[row], toDosageDetails([row])]) for (const locale of ["en", "th"]) {
      const before = JSON.stringify(input), text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text).toContain(locale === "en" ? "Rinse mouth" : "บ้วนปาก");
      if (kind !== "clock only") expect(text).toContain(locale === "en" ? "for 1 minute" : "นาน 1 นาที");
      if (kind === "event") expect(text).toContain(locale === "en" ? "before breakfast" : "ก่อนอาหารเช้า");
      else if (kind !== "duration only") expect(text).toMatch(/0?8[:.]00/u);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([false, true])("attaches an unpositioned primary guard once with independent advice %s", independent => {
    const action = parseInstructionActions("Swallow 1 tablet whole")[0];
    const call = { ...parseInstructionActions("Call the clinic")[0], span: { start: 40, end: 55 } };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en",
        actions: independent ? [action, call] : [action],
        primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0,
          argumentIndex: action.args.findIndex(arg => arg.role === AdviceArgumentRole.Amount) } },
        relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if SBP > 160" },
          ...(independent ? [{ kind: AdviceRelation.If, toActionIndex: 1, text: "if dizzy" }] : [])]
      })!] };
    for (const input of [[row], toDosageDetails([row])]) for (const locale of ["en", "th"]) {
      const before = JSON.stringify(input), text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text.match(/SBP > 160/gu)).toHaveLength(1);
      expect(text).toMatch(locale === "en" ? /Swallow 1 tablet whole if SBP > 160/u : /กลืน.*1 เม็ด.*SBP > 160/u);
      if (independent) {
        expect(text).toMatch(locale === "en" ? /Call the clinic if dizzy/iu : /Call the clinic ถ้าเวียนศีรษะ/u);
        expect(text.indexOf("160")).toBeLessThan(text.indexOf("Call"));
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["spray", "mL"])("keeps the proper paired-site scope of a rich %s amount", unit => {
    const action = parseInstructionActions("Spray 1 spray into both nostrils gently")[0];
    const amount = action.args.find(arg => arg.role === AdviceArgumentRole.Amount)!;
    const frame: AdviceFrame = { ...action, sourceText: "", args: action.args.map(arg => arg === amount
      ? { ...arg, text: "1 " + unit, normalized: unit, quantity: { value: 1, unit } } : arg) };
    const row: FhirDosage = { ...(unit === "spray" ? { modifierExtension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation", valueCode: "per-target" }] } : {}),
      doseAndRate: [{ doseQuantity: { value: 1, unit } }], method: { text: "Spray" },
      site: { text: "both nostrils" }, extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en",
        actions: [frame], primaryAdministrationSpan: frame.span })!] };
    for (const input of [[row], toDosageDetails([row])]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (unit === "spray") {
        expect(en).toContain("each nostril"); expect(en).not.toContain("across 2 sites");
        expect(th).toContain("ข้างละ");
        expect(th).toMatch(/(?:^|[^0-9.])1 พ่น(?![0-9])/u);
      } else {
        expect(en).toContain("both nostrils"); expect(en).not.toContain("each nostril");
        expect(th).not.toContain("ข้างละ");
        expect(th).toContain("รูจมูกทั้งสองข้าง");
        expect(th).toMatch(/(?:^|[^0-9.])1 มิลลิลิตร(?![0-9])/u);
      }
      expect(en).toMatch(unit === "spray" ? /(?:^|[^0-9.])1 sprays?\b/u : /(?:^|[^0-9.])1 mL\b/u);
      expect(en.toLowerCase()).toContain("gently");
    }
  });
});


describe("complete typed action participants", () => {
  it.each([
    { head: "Rinse the mouth", relation: AdviceRelation.For, polarity: AdvicePolarity.Affirm,
      args: [
        { role: AdviceArgumentRole.Site, text: "mouth", normalized: "mouth", i18n: { th: "ปาก" } },
        { role: AdviceArgumentRole.Duration, text: "30 seconds", quantity: { value: 30, unit: "s" }, relation: AdviceRelation.For },
        { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00" }
      ], en: "Rinse mouth for 30 seconds at 08:00", th: "ล้างปากเป็นเวลา 30 วินาที เวลา 08:00" },
    { head: "Squeeze 1 mL", relation: AdviceRelation.Into, polarity: AdvicePolarity.Affirm,
      args: [
        { role: AdviceArgumentRole.Amount, text: "1 mL", quantity: { value: 1, unit: "mL" } },
        { role: AdviceArgumentRole.Destination, text: "cup", normalized: "cup", i18n: { th: "ถ้วย" }, relation: AdviceRelation.Into },
        { role: AdviceArgumentRole.Duration, text: "5 seconds", quantity: { value: 5, unit: "s" }, relation: AdviceRelation.For }
      ], en: "Squeeze 1 mL into cup for 5 seconds", th: "บีบ 1 มิลลิลิตรเข้าไปในถ้วย 5 วินาที" },
    { head: "Rinse the mouth", relation: AdviceRelation.In, polarity: AdvicePolarity.Negate,
      args: [
        { role: AdviceArgumentRole.Theme, text: "the applicator", normalized: "applicator", i18n: { th: "อุปกรณ์ทายา" } },
        { role: AdviceArgumentRole.Site, text: "the sink", normalized: "sink", relation: AdviceRelation.In, i18n: { th: "อ่างล้างมือ" } }
      ], en: "Do not rinse applicator in sink", th: "ห้ามล้างอุปกรณ์ทายาในอ่างล้างมือ" },
    { head: "Wash the hands", relation: AdviceRelation.On, polarity: AdvicePolarity.Negate,
      args: [
        { role: AdviceArgumentRole.Theme, text: "the dressing", normalized: "dressing", i18n: { th: "ผ้าปิดแผล" } },
        { role: AdviceArgumentRole.Site, text: "the wound", normalized: "wound", relation: AdviceRelation.On, i18n: { th: "แผล" } }
      ], en: "Do not wash dressing on wound", th: "ห้ามล้างผ้าปิดแผลบนแผล" },
    { head: "Rinse the mouth", relation: AdviceRelation.Before, polarity: AdvicePolarity.Affirm,
      args: [
        { role: AdviceArgumentRole.Site, text: "the mouth", normalized: "mouth", i18n: { th: "ปาก" } },
        { role: AdviceArgumentRole.Activity, text: "brushing", normalized: "brushing", relation: AdviceRelation.Before, i18n: { th: "แปรงฟัน" } },
        { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00:00", relation: AdviceRelation.On }
      ], en: "Rinse mouth before brushing at 08:00:00", th: "ล้างปากก่อนแปรงฟัน เวลา 08:00:00" },
    { head: "Rinse the mouth", relation: undefined, polarity: AdvicePolarity.Affirm,
      args: [
        { role: AdviceArgumentRole.Site, text: "mouth", normalized: "mouth", i18n: { th: "ปาก" } },
        { role: AdviceArgumentRole.Time, text: "Mondays", relation: AdviceRelation.On }
      ], en: "Rinse mouth on Mondays", th: "ล้างปากทุกวันจันทร์" },
    { head: "Apply cream", relation: undefined, polarity: AdvicePolarity.Affirm,
      args: [
        { role: AdviceArgumentRole.Object, text: "cream", normalized: "cream", i18n: { th: "ครีม" } },
        { role: AdviceArgumentRole.Site, text: "a fingertip", normalized: "fingertip", relation: AdviceRelation.With, i18n: { th: "ปลายนิ้ว" } }
      ], en: "Apply cream with fingertip", th: "ทาครีมร่วมกับปลายนิ้ว" },
    { head: "Apply cream", relation: undefined, polarity: AdvicePolarity.Affirm,
      args: [
        { role: AdviceArgumentRole.Object, text: "cream", normalized: "cream", i18n: { th: "ครีม" } },
        { role: AdviceArgumentRole.Site, text: "forearm", normalized: "forearm", relation: AdviceRelation.On, i18n: { th: "ท่อนแขน" } }
      ], en: "Apply cream on forearm", th: "ทาครีมบนท่อนแขน" }
  ])("retains the complete selected action: $en", ({ head, relation, polarity, args, en, th }) => {
    const frame: AdviceFrame = { ...parseInstructionActions(head)[0], sourceText: "", relation, polarity, args };
    const unknown = { url: "https://example.org/fhir/StructureDefinition/handling-note", valueString: "retain" };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", actions: [frame] })!, unknown] };
    const before = JSON.stringify(row);
    const r6 = toDosageDetails([row]);
    const returned = toFhirR5Dosages(r6)[0];
    for (const [locale, expected] of [["en", en], ["th", th]]) {
      expect(realizeInstructionAction(frame, locale)).toBe(expected);
      for (const value of [row, importCanonicalCourse([row]), r6, returned])
        expect(formatSig(value, "long", { locale, realizationMode: "normalized" })).toBe(expected + ".");
    }
    expect(parseInstructionGraphExtension(returned.extension)?.actions[0]).toMatchObject({ polarity, args });
    expect(returned.extension).toContainEqual(unknown);
    expect(JSON.stringify(row)).toBe(before);
  });

  it("retains a quantified medicine name in the single current chew action", () => {
    const source = "Chew 2 tablets of calcium carbonate";
    const parsed = parsePublicSig(source);
    const before = JSON.stringify(parsed.fhirNext);
    const graph = parseInstructionGraphExtension(parsed.fhir[0].extension)!;
    expect(graph.sourceText).toBe(source);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Amount, quantity: { value: 2, unit: "tab" }
    }));
    for (const value of [importCanonicalCourse(parsed.fhirNext), parsed.fhir, parsed.fhirNext]) {
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toBe("Chew 2 tablets calcium carbonate.");
      expect(th).toBe("เคี้ยว 2 เม็ดcalcium carbonate.");
    }
    expect(JSON.stringify(parsed.fhirNext)).toBe(before);
    expect(realizeInstructionAction(parseInstructionActions(source)[0], "en"))
      .toBe("Chew 2 tablets of calcium carbonate");
  });

  it("preserves explicit weekday wording beside a selective clock and date exclusion", () => {
    const source = "Take 1 tablet at 08:00 and 20:00 daily for 3 days except 2026-11-24. On Mondays, do not take the 1-tablet morning dose.";
    const parsed = parsePublicSig(source);
    const query = { orderedAt: "2026-11-23T00:00:00Z", from: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 10 };
    const expectedTimes = ["2026-11-23T20:00:00+00:00", "2026-11-25T08:00:00+00:00", "2026-11-25T20:00:00+00:00"];
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const value of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(value);
      const members = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      for (const member of members) {
        const recurrence = member.schedule!.recurrence!;
        expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(recurrence.courseLength).toMatchObject({ value: 3 });
        expect(recurrence.courseLength!.code ?? recurrence.courseLength!.unit).toBe("d");
        expect(recurrence.clocks).toHaveLength(1);
        expect(member.excludedDates).toEqual(["2026-11-24"]);
        expect(member.excludedWeekdays ?? []).toEqual(recurrence.clocks![0] === "08:00:00" ? ["mon"] : []);
        const warning = member.syntax!.instructionGraph!.actions[0];
        expect(warning.polarity).toBe(AdvicePolarity.Negate);
        expect(warning.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Time, relation: AdviceRelation.On, text: "Mondays"
        }));
      }
      expect(members.map(member => member.schedule!.recurrence!.clocks![0]).sort()).toEqual(["08:00:00", "20:00:00"]);
      expect(nextDueDoses(value, query)).toEqual(expectedTimes);
      for (const durationValue of [3, 7]) expect(calculateTotalUnits({
        dosage: value, ...query, durationValue, durationUnit: "d"
      })).toMatchObject({ totalUnits: 3, unit: "tab" });
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("On Mondays, do not take the 1-tablet morning dose");
      expect(th).toContain("ทุกวันจันทร์");
      expect(th).not.toContain("ตอนเช้าMondays");
      expect(JSON.stringify(value)).toBe(before);
    }
  });

  it("preserves a registered direct-time callback for an explicit weekday", () => {
    const original = getInstructionActionLocaleAdapter("th");
    const calls: unknown[][] = [];
    registerInstructionActionLocaleAdapter({ ...original, directTime: (...args: [string]) => {
      calls.push(args);
      return "CUSTOM-WEEKDAY";
    } });
    try {
      const frame: AdviceFrame = { ...parseInstructionActions("Rinse the mouth")[0], sourceText: "", args: [
        { role: AdviceArgumentRole.Site, text: "mouth", normalized: "mouth", i18n: { th: "ปาก" } },
        { role: AdviceArgumentRole.Time, text: "Mondays", relation: AdviceRelation.On }
      ] };
      expect(realizeInstructionAction(frame, "th")).toBe("ล้างปากCUSTOM-WEEKDAY");
      expect(calls).toEqual([["Mondays", expect.objectContaining({ role: AdviceArgumentRole.Time, text: "Mondays" }), AdviceRelation.On, "th"]]);
    } finally {
      registerInstructionActionLocaleAdapter(original);
    }
  });

  it.each(["08:00 or 20:00", "08:00 or at 20:00", "8:00 or 20:00"])(
    "preserves the complete dilution clock choice: %s", choice => {
    const source = "Dilute 1 mL at " + choice;
    const action = parseInstructionActions(source)[0];
    expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toEqual([
      expect.objectContaining({ text: choice, relation: AdviceRelation.On })
    ]);
    expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount,
      quantity: { value: 1, unit: "mL" } }));
    expect(action.args.some(arg => arg.role === AdviceArgumentRole.Destination)).toBe(false);
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed.fhirNext);
    for (const value of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(value).stages[0].administrations[0];
      const selected = member.syntax!.instructionGraph!.actions.find(frame => frame.predicate.lemma === "dilute")!;
      expect(selected.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toHaveLength(1);
      for (const locale of ["en", "th"]) {
        const text = formatSig(value, "long", { locale, realizationMode: "normalized" });
        expect(text).toBe(locale === "en"
          ? `Dilute 1 mL at ${choice}.`
          : `เจือจาง 1 มิลลิลิตร เวลา ${choice}.`);
      }
    }
    expect(parseInstructionGraphExtension(parsed.fhir[0].extension)?.sourceText).toBe(source);
    expect(JSON.stringify(parsed.fhirNext)).toBe(before);
  });

  it("keeps both marked dilution clocks out of the destination slot", () => {
    const source = "Dilute 1 mL at 08:00 and at 20:00";
    const parsed = parsePublicSig(source);
    const action = parseInstructionActions(source)[0];
    const times = action.args.filter(arg => arg.role === AdviceArgumentRole.Time);
    expect(times.map(arg => arg.normalized)).toEqual(["08:00:00", "20:00:00"]);
    expect(times.map(arg => source.slice(arg.span!.start, arg.span!.end))).toEqual(["08:00", "20:00"]);
    expect(action.args.some(arg => arg.role === AdviceArgumentRole.Destination)).toBe(false);
    expect(action.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "mL" }
    }));
    const before = JSON.stringify(parsed.fhirNext);
    for (const value of [importCanonicalCourse(parsed.fhirNext), parsed.fhir, parsed.fhirNext]) {
      expect(formatSig(value, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Dilute 1 mL at 08:00:00 at 20:00:00.");
      expect(formatSig(value, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("เจือจาง 1 มิลลิลิตร เวลา 08:00:00 เวลา 20:00:00.");
    }
    expect(parseInstructionGraphExtension(parsed.fhir[0].extension)?.sourceText).toBe(source);
    expect(JSON.stringify(parsed.fhirNext)).toBe(before);
  });
});


describe("current graph realization families", () => {
  const frame = (lemma: string, display: string, object: string, start: number, thai: string): AdviceFrame => ({
    force: AdviceForce.Instruction, polarity: AdvicePolarity.Affirm,
    predicate: { lemma, display }, sourceText: "", span: { start, end: start + 10 },
    args: [{ role: AdviceArgumentRole.Theme, text: object, normalized: object,
      i18n: { en: object, th: thai } }]
  });
  const publicViews = (graph: CanonicalInstructionGraph) => {
    const marker = buildInstructionGraphExtension(graph)!;
    const row: FhirDosage = { extension: [marker,
      { url: "urn:clinic:instruction-note", valueString: "Keep supplied graph" }] };
    const course = toDosageDetails([row]);
    return { marker, row, course, native: importCanonicalCourse(course) };
  };

  it.each([
    { name: "weekday and site", relation: AdviceRelation.On, time: "Mondays", site: true,
      en: "Withhold the drops in the left eye on Mondays",
      th: "งดการให้ยายาหยอดในตาซ้ายทุกวันจันทร์" },
    { name: "clock", relation: AdviceRelation.On, time: "08:00",
      en: "Withhold the drops at 08:00",
      th: "งดการให้ยายาหยอด เวลา 08:00" },
    { name: "Before clock", relation: AdviceRelation.Before, time: "08:00",
      en: "Withhold the drops before 08:00",
      th: "งดการให้ยายาหยอดก่อน08:00" },
    { name: "duration", duration: true,
      en: "Withhold the drops for 2 hours",
      th: "งดการให้ยายาหยอด 2 ชั่วโมง" },
    { name: "opaque Time", relation: AdviceRelation.Before, time: "the next dressing change",
      en: "Withhold the drops before the next dressing change",
      th: "งดการให้ยายาหยอดก่อนthe next dressing change" },
    { name: "opaque On", relation: AdviceRelation.On, time: "fasting days",
      en: "Withhold the drops on fasting days",
      th: "งดการให้ยายาหยอดเมื่อfasting days" },
    { name: "selected custom Time", relation: AdviceRelation.On, time: "clinic opening",
      conceptId: "clinic-opening", i18n: { en: "clinic opening", th: "เวลาคลินิกเปิด" },
      en: "Withhold the drops at clinic opening",
      th: "งดการให้ยายาหยอดเวลาคลินิกเปิด" }
  ])("realizes object-duration Time through its selected relation: $name", fixture => {
    const args: AdviceFrame["args"] = [
      { role: AdviceArgumentRole.Object, text: "the drops", i18n: { th: "ยาหยอด" } }
    ];
    if (fixture.site) args.push({
      role: AdviceArgumentRole.Site, text: "the left eye", relation: AdviceRelation.In,
      coding: { system: "http://snomed.info/sct", code: "1290031003", display: "Structure of left eye" },
      i18n: { th: "ตาซ้าย" }
    });
    if (fixture.time) args.push({
      role: AdviceArgumentRole.Time, text: fixture.time, relation: fixture.relation,
      ...(fixture.conceptId ? { conceptId: fixture.conceptId, i18n: fixture.i18n } : {})
    });
    if (fixture.duration) args.push({
      role: AdviceArgumentRole.Duration, text: "2 hours", quantity: { value: 2, unit: "h" }
    });
    const action: AdviceFrame = {
      force: AdviceForce.Sequence, polarity: AdvicePolarity.Affirm,
      predicate: { lemma: "withhold-administration", display: "Withhold administration",
        semanticClass: "withhold-administration", realizer: "object-duration", i18n: { th: "งดการให้ยา" } },
      relation: fixture.relation, sourceText: "", span: { start: 0, end: 0 }, args
    };
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [action] };
    const before = JSON.stringify(graph), views = publicViews(graph);
    expect(realizeInstructionAction(action, "en")).toBe(fixture.en);
    expect(realizeInstructionAction(action, "th")).toBe(fixture.th);
    for (const value of [views.native, JSON.parse(JSON.stringify([views.row])),
      JSON.parse(JSON.stringify(views.course))]) {
      const inputBefore = JSON.stringify(value);
      expect(formatSig(value, "long", { locale: "en", realizationMode: "normalized" })).toBe(fixture.en + ".");
      expect(formatSig(value, "long", { locale: "th", realizationMode: "normalized" })).toBe(fixture.th + ".");
      const current = importCanonicalCourse(value);
      const saved = current.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
      expect(saved.relation).toBe(fixture.relation);
      expect(saved.args).toMatchObject(args);
      expect(projectCanonicalCourse(current).fhir[0].extension).toContainEqual({
        url: "urn:clinic:instruction-note", valueString: "Keep supplied graph"
      });
      expect(JSON.stringify(value)).toBe(inputBefore);
    }
    expect(JSON.stringify(graph)).toBe(before);
  });

  it.each([
    { display: "Withhold administration", args: false, en: "Withhold administration" },
    { display: "Skip", args: true, en: "Skip the drops" },
    { display: "Withhold administration", args: true, i18n: { en: "Omit" }, en: "Omit the drops" },
    { display: "Withhold administration", args: true, time: true, i18n: { en: "Omit" }, en: "Omit the drops on Mondays" }
  ])("preserves bare and selected Withhold labels ($en)", fixture => {
    const action: AdviceFrame = { force: AdviceForce.Sequence, polarity: AdvicePolarity.Affirm,
      predicate: { lemma: "withhold-administration", display: fixture.display,
        semanticClass: "withhold-administration", realizer: "object-duration", i18n: fixture.i18n },
      sourceText: "", span: { start: 0, end: 0 },
      args: [
        ...(fixture.args ? [{ role: AdviceArgumentRole.Object, text: "the drops" }] : []),
        ...(fixture.time ? [{ role: AdviceArgumentRole.Time, text: "Mondays", normalized: "mon", relation: AdviceRelation.On }] : [])
      ] };
    expect(realizeInstructionAction(action, "en")).toBe(fixture.en);
  });

  it("preserves a configured direct-time callback for a recurring withholding action", () => {
    const original = getInstructionActionLocaleAdapter("en"), calls: unknown[][] = [];
    const action: AdviceFrame = { force: AdviceForce.Sequence, polarity: AdvicePolarity.Affirm,
      predicate: { lemma: "withhold-administration", display: "Withhold administration",
        semanticClass: "withhold-administration", realizer: "object-duration" },
      sourceText: "", span: { start: 0, end: 0 }, args: [
        { role: AdviceArgumentRole.Object, text: "the drops" },
        { role: AdviceArgumentRole.Time, text: "Mondays", relation: AdviceRelation.On }
      ] };
    registerInstructionActionLocaleAdapter({ ...original, directTime: (...args: [string]) => {
      calls.push(args); return "CUSTOM-WEEKDAY";
    } });
    try {
      expect(realizeInstructionAction(action, "en")).toBe("Withhold the drops CUSTOM-WEEKDAY");
      expect(calls).toEqual([["Mondays", expect.objectContaining({ role: AdviceArgumentRole.Time, text: "Mondays" }), AdviceRelation.On, "en"]]);
    } finally { registerInstructionActionLocaleAdapter(original); }
  });

  it.each(["matching", "different", "other indexed action"] as const)(
    "decides typed inline condition ownership before a registered argument joiner: %s", ownership => {
    const action: AdviceFrame = { force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, relation: AdviceRelation.If,
      sourceText: "", span: { start: 0, end: 0 }, args: [
        { role: AdviceArgumentRole.Object, text: "or operate machinery", normalized: "or operate machinery" },
        { role: AdviceArgumentRole.Free, text: "affected", normalized: "affected" }
      ] };
    const other: AdviceFrame = { ...action, predicate: { lemma: "chew", semanticClass: "administration" },
      args: [{ role: AdviceArgumentRole.Object, text: "the tablet", normalized: "the tablet" }, action.args[1]] };
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en",
      actions: ownership === "other indexed action" ? [action, other] : [action], relations: [{
        kind: AdviceRelation.If, toActionIndex: ownership === "other indexed action" ? 1 : 0,
        text: ownership === "different" ? "if dizzy" : "if affected"
      }] };
    const views = publicViews(graph), before = JSON.stringify(graph), calls: string[][] = [];
    const original = getAdviceLocaleAdapter("en");
    registerAdviceLocaleAdapter({ ...original, joinArguments(texts) {
      calls.push([...texts]); return "SELECTED " + original.joinArguments(texts);
    } });
    try {
      for (const input of [views.native, JSON.parse(JSON.stringify([views.row])),
        JSON.parse(JSON.stringify(views.course))]) {
        const inputBefore = JSON.stringify(input); calls.length = 0;
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        if (ownership === "matching") {
          expect(text).toBe("Do not drive or operate machinery if affected.");
          expect(calls).toEqual([]);
        } else {
          expect(text).toContain("Do not drive or operate machinery if SELECTED affected");
          expect(calls).toEqual([["affected"]]);
          if (ownership === "different") expect(text).toContain("if dizzy");
          else expect(text).toContain("Do not chew the tablet if affected");
        }
        const saved = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(saved.actions).toHaveLength(graph.actions.length);
        expect(saved.relations).toMatchObject(graph.relations!);
        for (const [index, frame] of graph.actions.entries()) expect(saved.actions[index]).toMatchObject({
          predicate: frame.predicate, relation: AdviceRelation.If, polarity: AdvicePolarity.Negate, args: frame.args
        });
        expect(JSON.stringify(input)).toBe(inputBefore);
      }
    } finally { registerAdviceLocaleAdapter(original); }
    expect(JSON.stringify(graph)).toBe(before);
  });

  it.each([
    { name: "inline affected", condition: "affected", inline: true, external: false, object: true },
    { name: "inline plus edge", condition: "affected", inline: true, external: true, object: true },
    { name: "edge only", condition: "affected", inline: false, external: true, object: true },
    { name: "bare drive", condition: undefined, inline: false, external: false, object: false },
    { name: "inline dizzy", condition: "dizzy", inline: true, external: false, object: true }
  ])("retains the selected conditional prohibition ($name)", fixture => {
    // The current standard machinery warning carries its condition as If + Free.
    const action: AdviceFrame = {
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" },
      ...(fixture.inline ? { relation: AdviceRelation.If } : {}),
      sourceText: "", span: { start: 0, end: 0 },
      args: [
        ...(fixture.object ? [{ role: AdviceArgumentRole.Object,
          text: "or operate machinery", normalized: "or operate machinery" }] : []),
        ...(fixture.inline ? [{ role: AdviceArgumentRole.Free,
          text: fixture.condition!, normalized: fixture.condition! }] : [])
      ]
    };
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [action],
      ...(fixture.external ? { relations: [{ kind: AdviceRelation.If,
        toActionIndex: 0, text: "if " + fixture.condition }] } : {}) };
    const before = JSON.stringify(graph), views = publicViews(graph);
    for (const locale of ["en", "th"] as const) {
      const check = (text: string): void => {
        expect(text).toContain(locale === "en" ? "Do not drive" : "ห้ามขับรถ");
        expect(text.split("or operate machinery")).toHaveLength(fixture.object ? 2 : 1);
        if (fixture.condition) {
          const condition = locale === "th" && fixture.condition === "dizzy" ? "เวียนศีรษะ" : "if " + fixture.condition;
          expect(text.split(condition)).toHaveLength(2);
        } else expect(text).not.toMatch(/affected|dizzy|เวียนศีรษะ/u);
      };
      check(realizeInstructionAction(action, locale, graph));
      for (const value of [views.native, JSON.parse(JSON.stringify([views.row])),
        JSON.parse(JSON.stringify(views.course))]) {
        const inputBefore = JSON.stringify(value);
        check(formatSig(value, "long", { locale, realizationMode: "normalized" }));
        const current = importCanonicalCourse(value);
        const saved = current.stages[0].administrations[0].syntax!.instructionGraph!;
        expect(saved.actions[0]).toMatchObject({ polarity: AdvicePolarity.Negate, args: action.args });
        expect(saved.actions[0].relation).toBe(fixture.inline ? AdviceRelation.If : undefined);
        if (fixture.external) expect(saved.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: 0, text: "if " + fixture.condition
        }));
        expect(projectCanonicalCourse(current).fhir[0].extension).toContainEqual({
          url: "urn:clinic:instruction-note", valueString: "Keep supplied graph"
        });
        expect(JSON.stringify(value)).toBe(inputBefore);
      }
    }
    expect(JSON.stringify(graph)).toBe(before);
  });

  it.each([
    [AdviceRelation.On, false, "Do not drive at 08:00", "ห้ามขับรถ เวลา 08:00"],
    [AdviceRelation.Before, false, "Do not drive before 08:00", "ห้ามขับรถก่อน08:00"],
    [AdviceRelation.Before, true, "Do not drive before 08:00 before taking the first dose",
      "ห้ามขับรถก่อน08:00ก่อนรับประทานยาครั้งแรก"]
  ] as const)("retains the selected clock relation on a negated action (%s, activity=%s)",
    (relation, hasActivity, enBody, thBody) => {
    const action: AdviceFrame = {
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drive", display: "Drive", semanticClass: "activity", i18n: { th: "ขับรถ" } },
      relation, sourceText: "", span: { start: 0, end: 0 },
      args: [
        { role: AdviceArgumentRole.Time, text: "08:00", relation },
        ...(hasActivity ? [{ role: AdviceArgumentRole.Activity, text: "taking the first dose",
          i18n: { th: "รับประทานยาครั้งแรก" } }] : [])
      ]
    };
    const graph = { sourceText: "", sourceLocale: "en", actions: [action] };
    const before = JSON.stringify(graph), views = publicViews(graph);
    expect(realizeInstructionAction(action, "en")).toBe(enBody);
    expect(realizeInstructionAction(action, "th")).toBe(thBody);
    for (const value of [views.native, JSON.parse(JSON.stringify([views.row])),
      JSON.parse(JSON.stringify(views.course))]) {
      const inputBefore = JSON.stringify(value);
      for (const [locale, body] of [["en", enBody], ["th", thBody]]) {
        const text = formatSig(value, "long", { locale, realizationMode: "normalized" });
        expect(text).toBe(body + ".");
        expect(text.split("08:00")).toHaveLength(2);
      }
      const saved = importCanonicalCourse(value).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
      expect(saved.relation).toBe(relation);
      expect(saved.args).toMatchObject(action.args);
      expect(JSON.stringify(value)).toBe(inputBefore);
    }
    expect(JSON.stringify(graph)).toBe(before);
  });

  it.each([
    [AdviceRelation.With, "with", "ด้วย"],
    [AdviceRelation.Without, "without", "โดยไม่ใช้"]
  ] as const)("retains the material relation when negating Cover: %s", (relation, enLead, thLead) => {
    const action: AdviceFrame = {
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, relation,
      predicate: { lemma: "cover", display: "Cover", semanticClass: "protect",
        realizer: "object-amount-material", i18n: { th: "ปิดคลุม" } },
      sourceText: "", span: { start: 0, end: 0 }, args: [
        { role: AdviceArgumentRole.Object, text: "the wound", i18n: { th: "แผล" } },
        { role: AdviceArgumentRole.Material, text: "an occlusive dressing",
          conceptId: "occlusive_dressing", relation, i18n: { th: "วัสดุปิดแผลชนิดปิดสนิท" } }
      ]
    };
    const graph = { sourceText: "", sourceLocale: "en", actions: [action] };
    const before = JSON.stringify(graph), views = publicViews(graph);
    for (const value of [views.native, JSON.parse(JSON.stringify([views.row])),
      JSON.parse(JSON.stringify(views.course))]) {
      const inputBefore = JSON.stringify(value);
      expect(formatSig(value, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(`Do not cover the wound ${enLead} an occlusive dressing.`);
      expect(formatSig(value, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(`ห้ามปิดคลุมแผล${thLead}วัสดุปิดแผลชนิดปิดสนิท.`);
      const saved = importCanonicalCourse(value).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
      expect(saved.polarity).toBe(AdvicePolarity.Negate);
      expect(saved.args[1]).toMatchObject(action.args[1]);
      expect(JSON.stringify(value)).toBe(inputBefore);
    }
    expect(JSON.stringify(graph)).toBe(before);
  });

  it.each([false, true])("retains a graph condition when its Free argument was not rendered (source=%s)", replay => {
    const source = replay ? "Do not drive if affected" : "";
    const action: AdviceFrame = {
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, relation: AdviceRelation.If,
      predicate: { lemma: "drive", display: "Drive", semanticClass: "activity", i18n: { th: "ขับรถ" } },
      sourceText: source, span: { start: 0, end: source.length },
      args: [{ role: AdviceArgumentRole.Free, text: "affected" }]
    };
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [action],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if affected" }] };
    const before = JSON.stringify(graph), views = publicViews(graph);
    for (const value of [views.native, JSON.parse(JSON.stringify([views.row])),
      JSON.parse(JSON.stringify(views.course))]) {
      const inputBefore = JSON.stringify(value);
      expect(formatSig(value, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not drive if affected.");
      expect(formatSig(value, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามขับรถ if affected.");
      const saved = importCanonicalCourse(value).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(saved.relations).toMatchObject(graph.relations!);
      expect(saved.actions[0].args).toHaveLength(1);
      expect(saved.actions[0].args[0]).toMatchObject(action.args[0]);
      expect(saved.sourceText).toBe(source);
      expect(JSON.stringify(value)).toBe(inputBefore);
    }
    expect(toFhirR5Dosages(views.course)[0].extension).toContainEqual({
      url: "urn:clinic:instruction-note", valueString: "Keep supplied graph"
    });
    expect(JSON.stringify(graph)).toBe(before);
  });

  it("keeps an unqualified graph warning distinct from a conditional warning", () => {
    const action: AdviceFrame = {
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drive", display: "Drive", semanticClass: "activity", i18n: { th: "ขับรถ" } },
      sourceText: "", span: { start: 0, end: 0 }, args: []
    };
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [action] };
    const before = JSON.stringify(graph), views = publicViews(graph);
    for (const value of [views.native, JSON.parse(JSON.stringify([views.row])),
      JSON.parse(JSON.stringify(views.course))]) {
      const inputBefore = JSON.stringify(value);
      expect(formatSig(value, "long", { locale: "en", realizationMode: "normalized" })).toBe("Do not drive.");
      expect(formatSig(value, "long", { locale: "th", realizationMode: "normalized" })).toBe("ห้ามขับรถ.");
      expect(importCanonicalCourse(value).stages[0].administrations[0].syntax!.instructionGraph!.relations ?? []).toEqual([]);
      expect(JSON.stringify(value)).toBe(inputBefore);
    }
    expect(JSON.stringify(graph)).toBe(before);
  });

  it("keeps every selected rinse accompaniment and its own relation", () => {
    const saline = { role: AdviceArgumentRole.Substance, relation: AdviceRelation.With,
      text: "saline", normalized: "saline", i18n: { en: "saline", th: "น้ำเกลือ" } };
    const soap = { role: AdviceArgumentRole.Substance, relation: AdviceRelation.Without,
      text: "soap", normalized: "soap", i18n: { en: "soap", th: "สบู่" } };
    const rinse: AdviceFrame = { ...parseInstructionActions("Rinse the wound")[0], sourceText: "", args: [
      { role: AdviceArgumentRole.Site, text: "the wound", normalized: "wound", i18n: { en: "the wound", th: "แผล" } }, saline
    ] };
    expect(realizeInstructionAction(rinse, "en")).toBe("Rinse the wound with saline");
    expect(realizeInstructionAction(rinse, "th")).toBe("ล้างแผลด้วยน้ำเกลือ");
    for (const companions of [[saline, soap], [soap, saline]]) {
      const selected = { ...rinse, args: [rinse.args[0], ...companions] };
      const graph = { sourceText: "", sourceLocale: "en", actions: [selected] };
      const before = JSON.stringify(graph), views = publicViews(graph);
      for (const value of [views.native, JSON.parse(JSON.stringify([views.row])), JSON.parse(JSON.stringify(views.course))]) {
        const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("with saline");
        expect(en).toContain("without soap");
        expect(th).toContain("ด้วยน้ำเกลือ");
        expect(th).toContain("โดยไม่ใช้สบู่");
        const current = importCanonicalCourse(value).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
        expect(current.args.filter(arg => arg.role === AdviceArgumentRole.Substance)).toMatchObject(companions);
      }
      expect(JSON.stringify(graph)).toBe(before);
    }
  });

  it("honors temporal edges when supplied actions have tied source starts", () => {
    for (const relation of [AdviceRelation.Before, AdviceRelation.After]) {
      const apply = { ...frame("apply", "Apply", "the new patch", 0, "แผ่นยาใหม่"), span: { start: 0, end: 0 } };
      const remove = { ...frame("remove", "Remove", "the old patch", 0, "แผ่นยาเก่า"), span: { start: 0, end: 0 } };
      const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [apply, remove],
        relations: [{ kind: relation, fromActionIndex: relation === AdviceRelation.Before ? 1 : 0,
          toActionIndex: relation === AdviceRelation.Before ? 0 : 1 }] };
      const before = JSON.stringify(graph), views = publicViews(graph);
      for (const value of [views.native, JSON.parse(JSON.stringify([views.row])), JSON.parse(JSON.stringify(views.course))]) {
        const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("remove the old patch");
        expect(en).toContain("apply the new patch");
        expect(en.indexOf("remove the old patch")).toBeLessThan(en.indexOf("apply the new patch"));
        expect(th).toContain("แผ่นยาเก่า");
        expect(th).toContain("แผ่นยาใหม่");
        expect(th.indexOf("แผ่นยาเก่า")).toBeLessThan(th.indexOf("แผ่นยาใหม่"));
        const current = importCanonicalCourse(value).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(current.relations).toMatchObject(graph.relations!);
        expect(current.actions.map(action => action.span)).toEqual([apply.span, remove.span]);
      }
      expect(JSON.stringify(graph)).toBe(before);
    }
  });

  it("orders removal before application and keeps its condition attached to application", () => {
    const apply = frame("apply", "Apply", "the new patch", 24, "แผ่นยาใหม่");
    const remove = frame("remove", "Remove", "the old patch", 60, "แผ่นยาเก่า");
    const graph: CanonicalInstructionGraph = { sourceText: "If skin is clean, apply the new patch after removing the old patch",
      sourceLocale: "en", actions: [apply, remove], relations: [
        { kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 },
        { kind: AdviceRelation.If, toActionIndex: 0, text: "If skin is clean", span: { start: 0, end: 16 } }
      ] };
    const before = JSON.stringify(graph), views = publicViews(graph);
    const reopened = parseInstructionGraphExtension(toFhirR5Dosages(views.course)[0].extension)!;
    expect(reopened.relations).toMatchObject(graph.relations!);
    for (const value of [graph, reopened]) {
      const text = realizeInstructionGraph(value, "en")!;
      expect(text).toContain("Remove the old patch");
      expect(text.toLowerCase()).toContain("apply the new patch");
      expect(text.indexOf("Remove the old patch")).toBeLessThan(text.indexOf("skin is clean"));
      expect(text.indexOf("skin is clean")).toBeLessThan(text.toLowerCase().indexOf("apply the new patch"));
      expect(text.match(/skin is clean/gu)).toHaveLength(1);
    }
    for (const value of [views.row, views.course, views.native]) {
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("remove the old patch");
      expect(en.toLowerCase()).toContain("apply the new patch");
      expect(th).toContain("แผ่นยาเก่า");
      expect(th).toContain("แผ่นยาใหม่");
      expect(en.toLowerCase().indexOf("remove the old patch")).toBeLessThan(en.toLowerCase().indexOf("apply the new patch"));
      expect(th.indexOf("แผ่นยาเก่า")).toBeLessThan(th.indexOf("แผ่นยาใหม่"));
    }
    expect(toFhirR5Dosages(views.course)[0].extension).toContainEqual({
      url: "urn:clinic:instruction-note", valueString: "Keep supplied graph"
    });
    expect(JSON.stringify(graph)).toBe(before);
  });

  it("orders related preparations before the primary while keeping unrelated actions in source order", () => {
    const clean = frame("clean", "Clean", "the skin", 0, "ผิวหนัง");
    const remove = frame("remove", "Remove", "the old patch", 25, "แผ่นยาเก่า");
    const apply = frame("apply", "Apply", "the new patch", 50, "แผ่นยาใหม่");
    const graph: CanonicalInstructionGraph = { sourceText: "Clean the skin after removing the old patch, then apply the new patch",
      sourceLocale: "en", actions: [clean, remove, apply], primaryAdministrationSpan: apply.span,
      relations: [
        { kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 },
        { kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 2 },
        { kind: AdviceRelation.Before, fromActionIndex: 1, toActionIndex: 2 }
      ] };
    const before = JSON.stringify(graph);
    for (const locale of ["en", "th"]) {
      const pre = realizeInstructionGraph(graph, locale, { position: "pre" })!;
      expect(pre.indexOf(locale === "en" ? "Remove" : "แผ่นยาเก่า"))
        .toBeLessThan(pre.indexOf(locale === "en" ? "clean" : "ผิวหนัง"));
      expect(pre).not.toContain(locale === "en" ? "new patch" : "แผ่นยาใหม่");
    }
    const views = publicViews(graph);
    for (const value of [views.row, views.course]) {
      const text = formatSig(value, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text.indexOf("remove the old patch")).toBeLessThan(text.indexOf("clean the skin"));
      expect(text.indexOf("clean the skin")).toBeLessThan(text.indexOf("apply the new patch"));
    }
    const laterClean = frame("clean", "Clean", "the hands", 0, "มือ");
    const middleApply = frame("apply", "Apply", "the new patch", 25, "แผ่นยาใหม่");
    const earlierRemove = frame("remove", "Remove", "the old patch", 50, "แผ่นยาเก่า");
    const throughPrimary: CanonicalInstructionGraph = {
      sourceText: "Clean the hands after applying the new patch after removing the old patch",
      sourceLocale: "en", actions: [laterClean, middleApply, earlierRemove],
      primaryAdministrationSpan: middleApply.span,
      relations: [
        { kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 },
        { kind: AdviceRelation.After, fromActionIndex: 1, toActionIndex: 2 }
      ]
    };
    expect(realizeInstructionGraph(throughPrimary, "en", { omitRenderedAction: middleApply }))
      .toBe("Remove the old patch; clean the hands");
    const unrelated = { sourceText: "Clean the skin; remove the old patch", sourceLocale: "en", actions: [clean, remove] };
    expect(realizeInstructionGraph(unrelated, "en")).toBe("Clean the skin; remove the old patch");
    const alreadyOrdered: CanonicalInstructionGraph = { sourceText: "Remove the old patch, then clean the skin",
      sourceLocale: "en", actions: [frame("remove", "Remove", "the old patch", 0, "แผ่นยาเก่า"),
        frame("clean", "Clean", "the skin", 30, "ผิวหนัง")],
      relations: [{ kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 1 }] };
    expect(realizeInstructionGraph(alreadyOrdered, "en")).toBe("Remove the old patch; clean the skin");
    expect(JSON.stringify(graph)).toBe(before);
  });

  it("uses recognized dissolve valence independently of display casing", () => {
    const action: AdviceFrame = { force: AdviceForce.Instruction, polarity: AdvicePolarity.Affirm,
      predicate: { lemma: "dissolve", display: "dissolve" }, sourceText: "", span: { start: 0, end: 40 }, args: [
        { role: AdviceArgumentRole.Amount, text: "2 tablets", quantity: { value: 2, unit: "tab" } },
        { role: AdviceArgumentRole.Material, text: "100 mL water", normalized: "water",
          i18n: { en: "water", th: "น้ำ" }, relation: AdviceRelation.In, quantity: { value: 100, unit: "mL" } }
      ] };
    const graph = { sourceText: "", sourceLocale: "en", actions: [action] };
    const before = JSON.stringify(graph), views = publicViews(graph);
    expect(action.predicate.realizer).toBeUndefined();
    expect(action.args[0].quantity).toEqual({ value: 2, unit: "tab" });
    expect(action.args[1]).toMatchObject({ relation: AdviceRelation.In, quantity: { value: 100, unit: "mL" } });
    for (const value of [views.row, views.course, views.native]) {
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/dissolve 2 tablets in 100 mL water/iu);
      expect(th).toContain("ละลาย2 เม็ดในน้ำ 100 มิลลิลิตร");
    }
    const configured: AdviceFrame = { ...action, predicate: { lemma: "dissolve", display: "Clinic preparation",
      realizer: "amount-duration", i18n: { th: "เตรียมยา" } }, args: [action.args[0],
      { role: AdviceArgumentRole.Duration, text: "1 minute", normalized: "min", quantity: { value: 1, unit: "min" } }] };
    expect(realizeInstructionAction(configured, "en")).toBe("Clinic preparation 2 tablets for 1 minute");
    expect(JSON.stringify(graph)).toBe(before);
  });

  it.each([AdviceRelation.With, AdviceRelation.Without])("retains the Chew dose and its independently measured %s vehicle", relation => {
    const action: AdviceFrame = { force: AdviceForce.Instruction, polarity: AdvicePolarity.Affirm,
      predicate: { lemma: "chew", display: "Chew" }, sourceText: "", span: { start: 0, end: 40 }, args: [
        { role: AdviceArgumentRole.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" } },
        { role: AdviceArgumentRole.Substance, text: "100 mL water", normalized: "water",
          i18n: { en: "water", th: "น้ำ" }, relation, quantity: { value: 100, unit: "mL" } }
      ] };
    const graph = { sourceText: "", sourceLocale: "en", actions: [action] };
    const before = JSON.stringify(graph), views = publicViews(graph);
    for (const value of [views.row, views.course, views.native]) {
      const en = formatSig(value, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(value, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(`Chew 1 tablet ${relation === AdviceRelation.With ? "with" : "without"} 100 mL water`);
      expect(en.match(/1 tablet/gu)).toHaveLength(1);
      expect(en.match(/100 mL/gu)).toHaveLength(1);
      expect(th).toContain("1 เม็ด"); expect(th).toContain("100 มิลลิลิตร"); expect(th).toContain("น้ำ");
      expect(th).toContain(relation === AdviceRelation.With ? "ด้วย" : "โดยไม่ใช้");
    }
    expect(realizeInstructionAction({ ...action, args: [action.args[0]] }, "en")).toBe("Chew 1 tablet");
    expect(realizeInstructionAction({ ...action, polarity: AdvicePolarity.Negate }, "en"))
      .toContain(`Do not chew 1 tablet ${relation === AdviceRelation.With ? "with" : "without"} 100 mL water`);
    expect(JSON.stringify(graph)).toBe(before);
  });

  it("recognizes an eat alias without merging distinct warning arguments or source spans", () => {
    const action: AdviceFrame = { force: AdviceForce.Instruction, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "eat-food", display: "Eat food" }, sourceText: "Do not eat food", span: { start: 0, end: 15 },
      args: [{ role: AdviceArgumentRole.Object, text: "food", normalized: "food", conceptId: "food" }] };
    const graph = { sourceText: action.sourceText, actions: [action] };
    // A thin registered alias can receive the selected canonical action's
    // wording; explicit conflicting labels are covered independently above.
    const warning: AdviceFrame = { ...action, predicate: { lemma: "eat" } };
    const render = (frame: AdviceFrame, text = "Do not eat food") => formatCanonicalClause({
      kind: "administration", rawText: graph.sourceText,
      raw: { start: 0, end: graph.sourceText.length, text: graph.sourceText },
      leftovers: [], evidence: [], confidence: 1, instructionGraph: graph,
      additionalInstructions: [{ text, frames: [frame], evidence: [{ rule: "selected-advice",
        lexicalCategory: "instruction", spans: [{ ...frame.span, text: frame.sourceText }] }] }]
    }, "long", { locale: "en" }, { realizationMode: "normalized" });
    expect(render(warning)).toBe("Do not eat food.");
    expect(render({ ...warning, span: { start: 20, end: 35 } }).match(/Do not eat food/gu)).toHaveLength(2);
    const distinct = render({ ...warning,
      args: [{ role: AdviceArgumentRole.Object, text: "grapefruit", normalized: "grapefruit", conceptId: "grapefruit" }] }, "Do not eat grapefruit");
    expect(distinct).toContain("Do not eat food.");
    expect(distinct).toContain("Do not eat grapefruit.");
  });
});

describe("negative material accompaniment realization", () => {
  it("keeps the dressing as a material when negating the complete cover body", () => {
    const source = "Apply a thin layer to affected area twice daily; do not cover with an occlusive dressing.";
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    const frame = clause.instructionGraph!.actions.find(action => action.predicate.lemma === "cover")!;
    expect(frame.polarity).toBe(AdvicePolarity.Negate);
    expect(frame.relation).toBe(AdviceRelation.With);
    expect(frame.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Material, conceptId: "occlusive_dressing" }));
    expect(realizeInstructionAction(frame, "en")).toBe("Do not cover with an occlusive dressing");
    expect(realizeInstructionAction(frame, "th")).toBe("ห้ามปิดคลุมด้วยแผ่นปิดแบบทึบ");
    const before = structuredClone({ fhir: parsed.fhir, r6: parsed.fhirNext, graph: clause.instructionGraph });
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain("ห้ามปิดคลุมด้วยแผ่นปิดแบบทึบ");
      expect(thai).toContain("บางๆ");
      expect(thai).toContain("วันละ 2 ครั้ง");
    }
    expect(clause.instructionGraph!.sourceText).toBe(source);
    expect({ fhir: parsed.fhir, r6: parsed.fhirNext, graph: clause.instructionGraph }).toEqual(before);
  });
});

describe("selected primary and procedural complement ownership", () => {
  it("keeps an inferred primary's indexed guard distinct from independent advice", () => {
    const action = parseInstructionActions("Swallow 1 tablet whole")[0];
    const call = { ...parseInstructionActions("Call the clinic")[0], span: { start: 50, end: 65 } };
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [action, call], relations: [
      { kind: AdviceRelation.If, toActionIndex: 0, text: "if able to swallow" },
      { kind: AdviceRelation.If, toActionIndex: 1, text: "if dizzy" }
    ] };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], extension: [buildInstructionGraphExtension(graph)!] };
    const before = structuredClone(row);
    for (const input of [row, toDosageDetails([row])]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("Swallow 1 tablet whole if able to swallow.");
      expect(en).toMatch(/Call the clinic if dizzy/iu);
      expect(en.match(/able to swallow/gu)).toHaveLength(1);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toMatch(/กลืน.*1 เม็ด.*able to swallow.*Call the clinic/u);
      expect(th).toContain("เวียนศีรษะ");
    }
    expect(row).toEqual(before);
  });

  it("keeps an explicitly attached rinse instrument outside the direct-object slot", () => {
    const frame: AdviceFrame = { ...parseInstructionActions("Rinse the wound")[0], sourceText: "", relation: AdviceRelation.With, args: [
      { role: AdviceArgumentRole.Site, text: "wound", normalized: "wound", i18n: { en: "the wound", th: "แผล" } },
      { role: AdviceArgumentRole.Object, text: "syringe", normalized: "syringe", relation: AdviceRelation.With,
        i18n: { en: "a syringe", th: "กระบอกฉีดยา" } }
    ] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
    for (const input of [row, toDosageDetails([row])]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Rinse the wound with a syringe.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("ล้างแผลด้วยกระบอกฉีดยา.");
    }
    expect(parseInstructionGraphExtension(row.extension)!.actions[0].args[1]).toMatchObject({ role: AdviceArgumentRole.Object, relation: AdviceRelation.With });
  });

  it("retains both a clock limit and a dressing-change activity under a rinse prohibition", () => {
    const frame: AdviceFrame = { ...parseInstructionActions("Rinse the wound")[0], sourceText: "", force: AdviceForce.Warning,
      polarity: AdvicePolarity.Negate, relation: AdviceRelation.Before, args: [
        { role: AdviceArgumentRole.Site, text: "wound", normalized: "wound", i18n: { en: "the wound", th: "แผล" } },
        { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00", relation: AdviceRelation.Before },
        { role: AdviceArgumentRole.Activity, text: "changing the dressing", normalized: "changing the dressing", i18n: { th: "เปลี่ยนผ้าปิดแผล" } }
      ] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
    const before = structuredClone(row);
    for (const input of [row, toDosageDetails([row])]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("Do not rinse the wound");
      expect(en).toContain("before 08:00"); expect(en).toContain("before changing the dressing");
      expect(en.match(/08:00/gu)).toHaveLength(1);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ห้ามล้างแผล"); expect(th).toContain("ก่อน08:00"); expect(th).toContain("ก่อนเปลี่ยนผ้าปิดแผล");
    }
    expect(row).toEqual(before);
  });
});


it("retains the typed bilateral Site count and its current argument annotations", () => {
  const source = "Do not instill 1 drop in both eyes";
  const frame = parseInstructionActions(source)[0];
  const site = frame.args.find(argument => argument.role === AdviceArgumentRole.Site)!;
  expect(site.administrationTargetCount).toBe(2);
  const countAnnotation: FhirExtension = { url: "administrationTargetCount", id: "paired-site-count", valueInteger: 2,
    _valueInteger: { extension: [{ url: "urn:test:count-note", valueString: "paired anatomy" }] } };
  const unknown: FhirExtension = { url: "urn:test:site-note", valueString: "retain current site annotation" };
  site.sourceExtensions = [countAnnotation, unknown];
  const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [frame] };
  const before = structuredClone(graph), wire = buildInstructionGraphExtension(graph)!;
  const restored = parseInstructionGraphExtension([wire])!;
  const reopened = restored.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Site)!;
  expect(reopened.administrationTargetCount).toBe(2);
  expect(reopened.coding?.code).toBe("40638003");
  expect(reopened.sourceExtensions).toContainEqual(countAnnotation);
  expect(reopened.sourceExtensions).toContainEqual(unknown);
  expect(buildInstructionGraphExtension(restored)).toEqual(wire);
  expect(graph).toEqual(before);
});


describe("advice predicate terminology ownership", () => {
  it("resolves every registered semantic advice verb through the canonical action vocabulary", () => {
    const lemmas = new Set(adviceTerminology.lexemes.filter(lexeme => lexeme.partOfSpeech === "verb").map(lexeme => lexeme.lemma));
    expect(lemmas.size).toBeGreaterThan(0);
    for (const lemma of lemmas) expect(resolveMedicationInstructionAction(lemma), lemma).toBeDefined();
    for (const [surface, code, semanticClass] of [
      ["drive", "drive", "activity"], ["driving", "drive", "activity"],
      ["cause", "cause", "effect"], ["causes", "cause", "effect"]
    ]) {
      const action = resolveMedicationInstructionAction(surface)!;
      expect(action).toMatchObject({ code, semanticClass, adviceClauseHead: true });
      expect(action.procedural).not.toBe(true);
      expect(action.administrationMethod).toBeUndefined();
      expect(action.definesDose).not.toBe(true);
      if (code === "cause") expect(action.defaultForce).toBe(AdviceForce.Warning);
    }
  });
});


describe("conditional driving qualifier evidence", () => {
  const SNOMED_SYSTEM = "http://snomed.info/sct";
  it.each([
    "May cause drowsiness, do not drive",
    "May cause drowsiness, do not drive, avoid alcohol",
    "May cause drowsiness, do not drive if tired"
  ])("preserves the selected warning without inventing if-affected coding: %s", source => {
    const instructions = parseAdditionalInstructions(source, { start: 0, end: source.length });
    const frames = instructions.flatMap(instruction => instruction.frames);
    const before = JSON.stringify(instructions);
    const drive = frames.find(frame => frame.predicate.lemma === "drive");
    expect(drive?.polarity).toBe(AdvicePolarity.Negate);
    expect(drive?.sourceText).toContain("do not drive");
    if (source.endsWith("if tired")) {
      expect(instructions.some(instruction => instruction.text?.includes("if tired"))).toBe(true);
      expect(frames.some(frame => frame.sourceText.includes("if tired"))).toBe(true);
    } else expect(drive?.relation).toBeUndefined();
    const codings = [...instructions.map(instruction => instruction.coding?.code),
      ...matchComposedAdviceCodings(frames).map(definition => definition.coding?.code)];
    expect(codings).not.toContain("418954008");
    expect(codings).not.toContain("418914006");
    const parsed = parsePublicSig("Take 1 tablet daily. " + source);
    const exported = parsed.fhir.flatMap(row => row.additionalInstruction ?? []);
    expect(exported.flatMap(instruction => instruction.coding?.map(coding => coding.code) ?? []))
      .toContain("418639000");
    expect(exported.some(instruction => /do not drive/iu.test(instruction.text ?? ""))).toBe(true);
    expect(JSON.stringify(instructions)).toBe(before);
  });

  it("retains an exactly stated affected condition and the explicit-code template", () => {
    const source = "May cause drowsiness; do not drive if affected";
    const instructions = parseAdditionalInstructions(source, { start: 0, end: source.length });
    const frames = instructions.flatMap(instruction => instruction.frames);
    expect(frames.find(frame => frame.predicate.lemma === "cause")?.modality).toBe(AdviceModality.May);
    expect(frames.find(frame => frame.predicate.lemma === "drive")).toMatchObject({
      polarity: AdvicePolarity.Negate, relation: AdviceRelation.If,
      args: [expect.objectContaining({ text: "affected" })]
    });
    const codings = [...instructions.map(instruction => instruction.coding?.code),
      ...matchComposedAdviceCodings(frames).map(definition => definition.coding?.code)];
    expect(codings).not.toContain("418954008");
    const explicit = buildAdditionalInstructionFramesFromCoding(SNOMED_SYSTEM, "418954008");
    expect(explicit).toContainEqual(expect.objectContaining({ predicate: expect.objectContaining({ lemma: "drive" }),
      polarity: AdvicePolarity.Negate, relation: AdviceRelation.If,
      args: [
        expect.objectContaining({ role: AdviceArgumentRole.Object, text: "or operate machinery" }),
        expect.objectContaining({ role: AdviceArgumentRole.Free, text: "affected" }),
      ] }));
    expect(matchComposedAdviceCodings(explicit!).map(definition => definition.coding?.code))
      .toContain("418954008");
  });
});


describe("annotated current graph relation coding", () => {
  it.each([false, true])("preserves one annotated action and argument relation per rebuild (recognized=%s)", recognized => {
    const coding = recognized
      ? { system: "http://snomed.info/sct", code: "421463005", display: "With", _code: { id: "known-relation-code" } }
      : { system: "urn:clinic:relation", code: "clinic-adjunct", display: "Clinic adjunct", _code: { id: "clinic-relation-code" } };
    const relation = { url: "relationCoding", id: "relation-field", valueCoding: coding,
      extension: [{ url: "urn:clinic:relation-note", valueString: "retain relation metadata" }] };
    const source: FhirExtension = { url: "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph", extension: [
      { url: "action", extension: [
        { url: "predicateLemma", valueString: "rinse" }, { url: "semanticClass", valueString: "rinse" },
        { url: "force", valueCode: "sequence" }, { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 11 },
        { url: "sourceText", valueString: "rinse wound" }, relation, { url: "argument", extension: [
          { url: "role", valueCode: "object" }, { url: "text", valueString: "wound" }, relation
        ] }
      ] }
    ] };
    const before = JSON.stringify(source);
    let current = source;
    for (let iteration = 0; iteration < 3; iteration++) {
      const graph = parseInstructionGraphExtension([current])!;
      expect(graph.actions[0].relation).toBe(recognized ? AdviceRelation.With : undefined);
      expect(graph.actions[0].args[0].relation).toBe(recognized ? AdviceRelation.With : undefined);
      current = buildInstructionGraphExtension(graph)!;
      const action = current.extension!.find(child => child.url === "action")!;
      const argument = action.extension!.find(child => child.url === "argument")!;
      for (const owner of [action, argument]) {
        expect(owner.extension!.filter(child => child.url === "relationCoding")).toEqual([relation]);
        expect(owner.extension!.filter(child => child.url === "sourceRelationCoding")).toEqual([]);
      }
    }
    expect(JSON.stringify(source)).toBe(before);
  });
});


describe("coded warning frame ownership on fresh interchange", () => {
  it.each([AdviceModality.May, AdviceModality.Can, AdviceModality.Might, AdviceModality.Could])(
    "retains the selected %s warning beside its standard coding", modality => {
      const source = `take 10 ml prn dizziness, ${modality} cause drowsiness`;
      const parsed = parsePublicSig(source);
      const expected = { modality, force: AdviceForce.Warning,
        predicate: { lemma: "cause", semanticClass: "effect" },
        span: { start: source.indexOf(modality), end: source.length },
        sourceText: `${modality} cause drowsiness` };
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), native = importCanonicalCourse(input);
        const member = native.stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.asNeeded).toBe(true);
        expect(member.syntax?.additionalInstructions).toHaveLength(1);
        expect(member.syntax?.additionalInstructions?.[0].frames?.[0]).toMatchObject(expected);
        expect(member.syntax?.instructionGraph?.sourceText).toBe(source);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(
          "Take 10 mL orally as needed for dizziness. May cause drowsiness.");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
          .match(/อาจทำให้ง่วงซึม/gu)).toHaveLength(1);
        const projected = projectCanonicalCourse(native);
        for (const current of [JSON.parse(JSON.stringify(projected.fhir)),
          JSON.parse(JSON.stringify(projected.fhirNext))]) {
          const repeated = projectCanonicalCourse(importCanonicalCourse(current));
          const row = repeated.fhir[0];
          expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 10, unit: "mL" });
          expect(row.asNeeded).toBe(true);
          expect(row.asNeededFor?.[0]?.text).toBe("dizziness");
          expect(row.additionalInstruction).toHaveLength(1);
          expect(row.additionalInstruction?.[0].coding?.[0].code).toBe("418639000");
          expect(row.additionalInstruction?.[0].text).toBe("May cause drowsiness");
          const carrier = row.additionalInstruction?.[0].extension?.find(field =>
            field.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph");
          expect(carrier?.extension?.map(field => field.url)).toEqual(["action"]);
          expect(deserializeCanonicalContext(row).additionalInstructions?.[0].frames?.[0]).toMatchObject(expected);
          expect(parserStateFromFhir(row).additionalInstructions?.[0].frames?.[0]).toMatchObject(expected);
        }
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  );

  it("preserves an independently supplied coded warning's current frame and annotations", () => {
    const warning = "Could cause drowsiness", source = `Take 1 tablet daily. ${warning}.`;
    const frame: AdviceFrame = { force: AdviceForce.Warning, modality: AdviceModality.Could,
      predicate: { lemma: "cause", semanticClass: "effect" },
      args: [{ role: AdviceArgumentRole.Object, text: "drowsiness", normalized: "drowsiness", conceptId: "drowsiness" }],
      span: { start: source.indexOf(warning), end: source.indexOf(warning) + warning.length },
      sourceText: warning, sequenceIndex: 0 };
    const unknown = { id: "advice-note", url: "urn:clinic:advice-note", valueString: "retain" };
    const coding = { system: "http://snomed.info/sct", code: "418639000",
      display: "Warning. May cause drowsiness", _code: { id: "coded-identity" },
      extension: [{ url: "urn:clinic:coding-note", valueString: "retain" }] };
    const row: FhirDosage = { id: "independent-row", text: source,
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      additionalInstruction: [{ id: "selected-warning", text: "May cause drowsiness",
        _text: { id: "authored-warning-label" }, coding: [coding], extension: [unknown, {
          url: "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
          extension: [buildActionExtension(frame)]
        }] }],
      extension: [buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en", actions: [frame],
        primaryAdministrationSpan: { start: 0, end: 4 } })!]
    };
    const before = JSON.stringify(row), native = importCanonicalCourse([row]);
    const projected = projectCanonicalCourse(native);
    for (const input of [JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const snapshot = JSON.stringify(input), current = importCanonicalCourse(input);
      expect(current.stages[0].administrations[0].syntax?.additionalInstructions?.[0].frames?.[0]).toMatchObject(frame);
      for (const output of projectCanonicalCourse(current).fhir) {
        expect(output.additionalInstruction).toHaveLength(1);
        expect(output.additionalInstruction?.[0]).toMatchObject({ id: "selected-warning",
          text: "May cause drowsiness", _text: { id: "authored-warning-label" }, coding: [coding] });
        expect(output.additionalInstruction?.[0].extension).toContainEqual(unknown);
        expect(output.additionalInstruction?.[0].extension?.filter(field =>
          field.url === "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph")).toHaveLength(1);
        expect(deserializeCanonicalContext(output).additionalInstructions?.[0].frames?.[0]).toMatchObject(frame);
        expect(parserStateFromFhir(output).additionalInstructions?.[0].frames?.[0]).toMatchObject(frame);
      }
      expect(JSON.stringify(input)).toBe(snapshot);
    }
    expect(JSON.stringify(row)).toBe(before);
  });
});


describe("Mix material and calendar Time ownership", () => {
  it.each([
    ["Mix powder with milk on Mondays", "milk", AdviceArgumentRole.Material, "Mondays", "mon", /Mondays?|วันจันทร์/gu],
    ["Do not mix with milk on Mondays", "milk", AdviceArgumentRole.Material, "Mondays", "mon", /Mondays?|วันจันทร์/gu],
    ["Mix with household spoon on Mondays", "household spoon", AdviceArgumentRole.Object, "Mondays", "mon", /Mondays?|วันจันทร์/gu],
    ["Do not mix with milk on Wednesdays", "milk", AdviceArgumentRole.Material, "Wednesdays", "wed", /Wednesdays?|วันพุธ/gu],
    ["Mix powder with milk at 08:00", "milk", AdviceArgumentRole.Material, "08:00", "08:00:00", /08:00/gu],
    ["Do not mix with milk at 08:00", "milk", AdviceArgumentRole.Material, "08:00", "08:00:00", /08:00/gu],
    ["ผสมผงกับนมในวันจันทร์", "นม", AdviceArgumentRole.Material, "วันจันทร์", "mon", /Mondays?|วันจันทร์/gu]
  ] as const)("keeps the complete Time daughter outside its material: %s", (source, material, role, timeText, normalized, timePattern) => {
    const parsed = parsePublicSig(source);
    const direct = parseInstructionActions(source);
    expect(direct).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const graph = member.syntax?.instructionGraph!;
      expect(graph.sourceText).toBe(source);
      expect(graph.coverage?.complete).toBe(true);
      expect(graph.actions).toHaveLength(1);
      for (const action of [direct[0], graph.actions[0]]) {
        expect(action.sourceText).toBe(source);
        expect(action.span).toEqual({ start: 0, end: source.length });
        expect(action.args?.filter(arg => arg.role === AdviceArgumentRole.Time)).toEqual([
          expect.objectContaining({ role: AdviceArgumentRole.Time, text: timeText, normalized,
            span: { start: source.indexOf(timeText), end: source.indexOf(timeText) + timeText.length } })
        ]);
        expect(action.args).toContainEqual(expect.objectContaining({ role, text: material,
          relation: AdviceRelation.With,
          span: { start: source.indexOf(material), end: source.indexOf(material) + material.length } }));
      }
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).match(timePattern)).toHaveLength(1);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps weekday conjunctions and choices in their declared Time scope", () => {
    for (const connector of ["and", "or"]) {
      const source = `Mix with household spoon on Mondays ${connector} Fridays`;
      const action = parseInstructionActions(source)[0];
      expect(action.sourceText).toBe(source);
      expect(action.span).toEqual({ start: 0, end: source.length });
      expect(action.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Object, conceptId: "household-spoon", text: "household spoon"
      }));
      const times = action.args?.filter(arg => arg.role === AdviceArgumentRole.Time);
      if (connector === "and") {
        expect(times?.map(arg => arg.normalized)).toEqual(["mon", "fri"]);
      } else {
        expect(times).toEqual([expect.objectContaining({ text: "Mondays or Fridays", relation: AdviceRelation.On })]);
      }
      const roundtrip = parseInstructionGraphExtension([buildInstructionGraphExtension({ sourceText: source, actions: [action] })!]);
      expect(roundtrip?.actions[0]).toMatchObject(JSON.parse(JSON.stringify(action)));
    }
  });

  it("ends its Time before the independent conditional daughter", () => {
    const source = "Mix with household spoon at 08:00 if instructed";
    const parsed = parsePublicSig(source), graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions[0].sourceText).toBe("Mix with household spoon at 08:00");
    expect(graph.actions[0].args?.filter(arg => arg.role === AdviceArgumentRole.Time)).toEqual([
      expect.objectContaining({ text: "08:00", normalized: "08:00:00", relation: AdviceRelation.On })
    ]);
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.If, text: "if instructed" }));
    for (const locale of ["en", "th"])
      expect(formatSig(parsed.fhir, "long", { locale, realizationMode: "normalized" }).match(/if instructed/gu)).toHaveLength(1);
  });
});


describe("object Time relation ownership", () => {
  it.each([
    ["Do not take the dose on Mondays", "Mondays", AdviceRelation.On],
    ["Do not take the dose at 08:00", "08:00", AdviceRelation.On],
    ["Do not take the dose before 08:00", "08:00", AdviceRelation.Before],
    ["Do not take the dose after breakfast", "breakfast", AdviceRelation.After],
    ["Do not take the dose before the morning meal", "the morning meal", AdviceRelation.Before],
    ["Hold the dose after breakfast", "breakfast", AdviceRelation.After],
    ["Omit the dose before breakfast", "breakfast", AdviceRelation.Before],
    ["ห้ามรับประทานขนาดยาหลังอาหารเช้า", "อาหารเช้า", AdviceRelation.After],
    ["Rotate injection sites on Mondays", "Mondays", AdviceRelation.On],
    ["Rotate injection sites before 08:00", "08:00", AdviceRelation.Before],
    ["Do not lie down immediately", "immediately", undefined]
  ] as const)("keeps the licensed temporal governor: %s", (source, timeText, relation) => {
    const frame = parseInstructionActions(source)[0];
    const times = frame.args.filter(arg => arg.role === AdviceArgumentRole.Time);
    expect(frame.sourceText).toBe(source);
    expect(times).toHaveLength(1);
    expect(times[0].text).toBe(timeText);
    expect(times[0].relation).toBe(relation);
    const reopened = parseInstructionGraphExtension([buildInstructionGraphExtension({ sourceText: source, actions: [frame] })!]);
    expect(reopened?.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Time))
      .toMatchObject(JSON.parse(JSON.stringify(times)));
  });

  it("retains a caller's complete dose noun even when it contains a known event", () => {
    const options: ParseOptions = { instructionConceptMap: {
      "dose after breakfast": {
        code: "clinic-meal-dose", role: AdviceArgumentRole.Object,
        display: "clinic breakfast dose", i18n: { th: "ยามื้อเช้าตามคลินิก" }
      }
    } };
    const source = "Do not take the dose after breakfast";
    const [frame] = parseInstructionActions(source, 0, options);
    expect(frame.sourceText).toBe(source);
    expect(frame.args).toEqual([expect.objectContaining({
      role: AdviceArgumentRole.Object, conceptId: "clinic-meal-dose", text: "the dose after breakfast"
    })]);
  });

  it("keeps the same governor on a configured Time concept", () => {
    const options: ParseOptions = { instructionConceptMap: { clinicday: {
      code: "clinic-day", role: AdviceArgumentRole.Time, display: "clinic day",
      i18n: { th: "วันที่คลินิก" }
    } } };
    const source = "Do not take the dose on clinicday";
    const frame = parseInstructionActions(source, 0, options)[0];
    expect(frame.sourceText).toBe(source);
    expect(frame.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toEqual([
      expect.objectContaining({ text: "clinicday", conceptId: "clinic-day", relation: AdviceRelation.On })
    ]);
  });

  it("does not admit an opaque non-temporal object tail as Time", () => {
    const source = "Do not take the dose with damaged packaging";
    const frame = parseInstructionActions(source)[0];
    expect(frame.sourceText).toBe(source);
    expect(frame.args.some(arg => arg.role === AdviceArgumentRole.Time)).toBe(false);
    expect(frame.args.some(arg => arg.text?.indexOf("damaged packaging") !== -1)).toBe(true);
  });
});

describe("independent instruction sentence boundaries", () => {
  function graphsFrom(input: Parameters<typeof importCanonicalCourse>[0]): CanonicalInstructionGraph[] {
    const graphs: CanonicalInstructionGraph[] = [];
    for (const stage of importCanonicalCourse(input).stages) {
      for (const administration of stage.administrations) {
        if (administration.syntax?.instructionGraph) graphs.push(administration.syntax.instructionGraph);
      }
    }
    return graphs;
  }

  it.each([".", ";", "!", "?"])("ends an action at an independent %s boundary", separator => {
    const source = `Do not drive${separator} Arrange a ride home`;
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      predicate: { lemma: "drive" }, polarity: AdvicePolarity.Negate,
      span: { start: 0, end: 12 }, sourceText: "Do not drive", args: []
    });
  });

  it.each([
    { source: "Take 1 tablet daily. Do not drive. Arrange a ride home.", tail: "Arrange a ride home" },
    { source: "Take 1 tablet daily. Do not drive. Sit down.", tail: "Sit down" },
    { source: "Take 1 tablet daily; do not drive; arrange a ride home", tail: "arrange a ride home" }
  ])("keeps an independent opaque instruction out of the preceding action: $source", ({ source, tail }) => {
    const parsed = parsePublicSig(source);
    const parsedBefore = JSON.stringify(parsed);
    const driveStart = source.toLowerCase().indexOf("do not drive");
    const tailStart = source.indexOf(tail);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const graphs = graphsFrom(input);
      expect(graphs).toHaveLength(1);
      expect(graphs[0].actions).toHaveLength(1);
      expect(graphs[0].actions[0]).toMatchObject({
        predicate: { lemma: "drive" }, polarity: AdvicePolarity.Negate,
        span: { start: driveStart, end: driveStart + 12 }, args: [],
        sourceText: source.slice(driveStart, driveStart + 12)
      });
      expect(graphs[0].sourceText).toBe(source);
      expect(graphs[0].opaqueSpans).toEqual([{ start: tailStart, end: tailStart + tail.length, text: tail }]);
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      for (const row of [projected.fhir[0], toFhirR5Dosages(projected.fhirNext)[0]]) {
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(row.additionalInstruction?.map(instruction => instruction.text)).toEqual(["Do not drive", tail]);
        const selected = parseInstructionGraphExtension(row.additionalInstruction?.[0].extension)?.actions;
        expect(selected).toHaveLength(1);
        expect(selected?.[0]).toMatchObject({ predicate: { lemma: "drive" },
          span: { start: driveStart, end: driveStart + 12 }, args: [] });
        expect(row.additionalInstruction?.[1].coding).toBeUndefined();
      }
      const englishTail = tail.charAt(0).toUpperCase() + tail.slice(1);
      expect(formatSig(input, "long", { locale: "en", instructionTextMode: "normalized" }))
        .toBe(`Take 1 tablet orally once daily. Do not drive. ${englishTail}.`);
      expect(formatSig(input, "long", { locale: "th", instructionTextMode: "normalized" }))
        .toBe(`รับประทานครั้งละ 1 เม็ด วันละครั้ง. ห้ามขับรถ. ${tail}.`);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });

  it("does not treat a terminal period after a full dose-unit word as an abbreviation", () => {
    const source = "Take 1 tablet. Arrange a ride home.";
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      predicate: { lemma: "take" }, sourceText: "Take 1 tablet", span: { start: 0, end: 13 }
    });
    expect(actions[0].args).toHaveLength(1);
    expect(actions[0].args[0]).toMatchObject({
      role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" }
    });
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.opaqueSpans)
      .toEqual([{ start: 15, end: 34, text: "Arrange a ride home" }]);
    expect(parsed.fhir[0].additionalInstruction?.map(instruction => instruction.text))
      .toEqual(["Arrange a ride home"]);
  });

  it.each([
    ["Call clinic", "call"],
    ["Drink water", "drink"]
  ])("retains a recognized independent action after a prohibition: %s", (tail, predicate) => {
    const source = `Take 1 tablet daily. Do not drive. ${tail}.`;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const graph = graphsFrom(input)[0];
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["drive", predicate]);
      expect(graph.actions[0]).toMatchObject({ polarity: AdvicePolarity.Negate, args: [] });
      expect(graph.actions[1].polarity).not.toBe(AdvicePolarity.Negate);
      expect(graph.actions[1].sourceText).toBe(tail);
      expect(graph.opaqueSpans).toBeUndefined();
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("preserves the registered dotted unit with its complete duration and event", () => {
    const source = "บ้วนปาก 15 มล. นาน 30 วินาที หลังอาหาร";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const graph = graphsFrom(input)[0];
      expect(graph.actions).toHaveLength(1);
      expect(graph.actions[0]).toMatchObject({ predicate: { lemma: "rinse_mouth" },
        span: { start: 0, end: source.length }, sourceText: source });
      expect(graph.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 15, unit: "mL" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "C", relation: AdviceRelation.After })
      ]));
      expect(graph.opaqueSpans).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", instructionTextMode: "normalized" })).toContain("30 seconds");
      expect(formatSig(input, "long", { locale: "th", instructionTextMode: "normalized" })).toContain("30 วินาที");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([["before", AdviceRelation.Before], ["after", AdviceRelation.After]] as const)(
    "retains an explicit procedure duration before its %s-meal event after a dotted unit", (surface, relation) => {
      const source = `Rinse mouth 15 mL. for 30 seconds ${surface} meals`;
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const graphs = graphsFrom(input);
        expect(graphs).toHaveLength(1);
        expect(graphs[0].actions).toHaveLength(1);
        expect(graphs[0].actions[0]).toMatchObject({ predicate: { lemma: "rinse_mouth" },
          sourceText: source, span: { start: 0, end: source.length } });
        expect(graphs[0].actions[0].args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 15, unit: "mL" } }),
          expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" } }),
          expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "C", relation })
        ]));
        expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
        expect(course.stages[0].administrations[0].schedule?.recurrence?.courseLength).toBeUndefined();
        expect(course.instruction).toBe(source);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain(`15 mL for 30 seconds ${surface} food`);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("30 วินาที");
        expect(input).toStrictEqual(before);
      }
    });

  it("preserves a decimal quantity and a separate semicolon procedure", () => {
    const source = "Rinse mouth with 1.5 mL water for 30 seconds; then spit";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const graph = graphsFrom(input)[0];
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth", "spit"]);
      expect(graph.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Substance, conceptId: "water",
          quantity: { value: 1.5, unit: "mL" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" } })
      ]));
      expect(graph.actions[0].span.end).toBe(source.indexOf(";"));
      expect(graph.actions[1].sourceText).toBe("spit");
      expect(graph.opaqueSpans).toBeUndefined();
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps selected opaque advice in the standard patient carrier beside typed actions", () => {
    const prefix = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. ";
    const instructions = ["Skip the drops in the left eye on Mondays",
      "Skip the drops in the right eye on Fridays", "Do not drive", "Arrange a ride home"];
    const patient = instructions.join(". ");
    const source = prefix + patient + ".";
    const clauseSource = source.slice(source.indexOf("1 drop in the left eye"));
    const parsed = parsePublicSig(source);
    const parsedBefore = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const graph = graphsFrom(input).find(candidate => candidate.actions.some(action => action.predicate.lemma === "drive"))!;
      expect(graph.actions.map(action => action.predicate.lemma))
        .toEqual(["withhold-administration", "withhold-administration", "drive"]);
      expect(graph.sourceText).toBe(clauseSource);
      expect(graph.actions[2]).toMatchObject({ predicate: { lemma: "drive" },
        sourceText: "Do not drive", args: [],
        span: { start: clauseSource.indexOf("Do not drive"), end: clauseSource.indexOf("Do not drive") + 12 } });
      expect(graph.opaqueSpans).toEqual([{ text: instructions[3],
        start: clauseSource.indexOf(instructions[3]),
        end: clauseSource.indexOf(instructions[3]) + instructions[3].length }]);
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      for (const rows of [projected.fhir, toFhirR5Dosages(projected.fhirNext)]) {
        const row = rows.find(candidate => candidate.patientInstruction === patient);
        expect(row).toBeDefined();
        expect(row?.additionalInstruction?.map(instruction => instruction.text)).toEqual(instructions);
        expect(parseInstructionGraphExtension(row?.additionalInstruction?.[2].extension)?.actions[0])
          .toMatchObject({ predicate: { lemma: "drive" }, args: [] });
      }
      for (const locale of ["en", "th"]) {
        expect(formatSig(input, "long", { locale, instructionTextMode: "normalized" })
          .match(/Arrange a ride home/gu)).toHaveLength(1);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
});


describe("dotted quantity unit continuation", () => {
  it.each([
    ["15 mL", 15, "for 30 seconds"], ["15 mL.", 15, "for 30 seconds"],
    ["15ml.", 15, "for 30 seconds"], ["1.5 mL.", 1.5, "for 30 seconds"],
    ["15 มล.", 15, "for 30 seconds"], ["15มล.", 15, "for 30 seconds"],
    ["15 มิลลิลิตร", 15, "for 30 seconds"],
    ["15 mL.", 15, "30 seconds"], ["15 มล.", 15, "30 วินาที"]
  ] as const)("keeps the rinse amount and duration together: %s (%s, %s)", (amount, value, duration) => {
    const source = `Rinse mouth with ${amount} ${duration} then spit.`;
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule?.duration).toBeUndefined();
    const before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const actions = members[0].syntax?.instructionGraph?.actions;
      expect(actions?.map(action => action.predicate.lemma)).toEqual(["rinse_mouth", "spit"]);
      expect(actions?.[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value, unit: "mL" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" } })
      ]));
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toContain(`Rinse mouth ${value} mL for 30 seconds`);
      expect(english.match(/30 seconds/gu)).toHaveLength(1);
      expect(english.match(/spit out/gu)).toHaveLength(1);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain("30 วินาที");
      expect(thai.match(/30 วินาที/gu)).toHaveLength(1);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each(["15 mL.", "15 มล.", "15มล."])("keeps independent advice after the unit: %s", amount => {
    const source = `Rinse mouth with ${amount} Arrange a ride home.`;
    const parsed = parsePublicSig(source);
    const before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.actions).toHaveLength(1);
      expect(graph?.actions[0].predicate.lemma).toBe("rinse_mouth");
      expect(graph?.actions[0].sourceText).not.toContain("Arrange");
      expect(graph?.actions[0].args.some(argument => argument.text.includes("Arrange"))).toBe(false);
      expect(graph?.opaqueSpans).toContainEqual(expect.objectContaining({ text: "Arrange a ride home" }));
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english.match(/Arrange a ride home/gu)).toHaveLength(1);
      expect(english).not.toMatch(/mL arrange/u);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps a measured liquid nominal separate from its bare duration", () => {
    const source = "Rinse mouth with 15 mL water 30 seconds then spit.";
    const parsed = parsePublicSig(source);
    const parsedBefore = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].schedule?.duration).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth", "spit"]);
      const args = graph!.actions[0].args;
      expect(args).toHaveLength(3);
      const amount = args.find(arg => arg.role === AdviceArgumentRole.Amount);
      expect(amount).toMatchObject({ text: "15 mL", quantity: { value: 15, unit: "mL" } });
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
      const material = args.find(arg => arg.role === AdviceArgumentRole.Substance);
      const duration = args.find(arg => arg.role === AdviceArgumentRole.Duration);
      expect(material).toMatchObject({ text: "15 mL water", normalized: "water", conceptId: "water",
        relation: AdviceRelation.With, quantity: { value: 15, unit: "mL" } });
      expect(duration).toMatchObject({ text: "30 seconds", quantity: { value: 30, unit: "s" } });
      expect(material?.span?.end).toBeLessThanOrEqual(duration!.span!.start);
      for (const arg of [amount!, material!, duration!]) {
        expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Rinse mouth for 30 seconds with 15 mL water; then spit out.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("บ้วนปาก นาน 30 วินาทีด้วย15 มิลลิลิตรน้ำ จากนั้นบ้วนทิ้ง.");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });

});


describe("review51 selected instruction facts and native defaults", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const graphInputs = (graph: CanonicalInstructionGraph) => {
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    const r6 = toDosageDetails([row]);
    return [importCanonicalCourse(r6), fresh([row]), fresh(r6)];
  };

  it("retains the inherited negative prefix outside a coordinated member's exact span", () => {
    const source = "Do not crush or chew the tablet";
    const rows = parseAdditionalInstructions(source, { start: 0, end: source.length });
    const frames = rows[0].frames!;
    expect(frames).toHaveLength(2);
    expect(frames[1]).toMatchObject({
      predicate: { lemma: "chew" }, polarity: AdvicePolarity.Negate, polaritySource: "shared",
      span: { start: source.indexOf("chew"), end: source.length }, sourceText: "chew the tablet"
    });
    expect(frames[0].polaritySource).toBeUndefined();
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [frames[1]] };
    for (const input of graphInputs(graph)) {
      const before = fresh(input), saved = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(saved.actions[0].polaritySource).toBe("shared");
      expect(realizeInstructionGraph(saved, "en", { includeWarnings: true, preferSourceText: true }))
        .toBe("Do not chew the tablet");
      expect(formatSig(input, "long", { locale: "th" })).toContain("ห้ามเคี้ยว");
      expect(input).toEqual(before);
    }
    const positive = parseAdditionalInstructions("Crush or chew the tablet", { start: 0, end: 24 })[0].frames!;
    expect(positive[1].polarity).not.toBe(AdvicePolarity.Negate);
    expect(positive[1].polaritySource).toBeUndefined();
  });

  it.each([
    { time: "Monday", en: "on Monday", th: "เมื่อวันจันทร์" },
    { time: "08:00", en: "at 08:00", th: "เวลา 08:00" },
    { time: "08:00", relation: AdviceRelation.Before, en: "before 08:00", th: "ก่อน08:00" }
  ])("realizes a preparation's selected Time through its locale owner: $en", ({ time, relation, en, th }) => {
    const parsed = parseInstructionActions("Dilute 1 mL with water to 10 mL")[0];
    const action: AdviceFrame = { ...parsed, sourceText: "", args: [...parsed.args,
      { role: AdviceArgumentRole.Time, text: time, normalized: time.toLowerCase(), relation }] };
    const graph: CanonicalInstructionGraph = { actions: [action], sourceText: "", sourceLocale: "en" };
    for (const input of graphInputs(graph)) {
      const before = fresh(input);
      for (const [locale, expected] of [["en", en], ["th", th]]) {
        const text = formatSig(input, "long", { locale });
        expect(text.split(expected)).toHaveLength(2);
        expect(text).toContain(locale === "en" ? "with water" : "น้ำ");
        expect(text).toContain(locale === "en" ? "to 10 mL" : "10 มิลลิลิตร");
        expect(text).not.toContain(locale === "en" ? "at Monday" : "เวลา Monday");
      }
      expect(input).toEqual(before);
    }
  });

  it.each([false, true])("keeps a separate unitless dose beside a product-name digit (spans=%s)", spanned => {
    const action: AdviceFrame = {
      force: AdviceForce.Instruction, predicate: { lemma: "take" }, sourceText: "", span: { start: 0, end: 18 },
      args: [
        { role: AdviceArgumentRole.Object, text: "vitamin B12", ...(spanned ? { span: { start: 7, end: 18 } } : {}) },
        { role: AdviceArgumentRole.Amount, text: "2", quantity: { value: 2 },
          ...(spanned ? { span: { start: 5, end: 6 } } : {}) }
      ]
    };
    for (const input of graphInputs({ actions: [action], sourceText: "" })) {
      const before = fresh(input);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale });
        expect(text).toContain("vitamin B12");
        expect(text).toMatch(/(?:^|\s)2(?:\s|[.]|$)/u);
      }
      expect(importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args)
        .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 2 } }));
      expect(input).toEqual(before);
    }
    const contained: AdviceFrame = { ...action, args: [
      { role: AdviceArgumentRole.Object, text: "2 tablets of vitamin B12",
        ...(spanned ? { span: { start: 5, end: 29 } } : {}) },
      { role: AdviceArgumentRole.Amount, text: "2 tablets", quantity: { value: 2, unit: "tab" },
        ...(spanned ? { span: { start: 5, end: 14 } } : {}) }
    ] };
    expect(realizeInstructionAction(contained, "en")).toBe("Take 2 tablets of vitamin B12");
  });

  it.each([["en", "Take 1 tablet"], ["th", "รับประทาน 1 เม็ด"]] as const)(
    "keeps an independently supplied clock window beside %s graph source", (locale, source) => {
      const graph: CanonicalInstructionGraph = {
        actions: parseInstructionActions(source), sourceText: source, sourceLocale: locale
      };
      const window: FhirExtension = { url: TIMING_CLOCK_WINDOW_EXTENSION_URL, extension: [
        { url: "start", valueTime: "08:00:00" }, { url: "end", valueTime: "20:00:00" },
        { url: "endInclusive", valueBoolean: false }
      ] };
      const clause = { ...parsePublicSig(source).meta.canonical.clauses[0], method: undefined,
        instructionGraph: graph, schedule: { clockWindow: { start: "08:00", end: "20:00", endInclusive: false } } };
      const nativeDefault = formatCanonicalClause(clause, "long", resolveSigLocalization(locale),
        { locale, realizationMode: "roundtrip" });
      expect(nativeDefault.split("08:00")).toHaveLength(2);
      expect(nativeDefault.split("20:00")).toHaveLength(2);
      expect(formatCanonicalClause({ ...clause, schedule: undefined }, "long", resolveSigLocalization(locale),
        { locale, realizationMode: "roundtrip" })).toBe(source);
      const plain: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        extension: [buildInstructionGraphExtension(graph)!] };
      const row: FhirDosage = { ...plain, timing: { repeat: { extension: [window] } } };
      for (const input of [fresh([row]), fresh(toDosageDetails([row]))]) {
        const before = fresh(input), text = formatSig(input, "long", { locale, realizationMode: "roundtrip" });
        expect(text.split("08:00")).toHaveLength(2);
        expect(text.split("20:00")).toHaveLength(2);
        expect(text).toContain(locale === "en" ? "end excluded" : "ไม่รวมเวลาสิ้นสุด");
        expect(importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.sourceText).toBe(source);
        let calls = 0;
        expect(formatSig(input, "long", { locale, realizationMode: "roundtrip", i18n: {
          inherit: locale, formatLong: context => {
            calls++;
            expect(context.defaultText).toContain("08:00");
            expect(context.formatDefault("long")).toBe(context.defaultText);
            return "Authored callback output";
          }
        } })).toBe("Authored callback output");
        expect(calls).toBe(1);
        expect(input).toEqual(before);
      }
      expect(formatSig([plain], "long", { locale, realizationMode: "roundtrip" })).toBe(source + ".");
    }
  );
});


describe("review814 selected action arguments and occurrence scopes", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const graphViews = (graph: CanonicalInstructionGraph) => {
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    return [importCanonicalCourse([row]), fresh([row]), fresh(toDosageDetails([row]))] as const;
  };

  it("keeps an explicitly attached Without activity separate from a Before clock", () => {
    const frame = parseInstructionActions("Rinse the wound before 08:00")[0];
    const source = "Rinse the wound before 08:00 without scrubbing";
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [{
      ...frame, sourceText: source, args: [...frame.args, {
        role: AdviceArgumentRole.Activity, text: "scrubbing", normalized: "scrubbing", relation: AdviceRelation.Without
      }]
    }] };
    for (const input of graphViews(graph)) {
      const before = JSON.stringify(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toBe("Rinse the wound without scrubbing before 08:00:00.");
      expect(th).toBe("ล้างแผลโดยไม่ใช้scrubbingก่อน08:00:00.");
      expect(en.match(/scrubbing/gu)).toHaveLength(1);
      expect(th.match(/scrubbing/gu)).toHaveLength(1);
      expect(importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args)
        .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Activity, relation: AdviceRelation.Without }));
      expect(JSON.stringify(input)).toBe(before);
    }
    const governed = { ...frame, args: [{ role: AdviceArgumentRole.Activity, text: "scrubbing", normalized: "scrubbing" }] };
    expect(realizeInstructionAction(governed, "en")).toBe("Rinse before scrubbing");
  });

  it("retains both material companions of an ordinary Rinse action", () => {
    const source = "Rinse the wound with saline without soap";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      expect(graph.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Substance))
        .toEqual([expect.objectContaining({ normalized: "saline", relation: AdviceRelation.With }),
          expect.objectContaining({ normalized: "soap", relation: AdviceRelation.Without })]);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(locale === "en" ? "with saline without soap" : "ด้วยsalineโดยไม่ใช้soap");
        expect(text.match(/saline/gu)).toHaveLength(1);
        expect(text.match(/soap/gu)).toHaveLength(1);
      }
      expect(graph.sourceText).toBe(source);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps a quantified negated object-time action complete in each locale", () => {
    const action: AdviceFrame = { ...parseInstructionActions("Apply patch in the morning")[0],
      force: AdviceForce.Instruction, polarity: AdvicePolarity.Negate, span: { start: 0, end: 0 }, sourceText: "",
      args: [
        { role: AdviceArgumentRole.Amount, text: "more than 1 patch", quantity: { value: 1, unit: "patch", comparator: ">" } },
        { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00", relation: AdviceRelation.Before }
      ] };
    for (const input of graphViews({ sourceText: "", sourceLocale: "en", actions: [action] })) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not apply patch more than 1 patch before 08:00.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามแปะ มากกว่า 1 แผ่นแปะก่อน08:00.");
      const saved = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
      expect(saved.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
        .toEqual({ value: 1, unit: "patch", comparator: ">" });
      expect(JSON.stringify(input)).toBe(before);
    }
    const amountless = { ...action, args: action.args.filter(arg => arg.role !== AdviceArgumentRole.Amount) };
    expect(realizeInstructionAction(amountless, "en")).toBe("Do not apply patch before 08:00");
  });

  it("attaches current graph conditions by exact action identity when source ranges tie", () => {
    const actions: AdviceFrame[] = ["dressing", "patch"].map(text => ({
      predicate: { lemma: "remove", semanticClass: "procedure" }, force: AdviceForce.Instruction,
      polarity: AdvicePolarity.Affirm, args: [{ role: AdviceArgumentRole.Object, text, normalized: text }],
      span: { start: 0, end: 0 }, sourceText: ""
    }));
    const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions, relations: [
      { kind: AdviceRelation.If, toActionIndex: 0, text: "if soaked" },
      { kind: AdviceRelation.If, toActionIndex: 1, text: "if the skin is irritated" }
    ] };
    const restored = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
    for (const current of [graph, restored]) {
      const before = JSON.stringify(current);
      expect(realizeInstructionAction(current.actions[0], "en", current)).toBe("Remove dressing if soaked");
      expect(realizeInstructionAction(current.actions[1], "en", current)).toBe("Remove patch if the skin is irritated");
      expect(realizeInstructionAction(fresh(current.actions[1]), "en", current)).toBe("Remove patch");
      expect(JSON.stringify(current)).toBe(before);
    }
    const unique = { ...graph, actions: [actions[0]], relations: [graph.relations![0]] };
    expect(realizeInstructionAction(fresh(actions[0]), "en", unique)).toBe("Remove dressing if soaked");
  });

  it("uses the patch verb only for the stock Apply label and a selected patch object", () => {
    const patch = parseInstructionActions("Apply the patch in the morning")[0];
    expect(realizeInstructionAction(patch, "th")).toBe("แปะแผ่นแปะตอนเช้า");
    expect(realizeInstructionAction({ ...patch, predicate: { ...patch.predicate, i18n: { th: "ติด" } } }, "th"))
      .toBe("ติดแผ่นแปะตอนเช้า");
    const cream: AdviceFrame = { ...patch, args: [{ role: AdviceArgumentRole.Object, text: "cream", normalized: "cream", i18n: { th: "ครีม" } }] };
    expect(realizeInstructionAction(cream, "th")).toBe("ทาครีม");
    const cover = parseInstructionActions("Cover with sterile gauze")[0];
    const translated = { ...cover, args: cover.args.map(arg => arg.role === AdviceArgumentRole.Material
      ? { ...arg, i18n: { th: "ผ้าก๊อซปลอดเชื้อ" } } : arg) };
    expect(realizeInstructionAction(translated, "th")).toBe("ปิดคลุมด้วยผ้าก๊อซปลอดเชื้อ");
  });
});


describe("complete modal directive boundaries", () => {
  it.each(["may", "might", "can", "could"] as const)(
    "retains an unmatched %s continuation while recognizing the complete negative prefix", modal => {
      const warning = "Causes drowsiness which " + modal + " continue the next day";
      const source = warning + ". Do not drive.";
      const actions = parseInstructionActions(source);
      expect(actions.map(action => action.predicate.lemma)).toEqual(["cause", "drive"]);
      expect(actions[0]).toMatchObject({
        force: AdviceForce.Warning,
        sourceText: warning,
        span: { start: 0, end: warning.length }
      });
      expect(source.slice(actions[0].span.start, actions[0].span.end)).toBe(warning);
      expect(actions[1]).toMatchObject({ polarity: AdvicePolarity.Negate, sourceText: "Do not drive" });

      const negative = modal[0].toUpperCase() + modal.slice(1) + " not cause drowsiness";
      const matched = parseInstructionActions(negative + ". Do not drive.");
      expect(matched.map(action => action.predicate.lemma)).toEqual(["cause", "drive"]);
      expect(matched[0]).toMatchObject({
        polarity: AdvicePolarity.Negate, modality: modal, force: AdviceForce.Warning,
        sourceText: negative, span: { start: 0, end: negative.length }
      });
      expect(matched[1]).toMatchObject({ polarity: AdvicePolarity.Negate, sourceText: "Do not drive" });
    }
  );
});


describe("review 5682 selected weekday recurrence", () => {
  it.each([
    { day: "Monday", normalized: "mon", relation: AdviceRelation.On, thai: "เมื่อวันจันทร์" },
    { day: "Mondays", normalized: "mon", relation: AdviceRelation.On, thai: "ทุกวันจันทร์" },
    { day: "Friday", normalized: "fri", relation: AdviceRelation.On, thai: "เมื่อวันศุกร์" },
    { day: "Fridays", normalized: "fri", relation: AdviceRelation.On, thai: "ทุกวันศุกร์" },
    { day: "Monday", normalized: "mon", relation: AdviceRelation.Before, thai: "ก่อนวันจันทร์" },
    { day: "Friday", normalized: "fri", relation: AdviceRelation.After, thai: "หลังวันศุกร์" }
  ])("retains the selected weekday form for an ordinary action: $relation $day", ({ day, normalized, relation, thai }) => {
    const source = `Wash hair out ${relation} ${day}.`, parsed = parsePublicSig(source);
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(view), course = importCanonicalCourse(view);
      const action = course.stages[0].administrations[0].syntax?.instructionGraph?.actions[0];
      expect(action?.predicate.lemma).toBe("wash-hair-out");
      expect(action?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, text: day, normalized, relation
      }));
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(`Wash out ${relation} ${day}.`);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(`สระออก${thai}.`);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(view)).toBe(before);
    }
  });

  it.each([AdviceRelation.On, AdviceRelation.Before, AdviceRelation.After])("keeps supplied weekday wording and unknown metadata above stock recurrence wording: %s", relation => {
    const action: AdviceFrame = { ...parseInstructionActions("Wash hair out on Mondays.")[0], sourceText: "",
      args: [{ role: AdviceArgumentRole.Time, text: "Mondays", normalized: "mon", relation,
        i18n: { en: "clinic review", th: "วันที่คลินิกกำหนด" } }] };
    const note = { url: "urn:clinic:weekday-note", valueString: "retain supplied wording" };
    const input: FhirDosage[] = [{ extension: [note,
      buildInstructionGraphExtension({ sourceText: "", actions: [action] })!] }];
    const submitted = JSON.stringify(input), native = importCanonicalCourse(input);
    const projected = projectCanonicalCourse(native);
    for (const view of [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(view), course = importCanonicalCourse(view);
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("clinic review"); expect(en).not.toContain("Monday");
      expect(th).toContain("วันที่คลินิกกำหนด"); expect(th).not.toContain("วันจันทร์");
      expect(projectCanonicalCourse(course).fhir[0].extension).toContainEqual(note);
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.actions[0].args[0])
        .toMatchObject(action.args[0]);
      expect(JSON.stringify(view)).toBe(before);
    }
    expect(JSON.stringify(input)).toBe(submitted);
  });
});


describe("registered preparation quantity heads", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    ["1 tablet", 1], ["one tablet", 1], ["0.5 tablet", 0.5], ["1/2 tablet", 0.5],
    ["half a tablet", 0.5], ["1.5 tablets", 1.5], ["one and a half tablets", 1.5],
    ["0 tablets", 0], ["zero tablets", 0]
  ] as const)("retains the complete measured preparation %s", (amountText, value) => {
    const source = `Dissolve ${amountText} in water`;
    const parsed = parsePublicSig(source), parsedBefore = structuredClone(parsed);
    const frame = parseInstructionActions(source)[0];
    expect(frame.predicate.lemma).toBe("dissolve");
    expect(frame.sourceText).toBe(source);
    const amounts = frame.args.filter(argument => argument.role === AdviceArgumentRole.Amount);
    expect(amounts).toHaveLength(1);
    expect(amounts[0]).toMatchObject({ text: amountText, quantity: { value, unit: "tab" },
      span: { start: 9, end: 9 + amountText.length } });
    expect(source.slice(amounts[0].span!.start, amounts[0].span!.end)).toBe(amountText);
    expect(frame.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Substance, conceptId: "water", relation: AdviceRelation.In
    }));
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0], projected = projectCanonicalCourse(course);
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value, unit: "tab" });
      expect(member.amounts?.[0]?.quantity?.comparator).toBeUndefined();
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.period).toBeUndefined();
      expect(course.instruction).toBe(source);
      for (const row of [projected.fhir[0], projected.fhirNext.step?.[0]?.component?.[0]]) {
        expect(row?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value, unit: "tab" });
        expect(getQuantityComparator(row?.doseAndRate?.[0]?.doseQuantity)).toBeUndefined();
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(`Dissolve ${value} ${value === 1 ? "tablet" : "tablets"} in water.`);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(`ละลาย${value} เม็ดในน้ำ.`);
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(parsed).toStrictEqual(parsedBefore);
  });

  it("preserves the existing bare-article preparation admission", () => {
    const source = "Dissolve a tablet in water", parsed = parsePublicSig(source);
    const beforeParsed = structuredClone(parsed);
    expect(parseInstructionActions(source)[0].args.some(argument => argument.role === AdviceArgumentRole.Amount)).toBe(false);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].amounts?.[0]?.quantity).toBeUndefined();
      expect(course.instruction).toBe(source);
      for (const locale of ["en", "th"] as const)
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(source + ".");
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(beforeParsed);
  });

  it.each([
    ["at most two and a half tablets", 2.5, "<=", "at most 2.5 tablets", "ไม่เกิน 2.5 เม็ด"],
    ["about half a tablet", 0.5, "~", "approximately 0.5 tablets", "ประมาณ 0.5 เม็ด"]
  ] as const)("keeps the qualified preparation head %s", (amountText, value, comparator, english, thai) => {
    const source = `Dissolve ${amountText} in water`, parsed = parsePublicSig(source);
    const beforeParsed = structuredClone(parsed);
    const amount = parseInstructionActions(source)[0].args.find(argument => argument.role === AdviceArgumentRole.Amount)!;
    expect(amount).toMatchObject({ text: amountText, quantity: { value, unit: "tab", comparator },
      span: { start: 9, end: 9 + amountText.length } });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      expect(course.stages[0].administrations[0].amounts?.[0]?.quantity).toMatchObject({ value, unit: "tab", comparator });
      expect(course.instruction).toBe(source);
      for (const row of [projected.fhir[0], projected.fhirNext.step?.[0]?.component?.[0]]) {
        expect(row?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value, unit: "tab" });
        expect(getQuantityComparator(row?.doseAndRate?.[0]?.doseQuantity)).toBe(comparator);
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(`Dissolve ${english} in water.`);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(`ละลาย${thai}ในน้ำ.`);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(beforeParsed);
  });

  it.each(["r5", "r6"] as const)("preserves an independently supplied current %s preparation", version => {
    const source = "Dissolve 0.5 tablet in water";
    const note = { url: "urn:clinic:preparation-note", valueString: "Keep current measured preparation." };
    const row = { text: source, method: { text: "Dissolve" }, extension: [note],
      doseAndRate: [{ doseQuantity: { value: 0.5, unit: "tab", system: "http://standardterms.edqm.eu",
        code: "15054000", extension: [note] } }] };
    const input = version === "r5" ? row : { renderedInstruction: source, step: [{ component: [row] }] };
    const before = structuredClone(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
    expect(course.stages[0].administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 0.5, unit: "tab" });
    for (const retained of [projected.fhir[0], projected.fhirNext.step?.[0]?.component?.[0]]) {
      expect(retained?.extension).toContainEqual(note);
      expect(retained?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 0.5, unit: "tab", extension: [note] });
    }
    expect(projected.fhir[0].text).toBe(source);
    expect(projected.fhirNext.renderedInstruction).toBe(source);
    expect(input).toStrictEqual(before);
  });
});


describe("complete preparation nominals beside fractional amounts", () => {
  it.each([
    ["half a tablet", 0.5, "warm water at 8 am", "warm water"],
    ["one and a half tablets", 1.5, "warm water at 8 am", "warm water"],
    ["half a tablet", 0.5, "10 mL sterile water", "sterile water"],
    ["0.5 tablet", 0.5, "10 mL sterile water", "sterile water"],
    ["half a tablet", 0.5, "water for two minutes", "for two minutes"],
    ["0.5 tablet", 0.5, "water for two minutes", "for two minutes"],
    ["half a tablet", 0.5, "10 mL of sterile water", "sterile water"],
  ] as const)("retains the selected nominal for %s (%s tablets) in %s", (amountText, value, material, qualifier) => {
    const source = `Dissolve ${amountText} in ${material}`;
    const parsed = parsePublicSig(source), graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    const action = graph.actions[0], substance = action.args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
    expect(substance).toMatchObject({ conceptId: "water", coding: { system: "http://snomed.info/sct", code: "11713004" } });
    expect(substance.text).toContain(qualifier);
    expect(source.slice(substance.span!.start, substance.span!.end)).toBe(substance.text);
    expect(action.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toEqual({ value, unit: "tab" });
    if (material.startsWith("10")) expect(substance.quantity).toEqual({ value: 10, unit: "mL" });
    expect(parsed.input).toBe(source);
    const before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(qualifier);
        expect(text.split(qualifier)).toHaveLength(2);
        expect(text).toContain(String(value));
        expect(text.match(new RegExp(String(value).replace(".", "\\.") + "(?![0-9])", "g"))).toHaveLength(1);
        if (material.endsWith("8 am")) {
          expect(action.args.find(arg => arg.role === AdviceArgumentRole.Time)?.normalized).toBe("08:00:00");
          const displayClock = locale === "en" ? "8:00 am" : "08:00";
          expect(text.split(displayClock)).toHaveLength(2);
        }
      }
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value, unit: "tab" });
      expect(projected.fhirNext.step[0].component[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value, unit: "tab" });
      if (material.endsWith("8 am")) {
        expect(projected.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
        expect(projected.fhirNext.step[0].component[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
        expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 1 })).toEqual(["2027-01-01T08:00:00+00:00"]);
      }
      // A retained procedural phrase is not an administration duration.
      expect(projected.fhir[0].timing?.repeat?.duration).toBeUndefined();
      expect(projected.fhirNext.step[0].component[0].timing?.repeat?.duration).toBeUndefined();
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each(["water", "10 mL water"])("keeps the complete registered vehicle unchanged: %s", material => {
    const parsed = parsePublicSig(`Dissolve half a tablet in ${material}`);
    const substance = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
    expect(substance.normalized).toBe("water");
    expect(substance.i18n).toEqual({ en: "water", th: "น้ำ" });
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe(material === "water" ? "ละลาย0.5 เม็ดในน้ำ." : "ละลาย0.5 เม็ดในน้ำ 10 มิลลิลิตร.");
  });
});


describe("measured preparation partitives", () => {
  it.each([
    ["Dissolve", "in", "1 tablet", 1, "10 mL of water"],
    ["Mix", "with", "1 tablet", 1, "10 mL of water"],
    ["Dissolve", "in", "half a tablet", 0.5, "10 mL of the water"],
    ["Mix", "with", "half a tablet", 0.5, "10 mL of the water"],
  ] as const)("keeps the known nominal in %s %s %s (%s) %s", (verb, relation, amount, value, material) => {
    const source = `${verb} ${amount} ${relation} ${material}`;
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const substance = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0].args
      .find(argument => argument.role === AdviceArgumentRole.Substance)!;
    expect(substance).toMatchObject({ text: material, normalized: "water", conceptId: "water",
      coding: { system: "http://snomed.info/sct", code: "11713004" },
      quantity: { value: 10, unit: "mL" }, i18n: { en: "water", th: "น้ำ" } });
    expect(source.slice(substance.span!.start, substance.span!.end)).toBe(material);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai.split("น้ำ")).toHaveLength(2);
      expect(thai).toContain("10 มิลลิลิตร");
      expect(thai).not.toContain("of");
      expect(thai).toContain(`${value} เม็ด`);
      const current = importCanonicalCourse(input), wire = projectCanonicalCourse(current);
      expect(current.instruction).toBe(source);
      expect(wire.fhirNext.renderedInstruction).toBe(source);
      expect(current.stages[0].administrations[0].syntax?.instructionGraph?.actions[0].args
        .find(argument => argument.role === AdviceArgumentRole.Theme)?.quantity).toEqual({ value, unit: "tab" });
      if (verb === "Dissolve") {
        expect(wire.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value, unit: "tab" });
        expect(wire.fhirNext.step[0].component[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value, unit: "tab" });
      } else {
        // A measured mixing theme does not independently prescribe administration.
        expect(wire.fhir[0].doseAndRate).toBeUndefined();
        expect(wire.fhirNext.step[0].component[0].doseAndRate).toBeUndefined();
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });
});


describe("measured nominal modifiers retain action ownership", () => {
  it.each(["10 mL of warm water", "10 mL of the warm water", "10 mL of warm water at 8 am"])(
    "retains one preparation with its complete %s", material => {
      const source = `Dissolve half a tablet in ${material}`;
      const parsed = parsePublicSig(source), saved = structuredClone(parsed);
      expect(parseInstructionActions(source).map(action => action.predicate.lemma)).toEqual(["dissolve"]);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = structuredClone(input), current = importCanonicalCourse(input);
        const members = current.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 0.5, unit: "tab" });
        const graph = members[0].syntax!.instructionGraph!;
        expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["dissolve"]);
        const action = graph.actions[0], substance = action.args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
        const expectedMaterial = material.replace(/ at 8 am$/, "");
        expect(substance).toMatchObject({ text: expectedMaterial, normalized: "warm water", conceptId: "water",
          relation: AdviceRelation.In, coding: { system: "http://snomed.info/sct", code: "11713004" },
          quantity: { value: 10, unit: "mL" } });
        expect(source.slice(substance.span!.start, substance.span!.end)).toBe(expectedMaterial);
        expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Amount).map(arg => arg.quantity))
          .toEqual([{ value: 0.5, unit: "tab" }]);
        expect(action.sourceText).toBe(source);
        expect(source.slice(action.span.start, action.span.end)).toBe(source);
        if (material.endsWith("8 am")) expect(action.args.find(arg => arg.role === AdviceArgumentRole.Time))
          .toMatchObject({ text: "8 am", normalized: "08:00:00" });
        const projected = projectCanonicalCourse(current);
        for (const row of [projected.fhir[0], projected.fhirNext.step?.[0]?.component?.[0]]) {
          expect(row?.doseAndRate).toHaveLength(1);
          expect(row?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 0.5, unit: "tab" });
        }
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text.split("warm water")).toHaveLength(2);
          expect(text).toContain(locale === "en" ? "10 mL" : "10 มิลลิลิตร");
          expect(text).not.toContain(locale === "en" ? "; then" : "จากนั้น");
          if (material.endsWith("8 am")) {
            const displayClock = locale === "en" ? "8:00 am" : "08:00";
            expect(text.split(displayClock)).toHaveLength(2);
          }
        }
        if (material.endsWith("8 am")) {
          expect(projected.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
          expect(projected.fhirNext.step[0].component[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
          expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
            timeZone: "UTC", limit: 1 })).toEqual(["2027-01-01T08:00:00+00:00"]);
        }
        expect(current.instruction).toBe(source);
        expect(projected.fhirNext.renderedInstruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
      expect(parsed.input).toBe(source);
      expect(parsed).toStrictEqual(saved);
    }
  );
  it.each([
    { source: "Warm water", actions: ["warm"], polarities: [AdvicePolarity.Affirm] },
    { source: "Do not warm water", actions: ["warm"], polarities: [AdvicePolarity.Negate] },
    { source: "Dissolve half a tablet in 10 mL of water then warm water",
      actions: ["dissolve", "warm"], polarities: [AdvicePolarity.Affirm, AdvicePolarity.Affirm] },
    { source: "Dissolve half a tablet in 10 mL of water then do not warm water",
      actions: ["dissolve", "warm"], polarities: [AdvicePolarity.Affirm, AdvicePolarity.Negate] }
  ])("preserves the actual directive in $source", ({ source, actions, polarities }) => {
    const parsed = parsePublicSig(source), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), current = importCanonicalCourse(input);
      const member = current.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(actions);
      expect(graph.actions.map(action => action.polarity ?? AdvicePolarity.Affirm)).toEqual(polarities);
      const warm = graph.actions[graph.actions.length - 1];
      expect(warm.args.find(arg => arg.role === AdviceArgumentRole.Substance))
        .toMatchObject({ text: "water", conceptId: "water" });
      for (const action of graph.actions)
        expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
      if (actions.length === 1) expect(member.amounts).toBeUndefined();
      else expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 0.5, unit: "tab" });
      expect(current.instruction).toBe(source);
      expect(projectCanonicalCourse(current).fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


describe("fragment recovery respects selected material nominals", () => {
  it.each(["Mix one packet", "Take 1 tablet"])("keeps the measured material of %s", head => {
    const source = `${head} with 120 mL of warm water.`;
    const parsed = parsePublicSig(source), saved = structuredClone(parsed);
    const selected = parseInstructionActions(source);
    expect(selected.map(action => action.predicate.lemma)).toEqual([head.startsWith("Mix") ? "mix" : "take"]);
    const selectedMaterial = selected[0].args.find(argument => argument.role === AdviceArgumentRole.Substance)!;
    expect(selectedMaterial).toMatchObject({ text: "120 mL of warm water", normalized: "warm water",
      quantity: { value: 120, unit: "mL" }, relation: AdviceRelation.With });
    expect(source.slice(selectedMaterial.span!.start, selectedMaterial.span!.end)).toBe(selectedMaterial.text);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), current = importCanonicalCourse(input);
      const members = current.stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.map(action => action.predicate.lemma)).not.toContain("warm");
      const projected = projectCanonicalCourse(current);
      if (head.startsWith("Mix")) {
        expect(actions.map(action => action.predicate.lemma)).toEqual(["mix"]);
        const owner = actions[0], material = owner.args.find(argument => argument.role === AdviceArgumentRole.Substance)!;
        expect(material).toMatchObject({ text: "120 mL of warm water", normalized: "warm water",
          quantity: { value: 120, unit: "mL" }, relation: AdviceRelation.With });
        expect(source.slice(material.span!.start, material.span!.end)).toBe(material.text);
        expect(source.slice(owner.span.start, owner.span.end)).toBe(owner.sourceText);
        expect(owner.args.find(argument => argument.role === AdviceArgumentRole.Theme)?.quantity)
          .toMatchObject({ value: 1, unit: "packet" });
        expect(members[0].amounts).toBeUndefined();
        expect(projected.fhir[0].doseAndRate).toBeUndefined();
      } else {
        expect(members[0].additionalInstructions?.map(instruction => instruction.text))
          .toEqual(["Take with 120 mL of warm water"]);
        expect(members[0].amounts).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        for (const row of [projected.fhir[0], projected.fhirNext.step?.[0]?.component?.[0]])
          expect(row?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      }
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("warm water");
        expect(text).toContain("120");
        expect(text).not.toMatch(/then warm|อุ่นน้ำ/u);
      }
      expect(current.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it.each([
    ["Mix one packet with 10 mL of rinse solution", "mix", "10 mL of rinse solution"],
    ["Rinse with 10 mL of gargle solution", "rinse", "10 mL of gargle solution"]
  ])("retains the registered nominal/action homograph in %s", (source, lemma, nominal) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), current = importCanonicalCourse(input);
      const actions = current.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.map(action => action.predicate.lemma)).toEqual([lemma]);
      const material = actions[0].args.find(argument => argument.role === AdviceArgumentRole.Substance ||
        argument.role === AdviceArgumentRole.Material)!;
      expect(material).toMatchObject({ text: nominal, quantity: { value: 10, unit: "mL" } });
      expect(source.slice(material.span!.start, material.span!.end)).toBe(nominal);
      expect(current.instruction).toBe(source);
      expect(projectCanonicalCourse(current).fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    { source: "Warm water", actions: ["warm"], polarity: AdvicePolarity.Affirm },
    { source: "Mix one packet with 120 mL of water then warm the water.", actions: ["mix", "warm"], polarity: AdvicePolarity.Affirm },
    { source: "Dissolve half a tablet in 10 mL of water; do not warm the water.", actions: ["dissolve", "warm"], polarity: AdvicePolarity.Negate }
  ])("preserves the independent directive in $source", ({ source, actions, polarity }) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), current = importCanonicalCourse(input);
      const frames = current.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(frames.map(frame => frame.predicate.lemma)).toEqual(actions);
      expect(frames[frames.length - 1].polarity ?? AdvicePolarity.Affirm).toBe(polarity);
      for (const frame of frames) expect(source.slice(frame.span.start, frame.span.end)).toBe(frame.sourceText);
      expect(current.instruction).toBe(source);
      expect(projectCanonicalCourse(current).fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it("uses registered lexer aliases without losing nominal or directive source spans", () => {
    const prior = getMedicationLexerLocalePack("en");
    const aliases: Record<string, string> = { measurewith: "with", measureof: "of", kitchenwarm: "warm" };
    registerMedicationLexerLocalePack({ locale: "en", apply(tokens, input) {
      return (prior?.apply(tokens, input) ?? tokens).map((token, index) =>
        ({ ...token, index, canonical: aliases[token.lower] ?? token.canonical }));
    } });
    try {
      for (const [source, expected] of [
        ["Mix one packet measurewith 120 mL measureof kitchenwarm water", ["mix"]],
        ["Mix one packet with 120 mL of water then kitchenwarm water", ["mix", "warm"]]
      ] as const) {
        const parsed = parsePublicSig(source, { locale: "en" });
        for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
          JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const before = structuredClone(input), current = importCanonicalCourse(input);
          const frames = current.stages.flatMap(stage => stage.administrations)
            .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
          expect(frames.map(frame => frame.predicate.lemma)).toEqual(expected);
          const material = frames[0].args.find(argument => argument.role === AdviceArgumentRole.Substance)!;
          expect(material.quantity).toMatchObject({ value: 120, unit: "mL" });
          expect(source.slice(material.span!.start, material.span!.end)).toBe(material.text);
          for (const frame of frames) expect(source.slice(frame.span.start, frame.span.end)).toBe(frame.sourceText);
          expect(current.instruction).toBe(source);
          expect(projectCanonicalCourse(current).fhirNext.renderedInstruction).toBe(source);
          expect(input).toStrictEqual(before);
        }
      }
    } finally {
      registerMedicationLexerLocalePack(prior ?? { locale: "en", apply: tokens => tokens.map((token, index) => ({ ...token, index })) });
    }
  });

  it("preserves independent current wire annotations beside a measured accompaniment", () => {
    const source = "Take 1 tablet with 120 mL of warm water.";
    const note = { url: "urn:example:preparation-note", valueString: "retain current material instructions" };
    const raw: FhirR6DosageInstruction = { renderedInstruction: source, extension: [note],
      step: [{ component: [{ text: source, extension: [note],
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet", code: "tab", system: "http://unitsofmeasure.org" } }]
      }] }] };
    const baseline = structuredClone(raw), native = importCanonicalCourse(raw), wire = projectCanonicalCourse(native);
    for (const input of [raw, native, JSON.parse(JSON.stringify(wire.fhir)), JSON.parse(JSON.stringify(wire.fhirNext))]) {
      const before = structuredClone(input), current = importCanonicalCourse(input), projected = projectCanonicalCourse(current);
      expect(current.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, code: "tab" });
      expect(projected.fhirNext.step?.[0]?.component?.[0]?.extension).toContainEqual(note);
      expect(projected.fhir[0].extension).toContainEqual(note);
      expect(current.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(wire.fhirNext.extension).toContainEqual(note);
    expect(raw).toStrictEqual(baseline);
  });
});


describe("qualitative material prefixes retain action ownership", () => {
  type Case = { source: string; actions: string[]; material?: string; value?: number;
    qualitative?: string; packet?: boolean; negative?: boolean; bare?: boolean };
  const cases: Case[] = [
    { source: "Mix a little warm water.", actions: ["mix"], material: "warm water", qualitative: "a little", bare: true },
    { source: "Mix a small amount of warm water.", actions: ["mix"], material: "warm water", qualitative: "a small amount", bare: true },
    { source: "Combine a little warm water.", actions: ["mix"], material: "warm water", qualitative: "a little", bare: true },
    { source: "Mix a little water.", actions: ["mix"], material: "water", qualitative: "a little", bare: true },
    { source: "Mix a little water then warm the water.", actions: ["mix", "warm"], material: "water", qualitative: "a little", bare: true },
    { source: "Mix a small amount of water; do not warm the water.", actions: ["mix", "warm"], material: "water", qualitative: "a small amount", bare: true, negative: true },
    { source: "Mix a little water. Warm the water.", actions: ["mix", "warm"], material: "water", qualitative: "a little", bare: true },
    { source: "Mix with a small amount of warm water.", actions: ["mix"], material: "warm water", qualitative: "a small amount" },
    { source: "Mix one packet with a small amount of warm water.", actions: ["mix"], material: "warm water", qualitative: "a small amount", packet: true },
    { source: "Mix one packet with a little warm water.", actions: ["mix"], material: "warm water", qualitative: "a little", packet: true },
    { source: "Mix one packet with a small amount of water.", actions: ["mix"], material: "water", qualitative: "a small amount", packet: true },
    { source: "Mix one packet with 120 mL of warm water.", actions: ["mix"], material: "120 mL of warm water", value: 120, packet: true },
    { source: "Mix one packet with 10 mL of rinse solution", actions: ["mix"], material: "10 mL of rinse solution", value: 10, packet: true },
    { source: "Warm water", actions: ["warm"] },
    { source: "Mix one packet with a small amount of water then warm the water.", actions: ["mix", "warm"], material: "water", qualitative: "a small amount", packet: true },
    { source: "Mix one packet with a small amount of water; do not warm the water.", actions: ["mix", "warm"], material: "water", qualitative: "a small amount", packet: true, negative: true }
  ];
  const expectFrames = (fixture: Case, actions: AdviceFrame[]) => {
    expect(actions.map(action => action.predicate.lemma)).toEqual(fixture.actions);
    if (fixture.material) {
      const material = actions[0].args.find(argument => argument.role === AdviceArgumentRole.Substance ||
        argument.role === AdviceArgumentRole.Material)!;
      expect(material.text).toBe(fixture.material);
      expect(material.relation).toBe(fixture.bare ? undefined : AdviceRelation.With);
      expect(fixture.source.slice(material.span!.start, material.span!.end)).toBe(fixture.material);
      if (fixture.value === undefined) {
        expect(material.conceptId).toBe("water");
        expect(material.quantity).toBeUndefined();
      } else expect(material.quantity).toMatchObject({ value: fixture.value, unit: "mL" });
    }
    if (fixture.qualitative) {
      const amount = actions[0].args.find(argument => argument.role === AdviceArgumentRole.Amount)!;
      expect(amount).toMatchObject({ conceptId: "small_amount", text: fixture.qualitative });
      expect(amount.relation).toBe(fixture.bare ? undefined : AdviceRelation.With);
      expect(amount.quantity).toBeUndefined();
      expect(fixture.source.slice(amount.span!.start, amount.span!.end)).toBe(fixture.qualitative);
    }
    const theme = actions[0].args.find(argument => argument.role === AdviceArgumentRole.Theme);
    if (fixture.packet) expect(theme?.quantity).toMatchObject({ value: 1, unit: "packet" });
    else expect(theme).toBeUndefined();
    if (fixture.actions[fixture.actions.length - 1] === "warm")
      expect(actions[actions.length - 1].polarity ?? AdvicePolarity.Affirm)
        .toBe(fixture.negative ? AdvicePolarity.Negate : AdvicePolarity.Affirm);
    for (const frame of actions)
      expect(fixture.source.slice(frame.span.start, frame.span.end)).toBe(frame.sourceText);
  };

  it.each(cases)("keeps typed material and genuine directives in $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = structuredClone(parsed);
    expectFrames(fixture, parseInstructionActions(fixture.source));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), current = importCanonicalCourse(input);
      const members = current.stages.flatMap(stage => stage.administrations);
      expectFrames(fixture, members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []));
      expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
      const projected = projectCanonicalCourse(current);
      expect(projected.fhir[0].doseAndRate).toBeUndefined();
      expect(projected.fhirNext.step?.[0]?.component?.[0]?.doseAndRate).toBeUndefined();
      if (fixture.actions.length === 1 && fixture.qualitative) {
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(english).toContain("a small amount");
        expect(english).not.toMatch(/then warm/iu);
        if (fixture.material === "warm water") expect(thai).toContain("warm water");
        expect(thai).not.toContain("อุ่นน้ำ");
      }
      expect(current.instruction).toBe(fixture.source);
      expect(projected.fhirNext.renderedInstruction).toBe(fixture.source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });

  it("uses registered aliases without absorbing a separate directive", () => {
    const prior = getMedicationLexerLocalePack("en");
    const aliases: Record<string, string> = { measurewith: "with", measureof: "of", kitchenwarm: "warm" };
    registerMedicationLexerLocalePack({ locale: "en", apply(tokens, input) {
      return (prior?.apply(tokens, input) ?? tokens).map((token, index) =>
        ({ ...token, index, canonical: aliases[token.lower] ?? token.canonical }));
    } });
    try {
      const fixtures: Case[] = [
        { source: "Combine a small amount measureof kitchenwarm water", actions: ["mix"], material: "kitchenwarm water", qualitative: "a small amount", bare: true },
        { source: "Combine a little water then kitchenwarm water", actions: ["mix", "warm"], material: "water", qualitative: "a little", bare: true },
        { source: "Mix one packet measurewith a small amount measureof kitchenwarm water", actions: ["mix"], material: "kitchenwarm water", qualitative: "a small amount", packet: true },
        { source: "Mix one packet with a small amount of water then kitchenwarm water", actions: ["mix", "warm"], material: "water", qualitative: "a small amount", packet: true }
      ];
      for (const fixture of fixtures) {
        const parsed = parsePublicSig(fixture.source, { locale: "en" }), saved = structuredClone(parsed);
        expectFrames(fixture, parseInstructionActions(fixture.source, 0, { locale: "en" }));
        for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
          JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const before = structuredClone(input), current = importCanonicalCourse(input);
          const members = current.stages.flatMap(stage => stage.administrations);
          expectFrames(fixture, members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []));
          expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
          expect(current.instruction).toBe(fixture.source);
          expect(projectCanonicalCourse(current).fhirNext.renderedInstruction).toBe(fixture.source);
          expect(input).toStrictEqual(before);
        }
        expect(parsed).toStrictEqual(saved);
      }
    } finally {
      registerMedicationLexerLocalePack(prior ?? { locale: "en", apply: tokens => tokens.map((token, index) => ({ ...token, index })) });
    }
  });
});


describe("qualitative Dissolve vehicles retain the medication amount", () => {
  type Case = { source: string; qualifier: string; material: string; actions: string[];
    clock?: boolean; beforeUse?: boolean; negative?: boolean };
  const check = (fixture: Case, actions: AdviceFrame[]) => {
    expect(actions.map(action => action.predicate.lemma)).toEqual(fixture.actions);
    const frame = actions[0];
    const theme = frame.args.find(argument => argument.role === AdviceArgumentRole.Theme)!;
    expect(theme).toMatchObject({ text: "half a tablet", quantity: { value: 0.5, unit: "tab" } });
    expect(fixture.source.slice(theme.span!.start, theme.span!.end)).toBe("half a tablet");
    const material = frame.args.find(argument => argument.role === AdviceArgumentRole.Substance)!;
    expect(material).toMatchObject({ text: fixture.material, conceptId: "water", relation: AdviceRelation.In });
    expect(material.quantity).toBeUndefined();
    expect(fixture.source.slice(material.span!.start, material.span!.end)).toBe(fixture.material);
    const qualitative = frame.args.find(argument => argument.role === AdviceArgumentRole.Amount &&
      argument.conceptId === "small_amount")!;
    expect(qualitative).toMatchObject({ text: fixture.qualifier, relation: AdviceRelation.In });
    expect(qualitative.quantity).toBeUndefined();
    expect(fixture.source.slice(qualitative.span!.start, qualitative.span!.end)).toBe(fixture.qualifier);
    expect(frame.args.filter(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity))
      .toEqual([expect.objectContaining({ text: "half a tablet", quantity: { value: 0.5, unit: "tab" } })]);
    if (fixture.clock) expect(frame.args.find(argument => argument.role === AdviceArgumentRole.Time))
      .toMatchObject({ text: "8 am", normalized: "08:00:00" });
    if (fixture.beforeUse) expect(frame.args.find(argument => argument.role === AdviceArgumentRole.Activity))
      .toMatchObject({ text: "use", conceptId: "use", relation: AdviceRelation.Before });
    if (fixture.negative) expect(actions[actions.length - 1].polarity).toBe(AdvicePolarity.Negate);
    for (const action of actions)
      expect(fixture.source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
  };
  const checkCurrentViews = (fixture: Case) => {
    const parsed = parsePublicSig(fixture.source), saved = structuredClone(parsed);
    check(fixture, parseInstructionActions(fixture.source));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      check(fixture, members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []));
      expect(members.flatMap(member => member.amounts ?? []))
        .toEqual([expect.objectContaining({ quantity: expect.objectContaining({ value: 0.5, unit: "tab" }) })]);
      const projected = projectCanonicalCourse(course);
      for (const row of [projected.fhir[0], projected.fhirNext.step?.[0]?.component?.[0]]) {
        expect(row?.doseAndRate).toHaveLength(1);
        expect(row?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 0.5, unit: "tab" });
      }
      if (fixture.actions.length === 1) {
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(english).toContain("a small amount");
        expect(english).toContain("0.5");
        expect(thai).toContain("เล็กน้อย");
        expect(thai).toContain("0.5");
        expect(english).not.toMatch(/then warm/iu);
        expect(thai).not.toMatch(/จากนั้น.*อุ่น/u);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(projected.fhirNext.renderedInstruction).toBe(fixture.source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  };

  it.each<Case>([
    { source: "Dissolve half a tablet in a small amount of warm water at 8 am.", qualifier: "a small amount", material: "warm water", actions: ["dissolve"], clock: true },
    { source: "Dissolve half a tablet in a little warm water.", qualifier: "a little", material: "warm water", actions: ["dissolve"] },
    { source: "Dissolve half a tablet in a small amount of warm water before use.", qualifier: "a small amount", material: "warm water", actions: ["dissolve"], beforeUse: true },
    { source: "Let dissolve half a tablet in a small amount of warm water.", qualifier: "a small amount", material: "warm water", actions: ["dissolve"] },
    { source: "Dissolve half a tablet in a small amount of water then warm the water.", qualifier: "a small amount", material: "water", actions: ["dissolve", "warm"] },
    { source: "Dissolve half a tablet in a little water; do not warm the water.", qualifier: "a little", material: "water", actions: ["dissolve", "warm"], negative: true }
  ])("keeps medication, vehicle and actual directives separate in $source", checkCurrentViews);

  it("uses the registered semantic Amount and action aliases without new spellings", () => {
    const original = getMedicationLexerLocalePack("en");
    const aliases: Record<string, string> = { clinicportion: "small_amount", kitchenwarm: "warm" };
    registerMedicationLexerLocalePack({ locale: "en", apply(tokens, input) {
      return (original?.apply(tokens, input) ?? tokens).map((token, index) =>
        ({ ...token, index, canonical: aliases[token.lower] ?? token.canonical }));
    } });
    try {
      checkCurrentViews({ source: "Dissolve half a tablet in clinicportion of kitchenwarm water.",
        qualifier: "clinicportion", material: "kitchenwarm water", actions: ["dissolve"] });
    } finally {
      registerMedicationLexerLocalePack(original ?? { locale: "en", apply: tokens => tokens.map((token, index) => ({ ...token, index })) });
    }
  });

  it("preserves independently supplied current dose, source and unknown annotations", () => {
    const source = "Dissolve half a tablet in a small amount of warm water.";
    const note = { url: "urn:example:dissolve-current-note", valueString: "Keep the supplied preparation and quantity" };
    const raw = { renderedInstruction: source, extension: [note], step: [{ component: [{ text: source,
      extension: [note], doseAndRate: [{ doseQuantity: { value: 0.5, unit: "tab", extension: [note] } }] }] }] };
    const saved = structuredClone(raw), native = importCanonicalCourse(raw), initial = projectCanonicalCourse(native);
    for (const input of [raw, native, JSON.parse(JSON.stringify(initial.fhir)), JSON.parse(JSON.stringify(initial.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      expect(course.instruction).toBe(source);
      expect(projected.fhirNext.renderedInstruction).toBe(source);
      for (const row of [projected.fhir[0], projected.fhirNext.step?.[0]?.component?.[0]]) {
        expect(row?.extension).toContainEqual(note);
        expect(row?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 0.5, unit: "tab" });
        expect(row?.doseAndRate?.[0]?.doseQuantity?.extension).toContainEqual(note);
      }
      expect(input).toStrictEqual(before);
    }
    expect(initial.fhirNext.extension).toContainEqual(note);
    expect(raw).toStrictEqual(saved);
  });
});


describe("Rinse qualitative material ownership", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

  it.each([
    { source: "Rinse with a small amount of warm water.", nominal: "a small amount of warm water" },
    { source: "Rinse the mouth with a little warm water for 30 seconds.", nominal: "a little warm water", duration: true, site: true },
    { source: "Rinse with a small amount of warm water at 8 am.", nominal: "a small amount of warm water", clock: true },
    { source: "Rinse off with a little warm water.", nominal: "a little warm water" }
  ])("retains the whole qualitative nominal in $source", ({ source, nominal, duration, site, clock }) => {
    expect(parseInstructionActions(source).map(action => action.predicate.lemma)).toEqual(["rinse"]);
    const parsed = parsePublicSig(source), parsedBefore = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const graphs = members.map(member => member.syntax!.instructionGraph!);
      const actions = graphs.flatMap(graph => graph.actions);
      expect(actions.map(action => action.predicate.lemma)).toEqual(["rinse"]);
      const rinse = actions[0], material = rinse.args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
      expect(material).toMatchObject({ text: nominal, relation: AdviceRelation.With,
        span: { start: source.indexOf(nominal), end: source.indexOf(nominal) + nominal.length } });
      expect(source.slice(material.span!.start, material.span!.end)).toBe(nominal);
      expect(material.quantity).toBeUndefined();
      expect(rinse.args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
      if (duration) {
        const elapsed = rinse.args.find(arg => arg.role === AdviceArgumentRole.Duration)!;
        expect(elapsed.quantity).toMatchObject({ value: 30, unit: "s" });
        expect(source.slice(elapsed.span!.start, elapsed.span!.end)).toBe(elapsed.text);
        expect(material.span!.end).toBeLessThan(elapsed.span!.start);
      }
      if (site) expect(rinse.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site,
        text: expect.stringMatching(/mouth/i) }));
      if (clock) expect(rinse.args.filter(arg => arg.role === AdviceArgumentRole.Time))
        .toEqual([expect.objectContaining({ normalized: expect.stringMatching(/^08:00(?::00)?$/), relation: AdviceRelation.On })]);
      expect(members.every(member => !member.amounts?.length)).toBe(true);
      expect(projectCanonicalCourse(course).fhir.every(row => !row.doseAndRate?.length)).toBe(true);
      expect(course.instruction).toBe(source);
      expect(graphs.every(graph => graph.sourceText === source)).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(nominal);
      // This whole nominal has no registered Thai compound; keep its qualifiers.
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain("warm water");
      expect(thai).toMatch(/small amount|little/);
      expect(input).toStrictEqual(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(parsed).toStrictEqual(parsedBefore);
  });

  it.each([
    ["Rinse with 15 mL of warm water for 30 seconds.", "15 mL of warm water", 15],
    ["Rinse with water for 30 seconds.", "water", undefined]
  ] as const)("preserves the existing material and elapsed duration in %s", (source, nominal, value) => {
    const parsed = parsePublicSig(source), parsedBefore = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member => member.syntax!.instructionGraph!.actions));
      expect(actions.map(action => action.predicate.lemma)).toEqual(["rinse"]);
      const material = actions[0].args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
      expect(material).toMatchObject({ text: nominal, relation: AdviceRelation.With });
      expect(source.slice(material.span!.start, material.span!.end)).toBe(nominal);
      if (value === undefined) expect(material.quantity).toBeUndefined();
      else expect(material.quantity).toMatchObject({ value, unit: "mL" });
      expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
        .toMatchObject({ value: 30, unit: "s" });
      expect(course.instruction).toBe(source);
      expect(projectCanonicalCourse(course).fhir.every(row => !row.doseAndRate?.length)).toBe(true);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(parsedBefore);
  });

  it.each([
    ["Rinse with water then warm the bottle.", ["rinse", "warm"], AdvicePolarity.Affirm],
    ["Rinse with water then do not warm the bottle.", ["rinse", "warm"], AdvicePolarity.Negate],
    ["Rinse with water for 30 seconds then warm the bottle for 30 seconds.", ["rinse", "warm"], AdvicePolarity.Affirm],
    ["Rinse with water for 30 seconds then do not warm the bottle for 30 seconds.", ["rinse", "warm"], AdvicePolarity.Negate],
    ["Warm the bottle.", ["warm"], AdvicePolarity.Affirm],
    ["Do not warm the bottle.", ["warm"], AdvicePolarity.Negate]
  ] as const)("keeps the actual directive boundary in %s", (source, expected, polarity) => {
    expect(parseInstructionActions(source).map(action => action.predicate.lemma)).toEqual(expected);
    const parsed = parsePublicSig(source), parsedBefore = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member => member.syntax!.instructionGraph!.actions));
      expect(actions.map(action => action.predicate.lemma)).toEqual(expected);
      expect(actions.find(action => action.predicate.lemma === "warm")?.polarity ?? AdvicePolarity.Affirm).toBe(polarity);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(parsedBefore);
  });

  it.each(["r5", "r6"] as const)("retains an independent current %s whole nominal and unknown annotation", version => {
    const source = "Rinse with a small amount of warm water.", nominal = "a small amount of warm water";
    const note: FhirExtension = { url: "urn:clinic:rinse-note", valueString: "Retain current rinse directions." };
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "rinse", semanticClass: "cleanse" },
      args: [{ role: AdviceArgumentRole.Substance, text: nominal, normalized: nominal, relation: AdviceRelation.With,
        span: { start: source.indexOf(nominal), end: source.indexOf(nominal) + nominal.length } }],
      sourceText: source.slice(0, -1), span: { start: 0, end: source.length - 1 }, relation: AdviceRelation.With
    }] };
    const row = { text: source, method: { text: "Rinse" }, extension: [buildInstructionGraphExtension(graph)!, note] };
    const input = version === "r5" ? [row] : { renderedInstruction: source, step: [{ component: [row] }] };
    const before = structuredClone(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
    const selected = course.stages[0].administrations[0].syntax!.instructionGraph!;
    expect(selected.sourceText).toBe(source);
    expect(selected.actions.map(action => action.predicate.lemma)).toEqual(["rinse"]);
    expect(selected.actions[0].args).toContainEqual(expect.objectContaining({ text: nominal, relation: AdviceRelation.With }));
    for (const retained of [projected.fhir[0], projected.fhirNext.step?.[0]?.component?.[0]]) {
      expect(retained?.extension).toContainEqual(note);
      expect(retained?.doseAndRate).toBeUndefined();
    }
    expect(course.instruction).toBe(source);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(nominal);
    expect(input).toStrictEqual(before);
  });
});


describe("registered qualitative material continuations", () => {
  it.each([
    { source: "Rinse mouth with a small amount of warm water at 8am.", lemma: "rinse_mouth", role: AdviceArgumentRole.Substance, material: "a small amount of warm water" },
    { source: "Rinse your mouth with a little warm water at 8am.", lemma: "rinse_mouth", role: AdviceArgumentRole.Substance, material: "a little warm water" },
    { source: "Dilute 10 mL with a small amount of warm water at 8am.", lemma: "dilute", role: AdviceArgumentRole.Destination, material: "a small amount of warm water" },
    { source: "Wash the wound with a small amount of warm water at 8am.", lemma: "wash", role: AdviceArgumentRole.Substance, material: "a small amount of warm water" },
    { source: "Rinse mouth at 8am with a little warm water.", lemma: "rinse_mouth", role: AdviceArgumentRole.Substance, material: "a little warm water" },
    { source: "Dilute 10 mL at 8am with a little warm water.", lemma: "dilute", role: AdviceArgumentRole.Destination, material: "a little warm water" },
    { source: "Wash the wound at 8am with a little warm water.", lemma: "wash", role: AdviceArgumentRole.Substance, material: "a little warm water" }
  ])("retains the complete selected material and its clock: $source", ({ source, lemma, role, material }) => {
    const actions = parseInstructionActions(source);
    expect(actions.map(action => action.predicate.lemma)).toEqual([lemma]);
    const action = actions[0];
    expect(action.sourceText).toBe(source.slice(0, -1));
    const companion = action.args.find(argument => argument.role === role && argument.relation === AdviceRelation.With);
    expect(companion).toMatchObject({ text: material });
    expect(companion?.quantity).toBeUndefined();
    expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "08:00:00" }));
    if (lemma === "dilute") {
      expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" } }));
    } else {
      expect(action.args.filter(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity)).toEqual([]);
    }
    if (lemma === "wash") expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site, conceptId: "wound" }));
    const parsed = parsePublicSig(source, { locale: "en" });
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(parsed.meta.canonical.clauses.every(clause => clause.dose === undefined)).toBe(true);
    expect(parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
      .some(frame => frame.predicate.lemma === "warm")).toBe(false);
    const inputs = [importCanonicalCourse(parsed), JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
    for (const input of inputs) {
      const before = structuredClone(input);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview).toContain(material);
        expect(preview).not.toMatch(/then warm|จากนั้นอุ่น/u);
      }
      expect(input).toEqual(before);
    }
  });

  it.each([
    { source: "Rinse mouth with a little warm water for 30 seconds at 8am.", material: "a little warm water" },
    { source: "Rinse mouth with warm water for 30 seconds at 8am.", material: "warm water" },
    { source: "Rinse mouth with a little warm water at 8am for 30 seconds.", material: "a little warm water" }
  ])("keeps the complete material, duration and exact clock: $source", ({ source, material }) => {
    const actions = parseInstructionActions(source);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth"]);
    expect(actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Substance, text: material, relation: AdviceRelation.With }),
      expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" } }),
      expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "08:00:00" })
    ]));
    expect(actions[0].args.filter(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity)).toEqual([]);
    const parsed = parsePublicSig(source, { locale: "en" });
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [importCanonicalCourse(parsed), JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview).toContain(material);
        expect(preview).toContain("08:00");
        expect(preview).toContain("30");
        expect(preview).not.toMatch(/then warm|in the morning|จากนั้นอุ่น/u);
      }
      expect(input).toEqual(before);
    }
  });

  it.each([
    "Rinse mouth with warm water for 30 seconds at 8am if instructed.",
    "Rinse mouth with warm water at 8am for 30 seconds if instructed.",
    "Rinse mouth with warm water for 30 seconds at 8am if pain persists for 2 hours.",
    "Rinse mouth with warm water at 8am for 30 seconds if pain persists for 2 hours."
  ])("keeps a later condition outside the duration and exact clock: %s", source => {
    const parsed = parsePublicSig(source, { locale: "en" });
    for (const input of [importCanonicalCourse(parsed), JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), current = importCanonicalCourse(input);
      const graphs = current.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
      expect(graphs).toHaveLength(1);
      const graph = graphs[0], frame = graph.actions[0];
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth"]);
      expect(frame.sourceText).toBe(source.slice(0, source.indexOf(" if ")));
      expect(frame.args.filter(argument => argument.role === AdviceArgumentRole.Duration)).toEqual([
        expect.objectContaining({ text: "for 30 seconds", quantity: { value: 30, unit: "s" } })
      ]);
      expect(frame.args.filter(argument => argument.role === AdviceArgumentRole.Time)).toEqual([
        expect.objectContaining({ text: "8am", normalized: "08:00:00", relation: AdviceRelation.On })
      ]);
      const conditions = graph.relations?.filter(relation => relation.kind === AdviceRelation.If);
      expect(conditions).toEqual([expect.objectContaining({
        text: source.slice(source.indexOf("if "), -1), toActionIndex: 0
      })]);
      expect(conditions?.[0].fromActionIndex).toBeUndefined();
      for (const argument of frame.args) {
        if (argument.span) expect(argument.span.end).toBeLessThanOrEqual(frame.span!.end);
      }
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview).toContain("08:00");
        expect(preview).toContain("30");
        expect(preview.match(/if instructed|if pain persists for 2 hours/gu)).toHaveLength(1);
      }
      expect(current.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });

  it.each([
    "Rinse mouth with warm water for 30 seconds at 8am or at 10am.",
    "Rinse mouth with warm water at 8am or at 10am for 30 seconds.",
    "Rinse mouth with warm water for 30 seconds at 8am and at 10am.",
    "Rinse mouth with warm water at 8am and at 10am for 30 seconds."
  ])("retains the complete temporal coordination beside its duration: %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [importCanonicalCourse(parsed), JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const current = importCanonicalCourse(input);
      const frames = current.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(frames.map(frame => frame.predicate.lemma)).toEqual(["rinse_mouth"]);
      const times = frames[0].args.filter(argument => argument.role === AdviceArgumentRole.Time);
      if (source.includes(" or ")) expect(times).toEqual([
        expect.objectContaining({ text: "8am or at 10am", relation: AdviceRelation.On })
      ]);
      else expect(times.map(argument => argument.normalized)).toEqual(["08:00:00", "10:00:00"]);
      expect(frames[0].args.filter(argument => argument.role === AdviceArgumentRole.Duration)).toEqual([
        expect.objectContaining({ quantity: { value: 30, unit: "s" } })
      ]);
    }
  });

  it("retains the licensed activity after a complete selected duration", () => {
    const source = "Rinse mouth with warm water for 30 seconds before taking medication.";
    const frame = parseInstructionActions(source)[0];
    expect(frame.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Activity, conceptId: "medication-administration", relation: AdviceRelation.Before
    }));
    expect(frame.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
    }));
  });

  it.each([
    ["Rinse mouth with a little water; then warm water at 9am.", "rinse_mouth", AdvicePolarity.Affirm],
    ["Dilute 10 mL with a small amount of water; do not warm water.", "dilute", AdvicePolarity.Negate],
    ["Wash the wound with a little water. Warm water at 9am.", "wash", AdvicePolarity.Affirm]
  ])("retains a separate complete heating directive: %s", (source, lemma, polarity) => {
    const actions = parseInstructionActions(source);
    expect(actions.map(action => action.predicate.lemma)).toEqual([lemma, "warm"]);
    expect(actions[1].polarity ?? AdvicePolarity.Affirm).toBe(polarity);
    expect(actions[1].args).toContainEqual(expect.objectContaining({ conceptId: "water" }));
  });
});


describe("selected temporal activity and result condition boundaries", () => {
  it.each([
    { source: "Rinse mouth with warm water for 30 seconds before taking medication if instructed.", lemma: "rinse_mouth", role: AdviceArgumentRole.Activity, text: "taking medication", relation: AdviceRelation.Before, concept: "medication-administration", duration: true, conditional: true },
    { source: "Rinse mouth with warm water for 30 seconds before taking medication.", lemma: "rinse_mouth", role: AdviceArgumentRole.Activity, text: "taking medication", relation: AdviceRelation.Before, concept: "medication-administration", duration: true },
    { source: "Rinse mouth with warm water until clear if instructed.", lemma: "rinse_mouth", role: AdviceArgumentRole.Result, text: "clear", relation: AdviceRelation.Until, conditional: true },
    { source: "Rinse mouth with warm water until clear.", lemma: "rinse_mouth", role: AdviceArgumentRole.Result, text: "clear", relation: AdviceRelation.Until },
    { source: "Do not eat until you can swallow normally.", lemma: "eat-food", role: AdviceArgumentRole.Object, text: "you can swallow normally", relation: AdviceRelation.Until, frameRelation: true },
    { source: "Dilute with water to 10 mL until clear if instructed.", lemma: "dilute", role: AdviceArgumentRole.Result, text: "clear", relation: AdviceRelation.Until, conditional: true },
    { source: "Dilute with water to 10 mL until clear.", lemma: "dilute", role: AdviceArgumentRole.Result, text: "clear", relation: AdviceRelation.Until }
  ])("keeps the selected complement separate from a condition: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), original = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const graphs = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
      expect(graphs).toHaveLength(1);
      const graph = graphs[0], frame = graph.actions[0];
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual([fixture.lemma]);
      const argumentsOfRole = frame.args.filter(argument => argument.role === fixture.role &&
        (fixture.frameRelation ? frame.relation === fixture.relation : argument.relation === fixture.relation));
      expect(argumentsOfRole).toHaveLength(1);
      expect(argumentsOfRole[0].text).toBe(fixture.text);
      if (fixture.concept) {
        expect(argumentsOfRole[0].conceptId).toBe(fixture.concept);
        expect(argumentsOfRole[0].span).toEqual({ start: fixture.source.indexOf(fixture.text),
          end: fixture.source.indexOf(fixture.text) + fixture.text.length });
      }
      if (fixture.duration) expect(frame.args.filter(argument => argument.role === AdviceArgumentRole.Duration))
        .toEqual([expect.objectContaining({ text: "for 30 seconds", quantity: { value: 30, unit: "s" } })]);
      expect(frame.sourceText).toBe(fixture.conditional
        ? fixture.source.slice(0, fixture.source.indexOf(" if ")) : fixture.source.slice(0, -1));
      const conditions = graph.relations?.filter(relation => relation.kind === AdviceRelation.If) ?? [];
      if (fixture.conditional) {
        expect(conditions).toEqual([expect.objectContaining({ text: "if instructed", toActionIndex: 0 })]);
        expect(conditions[0].fromActionIndex).toBeUndefined();
      } else expect(conditions).toEqual([]);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview.match(/if instructed/gu) ?? []).toHaveLength(fixture.conditional ? 1 : 0);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(projectCanonicalCourse(course).fhirNext.renderedInstruction).toBe(fixture.source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});


describe("typed action locale complements", () => {
  it.each([
    ["Mons", "mon", "Mondays"], ["Mondays", "mon", "Mondays"], ["Mon", "mon", "Monday"],
    ["Weds", "wed", "Wednesdays"], ["Fris", "fri", "Fridays"], ["Sats", "sat", "Saturdays"],
    ["Suns", "sun", "Sundays"], ["Tues", "tue", "Tuesday"], ["Thurs", "thu", "Thursday"]
  ])("retains registered recurrence in %s", (text, normalized, label) => {
    const frame: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "chew", display: "Chew", realizer: "relation-duration" },
      sourceText: "Chew on " + text, span: { start: 0, end: 12 }, args: [
        { role: AdviceArgumentRole.Time, text, normalized, relation: AdviceRelation.On }
      ] };
    expect(realizeInstructionAction(frame, "en")).toBe("Chew on " + label);
    frame.args[0].i18n = { en: "the clinic's selected day" };
    expect(realizeInstructionAction(frame, "en")).toContain("the clinic's selected day");
  });
  it.each([false, true])("keeps a quantified chew action's manner (present %s)", manner => {
    const source = "Chew 2 tablets" + (manner ? " slowly" : "");
    const frame: AdviceFrame = { force: AdviceForce.Instruction,
      predicate: { lemma: "chew", display: "Chew", i18n: { th: "เคี้ยว" }, realizer: "relation-duration" },
      sourceText: source, span: { start: 0, end: source.length }, args: [
        { role: AdviceArgumentRole.Amount, text: "2 tablets", quantity: { value: 2, unit: "tab" } },
        ...(manner ? [{ role: AdviceArgumentRole.Manner, text: "slowly", i18n: { th: "อย่างช้าๆ" } }] : [])
      ] };
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [frame] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    const projected = projectCanonicalCourse(importCanonicalCourse([row]));
    for (const input of [[row], importCanonicalCourse([row]), JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = structuredClone(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(source);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("เคี้ยว 2 เม็ด" + (manner ? "อย่างช้าๆ" : ""));
      expect(input).toStrictEqual(before);
    }
    expect(realizeInstructionAction(frame, "en")).toBe(source);
    expect(realizeInstructionGraph(graph, "th")).toContain("เคี้ยว 2 เม็ด" + (manner ? "อย่างช้าๆ" : ""));
  });
});


describe("review semantic action relations and resolved site counts", () => {
  it.each([
    [AdviceRelation.Then, 0, 1], [AdviceRelation.Before, 0, 1], [AdviceRelation.After, 1, 0]
  ] as const)(
    "retains a complete technique for a linked %s action edge (%s to %s)", (kind, fromActionIndex, toActionIndex) => {
      const actions = parseInstructionActions("Swish 10 mL then spit out");
      const clause = { instructionGraph: { actions, relations: [{ kind, fromActionIndex, toActionIndex }] } };
      const before = JSON.stringify(clause);
      expect(instructionGraphAdministrationTechnique(clause)?.route?.coding)
        .toContainEqual(expect.objectContaining({ code: "SWISHSPIT" }));
      const restored = parseInstructionGraphExtension([buildInstructionGraphExtension(clause.instructionGraph)!])!;
      expect(instructionGraphAdministrationTechnique({ instructionGraph: restored })?.route?.coding)
        .toContainEqual(expect.objectContaining({ code: "SWISHSPIT" }));
      expect(JSON.stringify(clause)).toBe(before);
    });

  it.each([AdviceRelation.Before, AdviceRelation.After, AdviceRelation.If, AdviceRelation.Unless])(
    "keeps an external %s condition ineligible for unconditional technique coding", kind => {
      const actions = parseInstructionActions("Swish 10 mL then spit out");
      expect(instructionGraphAdministrationTechnique({ instructionGraph: { actions,
        relations: [{ kind, toActionIndex: 1, text: `${kind} instructed` }] } })).toBeUndefined();
    });

  it("does not select an ordered technique with a negated or optional component", () => {
    for (const qualifier of [{ polarity: AdvicePolarity.Negate }, { modality: AdviceModality.May }]) {
      const actions = parseInstructionActions("Swish 10 mL then spit out");
      actions[1] = { ...actions[1], ...qualifier };
      expect(instructionGraphAdministrationTechnique({ instructionGraph: { actions,
        relations: [{ kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 1 }] } })).toBeUndefined();
    }
  });

  it("attaches chained postposed conditions to the same action through the locale provider", () => {
    const source = "Swallow 1 tablet if awake unless vomiting";
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: parseInstructionActions("Swallow 1 tablet"), relations: [
        { kind: AdviceRelation.If, toActionIndex: 0, text: "if awake", span: { start: 17, end: 25 } },
        { kind: AdviceRelation.Unless, toActionIndex: 0, text: "unless vomiting", span: { start: 26, end: source.length } }
      ] };
    const before = JSON.stringify(graph);
    const restored = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
    for (const candidate of [graph, restored]) {
      expect(realizeInstructionGraph(candidate, "en")).toBe(source);
      expect(realizeInstructionGraph(candidate, "th")).toBe("กลืน 1 เม็ด if awake เว้นแต่อาเจียน");
      const single = { ...candidate, relations: candidate.relations!.slice(0, 1) };
      expect(realizeInstructionGraph(single, "en")).toBe("Swallow 1 tablet if awake");
    }
    const stock = getInstructionActionLocaleAdapter("en"), joined: string[] = [];
    registerInstructionActionLocaleAdapter({ ...stock, postposedCondition(text) {
      joined.push(text); return ` [${text}]`;
    } });
    try {
      expect(realizeInstructionGraph(graph, "en")).toBe("Swallow 1 tablet [if awake] [unless vomiting]");
      expect(joined).toEqual(["if awake", "unless vomiting"]);
    } finally { registerInstructionActionLocaleAdapter(stock); }
    expect(JSON.stringify(graph)).toBe(before);
  });

  it("keeps a following action's antecedent separate from the prior postposed condition", () => {
    const source = "Swallow 1 tablet if awake; unless vomiting drink water";
    const swallow = parseInstructionActions("Swallow 1 tablet")[0];
    const drink = parseInstructionActions("drink water")[0];
    const offset = source.indexOf("drink water");
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: [swallow, { ...drink, span: { start: offset, end: source.length },
        args: drink.args.map(arg => ({ ...arg, span: arg.span ? { start: arg.span.start + offset, end: arg.span.end + offset } : undefined })) }],
      relations: [
        { kind: AdviceRelation.If, toActionIndex: 0, text: "if awake", span: { start: 17, end: 25 } },
        { kind: AdviceRelation.Unless, toActionIndex: 1, text: "unless vomiting", span: { start: 27, end: offset - 1 } }
      ] };
    expect(realizeInstructionGraph(graph, "en")).toMatch(/Swallow 1 tablet if awake; unless vomiting,? drink water/u);
  });

  it.each([["both ear canals", 2], ["ear canal", undefined]] as const)(
    "retains the registered target count from semantic proposal %s", (site, count) => {
      const source = "medicate selected locations";
      const parsed = parsePublicSig(source, {
        instructionActionMap: { sitecare: { code: "sitecare", semanticClass: "administration", display: "Treat", procedural: true } },
        instructionSemanticResolvers: request => ({ actions: [{ action: "sitecare",
          range: { start: 0, end: request.sourceText.length },
          args: [{ role: "site", concept: site, range: { start: 9, end: request.sourceText.length } }] }] })
      });
      const original = parsed.meta.canonical.clauses[0].instructionGraph!;
      const graphs = [original,
        parseInstructionGraphExtension([buildInstructionGraphExtension(original)!])!,
        fromFhirDosage(JSON.parse(JSON.stringify(parsed.fhir[0]))).meta.canonical.clauses[0].instructionGraph!,
        parseInstructionGraphExtension(JSON.parse(JSON.stringify(parsed.fhirNext)).step[0].component[0].extension)!];
      for (const graph of graphs) {
        const siteArgument = graph.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Site)!;
        expect(siteArgument.coding?.code).toBe("181178004");
        expect(siteArgument.administrationTargetCount).toBe(count);
        if (count === undefined) expect(siteArgument).not.toHaveProperty("administrationTargetCount");
        expect(siteArgument.text).toBe("selected locations");
      }
    });
});

describe("review language modal directive meaning", () => {
  it.each([
    ["You may not drive.", "ห้ามขับรถ"],
    ["May not drive.", "ห้ามขับรถ"],
    ["You may not apply 2 patches.", "ห้ามแปะ 2 แผ่นแปะ"],
    ["You may drive.", "อาจขับรถ"],
    ["May not cause drowsiness.", "อาจไม่ทำให้เกิด"]
  ])("preserves directive permission and descriptive possibility for %s", (source, expected) => {
    const parsed = parsePublicSig(source);
    for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(view);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain(expected);
      expect(JSON.stringify(view)).toBe(before);
    }
  });
});

describe("typed temporal precedence selects complete administration techniques", () => {
  const terminals = ["spit out", "swallow"] as const;
  const orders = ["source", "reversed"] as const;
  const edges = [
    [AdviceRelation.Then, 0, 1], [AdviceRelation.Before, 0, 1], [AdviceRelation.After, 1, 0],
    [AdviceRelation.After, 0, 1], [AdviceRelation.Before, 1, 0], [AdviceRelation.Then, 1, 0]
  ] as const;

  function fixture(terminal: typeof terminals[number], order: typeof orders[number]) {
    const parsed = parsePublicSig(`Swish 10 mL then ${terminal}`);
    const clause = structuredClone(parsed.meta.canonical.clauses[0]);
    const actions = clause.instructionGraph!.actions;
    const graph: CanonicalInstructionGraph = {
      sourceText: "", actions: order === "source" ? actions : actions.slice().reverse(),
      sourceId: "typed-technique",
      sourceExtensions: [{ url: "urn:clinic:technique-note", valueString: "Retain typed action order." }]
    };
    clause.instructionGraph = graph;
    delete clause.patientInstruction;
    const course = structuredClone(parsed.meta.canonical.course!);
    for (const stage of course.stages) for (const administration of stage.administrations) {
      administration.syntax = clause;
      delete administration.provenance;
      delete administration.patientInstruction;
      delete administration.text;
    }
    delete course.provenance;
    delete course.instruction;
    return { clause, graph, course, code: terminal === "spit out" ? "SWISHSPIT" : "SWISHSWAL" };
  }

  function expectTechnique(current: ReturnType<typeof fixture>, expected: boolean) {
    const before = structuredClone(current);
    expect(instructionGraphAdministrationTechnique(current.clause)?.route?.coding?.some(coding =>
      coding.code === current.code) ?? false).toBe(expected);
    const projected = projectCanonicalCourse(current.course);
    const r6 = projected.fhirNext.step.flatMap(step => step.component ?? []);
    for (const row of [...projected.fhir, ...r6]) {
      expect(row.route?.coding?.some(coding => coding.code === current.code) ?? false).toBe(expected);
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 10, unit: "mL" });
      const restored = parseInstructionGraphExtension(row.extension)!;
      expect(restored.actions.map(action => action.predicate.lemma))
        .toEqual(current.graph.actions.map(action => action.predicate.lemma));
      expect(restored.relations?.map(({ kind, fromActionIndex, toActionIndex }) =>
        ({ kind, fromActionIndex, toActionIndex })))
        .toEqual(current.graph.relations?.map(({ kind, fromActionIndex, toActionIndex }) =>
          ({ kind, fromActionIndex, toActionIndex })));
      expect(restored.sourceExtensions).toContainEqual(current.graph.sourceExtensions![0]);
    }
    for (const input of [JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const imported = importCanonicalCourse(input);
      const fresh = projectCanonicalCourse(imported);
      expect(fresh.fhir[0].route?.coding?.some(coding => coding.code === current.code) ?? false).toBe(expected);
      expect(fresh.fhirNext.step[0].component[0].route?.coding?.some(coding => coding.code === current.code) ?? false)
        .toBe(expected);
    }
    expect(current).toStrictEqual(before);
  }

  it.each(terminals.flatMap(terminal => orders.flatMap(order => edges.map(([kind, from, to]) =>
    ({ terminal, order, kind, from, to })))))
  ("follows $kind $from to $to for $terminal in $order array order", ({ terminal, order, kind, from, to }) => {
    const current = fixture(terminal, order);
    current.graph.relations = [{ kind, fromActionIndex: from, toActionIndex: to }];
    const temporalFrom = kind === AdviceRelation.After ? to : from;
    const expected = current.graph.actions[temporalFrom].predicate.lemma === "swish";
    expectTechnique(current, expected);
    const preview = realizeInstructionGraph(current.graph, "en")!.toLowerCase();
    expect(preview.indexOf("swish") < preview.indexOf(terminal === "spit out" ? "spit" : "swallow"))
      .toBe(expected);
  });

  it.each(terminals.flatMap(terminal => [true, false].map(forward => ({ terminal, forward }))))
  ("follows a transitive path through a wait action for $terminal (forward $forward)", ({ terminal, forward }) => {
    const current = fixture(terminal, "reversed");
    const wait = parseInstructionActions("Wait 30 seconds")[0];
    current.graph.actions.splice(1, 0, wait);
    current.graph.relations = forward ? [
      { kind: AdviceRelation.Before, fromActionIndex: 2, toActionIndex: 1 },
      { kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 }
    ] : [
      { kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 1 },
      { kind: AdviceRelation.After, fromActionIndex: 2, toActionIndex: 1 }
    ];
    expectTechnique(current, forward);
    const preview = realizeInstructionGraph(current.graph, "en")!.toLowerCase();
    expect(preview.indexOf("swish") < preview.indexOf(terminal === "spit out" ? "spit" : "swallow"))
      .toBe(forward);
  });

  it.each(terminals.flatMap(terminal => orders.map(order => ({ terminal, order }))))
  ("retains the existing unordered action fallback for $terminal in $order order", ({ terminal, order }) => {
    expectTechnique(fixture(terminal, order), order === "source");
  });

  it.each(terminals.flatMap(terminal => [0, 1].flatMap(target =>
    ["if", "unless", "optional", "negated"].map(qualifier => ({ terminal, target, qualifier })))))
  ("does not turn $qualifier action $target into unconditional $terminal technique", ({ terminal, target, qualifier }) => {
    const current = fixture(terminal, "reversed");
    current.graph.relations = [{ kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 }];
    if (qualifier === "optional") current.graph.actions[target].modality = AdviceModality.May;
    else if (qualifier === "negated") current.graph.actions[target].polarity = AdvicePolarity.Negate;
    else current.graph.relations.push({ kind: qualifier === "if" ? AdviceRelation.If : AdviceRelation.Unless,
      toActionIndex: target, text: `${qualifier} instructed` });
    expectTechnique(current, false);
  });
});


import * as framePublic from "../src/index";
describe("typed Site and Time keep independent realization ownership", () => {
  it.each([
    { verb: "apply", timed: true, preposition: true },
    { verb: "reapply", timed: true, preposition: true },
    { verb: "apply", timed: false, preposition: true },
    { verb: "rub", timed: true, preposition: false },
    { verb: "massage", timed: true, preposition: false },
    { verb: "lather", timed: true, preposition: false },
  ])("negative $verb, timed=$timed", fixture => {
    const source = `Do not ${fixture.verb} ${fixture.preposition ? "to " : ""}the affected area`;
    const frame = framePublic.parseInstructionActions(source)[0];
    expect(frame).toBeDefined();
    const graph = { sourceText: "", actions: [{ ...frame, sourceText: "",
      relation: fixture.timed ? framePublic.AdviceRelation.On : undefined,
      args: [{ role: framePublic.AdviceArgumentRole.Site, text: "the affected area", normalized: "affected area" },
        ...(fixture.timed ? [{ role: framePublic.AdviceArgumentRole.Time, text: "bedtime", normalized: "bedtime" }] : [])] }] };
    const before = JSON.stringify(graph), text = framePublic.realizeInstructionGraph(graph, "en")!;
    expect(text).toMatch(new RegExp(`Do not ${fixture.verb}${fixture.preposition ? " to" : ""} (?:the )?affected area`));
    if (fixture.timed) expect(text).toContain("at bedtime");
    expect(JSON.stringify(graph)).toBe(before);
  });
  it.each([
    { verb: "apply", negative: true, relation: AdviceRelation.For, duration: true,
      expected: "Do not apply to affected area for 2 hours" },
    { verb: "reapply", negative: true, relation: AdviceRelation.For, duration: true,
      expected: "Do not reapply to affected area for 2 hours" },
    { verb: "apply", negative: true, relation: AdviceRelation.Before, activity: "showering",
      expected: "Do not apply to affected area before showering" },
    { verb: "reapply", negative: true, relation: AdviceRelation.After, activity: "bathing",
      expected: "Do not reapply to affected area after bathing" },
    { verb: "apply", negative: true, relation: AdviceRelation.Without, activity: "washing",
      expected: "Do not apply to affected area without washing" },
    { verb: "rub", negative: true, relation: AdviceRelation.For, duration: true,
      expected: "Do not rub affected area for 2 hours" },
    { verb: "massage", negative: true, relation: AdviceRelation.Before, activity: "showering",
      expected: "Do not massage affected area before showering" },
    { verb: "apply", negative: false, relation: AdviceRelation.For, duration: true, siteRelation: AdviceRelation.To,
      expected: "Apply to affected area for 2 hours" },
    { verb: "apply", negative: false, relation: AdviceRelation.Before, activity: "showering", siteRelation: AdviceRelation.To,
      expected: "Apply to affected area before showering" },
    { verb: "apply", negative: true, relation: AdviceRelation.For, duration: true, object: "cream",
      expected: "Do not apply cream for 2 hours" }
  ])("retains selected complements beside the action's site or object: $expected", fixture => {
    const base = framePublic.parseInstructionActions(`${fixture.negative ? "Do not " : ""}${fixture.verb} cream`)[0];
    expect(base).toBeDefined();
    const args: AdviceFrame["args"] = fixture.object
      ? [{ role: AdviceArgumentRole.Object, text: fixture.object, normalized: fixture.object }]
      : [{ role: AdviceArgumentRole.Site, text: "affected area", normalized: "affected area", relation: fixture.siteRelation }];
    if (fixture.duration) args.push({ role: AdviceArgumentRole.Duration, text: "2 hours",
      quantity: { value: 2, unit: "h" }, relation: AdviceRelation.For });
    if (fixture.activity) args.push({ role: AdviceArgumentRole.Activity, text: fixture.activity,
      normalized: fixture.activity, relation: fixture.relation });
    const action: AdviceFrame = { ...base, sourceText: "", relation: fixture.relation, args };
    const graph: CanonicalInstructionGraph = { sourceText: "", actions: [action] };
    const before = JSON.stringify(graph);
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    const r5 = JSON.parse(JSON.stringify([row]));
    const r6 = JSON.parse(JSON.stringify(toDosageDetails([row])));
    expect(framePublic.realizeInstructionGraph(graph, "en")).toContain(fixture.expected);
    for (const input of [importCanonicalCourse(r5), r5, r6]) {
      const inputBefore = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(fixture.expected + ".");
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parseInstructionGraphExtension(toFhirR5Dosages(r6)[0].extension)?.actions[0]).toMatchObject({ args });
    expect(JSON.stringify(graph)).toBe(before);
  });

  it.each([
    { name: "duration with unmarked site", kind: "duration", siteRelation: undefined },
    { name: "duration with explicit To", kind: "duration", siteRelation: AdviceRelation.To },
    { name: "activity with unmarked site", kind: "activity", siteRelation: undefined },
    { name: "activity with explicit To", kind: "activity", siteRelation: AdviceRelation.To },
    { name: "time with unmarked site", kind: "time", siteRelation: undefined },
    { name: "time with explicit To", kind: "time", siteRelation: AdviceRelation.To },
    { name: "duration with theme and To", kind: "duration", siteRelation: AdviceRelation.To, theme: "cream" },
    { name: "activity with theme and On", kind: "activity", siteRelation: AdviceRelation.On, theme: "cream", verb: "reapply" }
  ])("retains explicit negated Site complements: $name", fixture => {
    const verb = fixture.verb ?? "apply";
    const seeds = framePublic.parseInstructionActions(`Do not ${verb} to the affected area`);
    expect(seeds).toHaveLength(1);
    expect(seeds[0]).toMatchObject({ polarity: AdvicePolarity.Negate, predicate: { lemma: verb } });
    const seedBefore = JSON.stringify(seeds);
    const args: AdviceFrame["args"] = [
      ...(fixture.theme ? [{ role: AdviceArgumentRole.Theme, text: fixture.theme, normalized: fixture.theme }] : []),
      { role: AdviceArgumentRole.Site, text: "the affected area", normalized: "affected area", relation: fixture.siteRelation },
      fixture.kind === "duration" ? { role: AdviceArgumentRole.Duration, text: "30 seconds",
        quantity: { value: 30, unit: "s" }, relation: AdviceRelation.For }
        : fixture.kind === "activity" ? { role: AdviceArgumentRole.Activity, text: "washing",
          normalized: "washing", relation: AdviceRelation.Before }
          : { role: AdviceArgumentRole.Time, text: "bedtime", normalized: "bedtime", relation: AdviceRelation.On }
    ];
    const action: AdviceFrame = { ...seeds[0], sourceText: "", args,
      relation: fixture.kind === "duration" ? AdviceRelation.For : fixture.kind === "activity" ? AdviceRelation.Before : undefined };
    const graph: CanonicalInstructionGraph = { sourceText: "", actions: [action] };
    const before = JSON.stringify(graph);
    const preposition = fixture.siteRelation === AdviceRelation.On ? "on" : "to";
    const complement = fixture.kind === "duration" ? "for 30 seconds"
      : fixture.kind === "activity" ? "before washing" : "(?:on|at) bedtime";
    const expected = new RegExp(`^Do not ${verb}${fixture.theme ? ` ${fixture.theme}` : ""} ${preposition} affected area ${complement}\\.?$`);
    expect(framePublic.realizeInstructionGraph(graph, "en")).toMatch(expected);
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    const r5 = JSON.parse(JSON.stringify([row]));
    const r6 = JSON.parse(JSON.stringify(toDosageDetails([row])));
    for (const input of [importCanonicalCourse(r5), r5, r6]) {
      const inputBefore = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(expected);
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parseInstructionGraphExtension(toFhirR5Dosages(r6)[0].extension)?.actions[0]).toMatchObject({ args });
    expect(JSON.stringify(graph)).toBe(before);
    expect(JSON.stringify(seeds)).toBe(seedBefore);
  });

  it("consults a registered direct Time provider before stock recognition", () => {
    const original = framePublic.getInstructionActionLocaleAdapter("en")!;
    const base = framePublic.parseInstructionActions("Rinse the mouth")[0];
    let calls = 0;
    framePublic.registerInstructionActionLocaleAdapter({ ...original, locale: "qtx", directTime: (_time, selected) => {
      calls++;
      return selected?.text === "Montags" || selected?.normalized === "mon" ? "PROVIDER-MONDAYS" : undefined;
    } });
    try {
      for (const fixture of [
        { text: "Montags", relation: framePublic.AdviceRelation.On, expected: "PROVIDER-MONDAYS", calls: 1 },
        { text: "Monday", normalized: "mon", relation: framePublic.AdviceRelation.On, expected: "PROVIDER-MONDAYS", calls: 1 },
        { text: "review interval", relation: framePublic.AdviceRelation.On, expected: "on review interval", calls: 1 },
        { text: "Montags", relation: framePublic.AdviceRelation.Before, expected: "before Montags", calls: 0 },
      ]) {
        const graph = { sourceText: "", actions: [{ ...base, sourceText: "", args: [
          { role: framePublic.AdviceArgumentRole.Site, text: "mouth", normalized: "mouth" },
          { role: framePublic.AdviceArgumentRole.Time, text: fixture.text, normalized: fixture.normalized, relation: fixture.relation },
        ] }] };
        const before = JSON.stringify(graph); calls = 0;
        expect(framePublic.realizeInstructionGraph(graph, "qtx")).toContain(fixture.expected);
        expect(calls).toBe(fixture.calls); expect(JSON.stringify(graph)).toBe(before);
      }
    } finally { framePublic.registerInstructionActionLocaleAdapter({ ...original, locale: "qtx" }); }
  });
  it.each([
    { text: "Monday", normalized: "mon", expected: "on Monday" },
    { text: "bedtime", normalized: "bedtime", expected: "at bedtime" },
    { text: "09:00", normalized: "09:00", expected: "at 09:00" },
    { text: "review interval", expected: "on review interval" },
  ])("stock Time keeps its declared relation for $text", fixture => {
    const frame = framePublic.parseInstructionActions("Rinse the mouth")[0];
    const graph = { sourceText: "", actions: [{ ...frame, sourceText: "", args: [
      { role: framePublic.AdviceArgumentRole.Site, text: "mouth", normalized: "mouth" },
      { role: framePublic.AdviceArgumentRole.Time, text: fixture.text, normalized: fixture.normalized, relation: framePublic.AdviceRelation.On },
    ] }] };
    expect(framePublic.realizeInstructionGraph(graph, "en")).toContain(fixture.expected);
  });
});


describe("preposed instruction guard groups", () => {
  function guardedGraph(source: string, actionTexts: string[],
    conditions: Array<[string, number, AdviceRelation]>): CanonicalInstructionGraph {
    return { sourceText: source, sourceLocale: "en",
      actions: actionTexts.map(text => {
        const frame = parseInstructionActions(text)[0], start = source.indexOf(text);
        return { ...frame, span: { start, end: start + text.length }, args: frame.args.map(arg => ({
          ...arg, span: arg.span ? { start: arg.span.start + start, end: arg.span.end + start } : undefined
        })) };
      }),
      relations: conditions.map(([text, toActionIndex, kind]) => {
        const start = source.indexOf(text);
        return { kind, toActionIndex, text, span: { start, end: start + text.length } };
      })
    };
  }

  it.each([
    { source: "If awake and if able to swallow, swallow 1 tablet", conditions: [
      ["If awake", 0, AdviceRelation.If], ["if able to swallow", 0, AdviceRelation.If]
    ] },
    { source: "If awake, if able to swallow and unless vomiting, swallow 1 tablet", conditions: [
      ["If awake", 0, AdviceRelation.If], ["if able to swallow", 0, AdviceRelation.If],
      ["unless vomiting", 0, AdviceRelation.Unless]
    ] }
  ] as Array<{ source: string; conditions: Array<[string, number, AdviceRelation]> }>)(
    "attaches every guard to the same administration: $source", ({ source, conditions }) => {
      const graph = guardedGraph(source, ["swallow 1 tablet"], conditions);
      const before = JSON.stringify(graph);
      const restored = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
      for (const candidate of [graph, restored]) expect(realizeInstructionGraph(candidate, "en")).toBe(source);
      expect(JSON.stringify(graph)).toBe(before);
    });

  it.each([
    ["If awake", AdviceRelation.If], ["Unless vomiting", AdviceRelation.Unless]
  ] as const)("keeps a single preposed guard unchanged: %s", (text, kind) => {
    const source = `${text}, swallow 1 tablet`;
    expect(realizeInstructionGraph(guardedGraph(source, ["swallow 1 tablet"], [[text, 0, kind]]), "en")).toBe(source);
  });

  it("keeps a postposed guard after an action with a preposed group", () => {
    const source = "If awake and if able to swallow, swallow 1 tablet unless vomiting";
    const graph = guardedGraph(source, ["swallow 1 tablet"], [
      ["If awake", 0, AdviceRelation.If], ["if able to swallow", 0, AdviceRelation.If],
      ["unless vomiting", 0, AdviceRelation.Unless]
    ]);
    expect(realizeInstructionGraph(graph, "en")).toBe(source);
  });

  it("keeps a following action outside the preceding guard group", () => {
    const source = "If awake and if able to swallow, swallow 1 tablet then drink water";
    const graph = guardedGraph(source, ["swallow 1 tablet", "drink water"], [
      ["If awake", 0, AdviceRelation.If], ["if able to swallow", 0, AdviceRelation.If]
    ]);
    graph.relations!.push({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1 });
    expect(realizeInstructionGraph(graph, "en"))
      .toBe("If awake and if able to swallow, swallow 1 tablet; then drink water");
  });

  it("keeps guards for independent target actions separate", () => {
    const source = "If awake and if able to swallow, swallow 1 tablet; if thirsty, drink water";
    const graph = guardedGraph(source, ["swallow 1 tablet", "drink water"], [
      ["If awake", 0, AdviceRelation.If], ["if able to swallow", 0, AdviceRelation.If],
      ["if thirsty", 1, AdviceRelation.If]
    ]);
    expect(realizeInstructionGraph(graph, "en")).toBe(source);
  });

  it("realizes a shared guard group separately for each explicit target", () => {
    const source = "If awake and if able to swallow, swallow 1 tablet; drink water";
    const graph = guardedGraph(source, ["swallow 1 tablet", "drink water"], [
      ["If awake", 0, AdviceRelation.If], ["if able to swallow", 0, AdviceRelation.If],
      ["If awake", 1, AdviceRelation.If], ["if able to swallow", 1, AdviceRelation.If]
    ]);
    expect(realizeInstructionGraph(graph, "en"))
      .toBe("If awake and if able to swallow, swallow 1 tablet; If awake and if able to swallow, drink water");
  });

  it("delegates the full guard group and its continuation to registered locale providers", () => {
    const source = "If awake and if able to swallow, swallow 1 tablet";
    const graph = guardedGraph(source, ["swallow 1 tablet"], [
      ["If awake", 0, AdviceRelation.If], ["if able to swallow", 0, AdviceRelation.If]
    ]);
    const before = JSON.stringify(graph), joined: string[][] = [], continued: unknown[][] = [];
    const advice = getAdviceLocaleAdapter("en"), action = getInstructionActionLocaleAdapter("en");
    registerAdviceLocaleAdapter({ ...advice, joinArguments(texts) {
      joined.push([...texts]); return texts.join(" & ");
    } });
    registerInstructionActionLocaleAdapter({ ...action, conditionalContinuation(text, imperative, precedingText) {
      continued.push([text, imperative, precedingText]); return " => " + action.continuationText(text, true);
    } });
    try {
      expect(realizeInstructionGraph(graph, "en")).toBe("If awake & if able to swallow => swallow 1 tablet");
      expect(joined).toEqual([["If awake", "if able to swallow"]]);
      expect(continued).toEqual([["Swallow 1 tablet", true, "If awake & if able to swallow"]]);
    } finally {
      registerAdviceLocaleAdapter(advice);
      registerInstructionActionLocaleAdapter(action);
    }
    expect(JSON.stringify(graph)).toBe(before);
  });
});

describe("coordinated Time relation boundaries", () => {
  const fixtures = [
    { time: "at 08:00 and 20:00", vehicle: "with water", facts: [["08:00:00", AdviceRelation.On, "08:00"], ["20:00:00", AdviceRelation.On, "20:00"]], phrase: "at 08:00:00 at 20:00:00" },
    { time: "at 08:00 and at 20:00", vehicle: "with water", facts: [["08:00:00", AdviceRelation.On, "08:00"], ["20:00:00", AdviceRelation.On, "20:00"]], phrase: "at 08:00:00 at 20:00:00" },
    { time: "at 08:00 and 20:00", vehicle: "without water", facts: [["08:00:00", AdviceRelation.On, "08:00"], ["20:00:00", AdviceRelation.On, "20:00"]], phrase: "at 08:00:00 at 20:00:00" },
    { time: "after breakfast and after dinner", vehicle: "with water", facts: [["CM", AdviceRelation.After, "breakfast"], ["CV", AdviceRelation.After, "dinner"]], phrase: "after breakfast after dinner" },
    { time: "at 08:00 or 20:00", vehicle: "with water", facts: [["08:00 or 20:00", AdviceRelation.On, "08:00 or 20:00"]], phrase: "at 08:00 or 20:00" },
    { time: "at 08:00 or at 20:00", vehicle: "with water", facts: [["08:00 or at 20:00", AdviceRelation.On, "08:00 or at 20:00"]], phrase: "at 08:00 or at 20:00" },
    { time: "at 08:00 or 20:00", vehicle: "", facts: [["08:00 or 20:00", AdviceRelation.On, "08:00 or 20:00"]], phrase: "at 08:00 or 20:00" },
    { time: "at 08:00 and 20:00", vehicle: "", facts: [["08:00:00", AdviceRelation.On, "08:00"], ["20:00:00", AdviceRelation.On, "20:00"]], phrase: "at 08:00:00 at 20:00:00" },
    { time: "at 08:00", vehicle: "with water", facts: [["08:00:00", AdviceRelation.On, "08:00"]], phrase: "at 08:00:00" }
  ] as const;
  it.each(fixtures.flatMap(fixture => ["native", "r5", "r6"].map(form => ({ ...fixture, form }))))(
    "retains $time before $vehicle in $form", ({ time, vehicle, facts, phrase, form }) => {
      const source = `Rinse mouth ${time}${vehicle ? " " + vehicle : ""}`;
      const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
      const input = form === "native" ? parsed.meta.canonical.course! : JSON.parse(JSON.stringify(form === "r5" ? parsed.fhir : parsed.fhirNext));
      const before = JSON.stringify(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.length ?? 0).toBe(0);
      const graph = members[0].syntax!.instructionGraph!, frame = graph.actions[0];
      expect(graph.actions).toHaveLength(1);
      expect(frame.predicate.lemma).toBe("rinse_mouth");
      const times = frame.args.filter(arg => arg.role === AdviceArgumentRole.Time);
      expect(times.map(arg => [arg.normalized, arg.relation, arg.text])).toEqual(facts);
      for (const argument of times) {
        expect(source.slice(argument.span!.start, argument.span!.end)).toBe(argument.text);
        if (vehicle) expect(argument.span!.end).toBeLessThan(source.indexOf(vehicle));
      }
      const substances = frame.args.filter(arg => arg.role === AdviceArgumentRole.Substance);
      expect(substances).toHaveLength(vehicle ? 1 : 0);
      if (vehicle) {
        expect(substances[0]).toMatchObject({ text: "water", normalized: "water", relation: vehicle.startsWith("without") ? AdviceRelation.Without : AdviceRelation.With });
        expect(source.slice(substances[0].span!.start, substances[0].span!.end)).toBe("water");
      }
      if (time.includes(" or ")) expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(`Rinse mouth${vehicle ? " " + vehicle : ""} ${phrase}.`);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      for (const term of time.includes("breakfast") ? ["หลังอาหารเช้า", "หลังอาหารเย็น"] : time.includes("20:00") ? ["08:00", "20:00"] : ["08:00"])
        expect(thai.split(term), thai).toHaveLength(2);
      if (vehicle) expect(thai).toContain(vehicle.startsWith("without") ? "โดยไม่ใช้น้ำ" : "ด้วยน้ำ");
      expect(graph.sourceText).toBe(source);
      expect(parsed.input).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  );
});

describe("negated amountless typed accompaniment", () => {
  const fixtures = [
    { relation: AdviceRelation.With, negated: true, object: false, frameRelation: false },
    { relation: AdviceRelation.Without, negated: true, object: false, frameRelation: false },
    { relation: AdviceRelation.With, negated: true, object: false, frameRelation: true },
    { relation: AdviceRelation.With, negated: true, object: true, frameRelation: false },
    { relation: AdviceRelation.With, negated: false, object: false, frameRelation: false },
    { relation: AdviceRelation.Without, negated: false, object: false, frameRelation: false },
    { relation: undefined, negated: true, object: true, frameRelation: false }
  ];
  it.each(fixtures.flatMap(fixture => ["native", "r5", "r6"].map(form => ({ ...fixture, form }))))(
    "keeps $relation with negation=$negated / object=$object / frame relation=$frameRelation in $form", fixture => {
      const { relation, negated, object, frameRelation, form } = fixture;
      const frame: AdviceFrame = { force: AdviceForce.Instruction, polarity: negated ? AdvicePolarity.Negate : AdvicePolarity.Affirm,
        predicate: { lemma: "chew", display: "Chew", realizer: "relation-duration", i18n: { th: "เคี้ยว" } },
        sourceText: "", span: { start: 0, end: 0 }, ...(frameRelation ? { relation } : {}), args: [
          ...(object ? [{ role: AdviceArgumentRole.Object, text: "the tablet", normalized: "tablet", i18n: { en: "the tablet", th: "ยาเม็ด" } }] : []),
          ...(relation ? [{ role: AdviceArgumentRole.Substance, text: "food", normalized: "food", i18n: { en: "food", th: "อาหาร" }, ...(frameRelation ? {} : { relation }) }] : [])
        ] };
      const graph: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [frame] };
      const savedGraph = JSON.stringify(graph), r5: FhirDosage[] = [{ extension: [buildInstructionGraphExtension(graph)!] }], r6 = toDosageDetails(r5);
      const input = form === "native" ? importCanonicalCourse(r6) : JSON.parse(JSON.stringify(form === "r5" ? r5 : r6));
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      const reopened = member.syntax!.instructionGraph!.actions[0];
      expect(reopened.polarity).toBe(frame.polarity);
      expect(reopened.args).toHaveLength(frame.args.length);
      expect(reopened.args.some(arg => arg.quantity)).toBe(false);
      expect(member.amounts?.length ?? 0).toBe(0);
      if (relation) {
        const substance = reopened.args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
        expect(substance.relation ?? reopened.relation).toBe(relation);
        expect(substance.text).toBe("food");
      }
      const english = `${negated ? "Do not chew" : "Chew"}${object ? " the tablet" : ""}${relation ? " " + relation + " food" : ""}.`;
      const thai = `${negated ? "ห้าม" : ""}เคี้ยว${object ? "ยาเม็ด" : ""}${relation ? (relation === AdviceRelation.With ? "ด้วย" : "โดยไม่ใช้") + "อาหาร" : ""}.`;
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(english);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(thai);
      expect(JSON.stringify(input)).toBe(before);
      expect(JSON.stringify(graph)).toBe(savedGraph);
    }
  );
  it("passes the completed accompaniment to the registered negation provider", () => {
    const original = getInstructionActionLocaleAdapter("en"), calls: Array<string | undefined> = [];
    registerInstructionActionLocaleAdapter({ ...original, renderNegated(input, complete) {
      calls.push(complete); return original.renderNegated(input, complete);
    } });
    try {
      const frame: AdviceFrame = { force: AdviceForce.Instruction, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "chew", display: "Chew", realizer: "relation-duration" }, sourceText: "", span: { start: 0, end: 0 },
        args: [{ role: AdviceArgumentRole.Substance, text: "food", normalized: "food", relation: AdviceRelation.With }] };
      expect(realizeInstructionAction(frame, "en")).toBe("Do not chew with food");
      expect(calls).toEqual(["Chew with food"]);
    } finally { registerInstructionActionLocaleAdapter(original); }
  });
});


describe("fresh graph relation field identity", () => {
  it.each([AdviceRelation.Before, AdviceRelation.After].flatMap(kind => [
    { kind, linked: true, formal: false }, { kind, linked: true, formal: true }, { kind, linked: false, formal: false }
  ]))("keeps annotated $kind coding with its original field (linked=$linked, formal=$formal)", ({ kind, linked, formal }) => {
    const field: FhirExtension = { id: "clinic-relation-field", url: "kindCoding", valueCoding: {
      id: "clinic-coding", system: formal ? "http://hl7.org/fhir/action-relationship-type" : "http://snomed.info/sct",
      code: formal ? kind : kind === AdviceRelation.Before ? "421718005" : "255234002",
      _code: { id: "clinic-code" }, extension: [{ url: "urn:clinic:relation-note", valueString: "Preserve this coding" }]
    } };
    const graph: FhirExtension = { url: "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph", extension: [
      ...["wash", "apply"].map((lemma, index) => ({ url: "action", extension: [
        { url: "sequenceIndex", valueInteger: index }, { url: "force", valueCode: "sequence" },
        { url: "predicateLemma", valueString: lemma }, { url: "semanticClass", valueString: "administration" },
        { url: "spanStart", valueInteger: index === 0 ? 0 : 12 },
        { url: "spanEnd", valueInteger: index === 0 ? 10 : 23 },
        { url: "sourceText", valueString: index === 0 ? "Wash hands" : "Apply cream" }
      ] })),
      { url: "graphRelation", extension: [field, ...(linked ? [{ url: "fromActionIndex", valueInteger: 0 }] : []),
        { url: "toActionIndex", valueInteger: 1 }] }
    ] };
    const before = JSON.stringify(graph), parsed = parseInstructionGraphExtension([graph])!;
    expect(parsed.actions).toHaveLength(2);
    expect(parsed.relations?.[0]).toMatchObject({ kind, toActionIndex: 1 });
    const rebuilt = buildInstructionGraphExtension(parsed)!;
    const fields = rebuilt.extension!.find(value => value.url === "graphRelation")!.extension!;
    const displaced = linked && !formal;
    expect(fields.find(value => value.url === (displaced ? "sourceKindCoding" : "kindCoding")))
      .toEqual({ ...field, url: displaced ? "sourceKindCoding" : "kindCoding" });
    if (displaced) {
      const active = fields.find(value => value.url === "kindCoding")!;
      expect(active.id).toBeUndefined();
      expect(active.valueCoding).toMatchObject({ system: "http://hl7.org/fhir/action-relationship-type", code: kind });
    }
    const fresh = JSON.parse(JSON.stringify(rebuilt));
    expect(buildInstructionGraphExtension(parseInstructionGraphExtension([fresh])!)).toEqual(rebuilt);
    expect(JSON.stringify(graph)).toBe(before);
  });
});

describe("fresh generic method coding with authored technique", () => {
  const cases = [
    { name: "specific English technique", text: "Swallow whole", code: "738990001", expected: "Swallow whole" },
    { name: "specific Thai technique", text: "กลืนทั้งเม็ด", code: "738990001", expected: "กลืนทั้งเม็ด" },
    { name: "specific plain method", text: "Swallow", code: "738990001", expected: "Swallow" },
    { name: "matching specific coding", text: "Swallow whole", code: "738995006", expected: "Swallow whole" },
    { name: "conflicting specific coding", text: "Swallow whole", code: "738992009", expected: "Chew" },
    { name: "code-only generic method", text: undefined, code: "738990001", expected: "Administer" }
  ];
  it.each(cases.flatMap(fixture => ["native", "r5", "r6"].map(form => ({ ...fixture, form }))))(
    "preserves $name through $form", fixture => {
      const method = { ...(fixture.text ? { text: fixture.text, _text: { id: "authored-technique" } } : {}),
        coding: [{ system: "http://snomed.info/sct", code: fixture.code, _code: { id: "authored-method" } }] };
      const source: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], method };
      const before = JSON.stringify(source), native = importCanonicalCourse(source), projected = projectCanonicalCourse(native);
      const input = fixture.form === "native" ? native : JSON.parse(JSON.stringify(fixture.form === "r5" ? projected.fhir : projected.fhirNext));
      const saved = JSON.stringify(input);
      expect(fromFhirDosage(source, { locale: "en" }).longText).toMatch(new RegExp("^" + fixture.expected + " 1 tablet"));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(new RegExp("^" + fixture.expected + " 1 tablet"));
      expect(native.stages[0].administrations[0].method).toEqual(method);
      expect(projected.fhir[0].method).toEqual(method);
      expect(projected.fhirNext.step[0].component[0].method).toEqual(method);
      expect(JSON.stringify(input)).toBe(saved);
      expect(JSON.stringify(source)).toBe(before);
    }
  );
});


describe("a8e review complete instruction timing daughters", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    ["Wait for 2 to 3 more minutes", { range: { low: 2, high: 3 }, unit: "min" }],
    ["Wait for 2 to 3 minutes", { range: { low: 2, high: 3 }, unit: "min" }],
    ["Wait for 2 more minutes", { value: 2, unit: "min" }],
    ["Wait for another minute", { value: 1, unit: "min" }]
  ] as const)("keeps the complete selected duration in %s", (source, expected) => {
    const parsed = parsePublicSig(source);
    const frame = parseInstructionActions(source)[0], duration = frame.args.find(arg => arg.role === AdviceArgumentRole.Duration);
    expect(duration?.quantity).toEqual(expected);
    expect(duration?.text).toBe(source.slice(5));
    expect(duration?.span).toEqual({ start: 5, end: source.length });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), output = projectCanonicalCourse(importCanonicalCourse(input));
      const restored = parseInstructionGraphExtension(output.fhir[0].extension);
      expect(restored?.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity).toEqual(expected);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if ("range" in expected) expect(preview).toMatch(/2\s*(?:-|–|to)\s*3/);
      else expect(preview).toContain(expected.value + " minute");
      expect(input).toEqual(before);
    }
  });

  it.each(["or", "and"])("keeps the selected %s clock connective without a duplicate argument", connective => {
    const source = "Swallow 1 tablet at 08:00 " + connective + " at 20:00";
    const actions = parseInstructionActions(source), graph = { sourceText: source, actions };
    const saved = structuredClone(graph);
    const extension = buildInstructionGraphExtension(graph)!;
    const restored = parseInstructionGraphExtension([fresh(extension)])!;
    for (const current of [graph, restored]) {
      const frame = current.actions[0], times = frame.args.filter(arg => arg.role === AdviceArgumentRole.Time);
      expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toEqual({ value: 1, unit: "tab" });
      expect(times).toHaveLength(connective === "or" ? 1 : 2);
      if (connective === "or") {
        expect(times[0].text).toBe("08:00 or at 20:00");
        expect(realizeInstructionGraph(current, "en")).toContain("08:00 or at 20:00");
      } else expect(times.map(time => time.normalized)).toEqual(["08:00:00", "20:00:00"]);
    }
    expect(graph).toEqual(saved);
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toContain("8:00 am");
      expect(preview).toContain("8:00 pm");
      if (connective === "or") expect(preview).toContain("Choose one:");
      expect(input).toEqual(before);
    }
  });

  it("keeps an uncovered breakfast relation after a complete clock", () => {
    const source = "Swallow 1 tablet at 08:00 before breakfast", frame = parseInstructionActions(source)[0];
    expect(frame.args.filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => ({
      normalized: arg.normalized, relation: arg.relation
    }))).toEqual([
      { normalized: "08:00:00", relation: AdviceRelation.On },
      { normalized: "CM", relation: AdviceRelation.Before }
    ]);
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toContain("before breakfast");
      expect(preview).toContain("8:00 am");
      expect(input).toEqual(before);
    }
  });
});


describe("review6c supported instruction owners", () => {
  it.each([true, false])("retains a first Time independently of the later Duration (time=%s)", timed => {
    const source = "Close your eyes" + (timed ? " at bedtime" : "") + " for 1 minute";
    const parsed = parsePublicSig(source);
    const frame = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
      .toMatchObject({ value: 1, unit: "min" });
    expect(frame.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toHaveLength(timed ? 1 : 0);
    if (timed) expect(parsed.longText).toContain("at bedtime");
    expect(parsed.longText).toContain("1 minute");
  });

  it.each([false, true])("codes only an unconditional drowsiness warning (conditional=%s)", conditional => {
    const source = "May cause drowsiness" + (conditional ? " if taken with alcohol" : "") +
      ". If affected, do not drive or operate machinery.";
    const parsed = parsePublicSig(source);
    const codes = parsed.fhir.flatMap(row => row.additionalInstruction?.flatMap(value =>
      value.coding?.map(coding => coding.code) ?? []) ?? []);
    if (conditional) {
      expect(codes).not.toContain("418639000");
      expect(codes).not.toContain("418954008");
      expect(codes).not.toContain("418914006");
      expect(parsed.longText).toContain("if taken with alcohol");
    } else expect(codes).toContain("418954008");
  });

  it.each([undefined, "8 hours"])("retains the exact duration of a composed driving warning (%s)", duration => {
    const source = "May cause drowsiness. If affected, do not drive or operate machinery" +
      (duration ? " for " + duration : "");
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      const codes = rows.flatMap(row => row.additionalInstruction?.flatMap(value =>
        value.coding?.map(coding => coding.code) ?? []) ?? []);
      expect(codes).toContain("418639000");
      expect(codes.includes("418954008")).toBe(!duration);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview).toContain("If affected, do not drive or operate machinery");
      if (duration) {
        expect(preview).toContain("for 8 hours");
        const drive = course.stages[0].administrations[0].syntax?.instructionGraph?.actions
          .find(action => action.predicate.lemma === "drive");
        expect(drive?.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
          .toMatchObject({ value: 8, unit: "h" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(source);
  });

  it.each([AdviceRelation.With, undefined])("keeps Site accompaniment distinct from a direct wash target (%s)", relation => {
    const original = parseInstructionActions("Wash your hands")[0];
    const frame: AdviceFrame = { ...original, args: [{ role: AdviceArgumentRole.Site,
      text: "hands", normalized: "hands", relation, i18n: { en: "the hands", th: "มือ" } }] };
    expect(realizeInstructionAction(frame, "en")).toBe(relation ? "Wash with the hands" : "Wash the hands");
    expect(realizeInstructionAction(frame, "th")).toBe(relation ? "ล้างด้วยมือ" : "ล้างมือ");
  });

  it("retains the first Site target beside a later Site accompaniment", () => {
    const frame: AdviceFrame = { ...parseInstructionActions("Wash your face")[0], args: [
      { role: AdviceArgumentRole.Site, text: "face", i18n: { en: "the face", th: "ใบหน้า" } },
      { role: AdviceArgumentRole.Site, text: "hands", relation: AdviceRelation.With,
        i18n: { en: "the hands", th: "มือ" } }
    ] };
    expect(realizeInstructionAction(frame, "en")).toBe("Wash the face with the hands");
    expect(realizeInstructionAction(frame, "th")).toBe("ล้างใบหน้าด้วยมือ");
  });

  it.each(["Oral rinse", "Rinse"])("retains selected custom action Coding before a stock display: %s", surface => {
    const options: ParseOptions = { instructionActionMap: { "oral rinse": {
      ...getMedicationInstructionAction("rinse")!, code: "rinse", display: "Rinse", aliases: [],
      coding: { system: "urn:clinic:actions", code: "oral-rinse", display: "Rinse" },
      definesDose: true, acceptsAmount: true
    } } };
    const parsed = parsePublicSig(surface + " 5 mL", options);
    if (surface === "Oral rinse") {
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 5, unit: "mL" });
      expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 5, unit: "mL" });
    } else expect(parsed.meta.canonical.clauses[0].dose).toBeUndefined();
  });
});


describe("review e082 instruction argument ownership", () => {
  it.each(["Dissolve 1 tablet before each dose in 100 mL water", "Dissolve 1 tablet in 100 mL water before each dose"])(
    "separates measured vehicle and dose-relative Time: %s", source => {
      const frame = parseInstructionActions(source)[0];
      const water = frame.args.filter(a => a.conceptId === "water");
      expect(water).toHaveLength(1);
      expect(water[0]).toMatchObject({ role: AdviceArgumentRole.Substance, relation: AdviceRelation.In,
        text: "100 mL water", quantity: { value: 100, unit: "mL" } });
      expect(frame.args.find(a => a.conceptId === "each-dose"))
        .toMatchObject({ role: AdviceArgumentRole.Time, relation: AdviceRelation.Before });
      expect(frame.args.find(a => a.role === AdviceArgumentRole.Theme)?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const restored = parseInstructionGraphExtension([buildInstructionGraphExtension({ sourceText: source, actions: [frame] })!])!;
      expect(restored.actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Substance, relation: AdviceRelation.In,
          text: "100 mL water", quantity: expect.objectContaining({ value: 100, unit: "mL" }) }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, relation: AdviceRelation.Before, conceptId: "each-dose" })
      ]));
    });
  it("preserves configured component annotations through construction and wire conversion", () => {
    const definition = resolvePublicConcept("occlusive dressing")!;
    const configured = { ...definition, components: definition.components!.map((c,i) => ({
      ...c, sourceId: "clinic-part-" + i,
      sourceExtensions: [{ url: "urn:clinic:component-note", valueString: "retain this component" }]
    })) };
    const actions = parseInstructionActions("Cover with clinic dressing", 0, { instructionConceptMap: { "clinic dressing": configured } });
    expect(actions[0].args[0].components).toEqual(configured.components);
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", actions })!] };
    const r6 = toDosageDetails([row]);
    for (const item of [row, ...r6.step.flatMap(s => s.component), ...toFhirR5Dosages(r6)])
      expect(parseInstructionGraphExtension(item.extension)!.actions[0].args[0].components).toEqual(configured.components);
  });
  it.each(["orally", "clinicroute"])("recognizes the registered route boundary: %s", route => {
    const actions = parseInstructionActions("Take 1 tablet " + route + " daily", 0,
      { routeMap: { clinicroute: "26643006" as import("../src/types").RouteCode } });
    expect(actions[0].sourceText).toBe("Take 1 tablet");
    expect(actions[0].args.map(a => a.role)).toEqual([AdviceArgumentRole.Amount]);
    expect(actions[0].args[0].quantity).toMatchObject({ value: 1, unit: "tab" });
  });
  it("retains typed Duration on a Thai prohibition with a Site", () => {
    const base = parseInstructionActions("Do not apply cream to the eyelids")[0];
    const frame: AdviceFrame = { ...base, sourceText: "", relation: undefined, args: [
      { role: AdviceArgumentRole.Theme, text: "cream", i18n: { en: "cream", th: "ครีม" } },
      { role: AdviceArgumentRole.Site, text: "eyelids", i18n: { en: "the eyelids", th: "เปลือกตา" }, relation: AdviceRelation.To },
      { role: AdviceArgumentRole.Duration, text: "more than 10 minutes", quantity: { value: 10, unit: "min", comparator: ">" } }
    ] };
    expect(realizeInstructionAction(frame, "en")).toBe("Do not apply cream to the eyelids for more than 10 minutes");
    expect(realizeInstructionAction(frame, "th")).toBe("ห้ามทาครีมไปยังเปลือกตาเป็นเวลา มากกว่า 10 นาที");
    expect(realizeInstructionAction({ ...frame, args: frame.args.slice(0,2) }, "th")).toBe("ห้ามทาครีมไปยังเปลือกตา");
  });
  it("preserves explicit ordering across the primary preview partition", () => {
    const source = "Rinse mouth; take 1 tablet; wash hands", actions = parseInstructionActions(source);
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions,
      primaryAdministrationSpan: actions[1].span, primaryOwnership: { administrationActionIndex: 1 },
      relations: [{ kind: AdviceRelation.Before, fromActionIndex: 2, toActionIndex: 0 }] };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [buildInstructionGraphExtension(graph)!] };
    for (const input of [row, toDosageDetails([row])]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text.indexOf("wash hands")).toBeLessThan(text.indexOf("rinse mouth")); expect(text).toContain("1 tablet");
    }
    expect(realizeInstructionGraph(graph, "en", { position: "pre", preferSourceText: false })).toBe("wash hands; rinse mouth");
    expect(realizeInstructionGraph(graph, "en", { position: "post", preferSourceText: false })?.toLowerCase()).toBe("take 1 tablet");
  });
});


describe("registered advice and instruction constituent retention", () => {
  it.each(["after light meal", "after light meals"])("retains the complete registered meal nominal: %s", source => {
    const instructions = parseAdditionalInstructions(source, { start: 0, end: source.length });
    const frames = instructions.flatMap(instruction => instruction.frames);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ relation: AdviceRelation.After, args: [
      { role: AdviceArgumentRole.MealState, text: source.slice(6), conceptId: "light_meal" }
    ] });
    expect(instructions[0].text).toContain("light");
  });

  it.each(["applesauce", "water"])("retains a bounded clock and container beside the mixing vehicle %s", vehicle => {
    const source = "Mix the powder with " + vehicle + " at 08:00 in a cup";
    const parsed = parsePublicSig(source);
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: vehicle, relation: AdviceRelation.With }),
      expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "08:00:00", relation: AdviceRelation.On,
        span: { start: source.indexOf("08:00"), end: source.indexOf("08:00") + 5 } }),
      expect.objectContaining({ text: "a cup", relation: AdviceRelation.In })
    ]));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain(vehicle);
      expect(text).toContain("in a cup");
      expect(text).toMatch(/\bat 08:00(?::00)?\b/u);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("preserves configured fixed and contextual action component annotations", () => {
    const components: NonNullable<import("../src/types").MedicationInstructionActionDefinition["semanticComponents"]> = [
      { role: "technique", coding: { system: "urn:clinic:technique", code: "rinse-technique" },
        sourceId: "fixed-technique", sourceExtensions: [{ url: "urn:clinic:component-note", valueString: "fixed note" }] },
      { role: "target-site", coding: { system: "urn:clinic:site", code: "wound" },
        sourceId: "wound-target", sourceExtensions: [{ url: "urn:clinic:component-note", valueString: "context note" }] }
    ];
    const definition = { ...getMedicationInstructionAction("rinse")!, semanticComponents: [components[0]],
      contextualSemanticComponents: [{ whenArgument: { normalized: "wound" }, component: components[1] }] };
    const options: ParseOptions = { instructionActionMap: { "clinic rinse": definition } };
    const before = JSON.stringify(options);
    const actions = parseInstructionActions("Clinic rinse the wound", 0, options);
    expect(actions[0].predicate.semanticComponents).toEqual(components);
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", actions })!] };
    const r6 = toDosageDetails([row]);
    for (const item of [row, ...r6.step.flatMap(step => step.component), ...toFhirR5Dosages(r6)])
      expect(parseInstructionGraphExtension(item.extension)!.actions[0].predicate.semanticComponents).toEqual(components);
    expect(JSON.stringify(options)).toBe(before);
  });

  it("realizes a supplied press instrument beside its object and duration", () => {
    const frame: AdviceFrame = { ...parseInstructionActions("Press the punctum for 1 minute")[0], sourceText: "",
      relation: AdviceRelation.With, args: [
        { role: AdviceArgumentRole.Object, text: "punctum", normalized: "punctum", i18n: { en: "the punctum", th: "รูเปิดท่อน้ำตา" } },
        { role: AdviceArgumentRole.Site, text: "finger", normalized: "finger", relation: AdviceRelation.With,
          i18n: { en: "a finger", th: "นิ้วมือ" } },
        { role: AdviceArgumentRole.Duration, text: "1 minute", quantity: { value: 1, unit: "min" } }
      ] };
    const fixtures = [
      { args: frame.args, relation: AdviceRelation.With,
        en: "Press the punctum with a finger for 1 minute.", th: "กดรูเปิดท่อน้ำตาด้วยนิ้วมือ 1 นาที." },
      { args: frame.args.slice(1), relation: AdviceRelation.With,
        en: "Press with a finger for 1 minute.", th: "กดด้วยนิ้วมือ 1 นาที." },
      { args: [{ ...frame.args[0], role: AdviceArgumentRole.Site }, frame.args[2]], relation: undefined,
        en: "Press the punctum for 1 minute.", th: "กดรูเปิดท่อน้ำตา 1 นาที." }
    ];
    for (const fixture of fixtures) {
      const action = { ...frame, args: fixture.args, relation: fixture.relation };
      const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [action] })!] };
      const before = JSON.stringify(row);
      for (const input of [JSON.parse(JSON.stringify(row)), JSON.parse(JSON.stringify(toDosageDetails([row])))]) {
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(fixture.en);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(fixture.th);
      }
      expect(JSON.stringify(row)).toBe(before);
    }
  });
});


describe("review490 supported locale and condition owners", () => {
  it("keeps the declared May modality in fresh code-only drowsiness frames", () => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      additionalInstruction: [{ coding: [{ system: "http://snomed.info/sct", code: "418639000" }] }]
    };
    for (const input of [structuredClone(row), structuredClone(toDosageDetails([row]))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const frames = course.stages[0].administrations[0].syntax?.additionalInstructions?.flatMap(value => value.frames) ?? [];
      expect(frames).toHaveLength(1);
      expect(frames[0]).toMatchObject({ predicate: { lemma: "cause" }, modality: AdviceModality.May });
      expect(formatCanonicalCourse(course, "long", { locale: "en", realizationMode: "normalized" })).toContain("May cause drowsiness");
      expect(formatCanonicalCourse(course, "long", { locale: "th", realizationMode: "normalized" })).toContain("อาจทำให้ง่วงซึม");
      expect(projectCanonicalCourse(course).fhir[0].additionalInstruction?.[0].coding).toEqual(row.additionalInstruction![0].coding);
      expect(input).toStrictEqual(before);
    }
    expect(buildAdditionalInstructionFramesFromCoding("http://snomed.info/sct", "418071006")?.[0].modality).toBeUndefined();
  });

  it("recognizes a registered application head in a style instruction", () => {
    const original = getMedicationLexerLocalePack("en")!;
    try {
      registerMedicationLexerLocalePack({ ...original, apply: (tokens, input) =>
        original.apply(tokens, input).map(token => token.lower === "clinicapply"
          ? { ...token, canonical: "apply" } : token) });
      for (const source of ["Apply sparingly", "Sparingly", "clinicapply sparingly"]) {
        const instructions = parseAdditionalInstructions(source, { start: 0, end: source.length }, { defaultPredicate: "apply" });
        expect(instructions.flatMap(instruction => instruction.frames)).toContainEqual(expect.objectContaining({
          predicate: expect.objectContaining({ lemma: "apply" }),
          args: [expect.objectContaining({ role: AdviceArgumentRole.Amount, text: "sparingly" })]
        }));
        expect(parsePublicSig(source).longText).toContain("Apply sparingly");
      }
      expect(parsePublicSig("Rub sparingly").meta.canonical.clauses[0].instructionGraph?.actions[0].predicate.lemma).toBe("rub");
    } finally { registerMedicationLexerLocalePack(original); }
  });

  it.each([
    ["If dizzy, stop use and consult a doctor", ["stop", "consult"]],
    ["If dizzy, call your doctor", ["call"]]
  ] as const)("keeps the condition on every selected action: %s", (source, predicates) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(predicates);
      const conditions = graph.relations?.filter(relation => relation.kind === "if") ?? [];
      expect(conditions.map(relation => relation.toActionIndex)).toEqual(predicates.map((_, index) => index));
      expect(conditions.every(relation => relation.text === "If dizzy," && relation.span?.start === 0 && relation.span.end === 9)).toBe(true);
      const normalized = formatCanonicalCourse(course, "long", { locale: "en", realizationMode: "normalized" });
      expect((normalized.match(/if dizzy/giu) ?? []).length).toBe(predicates.length);
      expect(input).toStrictEqual(before);
    }
    const independent = parsePublicSig(source + ". Take 1 tablet daily.");
    expect(independent.fhir.some(row => row.doseAndRate?.[0].doseQuantity?.value === 1)).toBe(true);
    const independentDose = independent.meta.canonical.course!.stages.flatMap(stage => stage.administrations)
      .find(administration => administration.amounts?.[0].quantity?.value === 1)!;
    expect(independentDose.predicate).toBeUndefined();
    const graphs = independent.meta.canonical.clauses.flatMap(clause => clause.instructionGraph ? [clause.instructionGraph] : []);
    for (const graph of graphs) {
      for (const relation of graph.relations?.filter(relation => relation.kind === "if") ?? [])
        expect(graph.actions[relation.toActionIndex].predicate.lemma).not.toBe("take");
    }
  });
});

describe("independent guard alternatives", () => {
  it.each(["then", "then you", "then you should"])("retains the known dose before an unfinished %s consequent", tail => {
    const source = "If systolic BP > 100, take 1 tablet; if pulse > 60, " + tail;
    const parsed = parsePublicSig(source);
    expect(parsed.input).toBe(source);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
  });
  it.each(["", "then ", "then you should "])("binds the second guard alternative after %s", consequent => {
    const parsed = parsePublicSig("If systolic BP > 100, take 1 tablet in the morning; if pulse > 60, " +
      consequent + "take 2 tablets at bedtime; otherwise take 1 tablet at bedtime");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(3);
      expect(rows.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 2, 1]);
      expect(rows.map(row => getDosageCondition(row))).toMatchObject([
        { kind: "measurement", name: "systolic bp", operation: "gt", value: 100 },
        { kind: "measurement", name: "pulse", operation: "gt", value: 60 },
        { kind: "not", condition: { kind: "measurement", name: "pulse", operation: "gt", value: 60 } }
      ]);
    }
  });
});

describe("affirmative modal administration", () => {
  it.each(["may", "can"])("keeps affirmative %s administration outside warning-only filtering", modal => {
    const source = "You " + modal + " take 1 tablet at bedtime as needed";
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ force: AdviceForce.Sequence, modality: modal,
      predicate: { lemma: "take" } });
    const graph = { sourceText: source, actions };
    expect(realizeInstructionGraph(graph, "en", { includeWarnings: false, preferSourceText: false }))
      .toBe(modal[0].toUpperCase() + modal.slice(1) + " take 1 tablet at bedtime");
    const decoded = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
    expect(decoded.actions[0]).toMatchObject({ force: AdviceForce.Sequence, modality: modal });
    const warning = parseInstructionActions(modal + " cause drowsiness")[0];
    expect(warning.force).toBe(AdviceForce.Warning);
    expect(realizeInstructionGraph({ actions: [warning] }, "en", { includeWarnings: false })).toBeUndefined();
    const negative = parseInstructionActions("You " + modal + " not take 1 tablet")[0];
    expect(negative).toMatchObject({ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, modality: modal });
  });

  it.each([
    ["swallow 1 tablet", "swallow", AdviceForce.Sequence],
    ["measure 5 mL", "measure", AdviceForce.Warning]
  ] as const)("uses declared primary-administration ownership for may %s", (tail, lemma, force) => {
    const source = "May " + tail;
    const [frame] = parseInstructionActions(source);
    expect(frame).toMatchObject({ force, modality: AdviceModality.May, predicate: { lemma } });
    const graph = { sourceText: source, actions: [frame] };
    const preview = realizeInstructionGraph(graph, "en", { includeWarnings: false, preferSourceText: false });
    if (force === AdviceForce.Sequence) expect(preview).toBe("May swallow 1 tablet");
    else expect(preview).toBeUndefined();
    const decoded = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
    expect(decoded.actions[0]).toMatchObject({ force, modality: AdviceModality.May, predicate: { lemma } });
  });
});

describe("measured instruction arguments", () => {
  it("keeps an independently measured companion after an unmeasured material head", () => {
    const actions = parseInstructionActions("Mix water with 5 mL of saline");
    const water = actions[0].args.find(arg => arg.conceptId === "water")!;
    expect(water).toMatchObject({ normalized: "water" });
    expect(water.quantity).toBeUndefined();
    expect(actions[0].args).toContainEqual(expect.objectContaining({
      relation: AdviceRelation.With, quantity: { value: 5, unit: "mL" }
    }));
    expect(realizeInstructionGraph({ actions }, "en", { preferSourceText: false }))
      .toBe("Mix water with 5 mL saline");
  });
  it.each(["water", "broth"])("keeps the %s vehicle separate from its measured accompaniment", vehicle => {
    const actions = parseInstructionActions("Dissolve 1 tablet in " + vehicle + " with 5 mL of juice");
    const material = actions[0].args.find(arg => arg.normalized === vehicle)!;
    expect(material).toMatchObject({ relation: AdviceRelation.In, normalized: vehicle });
    expect(material.quantity).toBeUndefined();
    expect(actions[0].args).toContainEqual(expect.objectContaining({
      relation: AdviceRelation.With, quantity: { value: 5, unit: "mL" }
    }));
    expect(realizeInstructionGraph({ actions }, "en", { preferSourceText: false }))
      .toBe("Dissolve 1 tablet in " + vehicle + " with 5 mL juice");
    const plain = parseInstructionActions("Dissolve 1 tablet in water")[0];
    expect(plain.args.find(arg => arg.conceptId === "water")?.quantity).toBeUndefined();
    expect(realizeInstructionGraph({ actions: [plain] }, "en", { preferSourceText: false }))
      .toBe("Dissolve 1 tablet in water");
  });
  it("keeps a measured syringe beside the target dilution volume", () => {
    const actions = parseInstructionActions("Dilute 1 mL to 10 mL in a 20 mL syringe");
    expect(realizeInstructionGraph({ actions }, "en", { preferSourceText: false }))
      .toBe("Dilute 1 mL to 10 mL in 20 mL syringe");
    const container: AdviceFrame = { ...actions[0], args: actions[0].args.map(arg =>
      arg.conceptId === "syringe" ? { ...arg, role: AdviceArgumentRole.Container } : arg) };
    const decoded = parseInstructionGraphExtension([buildInstructionGraphExtension({ actions: [container] })!])!;
    expect(realizeInstructionGraph(decoded, "en", { preferSourceText: false }))
      .toBe("Dilute 1 mL to 10 mL in 20 mL syringe");
  });
});


describe("complete temporal choices and direct substance objects", () => {
  it.each(["before breakfast or after dinner", "before exercise or after dinner", "after lunch or before bedtime"])(
    "retains one complete temporal choice for %s", phrase => {
      const source = "Take 1 tablet " + phrase;
      const actions = parseInstructionActions(source);
      const times = actions[0].args.filter(argument => argument.role === AdviceArgumentRole.Time);
      expect(times).toHaveLength(1);
      expect(times[0].text).toContain(" or ");
      expect(times[0].span?.end).toBe(source.length);
      expect(realizeInstructionGraph({ sourceText: source, actions }, "en", { preferSourceText: false })).toContain(phrase);
    });
  it("keeps conjunctions as two independently governed temporal daughters", () => {
    const actions = parseInstructionActions("Take 1 tablet before breakfast and after dinner");
    expect(actions[0].args.filter(argument => argument.role === AdviceArgumentRole.Time)
      .map(argument => [argument.normalized, argument.relation])).toEqual([
        ["CM", AdviceRelation.Before], ["CV", AdviceRelation.After]
      ]);
  });
  it("renders the discarded substance as the object while retaining the rinse accompaniment", () => {
    const source = "Rinse the measuring cup with water, then discard the water";
    const actions = parseInstructionActions(source);
    expect(actions[0].args.find(argument => argument.role === AdviceArgumentRole.Substance)?.relation).toBe(AdviceRelation.With);
    expect(actions[1].args.find(argument => argument.role === AdviceArgumentRole.Substance)?.relation).toBeUndefined();
    const graph = { sourceText: source, actions };
    expect(realizeInstructionGraph(graph, "en", { preferSourceText: false }))
      .toBe("Rinse the measuring cup with water; discard water");
    const thai = realizeInstructionGraph(graph, "th", { preferSourceText: false });
    expect(thai).toContain("ทิ้งน้ำ");
    expect(thai).not.toContain("ทิ้งด้วยน้ำ");
  });
});


describe("displayed quantity coverage in selected action objects", () => {
  it.each([
    ["numeric quantity text", "2 tablets", { text: "2 tablets", i18n: { en: "tablet", th: "เม็ด" } }, "Chew 2 tablets", "เคี้ยว 2 เม็ด"],
    ["word quantity text with a noun label", "two tablets", { text: "two tablets", i18n: { en: "tablet", th: "เม็ด" } }, "Chew 2 tablets", "เคี้ยว 2 เม็ด"],
    ["object with its own typed quantity", "two tablets", { text: "two tablets", normalized: "tablet", quantity: { value: 2, unit: "tab" } }, "Chew 2 tablets", "เคี้ยว 2 เม็ด"],
    ["independent medication noun", "two tablets", { text: "two tablets of calcium carbonate", i18n: { en: "calcium carbonate", th: "แคลเซียมคาร์บอเนต" } }, "Chew 2 tablets calcium carbonate", "เคี้ยว 2 เม็ดแคลเซียมคาร์บอเนต"]
  ] as const)("shows the complete dose once for %s", (_label, amountText, object, en, th) => {
    const source = "Chew " + object.text;
    const frame: AdviceFrame = { force: AdviceForce.Instruction,
      predicate: { lemma: "chew", display: "Chew", i18n: { th: "เคี้ยว" }, realizer: "relation-duration" },
      sourceText: source, span: { start: 0, end: source.length }, args: [
        { role: AdviceArgumentRole.Amount, text: amountText, quantity: { value: 2, unit: "tab" } }, { role: AdviceArgumentRole.Theme, ...object }
      ] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: source, actions: [frame] })!] };
    const course = importCanonicalCourse([row]), projected = projectCanonicalCourse(course);
    for (const input of [[row], course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th + ".");
    }
    expect(realizeInstructionAction(frame, "en")).toBe(en);
    expect(realizeInstructionAction(frame, "th")).toBe(th);
  });
});


describe("independent procedure criteria and explicit instruments", () => {
  it.each([
    ["none", undefined], ["time", undefined], ["activity", undefined],
    ["time", AdviceRelation.Until], ["activity", AdviceRelation.Until]
  ] as const)("retains rinse result with %s adjunct and %s result governor", (adjunct, resultRelation) => {
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "rinse", display: "Rinse", semanticClass: "cleanse",
        realizer: "site-relation", i18n: { th: "ล้าง" } },
      relation: adjunct === "none" ? undefined : AdviceRelation.After,
      span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Site, text: "the wound", normalized: "wound",
          i18n: { en: "the wound", th: "แผล" } },
        { role: AdviceArgumentRole.Result, text: "clear", normalized: "clear", relation: resultRelation,
          i18n: { en: "clear", th: "ใส" } },
        ...(adjunct === "time" ? [{ role: AdviceArgumentRole.Time, text: "09:00", normalized: "09:00",
          relation: AdviceRelation.After }] : adjunct === "activity" ? [{
          role: AdviceArgumentRole.Activity, text: "use", normalized: "use", conceptId: "use",
          relation: AdviceRelation.After, i18n: { en: "use", th: "ใช้ยา" }
        }] : [])
      ] };
    expect(frame.args.some(arg => arg.role === AdviceArgumentRole.Result)).toBe(true);
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!] };
    for (const input of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/until clear/g) ?? []).toHaveLength(1);
      expect(th.match(resultRelation ? /จนกว่าใส/g : /ให้ใส/g) ?? []).toHaveLength(1);
      if (adjunct === "time") {
        expect(en).toContain("09:00");
        expect(th).toContain("09:00");
      }
      if (adjunct === "activity") {
        expect(en).toContain("after use");
        expect(th).toContain("หลังใช้ยา");
      }
    }
  });

  it.each([
    ["cover with occlusive dressing", true],
    ["must cover with occlusive dressing", true],
    ["may cover with occlusive dressing", false],
    ["must not cover with occlusive dressing", false],
    ["must cover with occlusive dressing if instructed", false]
  ] as const)("keeps only unconditional required topical technique for %s", (tail, required) => {
    const parsed = parsePublicSig("Apply ointment then " + tail);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const projection = projectCanonicalCourse(importCanonicalCourse(input));
      const r5 = projection.fhir[0], r6 = projection.fhirNext.step![0].component[0];
      for (const row of [r5, r6]) {
        expect(row.route?.coding?.some(coding => coding.code === "OCDRESTA") ?? false).toBe(required);
        expect(row.method?.coding?.some(coding => coding.code === "447056002") ?? false).toBe(required);
      }
    }
  });

  it.each([AdviceRelation.With, AdviceRelation.Without, undefined])(
    "retains only an explicitly attached container accompaniment (%s)", relation => {
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "moisten", display: "Moisten", semanticClass: "prepare" },
      span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Object, text: "gauze", normalized: "gauze",
          i18n: { en: "gauze", th: "ผ้าก๊อซ" } },
        { role: AdviceArgumentRole.Container, text: "spray bottle", normalized: "spray bottle",
          relation, i18n: { en: "spray bottle", th: "ขวดสเปรย์" } }
      ] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!] };
    for (const input of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("gauze");
      expect(th).toContain("ผ้าก๊อซ");
      expect(en.includes("spray bottle")).toBe(relation !== undefined);
      expect(th.includes("ขวดสเปรย์")).toBe(relation !== undefined);
      if (relation) expect(en).toContain((relation === AdviceRelation.With ? "with " : "without ") + "spray bottle");
    }
  });
});


describe("independent clock and accompaniment relation ownership", () => {
  it.each([
    [AdviceRelation.With, undefined, true, "at 08:00", AdviceRelation.With],
    [AdviceRelation.With, undefined, true, "at 08:00", undefined],
    [AdviceRelation.With, AdviceRelation.Before, true, "before 08:00", AdviceRelation.With],
    [AdviceRelation.Before, undefined, false, "before 08:00", undefined]
  ] as const)("keeps frame %s and Time %s on their selected arguments", (relation, timeRelation, water, clockPhrase, waterRelation) => {
    const frame: AdviceFrame = { force: AdviceForce.Sequence, predicate: { lemma: "swallow", display: "Swallow",
      semanticClass: "ingest" }, relation, span: { start: 0, end: 0 }, sourceText: "", args: [
      { role: AdviceArgumentRole.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" } },
      ...(water ? [{ role: AdviceArgumentRole.Substance, text: "water", normalized: "water", conceptId: "water",
        relation: waterRelation }] : []),
      { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00", relation: timeRelation }
    ] };
    const row: FhirDosage = { method: { text: "Swallow" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
    expect(realizeInstructionAction(frame, "en")).toContain(clockPhrase);
    for (const dosage of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain(clockPhrase);
      expect(en).not.toContain("with 08:00");
      if (water) expect(en.match(/with water/g)).toHaveLength(1);
    }
  });
  it("covers an identical scheduled point without losing the water relation", () => {
    const frame: AdviceFrame = { force: AdviceForce.Sequence, predicate: { lemma: "swallow", display: "Swallow",
      semanticClass: "ingest" }, relation: AdviceRelation.With, span: { start: 0, end: 0 }, sourceText: "", args: [
      { role: AdviceArgumentRole.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" } },
      { role: AdviceArgumentRole.Substance, text: "water", normalized: "water", conceptId: "water", relation: AdviceRelation.With },
      { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00" }
    ] };
    const row: FhirDosage = { method: { text: "Swallow" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { timeOfDay: ["08:00:00"] } },
      extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
    for (const dosage of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
      const display = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(display.match(/8:00 am/g) ?? [], display).toHaveLength(1);
      expect(display).toContain("at 8:00 am");
      expect(display).toContain("with water");
      expect(display).not.toContain("with 08:00");
    }
  });
});

describe("dose-defining quantified rinse complement", () => {
  it.each([
    ["Rinse mouth without 15 mL mouthwash", AdviceArgumentRole.Substance, "15 mL mouthwash", { value: 15, unit: "mL" }],
    ["Gargle with syringe", AdviceArgumentRole.Object, "syringe", undefined]
  ] as const)("keeps an excluded material or instrument out of the medication dose: %s", (source, role, text, quantity) => {
    const action = parseInstructionActions(source)[0];
    const companion = action.args.find(arg => arg.role === role);
    expect(companion).toMatchObject({ text });
    expect(companion?.quantity).toEqual(quantity);
    expect(action.args.find(arg => arg.role === AdviceArgumentRole.Amount)).toBeUndefined();
    expect(parsePublicSig(source).meta.canonical.clauses[0].dose).toBeUndefined();
  });

  it.each([
    ["Rinse mouth", "rinse_mouth", "15 mL"], ["Rinse mouth", "rinse_mouth", "10-15 mL"],
    ["Gargle", "gargle", "15 mL"], ["Swish", "swish", "15 mL"]
  ] as const)("retains %s (%s) %s as the dose and its measured material", (head, lemma, amount) => {
    const source = head + " with " + amount + " of chlorhexidine for 30 seconds, then spit out";
    const parsed = parsePublicSig(source);
    const frame = parsed.meta.canonical.clauses[0].instructionGraph!.actions.find(action =>
      action.predicate.lemma === lemma)!;
    const quantity = amount === "15 mL" ? { value: 15, unit: "mL" } : { range: { low: 10, high: 15 }, unit: "mL" };
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toMatchObject(quantity);
    const material = frame.args.find(arg => arg.role === AdviceArgumentRole.Substance &&
      arg.relation === AdviceRelation.With)!;
    expect(material.quantity).toMatchObject(quantity);
    expect(source.slice(material.span!.start, material.span!.end)).toContain("chlorhexidine");
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
      .toMatchObject({ value: 30, unit: "s" });
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject(quantity);
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const row = projectCanonicalCourse(importCanonicalCourse(dosage)).fhir[0];
      if (amount === "15 mL") expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 15, unit: "mL" });
      else expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 10, unit: "mL" }, high: { value: 15, unit: "mL" } });
      const display = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(display.toLowerCase()).toContain("chlorhexidine");
      expect(display.toLowerCase()).toContain("spit");
      expect(display).toMatch(/30\s*(seconds|sec|s)/);
      expect(display.match(/mL/g)).toHaveLength(1);
    }
  });

  it.each(["Rinse the wound with 15 mL saline", "Rinse mouth with water for 30 seconds"])(
    "does not invent a dose from a nondose material or duration: %s", source => {
    const frame = parseInstructionActions(source)[0];
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Amount)).toBeUndefined();
  });

  it("keeps a negated measured rinse out of the positive dose", () => {
    const parsed = parsePublicSig("Do not rinse mouth with 15 mL of chlorhexidine for 30 seconds");
    expect(parsed.meta.canonical.clauses[0].dose).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].instructionGraph!.actions[0].polarity).toBe(AdvicePolarity.Negate);
  });

  it("keeps a separately authored swallow dose distinct from its water quantity", () => {
    const parsed = parsePublicSig("Swallow 1 tablet with 200 mL water");
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    const frame = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Substance)?.quantity).toMatchObject({ value: 200, unit: "mL" });
  });
});


describe("composition hygiene and administration ownership", () => {
  it.each([
    ["Wash hands after applying cream to left arm twice daily", "wash", "apply", undefined],
    ["Wash hands after applying 1 FTU to left arm twice daily", "wash", "apply", { value: 1, unit: "FTU" }],
    ["ล้างมือหลังทายาที่แขนซ้าย วันละ 2 ครั้ง", "wash", "apply", undefined],
    ["ล้างมือ หลัง ทายาที่แขนซ้าย วันละ 2 ครั้ง", "wash", "apply", undefined],
    ["ทายาที่แขนซ้าย วันละ 2 ครั้ง ล้างมือหลังทา", "wash", "apply", undefined],
    ["Rinse mouth after inhaling 2 puffs twice daily", "rinse_mouth", "inhale", { value: 2, unit: "puff" }],
    ["บ้วนปากหลังสูดยา 2 พัฟ วันละ 2 ครั้ง", "rinse_mouth", "inhale", { value: 2, unit: "puff" }],
    ["บ้วนปาก หลัง สูดยา 2 พัฟ วันละ 2 ครั้ง", "rinse_mouth", "inhale", { value: 2, unit: "puff" }]
  ] as const)("keeps each action's site, quantity and sequence: %s", (source, procedure, administration, dose) => {
    const parsed = parsePublicSig(source);
    const clauses = parsed.meta.canonical.clauses;
    const methodCode = administration === "apply" ? "738991002" : "740666001";
    const clause = clauses.find(candidate => candidate.method?.coding?.code === methodCode)!;
    expect(clause).toBeDefined();
    const graph = clause.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toContain(procedure);
    const primary = graph.primaryOwnership?.administrationActionIndex;
    if (primary !== undefined) expect(graph.actions[primary].predicate.lemma).toBe(administration);
    expect(graph.primaryAdministrationSpan).toBeDefined();
    expect(clause.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(clause.dose).toEqual(dose);
    const adjunct = graph.actions.find(action => action.predicate.lemma === procedure)!;
    expect(adjunct.args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
    if (procedure === "wash") {
      expect(adjunct.args.find(arg => arg.role === AdviceArgumentRole.Site)?.text).toMatch(/hands|มือ/u);
      expect(clause.site?.text).toMatch(/left arm|แขนซ้าย/u);
    }
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const before = JSON.stringify(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (procedure === "wash") {
        expect(en).toMatch(/wash (?:the )?hands?/i);
        expect(en).not.toMatch(/wash left arm/i);
        expect(th).toContain("ล้างมือ");
        expect(th).not.toContain("ล้างแขนซ้าย");
        expect(en.toLowerCase().indexOf("apply")).toBeLessThan(en.toLowerCase().indexOf("wash"));
        if (dose) expect(en).toMatch(/1 FTU/i);
      } else {
        expect(en).toMatch(/Inhale 2 puffs/);
        expect(en.indexOf("Inhale")).toBeLessThan(en.toLowerCase().indexOf("rinse mouth"));
        expect(th.indexOf("สูด")).toBeLessThan(th.indexOf("บ้วนปาก"));
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a nested anatomical complement out of generic instruction fallback", () => {
    const parsed = parsePublicSig("apply 1 FTU to lesion on back of left hand bid");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 1, unit: "FTU" });
    expect(clause.site?.text).toContain("lesion");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const display = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(display).toMatch(/1 FTU/i);
      expect(display).toMatch(/lesion/i);
      expect(display).toMatch(/back of (?:the )?left hand/i);
      expect(display).not.toMatch(/take on/i);
    }
  });

  it("keeps a standalone wash administration and a bare activity complement", () => {
    const primary = parsePublicSig("Wash left arm twice daily").meta.canonical.clauses[0];
    expect(primary.method?.coding?.code).toBe("785900008");
    expect(primary.site?.text).toContain("left arm");
    const actions = parseInstructionActions("Wash hands after application");
    expect(actions.map(action => action.predicate.lemma)).toEqual(["wash"]);
    expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Site)?.text).toBe("hands");
    expect(realizeInstructionAction(actions[0], "en")).toMatch(/Wash hands after application/i);
  });
});

describe("composition independent preparation before reordered primary", () => {
  it.each(["source", "then", "after"] as const)("retains %s preparation order through fresh graph interchange", ordering => {
    const graph: CanonicalInstructionGraph = {
      sourceText: "rinse mouth; shake inhaler; inhale 2 puffs", sourceLocale: "en",
      primaryAdministrationSpan: { start: 28, end: 42 }, primaryOwnership: { administrationActionIndex: 2 },
      actions: [
        { force: AdviceForce.Instruction, predicate: { lemma: "rinse", display: "Rinse",
          i18n: { en: "Rinse", th: "บ้วน" }, semanticClass: "hygiene", realizer: "site-relation" },
          args: [{ role: AdviceArgumentRole.Site, text: "mouth", normalized: "mouth", conceptId: "mouth",
            i18n: { en: "mouth", th: "ปาก" } }], span: { start: 0, end: 11 }, sourceText: "rinse mouth", sequenceIndex: 0 },
        { force: AdviceForce.Instruction, predicate: { lemma: "shake", display: "Shake",
          i18n: { en: "Shake", th: "เขย่า" }, semanticClass: "preparation" },
          args: [{ role: AdviceArgumentRole.Object, text: "inhaler", normalized: "inhaler", conceptId: "inhaler",
            i18n: { en: "inhaler", th: "เครื่องพ่นยา" } }], span: { start: 13, end: 26 }, sourceText: "shake inhaler", sequenceIndex: 1 },
        { force: AdviceForce.Instruction, predicate: { lemma: "inhale", display: "Inhale",
          i18n: { en: "Inhale", th: "สูด" }, semanticClass: "administration" },
          args: [{ role: AdviceArgumentRole.Amount, text: "2 puffs", quantity: { value: 2, unit: "puff" } }],
          span: { start: 28, end: 42 }, sourceText: "inhale 2 puffs", sequenceIndex: 2 }
      ],
      relations: [
        { kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 2, text: "after" },
        ...(ordering === "source" ? [] : [{ kind: ordering === "then" ? AdviceRelation.Then : AdviceRelation.After,
          fromActionIndex: 1, toActionIndex: 2, text: ordering }])
      ]
    };
    const pre = realizeInstructionGraph(graph, "en", { position: "pre" });
    expect(pre).toBe(ordering === "after" ? undefined : "Shake inhaler");
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 2, unit: "puff" } }],
      route: { coding: [{ system: "http://snomed.info/sct", code: "447694001" }] },
      timing: { repeat: { frequency: 2, period: 1, periodUnit: "d" } },
      extension: [buildInstructionGraphExtension(graph)!] };
    for (const input of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
      const before = JSON.stringify(input);
      for (const locale of ["en", "th"]) {
        const display = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const shake = display.toLowerCase().indexOf(locale === "en" ? "shake" : "เขย่า");
        const inhale = display.toLowerCase().indexOf(locale === "en" ? "inhale" : "สูด");
        const rinse = display.toLowerCase().indexOf(locale === "en" ? "rinse" : "บ้วน");
        expect(shake).toBeGreaterThanOrEqual(0);
        expect(rinse).toBeGreaterThan(inhale);
        if (ordering === "after") expect(shake).toBeGreaterThan(inhale);
        else expect(shake).toBeLessThan(inhale);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("composition sibling administration action ownership", () => {
  it.each([
    { source: "Rinse mouth after spraying 2 puffs twice daily", action: "spray", method: "738996007", procedure: "rinse_mouth", dose: { value: 2, unit: "puff" }, before: false },
    { source: "บ้วนปากหลังพ่นยา 2 พัฟ วันละ 2 ครั้ง", action: "spray", method: "738996007", procedure: "rinse_mouth", dose: { value: 2, unit: "puff" }, before: false },
    { source: "Wash hands after instilling 1 drop to right eye twice daily", action: "instill", method: "738994005", procedure: "wash", dose: { value: 1, unit: "drop" }, before: false, site: /right eye|ตาขวา/u },
    { source: "ล้างมือหลังหยอดยา 1 หยดที่ตาขวา วันละ 2 ครั้ง", action: "instill", method: "738994005", procedure: "wash", dose: { value: 1, unit: "drop" }, before: false, site: /right eye|ตาขวา/u },
    { source: "Wash hands before injecting 1 mL twice daily", action: "inject", method: "740685003", procedure: "wash", dose: { value: 1, unit: "mL" }, before: true },
    { source: "ล้างมือก่อนฉีดยา 1 mL วันละ 2 ครั้ง", action: "inject", method: "740685003", procedure: "wash", dose: { value: 1, unit: "mL" }, before: true },
    { source: "ล้างมือหลังหยอดตาขวา 1 หยด วันละ 2 ครั้ง", action: "instill", method: "738994005", procedure: "wash", dose: { value: 1, unit: "drop" }, before: false, site: /right eye|ตาขวา/u },
    { source: "ล้างมือหลังพ่นจมูก 1 พัฟ วันละ 2 ครั้ง", action: "spray", method: "738996007", procedure: "wash", dose: { value: 1, unit: "puff" }, before: false, site: /nose|จมูก/u }
  ])("keeps sibling action, amount, target and order: $source", ({ source, action, method, procedure, dose, before, site }) => {
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses.find(candidate => candidate.method?.coding?.code === method);
    expect(clause).toBeDefined();
    expect(clause!.dose).toEqual(dose);
    expect(clause!.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    if (site) expect(clause!.site?.text).toMatch(site);
    const graph = clause!.instructionGraph!;
    const adjunct = graph.actions.find(candidate => candidate.predicate.lemma === procedure)!;
    expect(adjunct).toBeDefined();
    expect(adjunct.args.filter(arg => arg.role === AdviceArgumentRole.Amount)).toEqual([]);
    if (procedure === "wash") expect(adjunct.args.find(arg => arg.role === AdviceArgumentRole.Site)?.text).toMatch(/hands|มือ/u);
    expect(graph.primaryAdministrationSpan).toBeDefined();
    const primary = graph.primaryOwnership?.administrationActionIndex;
    if (primary !== undefined) expect(graph.actions[primary].predicate.lemma).toBe(action);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const primaryAt = en.toLowerCase().indexOf(action);
      const procedureAt = en.toLowerCase().indexOf(procedure === "wash" ? "wash" : "rinse");
      expect(primaryAt).toBeGreaterThanOrEqual(0);
      expect(procedureAt).toBeGreaterThanOrEqual(0);
      expect(before ? procedureAt < primaryAt : primaryAt < procedureAt).toBe(true);
      expect(en).toMatch(new RegExp("\\b" + dose.value + "\\s*" + dose.unit + "(?:s)?\\b", "i"));
      if (procedure === "wash") {
        expect(en).toMatch(/wash (?:the )?hands?/i);
        expect(en).not.toMatch(/wash (?:the )?(?:right eye|nose)/i);
        expect(th).toContain("ล้างมือ");
        expect(th).not.toMatch(/ล้าง(?:ตาขวา|จมูก)/u);
      } else {
        expect(en).toMatch(/rinse mouth/i);
        expect(th).toContain("บ้วนปาก");
      }
    }
  });

  it.each([
    "Wash hands after instilling",
    "Rinse mouth after spraying",
    "Wash hands before injecting",
    "Wash hands after instilling with 10 mL water",
    "Wash hands after instilling for 10 minutes"
  ])("retains a bare or locally modified activity without a new administration: %s", source => {
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toMatch(/wash|rinse_mouth/u);
    expect(actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Amount)).toEqual([]);
  });

  it.each([
    ["ห้ามพ่นยา 2 พัฟ", "spray", 2],
    ["ห้ามหยอดยา 1 หยด", "instill", 1],
    ["ห้ามฉีดยา 1 mL", "inject", 1]
  ] as const)("retains negation on the registered medication action: %s", (source, action, value) => {
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe(action);
    expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
    expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(value);
  });
});


describe("compound medication products before anatomy", () => {
  it.each([
    ["Wait 5 minutes after instilling eye drops", "wait", "eye drops"],
    ["Wait 5 minutes after instilling ear drops", "wait", "ear drops"],
    ["Wait 5 minutes after instilling ear drop", "wait", "ear drop"],
    ["Wash hands after applying skin cream", "wash", "skin cream"],
    ["Wash hands after applying scalp lotion", "wash", "scalp lotion"],
    ["Wash hands after applying skin ointment", "wash", "skin ointment"],
    ["Wash hands after applying skin gel", "wash", "skin gel"],
    ["Wash hands after applying eye ointment", "wash", "eye ointment"],
    ["Wash hands after applying body lotion", "wash", "body lotion"],
    ["Wash hands after applying lip balm", "wash", "lip balm"]
  ])("keeps the complete product in its temporal activity: %s", (source, procedure, product) => {
    const actions = parseInstructionActions(source);
    expect(actions.map(action => action.predicate.lemma)).toEqual([procedure]);
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toContain(product);
      expect(text).toContain("after");
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.some(member => member.syntax?.instructionGraph?.actions.some(
        action => action.predicate.semanticClass === "administration"))).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("lets a registered compound object own its anatomical modifier", () => {
    const source = "Wash hands after applying eye dressing";
    const actions = parseInstructionActions(source, 0, { instructionConceptMap: {
      "eye dressing": { code: "clinic-eye-dressing", role: AdviceArgumentRole.Object, display: "eye dressing" }
    } });
    expect(actions.map(action => action.predicate.lemma)).toEqual(["wash"]);
  });
});

describe("taking and inserting administration ownership", () => {
  it.each([
    { source: "Do not lie down for 30 minutes after taking 1 tablet once weekly", action: "take", method: "738990001", procedure: "lie-down", unit: "tab", weekly: true },
    { source: "Wash hands after inserting 1 suppository rectally at bedtime", action: "insert", method: "738993004", procedure: "wash", unit: "suppository", bedtime: true },
    { source: "ล้างมือหลังรับประทานยา 1 เม็ด วันละ 2 ครั้ง", action: "take", method: "738990001", procedure: "wash", unit: "tab" },
    { source: "ล้างมือหลังกินยา 1 เม็ด วันละ 2 ครั้ง", action: "take", method: "738990001", procedure: "wash", unit: "tab" },
    { source: "ล้างมือหลังทานยา 1 เม็ด วันละ 2 ครั้ง", action: "take", method: "738990001", procedure: "wash", unit: "tab" },
    { source: "ล้างมือหลังสอดยา 1 เม็ด ก่อนนอน", action: "insert", method: "738993004", procedure: "wash", unit: "tab", bedtime: true }
  ])("keeps the primary dose separate from counseling: $source", ({ source, action, method, procedure, unit, weekly, bedtime }) => {
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses.find(candidate => candidate.method?.coding?.code === method);
    expect(clause).toBeDefined();
    expect(clause!.dose).toMatchObject({ value: 1, unit });
    if (weekly) expect(clause!.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "wk" });
    else if (bedtime) expect(clause!.schedule?.when).toContain("HS");
    else expect(clause!.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const graph = clause!.instructionGraph!;
    expect(graph.actions.find(frame => frame.predicate.lemma === action)?.args).toContainEqual(
      expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit } }));
    if (unit === "suppository") expect(clause!.route?.text).toBe("rectal");
    const adjunct = graph.actions.find(frame => frame.predicate.lemma === procedure)!;
    expect(adjunct).toBeDefined();
    expect(adjunct.args.filter(argument => argument.role === AdviceArgumentRole.Amount)).toEqual([]);
    if (weekly) {
      expect(adjunct.polarity).toBe(AdvicePolarity.Negate);
      expect(adjunct.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
        quantity: { value: 30, unit: "min" } }));
    } else expect(adjunct.args.find(argument => argument.role === AdviceArgumentRole.Site)?.text).toMatch(/hands|มือ/u);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const primaryAt = text.indexOf(action), procedureAt = text.indexOf(procedure === "wash" ? "wash" : "lie down");
      expect(primaryAt).toBeGreaterThanOrEqual(0);
      expect(procedureAt).toBeGreaterThan(primaryAt);
      expect(text).toMatch(/1 (?:tablet|suppository)/);
      if (weekly) expect(text).toContain("30 minutes");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    "Remain upright after taking", "Wash hands before taking medication",
    "Wash hands after inserting", "Wash hands after inserting rectally", "ล้างมือหลังสอดยา"
  ])("retains a bare administration activity: %s", source => {
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.semanticClass).not.toBe("administration");
  });

  it.each([
    ["ห้ามรับประทานยา 1 เม็ด", "take"], ["ห้ามกินยา 1 เม็ด", "take"],
    ["ห้ามทานยา 1 เม็ด", "take"], ["ห้ามสอดยา 1 เม็ด", "insert"]
  ])("retains negation on a medication alias: %s", (source, action) => {
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe(action);
    expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
    expect(actions[0].args.find(argument => argument.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(1);
  });
});


describe("complete registered action objects", () => {
  const options: ParseOptions = { instructionConceptMap: {
    "eye protective dressing": { code: "clinic-eye-dressing", role: AdviceArgumentRole.Object,
      display: "eye protective dressing", aliases: ["eye sterile protective dressing"] }
  } };
  it.each(["eye protective dressing", "eye sterile protective dressing"])(
    "keeps the complete registered %s as a temporal complement", product => {
      const source = "Wash hands after applying " + product;
      const actions = parseInstructionActions(source, 0, options);
      expect(actions.map(action => action.predicate.lemma)).toEqual(["wash"]);
      const parsed = parsePublicSig(source, options), before = JSON.stringify(parsed);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.flatMap(member => member.syntax?.instructionGraph?.actions.map(
          action => action.predicate.lemma) ?? [])).toEqual(["wash"]);
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        expect(text).toContain("after"); expect(text).toContain(product);
      }
      expect(JSON.stringify(parsed)).toBe(before);
    });

  it("retains an explicit measured administration of the same registered object", () => {
    const source = "Wash hands after applying 1 g of eye protective dressing";
    const actions = parseInstructionActions(source, 0, options);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["wash", "apply"]);
    expect(actions[0].args.some(argument => argument.role === AdviceArgumentRole.Amount)).toBe(false);
    expect(actions[1].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount,
      quantity: { value: 1, unit: "g" } }));
  });
});


describe("registered product heads retain anatomical opposition", () => {
  it.each([
    ["Wash hands after applying to skin", "wash", "apply", "skin"],
    ["Wait 5 minutes after instilling into left ear", "wait", "instill", "left ear"],
    ["Wash hands after applying skin", "wash", "apply", "skin"]
  ])("preserves a real anatomical administration target: %s", (source, procedure, action, site) => {
    const actions = parseInstructionActions(source);
    expect(actions.map(frame => frame.predicate.lemma)).toEqual([procedure, action]);
    expect(actions[1].args.some(argument => argument.role === AdviceArgumentRole.Site &&
      argument.text.includes(site))).toBe(true);
  });

  it("preserves a measured administration of an anatomically modified product", () => {
    const source = "Wash hands after applying 1 g of skin cream";
    const actions = parseInstructionActions(source);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["wash", "apply"]);
    expect(actions[0].args.some(argument => argument.role === AdviceArgumentRole.Amount)).toBe(false);
    expect(actions[1].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "g" }
    }));
  });
});


describe("selected activity ownership with medication action aliases", () => {
  it.each([["on Monday", "mon"], ["at 08:00", "08:00:00"]])(
    "retains a known Time after the selected activity: %s", (tail, normalized) => {
      const actions = parseInstructionActions("Wash hands before use " + tail);
      expect(actions.map(action => action.predicate.lemma)).toEqual(["wash"]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Activity, conceptId: "use", text: "use"
      }));
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, normalized
      }));
    });

  it("does not substitute a procedural head's selected object for its complete event", () => {
    const actions = parseInstructionActions("ล้างมือหลังหยุดใช้", 0, { locale: "th" });
    expect(actions.map(action => action.predicate.lemma)).toEqual(["wash"]);
    const event = actions[0].args.find(argument => argument.text === "หยุดใช้");
    expect(event).toMatchObject({ role: AdviceArgumentRole.Activity, text: "หยุดใช้" });
    expect(event?.conceptId).not.toBe("use");
  });

  it.each(["รับประทานยา", "กินยา", "ทานยา"])(
    "retains the declared medication event for the complete alias %s", alias => {
      const source = "ไม่ควรนอนราบทันทีหลัง" + alias;
      const actions = parseInstructionActions(source, 0, { locale: "th" });
      expect(actions.map(action => action.predicate.lemma)).toEqual(["lie-down"]);
      expect(actions[0]).toMatchObject({ polarity: AdvicePolarity.Negate,
        modality: AdviceModality.Should, relation: AdviceRelation.After });
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Activity, conceptId: "medication-administration", text: alias,
        coding: expect.objectContaining({ code: "18629005" })
      }));
    });

  it.each([
    ["ล้างมือก่อนหยอดตา หยอดตาขวา 1 หยด แล้วหลับตา", "หยอดตา", ["wash", "instill", "close"]],
    ["Wash hands before applying behind the left ear apply 1 g behind the left ear", "applying behind the left ear", ["wash", "apply"]],
    ["Wash hands before instilling into left eye instill 1 drop into left eye", "instilling into left eye", ["wash", "instill"]],
    ["Wash hands before applying to left knee apply 1 g to left knee", "applying to left knee", ["wash", "apply"]],
    ["Wash hands before instilling in left eye instill 1 drop in left eye", "instilling in left eye", ["wash", "instill"]],
    ["Wash hands before applying on left knee apply 1 g on left knee", "applying on left knee", ["wash", "apply"]],
    ["Wash hands before applying to skin behind the left ear apply 1 g behind the left ear", "applying to skin behind the left ear", ["wash", "apply"]],
    ["Wash hands before applying to skin on left arm apply 1 g to skin on left arm", "applying to skin on left arm", ["wash", "apply"]]
  ] as const)("retains the complete governed event before its repeated action: %s", (source, event, heads) => {
    const actions = parseInstructionActions(source);
    expect(actions.map(action => action.predicate.lemma)).toEqual(heads);
    expect(actions[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Activity, text: event
    }));
    expect(actions[0].sourceText).toContain(event);
    expect(actions[1].args.some(argument => argument.role === AdviceArgumentRole.Amount)).toBe(true);
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const frames = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(frames.some(frame => frame.predicate.lemma === "wash" && frame.args.some(
        argument => argument.role === AdviceArgumentRole.Activity && argument.text === event))).toBe(true);
      expect(frames.filter(frame => frame.sourceText === event)).toEqual([]);
    }
  });

  it.each([
    ["Wash hands before applying skin; apply 1 g to skin", ["wash", "apply", "apply"]],
    ["Wash hands before applying skin then apply 1 g to skin", ["wash", "apply", "apply"]],
    ["Wash hands before applying skin instill 1 drop into left eye", ["wash", "apply", "instill"]],
    ["Wash hands before applying 1 g to skin apply 2 g to skin", ["wash", "apply", "apply"]],
    ["Wash hands before applying to skin and an unrecognized site apply 1 g to skin", ["wash", "apply", "apply"]],
    ["Wash hands before applying to skin beyond an unrecognized landmark apply 1 g to skin", ["wash", "apply", "apply"]],
    ["Wash hands before applying to skin behind an unrecognized landmark apply 1 g to skin", ["wash", "apply", "apply"]]
  ] as const)("keeps independently licensed administration boundaries: %s", (source, heads) => {
    expect(parseInstructionActions(source).map(action => action.predicate.lemma)).toEqual(heads);
  });
});


describe("occlusive technique material and recipient ownership", () => {
  it.each([
    ["Apply ointment then cover without an occlusive dressing", false, undefined],
    ["Apply ointment to the left knee then cover the right knee with an occlusive dressing", false, "right"],
    ["Apply ointment to the left knee then cover the left knee with an occlusive dressing", true, "left"],
    ["Apply ointment to the left knee then cover with an occlusive dressing", true, undefined]
  ] as const)("keeps the actual Cover relation and recipient: %s", (source, technique, recipient) => {
    const parsed = parsePublicSig(source);
    // Exercise native and JSON-fresh parser-produced wire representations.
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const projection = projectCanonicalCourse(importCanonicalCourse(input));
      for (const row of [projection.fhir[0], projection.fhirNext.step![0].component[0]]) {
        expect(row.route?.coding?.some(coding => coding.code === "OCDRESTA") ?? false).toBe(technique);
        expect(row.method?.coding?.some(coding => coding.code === "447056002") ?? false).toBe(technique);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (recipient) {
        expect(en.toLowerCase()).toContain("cover the " + recipient + " knee with an occlusive dressing");
        expect(th).toContain("ปิดคลุมเข่า" + (recipient === "right" ? "ขวา" : "ซ้าย") + "ด้วยแผ่นปิดแบบทึบ");
      } else if (!technique) {
        expect(en).toContain("without an occlusive dressing");
        expect(th).toContain("โดยไม่ใช้แผ่นปิดแบบทึบ");
      }
    }
  });

  const selected = (site: CanonicalSigClause["site"], recipient: AdviceArgument): CanonicalSigClause => ({
    ...parsePublicSig("Apply ointment").meta.canonical.clauses[0],
    method: { coding: { code: "738991002", system: "http://snomed.info/sct" } }, site,
    instructionGraph: { sourceText: "", actions: [{
      force: AdviceForce.Sequence, predicate: { lemma: "cover", realizer: "object-amount-material" },
      span: { start: 0, end: 0 }, sourceText: "", relation: AdviceRelation.With,
      args: [recipient, { role: AdviceArgumentRole.Material, text: "occlusive dressing",
        conceptId: "occlusive_dressing", i18n: { en: "an occlusive dressing", th: "แผ่นปิดแบบทึบ" } }]
    }] }
  });
  const knee = { text: "left knee", coding: { system: "http://snomed.info/sct", code: "82169009" } };
  const kneeRecipient: AdviceArgument = { role: AdviceArgumentRole.Site, text: "the left knee",
    coding: { system: "http://snomed.info/sct", code: "82169009" } };

  it.each([
    ["same selected anatomy", knee, kneeRecipient, true],
    ["legacy omitted namespace", knee, { ...kneeRecipient, coding: { code: "82169009" } }, true],
    ["different namespace", knee, { ...kneeRecipient,
      coding: { system: "urn:caller:anatomy", code: "82169009" } }, false],
    ["unknown namespace", knee, { ...kneeRecipient,
      coding: { code: "82169009", _system: { id: "unknown-system" } } }, false],
    ["no administration recipient", undefined, kneeRecipient, false],
    ["different finer anatomy", { text: "upper left eyelid", coding: { code: "8966001" } },
      { role: AdviceArgumentRole.Site, text: "lower left eyelid", coding: { code: "8966001" } }, false],
    ["same finer anatomy", { text: "upper left eyelid", coding: { code: "8966001" } },
      { role: AdviceArgumentRole.Site, text: "upper left eyelid", coding: { code: "8966001" } }, true]
  ] as const)("requires complete recipient agreement for %s", (_name, site, recipient, expected) => {
    expect(Boolean(instructionGraphAdministrationTechnique(selected(site, recipient)))).toBe(expected);
  });

  it.each(["the area", "the affected area", "the painful site", "the application site", "the site"])(
    "retains the selected administration target for the registered reference %s", recipient => {
      const parsed = parsePublicSig("Apply ointment to the left knee and cover " + recipient +
        " with an occlusive dressing");
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const projection = projectCanonicalCourse(importCanonicalCourse(input));
        for (const row of [projection.fhir[0], projection.fhirNext.step![0].component[0]]) {
          expect(row.route?.coding?.some(coding => coding.code === "OCDRESTA")).toBe(true);
          expect(row.method?.coding?.some(coding => coding.code === "447056002")).toBe(true);
        }
        expect(projection.fhir[0].site?.coding?.some(coding => coding.code === "82169009")).toBe(true);
        expect(projection.fhirNext.step![0].component[0].site?.concept?.coding
          ?.some(coding => coding.code === "82169009")).toBe(true);
      }
    }
  );

  const areaConceptSystem = "urn:ezmedicationinput:CodeSystem:medication-instruction-concept";
  const areaRecipient: AdviceArgument = { role: AdviceArgumentRole.Site, text: "the area",
    normalized: "the area", conceptId: "area",
    coding: { system: areaConceptSystem, code: "area" } };
  it.each([
    ["local registered concept", areaRecipient, true],
    ["registered body-site alias", { role: AdviceArgumentRole.Site, text: "บริเวณที่มีอาการ",
      normalized: "affected area" }, true],
    ["foreign concept namespace", { ...areaRecipient,
      coding: { system: "urn:caller:site", code: "area" } }, false],
    ["unknown concept namespace", { ...areaRecipient,
      coding: { code: "area", _system: { id: "unknown-system" } } }, false],
    ["incompatible additional coding", { ...areaRecipient,
      codings: [{ system: "urn:caller:site", code: "area" }] }, false],
    ["selected finer normalization", { ...areaRecipient, normalized: "upper left eyelid" }, false],
    ["selected different concept", { ...areaRecipient, conceptId: "wound" }, false],
    ["separately selected qualifier", { ...areaRecipient,
      components: [{ role: "qualifier", text: "upper left eyelid" }] }, false],
    ["explicit target-count mismatch", { ...areaRecipient, administrationTargetCount: 2 }, false],
    ["qualified spatial nominal", { role: AdviceArgumentRole.Site,
      text: "affected area behind the left ear", normalized: "affected area" }, false],
    ["unknown anatomical recipient", { role: AdviceArgumentRole.Site, text: "the wound",
      normalized: "wound" }, false],
    ["different uncoded anatomical recipient", { role: AdviceArgumentRole.Site,
      text: "affected eye", normalized: "affected eye" }, false],
    ["generic label with selected anatomy", { role: AdviceArgumentRole.Site,
      text: "affected area", normalized: "affected area", coding: kneeRecipient.coding }, false]
  ] satisfies Array<[string, AdviceArgument, boolean]>)("uses complete declared reference meaning for %s", (_name, recipient, expected) => {
    expect(Boolean(instructionGraphAdministrationTechnique(selected(knee, recipient)))).toBe(expected);
  });

  it.each(["the area", "the affected area"])("retains the implicit application recipient for %s", recipient => {
    const parsed = parsePublicSig("Apply ointment and cover " + recipient + " with an occlusive dressing");
    expect(parsed.fhir[0].route?.coding?.some(coding => coding.code === "OCDRESTA")).toBe(true);
    expect(parsed.fhirNext.step![0].component[0].method?.coding
      ?.some(coding => coding.code === "447056002")).toBe(true);
  });

  it("inherits the complete selected target count unless a reference explicitly disagrees", () => {
    const site = { text: "both hands", administrationTargetCount: 2 };
    expect(instructionGraphAdministrationTechnique(selected(site, areaRecipient))).toBeDefined();
    expect(instructionGraphAdministrationTechnique(selected(site,
      { ...areaRecipient, administrationTargetCount: 2 }))).toBeDefined();
    expect(instructionGraphAdministrationTechnique(selected(site,
      { ...areaRecipient, administrationTargetCount: 1 }))).toBeUndefined();
    expect(instructionGraphAdministrationTechnique(selected(undefined,
      { ...areaRecipient, administrationTargetCount: 2 }))).toBeUndefined();
  });

  describe("complete Cover recipient proof", () => {
    it.each([
      ["Apply ointment to the left knee and cover the other leg with an occlusive dressing", "other leg", false],
      ["Apply ointment to the left knee and cover the bottle with an occlusive dressing", "bottle", false],
      ["Apply ointment to the left knee and cover the product with an occlusive dressing", "product", false],
      ["Apply ointment to the left knee and cover the treated area with an occlusive dressing", "treated area", false],
      ["Apply ointment to the left knee and cover the site with an occlusive dressing", "site", true],
      ["Apply ointment to the left knee and cover the left knee with an occlusive dressing", "left knee", true],
      ["ทาครีมที่เข่าซ้าย จากนั้นปิดคลุมเข่าขวาด้วยแผ่นปิดแบบทึบ", "เข่าขวา", false],
      ["ทาครีมที่เข่าซ้าย จากนั้นปิดคลุมหน้าผากด้วยแผ่นปิดแบบทึบ", "หน้าผาก", false],
      ["ทาครีมที่เข่าซ้าย จากนั้นปิดคลุมเข่าซ้ายด้วยแผ่นปิดแบบทึบ", "เข่าซ้าย", true],
      ["ทาครีมที่เข่าซ้าย จากนั้นปิดคลุมบริเวณที่มีอาการด้วยแผ่นปิดแบบทึบ", "บริเวณที่มีอาการ", true]
    ] as const)("retains the authored recipient without bypassing agreement: %s", (source, recipient, expected) => {
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const projection = projectCanonicalCourse(importCanonicalCourse(input));
        for (const row of [projection.fhir[0], projection.fhirNext.step![0].component[0]]) {
          expect(row.route?.coding?.some(coding => coding.code === "OCDRESTA") ?? false).toBe(expected);
          expect(row.method?.coding?.some(coding => coding.code === "447056002") ?? false).toBe(expected);
        }
        const graph = parseInstructionGraphExtension(projection.fhir[0].extension)!;
        const cover = graph.actions.find(frame => frame.predicate.lemma === "cover")!;
        expect(cover.args.some(arg => arg.text.includes(recipient))).toBe(true);
        if (source.startsWith("Apply")) {
          const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
          expect(preview).toContain("cover");
          expect(preview).toContain(recipient);
        }
      }
    });

    const codeOnly: AdviceArgument = { role: AdviceArgumentRole.Site, text: "",
      conceptId: "area", coding: { system: areaConceptSystem, code: "area" } };
    it.each([
      ["selected concept and local coding", codeOnly, true],
      ["local coding only", { ...codeOnly, conceptId: undefined }, true],
      ["selected concept only", { ...codeOnly, coding: undefined }, true],
      ["registered external application-site coding", { role: AdviceArgumentRole.Object, text: "",
        coding: { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: "C77676" } }, true],
      ["foreign namespace", { ...codeOnly, coding: { system: "urn:caller:site", code: "area" } }, false],
      ["omitted local namespace", { ...codeOnly, coding: { code: "area" } }, false],
      ["unknown namespace", { ...codeOnly, coding: { code: "area", _system: { id: "unknown" } } }, false],
      ["incompatible selected concept", { ...codeOnly, conceptId: "bottle" }, false],
      ["incompatible complete text", { ...codeOnly, text: "the other leg" }, false],
      ["incompatible normalized identity", { ...codeOnly, normalized: "right knee" }, false],
      ["qualified complete nominal", { ...codeOnly, text: "the area behind the left ear" }, false]
    ] satisfies Array<[string, AdviceArgument, boolean]>)(
      "requires selected code and full reference agreement: %s", (_name, recipient, expected) => {
        expect(Boolean(instructionGraphAdministrationTechnique(selected(knee, recipient)))).toBe(expected);
      }
    );

    it.each([true, false])("retains code-only references through fresh wire with concept id %s", keepConceptId => {
      const recipient = { ...codeOnly, conceptId: keepConceptId ? "area" : undefined };
      const row: FhirDosage = {
        route: { coding: [{ system: "http://snomed.info/sct", code: "6064005" }] },
        method: { coding: [{ system: "http://snomed.info/sct", code: "738991002" }] },
        site: { text: "left knee", coding: [knee.coding] },
        extension: [buildInstructionGraphExtension(selected(knee, recipient).instructionGraph!)!]
      };
      for (const input of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
        const projection = projectCanonicalCourse(importCanonicalCourse(input));
        const context = deserializeCanonicalContext(projection.fhir[0]);
        const retained = context.instructionGraph!.actions[0].args[0];
        expect(retained).toMatchObject({ role: AdviceArgumentRole.Site, text: "",
          coding: { system: areaConceptSystem, code: "area" } });
        expect(retained.conceptId).toBe(keepConceptId ? "area" : undefined);
        expect(instructionGraphAdministrationTechnique(context)?.route?.coding
          ?.some(coding => coding.code === "OCDRESTA")).toBe(true);
        // Ordinary conversion retains authored route/method codings; the
        // graph's declared reference remains available to the semantic owner.
        expect(projection.fhir[0].route?.coding).toEqual(row.route?.coding);
        expect(projection.fhir[0].method?.coding).toEqual(row.method?.coding);
      }
    });
  });

  it("does not promote an unrelated method namespace", () => {
    const clause = selected(knee, kneeRecipient);
    clause.method!.coding!.system = "urn:caller:method";
    expect(instructionGraphAdministrationTechnique(clause)).toBeUndefined();
  });

  it.each([
    [AdviceRelation.Before, AdviceRelation.With, false],
    [AdviceRelation.Without, AdviceRelation.With, true],
    [AdviceRelation.With, AdviceRelation.Without, false],
    [AdviceRelation.Without, undefined, false]
  ] as const)("uses Material %s/%s attachment independently of the frame", (frameRelation, relation, expected) => {
    const clause = selected(knee, kneeRecipient);
    const action = clause.instructionGraph!.actions[0];
    action.relation = frameRelation;
    action.args[1].relation = relation;
    expect(Boolean(instructionGraphAdministrationTechnique(clause))).toBe(expected);
  });

  it("retains a fresh typed Cover Site together with its amount and material in both locales", () => {
    const frame = selected(knee, kneeRecipient).instructionGraph!.actions[0];
    frame.args.push({ role: AdviceArgumentRole.Amount, text: "2 layers",
      quantity: { value: 2, unit: "layers" }, i18n: { en: "2 layers", th: "2 ชั้น" } });
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!] };
    const before = JSON.stringify(row);
    for (const input of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("cover the left knee 2 layers with an occlusive dressing");
      // An unregistered authored unit remains intact in the other locale.
      expect(th).toContain("ปิดคลุมเข่าซ้าย 2 layersด้วยแผ่นปิดแบบทึบ");
    }
    expect(JSON.stringify(row)).toBe(before);
  });

  it("retains the complete authored spatial Site ahead of its broader normalized label", () => {
    const frame = selected(knee, { role: AdviceArgumentRole.Site, text: "behind the left ear",
      normalized: "left ear", coding: { system: "http://snomed.info/sct", code: "89644007" } })
      .instructionGraph!.actions[0];
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!] };
    for (const input of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ปิดคลุมด้านหลังหูซ้ายด้วยแผ่นปิดแบบทึบ");
    }
  });

  it("keeps a selected Site translation ahead of registered anatomical wording", () => {
    const frame = selected(knee, { ...kneeRecipient, i18n: { th: "บริเวณเข่าซ้ายตามที่ระบุ" } })
      .instructionGraph!.actions[0];
    expect(realizeInstructionAction(frame, "th")).toContain("ปิดคลุมบริเวณเข่าซ้ายตามที่ระบุด้วยแผ่นปิดแบบทึบ");
  });
});


describe("selected condition source authority", () => {
  const frameAt = (input: string, text: string, lemma: string): AdviceFrame => {
    const start = input.indexOf(text);
    return { force: AdviceForce.Sequence, predicate: { lemma }, args: [],
      sourceText: text, span: { start, end: start + text.length } };
  };
  const conditionAt = (input: string, text: string, toActionIndex: number,
    kind = AdviceRelation.If): CanonicalInstructionRelation => {
    const start = input.indexOf(text);
    return { kind, toActionIndex, text, span: { start, end: start + text.length } };
  };

  it("retains distinct selected source spans whose condition wording contains another", () => {
    const sourceText = "if pain, if pain persists, stop use";
    const conditions = [conditionAt(sourceText, "if pain", 0),
      conditionAt(sourceText, "if pain persists", 0)];
    const graph: CanonicalInstructionGraph = { sourceText,
      actions: [frameAt(sourceText, "stop use", "stop")], relations: conditions };
    refreshInstructionGraphDerivedState(graph);
    expect(graph.relations).toEqual(conditions);
    refreshInstructionGraphDerivedState(graph);
    expect(graph.relations).toEqual(conditions);
    expect(parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])?.relations).toHaveLength(2);
  });

  it.each([undefined, { start: 0, end: 0 }])(
    "does not equate unlocated imported conditions through missing source identity %s", span => {
    const sourceText = "";
    const graph: CanonicalInstructionGraph = { sourceText,
      actions: [frameAt(sourceText, "", "stop")],
      relations: [
        { kind: AdviceRelation.If, toActionIndex: 0, sourceId: "first", span },
        { kind: AdviceRelation.If, toActionIndex: 0, sourceId: "second", span }
      ] };
    const imported = parseInstructionGraphExtension([buildInstructionGraphExtension(graph)!])!;
    refreshInstructionGraphDerivedState(imported);
    expect(imported.relations?.map(relation => relation.sourceId)).toEqual(["first", "second"]);
  });

  it("deduplicates the same located condition owner after remapping action indices", () => {
    const sourceText = "if pain, stop use, then consult a doctor";
    const stop = frameAt(sourceText, "stop use", "stop");
    const consult = frameAt(sourceText, "consult a doctor", "consult");
    const condition = conditionAt(sourceText, "if pain", 1);
    const graph: CanonicalInstructionGraph = { sourceText, actions: [consult, stop],
      relations: [condition, { ...condition, span: { ...condition.span! } }] };
    refreshInstructionGraphDerivedState(graph);
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["stop", "consult"]);
    expect(graph.relations?.filter(relation => relation.kind === AdviceRelation.If))
      .toEqual([{ ...condition, toActionIndex: 0 }]);
    expect(graph.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1
    }));
  });

  it.each([
    ["then", AdviceRelation.Then],
    ["before", AdviceRelation.Before],
    ["after", AdviceRelation.After]
  ] as const)("preserves an independent %s edge beside a selected condition in one gap", (word, kind) => {
    const sourceText = "wash hands if irritated, " + word + " cover wound";
    const condition = conditionAt(sourceText, "if irritated", 0);
    const graph: CanonicalInstructionGraph = { sourceText,
      actions: [frameAt(sourceText, "wash hands", "wash"), frameAt(sourceText, "cover wound", "cover")],
      relations: [condition] };
    refreshInstructionGraphDerivedState(graph);
    expect(graph.relations?.filter(relation => relation.fromActionIndex === undefined)).toEqual([condition]);
    expect(graph.relations).toContainEqual(expect.objectContaining({
      kind, fromActionIndex: 0, toActionIndex: 1, text: ", " + word
    }));
    refreshInstructionGraphDerivedState(graph);
    expect(graph.relations).toHaveLength(2);
  });

  it("keeps genuinely unowned opaque conditions beside selected condition source", () => {
    const sourceText = "if pain, unless dizzy, stop use";
    const stop = frameAt(sourceText, "stop use", "stop");
    const condition = conditionAt(sourceText, "if pain", 0);
    const graph: CanonicalInstructionGraph = { sourceText, actions: [stop], relations: [condition],
      opaqueSpans: [{ text: sourceText.slice(0, stop.span.start), start: 0, end: stop.span.start }] };
    refreshInstructionGraphDerivedState(graph);
    expect(graph.relations?.filter(relation => relation.kind === AdviceRelation.If)).toEqual([condition]);
    expect(graph.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.Unless, toActionIndex: 0, text: ", unless dizzy,"
    }));
    for (const retained of [graph, parseInstructionGraphExtension(JSON.parse(JSON.stringify(
      [buildInstructionGraphExtension(graph)!])))!]) {
      expect(retained.opaqueSpans).toBeUndefined();
      expect(retained.coverage).toMatchObject({ complete: true, ratio: 1, opaqueCharacters: 0 });
      const text = realizeInstructionGraph(retained, "en");
      expect(text.match(/if pain/giu) ?? []).toHaveLength(1);
      expect(text.match(/unless dizzy/giu) ?? []).toHaveLength(1);
    }

  });


  it("retains only genuinely unknown residual text between selected condition spans", () => {
    const sourceText = "if pain, amber signal, if dizzy, stop use";
    const stop = frameAt(sourceText, "stop use", "stop");
    const graph: CanonicalInstructionGraph = { sourceText, actions: [stop],
      relations: [conditionAt(sourceText, "if pain", 0), conditionAt(sourceText, "if dizzy", 0)],
      opaqueSpans: [{ text: sourceText.slice(0, stop.span.start), start: 0, end: stop.span.start }] };
    refreshInstructionGraphDerivedState(graph);
    const start = sourceText.indexOf("amber signal");
    for (const retained of [graph, parseInstructionGraphExtension(JSON.parse(JSON.stringify(
      [buildInstructionGraphExtension(graph)!])))!]) {
      expect(retained.opaqueSpans).toEqual([{ text: "amber signal", start, end: start + "amber signal".length }]);
      expect(retained.coverage).toMatchObject({ complete: false, opaqueCharacters: "amber signal".length });
      const text = realizeInstructionGraph(retained, "en");
      expect(text.match(/if pain/giu) ?? []).toHaveLength(1);
      expect(text.match(/if dizzy/giu) ?? []).toHaveLength(1);
      expect(text.match(/amber signal/giu) ?? []).toHaveLength(1);
    }
    const before = JSON.stringify(graph);
    refreshInstructionGraphDerivedState(graph);
    expect(JSON.stringify(graph)).toBe(before);
  });

  it.each([undefined, { start: 0, end: 0 }])("does not erase opaque source for an unlocated imported condition %s", span => {
    const sourceText = "amber signal, stop use";
    const stop = frameAt(sourceText, "stop use", "stop");
    const opaque = { text: sourceText.slice(0, stop.span.start), start: 0, end: stop.span.start };
    const graph: CanonicalInstructionGraph = { sourceText, actions: [stop], opaqueSpans: [opaque],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if pain", span }] };
    refreshInstructionGraphDerivedState(graph);
    expect(graph.opaqueSpans).toEqual([opaque]);
    expect(graph.coverage?.complete).toBe(false);
  });

  it("retains the existing opaque fallback when no selected owner is available", () => {
    const sourceText = "if irritated, wash hands";
    const condition = conditionAt(sourceText, "if irritated", 0);
    const graph: CanonicalInstructionGraph = { sourceText,
      actions: [frameAt(sourceText, "wash hands", "wash")],
      opaqueSpans: [{ ...condition.span!, text: condition.text! }] };
    refreshInstructionGraphDerivedState(graph);
    expect(graph.relations).toEqual([condition]);
  });

  it.each([["and", false], ["then", true], ["", false]] as const)(
    "distinguishes registered %s coordination from temporal sequence without changing shared IF scope", (connector, then) => {
    const source = "Take 1 tablet daily. If dizzy, do not crush," +
      (connector ? " " + connector : "") + " do not chew.";
    const parsed = parsePublicSig(source);
    for (const [input, graph] of [
      [parsed.meta.canonical.course!, parsed.meta.canonical.clauses[0].instructionGraph!],
      [parsed.fhir, fromFhirDosage(parsed.fhir[0]).meta.normalized.instructionGraph!],
      [parsed.fhirNext, fromFhirDosage(toFhirR5Dosages(parsed.fhirNext)[0]).meta.normalized.instructionGraph!]
    ] as const) {
      const governed = graph.relations!.filter(relation => relation.kind === AdviceRelation.If &&
        relation.fromActionIndex === undefined).map(relation => graph.actions[relation.toActionIndex].predicate.lemma);
      expect(governed).toEqual(["crush", "chew"]);
      expect(graph.relations?.some(relation => relation.kind === AdviceRelation.Then &&
        relation.fromActionIndex !== undefined) ?? false).toBe(then);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).includes("then")).toBe(then);
    }
  });
});


describe("negative accompaniment registered clause boundaries", () => {
  it.each([
    "as needed for pain", "prn for pain", "max 4 tablets daily", "maximum 4 tablets daily",
    "at most 4 tablets daily", "only if SBP > 100", "if dizzy stop use", "unless instructed stop use",
    "when dizzy stop use", "sit upright for 30 minutes", "stay upright for 30 minutes",
    "lie down for 30 minutes", "let dissolve"
  ])("ends a nominal list before the registered clause %s", tail => {
    const tokens = lexInput("without food, " + tail);
    expect(isNegatedEventListSeparator(tokens, tokens.findIndex(token => token.original === ","))).toBe(false);
  });

  it("keeps an instruction modifier inside an otherwise opaque noun phrase", () => {
    const tokens = lexInput("without food, thin liquids");
    expect(isNegatedEventListSeparator(tokens, tokens.findIndex(token => token.original === ","))).toBe(true);
  });

  it.each(["black coffee", "black coffee or breakfast", "hot tea and breakfast"])(
    "retains an actual opaque nominal list: %s", tail => {
      const tokens = lexInput("without food, " + tail);
      expect(isNegatedEventListSeparator(tokens, tokens.findIndex(token => token.original === ","))).toBe(true);
      const parsed = parsePublicSig("Take 1 tablet daily without food, " + tail);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("without food, " + tail);
      }
    }
  );

  it.each(["", " without food"])("retains independent PRN meaning after%s", accompaniment => {
    const parsed = parsePublicSig("Take 1 tablet daily" + accompaniment + ", as needed for pain");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].asNeeded).toBe(true);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview, preview).toContain("as needed for pain");
      if (accompaniment) expect(preview, preview).toMatch(/Take without food[.;]/u);
      expect(preview, preview).not.toContain("without food, as needed");
    }
  });

  it.each(["", " without food"])("retains the typed maximum after%s", accompaniment => {
    const parsed = parsePublicSig("Take 1 tablet daily" + accompaniment + ", max 4 tablets daily");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].limits).toEqual(expect.arrayContaining([
        expect.objectContaining({ scope: "period", amount: expect.objectContaining({ value: 4, unit: "tab" }),
          period: expect.objectContaining({ value: 1, unit: "d" }) })
      ]));
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (accompaniment) expect(preview, preview).toMatch(/Take without food[.;]/u);
      expect(preview, preview).not.toContain("without food, max");
    }
  });

  it.each(["", " without food"])("retains the selected condition on Stop after%s", accompaniment => {
    const parsed = parsePublicSig("Take 1 tablet daily" + accompaniment + ", if dizzy stop use");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const projection = projectCanonicalCourse(importCanonicalCourse(input));
      const graph = parseInstructionGraphExtension(projection.fhir[0].extension)!;
      const stop = graph.actions.findIndex(frame => frame.predicate.lemma === "stop");
      expect(stop).toBeGreaterThanOrEqual(0);
      expect(graph.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: AdviceRelation.If, toActionIndex: stop })
      ]));
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview, preview).toMatch(/\bif dizzy, stop use\./iu);
      expect(preview, preview).not.toContain("then stop use");
      if (accompaniment) expect(preview, preview).toMatch(/Take without food[.;]/u);
    }
  });

  it.each(["", " without food"])("keeps a registered multiword action independent after%s", accompaniment => {
    const parsed = parsePublicSig("Take 1 tablet daily" + accompaniment + ", sit upright for 30 minutes");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const projection = projectCanonicalCourse(importCanonicalCourse(input));
      const graph = parseInstructionGraphExtension(projection.fhir[0].extension)!;
      expect(graph.actions.filter(frame => frame.predicate.lemma === "remain-upright")).toHaveLength(1);
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(preview, preview).toContain("remain upright for 30 minutes");
      expect(preview, preview).not.toContain("sit upright");
      if (accompaniment) expect(preview, preview).toMatch(/Take without food[.;]/u);
    }
  });
});

describe("negative accompaniment calendar and provider boundaries", () => {
  const query = { orderedAt: "2027-01-03T00:00:00Z", from: "2027-01-03T00:00:00Z", timeZone: "UTC" };
  const weekdays = ["mon", "tue", "wed", "thu", "fri"];
  const weekDates = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"];

  it.each([
    ["except on Sundays", [...weekdays, "sat"], [...weekDates, "2027-01-09"]],
    ["except Sundays", [...weekdays, "sat"], [...weekDates, "2027-01-09"]],
    ["excluding Sundays", [...weekdays, "sat"], [...weekDates, "2027-01-09"]],
    ["except weekends", weekdays, weekDates]
  ] as const)("keeps the authored excluded days after a negative accompaniment: %s", (tail, days, dates) => {
    for (const accompaniment of ["", " without food"]) {
      const source = "Take 1 tablet daily" + accompaniment + ", " + tail;
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const rows = projectCanonicalCourse(course).fhir;
        expect(rows).toHaveLength(1);
        expect(rows[0].timing?.repeat?.dayOfWeek).toEqual(days);
        expect(nextDueDoses(input, { ...query, limit: dates.length + 1 }).map(date => date.slice(0, 10)))
          .toEqual([...dates, "2027-01-11"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: dates.length, unit: "tab" });
        if (accompaniment) expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/Take without food[.;]/u);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it("uses registered provider condition and calendar cues without selecting a stock language", () => {
    const locale = "xx", original = getAdviceLocaleAdapter(locale);
    const tokenCue = /\bsi\b/giu, cue = /\bsalvo\b/giu;
    try {
      registerAdviceLocaleAdapter({ ...original, locale, medicationConditions: {
        ...original.medicationConditions!, tokenCue,
        calendar: { ...original.medicationConditions!.calendar, cue }
      } });
      for (let attempt = 0; attempt < 2; attempt++) {
        for (const tail of ["si dizzy stop use", "salvo Sundays"]) {
          const tokens = lexInput("without food, " + tail, { locale });
          expect(isNegatedEventListSeparator(tokens, tokens.findIndex(token => token.original === ","))).toBe(false);
        }
      }
      const parsed = parsePublicSig("Take 1 tablet daily without food, salvo Sundays", { locale });
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].timing?.repeat?.dayOfWeek)
          .toEqual([...weekdays, "sat"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 6, unit: "tab" });
      }
      expect([tokenCue.lastIndex, cue.lastIndex]).toEqual([0, 0]);
    } finally { registerAdviceLocaleAdapter({ ...original, locale }); }
  });

  it.each(["black coffee", "thin liquids", "hot tea", "dairy products"])(
    "preserves opaque noun wording rather than claiming a condition: %s", tail => {
      const tokens = lexInput("without food, " + tail);
      expect(isNegatedEventListSeparator(tokens, tokens.findIndex(token => token.original === ","))).toBe(true);
      const parsed = parsePublicSig("Take 1 tablet daily without food, " + tail);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("without food, " + tail);
      }
    }
  );
});

describe("registered negative accompaniment and PRN ownership", () => {
  const query = { orderedAt: "2027-01-03T00:00:00Z", from: "2027-01-03T00:00:00Z", timeZone: "UTC" };
  it.each(["for nausea", "if nauseous", "when nauseous", "whenever nauseous"])(
    "keeps the registered standalone reason separate: %s", reason => {
      for (const accompaniment of ["", " without food"]) {
        const source = "Take 1 tablet daily" + accompaniment + ", " + reason;
        const parsed = parsePublicSig(source);
        for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
          JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          const before = JSON.stringify(input), course = importCanonicalCourse(input);
          const members = course.stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(1);
          expect(members[0].asNeeded).toBe(true);
          expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
          const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(en).toContain("as needed for nausea");
          expect(th).toContain("ใช้เมื่อคลื่นไส้");
          if (accompaniment) expect(en).toMatch(/Take without food[.;]/u);
          expect(JSON.stringify(input)).toBe(before);
        }
      }
    }
  );

  it.each(["ไม่พร้อม", "โดยไม่มี", "โดยไม่พร้อม"].flatMap(surface =>
    [false, true].map(calendar => ({ surface, calendar }))))(
    "retains the declared Thai negative complement $surface (calendar=$calendar)", ({ surface, calendar }) => {
      const tokens = lexInput(surface + "อาหาร");
      expect(tokens.map(token => token.canonical ?? token.lower)).toEqual(["without", "meal"]);
      const source = "รับประทาน 1 เม็ด วันละครั้ง " + surface + "อาหาร" +
        (calendar ? ", ยกเว้นวันอาทิตย์" : "");
      const parsed = parsePublicSig(source);
      const dates = calendar ? ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"]
        : ["2027-01-03", "2027-01-04"];
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const rows = projectCanonicalCourse(course).fhir;
        expect(rows).toHaveLength(1);
        expect(rows[0].timing?.repeat?.when ?? []).not.toContain(EventTiming.Meal);
        const frames = rows[0].additionalInstruction?.flatMap(instruction =>
          parseInstructionGraphExtension(instruction.extension)?.actions ?? []) ?? [];
        expect(frames.some(frame => frame.relation === AdviceRelation.Without ||
          frame.args.some(arg => arg.relation === AdviceRelation.Without))).toBe(true);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/without (?:food|meals?)/u);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toMatch(/โดย(?:ไม่มี|ไม่)\s*อาหาร/u);
        expect(nextDueDoses(input, { ...query, limit: dates.length }).map(date => date.slice(0, 16)))
          .toEqual(dates.map(date => date + "T09:00"));
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: calendar ? 6 : 7, unit: "tab" });
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  );

  it.each(["Take 1 tablet daily with food", "รับประทาน 1 เม็ด วันละครั้ง พร้อมอาหาร"])(
    "preserves affirmative meal accompaniment: %s", source => {
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
        expect(rows[0].timing?.repeat?.when).toContain(EventTiming.Meal);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("with meals");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("พร้อมอาหาร");
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  );
});

describe("grouped modal directive wording", () => {
  it.each([
    ["Must not", AdviceModality.Must, "and"],
    ["Must not", AdviceModality.Must, "or"],
    ["Can not", AdviceModality.Can, "and"],
    ["Can not", AdviceModality.Can, "or"]
  ] as const)("retains the complete %s (%s) directive across %s", (prefix, modality, connector) => {
    const warning = prefix + " crush " + connector + " chew the tablet";
    const parsed = parsePublicSig("Take 1 tablet daily. " + warning + ".");
    const clause = parsed.meta.canonical.clauses[0];
    const instruction = clause.additionalInstructions?.find(item => item.frames?.length === 2)!;
    expect(instruction?.text).toBe(warning);
    expect(instruction.frames?.map(frame => frame.predicate.lemma)).toEqual(["crush", "chew"]);
    expect(instruction.frames?.[0]).toMatchObject({ modality, polarity: AdvicePolarity.Negate });
    expect(instruction.frames?.[1]).toMatchObject({
      polarity: AdvicePolarity.Negate, polaritySource: "shared"
    });
    const before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const imported = importCanonicalCourse(input);
      const retained = imported.stages[0].administrations[0].syntax?.additionalInstructions
        ?.find(item => item.frames?.length === 2);
      expect(retained?.text).toBe(warning);
      expect(retained?.frames?.map(frame => frame.predicate.lemma)).toEqual(["crush", "chew"]);
      const projection = projectCanonicalCourse(imported);
      for (const row of [projection.fhir[0], toFhirR5Dosages(projection.fhirNext)[0]]) {
        expect(row.additionalInstruction?.some(item => item.text === warning)).toBe(true);
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      }
      const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(preview).toContain("crush");
      expect(preview).toContain("chew");
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it.each([
    ["Must not crush the tablet", "Must not crush tablet"],
    ["Can not crush the tablet", "Cannot crush tablet"]
  ])("keeps the existing single-frame modal realization: %s", (source, expected) => {
    const parsed = parsePublicSig("Take 1 tablet daily. " + source + ".");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhir[0].additionalInstruction?.some(item => item.text === expected)).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(expected);
    }
  });
});

describe("coded directive occurrence ownership", () => {
  it.each([
    "Take 1 tablet daily. Do not drink alcohol or drive.",
    "Take 1 tablet daily. Do not drink alcohol and drive.",
    "Take 1 tablet daily. Do not drive or drink alcohol.",
    "1 tablet daily for 7 days then 1 tablet every other day. Do not drink alcohol or drive."
  ])("keeps a coded occurrence separate from its shared negative sibling: %s", source => {
    const parsed = parsePublicSig(source);
    const owner = parsed.meta.canonical.clauses.find(clause =>
      clause.additionalInstructions?.some(instruction => instruction.coding?.code === "419822006"))!;
    const coded = owner.additionalInstructions!.find(instruction => instruction.coding?.code === "419822006")!;
    expect(coded.frames?.map(frame => frame.predicate.lemma)).toEqual(["drink"]);
    const sibling = owner.additionalInstructions?.find(instruction =>
      instruction.frames?.some(frame => frame.predicate.lemma === "drive"));
    expect(sibling?.frames).toHaveLength(1);
    expect(sibling?.frames?.[0]).toMatchObject({ polarity: AdvicePolarity.Negate, predicate: { lemma: "drive" } });
    expect(sibling?.coding?.code).not.toBe("419822006");
    const before = JSON.stringify(parsed);
    expect(parsed.longText.match(/Avoid alcoholic drinks/gu)).toHaveLength(1);
    expect(parsed.longText.match(/Do not drive/gu)).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), projection = projectCanonicalCourse(course);
      for (const rows of [projection.fhir, toFhirR5Dosages(projection.fhirNext)]) {
        const warnings = rows.flatMap(row => row.additionalInstruction ?? []);
        expect(warnings.some(instruction => instruction.coding?.some(coding =>
          coding.system === "http://snomed.info/sct" && coding.code === "419822006"))).toBe(true);
        expect(warnings.some(instruction => instruction.text === "Do not drive")).toBe(true);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/Avoid alcoholic drinks/gu)).toHaveLength(1);
      expect(en.match(/Do not drive/gu)).toHaveLength(1);
      expect(th.match(/หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์/gu)).toHaveLength(1);
      expect(th.match(/ห้ามขับรถ/gu)).toHaveLength(1);
      expect(course.stages[0].administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("retains an independent coded prohibition and the ordinary uncoded group", () => {
    const alcohol = parsePublicSig("Take 1 tablet daily. Do not drink alcohol.");
    const coded = alcohol.meta.canonical.clauses[0].additionalInstructions
      ?.find(instruction => instruction.coding?.code === "419822006");
    expect(coded?.frames?.map(frame => frame.predicate.lemma)).toEqual(["drink"]);
    expect(alcohol.longText.match(/Avoid alcoholic drinks/gu)).toHaveLength(1);
    const uncoded = parsePublicSig("Take 1 tablet daily. Do not crush or chew.");
    const instruction = uncoded.meta.canonical.clauses[0].additionalInstructions
      ?.find(item => item.frames?.length === 2);
    expect(instruction?.coding).toBeUndefined();
    expect(instruction?.frames?.map(frame => [frame.predicate.lemma, frame.polarity]))
      .toEqual([["crush", AdvicePolarity.Negate], ["chew", AdvicePolarity.Negate]]);
    expect(uncoded.longText).toContain("Do not crush");
    expect(uncoded.longText).toContain("Do not chew");
  });
});


describe("shared warning polarity before an unregistered tail", () => {
  it.each([
    "Do not crush, chew, or break.",
    "Do not crush, chew and break.",
    "Do not crush chew or break.",
    "ห้ามบด, เคี้ยว หรือ break"
  ])("preserves known prohibitions and the unknown final wording: %s", warning => {
    const source = "Take 1 tablet daily. " + warning;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(resolvePublicAction("break")).toBeUndefined();
    for (const row of [...parsed.fhir, ...toFhirR5Dosages(parsed.fhirNext)]) {
      expect(row.additionalInstruction?.flatMap(item => item.coding?.map(coding => coding.code) ?? []) ?? [])
        .not.toContain("418991002");
    }
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1]);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      for (const lemma of ["crush", "chew"]) expect(actions.find(action => action.predicate.lemma === lemma))
        .toMatchObject({ polarity: AdvicePolarity.Negate });
      expect(actions.some(action => action.predicate.lemma === "break")).toBe(false);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/do not chew/iu);
      expect(th).toContain("ห้ามเคี้ยว");
      expect(en).toContain("break");
      expect(th).toContain("break");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "Do not crush; chew, or break.",
    "Do not crush. Chew, or break.",
    "Do not crush, then chew, or break.",
    "Do not crush, should chew, or break.",
    "Do not crush, chew with water or milk."
  ])("preserves a separately licensed or object-coordinated action: %s", source => {
    const actions = parseInstructionActions(source);
    expect(actions.find(action => action.predicate.lemma === "crush")?.polarity).toBe(AdvicePolarity.Negate);
    expect(actions.find(action => action.predicate.lemma === "chew")).toBeDefined();
    expect(actions.find(action => action.predicate.lemma === "chew")?.polarity).not.toBe(AdvicePolarity.Negate);
  });

  it("retains the already complete known final action list", () => {
    const actions = parseInstructionActions("Do not crush, chew, or swallow the tablets");
    for (const lemma of ["crush", "chew", "swallow"]) expect(actions.find(action => action.predicate.lemma === lemma)?.polarity)
      .toBe(AdvicePolarity.Negate);
  });
});


describe("negative accompaniment clause boundaries", () => {
  it.each([
    ...["for nausea", "if nauseous", "when nauseous", "whenever nauseous"].map(lead =>
      ({ base: "Take 1 tablet daily", accompaniment: "without food", lead, reason: "nausea" })),
    { base: "Take 1 tablet daily", accompaniment: "without milk", lead: "for pain", reason: "pain" },
    { base: "Take 1 tablet daily", accompaniment: "without milk or dairy", lead: "for pain", reason: "pain" },
    { base: "รับประทาน 1 เม็ด วันละครั้ง", accompaniment: "โดยไม่พร้อมอาหาร", lead: "เมื่อมีอาการคลื่นไส้", reason: "nausea" },
    { base: "รับประทาน 1 เม็ด วันละครั้ง", accompaniment: "ไม่พร้อมอาหาร", lead: "หากปวด", reason: "pain" },
    { base: "รับประทาน 1 เม็ด วันละครั้ง", accompaniment: "โดยไม่มีอาหาร", lead: "สำหรับอาการปวด", reason: "อาการปวด" }
  ])("keeps a no-comma registered PRN clause after $accompaniment $lead", fixture => {
    for (const accompaniment of ["", fixture.accompaniment + " "]) {
      const source = fixture.base + " " + accompaniment + fixture.lead;
      const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].asNeeded).toBe(true);
        expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        const rows = projectCanonicalCourse(course).fhir;
        expect(rows[0].timing?.repeat?.when ?? []).not.toContain(EventTiming.Meal);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toContain("as needed for " + fixture.reason);
        if (accompaniment) expect(en).toMatch(/without /iu);
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  });
});

describe("negative activity complement ownership", () => {
  it.each([
    { source: "Take 1 tablet daily without eating food", lemma: "eat-food", phrase: "do not eat food" },
    { source: "Take 1 tablet daily without chewing", lemma: "chew" },
    { source: "Swallow 1 tablet daily without chewing", lemma: "chew" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง โดยไม่เคี้ยว", lemma: "chew" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง โดยไม่ทานอาหาร", lemma: "eat-food", phrase: "do not eat food" }
  ])("retains the subordinate prohibition after the administration cadence: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.find(action => action.predicate.lemma === fixture.lemma))
        .toMatchObject({ polarity: AdvicePolarity.Negate });
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(rows[0].timing?.repeat?.when ?? []).not.toContain(EventTiming.Meal);
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(rows.flatMap(row => row.additionalInstruction?.flatMap(item => item.coding?.map(c => c.code) ?? []) ?? []))
        .not.toContain("418991002");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(new RegExp(fixture.phrase ?? "do not " + fixture.lemma, "iu"));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้าม");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a negative governing head's without activity as its own complement", () => {
    const actions = parseInstructionActions("Do not swallow 1 tablet daily without chewing");
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ polarity: AdvicePolarity.Negate, predicate: { lemma: "swallow" } });
    expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Activity, normalized: "chew" }));
  });
});


describe("late coded warning occurrence ownership", () => {
  const crush = { lemma: "crush", en: "Do not crush", th: "บด" };
  const chew = { lemma: "chew", en: "Do not chew", th: "เคี้ยว" };
  const drive = { lemma: "drive", en: "Do not drive", th: "ขับรถ" };
  const milk = { lemma: "take", en: "Do not take with milk", th: "นม" };
  it.each([
    { body: "Do not take with milk or drink alcohol", siblings: [milk] },
    { body: "Do not crush, chew, or drink alcohol", siblings: [crush, chew] },
    { body: "Do not crush, drink alcohol, or drive", siblings: [crush, drive] },
    { body: "Must not crush, chew, or drink alcohol", siblings: [{ ...crush, en: "Must not crush" }, { ...chew, en: "Must not chew" }] },
    { body: "Do not drive, crush, or drink alcohol", siblings: [drive, crush] },
    { body: "Do not crush, chew, or drink alcohol", siblings: [crush, chew], taper: true },
    { body: "Do not drink alcohol or take with milk", siblings: [milk] },
    { body: "Do not drink alcohol, crush, or chew", siblings: [crush, chew] }
  ])("binds a late composed coding only to its supporting occurrence: $body $taper", fixture => {
    const source = (fixture.taper ? "1 tablet daily for 7 days then 1 tablet every other day. "
      : "Take 1 tablet daily. ") + fixture.body + ".";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const owner = parsed.meta.canonical.clauses.find(clause =>
      clause.additionalInstructions?.some(instruction => instruction.coding?.code === "419822006"))!;
    const coded = owner.additionalInstructions!.find(instruction => instruction.coding?.code === "419822006")!;
    expect(coded.frames?.map(frame => frame.predicate.lemma)).toEqual(["drink"]);
    for (const sibling of fixture.siblings) {
      const instruction = owner.additionalInstructions!.find(item =>
        item.frames?.some(frame => frame.predicate.lemma === sibling.lemma))!;
      expect(instruction.frames).toHaveLength(1);
      expect(instruction.frames![0].polarity).toBe(AdvicePolarity.Negate);
      expect(instruction.coding?.code).not.toBe("419822006");
    }
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const projection = projectCanonicalCourse(course);
      for (const rows of [projection.fhir, toFhirR5Dosages(projection.fhirNext)]) {
        const warnings = rows.flatMap(row => row.additionalInstruction ?? []);
        expect(warnings.some(item => item.coding?.some(code => code.code === "419822006"))).toBe(true);
        for (const sibling of fixture.siblings) expect(warnings.some(item => item.text === sibling.en)).toBe(true);
        expect(warnings.some(item => item.coding?.some(code => code.code === "418991002"))).toBe(false);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/Avoid alcoholic drinks/gu)).toHaveLength(1);
      expect(th.match(/หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์/gu)).toHaveLength(1);
      for (const sibling of fixture.siblings) {
        expect(en.match(new RegExp(sibling.en, "gu"))).toHaveLength(1);
        expect(th.match(new RegExp(sibling.th, "gu"))).toHaveLength(1);
      }
      expect(course.stages[0].administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("dose-led primary relation residual coverage", () => {
  it.each([
    { source: "Wash hands before 1 drop OD BID", before: true },
    { source: "Wash hands after 1 drop OD BID", before: false },
    { source: "ล้างมือก่อน 1 หยด ตาขวา วันละ 2 ครั้ง", before: true },
    { source: "ล้างมือหลัง 1 หยด ตาขวา วันละ 2 ครั้ง", before: false }
  ])("covers the selected temporal linker without losing either event: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).not.toMatch(/(?:^|[.;])\s*(?:Use )?(?:before|after|ก่อน|หลัง)\s*(?:[.;]|$)/iu);
        const procedure = text.toLowerCase().indexOf(locale === "en" ? "wash" : "ล้าง");
        const administration = text.toLowerCase().indexOf(locale === "en" ? "instill" : "หยอด");
        expect(procedure).toBeGreaterThanOrEqual(0);
        expect(administration).toBeGreaterThanOrEqual(0);
        expect(procedure < administration).toBe(fixture.before);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("registered compact negative directive prefixes", () => {
  it.each([
    { prefix: "Cannot", modality: AdviceModality.Can, english: /cannot/iu, thai: "ไม่สามารถ" },
    { prefix: "Can't", modality: AdviceModality.Can, english: /cannot|can't/iu, thai: "ไม่สามารถ" },
    { prefix: "Couldn't", modality: AdviceModality.Could, english: /could not|couldn't/iu, thai: "อาจไม่" },
    { prefix: "Shouldn't", modality: AdviceModality.Should, english: /should not|shouldn't/iu, thai: "ไม่ควร" },
    { prefix: "Mustn't", modality: AdviceModality.Must, english: /must not|mustn't/iu, thai: "ห้าม" }
  ])("retains $prefix negativity for single and coordinated selected actions", fixture => {
    for (const tail of ["crush the tablet", "crush and chew the tablet", "crush or chew the tablet"]) {
      const source = "Take 1 tablet daily. " + fixture.prefix + " " + tail + ".";
      const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
          member.syntax?.instructionGraph?.actions ?? []))
          .filter(action => action.predicate.lemma === "crush" || action.predicate.lemma === "chew");
        expect(actions.map(action => action.predicate.lemma)).toEqual(tail.includes("chew") ? ["crush", "chew"] : ["crush"]);
        expect(actions[0].modality).toBe(fixture.modality);
        expect(actions.every(action => action.polarity === AdvicePolarity.Negate)).toBe(true);
        const projected = projectCanonicalCourse(course);
        expect(projected.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(projected.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(projected.fhir.flatMap(row => row.additionalInstruction ?? []).some(instruction =>
          instruction.coding?.some(coding => coding.code === "418991002"))).toBe(false);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(fixture.english);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(fixture.thai);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  });

  it.each(["couldn't", "could not"])("retains you %s while an independent following action stays affirmative", prefix => {
    const source = "Take 1 tablet daily; you " + prefix + " drink alcohol; wash hands after use.";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.find(action => action.predicate.lemma === "drink")).toMatchObject({
        polarity: AdvicePolarity.Negate, modality: AdviceModality.Could
      });
      const wash = actions.find(action => action.predicate.lemma === "wash");
      expect(wash).toBeDefined();
      expect(wash?.polarity).not.toBe(AdvicePolarity.Negate);
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(projected.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/could not drink|avoid alcoholic/iu);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/อาจไม่ดื่ม|หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์/u);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["ต้องไม่บด", "ต้องไม่บดหรือเคี้ยวยา"])("retains the registered Thai must-not prefix: %s", directive => {
    const parsed = parsePublicSig("รับประทาน 1 เม็ด วันละครั้ง " + directive), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? []))
        .filter(action => action.predicate.lemma === "crush" || action.predicate.lemma === "chew");
      expect(actions.map(action => action.predicate.lemma)).toEqual(directive.includes("เคี้ยว") ? ["crush", "chew"] : ["crush"]);
      expect(actions[0]).toMatchObject({ modality: AdviceModality.Must, polarity: AdvicePolarity.Negate });
      expect(actions.every(action => action.polarity === AdvicePolarity.Negate)).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Must not");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toMatch(/ห้าม|ต้องไม่/u);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("complete warning action lists before opaque tails", () => {
  it.each([
    { warning: "Do not crush, chew, cut, or break.", known: ["crush", "chew", "cut"], opaque: "break" },
    { warning: "Do not crush, chew, open, and break.", known: ["crush", "chew", "open"], opaque: "break" },
    { warning: "Do not crush, chew, open, dissolve, or break.", known: ["crush", "chew", "open", "dissolve"], opaque: "break" },
    { warning: "ห้ามบด เคี้ยว กลืน หรือหัก", known: ["crush", "chew", "swallow"], opaque: "หัก" },
    { warning: "Do not drive, drink alcohol, or operate machinery.", known: ["drive", "drink"], opaque: "operate machinery" },
    { warning: "Do not crush, chew the tablet, or break.", known: ["crush", "chew"], opaque: "break" },
    { warning: "Do not crush, chew the tablet, open the capsule, or break.", known: ["crush", "chew", "open"], opaque: "break" },
    { warning: "Do not crush, chew it, or break it.", known: ["crush", "chew"], opaque: "break it" },
    { warning: "Do not take with milk, drink alcohol, or operate machinery.", known: ["take", "drink"], opaque: "operate machinery" }
  ])("retains every selected prohibition and authored tail: $warning", fixture => {
    const source = "Take 1 tablet daily. " + fixture.warning;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(resolvePublicAction("break")).toBeUndefined();
    expect(resolvePublicAction("operate")).toBeUndefined();
    for (const row of [...parsed.fhir, ...toFhirR5Dosages(parsed.fhirNext)]) expect(
      row.additionalInstruction?.flatMap(item => item.coding?.map(coding => coding.code) ?? []) ?? []
    ).not.toContain("418991002");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1]);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      for (const lemma of fixture.known) expect(actions.filter(action => action.predicate.lemma === lemma))
        .toContainEqual(expect.objectContaining({ polarity: AdvicePolarity.Negate }));
      expect(actions.some(action => action.predicate.lemma === "break" || action.predicate.lemma === "operate")).toBe(false);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(fixture.opaque);
      expect(th).toContain(fixture.opaque);
      if (fixture.known.includes("chew")) {
        expect(en).toMatch(/do not chew/iu);
        expect(th).toContain("ห้ามเคี้ยว");
      }
      if (fixture.known.includes("drink")) {
        expect(en).toMatch(/do not drink|avoid alcoholic/iu);
        expect(en).not.toMatch(/(?:^|[.;])\s*Drink alcohol/iu);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "Do not crush, chew with water, milk, or juice.",
    "Do not crush, chew water, milk, or juice.",
    "Do not crush, chew, should open, or break.",
    "Do not crush, chew : open, or break."
  ])("keeps internal object lists and explicit directives separate: %s", source => {
    const actions = parseInstructionActions(source);
    expect(actions.find(action => action.predicate.lemma === "crush")?.polarity).toBe(AdvicePolarity.Negate);
    expect(actions.find(action => action.predicate.lemma === "chew")).toBeDefined();
    expect(actions.find(action => action.predicate.lemma === "chew")?.polarity).not.toBe(AdvicePolarity.Negate);
  });

  it.each([
    "Do not crush, chew, open, or dissolve.",
    "Do not crush, chew, cut, or swallow."
  ])("keeps the existing all-known list prohibition: %s", source => {
    for (const action of parseInstructionActions(source)) expect(action.polarity).toBe(AdvicePolarity.Negate);
  });
});

describe("multiple coded warning occurrence ownership", () => {
  it.each([
    { body: "Do not shake or drink alcohol", order: ["shake", "drink"] },
    { body: "Do not crush, shake, or drink alcohol", order: ["crush", "shake", "drink"] },
    { body: "Do not drink alcohol, shake, or crush", order: ["drink", "shake", "crush"] },
    { body: "ห้ามเขย่าหรือดื่มแอลกอฮอล์", order: ["shake", "drink"], thai: true },
    { body: "ห้ามบด เขย่า หรือดื่มแอลกอฮอล์", order: ["crush", "shake", "drink"], thai: true },
    { body: "Do not crush, shake, or drink alcohol", order: ["crush", "shake", "drink"], taper: true }
  ])("binds each coding once to its selected occurrence: $body $taper", fixture => {
    const source = (fixture.taper ? "1 tablet daily for 7 days then 1 tablet every other day. "
      : fixture.thai ? "รับประทาน 1 เม็ด วันละครั้ง " : "Take 1 tablet daily. ") + fixture.body;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const owner = parsed.meta.canonical.clauses.find(clause =>
      clause.additionalInstructions?.some(item => item.coding?.code === "PSA"))!;
    const instructions = owner.additionalInstructions!;
    for (const [code, lemma] of [["PSA", "shake"], ["419822006", "drink"]]) {
      const rows = instructions.filter(item => item.coding?.code === code);
      expect(rows).toHaveLength(1);
      expect(rows[0].frames?.map(frame => frame.predicate.lemma)).toEqual([lemma]);
    }
    expect(instructions.flatMap(item => item.frames?.map(frame => frame.predicate.lemma) ?? []))
      .toEqual(fixture.order);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      for (const rows of [projected.fhir, toFhirR5Dosages(projected.fhirNext)]) for (const row of rows) {
        const warnings = row.additionalInstruction ?? [];
        if (!warnings.length) continue;
        for (const code of ["PSA", "419822006"]) expect(warnings.filter(item =>
          item.coding?.some(coding => coding.code === code))).toHaveLength(1);
        expect(warnings.some(item => item.coding?.some(coding => coding.code === "418991002"))).toBe(false);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/do not shake/giu)).toHaveLength(1);
      expect(en.match(/Avoid alcoholic drinks/gu)).toHaveLength(1);
      expect(en).not.toMatch(/do not drink alcohol/iu);
      expect(th.match(/ห้ามเขย่า/gu)).toHaveLength(1);
      expect(th.match(/หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์/gu)).toHaveLength(1);
      if (fixture.order.includes("crush")) {
        expect(en.match(/Do not crush/gu)).toHaveLength(1);
        expect(th.match(/ห้ามบด/gu)).toHaveLength(1);
      }
      expect(course.stages[0].administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("coordinated Without activities under a negated governor", () => {
  it.each([
    { source: "Do not take 1 tablet without eating or drinking", tail: "eating or drinking" },
    { source: "Do not take without eating or drinking", tail: "eating or drinking" },
    { source: "Do not take without drinking or eating", tail: "drinking or eating" },
    { source: "Do not take without chewing and swallowing", tail: "chewing and swallowing" },
    { source: "Do not take without eating, drinking, or swallowing", tail: "eating, drinking, or swallowing" },
    { source: "ห้ามรับประทานโดยไม่กินอาหารหรือดื่มน้ำ", tail: "กินอาหารหรือดื่มน้ำ" }
  ])("keeps the complete coordinated activity within its governor: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? []));
      expect(actions).toHaveLength(1);
      expect(actions[0]).toMatchObject({ polarity: AdvicePolarity.Negate, predicate: { lemma: "take" } });
      const activities = actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Activity);
      expect(activities).toHaveLength(1);
      expect(activities[0]).toMatchObject({ text: fixture.tail, relation: AdviceRelation.Without });
      expect(actions[0].sourceText).toBe(fixture.source);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview).toContain(fixture.tail);
        expect(preview).not.toMatch(/(?:^|[.;])\s*(?:Do not drink|Do not eat|Do not chew|Do not swallow|ห้ามดื่ม|ห้ามเคี้ยว|ห้ามกลืน)/iu);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("preserves subordinate prohibitions under a positive administration", () => {
    const source = "Take 1 tablet daily without chewing or crushing";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? []));
      for (const lemma of ["chew", "crush"]) expect(actions.find(action => action.predicate.lemma === lemma))
        .toMatchObject({ polarity: AdvicePolarity.Negate });
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });

  it.each([
    "Do not take without eating. Drink water",
    "Do not take without eating; drink water",
    "Do not take without eating, then drink water",
    "Do not take without eating or must drink water"
  ])("retains the independent directive boundary: %s", source => {
    const actions = parseInstructionActions(source);
    expect(actions.find(action => action.predicate.lemma === "take")?.polarity).toBe(AdvicePolarity.Negate);
    expect(actions.find(action => action.predicate.lemma === "drink")).toBeDefined();
    expect(actions.find(action => action.predicate.lemma === "drink")?.polarity).not.toBe(AdvicePolarity.Negate);
  });

  it("retains nominal material coordination without inventing action daughters", () => {
    const source = "Do not take 1 tablet without food or milk";
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ polarity: AdvicePolarity.Negate, relation: AdviceRelation.Without });
    expect(actions[0].args.some(arg => arg.text === "food or milk")).toBe(true);
    expect(actions[0].args.some(arg => arg.role === AdviceArgumentRole.Activity)).toBe(false);
  });
});

describe("complete coordinated directive temporal and modal scope", () => {
  it.each([
    { source: "Take 1 tablet daily; do not eat or drink for 30 minutes", count: 2 },
    { source: "Take 1 tablet daily; do not eat, drink, or lie down for 30 minutes", count: 3, locale: "en" },
    { source: "Take 1 tablet daily; should not eat or drink for 30 minutes", count: 2, modality: AdviceModality.Should },
    { source: "Take 1 tablet daily; must not eat, drink, or lie down for 30 minutes", count: 3, modality: AdviceModality.Must },
    { source: "Take 1 tablet daily; cannot eat and drink for 30 minutes", count: 2, modality: AdviceModality.Can, locale: "en" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทานอาหารหรือดื่มน้ำเป็นเวลา 30 นาที", count: 2 },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ไม่ควรรับประทานอาหารหรือดื่มน้ำเป็นเวลา 30 นาที", count: 2, modality: AdviceModality.Should, locale: "th" }
  ])("retains the selected shared duration, relation and modality across native and fresh wire: $source", fixture => {
    const parsed = parsePublicSig(fixture.source, fixture.locale ? { locale: fixture.locale } : undefined);
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const warnings = actions.filter(action => ["eat-food", "drink", "lie-down"].includes(action.predicate.lemma));
      expect(warnings).toHaveLength(fixture.count);
      for (const warning of warnings) {
        expect(warning.polarity).toBe(AdvicePolarity.Negate);
        expect(warning.modality).toBe(fixture.modality);
        const duration = warning.args.find(arg => arg.role === AdviceArgumentRole.Duration);
        expect(duration?.quantity).toEqual({ value: 30, unit: "min" });
        expect(duration?.relation ?? warning.relation).toBe(AdviceRelation.For);
      }
      const administration = members.find(member => member.amounts?.length);
      expect(administration?.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(administration?.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en.match(/for 30 minutes/gu)).toHaveLength(fixture.count);
      expect.soft(th.match(/เป็นเวลา\s*30 นาที/gu)).toHaveLength(fixture.count);
      expect.soft(th).not.toContain("for 30 minutes");
      const enPrefix = fixture.modality === AdviceModality.Should ? /Should not/gu
        : fixture.modality === AdviceModality.Must ? /Must not/gu
          : fixture.modality === AdviceModality.Can ? /Cannot/gu : /Do not/gu;
      const thPrefix = fixture.modality === AdviceModality.Should ? /ไม่ควร/gu
        : fixture.modality === AdviceModality.Must ? /ห้าม/gu
          : fixture.modality === AdviceModality.Can ? /ไม่สามารถ/gu : /ห้าม/gu;
      expect.soft(en.match(enPrefix)).toHaveLength(fixture.count);
      expect.soft(th.match(thPrefix)).toHaveLength(fixture.count);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("inherits the complete temporal qualification while retaining the independent medication", () => {
    const source = "Take 1 tablet daily; do not eat or drink for 30 minutes after taking";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const warnings = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? [])).filter(action =>
          action.predicate.lemma === "eat-food" || action.predicate.lemma === "drink");
      expect(warnings).toHaveLength(2);
      for (const warning of warnings) {
        expect(warning.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, relation: AdviceRelation.For, quantity: { value: 30, unit: "min" }
        }));
        expect(warning.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Activity, relation: AdviceRelation.After, conceptId: "medication-administration"
        }));
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en.match(/for 30 minutes after taking medication/gu)).toHaveLength(2);
      expect.soft(th.match(/เป็นเวลา\s*30 นาทีหลังการรับประทานยา/gu)).toHaveLength(2);
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });

  it("keeps local material and shared temporal relations independently visible", () => {
    const source = "Take 1 tablet daily; do not take with milk or eat for 30 minutes";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const actions = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? [])).filter(action => action.polarity === AdvicePolarity.Negate);
      expect(actions).toHaveLength(2);
      expect(actions[0].args).toContainEqual(expect.objectContaining({ text: "milk", relation: AdviceRelation.With }));
      expect(actions[1].args.some(arg => arg.text === "milk")).toBe(false);
      for (const frame of actions) expect(frame.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, relation: AdviceRelation.For, quantity: { value: 30, unit: "min" }
      }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en.match(/with milk/gu)).toHaveLength(1);
      expect.soft(en.match(/for 30 minutes/gu)).toHaveLength(2);
      expect(th).toContain("นม");
      expect.soft(th.match(/เป็นเวลา\s*30 นาที/gu)).toHaveLength(2);
    }
  });

  it("keeps explicit local duration, amount and directive boundaries separate from a shared adjunct", () => {
    const local = parseInstructionActions("Do not eat for 10 minutes, drink, or lie down for 30 minutes");
    expect(local.map(frame => frame.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity?.value))
      .toEqual([10, 30, 30]);
    const amounts = parseInstructionActions("Do not eat or drink 5 mL");
    expect(amounts[0].args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
    expect(amounts[1].args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
      .toMatchObject({ value: 5, unit: "mL" });
    const explicit = parseInstructionActions("Should not eat or must drink water for 30 minutes");
    expect(explicit[0]).toMatchObject({ polarity: AdvicePolarity.Negate, modality: AdviceModality.Should });
    expect(explicit[0].args.some(arg => arg.role === AdviceArgumentRole.Duration)).toBe(false);
    expect(explicit[1]).toMatchObject({ modality: AdviceModality.Must });
    expect(explicit[1].polarity).not.toBe(AdvicePolarity.Negate);
    const sequence = parseInstructionActions("Do not eat or drink; then wash hands for 30 minutes");
    expect(sequence.slice(0, 2).every(frame => frame.polarity === AdvicePolarity.Negate &&
      !frame.args.some(arg => arg.role === AdviceArgumentRole.Duration))).toBe(true);
    expect(sequence[2].predicate.lemma).toBe("wash");
    expect(sequence[2].polarity).not.toBe(AdvicePolarity.Negate);
  });

  it("preserves complete registered advice wording for an explicit temporal warning", () => {
    const parsed = parsePublicSig("Take 1 tablet daily; should not eat for 30 minutes");
    const input = JSON.parse(JSON.stringify(parsed.fhir)), saved = JSON.stringify(input);
    const original = getAdviceLocaleAdapter("th");
    try {
      registerAdviceLocaleAdapter({ ...original, realize(context) {
        return context.frame.predicate.lemma === "eat-food" ? "คำแนะนำเฉพาะคลินิก" : original.realize(context);
      } });
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text.match(/คำแนะนำเฉพาะคลินิก/gu)).toHaveLength(1);
      expect(text).not.toContain("ไม่ควรรับประทานอาหาร");
      expect(JSON.stringify(input)).toBe(saved);
    } finally { registerAdviceLocaleAdapter(original); }
  });
});

describe("opaque authored warning group ownership", () => {
  it.each([
    { source: "Take 1 tablet daily. Do not drive, drink alcohol or operate machinery.",
      warning: "Do not drive, drink alcohol or operate machinery" },
    { source: "Take 1 tablet daily. Do not crush, chew the tablet or break.",
      warning: "Do not crush, chew the tablet or break" },
    { source: "Take 1 tablet daily. Do not drive, crush, chew the tablet or break.",
      warning: "Do not drive, crush, chew the tablet or break" },
    { source: "Take 1 tablet daily. Do not crush chew the tablet or break.",
      warning: "Do not crush chew the tablet or break" },
    { source: "Take 1 tablet daily. Do not crush, chew water or an unfamiliar material.",
      warning: "Do not crush, chew water or an unfamiliar material" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ห้ามขับรถ ดื่มแอลกอฮอล์ หรือทำงานกับเครื่องจักร",
      warning: "ห้ามขับรถ ดื่มแอลกอฮอล์ หรือทำงานกับเครื่องจักร" }
  ])("retains one unproved authored group without a positive daughter: $warning", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    expect(resolvePublicAction("operate")).toBeUndefined();
    expect(resolvePublicAction("break")).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const instructions = rows[0].additionalInstruction ?? [];
      expect(instructions.map(item => item.text?.replace(/[.!?]+$/u, ""))).toEqual([fixture.warning]);
      expect(instructions.flatMap(item => item.coding?.map(coding => coding.code) ?? [])).not.toContain("418991002");
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.some(action => ["drink", "chew", "operate", "break"].includes(action.predicate.lemma))).toBe(false);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview.split(fixture.warning)).toHaveLength(2);
      }
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "Do not crush, chew food or water.",
    "Do not crush, chew water or milk.",
    "Do not crush, chew with water or milk.",
    "Do not crush; chew 2 tablets.",
    "Do not crush, then chew 2 tablets.",
    "Do not crush, should chew the tablet or break."
  ])("preserves complete material or independently licensed positive daughters: %s", source => {
    const actions = parseInstructionActions(source);
    expect(actions.find(action => action.predicate.lemma === "crush")?.polarity).toBe(AdvicePolarity.Negate);
    expect(actions.find(action => action.predicate.lemma === "chew")).toBeDefined();
    expect(actions.find(action => action.predicate.lemma === "chew")?.polarity).not.toBe(AdvicePolarity.Negate);
    if (source === "Do not crush, chew water or milk.") {
      const object = actions.find(action => action.predicate.lemma === "chew")!.args[0];
      expect(object).toMatchObject({ role: AdviceArgumentRole.Substance, text: "water or milk" });
      expect(object.components?.filter(part => part.role === "head").map(part => part.coding?.code))
        .toEqual(["11713004", "70813002"]);
    }
  });
});

describe("typographic compact negative directive ownership", () => {
  it.each([
    { compact: "don't", expanded: "do not", tail: "chew or crush", heads: ["chew", "crush"], modality: undefined },
    { compact: "can't", expanded: "cannot", tail: "chew or crush", heads: ["chew", "crush"], modality: AdviceModality.Can },
    { compact: "couldn't", expanded: "could not", tail: "drive or operate machinery; wash hands", heads: ["drive"], modality: AdviceModality.Could },
    { compact: "shouldn't", expanded: "should not", tail: "chew or drink alcohol", heads: ["chew", "drink"], modality: AdviceModality.Should },
    { compact: "mustn't", expanded: "must not", tail: "crush or chew", heads: ["crush", "chew"], modality: AdviceModality.Must }
  ])("preserves the same negative meaning as the registered $compact and expanded control", fixture => {
    for (const prefix of [fixture.compact, fixture.expanded, fixture.compact.replace("'", "’")]) {
      const source = "Take 1 tablet daily; " + prefix + " " + fixture.tail;
      const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
          member.syntax?.instructionGraph?.actions ?? []));
        for (const lemma of fixture.heads) {
          const action = actions.find(item => item.predicate.lemma === lemma)!;
          expect(action, source).toBeDefined();
          expect(action.polarity, source).toBe(AdvicePolarity.Negate);
          expect(action.modality, source).toBe(fixture.modality);
        }
        if (fixture.heads[0] === "drive") {
          const wash = actions.find(action => action.predicate.lemma === "wash")!;
          expect(wash.polarity).not.toBe(AdvicePolarity.Negate);
          expect(wash.modality).toBeUndefined();
        }
        const projection = projectCanonicalCourse(course);
        const instructions = projection.fhir.flatMap(row => row.additionalInstruction ?? []);
        const codes = instructions.flatMap(row => row.coding?.map(code => code.code) ?? []);
        expect(codes).not.toContain("418991002");
        if (fixture.heads.includes("drink")) expect(codes).toContain("419822006");
        const row = projection.fhir[0];
        expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).not.toMatch(/(?:^|[.;])\s*(?:Chew|Crush|Drink alcohol|Drive)\b/u);
        expect(en).not.toMatch(/(?:don['’]t|can['’]t|couldn['’]t|shouldn['’]t|mustn['’]t)\s*[.;]/iu);
        expect(th).toMatch(/ห้าม|ไม่ควร|ไม่สามารถ|อาจไม่|หลีกเลี่ยง/u);
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
    }
  });

  it("retains the exact complete prohibition with an unregistered coordinated tail", () => {
    for (const prefix of ["mustn't", "mustn’t"]) {
      const source = "Take 1 tablet daily; " + prefix + " crush or split";
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input);
        const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
          member.syntax?.instructionGraph?.actions ?? []));
        expect(actions.some(action => action.predicate.lemma === "split")).toBe(false);
        for (const crush of actions.filter(action => action.predicate.lemma === "crush"))
          expect(crush).toMatchObject({ polarity: AdvicePolarity.Negate, modality: AdviceModality.Must });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toMatch(/must(?: not|n['’]t)/iu);
        expect(en).toContain("split");
        expect(course.instruction).toBe(source);
      }
    }
  });
});

describe("selected canonical argument coverage", () => {
  it.each([
    "Take the medicine 1 tablet daily",
    "รับประทานยา ครั้งละ 1 เม็ด วันละครั้ง"
  ])("uses the selected dose and registered connector evidence for %s", source => {
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    const actions = parseInstructionActions(source);
    const snapshot = JSON.stringify({ clause, actions });
    expect(actions).toHaveLength(1);
    expect(actions[0].args.some(arg => arg.role === AdviceArgumentRole.Object)).toBe(true);
    expect(primaryActionCoveredByCanonicalClause(actions[0], actions, clause)).toBe(true);
    const graph = { sourceText: source, actions };
    for (const preferSourceText of [false, true])
      expect(realizeInstructionGraph(graph, "en", {
        omitCanonicalAdministration: clause, preferSourceText
      }) ?? "").toBe("");
    for (const input of [parsed.meta.canonical.course,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en" }).match(/1 tablet/gu)).toHaveLength(1);
      expect(formatSig(input, "long", { locale: "th" })).toContain("1 เม็ด");
    }
    expect(JSON.stringify({ clause, actions })).toBe(snapshot);
  });

  it.each(["2 tablets", "ophthalmic", "every 2 hours"])(
    "retains an independent selected Object without a canonical proof: %s", text => {
      const clause = parsePublicSig("Take 1 tablet daily").meta.canonical.clauses[0];
      const source = "Take " + text;
      const action: AdviceFrame = { ...parseInstructionActions("Take 1 tablet")[0],
        sourceText: source, span: { start: 0, end: source.length },
        args: [{ role: AdviceArgumentRole.Object, text, normalized: text }] };
      const graph: CanonicalInstructionGraph = { sourceText: source, actions: [action] };
      const snapshot = JSON.stringify({ clause, graph });
      const imported = parseInstructionGraphExtension(
        [JSON.parse(JSON.stringify(buildInstructionGraphExtension(graph)))])!;
      for (const current of [graph, imported]) {
        expect(primaryActionCoveredByCanonicalClause(current.actions[0], current.actions, clause))
          .toBe(false);
        for (const preferSourceText of [false, true])
          expect(realizeInstructionGraph(current, "en", {
            omitCanonicalAdministration: clause, preferSourceText
          })).toContain(text);
      }
      expect(JSON.stringify({ clause, graph })).toBe(snapshot);
    }
  );

  it("uses a complete selected Amount while retaining unmatched and qualified source text", () => {
    const clause = parsePublicSig("Take 1 tablet daily").meta.canonical.clauses[0];
    const amountFrame = parseInstructionActions("Take 1 tablet")[0];
    const action: AdviceFrame = { ...amountFrame,
      args: [{ role: AdviceArgumentRole.Object, text: "1 tablet" }, ...amountFrame.args] };
    expect(primaryActionCoveredByCanonicalClause(action, [action], clause)).toBe(true);
    const mismatch = { ...clause, dose: { ...clause.dose, value: 2 } };
    expect(primaryActionCoveredByCanonicalClause(action, [action], mismatch)).toBe(false);

    const source = "Take the prescribed medicine 1 tablet daily";
    const parsed = parsePublicSig(source);
    const actions = parseInstructionActions(source);
    expect(primaryActionCoveredByCanonicalClause(actions[0], actions,
      parsed.meta.canonical.clauses[0])).toBe(false);
    expect(realizeInstructionGraph({ sourceText: source, actions }, "en", {
      omitCanonicalAdministration: parsed.meta.canonical.clauses[0]
    })).toContain("prescribed");
  });
});


describe("finite instructions after a selected Without activity", () => {
  it.each([
    { source: "Take 1 tablet daily; do not take without eating and wash hands", action: "wash", en: /wash.*hands/iu, th: /ล้าง.*มือ/u },
    { source: "Take 1 tablet daily; do not take without eating and drink plenty of water", action: "drink", en: /drink.*water/iu, th: /ดื่ม.*น้ำ/u },
    { source: "Take 1 tablet daily without chewing and wash hands", action: "wash", en: /wash.*hands/iu, th: /ล้าง.*มือ/u }
  ])("retains a finite positive instruction outside the subordinate activity: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const independent = actions.find(action => action.predicate.lemma === fixture.action || action.predicate.semanticClass === fixture.action);
      expect(independent).toBeDefined();
      expect(independent?.polarity).not.toBe(AdvicePolarity.Negate);
      expect(actions.flatMap(action => action.args).filter(arg => arg.relation === AdviceRelation.Without)
        .every(arg => !arg.span || !independent || arg.span.end <= independent.span.start)).toBe(true);
      expect(members.find(member => member.amounts?.length)?.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(fixture.en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(fixture.th);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps an unregistered imperative tail as complete authored Activity wording", () => {
    const source = "Take 1 tablet daily; do not take without eating and store in refrigerator";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? []));
      expect(actions.some(action => action.predicate.semanticClass === "storage")).toBe(false);
      expect(actions.flatMap(action => action.args).find(arg => arg.relation === AdviceRelation.Without))
        .toMatchObject({ text: "eating and store in refrigerator", normalized: "eating and store in refrigerator" });
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
        .toContain("store in refrigerator");
      expect(course.stages[0].administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { source: "Do not take without eating and drinking and swallowing", tail: "eating and drinking and swallowing" },
    { source: "Do not take without chewing or crushing", tail: "chewing or crushing" },
    { source: "ห้ามรับประทานโดยไม่เคี้ยวหรือบด", tail: "เคี้ยวหรือบด" }
  ])("retains registered subordinate forms throughout the selected complement: $source", fixture => {
    const actions = parseInstructionActions(fixture.source);
    expect(actions).toHaveLength(1);
    expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
    expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Activity))
      .toMatchObject({ text: fixture.tail, relation: AdviceRelation.Without });
  });

  it.each(["swallowing whole", "drinking 100 mL of water"])(
    "retains the complete known or measured argument on a governed Activity: %s", tail => {
      const source = `Do not take without ${tail}`;
      const actions = parseInstructionActions(source);
      expect(actions).toHaveLength(1);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Activity))
        .toMatchObject({ text: tail, normalized: tail, relation: AdviceRelation.Without });
      expect(actions[0].sourceText).toBe(source);
    });

  it.each(["swishing", "swish"])("uses the caller's declared Activity form without changing directive admission: %s", form => {
    const options = { instructionActionMap: { swish: { code: "swish", semanticClass: "rinse", display: "Swish",
      aliases: ["swish", "swishing"], activityAliases: ["SWISHING"], procedural: true } } };
    const actions = parseInstructionActions(`Do not take without chewing and ${form}`, 0, options);
    if (form === "swishing") {
      expect(actions).toHaveLength(1);
      expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Activity)?.text).toBe("chewing and swishing");
    } else {
      expect(actions).toHaveLength(2);
      expect(actions[1].predicate.lemma).toBe("swish");
      expect(actions[1].polarity).not.toBe(AdvicePolarity.Negate);
    }
    expect(parseInstructionActions(form, 0, options)[0].predicate.lemma).toBe("swish");
  });

  it("retains an explicitly quantified finite administration outside the complement", () => {
    const actions = parseInstructionActions("Do not take without eating and take 2 tablets at 20:00");
    const administering = actions.find(action => action.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity?.value === 2));
    expect(administering).toBeDefined();
    expect(administering?.polarity).not.toBe(AdvicePolarity.Negate);
    expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Activity)?.text).toBe("eating");
  });
});

describe("shared registered temporal directive complements", () => {
  it.each([
    { source: "Take 1 tablet daily; do not eat or drink after taking", count: 2,
      role: AdviceArgumentRole.Activity, relation: AdviceRelation.After, normalized: "taking medication",
      en: "after taking medication", th: "หลังการรับประทานยา" },
    { source: "Take 1 tablet daily; do not eat, drink, or lie down after taking", count: 3, locale: "en",
      role: AdviceArgumentRole.Activity, relation: AdviceRelation.After, normalized: "taking medication",
      en: "after taking medication", th: "หลังการรับประทานยา" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทานอาหารหรือดื่มน้ำหลังรับประทานยา", count: 2,
      role: AdviceArgumentRole.Activity, relation: AdviceRelation.After, normalized: "taking medication",
      en: "after taking medication", th: "หลังการรับประทานยา" },
    { source: "Take 1 tablet daily; do not eat or drink before bedtime", count: 2,
      role: AdviceArgumentRole.Time, relation: AdviceRelation.Before, normalized: "HS",
      en: "before sleep", th: "ก่อนนอน" },
    { source: "Take 1 tablet daily; should not eat or drink before meals", count: 2, modality: AdviceModality.Should,
      role: AdviceArgumentRole.Time, relation: AdviceRelation.Before, normalized: "C",
      en: "before food", th: "ก่อนอาหาร" },
    { source: "Take 1 tablet daily; do not eat or drink after meals", count: 2,
      role: AdviceArgumentRole.Time, relation: AdviceRelation.After, normalized: "C",
      en: "after food", th: "หลังอาหาร" },
    { source: "Take 1 tablet daily; do not eat or drink with meals", count: 2,
      role: AdviceArgumentRole.Time, relation: AdviceRelation.With, normalized: "C",
      en: "with food", th: "พร้อมอาหาร" },
    { source: "Take 1 tablet daily; do not chew or swallow until dissolved", count: 2,
      role: AdviceArgumentRole.Result, relation: AdviceRelation.Until, normalized: "dissolved",
      en: "until dissolved", th: "จนกว่า" }
  ])("retains complete selected relation and target for every daughter: $source", fixture => {
    const parsed = parsePublicSig(fixture.source, fixture.locale ? { locale: fixture.locale } : undefined);
    const saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const administrations = course.stages.flatMap(stage => stage.administrations);
      const warnings = administrations.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.polarity === AdvicePolarity.Negate);
      expect(warnings).toHaveLength(fixture.count);
      for (const warning of warnings) {
        expect(warning.modality).toBe(fixture.modality);
        const target = warning.args.find(arg => arg.role === fixture.role);
        expect(target?.normalized).toBe(fixture.normalized);
        expect(target?.relation ?? warning.relation).toBe(fixture.relation);
      }
      expect(administrations.find(member => member.amounts?.length)?.amounts?.[0].quantity)
        .toMatchObject({ value: 1, unit: "tab" });
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect.soft(text.split(fixture[locale]).length - 1).toBe(fixture.count);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains the same selected Result governor on an uncoordinated warning", () => {
    const parsed = parsePublicSig("Take 1 tablet daily; do not swallow until dissolved");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const action = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? [])).find(frame => frame.predicate.lemma === "swallow")!;
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Result))
        .toMatchObject({ relation: AdviceRelation.Until, normalized: "dissolved" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Do not swallow until dissolved");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/ห้ามกลืน\s*จนกว่า\s*ละลายหมด/u);
    }
  });

  it("keeps positive temporal Results and physical formation Results distinct", () => {
    const temporal = parseInstructionActions("Swallow until dissolved")[0];
    expect(realizeInstructionAction(temporal, "en")).toBe("Swallow until dissolved");
    expect(realizeInstructionAction(temporal, "th")).toMatch(/กลืน\s*จนกว่า\s*ละลายหมด/u);
    const physical = parseInstructionActions("Rub to foam")[0];
    expect(physical.args.find(arg => arg.role === AdviceArgumentRole.Result)?.normalized).toBe("foam");
    expect(realizeInstructionAction(physical, "en")).toBe("Rub to form foam");
    expect(realizeInstructionAction(physical, "en")).not.toContain("until");
  });

  it("keeps a bare Duration distinct from its following Activity relation", () => {
    const source = "Take 1 tablet daily; do not eat or lie down 30 minutes after taking";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const actions = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? [])).filter(action => action.polarity === AdvicePolarity.Negate);
      expect(actions).toHaveLength(2);
      for (const action of actions) {
        const duration = action.args.find(arg => arg.role === AdviceArgumentRole.Duration);
        expect(duration?.quantity).toEqual({ value: 30, unit: "min" });
        expect(duration?.relation).toBeUndefined();
        const activity = action.args.find(arg => arg.role === AdviceArgumentRole.Activity);
        expect(activity?.normalized).toBe("taking medication");
        expect(activity?.relation ?? action.relation).toBe(AdviceRelation.After);
      }
      expect.soft(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })
        .match(/for 30 minutes after taking medication/gu)).toHaveLength(2);
      expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
        .match(/เป็นเวลา\s*30 นาทีหลังการรับประทานยา/gu)).toHaveLength(2);
    }
  });

  it("preserves explicit local event scope and explicit right-directive boundaries", () => {
    const source = "Take 1 tablet daily; do not eat before breakfast, drink, or lie down after taking";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const actions = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? [])).filter(action => action.polarity === AdvicePolarity.Negate);
      expect(actions).toHaveLength(3);
      expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Time))
        .toMatchObject({ relation: AdviceRelation.Before, normalized: "CM" });
      expect(actions[0].args.some(arg => arg.role === AdviceArgumentRole.Activity)).toBe(false);
      for (const action of actions.slice(1)) {
        const activity = action.args.find(arg => arg.role === AdviceArgumentRole.Activity);
        expect(activity?.normalized).toBe("taking medication");
        expect(activity?.relation ?? action.relation).toBe(AdviceRelation.After);
      }
      expect.soft(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })
        .match(/after taking medication/gu)).toHaveLength(2);
    }
    const explicit = parseInstructionActions("Do not eat or do not drink after taking");
    expect(explicit[0].args.some(arg => arg.role === AdviceArgumentRole.Activity)).toBe(false);
    expect(explicit[1].args.find(arg => arg.role === AdviceArgumentRole.Activity))
      .toMatchObject({ relation: AdviceRelation.After, normalized: "taking medication" });
  });
});

describe("complete opaque directive source", () => {
  it.each([
    "do not refrigerate or freeze",
    "do not share or reuse needle",
    "don't refrigerate or freeze",
    "don’t refrigerate or freeze",
    "should not refrigerate or freeze",
    "must not share or reuse needle"
  ])("retains the registered prefix without inventing the unknown actions: %s", warning => {
    const source = "Take 1 tablet daily; " + warning;
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const administrations = course.stages.flatMap(stage => stage.administrations);
      const graphs = administrations.flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
      expect(graphs.flatMap(graph => graph.actions)).toEqual([]);
      expect(graphs.flatMap(graph => graph.opaqueSpans ?? []).map(span => span.text)).toContain(warning);
      expect(administrations.find(member => member.amounts?.length)?.amounts?.[0].quantity)
        .toMatchObject({ value: 1, unit: "tab" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(warning.toLowerCase()).length - 1).toBe(1);
      }
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("retains a separate selected action after the opaque directive", () => {
    const source = "Take 1 tablet daily; do not refrigerate or freeze; wash hands";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const graphs = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []));
      const actions = graphs.flatMap(graph => graph.actions);
      expect(actions.map(action => action.predicate.lemma)).toEqual(["wash"]);
      expect(actions[0].polarity).not.toBe(AdvicePolarity.Negate);
      expect(actions[0].args.some(argument => argument.role === AdviceArgumentRole.Site)).toBe(true);
      expect(graphs.flatMap(graph => graph.opaqueSpans ?? []).map(span => span.text))
        .toContain("do not refrigerate or freeze");
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text.match(/do not refrigerate or freeze/gu)).toHaveLength(1);
      expect(text).toContain("wash");
    }
  });
});

describe("selected graph relation and opaque source precedence", () => {
  it.each(["before", "after"] as const)("retains a supplied nonadjacent %s relation through refresh and wire import", word => {
    const sourceText = "wash hands, dry hands " + word + " apply cream";
    const actions: AdviceFrame[] = ["wash hands", "dry hands", "apply cream"].map((text, index) => {
      const start = sourceText.indexOf(text);
      return { force: AdviceForce.Sequence, predicate: { lemma: ["wash", "dry", "apply"][index] },
        args: [], sourceText: text, span: { start, end: start + text.length } };
    });
    const start = sourceText.indexOf(word);
    const selected = { kind: word === "before" ? AdviceRelation.Before : AdviceRelation.After,
      fromActionIndex: 1, toActionIndex: 0, text: word, span: { start, end: start + word.length } };
    const graph: CanonicalInstructionGraph = { sourceText,
      actions: [actions[2], actions[0], actions[1]], relations: [selected] };
    refreshInstructionGraphDerivedState(graph);
    const expected = { ...selected, fromActionIndex: 0, toActionIndex: 2 };
    expect(graph.relations?.filter(relation => relation.kind === selected.kind)).toEqual([expected]);
    const imported = parseInstructionGraphExtension(JSON.parse(JSON.stringify([buildInstructionGraphExtension(graph)!])))!;
    for (const input of [graph, imported]) {
      refreshInstructionGraphDerivedState(input);
      expect(input.relations?.filter(relation => relation.kind === selected.kind)).toMatchObject([expected]);
    }
  });

  it.each([
    { before: true, suffix: " before driving", resolved: false },
    { before: false, suffix: " before driving", resolved: false },
    { before: true, suffix: "", resolved: false },
    { before: true, suffix: " before driving", resolved: true }
  ])("keeps a selected opaque warning out of neighboring relation recovery: %s", ({ before, suffix, resolved }) => {
    const warning = "Do not drive, drink alcohol or operate machinery" + suffix;
    const source = "Take 1 tablet daily; " + (resolved ? "local procedure; " : "") +
      (before ? "wash hands; " + warning : warning + "; wash hands");
    const parsed = parsePublicSig(source, resolved ? {
      instructionSemanticResolvers: request => request.sourceText === "local procedure" ? {
        actions: [{ action: "cover", range: { start: 0, end: request.sourceText.length },
          args: [{ role: AdviceArgumentRole.Object, concept: "occlusive dressing",
            range: { start: 0, end: request.sourceText.length } }] }]
      } : undefined
    } : undefined), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(resolved ? ["cover", "wash"] : ["wash"]);
      expect(graph.opaqueSpans?.map(span => span.text)).toContain(warning);
      expect(graph.relations?.some(relation => relation.text?.includes("operate machinery")) ?? false).toBe(false);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(warning)).toHaveLength(2);
      }
      expect(course.stages[0].administrations[0].predicate).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, from: "2027-01-01T00:00:00Z",
        orderedAt: "2027-01-01T00:00:00Z", durationValue: 2, durationUnit: "d", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("selected structural coverage of opaque residuals", () => {
  it.each(["dose", "doses", "application", "applications", "time", "times", "ครั้ง"])(
    "retains an unowned residual independently of the display vocabulary: %s", residual => {
    const sourceText = "if pain, " + residual + ", stop use";
    const stop = parseInstructionActions(sourceText).find(action => action.predicate.lemma === "stop")!;
    const graph: CanonicalInstructionGraph = { sourceText, actions: [stop],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if pain", span: { start: 0, end: 7 } }],
      opaqueSpans: [{ start: 0, end: stop.span.start, text: sourceText.slice(0, stop.span.start) }] };
    refreshInstructionGraphDerivedState(graph);
    const start = sourceText.indexOf(residual);
    for (const retained of [graph, parseInstructionGraphExtension(JSON.parse(JSON.stringify(
      [buildInstructionGraphExtension(graph)!])))!]) {
      expect(retained.opaqueSpans).toEqual([{ start, end: start + residual.length, text: residual }]);
      expect(retained.coverage).toMatchObject({ complete: false, opaqueCharacters: residual.length });
      for (const locale of ["en", "th"]) {
        const text = realizeInstructionGraph(retained, locale).toLowerCase();
        expect(text.split(residual).length - 1).toBe(1);
      }
    }
    const before = JSON.stringify(graph);
    refreshInstructionGraphDerivedState(graph);
    expect(JSON.stringify(graph)).toBe(before);
  });

  it.each(["and amber signal", "และ amber signal"])(
    "keeps a cue-looking prefix with its unowned remainder: %s", residual => {
    const sourceText = "if pain, " + residual + ", stop use";
    const stop = parseInstructionActions(sourceText).find(action => action.predicate.lemma === "stop")!;
    const graph: CanonicalInstructionGraph = { sourceText, actions: [stop],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if pain", span: { start: 0, end: 7 } }],
      opaqueSpans: [{ start: 0, end: stop.span.start, text: sourceText.slice(0, stop.span.start) }] };
    refreshInstructionGraphDerivedState(graph);
    expect(graph.opaqueSpans?.map(span => span.text)).toEqual([residual]);
    expect(realizeInstructionGraph(graph, "en").toLowerCase()).toContain(residual);
  });

  it.each([
    { gap: "then", selected: "then", opaque: [] },
    { gap: "then", selected: undefined, opaque: ["then"] },
    { gap: "then", selected: "else", opaque: ["then"] },
    { gap: "then amber signal", selected: "then", opaque: ["then amber signal"] }
  ])("requires complete source-corresponding connector coverage: $gap / $selected", fixture => {
    const source = fixture.gap + " Wash hands";
    const clause: CanonicalSigClause = { kind: "administration", rawText: source,
      raw: { start: 0, end: source.length, text: source }, leftovers: [], confidence: 1,
      evidence: [{ rule: "selected.workflow", lexicalCategory: "workflow",
        spans: [{ start: 0, end: source.length, text: source }] }] };
    if (fixture.selected) clause.evidence.push({ rule: "selected.connector", lexicalCategory: "connector",
      spans: [{ start: 0, end: fixture.selected.length, text: fixture.selected }] });
    const graph = buildInstructionGraph(source, clause, undefined, undefined, { frames: parseInstructionActions(source) })!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["wash"]);
    expect(graph.opaqueSpans?.map(span => span.text) ?? []).toEqual(fixture.opaque);
    expect(graph.coverage?.complete).toBe(fixture.opaque.length === 0);
  });

  it("discharges punctuation and complete selected relation spans without hiding other source", () => {
    const source = "Wash hands, then cover wound.";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const graphs = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []));
      expect(graphs).toHaveLength(1);
      expect(graphs[0].opaqueSpans ?? []).toEqual([]);
      expect(graphs[0].relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1
      }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Wash the hands; then cover the wound.");
    }
  });
});

describe("selected opaque warning qualifier ownership", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
  it.each([
    { dose: "Take 1 tablet daily", warning: "Do not drive, drink alcohol or operate machinery if dizzy", next: "wash hands" },
    { dose: "Take 1 tablet daily", warning: "Do not drive, drink alcohol or operate machinery unless dizzy", next: "wash hands" },
    { dose: "Take 1 tablet daily", warning: "Do not drive, drink alcohol or operate machinery if amber signal", next: "wash hands" },
    { dose: "รับประทาน 1 เม็ด วันละครั้ง", warning: "ห้ามขับรถ ดื่มแอลกอฮอล์ หรือทำงานกับเครื่องจักรถ้าเวียนศีรษะ", next: "ล้างมือ" }
  ])("retains the complete unresolved warning and qualifier: $warning", fixture => {
    const source = `${fixture.dose}; ${fixture.warning}; ${fixture.next}`;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].asNeeded).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].asNeeded).toBeUndefined();
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.opaqueSpans?.map(span => span.text)).toEqual([fixture.warning]);
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["wash"]);
      expect(graph.relations?.some(relation => relation.kind === "if" || relation.kind === "unless")).not.toBe(true);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(rows[0].additionalInstruction?.filter(row => row.text?.replace(/[.!?]+$/u, "") === fixture.warning)).toHaveLength(1);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview.split(fixture.warning)).toHaveLength(2);
      }
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("preserves a medication's independently authored PRN before the opaque warning", () => {
    const warning = "Do not drive, drink alcohol or operate machinery";
    const parsed = parsePublicSig(`Take 1 tablet daily as needed for pain; ${warning}; wash hands`);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).toBeTruthy();
      expect(member.syntax?.instructionGraph?.opaqueSpans?.map(span => span.text)).toEqual([warning]);
    }
  });

  it("keeps a separately delimited conditional procedure outside the opaque warning", () => {
    const warning = "Do not drive, drink alcohol or operate machinery";
    const parsed = parsePublicSig(`Take 1 tablet daily; ${warning}; wash hands if dizzy`);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      expect(member.asNeeded).toBeUndefined();
      expect(graph.opaqueSpans?.map(span => span.text)).toEqual([warning]);
      expect(graph.relations?.some(relation => relation.kind === "if" &&
        graph.actions[relation.toActionIndex].predicate.lemma === "wash")).toBe(true);
    }
  });
});

describe("cross-locale emitted action coverage", () => {
  it.each([
    { tail: "do not crush or chew; swallow whole", crush: true, chew: true, composite: true },
    { tail: "swallow whole; do not crush or chew", crush: true, chew: true, composite: true },
    { tail: "do not chew; swallow whole", crush: false, chew: true, composite: true },
    { tail: "do not crush; swallow whole", crush: true, chew: false, composite: false }
  ])("emits each selected directive once while retaining its coding: $tail", fixture => {
    const source = "Take 1 tablet daily; " + fixture.tail, parsed = parsePublicSig(source);
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projection = projectCanonicalCourse(course);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.filter(action => action.predicate.lemma === "swallow")).toHaveLength(1);
      for (const [lemma, expected] of [["crush", fixture.crush], ["chew", fixture.chew]] as const) {
        const actions = graph.actions.filter(action => action.predicate.lemma === lemma);
        expect(actions).toHaveLength(expected ? 1 : 0);
        if (expected) expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      }
      for (const [locale, swallow, crush, chew] of [
        ["en", /swallow whole/giu, /do not crush/giu, /do not chew/giu],
        ["th", /กลืนทั้งเม็ด/gu, /ห้ามบด/gu, /ห้ามเคี้ยว/gu]
      ] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(swallow) ?? []).toHaveLength(1);
        expect(text.match(crush) ?? []).toHaveLength(fixture.crush ? 1 : 0);
        expect(text.match(chew) ?? []).toHaveLength(fixture.chew ? 1 : 0);
      }
      for (const row of [projection.fhir[0], projection.fhirNext.step![0].component[0]]) {
        const composite = row.additionalInstruction?.flatMap(instruction => instruction.coding ?? [])
          .filter(coding => coding.system === "http://snomed.info/sct" && coding.code === "418693002") ?? [];
        expect(composite).toHaveLength(fixture.composite ? 1 : 0);
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([["r5", true], ["r6", true], ["r5", false], ["r6", false]] as const)("retains a distinct complete authored composite translation in fresh %s, translated=%s", (version, translated) => {
    const source = "Take 1 tablet daily; do not crush or chew; swallow whole";
    const graph = parsePublicSig(source).meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!;
    const authored = "กลืนทั้งเม็ด ห้ามเคี้ยว และปรึกษาคลินิกก่อนเปลี่ยนวิธีใช้";
    const translation = { url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: "th" }, { url: "content", valueString: authored }
    ] };
    const note = { url: "urn:clinic:whole-tablet-note", valueString: "Retain clinic wording" };
    const instruction = { id: "clinic-whole-tablet", text: "Swallow whole; do not chew. Ask the clinic before altering tablets.",
      coding: [{ system: "http://snomed.info/sct", code: "418693002" }],
      ...(translated ? { _text: { extension: [translation] } } : {}), extension: [note] };
    const row: FhirDosage = { text: source, extension: [buildInstructionGraphExtension(graph)!],
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      additionalInstruction: [instruction] };
    const input = version === "r5" ? [row] : { renderedInstruction: source, step: [{ component: [row] }] };
    const original = JSON.stringify(input), course = importCanonicalCourse(input), projection = projectCanonicalCourse(course);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    if (translated) expect(th.split(authored)).toHaveLength(2);
    expect(en.toLowerCase().split("swallow whole")).toHaveLength(2);
    expect(en.toLowerCase().split("do not chew")).toHaveLength(2);
    expect(en.toLowerCase().split("do not crush")).toHaveLength(2);
    expect(th.split(translated ? "กลืนทั้งเม็ด" : "Swallow whole")).toHaveLength(2);
    expect(th.split("ห้ามบด")).toHaveLength(2);
    if (!translated) expect(th).not.toContain("กลืนทั้งเม็ด");
    for (const qualifier of ["modality", "condition"]) {
      const qualified = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const selected = qualified.stages[0].administrations[0].syntax!.instructionGraph!;
      const index = selected.actions.findIndex(action => action.predicate.lemma === "swallow");
      expect(index).toBeGreaterThanOrEqual(0);
      if (qualifier === "modality") selected.actions[index].modality = AdviceModality.Must;
      else selected.relations = [...(selected.relations ?? []), {
        kind: AdviceRelation.If, toActionIndex: index, text: "if swallowing is comfortable"
      }];
      const saved = JSON.stringify(qualified);
      const text = formatSig(qualified, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("Ask the clinic before altering tablets");
      expect(text.toLowerCase()).toContain(qualifier === "modality" ? "must swallow" : "if swallowing is comfortable");
      expect(JSON.stringify(qualified)).toBe(saved);
    }
    for (const dosage of [projection.fhir[0], projection.fhirNext.step![0].component[0]]) {
      const retained = dosage.additionalInstruction!.find(item => item.id === instruction.id)!;
      expect(retained).toMatchObject(instruction);
    }
    expect(JSON.stringify(input)).toBe(original);
  });
});


describe("selected dose occurrence in graph-only preview", () => {
  it.each([
    ["1 tablet", { value: 1, unit: "tab" }],
    ["2 tablets", { value: 2, unit: "tab" }],
    ["1-2 tablets", { range: { low: 1, high: 2 }, unit: "tab" }]
  ] as const)("retains the administration beside an equal-valued prohibited Amount: %s", (quantity, expected) => {
    const source = quantity + "; do not chew " + quantity;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject(expected);
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.primaryOwnership?.dose).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/^Use [0-9]/u);
      expect(en).toContain("Do not chew");
      expect(en.split(".")[0]).toMatch(/tablet/u);
      expect(th).toMatch(/^ใช้ครั้งละ/u);
      expect(th).toContain("ห้ามเคี้ยว");
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      if ("range" in expected) expect(row.doseAndRate?.[0].doseRange).toMatchObject({
        low: { value: expected.range.low, unit: expected.unit },
        high: { value: expected.range.high, unit: expected.unit }
      });
      else expect(row.doseAndRate?.[0].doseQuantity).toMatchObject(expected);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("registered before and after alias ownership", () => {
  it.each([
    { source: "Shake well prior to 1 drop OD BID", control: "Shake well before 1 drop OD BID",
      value: 1, relation: AdviceRelation.Before },
    { source: "Shake well prior to instilling 1 drop OD BID", control: "Shake well before instilling 1 drop OD BID",
      value: 1, relation: AdviceRelation.Before },
    { source: "บ้วนปากหลังจาก 2 พัฟ วันละ 2 ครั้ง", control: "บ้วนปากหลัง 2 พัฟ วันละ 2 ครั้ง",
      value: 2, relation: AdviceRelation.After }
  ])("keeps the existing complete dose-led/procedural meaning for $source", fixture => {
    const parsed = parsePublicSig(fixture.source), control = parsePublicSig(fixture.control);
    const original = JSON.stringify(parsed);
    for (const [input, counterpart] of [
      [parsed.meta.canonical.course!, control.meta.canonical.course!],
      [JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(control.fhir))],
      [JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(control.fhirNext))]
    ]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), projection = projectCanonicalCourse(course);
      const reference = projectCanonicalCourse(importCanonicalCourse(counterpart));
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity.value).toBe(fixture.value);
      for (const key of ["doseAndRate", "site", "route", "timing"] as const)
        expect(projection.fhir[0][key]).toEqual(reference.fhir[0][key]);
      expect(projection.fhir[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.syntax?.instructionGraph?.relations?.some(relation => relation.kind === fixture.relation)).toBe(true);
      for (const locale of ["en", "th"]) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
          .toBe(formatSig(counterpart, "long", { locale, realizationMode: "normalized" }));
      }
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits)
        .toBe(4 * fixture.value);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("unowned source relation recovery admission", () => {
  it.each([
    ["shake well", "do not operate heavy machinery until you know how this medicine affects you", ""],
    ["wash hands", "store in refrigerator until ready to use", ""],
    ["wash hands", "do not operate heavy machinery before driving", "; dry hands"],
    ["wash hands", "do not operate heavy machinery prior to driving", "; dry hands"]
  ])("retains an independent opaque directive after %s: %s", (first, opaque, tail) => {
    const source = "Take 1 tablet daily; " + first + "; " + opaque + tail;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.relations?.some(relation => relation.text?.includes(opaque)) ?? false).toBe(false);
      expect(graph.opaqueSpans?.some(span => span.text.includes(opaque))).toBe(true);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(opaque.toLowerCase())).toHaveLength(2);
      }
      expect(calculateTotalUnits({ dosage: input, from: "2027-01-01T00:00:00Z",
        orderedAt: "2027-01-01T00:00:00Z", durationValue: 2, durationUnit: "d", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
  it.each([false, true])("retains unresolved prose between sequence markers for its resolver (%s)", resolve => {
    const source = "Take 1 tablet daily; wash hands then local procedure then dry hands";
    const requests: string[] = [];
    const parsed = parsePublicSig(source, { instructionSemanticResolvers: request => {
      requests.push(request.sourceText);
      const start = request.sourceText.indexOf("local procedure");
      return resolve && start >= 0 ? { actions: [{
        action: "cover", range: { start, end: start + "local procedure".length },
        args: [{ role: AdviceArgumentRole.Object, concept: "occlusive dressing",
          range: { start, end: start + "local procedure".length } }]
      }] } : undefined;
    } });
    expect(requests.some(text => text.includes("local procedure"))).toBe(true);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(resolve ? ["wash", "cover", "dry"] : ["wash", "dry"]);
      expect(graph.relations?.some(relation => relation.text?.includes("local procedure")) ?? false).toBe(false);
      if (!resolve) expect(graph.opaqueSpans?.some(span => span.text.includes("local procedure"))).toBe(true);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        if (!resolve) expect(text.toLowerCase().split("local procedure")).toHaveLength(2);
        expect(text).toContain(locale === "en" ? "Wash" : "ล้าง");
      }
    }
  });
  it("keeps genuine fronted unowned conditions available to imported graph recovery", () => {
    const sourceText = "if dizzy, wash hands";
    const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en",
      actions: parseInstructionActions(sourceText),
      opaqueSpans: [{ start: 0, end: 8, text: "if dizzy" }] };
    refreshInstructionGraphDerivedState(graph);
    expect(graph.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.If, toActionIndex: 0, text: "if dizzy"
    }));
    expect(graph.opaqueSpans).toBeUndefined();
    expect(realizeInstructionGraph(graph, "en").toLowerCase()).toContain("if dizzy");
  });
});


describe("selected instruction-row source completeness", () => {
  it.each([
    "Wash hands and dry hands",
    "Take 1 tablet daily; wash hands and dry hands"
  ])("renders each selected action once across native and fresh parsed wire: %s", source => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? []));
      expect(actions.filter(action => action.predicate.lemma === "wash")).toHaveLength(1);
      expect(actions.filter(action => action.predicate.lemma === "dry")).toHaveLength(1);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english.match(/\bwash\b/giu)).toHaveLength(1);
      expect(english.match(/\bdry\b/giu)).toHaveLength(1);
      expect(english).not.toMatch(/\band[.;]/iu);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai.match(/ล้าง(?:บริเวณ)?มือ/gu)).toHaveLength(1);
      expect(thai.split("ทำให้แห้ง")).toHaveLength(2);
      expect(thai).not.toMatch(/\b(?:wash|dry|and)\b/iu);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("selected procedural result governors", () => {
  it.each([
    { source: "Apply to skin BID; do not rinse or wash until dry", count: 2 },
    { source: "Apply to skin BID; do not wash or rinse until dry", count: 2 },
    { source: "Apply to skin BID; do not wash until dry", count: 1 },
    { source: "Apply to skin BID; do not touch or rub until dry", count: 2 }
  ])("keeps the complete Until result on every selected daughter: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), original = JSON.stringify(parsed);
    const control = parsePublicSig("Apply to skin BID");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const warnings = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? [])).filter(action => action.polarity === AdvicePolarity.Negate);
      expect(warnings).toHaveLength(fixture.count);
      for (const warning of warnings) {
        expect.soft(warning.args.find(arg => arg.role === AdviceArgumentRole.Result))
          .toMatchObject({ text: "dry", relation: AdviceRelation.Until });
        expect.soft(warning.args.some(arg => arg.role === AdviceArgumentRole.Substance)).toBe(false);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en.match(/until dry/gu)).toHaveLength(fixture.count);
      expect.soft(th.match(/จนกว่า/gu)).toHaveLength(fixture.count);
      expect.soft(en).not.toContain("with dry");
      expect.soft(th).not.toContain("ด้วยdry");
      const projected = projectCanonicalCourse(course).fhir[0];
      for (const key of ["doseAndRate", "method", "site", "route", "timing"] as const)
        expect(projected[key]).toEqual(control.fhir[0][key]);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { tail: "shake well until uniform suspension forms before use",
      lemma: "shake", result: "uniform suspension forms", relation: AdviceRelation.Before, en: "before use", th: "ก่อนใช้" },
    { tail: "shake well until uniform suspension forms after use",
      lemma: "shake", result: "uniform suspension forms", relation: AdviceRelation.After, en: "after use", th: "หลังใช้" },
    { tail: "rub until dry before use",
      lemma: "rub", result: "dry", relation: AdviceRelation.Before, en: "before use", th: "ก่อนใช้" },
    { tail: "rinse until clear before use",
      lemma: "rinse", result: "clear", relation: AdviceRelation.Before, en: "before use", th: "ก่อนใช้" }
  ])("bounds the criterion before an independent later governor: $tail", fixture => {
    const source = "Take 10 mL BID; " + fixture.tail;
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const action = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? [])).find(frame => frame.predicate.lemma === fixture.lemma)!;
      const criterion = action.args.find(arg => arg.role === AdviceArgumentRole.Result);
      expect.soft(criterion).toMatchObject({ text: fixture.result, relation: AdviceRelation.Until });
      const event = action.args.find(arg => arg.role === AdviceArgumentRole.Activity);
      expect.soft(event).toMatchObject({ text: "use", relation: fixture.relation });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en.match(new RegExp("until " + fixture.result, "gu"))).toHaveLength(1);
      expect.soft(en.split(fixture.en).length - 1).toBe(1);
      expect.soft(th.match(/จนกว่า/gu)).toHaveLength(1);
      expect.soft(th.split(fixture.th).length - 1).toBe(1);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(40);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps a physical formation Result separate from its independent event", () => {
    const action = parseInstructionActions("Rub to foam before use")[0];
    expect(action.args.find(arg => arg.role === AdviceArgumentRole.Result)?.normalized).toBe("foam");
    expect(realizeInstructionAction(action, "en")).toBe("Rub to form foam before use");
    expect(realizeInstructionAction(action, "en")).not.toContain("until");
  });
});


describe("Without coordination with finite and subordinate action forms", () => {
  it.each([
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่เคี้ยวและดื่มน้ำตามมากๆ", action: "drink", negative: "chew" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่เคี้ยวและดื่มน้ำ 1 แก้ว", action: "drink", negative: "chew" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่เคี้ยวและดื่มน้ำตาม", action: "drink", negative: "chew" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่เคี้ยวและรับประทานอาหาร", action: "eat-food", negative: "chew" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ห้ามกลืนโดยไม่เคี้ยวและดื่มน้ำตาม", action: "drink", negative: "swallow" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บดหรือเคี้ยวและดื่มน้ำตาม", action: "drink", negative: "chew" },
    { source: "Take 1 tablet daily; swallow whole without chewing and drink plenty of water", action: "drink", negative: "chew" }
  ])("retains the independently commanded action after the conjunction: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const independent = actions.find(action => action.predicate.lemma === fixture.action);
      expect(independent).toBeDefined();
      expect(independent?.polarity).not.toBe(AdvicePolarity.Negate);
      expect(actions.find(action => action.predicate.lemma === fixture.negative)?.polarity).toBe(AdvicePolarity.Negate);
      expect(actions.flatMap(action => action.args).filter(arg => arg.relation === AdviceRelation.Without)
        .every(arg => !arg.span || !independent || arg.span.end <= independent.span.start)).toBe(true);
      expect(members.find(member => member.amounts?.length)?.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/do not (?:drink|eat food)/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toMatch(/ห้าม(?:ดื่ม|รับประทานอาหาร)/);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บดหรือเคี้ยว", names: ["crush", "chew"] },
    { source: "Take 1 tablet daily; swallow whole without chewing or crushing", names: ["chew", "crush"] }
  ])("keeps the disjunctive subordinate activities under Without: $source", ({ source, names }) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const actions = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations.flatMap(member => member.syntax?.instructionGraph?.actions ?? []));
      for (const name of names) expect(actions.find(action => action.predicate.lemma === name)?.polarity).toBe(AdvicePolarity.Negate);
    }
  });

  it("preserves an independently explicit negative directive after the conjunction", () => {
    const actions = parseInstructionActions("กลืนทั้งเม็ดโดยไม่เคี้ยวและห้ามดื่มน้ำตาม");
    expect(actions.find(action => action.predicate.lemma === "chew")?.polarity).toBe(AdvicePolarity.Negate);
    expect(actions.find(action => action.predicate.lemma === "drink")?.polarity).toBe(AdvicePolarity.Negate);
  });

  it("keeps a complete registered nonfinite form with its own argument subordinate", () => {
    const actions = parseInstructionActions("Do not take without chewing and drinking 100 mL of water");
    expect(actions).toHaveLength(1);
    expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Activity)).toMatchObject({
      relation: AdviceRelation.Without, text: "chewing and drinking 100 mL of water"
    });
  });

  it.each([
    { connector: "and", form: "swish", subordinate: false },
    { connector: "or", form: "swish", subordinate: true },
    { connector: "and", form: "swishing", subordinate: true }
  ])("uses caller form registration with $connector $form", ({ connector, form, subordinate }) => {
    const options = { instructionActionMap: { swish: { code: "swish", semanticClass: "rinse", display: "Swish",
      aliases: ["swish", "swishing"], activityAliases: ["SWISH", "SWISHING"], dualUseActivityAliases: ["SWISH"], procedural: true } } };
    const actions = parseInstructionActions(`Do not take without chewing ${connector} ${form} water`, 0, options);
    if (subordinate) {
      expect(actions).toHaveLength(1);
      expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Activity)?.text).toBe(`chewing ${connector} ${form} water`);
    } else {
      expect(actions).toHaveLength(2);
      expect(actions[1].predicate.lemma).toBe("swish");
      expect(actions[1].polarity).not.toBe(AdvicePolarity.Negate);
      expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Activity)?.text).toBe("chewing");
    }
  });

});

describe("bounded relative procedural qualifications", () => {
  it.each([
    { source: "Take 1 tablet daily; do not eat or drink within 30 minutes after taking", count: 2 },
    { source: "Take 1 tablet daily; should not eat, drink, or lie down within 30 minutes after taking",
      count: 3, locale: "en", modality: AdviceModality.Should },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทานอาหารหรือดื่มน้ำภายใน 30 นาทีหลังรับประทานยา", count: 2 },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทานอาหารหรือดื่มน้ำหรือนอนราบภายใน 30 นาทีหลังรับประทานยา",
      count: 3, locale: "th" },
    { source: "Take 1 tablet daily; do not rinse within 30 minutes after taking", count: 1 },
    { source: "Take 1 tablet daily; do not lie down within 30 minutes after taking", count: 1 },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ห้ามนอนราบภายใน 30 นาทีหลังรับประทานยา", count: 1 }
  ])("retains the upper bound and anchor on every selected daughter: $source", fixture => {
    const parsed = parsePublicSig(fixture.source, fixture.locale ? { locale: fixture.locale } : undefined);
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const administrations = course.stages.flatMap(stage => stage.administrations);
      const warnings = administrations.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.polarity === AdvicePolarity.Negate);
      expect(warnings).toHaveLength(fixture.count);
      for (const warning of warnings) {
        expect(warning.modality).toBe(fixture.modality);
        const duration = warning.args.find(arg => arg.role === AdviceArgumentRole.Duration);
        expect.soft(duration).toMatchObject({ relation: "within", quantity: { value: 30, unit: "min" } });
        expect.soft(duration?.sourceRelationCoding).toBeUndefined();
        expect.soft(warning.args.find(arg => arg.role === AdviceArgumentRole.Activity))
          .toMatchObject({ relation: AdviceRelation.After, normalized: "taking medication" });
        expect.soft(warning.args.filter(arg => arg.role === AdviceArgumentRole.Object)
          .some(arg => /within|ภายใน/u.test(arg.text))).toBe(false);
      }
      expect(administrations).toHaveLength(1);
      expect(administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(projectCanonicalCourse(course).fhir[0].timing?.repeat)
        .toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en.match(/within 30 minutes after taking(?: medication)?/gu)).toHaveLength(fixture.count);
      expect.soft(th.match(/ภายใน\s*30 นาทีหลัง(?:การ)?รับประทานยา/gu)).toHaveLength(fixture.count);
      expect.soft(en).not.toContain("for 30 minutes");
      expect.soft(th).not.toContain("เป็นเวลา 30 นาที");
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("preserves local bounds and anchors instead of replacing them with a trailing shared qualification", () => {
    const source = "Do not eat within 20 minutes before taking, drink, or lie down within 30 minutes after taking";
    const actions = parseInstructionActions(source);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["eat-food", "drink", "lie-down"]);
    for (const [index, action] of actions.entries()) {
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Duration))
        .toMatchObject({ relation: "within", quantity: { value: index ? 30 : 20, unit: "min" } });
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Activity))
        .toMatchObject({ relation: index ? AdviceRelation.After : AdviceRelation.Before, normalized: "taking medication" });
    }
  });

  it("keeps explicit directive and positive action boundaries independent", () => {
    const explicit = parseInstructionActions("Do not eat or do not drink within 30 minutes after taking");
    expect(explicit[0].args.some(arg => arg.role === AdviceArgumentRole.Duration)).toBe(false);
    expect(explicit[1].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.relation).toBe("within");
    const positive = parseInstructionActions("Lie down within 30 minutes after taking; drink water");
    expect(positive[0].polarity).not.toBe(AdvicePolarity.Negate);
    expect(positive[0].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.relation).toBe("within");
    expect(realizeInstructionAction(positive[0], "en")).toBe("Lie down within 30 minutes after taking medication");
    expect(realizeInstructionAction(positive[0], "th")).toMatch(/นอนราบ\s*ภายใน\s*30 นาทีหลังการรับประทานยา/u);
    expect(positive[1].polarity).not.toBe(AdvicePolarity.Negate);
    expect(positive[1].args.some(arg => arg.role === AdviceArgumentRole.Duration)).toBe(false);
  });

  it("preserves the existing spatial Within alias independently of temporal duration", () => {
    const within = resolveBodySitePhrase("within the left ear");
    const inside = resolveBodySitePhrase("inside the left ear");
    expect(within?.spatialRelation).toBeDefined();
    for (const key of ["relationText", "relationCoding", "targetText", "targetCoding"] as const)
      expect(within?.spatialRelation?.[key]).toEqual(inside?.spatialRelation?.[key]);
    expect(within?.spatialRelation?.relationText).toBe("inside");
    expect(within?.spatialRelation?.sourceText).toBe("within the left ear");
    expect(inside?.spatialRelation?.sourceText).toBe("inside the left ear");
  });

  it("retains the typed uncoded bound through fresh graph wire and complete provider wording", () => {
    const frame: AdviceFrame = { force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drink", display: "Drink", semanticClass: "ingest" }, span: { start: 0, end: 0 }, sourceText: "",
      args: [
        { role: AdviceArgumentRole.Duration, text: "30 minutes", relation: "within" as AdviceRelation,
          quantity: { value: 30, unit: "min" } },
        { role: AdviceArgumentRole.Activity, text: "taking medication", normalized: "taking medication",
          conceptId: "medication-administration", relation: AdviceRelation.After }
      ] };
    const extension = buildInstructionGraphExtension({ actions: [frame], sourceText: "" })!;
    expect(JSON.stringify(extension)).toContain('"valueCode":"within"');
    const restored = parseInstructionGraphExtension(JSON.parse(JSON.stringify([extension])))!.actions[0];
    expect(restored.args[0].relation).toBe("within");
    expect(restored.args[0].sourceRelationCoding).toBeUndefined();
    const original = getAdviceLocaleAdapter("en");
    try {
      registerAdviceLocaleAdapter({ ...original, realize: () => "Clinic complete relative warning" });
      expect(realizeInstructionAction(restored, "en")).toBe("Clinic complete relative warning");
    } finally { registerAdviceLocaleAdapter(original); }
  });
});


describe("secondary fluid instruction occurrence ownership", () => {
  it.each([
    { tail: "drink 1 glass of water", quantity: "1 glass" },
    { tail: "drink 200 mL of water", quantity: "200" },
    { tail: "drink plenty of water", quantity: undefined },
    { tail: "drink milk", quantity: undefined }
  ])("renders the complete selected secondary instruction once: $tail", fixture => {
    const source = "Take 1 tablet daily; " + fixture.tail;
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const actions = members[0].syntax?.instructionGraph?.actions ?? [];
      expect(actions.filter(action => action.predicate.lemma === "drink")).toHaveLength(1);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(/\bdrink\b|(?<!น้ำ)ดื่ม/giu)).toHaveLength(1);
        if (fixture.quantity) expect(text.split(fixture.quantity)).toHaveLength(2);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("shared relation phrase clinical ownership under Thai locale", () => {
  it.each([
    { source: "Shake well prior to 1 drop OD BID", control: "Shake well before 1 drop OD BID", locale: "th", procedural: true },
    { source: "Take 1 tablet BID prior to meals", control: "Take 1 tablet BID before meals", locale: "th" },
    { source: "Take 1 tablet 30 minutes prior to meals BID", control: "Take 1 tablet 30 minutes before meals BID", locale: "th", offset: 30 },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง prior to meals", control: "รับประทาน 1 เม็ด วันละ 2 ครั้ง before meals" }
  ])("retains the existing Before semantics for $source", fixture => {
    const options = fixture.locale ? { locale: fixture.locale } : undefined;
    const parsed = parsePublicSig(fixture.source, options), reference = parsePublicSig(fixture.control, options);
    const original = JSON.stringify(parsed);
    for (const [input, counterpart] of [
      [parsed.meta.canonical.course!, reference.meta.canonical.course!],
      [JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(reference.fhir))],
      [JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(reference.fhirNext))]
    ]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const projected = projectCanonicalCourse(course).fhir[0], control = projectCanonicalCourse(importCanonicalCourse(counterpart)).fhir[0];
      expect.soft(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      for (const key of ["doseAndRate", "method", "route", "site", "timing"] as const)
        expect.soft(projected[key]).toEqual(control[key]);
      if (fixture.procedural) {
        expect.soft(course.stages[0].administrations[0].syntax?.instructionGraph?.relations
          ?.some(relation => relation.kind === AdviceRelation.Before)).toBe(true);
      } else {
        expect.soft(projected.timing?.repeat?.when).toContain(EventTiming["Before Meal"]);
        expect.soft(projected.timing?.repeat?.when).not.toContain(EventTiming["Meal"]);
        if (fixture.offset) expect.soft(projected.timing?.repeat?.offset).toBe(fixture.offset);
      }
      for (const locale of ["en", "th"]) expect.soft(formatSig(input, "long", { locale, realizationMode: "normalized" }))
        .toBe(formatSig(counterpart, "long", { locale, realizationMode: "normalized" }));
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" },
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
      const expectedDue = nextDueDoses(counterpart, { ...timing, limit: 2 });
      expect(expectedDue).toHaveLength(2);
      expect.soft(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(expectedDue);
      expect.soft(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(4);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("bounded duration semantic owner admission", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    ["Take 1 tablet within 30 minutes before meals BID", 4, 30],
    ["Take 1 tablet within 30 minutes after meals BID", 4, 30],
    ["รับประทาน 1 เม็ด ภายใน 30 นาทีหลังอาหาร วันละ 2 ครั้ง", 4, 30],
    ["Take 1 tablet within 1 hour before bedtime daily", 2, 60],
    ["Take 1 tablet daily within 30 minutes after breakfast", 2, 30],
    ["Take 1 tab. within 30 minutes after meals BID", 4, 30]
  ] as const)("does not convert an upper temporal bound to a course duration: %s", (source, total, upperBound) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      for (const row of rows) {
        expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
        expect(row.site).toBeUndefined();
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.timing?.repeat?.frequency).toBe(total / 2);
      }
      expect(course.stages[0].administrations[0].schedule?.recurrence).toMatchObject({ offsetMax: upperBound });
      expect(() => calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).not.toMatch(/for (?:30 minutes|1 hour)/u);
      expect(en).toContain("at most ");
      expect(course.instruction).toBe(source);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
  it.each([
    "Take 1 tablet daily; drink 1 glass of water within 30 minutes after taking",
    "Take 1 tablet daily; drink 200 mL of water within 30 minutes after taking",
    "รับประทาน 1 เม็ด วันละครั้ง ดื่มน้ำ 1 แก้วภายใน 30 นาทีหลังรับประทานยา"
  ])("keeps the secondary fluid qualification at its selected instruction: %s", source => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.site).toBeUndefined();
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      const drinks = members[0].syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "drink") ?? [];
      expect(drinks).toHaveLength(1);
      expect(drinks[0].args.find(arg => arg.role === AdviceArgumentRole.Duration))
        .toMatchObject({ relation: AdviceRelation.Within, quantity: { value: 30, unit: "min" } });
      expect(drinks[0].args.find(arg => arg.role === AdviceArgumentRole.Activity))
        .toMatchObject({ relation: AdviceRelation.After });
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase().match(/drink/gu)).toHaveLength(1);
      expect(en).toContain("within 30 minutes after taking");
      expect(course.instruction).toBe(source);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("authored anchors of measured procedural bounds", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

  it.each([
    ["Do not rinse", "rinse", "30 minutes of taking the medication", undefined],
    ["Do not rinse", "rinse", "30 minutes of use", undefined],
    ["Do not drive", "drive", "an hour of taking the medication", undefined],
    ["Do not rinse the mouth", "rinse", "30 to 60 minutes of use", "mouth"]
  ] as const)("keeps the %s reference inside its warning", (warning, lemma, reference, site) => {
    const source = `${warning} within ${reference}.`;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts).toBeUndefined();
      expect(member.route).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma }, polarity: AdvicePolarity.Negate, sourceText: source.slice(0, -1),
        args: [
          ...(site ? [{ role: AdviceArgumentRole.Site, conceptId: site }] : []),
          { role: AdviceArgumentRole.Time, relation: AdviceRelation.Within, text: reference }
        ]
      }]);
      const time = member.syntax?.instructionGraph?.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Time);
      expect(time?.quantity).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(reference);
    }
  });

  it("keeps a following condition on the warning with an authored bound", () => {
    const parsed = parsePublicSig("Do not rinse within 30 minutes of use if nauseated.");
    expect(parsed.meta.canonical.clauses[0].instructionGraph).toMatchObject({
      actions: [{ predicate: { lemma: "rinse" }, polarity: AdvicePolarity.Negate,
        args: [{ role: AdviceArgumentRole.Time, text: "30 minutes of use" }] }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if nauseated" }]
    });
  });

  it("keeps resolved anchors and explicit oral instructions independent", () => {
    const [rinse] = parseInstructionActions("Do not rinse within 30 minutes after taking the medication.");
    expect(rinse.args).toMatchObject([
      { role: AdviceArgumentRole.Duration, relation: AdviceRelation.Within, quantity: { value: 30, unit: "min" } },
      { role: AdviceArgumentRole.Activity, relation: AdviceRelation.After }
    ]);
    const parsed = parsePublicSig("Do not rinse within 30 minutes of use; take 1 tablet orally.");
    for (const input of [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].route?.coding?.[0]?.code).toBe("26643006");
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].syntax?.instructionGraph?.actions[0]).toMatchObject({
        predicate: { lemma: "rinse" }, polarity: AdvicePolarity.Negate,
        args: [{ role: AdviceArgumentRole.Time, text: "30 minutes of use" }]
      });
    }
  });
});

describe("complete governed preparation source ownership", () => {
  it.each([
    { primary: "Apply 1 g gel BID", preparation: "after washing hands with soap and water", unit: "g" },
    { primary: "Apply 1 g gel BID", preparation: "after cleaning wound with saline", unit: "g" },
    { primary: "Apply 1 g gel BID", preparation: "after washing face with mild soap", unit: "g" },
    { primary: "Apply 1 g gel BID", preparation: "after cleansing skin with water", unit: "g" },
    { primary: "Apply 1 g gel BID", preparation: "before cleaning wound with saline", unit: "g" },
    { primary: "Take 1 tablet BID", preparation: "after cleaning wound with saline", unit: "tab", suffix: "; do not drive" },
    { primary: "Apply 1 g gel BID", preparation: "after rinsing mouth with 15 mL water", unit: "g" },
    { primary: "Apply 1 g gel BID", preparation: "before rinsing mouth with 15 mL water", unit: "g" },
    { primary: "Apply 1 g gel BID", preparation: "after rinsing mouth with water", unit: "g" },
    { primary: "Apply 1 g gel BID", preparation: "after rinsing mouth with clinic solution", unit: "g" },
    { primary: "Take 1 tablet BID", preparation: "after rinsing mouth with 15 mL water", unit: "tab" },
    { primary: "Apply 1 g gel BID", preparation: "after rinsing mouth with 15 mL water", unit: "g", locale: "th" },
    { primary: "Apply 1 g gel BID", preparation: "after rinsing mouth with 15 mL water", unit: "g", suffix: "; do not drive" }
  ])("retains the complete preparation without inventing an administration: $primary $preparation", fixture => {
    const source = fixture.primary + " " + fixture.preparation + (fixture.suffix ?? "");
    const parsed = parsePublicSig(source, fixture.locale ? { locale: fixture.locale } : undefined);
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: fixture.unit });
      const projected = projectCanonicalCourse(course).fhir[0];
      expect(projected.method?.coding?.[0]?.code).toBe(fixture.unit === "g" ? "738991002" : "738990001");
      const actions = members[0].syntax?.instructionGraph?.actions ?? [];
      expect(actions.some(action => action.predicate.lemma === "take" && action.relation === AdviceRelation.With)).toBe(false);
      if (fixture.suffix) expect(actions.some(action =>
        action.predicate.lemma === "drive" && action.polarity === AdvicePolarity.Negate)).toBe(true);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.toLowerCase()).toContain(fixture.preparation.toLowerCase());
        expect(text.toLowerCase().split(fixture.preparation.toLowerCase())).toHaveLength(2);
        expect(text).not.toMatch(/take with|รับประทาน\s*พร้อม/iu);
      }
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: fixture.unit });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("preserves an independent accompaniment and an explicitly selected preparation", () => {
    const parsed = parsePublicSig("Take 1 tablet BID with water; rinse mouth with 15 mL water");
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      const actions = member.syntax?.instructionGraph?.actions ?? [];
      expect(actions.some(action => action.predicate.lemma === "rinse_mouth")).toBe(true);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en" ? /take with water/iu : /รับประทาน\s*พร้อม\s*น้ำ/u);
        expect(text).toMatch(locale === "en" ? /rinse mouth/iu : /บ้วนปาก/u);
        expect(text.match(/15/g)).toHaveLength(1);
      }
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("bare and explicitly negative Without daughters", () => {
  it.each([
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บดและเคี้ยว" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บดและไม่เคี้ยว" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บดหรือไม่เคี้ยว" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บดและเคี้ยว 1 เม็ด" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บดและเคี้ยวยา" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บดและเคี้ยวและดื่มน้ำตาม", drink: true },
    { source: "Take 1 tablet daily; swallow whole without crushing and chewing" },
    { source: "Take 1 tablet daily; swallow whole without crushing and not chewing" }
  ])("keeps the selected bare and shared-object activities negative: $source", ({ source, drink }) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.find(action => action.predicate.lemma === "crush")?.polarity).toBe(AdvicePolarity.Negate);
      expect(actions.find(action => action.predicate.lemma === "chew")?.polarity).toBe(AdvicePolarity.Negate);
      if (drink) {
        expect(actions.find(action => action.predicate.lemma === "drink")).toBeDefined();
        expect(actions.find(action => action.predicate.lemma === "drink")?.polarity).not.toBe(AdvicePolarity.Negate);
      }
      const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 2, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).not.toMatch(/(?:^|[.;]\s*)chew(?:[ .;]|$)/i);
      expect(th).not.toContain("เคี้ยวยา วันละครั้ง");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { form: "swish", implicit: true, independent: true },
    { form: "swish", implicit: false, independent: false },
    { form: "swishing", implicit: true, independent: false }
  ])("uses registered implicit complements without changing nonfinite forms: $form/$implicit", ({ form, implicit, independent }) => {
    const actions = parseInstructionActions(`Do not take without chewing and ${form}`, 0, {
      instructionActionMap: { swish: { code: "swish", semanticClass: "rinse", display: "Swish", procedural: true,
        aliases: ["swish", "swishing"], activityAliases: ["swish", "swishing"], dualUseActivityAliases: ["swish"],
        argumentParserConfig: { implicitComplement: implicit } } }
    });
    expect(actions).toHaveLength(independent ? 2 : 1);
    if (independent) expect(actions[1].polarity).not.toBe(AdvicePolarity.Negate);
    else expect(actions[0].args.find(argument => argument.role === AdviceArgumentRole.Activity)?.text)
      .toBe(`chewing and ${form}`);
  });

  it("retains bare coordinated activities inside a negative governor", () => {
    const actions = parseInstructionActions("ห้ามกลืนโดยไม่บดและเคี้ยว");
    expect(actions).toHaveLength(1);
    expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
    expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Activity)).toMatchObject({
      relation: AdviceRelation.Without, text: "บดและเคี้ยว"
    });
  });
});

describe("complete procedural Until result constituents", () => {
  it.each([
    { source: "Rinse mouth until clear after inhaling 2 puffs BID", action: "rinse_mouth", result: "clear", value: 2, unit: "puff", total: 8 },
    { source: "Gargle until clear after inhaling 2 puffs BID", action: "gargle", result: "clear", value: 2, unit: "puff", total: 8 },
    { source: "เขย่าขวดจนเข้ากันก่อนหยอดตาขวา 1 หยด วันละ 2 ครั้ง", action: "shake", result: "เข้ากัน", value: 1, unit: "drop", total: 4 },
    { source: "เขย่าขวดจนเข้ากัน ก่อนหยอดตาขวา 1 หยด วันละ 2 ครั้ง", action: "shake", result: "เข้ากัน", value: 1, unit: "drop", total: 4 },
    { source: "Shake bottle until in suspension before taking 10 mL BID", action: "shake", result: "in suspension", value: 10, unit: "mL", total: 40 },
    { source: "Shake bottle until mixed before taking 10 mL BID", action: "shake", result: "mixed", value: 10, unit: "mL", total: 40 }
  ])("retains the full Result and its Until governor: $source", fixture => {
    const selected = parseInstructionActions(fixture.source).find(frame => frame.predicate.lemma === fixture.action)!;
    const result = selected.args.find(arg => arg.role === AdviceArgumentRole.Result);
    expect(result).toMatchObject({ text: fixture.result, relation: AdviceRelation.Until });
    expect(result?.span).toBeDefined();
    expect(fixture.source.slice(result!.span!.start, result!.span!.end)).toBe(fixture.result);
    const parsed = parsePublicSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: fixture.value, unit: fixture.unit });
      const action = members[0].syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === fixture.action)!;
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Result))
        .toMatchObject({ text: fixture.result, relation: AdviceRelation.Until });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en" ? /\buntil\b/iu : /จน/u);
        // These result nouns are retained source, not registered translations.
        expect(text.toLowerCase().split(fixture.result.toLowerCase())).toHaveLength(2);
      }
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.total, unit: fixture.unit });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("order-independent authored composite coverage", () => {
  const fixtures = [
    "Take 1 tablet daily; swallow whole; do not crush or chew",
    "Take 1 tablet daily; do not crush or chew; swallow whole"
  ].flatMap(source => (["swallow", "chew"] as const).flatMap(lemma =>
    (["modality", "condition"] as const).flatMap(qualifier =>
      [true, false].flatMap(translated => (["r5", "r6"] as const).map(version =>
        ({ source, lemma, qualifier, translated, version }))))));

  it.each(fixtures)("retains $lemma $qualifier and each unmodified member in $version, translated=$translated: $source", fixture => {
    const graph = parsePublicSig(fixture.source).meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!;
    const index = graph.actions.findIndex(action => action.predicate.lemma === fixture.lemma);
    expect(index).toBeGreaterThanOrEqual(0);
    const condition = fixture.lemma === "swallow" ? "if swallowing is comfortable" : "if chewing is allowed";
    if (fixture.qualifier === "modality") graph.actions[index].modality = AdviceModality.Must;
    else graph.relations = [...(graph.relations ?? []), { kind: AdviceRelation.If, toActionIndex: index, text: condition }];
    const authored = "กลืนทั้งเม็ด ห้ามเคี้ยว และปรึกษาคลินิกก่อนเปลี่ยนวิธีใช้";
    const instruction = { id: "clinic-qualified-composite", text: "Swallow whole; do not chew. Ask the clinic before altering tablets.",
      coding: [{ system: "http://snomed.info/sct", code: "418693002" }],
      ...(fixture.translated ? { _text: { extension: [{
        url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
          { url: "lang", valueCode: "th" }, { url: "content", valueString: authored }
        ]
      }] } } : {}) };
    const row: FhirDosage = { text: fixture.source, extension: [buildInstructionGraphExtension(graph)!],
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      additionalInstruction: [instruction] };
    const wire = JSON.parse(JSON.stringify(fixture.version === "r5" ? [row] :
      { renderedInstruction: fixture.source, step: [{ component: [row] }] }));
    const original = JSON.stringify(wire), native = importCanonicalCourse(wire);
    for (const input of [wire, native]) {
      const before = JSON.stringify(input);
      const selected = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      if (fixture.qualifier === "modality")
        expect(selected.actions.find(action => action.predicate.lemma === fixture.lemma)?.modality).toBe(AdviceModality.Must);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split("Ask the clinic before altering tablets")).toHaveLength(2);
      if (fixture.translated) expect(th.split(authored)).toHaveLength(2);
      else expect(th.split("Ask the clinic before altering tablets")).toHaveLength(2);
      if (fixture.qualifier === "modality") {
        expect(en.toLowerCase()).toContain(fixture.lemma === "swallow" ? "must swallow whole" : "must not chew");
        expect(th).toMatch(fixture.lemma === "swallow" ? /ต้องกลืนทั้งเม็ด/u : /ห้ามเคี้ยว/u);
      } else {
        expect(en).toContain(condition);
        expect(th).toContain(condition.replace(/^if /u, ""));
      }
      expect(en.match(/swallow whole/giu) ?? []).toHaveLength(fixture.lemma === "swallow" ? 2 : 1);
      expect(en.match(/\bchew\b/giu) ?? []).toHaveLength(fixture.lemma === "chew" ? 2 : 1);
      expect(en.match(/do not crush/giu) ?? []).toHaveLength(1);
      expect(th.match(/กลืนทั้งเม็ด/gu) ?? []).toHaveLength(Number(fixture.translated) + Number(fixture.lemma === "swallow"));
      expect(th.match(/เคี้ยว/gu) ?? []).toHaveLength(Number(fixture.translated) + Number(fixture.lemma === "chew"));
      const projection = projectCanonicalCourse(importCanonicalCourse(input));
      for (const dosage of [projection.fhir[0], projection.fhirNext.step![0].component[0]]) {
        expect(dosage.additionalInstruction!.find(item => item.id === instruction.id)).toMatchObject(instruction);
        expect(dosage.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(dosage.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(wire)).toBe(original);
  });
});


describe("opaque warning endpoints before independent coordination", () => {
  it.each([
    { dose: "Take 1 tablet daily", warning: "Do not drive, drink alcohol or operate machinery if dizzy", link: ", and ", next: "wash hands", action: "wash", condition: false },
    { dose: "Take 1 tablet daily", warning: "Do not drive, drink alcohol or operate machinery", link: ", and ", next: "call clinic if rash develops", action: "call", condition: true },
    { dose: "Take 1 tablet daily", warning: "Do not drive, drink alcohol or operate machinery if dizzy", link: "; ", next: "wash hands", action: "wash", condition: false },
    { dose: "รับประทาน 1 เม็ด วันละครั้ง", warning: "ห้ามขับรถ ดื่มแอลกอฮอล์ หรือทำงานกับเครื่องจักรถ้าเวียนศีรษะ", link: ", และ", next: "ล้างมือ", action: "wash", condition: false }
  ])("retains the complete warning but excludes the independent delimiter: $warning / $link / $next", fixture => {
    const source = `${fixture.dose}; ${fixture.warning}${fixture.link}${fixture.next}`;
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].asNeeded).toBeUndefined();
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.opaqueSpans?.map(span => span.text)).toEqual([fixture.warning]);
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual([fixture.action]);
      expect(graph.actions[0].polarity).not.toBe(AdvicePolarity.Negate);
      expect(Boolean(graph.relations?.some(relation => relation.kind === "if"))).toBe(fixture.condition);
      expect(projectCanonicalCourse(course).fhir[0].additionalInstruction?.filter(row =>
        row.text?.replace(/[.!?]+$/u, "") === fixture.warning)).toHaveLength(1);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview.split(fixture.warning)).toHaveLength(2);
        expect(preview).not.toMatch(/,\.|\band;/i);
      }
      const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("opaque procedural nominal qualifications", () => {
  it.each([
    { primary: "รับประทาน 5 มล. วันละ 2 ครั้ง", instruction: "ทิ้งยาที่เหลือภายใน 7 วันหลังเปิดขวด", value: 5, unit: "mL", total: 20, separator: " " },
    { primary: "Take 1 tablet BID", instruction: "Discard product on marked shelf within 7 days after opening", value: 1, unit: "tab", total: 4 },
    { primary: "Take 1 tablet BID", instruction: "Do not crush or discard product on marked shelf within 7 days after opening", value: 1, unit: "tab", total: 4 },
    { primary: "Take 1 tablet BID", instruction: "Discard product on marked shelf within 7 days after opening", value: 1, unit: "tab", total: 4, suffix: "; do not drive" }
  ])("preserves the complete unproved nominal and its qualification: $instruction", fixture => {
    const source = fixture.primary + (fixture.separator ?? "; ") + fixture.instruction + (fixture.suffix ?? "");
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: fixture.value, unit: fixture.unit });
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.actions.some(action => action.predicate.lemma === "discard")).toBe(false);
      if (fixture.suffix) expect(graph?.actions.some(action =>
        action.predicate.lemma === "drive" && action.polarity === AdvicePolarity.Negate)).toBe(true);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.toLowerCase()).toContain(fixture.instruction.toLowerCase());
        expect(text.toLowerCase().split(fixture.instruction.toLowerCase())).toHaveLength(2);
        expect(text).not.toMatch(/discard on product|ทิ้งบนผลิตภัณฑ์/iu);
      }
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.total, unit: fixture.unit });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "รับประทาน 5 มล. วันละ 2 ครั้ง ทิ้งยาภายใน 7 วันหลังเปิดขวด" },
    { source: "Take 5 mL BID; discard clinic leftovers within 7 days after opening" },
    { source: "Take 5 mL BID; discard clinic leftovers within 7 days after opening", configured: true }
  ])("keeps ordinary, opaque plain, and provider-owned nominals typed beside local bounds: $source", fixture => {
    const options: ParseOptions | undefined = fixture.configured ? { instructionConceptMap: {
      "clinic leftovers": { code: "clinic-leftovers", role: AdviceArgumentRole.Theme, display: "clinic retained portion",
        i18n: { th: "ส่วนที่คลินิกให้เก็บ" }, coding: { system: "urn:clinic:nominal", code: "retained-portion" } }
    } } : undefined;
    const parsed = parsePublicSig(fixture.source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const action = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.actions
        .find(frame => frame.predicate.lemma === "discard");
      expect(action).toBeDefined();
      expect(action?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Duration, relation: AdviceRelation.Within, quantity: { value: 7, unit: "d" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Activity, relation: AdviceRelation.After })
      ]));
      if (fixture.configured) {
        expect(action?.args).toContainEqual(expect.objectContaining({
          conceptId: "clinic-leftovers", coding: expect.objectContaining({ system: "urn:clinic:nominal", code: "retained-portion" })
        }));
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ส่วนที่คลินิกให้เก็บ");
      }
    }
  });

  it.each([
    { source: "Avoid clinic lotion on the left arm", role: AdviceArgumentRole.Site },
    { source: "หลีกเลี่ยงครีมพิเศษที่แขนซ้าย", role: AdviceArgumentRole.Site },
    { source: "Discard clinic remnants in bottle", role: AdviceArgumentRole.Container }
  ])("retains an unknown object beside a genuinely selected locative complement: $source", fixture => {
    const frames = parseInstructionActions(fixture.source);
    expect(frames).toHaveLength(1);
    expect(frames[0].args).toContainEqual(expect.objectContaining({ role: fixture.role }));
    expect(frames[0].sourceText).toBe(fixture.source);
  });
});

describe("repeated qualitative administration refinement", () => {
  it.each([
    { source: "Apply 1 g cream BID; apply thinly to affected area", manner: "thinly", thManner: "บาง" },
    { source: "Apply 1 g gel BID; apply gently to affected area", manner: "gently", thManner: "เบา" },
    { source: "ทา 1 กรัม วันละ 2 ครั้ง ทาบางๆ บริเวณที่มีอาการ", manner: "thinly", thManner: "บาง" }
  ])("keeps one represented manner and site without creating a second dose: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    const texts: Array<{ en: string; th: string }> = [];
    const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(new RegExp(fixture.manner, "giu")) ?? []).toHaveLength(1);
      expect(en.match(/affected area/giu) ?? []).toHaveLength(1);
      expect(th.match(new RegExp(fixture.thManner, "gu")) ?? []).toHaveLength(1);
      expect(th.match(/บริเวณที่มีอาการ/gu) ?? []).toHaveLength(1);
      texts.push({ en, th });
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "g" });
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(texts[1]).toEqual(texts[0]);
    expect(texts[2]).toEqual(texts[0]);
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("selected Without prefixes and opaque complements", () => {
  it.each([
    "Take 1 tablet daily; swallow whole without crushing and not chewing and drink water",
    "Take 1 tablet daily; swallow whole without crushing or not chewing and drink water",
    "Take 1 tablet daily; swallow whole without crushing, not chewing and drink water",
    "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บดและไม่เคี้ยวและดื่มน้ำตาม",
    "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บดหรือไม่เคี้ยวและดื่มน้ำตาม",
    "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่บด, ไม่เคี้ยวและดื่มน้ำตาม"
  ])("keeps a scoped explicit negative daughter before an independent command: %s", source => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      for (const name of ["crush", "chew"]) expect(actions.find(action => action.predicate.lemma === name)?.polarity).toBe(AdvicePolarity.Negate);
      const drink = actions.find(action => action.predicate.lemma === "drink");
      expect(drink).toBeDefined();
      expect(drink?.polarity).not.toBe(AdvicePolarity.Negate);
      const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/do not drink/iu);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("ห้ามดื่ม");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "Take 1 tablet daily; swallow whole without breaking or crushing", tail: "breaking or crushing" },
    { source: "Take 1 tablet daily; swallow whole without splitting or crushing", tail: "splitting or crushing" },
    { source: "Take 1 tablet daily; swallow whole without breaking and chewing", tail: "breaking and chewing" },
    { source: "Swallow 1 tablet daily without splitting or crushing", tail: "splitting or crushing" },
    { source: "Take 1 tablet daily; do not swallow without breaking or crushing", tail: "breaking or crushing", negative: true },
    { source: "Take 1 tablet daily; swallow whole without breaking or crushing and wash hands", tail: "breaking or crushing", wash: true }
  ])("retains the complete unknown governed complement without inventing a command: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const swallow = actions.find(action => action.predicate.lemma === "swallow");
      expect(swallow).toBeDefined();
      expect(swallow?.polarity === AdvicePolarity.Negate).toBe(Boolean(fixture.negative));
      expect(actions.some(action => ["break", "split", "crush", "chew"].includes(action.predicate.lemma))).toBe(false);
      const complement = swallow?.args.find(arg => arg.role === AdviceArgumentRole.Activity && arg.relation === AdviceRelation.Without);
      expect(complement).toMatchObject({ text: fixture.tail, normalized: fixture.tail });
      expect(complement?.coding).toBeUndefined();
      expect(complement?.conceptId).toBeUndefined();
      if (fixture.wash) {
        expect(actions.find(action => action.predicate.lemma === "wash")).toBeDefined();
        expect(actions.find(action => action.predicate.lemma === "wash")?.polarity).not.toBe(AdvicePolarity.Negate);
      }
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview, preview).toContain(fixture.tail);
      }
      const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" })).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    "Swallow 1 tablet without breaking or crushing; take 2 tablets at 20:00",
    "Swallow 1 tablet without breaking or crushing and take 2 tablets at 20:00"
  ])("keeps an independently quantified command outside the opaque complement: %s", source => {
    const actions = parseInstructionActions(source);
    const swallow = actions.find(action => action.predicate.lemma === "swallow");
    expect(swallow?.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(1);
    expect(swallow?.args.find(arg => arg.role === AdviceArgumentRole.Activity)?.text).toBe("breaking or crushing");
    const take = actions.find(action => action.predicate.lemma === "take");
    expect(take?.polarity).not.toBe(AdvicePolarity.Negate);
    expect(take?.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(2);
  });
});


describe("selected quantified preparation nominal ownership", () => {
  it.each([
    { source: "Rinse mouth with 15 mL warm water after inhaling 2 puffs BID", value: 2, unit: "puff", total: 8, material: "warm water" },
    { source: "Clean wound with 15 mL warm saline then apply 1 g ointment BID", value: 1, unit: "g", total: 4, material: "warm saline" },
    { source: "Gargle with 15 mL warm water BID", value: 15, unit: "mL", total: 60, material: "warm water" }
  ])("retains the complete measured nominal in $source", fixture => {
    const parsed = parsePublicSig(fixture.source), original = JSON.stringify(parsed);
    expect(parseInstructionActions(fixture.source).some(frame => frame.predicate.lemma === "warm")).toBe(false);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: fixture.value, unit: fixture.unit });
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.some(frame => frame.predicate.lemma === "warm")).toBe(false);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(fixture.material);
        expect(text.match(/15/g)).toHaveLength(1);
      }
      const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toHaveLength(4);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.total, unit: fixture.unit });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    "Rinse mouth with 15 mL water; warm the bottle",
    "Rinse mouth with 15 mL water then warm the bottle",
    "Warm the bottle before use"
  ])("keeps an explicitly selected Warm command: %s", source => {
    const actions = parseInstructionActions(source);
    expect(actions.some(frame => frame.predicate.lemma === "warm")).toBe(true);
  });
});


describe("governed Activity source boundaries", () => {
  it.each([
    "Take 1 tablet daily before breakfast",
    "Take 1 tablet daily after washing",
    "Take 1 tablet daily before each dose",
    "Take 1 tablet daily after 2 days",
    "Take 1 tablet daily after 2027-01-02",
    "Take 1 tablet daily after January 2, 2027",
    "Take 1 tablet daily before and after breakfast",
    "Take 1 tablet daily after two tablets"
  ])("does not replace a registered temporal or date owner with opaque activity: %s", source => {
    expect(parseInstructionActionProgram(source).opaqueSpans ?? []).toEqual([]);
  });
});

describe("unowned clauses beside selected procedural valence", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    ["shake well, store in refrigerator", "shake well"],
    ["shake the bottle, store in refrigerator", "shake the bottle"],
    ["shake well before use, store in refrigerator", "shake well before use"],
    ["shake well; store in refrigerator", "shake well"]
  ])("keeps an unknown following clause outside the selected preparation: %s", (direction, selected) => {
    const source = "Take 5 mL BID; " + direction, parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const shakes = members[0].syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "shake");
      expect.soft(shakes).toHaveLength(1);
      expect.soft(shakes?.[0].sourceText?.toLowerCase()).toBe(selected);
      expect.soft(shakes?.[0].args.some(arg => /store|refrigerator/iu.test(arg.text))).toBe(false);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect.soft(preview).toContain("store in refrigerator");
        expect.soft(preview.split("store in refrigerator")).toHaveLength(2);
        expect.soft(preview).not.toContain("shake store");
        expect.soft(preview).not.toContain("เขย่าstore");
      }
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 20, unit: "mL" });
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
      ]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    "avoid contact with eyes", "avoid contact with eyes and mucous membranes",
    "avoid direct contact with eyes", "avoid prolonged contact with skin",
    "avoid eye contact", "avoid skin contact", "avoid eye contact."
  ])(
    "does not select a communication command from an unresolved avoidance nominal: %s", warning => {
      const source = "Apply 1 g cream BID; " + warning, parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const actions = course.stages.flatMap(stage => stage.administrations).flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        expect.soft(actions.some(action => action.predicate.lemma === "call")).toBe(false);
        expect.soft(actions.some(action => action.predicate.codings?.some(coding => coding.code === "420942008"))).toBe(false);
        for (const locale of ["en", "th"]) {
          const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
          expect.soft(preview).toContain(warning);
          expect.soft(preview.split(warning)).toHaveLength(2);
          expect.soft(preview).not.toContain("ห้ามติดต่อ");
        }
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 4, unit: "g" });
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it.each([
    "contact your doctor", "do not contact your doctor",
    "avoid skin contact and contact your doctor", "avoid skin and contact your doctor"
  ])(
    "retains the ordinary registered command and its selected recipient: %s", direction => {
      const source = "Apply 1 g cream BID; " + direction, parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input);
        const calls = course.stages[0].administrations[0].syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "call");
        expect(calls).toHaveLength(1);
        expect(calls?.[0].polarity).toBe(direction.startsWith("do not") ? AdvicePolarity.Negate : undefined);
        expect(calls?.[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Object, text: "your doctor" }));
      }
    });

  it("retains a registered relation after a preparation comma", () => {
    const frames = parseInstructionActions("Shake the bottle, before use");
    expect(frames).toHaveLength(1);
    expect(frames[0].predicate.lemma).toBe("shake");
    expect(frames[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Container, text: "the bottle"
    }));
    expect(frames[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Activity, relation: AdviceRelation.Before, text: "use"
    }));
  });

  it("retains a complete registered container after a preparation comma", () => {
    const options: import("../src/types").ParseOptions = { instructionConceptMap: {
      "clinic vial": { code: "clinic-vial", role: AdviceArgumentRole.Container,
        display: "clinic vial", i18n: { th: "ขวดยาของคลินิก" } }
    } };
    const frames = parseInstructionActions("Shake well, clinic vial before use", 0, options);
    expect(frames).toHaveLength(1);
    expect(frames[0].predicate.lemma).toBe("shake");
    expect(frames[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Container, conceptId: "clinic-vial", i18n: expect.objectContaining({ th: "ขวดยาของคลินิก" })
    }));
    expect(frames[0].args).toContainEqual(expect.objectContaining({ relation: AdviceRelation.Before, text: "use" }));
  });

  it("keeps a complete physical instruction after an opaque avoidance nominal", () => {
    const source = "Apply 1 g cream BID; avoid eye contact and wash hands", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const actions = course.stages[0].administrations[0].syntax?.instructionGraph?.actions ?? [];
      const wash = actions.filter(action => action.predicate.lemma === "wash");
      expect(wash).toHaveLength(1);
      expect(wash[0].polarity).not.toBe(AdvicePolarity.Negate);
      expect(wash[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Site, text: "hands" }));
      expect(actions.some(action => action.predicate.lemma === "call")).toBe(false);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(preview).toContain("avoid eye contact");
        expect(preview.split("avoid eye contact")).toHaveLength(2);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps an existing complete object nominal under avoidance", () => {
    const frames = parseInstructionActions("Avoid contact lenses");
    expect(frames.map(frame => frame.predicate.lemma)).toEqual(["avoid"]);
    expect(frames[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Object, coding: expect.objectContaining({ code: "57368009" })
    }));
  });

  it("preserves a caller-selected complete action and its wording", () => {
    const options: import("../src/types").ParseOptions = { instructionActionMap: {
      "contact with eyes": { code: "clinic-contact", display: "Clinic contact precaution",
        i18n: { th: "ข้อควรระวังของคลินิก" }, semanticClass: "procedure", procedural: true,
        argumentParser: "default", realizer: "default",
        coding: { system: "http://example.org/clinic", code: "contact-precaution" } }
    } };
    const source = "Apply 1 g cream BID; avoid contact with eyes";
    const parsed = parsePublicSig(source, options);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const frame = course.stages[0].administrations[0].syntax?.instructionGraph?.actions.find(action =>
        action.predicate.lemma === "clinic-contact");
      expect(frame).toMatchObject({ polarity: AdvicePolarity.Negate, sourceText: "avoid contact with eyes", predicate: {
        display: "Clinic contact precaution", i18n: { th: "ข้อควรระวังของคลินิก" },
        codings: expect.arrayContaining([expect.objectContaining({ system: "http://example.org/clinic", code: "contact-precaution" })])
      } });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Avoid contact with eyes");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ข้อควรระวังของคลินิก");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

});


describe("opaque prohibition scope beside independent constituents", () => {
  const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { source: "Take 1 tablet BID do not break or chew", warning: "do not break or chew" },
    { source: "Take 1 tablet BID do not break or chew drink plenty of water", warning: "do not break or chew", advice: "drink" },
    { source: "Take 1 tablet BID; do not break, chew, or crush", warning: "do not break, chew, or crush" },
    { source: "Take 1 tablet BID; do not break nor chew", warning: "do not break nor chew" },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง ห้ามหักหรือเคี้ยว", warning: "ห้ามหักหรือเคี้ยว" },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง ห้ามแบ่งหรือบด", warning: "ห้ามแบ่งหรือบด" },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง อย่าหักหรือเคี้ยว", warning: "อย่าหักหรือเคี้ยว" },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง ไม่ควรหักหรือเคี้ยว", warning: "ไม่ควรหักหรือเคี้ยว" },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง ห้ามหักหรือเคี้ยว ดื่มน้ำตามมากๆ", warning: "ห้ามหักหรือเคี้ยว", advice: "drink" },
    { source: "Do not break or chew, take 1 tablet BID", warning: "Do not break or chew" },
    { source: "ห้ามหักหรือเคี้ยว รับประทาน 1 เม็ด วันละ 2 ครั้ง", warning: "ห้ามหักหรือเคี้ยว" },
    { source: "Take 1 tablet BID; do not break or chew, wash hands", warning: "do not break or chew", advice: "wash" },
    { source: "Take 1 tablet BID; do not break or chew, drink plenty of water", warning: "do not break or chew", advice: "drink" },
    { source: "Take 1 tablet BID, do not break or chew, for 5 days", warning: "do not break or chew", days: 5 },
    { source: "Do not break or chew; take 1 tablet BID", warning: "Do not break or chew" },
    { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง; ห้ามหักหรือเคี้ยว", warning: "ห้ามหักหรือเคี้ยว" },
    { source: "Take 1 tablet BID; do not crush nor chew and drink plenty of water", warning: "do not crush nor chew", advice: "drink" },
    { source: "Do not break or chew 1 tablet; take 1 tablet BID", warning: "Do not break or chew 1 tablet" }
  ])("preserves the full warning and separately selected medication or advice: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), original = JSON.stringify(parsed);
    const previews: Array<{ en: string; th: string }> = [];
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].choice).toBeUndefined();
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.opaqueSpans?.map(span => span.text)).toEqual([fixture.warning]);
      const warningRows = projectCanonicalCourse(course).fhir[0].additionalInstruction?.filter(row =>
        row.text?.replace(/[.!?]+$/u, "").toLowerCase() === fixture.warning.toLowerCase());
      expect(warningRows).toHaveLength(1);
      expect(warningRows?.[0].coding?.length ?? 0).toBe(0);
      expect(graph.actions.some(action => ["break", "split", "chew", "crush"].includes(action.predicate.lemma))).toBe(false);
      if (fixture.advice) {
        const advice = graph.actions.find(action => action.predicate.lemma === fixture.advice);
        expect(advice).toBeDefined();
        expect(advice?.polarity).not.toBe(AdvicePolarity.Negate);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      for (const text of [en, th]) expect(text.toLowerCase().split(fixture.warning.toLowerCase())).toHaveLength(2);
      previews.push({ en, th });
      const days = fixture.days ?? 2;
      const dates = Array.from({ length: days }, (_, day) => ["08:00", "20:00"].map(clock =>
        `2027-01-${String(day + 1).padStart(2, "0")}T${clock}:00+00:00`)).flat();
      expect(nextDueDoses(input, { ...timing, limit: fixture.days ? 14 : 4 })).toEqual(dates);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: fixture.days ? 7 : 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: days * 2, unit: "tab" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(previews[1]).toEqual(previews[0]);
    expect(previews[2]).toEqual(previews[0]);
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("opaque warning and independently quantified successor", () => {
  it("keeps a new dose outside a preceding administration's warning", () => {
    const source = "Take 1 tablet BID; do not break or chew, take 2 tablets at 22:00 daily";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
      expect(members.every(member => !member.choice)).toBe(true);
      const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 6 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00", "2027-01-01T22:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00", "2027-01-02T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 8, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("selected Without comma and unknown activity daughters", () => {
  it.each([
    { source: "Take 1 tablet daily without breaking, crushing, or chewing", tail: "breaking, crushing, or chewing" },
    { source: "Take 1 tablet daily without breaking, crushing, or chewing and drink water", tail: "breaking, crushing, or chewing", drink: true },
    { source: "Take 1 tablet daily; swallow whole without breaking, not chewing and drink water", tail: "breaking, not chewing", drink: true },
    { source: "Take 1 tablet daily; swallow whole without crushing, chewing, or breaking and drink water", tail: "breaking", drink: true },
    { source: "Take 1 tablet daily; swallow whole without breaking or crushing", tail: "breaking or crushing" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่หัก, ไม่เคี้ยว", tail: "หัก, ไม่เคี้ยว" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง กลืนทั้งเม็ดโดยไม่หัก, ไม่เคี้ยวและดื่มน้ำตาม", tail: "หัก, ไม่เคี้ยว", drink: true },
    { source: "รับประทาน 1 เม็ด วันละครั้ง โดยไม่หัก, ไม่บด หรือไม่เคี้ยว", tail: "หัก, ไม่บด หรือไม่เคี้ยว" }
  ])("retains all subordinate activity wording without an affirmative daughter: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.actions.filter(action => ["crush", "chew"].includes(action.predicate.lemma))
        .every(action => action.polarity === AdvicePolarity.Negate)).toBe(true);
      expect(graph.actions.some(action => ["break", "split"].includes(action.predicate.lemma))).toBe(false);
      if (fixture.drink) {
        const drink = graph.actions.find(action => action.predicate.lemma === "drink");
        expect(drink).toBeDefined(); expect(drink?.polarity).not.toBe(AdvicePolarity.Negate);
      }
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview.split(fixture.tail)).toHaveLength(2);
        expect(preview).not.toMatch(/then (?:crush|chew)|จากนั้น(?:บด|เคี้ยว)/iu);
      }
      const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(fixture.source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("independent clinical follow-up polarity oppositions", () => {
  it.each([
    ["Do not take medication and drink alcohol", "drink"],
    ["Do not take or call clinic", "call"],
    ["Do not take and do not call clinic", "call"],
    ["Do not drive and call clinic", "call"]
  ])("retains the ordinary authored negative coordination: %s", (source, head) => {
    const action = parseInstructionActions(source).find(frame => frame.predicate.lemma === head);
    expect(action).toBeDefined(); expect(action?.polarity).toBe(AdvicePolarity.Negate);
  });
  it("uses a caller-declared communicate valence without a stock action-name test", () => {
    const options: ParseOptions = { instructionActionMap: { inform: { code: "clinic-message",
      semanticClass: "communicate", display: "Inform", argumentParser: "object-duration" } } };
    const actions = parseInstructionActions("Do not take medication and inform clinic", 0, options);
    expect(actions.find(frame => frame.predicate.lemma === "take")?.polarity).toBe(AdvicePolarity.Negate);
    const follow = actions.find(frame => frame.predicate.lemma === "clinic-message");
    expect(follow).toBeDefined(); expect(follow?.polarity).not.toBe(AdvicePolarity.Negate);
    expect(follow?.args[0].text).toBe("clinic");
  });
});

describe("local preparation elapsed qualifier ownership", () => {
  it.each(["30 seconds", "two hours"])("retains the complete procedural material qualifier: %s", elapsed => {
    const source = "Dissolve half a tablet in water for " + elapsed;
    const parsed = parsePublicSig(source);
    const before = JSON.stringify(parsed);
    const material = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0].args
      .find(arg => arg.role === AdviceArgumentRole.Substance)!;
    expect(material.text).toBe("water for " + elapsed);
    expect(source.slice(material.span!.start, material.span!.end)).toBe(material.text);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhir[0].timing?.repeat?.duration).toBeUndefined();
      expect(projected.fhirNext.step[0].component[0].timing?.repeat?.duration).toBeUndefined();
      expect(projected.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 0.5, unit: "tab" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split("for " + elapsed)).toHaveLength(2);
      }
    }
    expect(JSON.stringify(parsed)).toBe(before);
  });
});


describe("opaque and Without constituent boundaries retain independent meaning", () => {
  const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { source: "Take 1 tablet BID; do not break or chew and drink plenty of water", warning: "do not break or chew", action: "drink" },
    { source: "Take 1 tablet BID; do not break and drink plenty of water", warning: "do not break", action: "drink" },
    { source: "Take 1 tablet BID; do not break or chew, and wash hands", warning: "do not break or chew", action: "wash" },
    { source: "Take 1 tablet BID; avoid direct sunlight and wash hands", warning: "avoid direct sunlight", action: "wash" },
    { source: "Apply 1 g cream BID; avoid contact with eyes and wash hands", warning: "avoid contact with eyes", action: "wash", unit: "g" }
  ])("keeps the selected independent command after an opaque warning: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.opaqueSpans?.map(span => span.text)).toEqual([fixture.warning]);
      const action = graph.actions.find(frame => frame.predicate.lemma === fixture.action);
      expect(action).toBeDefined(); expect(action?.polarity).not.toBe(AdvicePolarity.Negate);
      expect(graph.actions.some(frame => ["break", "split", "chew", "crush", "call"].includes(frame.predicate.lemma))).toBe(false);
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" })
        .toLowerCase().split(fixture.warning.toLowerCase())).toHaveLength(2);
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: fixture.unit ?? "tab" });
      expect(course.instruction).toBe(fixture.source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    "Take 1 tablet BID; do not break or chew and take 2 tablets at 22:00 daily",
    "1 tablet BID; do not break or chew, take 2 tablets at 22:00 daily"
  ])("preserves both independently quantified administrations: %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(members.every(member => !member.choice)).toBe(true);
      expect(members.flatMap(member => member.syntax?.instructionGraph?.opaqueSpans?.map(span => span.text) ?? [])
        .every(text => text === "do not break or chew")).toBe(true);
      expect(nextDueDoses(input, { ...timing, limit: 6 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00", "2027-01-01T22:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00", "2027-01-02T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 8, unit: "tab" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.toLowerCase().split("do not break or chew")).toHaveLength(2);
      }
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["Do not break or chew, 1 tablet BID", "Do not break or chew; 1 tablet BID"])(
    "retains a bare-dose recipient after the opaque instruction: %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].syntax?.instructionGraph?.opaqueSpans?.map(span => span.text)).toEqual(["Do not break or chew"]);
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toHaveLength(4);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });

  it.each([
    "Take 1 tablet BID, do not break or chew, for 5 days",
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง, ห้ามหักหรือเคี้ยว, นาน 5 วัน",
    "Take 1 tablet, do not break or chew, BID for 5 days"
  ])("keeps a comma-delimited course outside the unknown warning: %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const due = nextDueDoses(input, { ...timing, limit: 14 });
      expect(due).toEqual(Array.from({ length: 5 }, (_, day) => ["08:00", "20:00"].map(clock =>
        `2027-01-${String(day + 1).padStart(2, "0")}T${clock}:00+00:00`)).flat());
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 10, unit: "tab" });
      const warning = members[0].syntax?.instructionGraph?.opaqueSpans?.[0]?.text;
      expect(warning).toBe(source.startsWith("รับ") ? "ห้ามหักหรือเคี้ยว" : "do not break or chew");
      expect(course.instruction).toBe(source);
    }
  });

  it.each(["max 4 tablets daily", "for pain"])("retains the selected comma-delimited regimen adjunct: %s", tail => {
    const source = "Take 1 tablet BID, do not break or chew, " + tail, parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
      expect(course.stages.flatMap(stage => stage.administrations)[0].syntax?.instructionGraph?.opaqueSpans?.map(span => span.text))
        .toEqual(["do not break or chew"]);
      if (tail.startsWith("max")) {
        expect(course.stages.flatMap(stage => stage.administrations)[0].limits).toContainEqual(expect.objectContaining({
          scope: "period", amount: expect.objectContaining({ value: 4, unit: "tab" }),
          period: expect.objectContaining({ value: 1, unit: "d" })
        }));
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(4);
      } else {
        const member = course.stages.flatMap(stage => stage.administrations)[0];
        expect(member.asNeeded).toBe(true);
        expect(member.syntax?.prn?.reason?.coding?.code).toBe("22253000");
      }
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" })
        .toLowerCase().split("do not break or chew")).toHaveLength(2);
      expect(course.instruction).toBe(source);
    }
  });

  it.each([
    { source: "Take 1 tablet daily without breaking, crushing, or chewing for 7 days", tail: "breaking, crushing, or chewing", days: 7 },
    { source: "Take 1 tablet daily without breaking, crushing, or chewing with food", tail: "breaking, crushing, or chewing", event: EventTiming.Meal },
    { source: "Take 1 tablet daily without breaking, crushing, or chewing at bedtime", tail: "breaking, crushing, or chewing", event: EventTiming["Before Sleep"] },
    { source: "Take 1 tablet daily without breaking, crushing, or chewing after breakfast", tail: "breaking, crushing, or chewing", event: EventTiming["After Breakfast"] },
    { source: "รับประทาน 1 เม็ด วันละครั้ง โดยไม่หัก, ไม่บด หรือไม่เคี้ยว นาน 7 วัน", tail: "หัก, ไม่บด หรือไม่เคี้ยว", days: 7 },
    { source: "รับประทาน 1 เม็ด วันละครั้ง โดยไม่หัก, ไม่บด หรือไม่เคี้ยว หลังอาหาร", tail: "หัก, ไม่บด หรือไม่เคี้ยว", event: EventTiming["After Meal"] },
    { source: "รับประทาน 1 เม็ด วันละครั้ง โดยไม่หัก, ไม่บด หรือไม่เคี้ยว ก่อนนอน", tail: "หัก, ไม่บด หรือไม่เคี้ยว", event: EventTiming["Before Sleep"] },
    { source: "Take 1 tablet daily without crushing or chewing for 7 days", tail: "crushing or chewing", days: 7, typed: true }
  ])("keeps the complete Without activity separate from its following regimen: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations), graph = members[0].syntax!.instructionGraph!;
      expect(members).toHaveLength(1);
      const activity = graph.actions.flatMap(frame => frame.args).find(arg => arg.relation === AdviceRelation.Without);
      if (!fixture.typed) expect(activity?.text).toBe(fixture.tail);
      expect(graph.actions.filter(frame => ["crush", "chew"].includes(frame.predicate.lemma))
        .every(frame => frame.polarity === AdvicePolarity.Negate)).toBe(true);
      const repeat = projectCanonicalCourse(course).fhir[0].timing?.repeat;
      if (fixture.event) expect(repeat?.when).toContain(fixture.event);
      if (fixture.days) {
        expect(nextDueDoses(input, { ...timing, limit: 20 })).toEqual(Array.from({ length: 7 }, (_, day) =>
          `2027-01-${String(day + 1).padStart(2, "0")}T08:00:00+00:00`));
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 10, durationUnit: "d" }).totalUnits).toBe(7);
      }
      if (!fixture.typed) for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" })
        .split(fixture.tail)).toHaveLength(2);
      expect(course.instruction).toBe(fixture.source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps an independent finite command's own elapsed qualifier", () => {
    const source = "Take 1 tablet daily without crushing and wash hands for 30 seconds", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      const wash = graph.actions.find(frame => frame.predicate.lemma === "wash");
      expect(wash).toBeDefined(); expect(wash?.polarity).not.toBe(AdvicePolarity.Negate);
      expect(wash?.args.some(arg => arg.role === AdviceArgumentRole.Duration && arg.quantity?.value === 30)).toBe(true);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
      expect(course.instruction).toBe(source);
    }
  });

  it("keeps a selected meal object inside the Without activity", () => {
    const source = "Take 1 tablet daily without chewing food", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "chew")?.polarity).toBe(AdvicePolarity.Negate);
      expect(projectCanonicalCourse(course).fhir[0].timing?.repeat?.when).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
    }
  });

  it("does not promote an OR daughter out of an unknown prohibition", () => {
    const source = "Take 1 tablet daily; do not break or drink water", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.opaqueSpans?.map(span => span.text)).toEqual(["do not break or drink water"]);
      expect(graph.actions.some(frame => frame.predicate.lemma === "drink")).toBe(false);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
    }
  });

  it.each([
    ["รับประทาน 1 เม็ด วันละครั้ง โดยไม่หัก บด หรือเคี้ยว", "หัก บด หรือเคี้ยว"],
    ["รับประทาน 1 เม็ด วันละครั้ง โดยไม่หัก, บด หรือเคี้ยว", "หัก, บด หรือเคี้ยว"]
  ])("retains the registered final coordinator over the complete adjacent activity list: %s", (source, tail) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.flatMap(frame => frame.args).find(arg => arg.relation === AdviceRelation.Without)?.text).toBe(tail);
      expect(graph.actions.filter(frame => ["crush", "chew"].includes(frame.predicate.lemma))
        .every(frame => frame.polarity === AdvicePolarity.Negate)).toBe(true);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
      expect(course.instruction).toBe(source);
    }
  });
});


describe("qualified avoidance nominals retain their temporal complements", () => {
  const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    ["avoid eye contact for 2 hours", "eye contact"],
    ["avoid eye contact after application", "eye contact"],
    ["avoid skin contact during treatment", "skin contact"],
    ["avoid skin contact until dry", "skin contact"],
    ["avoid eye contact before bedtime", "eye contact"],
    ["avoid eye contact while using this cream", "eye contact"]
  ])("retains the whole qualified nominal without inventing Call: %s", (warning, nominal) => {
    const source = "Apply 1 g cream BID; " + warning, parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    expect(parseInstructionActionProgram(source).frames.some(frame => frame.predicate.lemma === "call")).toBe(false);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1); expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.actions.some(frame => frame.predicate.lemma === "call")).toBe(false);
      const retained = [...(graph.opaqueSpans?.map(span => span.text) ?? []), ...graph.actions.map(frame => frame.sourceText ?? "")];
      expect(retained.some(text => text.toLowerCase() === warning)).toBe(true);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain(warning);
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" })
        .toLowerCase().split(nominal)).toHaveLength(2);
      const repeat = projectCanonicalCourse(course).fhir[0].timing?.repeat;
      expect(repeat?.when).toBeUndefined(); expect(repeat?.boundsDuration).toBeUndefined();
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "g" });
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { warning: "avoid skin contact and contact your doctor", action: "call", negative: false },
    { warning: "avoid eye contact and wash hands", action: "wash", negative: false },
    { warning: "contact your doctor", action: "call", negative: false },
    { warning: "do not contact your doctor", action: "call", negative: true }
  ])("preserves an independently selected command and its own recipient: $warning", fixture => {
    const source = "Apply 1 g cream BID; " + fixture.warning, parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      const actions = graph.actions.filter(frame => frame.predicate.lemma === fixture.action);
      expect(actions).toHaveLength(1);
      expect(actions[0].polarity === AdvicePolarity.Negate).toBe(fixture.negative);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(4);
      expect(course.instruction).toBe(source);
    }
  });
});


describe("selected relation ownership before coordinated warning actions", () => {
  it.each([true, false])("retains a complete governed nominal without certifying an ungoverned tail (%s)", governed => {
    const source = "Take 1 tablet daily; do not take " +
      (governed ? "with " : "") + "unlisted adjunct or eat for 30 minutes";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input);
      const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(administrations).toHaveLength(1);
      expect(administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const graph = administrations[0].syntax?.instructionGraph;
      const warnings = graph?.actions.filter(action => action.polarity === AdvicePolarity.Negate) ?? [];
      if (governed) {
        expect(warnings).toHaveLength(2);
        expect(warnings[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Object, text: "unlisted adjunct", relation: AdviceRelation.With
        }));
        expect(warnings[1].args.some(argument => argument.text === "unlisted adjunct")).toBe(false);
        for (const action of warnings) expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, relation: AdviceRelation.For,
          quantity: { value: 30, unit: "min" }
        }));
      } else {
        expect(warnings).toHaveLength(0);
        expect(graph?.opaqueSpans).toContainEqual(expect.objectContaining({
          text: "do not take unlisted adjunct or eat for 30 minutes"
        }));
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("unlisted adjunct");
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([
    "ห้ามรับประทานร่วมกับสารเสริมคลินิกหรือรับประทานอาหารเป็นเวลา 30 นาที",
    "ห้ามรับประทานร่วมกับ สารเสริมคลินิก หรือ รับประทานอาหาร เป็นเวลา 30 นาที",
    "ห้ามรับประทานกับ สารเสริมคลินิก หรือ รับประทานอาหาร เป็นเวลา 30 นาที"
  ])("retains both prohibitions and their shared duration after a Thai accompaniment: %s", warning => {
    const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    const source = "รับประทาน 1 เม็ด วันละครั้ง " + warning;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const saved = fresh(input);
      const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(administrations).toHaveLength(1);
      expect(administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(administrations[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const graph = administrations[0].syntax?.instructionGraph;
      const warnings = graph?.actions.filter(action => action.polarity === AdvicePolarity.Negate) ?? [];
      expect(warnings.map(action => action.predicate.lemma)).toEqual(["take", "eat-food"]);
      expect(warnings[0].args).toContainEqual(expect.objectContaining({
        text: "สารเสริมคลินิก", role: AdviceArgumentRole.Object, relation: AdviceRelation.With
      }));
      expect(warnings[1].args.some(argument => argument.text === "สารเสริมคลินิก")).toBe(false);
      for (const action of warnings) {
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, relation: AdviceRelation.For, quantity: { value: 30, unit: "min" }
        }));
      }
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview).toContain("สารเสริมคลินิก");
        expect(preview.match(locale === "en" ? /do not /gi : /ห้าม/gu)).toHaveLength(2);
      }
      expect(input).toEqual(saved);
    }
  });
});


describe("selected primary nominal and opaque instruction authority", () => {
  it.each(["applicator", "inhaler", "syringe"])("retains the selected %s object through native and current FHIR", nominal => {
    const source = "Use the " + nominal;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input);
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
      const action = graph?.actions.find(frame => frame.predicate.lemma === "use");
      expect(action?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Object, conceptId: nominal,
        codings: expect.arrayContaining([expect.objectContaining({ system: "http://snomed.info/sct" })])
      }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain(nominal);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([
    { source: "Mix 1 tablet at 08:00", definesDose: false },
    { source: "Dissolve 1 tablet at 08:00", definesDose: true }
  ])("keeps preparation Time local unless the action owns the medication dose: $source", fixture => {
    const parsed = parsePublicSig(fixture.source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input);
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      if (fixture.definesDose) {
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
      } else {
        expect(row.doseAndRate).toBeUndefined();
        expect(row.timing?.repeat?.timeOfDay).toBeUndefined();
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .not.toContain("Use the medication");
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("keeps an ordinary represented medication amount at its canonical owner", () => {
    const parsed = parsePublicSig("Take 1 tablet daily");
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions ?? []).toHaveLength(0);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
  });

  it.each(["after a clinic procedure", "before an unlisted activity", "with a clinic adjunct"])(
    "keeps an authored opaque graph fragment from becoming a new Use command: %s", tail => {
      const source = "Apply " + tail;
      const graph: CanonicalInstructionGraph = {
        sourceText: source, sourceLocale: "en", actions: [],
        primaryAdministrationSpan: { start: 0, end: 5 },
        opaqueSpans: [{ start: 6, end: source.length, text: tail }]
      };
      const row: FhirDosage = {
        method: { coding: [{ system: "http://snomed.info/sct", code: "738991002", display: "Apply" }] },
        additionalInstruction: [{ text: tail }],
        extension: [buildInstructionGraphExtension(graph)!]
      };
      for (const input of [[row], toDosageDetails([row]), importCanonicalCourse([row])]) {
        const saved = JSON.stringify(input);
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        expect(text).toContain(tail);
        expect(text).not.toContain("use " + tail);
        expect(JSON.stringify(input)).toBe(saved);
      }
      const legacy: FhirDosage = { method: row.method, patientInstruction: tail };
      expect(formatSig([legacy], "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("use " + tail);
    }
  );
});


describe("registered product methods retain one selected occurrence", () => {
  it.each([
    ["Use shampoo daily", "Use shampoo topically once daily.", "สระวันละครั้ง."],
    ["Use shampoo daily then rinse", "Use shampoo topically once daily; then rinse.", "สระวันละครั้ง จากนั้นล้าง."],
    ["Use shampoo daily then use applicator", "Use shampoo topically once daily; then use applicator.", "สระวันละครั้ง จากนั้นใช้อุปกรณ์ทายา."],
    ["Use shampoo daily; do not rinse", "Use shampoo topically once daily. Do not rinse.", "สระวันละครั้ง. ห้ามล้าง."],
    ["Apply sunscreen daily", "Apply sunscreen topically once daily.", "ทากันแดดวันละครั้ง."],
    ["Reapply sunscreen every 2 hours", "Reapply sunscreen topically every 2 hours.", "ทากันแดดซ้ำทุก 2 ชั่วโมง."]
  ])("keeps the complete method and separate later actions: %s", (source, en, th) => {
    const parsed = parsePublicSig(source);
    expect(parsed.longText).toBe(en);
    const native = parsed.meta.canonical.course!;
    expect(formatSig(native, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
    for (const wire of [JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(wire, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(wire, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
      const row = projectCanonicalCourse(importCanonicalCourse(wire)).fhir[0];
      expect(row.method?.text).toBe(source.startsWith("Use shampoo") ? "Use shampoo" :
        source.startsWith("Reapply") ? "Reapply sunscreen" : "Apply sunscreen");
      expect(row.route?.coding?.[0]?.code).toBe("6064005");
    }
    const graph = parsed.meta.canonical.clauses[0].instructionGraph;
    if (source.includes("then rinse")) expect(graph?.actions).toContainEqual(expect.objectContaining({
      predicate: expect.objectContaining({ lemma: "rinse" })
    }));
    if (source.includes("do not rinse")) expect(graph?.actions).toContainEqual(expect.objectContaining({
      polarity: AdvicePolarity.Negate, predicate: expect.objectContaining({ lemma: "rinse" })
    }));
    if (source.includes("applicator")) expect(graph?.actions.some(action => action.args.some(argument =>
      argument.conceptId === "applicator"))).toBe(true);
  });
});


describe("registered compound method polarity", () => {
  it.each(["Do not use shampoo", "Never use shampoo"])("keeps the whole selected %s under its prohibition", source => {
    const parsed = parsePublicSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.method).toBeUndefined();
    expect(clause.route).toBeUndefined();
    expect(clause.dose).toBeUndefined();
    expect(clause.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "shampoo" }, polarity: AdvicePolarity.Negate,
      sourceText: source, span: { start: 0, end: source.length }
    }]);
    expect(clause.instructionGraph?.actions).toHaveLength(1);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.method).toBeUndefined();
      expect(row.route).toBeUndefined();
      expect(row.doseAndRate).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/^(?:Do not|Never) (?:use )?shampoo\.$/u);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/^ห้าม(?:ใช้)?สระ(?:ผม)?\.$/u);
    }
  });

  it("keeps the independent affirmative rinse after a prohibited compound method", () => {
    const parsed = parsePublicSig("Do not use shampoo; rinse with water");
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions).toHaveLength(2);
    expect(graph.actions[0]).toMatchObject({ predicate: { lemma: "shampoo" }, polarity: AdvicePolarity.Negate });
    expect(graph.actions[1]).toMatchObject({ predicate: { lemma: "rinse" },
      args: [expect.objectContaining({ conceptId: "water", relation: AdviceRelation.With })] });
    expect(graph.actions[1].polarity).not.toBe(AdvicePolarity.Negate);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/Do not (?:use )?shampoo/u);
      expect(text).toMatch(/rinse with water/iu);
      expect(text).not.toContain("Do not rinse");
      expect(text.toLowerCase().match(/shampoo/gu)).toHaveLength(1);
    }
  });

  it("keeps a separate soap prohibition and affirmative shampoo method", () => {
    const parsed = parsePublicSig("Do not use soap; shampoo daily");
    expect(parsed.meta.canonical.clauses[0].method?.text).toBe("Shampoo");
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions).toMatchObject([{ predicate: { lemma: "use" }, polarity: AdvicePolarity.Negate,
      args: [expect.objectContaining({ text: "soap" })] }]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not use soap. Shampoo once daily.");
    }
  });

  it("keeps a prohibited coded device as the Use argument", () => {
    const parsed = parsePublicSig("Do not use the applicator");
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions).toMatchObject([{ predicate: { lemma: "use" }, polarity: AdvicePolarity.Negate,
      args: [expect.objectContaining({ conceptId: "applicator" })] }]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not use the applicator.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามใช้อุปกรณ์ทายา.");
    }
  });
});

describe("selected preparation destinations bound complete quantity daughters", () => {
  it.each([
    { head: "1 to 2 mL", quantity: { range: { low: 1, high: 2 }, unit: "mL" } },
    { head: "1 mL - 2 mL", quantity: { range: { low: 1, high: 2 }, unit: "mL" } },
    { head: "between 1 mL and 2 mL", quantity: { range: { low: 1, high: 2 }, unit: "mL" } },
    { head: "1 1/2 mL", quantity: { value: 1.5, unit: "mL" } },
    { head: "1 mg", quantity: { value: 1, unit: "mg" } }
  ])("retains the selected $head beside its independent target volume", ({ head, quantity }) => {
    const source = "Dilute " + head + " to 10 mL";
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    const amount = actions[0].args.find(argument => argument.role === AdviceArgumentRole.Amount)!;
    const destination = actions[0].args.find(argument => argument.role === AdviceArgumentRole.Destination)!;
    expect(amount.quantity).toMatchObject(quantity);
    expect(amount.text).toBe(head);
    expect(destination).toMatchObject({ relation: AdviceRelation.To, quantity: { value: 10, unit: "mL" } });
    expect(source.slice(amount.span!.start, amount.span!.end)).toBe(head);
    expect(source.slice(destination.span!.start, destination.span!.end)).toBe("10 mL");
    expect(realizeInstructionGraph({ sourceText: source, actions }, "en", { preferSourceText: false })).toContain("to 10 mL");
  });

  it("keeps TO as a range connector under an ordinary medication amount", () => {
    const source = "Take 1 mg to 2 mg daily";
    const frame = parseInstructionActions(source)[0];
    expect(frame.args.find(argument => argument.role === AdviceArgumentRole.Amount)?.quantity)
      .toMatchObject({ range: { low: 1, high: 2 }, unit: "mg" });
    expect(frame.args.some(argument => argument.role === AdviceArgumentRole.Destination)).toBe(false);
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseRange).toMatchObject({
        low: { value: 1, unit: "mg" }, high: { value: 2, unit: "mg" }
      });
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(course.instruction).toBe(source);
    }
  });
});


describe("selected whole-dose warnings and clinician objects", () => {
  const dueOptions = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  const due = ["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"];
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    ["Take 1 tablet daily; do not swallow the whole tablet, and call your pharmacist.", "call", "affirm", 1],
    ["Take 1 capsule daily; do not swallow the whole capsule, and consult your doctor.", "consult", "affirm", 1],
    ["Take half a tablet daily; do not swallow one whole tablet, and call your pharmacist.", "call", "affirm", 0.5],
    ["Take 1 tablet daily; do not swallow the whole tablet, and do not call your pharmacist.", "call", "negate", 1],
    ["Take 1 tablet daily; do not swallow the whole tablet or call your pharmacist.", "call", "negate", 1],
    ["Take 1 tablet daily; do not swallow the whole tablet or chew it.", "chew", "negate", 1]
  ] as const)("keeps whole-dose warning force separate from the selected follow-up: %s", (source, followUp, polarity, amount) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const administrations = course.stages.flatMap(stage => stage.administrations);
      expect(administrations).toHaveLength(1);
      expect(administrations[0].amounts?.[0]?.quantity?.value).toBe(amount);
      const actions = administrations[0].syntax?.instructionGraph?.actions ?? [];
      expect(actions.map(action => [action.predicate.lemma, action.polarity ?? "affirm"]))
        .toEqual([["swallow", "negate"], [followUp, polarity]]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "manner", conceptId: "whole" }));
      expect(nextDueDoses(input, dueOptions)).toEqual(due);
      expect(calculateTotalUnits({ ...dueOptions, dosage: input, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(amount * 2);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain(source.includes("capsule") ? "ห้ามกลืนยาแคปซูลทั้งแคปซูล" : "ทั้งเม็ด");
      if (polarity === "affirm" && followUp === "call") {
        expect(english).toMatch(/(?:, and|;) call your pharmacist/u);
        expect(english).not.toMatch(/then call|do not call/iu);
      }
      if (followUp === "consult") {
        expect(english).toContain("consult your doctor");
        expect(english).not.toContain("doctor your doctor");
      }
    }
  });
  it.each([
    ["Consult your doctor.", "Consult your doctor.", "ปรึกษาแพทย์ของคุณ."],
    ["ปรึกษาแพทย์ของคุณ", "Consult your doctor.", "ปรึกษาแพทย์ของคุณ."],
    ["Consult the physician.", "Consult the physician.", "ปรึกษาแพทย์."],
    ["Consult a physician.", "Consult a physician.", "ปรึกษาแพทย์."],
    ["Do not consult your doctor.", "Do not consult your doctor.", "ห้ามปรึกษาแพทย์ของคุณ."],
    ["Consult your doctor before use.", "Consult your doctor before use.", "ปรึกษาแพทย์ของคุณก่อนใช้."],
    ["Take 1 tablet daily. Consult your doctor if nausea persists.", "Take 1 tablet orally once daily. Consult your doctor if nausea persists.", "รับประทานครั้งละ 1 เม็ด วันละครั้ง. ปรึกษาแพทย์ของคุณถ้ายังคลื่นไส้."],
    ["Take 1 tablet daily. If nausea persists, consult your doctor.", "Take 1 tablet orally once daily. If nausea persists, consult your doctor.", "รับประทานครั้งละ 1 เม็ด วันละครั้ง. ถ้ายังคลื่นไส้ให้ปรึกษาแพทย์ของคุณ."]
  ])("retains one selected clinician noun and its authored determiner: %s", (source, english, thai) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(english);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(thai);
      const administration = course.stages[0].administrations[0];
      const graph = administration.syntax?.instructionGraph;
      const object = graph?.actions[0].args.find(arg => arg.role === "object");
      expect(object?.coding?.code).toBe("158965000");
      expect(object?.span).toBeDefined();
      expect(object?.text).toBe(source.slice(object!.span!.start, object!.span!.end));
      if (source.startsWith("Take")) {
        expect(administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(administration.asNeeded).toBeUndefined();
        expect(graph?.relations?.[0]).toMatchObject({ toActionIndex: 0, text: expect.stringMatching(/nausea persists/iu) });
        expect(nextDueDoses(input, dueOptions)).toEqual(due);
      }
    }
  });
  it("retains an unknown professional title without a clinician code", () => {
    const source = "Consult your local specialist.";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.actions[0].args[0].coding).toBeUndefined();
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(source);
    }
  });
});


describe("measured Crush remains an instruction amount", () => {
  it.each([
    ["Crush 2 tablets", false],
    ["Take 1 tablet daily; do not crush 2 tablets or chew 2 tablets", true]
  ] as const)("retains the local quantity without changing the standing dose: %s", (source, standing) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(members).toHaveLength(1);
      if (standing) expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      else expect(members[0].amounts?.length ?? 0).toBe(0);
      const actions = members[0].syntax?.instructionGraph?.actions ?? [];
      const crush = actions.find(action => action.predicate.lemma === "crush");
      expect(crush?.polarity ?? "affirm").toBe(standing ? "negate" : "affirm");
      expect(crush?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount,
        quantity: { value: 2, unit: "tab" } }));
      if (standing) expect(actions.find(action => action.predicate.lemma === "chew")?.polarity).toBe("negate");
      else expect(nextDueDoses(input, { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 })).toEqual([]);
    }
  });
});


describe("original bilingual counseling action ownership", () => {
  it.each([
  {
    "name": "iron",
    "source": "Take 1 tablet orally once daily before breakfast. หากคลื่นไส้หรือระคายเคืองกระเพาะอาหารให้รับประทานพร้อมอาหาร เว้นห่างจากนม ชา กาแฟ และยาแคลเซียมอย่างน้อย 2 ชั่วโมง อาจทำให้อุจจาระดำหรือท้องผูก."
  },
  {
    "name": "GU",
    "source": "Take 1 capsule twice daily for 5 days. หากมีไข้ ปวดเอว ปัสสาวะแสบขัดมากขึ้น หรือมีเลือดปนในปัสสาวะให้กลับมาพบแพทย์."
  },
  {
    "name": "vaginal candidiasis",
    "source": "Insert 1 pessary vaginally at bedtime for 6 days. ห้ามรับประทานยา งดมีเพศสัมพันธ์และห้ามใช้ผ้าอนามัยแบบสอดระหว่างใช้ยา หากยังมีตกขาวหรือคันช่องคลอดหลังใช้ยาครบให้กลับมาพบแพทย์."
  },
  {
    "name": "pregnancy",
    "source": "Take 1 tablet orally once daily at bedtime. หากตั้งครรภ์หรือสงสัยว่าตั้งครรภ์ ให้ปรึกษาแพทย์ก่อนใช้ยา."
  },
  {
    "name": "postpartum",
    "source": "Apply a thin layer to the perineal wound twice daily. ล้างบริเวณแผลฝีเย็บด้วยน้ำสะอาด ซับให้แห้งก่อนทายา หากแผลบวมแดงหรือมีหนองให้พบแพทย์."
  }
])("selects the authored actions and local arguments for $name", ({ name, source }) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0], actions = parseInstructionActions(source).slice(1);
    expect(member.asNeeded).not.toBe(true);
    expect(member.predicate).toBeUndefined();
    expect(parsed.meta.canonical.course!.instruction).toBe(source);
    for (const action of actions)
      expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
    if (name === "iron") {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["ACM"] });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(actions.map(action => action.predicate.lemma)).toEqual(["take", "separate-administration-from", "cause"]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time,
        normalized: "C", relation: AdviceRelation.With }));
      expect(actions[1].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
        .toMatchObject({ value: 2, unit: "h", comparator: ">=" });
      expect(actions[1].args.find(arg => arg.role === AdviceArgumentRole.Substance)?.components
        ?.filter(part => part.role === "head").map(part => part.coding?.code))
        .toEqual(["70813002", "16313001", "29263009", "438581000124107"]);
      expect(actions[2].modality).toBe(AdviceModality.May);
      expect(actions[2].args[0].components?.filter(part => part.role === "head").map(part => part.coding?.code))
        .toEqual(["267055007", "14760008"]);
      expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Separate from milk, tea, coffee and calcium supplements by at least 2 hours");
    } else if (name === "GU") {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "cap" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, courseLength: { value: 5, unit: "d" } });
      expect(actions.map(action => action.predicate.lemma)).toEqual(["return-for-medical-review"]);
    } else if (name === "vaginal candidiasis") {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "pessary" });
      expect(member.schedule?.recurrence).toMatchObject({ anchors: ["HS"], courseLength: { value: 6, unit: "d" } });
      expect(member.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(actions.map(action => action.predicate.lemma)).toEqual(["take", "avoid", "use", "return-for-medical-review"]);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[2].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[2].args).toContainEqual(expect.objectContaining({ conceptId: "tampon", coding: expect.objectContaining({ code: "79287008" }) }));
      expect(actions[2].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Activity, conceptId: "use", relation: AdviceRelation.During }));
    } else if (name === "pregnancy") {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["HS"] });
      expect(actions.map(action => action.predicate.lemma)).toEqual(["consult"]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Activity, conceptId: "use", relation: AdviceRelation.Before }));
    } else {
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2 });
      expect(actions.map(action => action.predicate.lemma)).toEqual(["wash", "dry", "consult"]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({ conceptId: "perineal-wound-site" }));
      expect(actions[0].args).toContainEqual(expect.objectContaining({ conceptId: "clean_water", relation: AdviceRelation.With }));
      expect(actions[1].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Activity, conceptId: "application", relation: AdviceRelation.Before }));
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains the authored separation governor and minimum on the existing English counterpart", () => {
    const source = "Take 1 tablet daily. Separate from milk, tea, coffee and calcium supplements by at least 2 hours.";
    const parsed = parsePublicSig(source), action = parsed.meta.canonical.clauses[0].instructionGraph?.actions[0];
    expect(action?.predicate.lemma).toBe("separate-administration-from");
    const duration = action?.args.find(arg => arg.role === AdviceArgumentRole.Duration);
    expect(duration).toMatchObject({ text: "by at least 2 hours", quantity: { value: 2, unit: "h", comparator: ">=" } });
    expect(source.slice(duration!.span!.start, duration!.span!.end)).toBe(duration!.text);
    expect(action?.args.find(arg => arg.role === AdviceArgumentRole.Substance)?.components
      ?.filter(part => part.role === "head").map(part => part.coding?.code))
      .toEqual(["70813002", "16313001", "29263009", "438581000124107"]);
  });

  it("retains a partly unknown possible-effect list without inventing its clinical members", () => {
    const source = "May cause nausea or an unfamiliar sensation.";
    const graph = parsePublicSig(source).meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions[0].modality).toBe(AdviceModality.May);
    expect(graph.actions[0].args[0].text).toContain("unfamiliar sensation");
    expect(graph.actions[0].args[0].components).toBeUndefined();
    expect(graph.sourceText).toBe(source);
  });
});

describe("original bilingual counseling integrated condition ownership", () => {
  it.each([
  {
    "name": "iron",
    "source": "Take 1 tablet orally once daily before breakfast. หากคลื่นไส้หรือระคายเคืองกระเพาะอาหารให้รับประทานพร้อมอาหาร เว้นห่างจากนม ชา กาแฟ และยาแคลเซียมอย่างน้อย 2 ชั่วโมง อาจทำให้อุจจาระดำหรือท้องผูก."
  },
  {
    "name": "GU",
    "source": "Take 1 capsule twice daily for 5 days. หากมีไข้ ปวดเอว ปัสสาวะแสบขัดมากขึ้น หรือมีเลือดปนในปัสสาวะให้กลับมาพบแพทย์."
  },
  {
    "name": "vaginal candidiasis",
    "source": "Insert 1 pessary vaginally at bedtime for 6 days. ห้ามรับประทานยา งดมีเพศสัมพันธ์และห้ามใช้ผ้าอนามัยแบบสอดระหว่างใช้ยา หากยังมีตกขาวหรือคันช่องคลอดหลังใช้ยาครบให้กลับมาพบแพทย์."
  },
  {
    "name": "pregnancy",
    "source": "Take 1 tablet orally once daily at bedtime. หากตั้งครรภ์หรือสงสัยว่าตั้งครรภ์ ให้ปรึกษาแพทย์ก่อนใช้ยา."
  },
  {
    "name": "postpartum",
    "source": "Apply a thin layer to the perineal wound twice daily. ล้างบริเวณแผลฝีเย็บด้วยน้ำสะอาด ซับให้แห้งก่อนทายา หากแผลบวมแดงหรือมีหนองให้พบแพทย์."
  }
])("keeps the authored actions and local arguments for $name", ({ name, source }) => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const variants = [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))];
    for (const input of variants) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax?.instructionGraph;
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(graph?.sourceText).toBe(source);
      const courseLength = member.schedule?.recurrence?.courseLength;
      if (courseLength) expect(courseLength.code ?? courseLength.unit).toBe("d");
      const actions = graph!.actions, conditionTargets = (graph!.relations ?? [])
        .filter(relation => relation.kind === AdviceRelation.If).map(relation => relation.toActionIndex);
      const relation = graph!.relations.find(value => value.kind === AdviceRelation.If)!;
      const expectedPredicates: Record<string, unknown[]> = {
        iron: [{ coding: { code: "422587007" } }, { conceptId: "stomach-irritation" }],
        GU: [{ normalized: "Fever" }, { normalized: "Low back pain" },
          { normalized: "Dysuria", aspect: "worsens" }, { coding: { code: "34436003" } }],
        "vaginal candidiasis": [{ normalized: "Vaginal discharge", aspect: "persists" },
          { normalized: "Vaginal itching" }],
        pregnancy: [{ conceptId: "pregnancy-present" }, { conceptId: "possible-pregnancy" }],
        postpartum: [{ conceptId: "wound-redness-swelling" }, { conceptId: "pus-present" }]
      };
      expect(relation.condition).toMatchObject({ operator: "any", operands: expectedPredicates[name] });
      const operands = relation.condition && "operator" in relation.condition ? relation.condition.operands : [];
      expect(operands).toHaveLength(expectedPredicates[name].length);
      for (const operand of operands) if (!("operator" in operand)) {
        expect(source.slice(operand.span!.start, operand.span!.end)).toBe(operand.text);
        expect(operand.quantity).toBeUndefined();
      }
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).not.toMatch(/[\u0E00-\u0E7F]/u);
      if (name === "vaginal candidiasis") {
        expect(relation.conditionTiming).toMatchObject({
          role: AdviceArgumentRole.Activity, conceptId: "drug-course-completed", relation: AdviceRelation.After
        });
        expect(source.slice(relation.conditionTiming!.span!.start, relation.conditionTiming!.span!.end))
          .toBe(relation.conditionTiming!.text);
        expect(english).toContain("if vaginal discharge persists or you have vaginal itching after completing the course of medication, return to see a doctor");
        expect(english).not.toContain("you have vaginal discharge persists");
        expect(english).not.toContain("vaginal itching persists");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("หากยังมีตกขาวหรือคันช่องคลอดหลังใช้ยาครบให้กลับมาพบแพทย์");
        expect(english).toMatch(/do not use tampon during use/iu);
      } else expect(relation.conditionTiming).toBeUndefined();
      if (name === "iron") {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["ACM"] });
        expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        expect(actions.map(action => action.predicate.lemma)).toEqual(["take", "separate-administration-from", "cause"]);
        expect(conditionTargets).toEqual([0]);
        expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time,
          normalized: "C", relation: AdviceRelation.With }));
        expect(actions[1].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
          .toMatchObject({ value: 2, unit: "h", comparator: ">=" });
        expect(actions[1].args.find(arg => arg.role === AdviceArgumentRole.Substance)?.components
          ?.filter(part => part.role === "head").map(part => part.coding?.code))
          .toEqual(["70813002", "16313001", "29263009", "438581000124107"]);
        expect(actions[2].modality).toBe(AdviceModality.May);
        expect(actions[2].args[0].components?.filter(part => part.role === "head").map(part => part.coding?.code))
          .toEqual(["267055007", "14760008"]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("Separate from milk, tea, coffee and calcium supplements by at least 2 hours");
      } else if (name === "GU") {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "cap" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, courseLength: { value: 5 } });
        expect(actions.map(action => action.predicate.lemma)).toEqual(["return-for-medical-review"]);
        expect(conditionTargets).toEqual([0]);
      } else if (name === "vaginal candidiasis") {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "pessary" });
        expect(member.schedule?.recurrence).toMatchObject({ anchors: ["HS"], courseLength: { value: 6 } });
        expect(member.schedule?.recurrence?.activityTiming).toBeUndefined();
        expect(actions.map(action => action.predicate.lemma)).toEqual(["take", "avoid", "use", "return-for-medical-review"]);
        expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
        expect(actions[2].polarity).toBe(AdvicePolarity.Negate);
        expect(actions[2].args).toContainEqual(expect.objectContaining({ conceptId: "tampon", coding: expect.objectContaining({ code: "79287008" }) }));
        expect(actions[2].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Activity, conceptId: "use", relation: AdviceRelation.During }));
        expect(conditionTargets).toEqual([3]);
      } else if (name === "pregnancy") {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["HS"] });
        expect(actions.map(action => action.predicate.lemma)).toEqual(["consult"]);
        expect(conditionTargets).toEqual([0]);
        expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Activity, conceptId: "use", relation: AdviceRelation.Before }));
      } else {
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2 });
        expect(actions.map(action => action.predicate.lemma)).toEqual(["wash", "dry", "consult"]);
        expect(actions[0].args).toContainEqual(expect.objectContaining({ conceptId: "perineal-wound-site" }));
        expect(actions[0].args).toContainEqual(expect.objectContaining({ conceptId: "clean_water", relation: AdviceRelation.With }));
        expect(actions[1].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Activity, conceptId: "application", relation: AdviceRelation.Before }));
        expect(conditionTargets).toEqual([2]);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["กินเม็ดถัดไปตามเวลาปกติ", "next-medication-tablet", "usual-regimen-time"],
    ["กินเม็ดที่ลืมล่าสุดทันที", "latest-missed-tablet", "immediacy"]
  ])("retains the registered reference and its local Time daughter: %s", (source, reference, time) => {
    const actions = parseInstructionActions(source);
    expect(actions).toHaveLength(1);
    expect(actions[0].predicate.lemma).toBe("take");
    expect(actions[0].args).toMatchObject([
      { role: AdviceArgumentRole.Object, conceptId: reference },
      { role: AdviceArgumentRole.Time, conceptId: time }
    ]);
    const timing = actions[0].args[1];
    expect(source.slice(timing.span!.start, timing.span!.end)).toBe(timing.text);
  });

});

describe("032 governed product activity", () => {
  it.each([
    {
      source: "Wait 5 minutes before using the nasal spray", activity: "using the nasal spray",
      relation: AdviceRelation.Before, elapsed: { value: 5, unit: "min" }, locale: "en"
    },
    {
      source: "Wait between 5 and 10 minutes before using the nasal spray", activity: "using the nasal spray",
      relation: AdviceRelation.Before, elapsed: { range: { low: 5, high: 10 }, unit: "min" }, locale: "en"
    },
    {
      source: "Wait 5 minutes after using the nasal spray", activity: "using the nasal spray",
      relation: AdviceRelation.After, elapsed: { value: 5, unit: "min" }, locale: "en"
    },
    {
      source: "Wait 5 minutes before using the rescue spray", activity: "using the rescue spray",
      relation: AdviceRelation.Before, elapsed: { value: 5, unit: "min" }, locale: "en",
      options: { instructionConceptMap: { "rescue spray": { role: AdviceArgumentRole.Object, display: "rescue spray" } } }
    },
    {
      source: "รอ 5 นาที ก่อนใช้ยาพ่นจมูก", activity: "ใช้ยาพ่นจมูก",
      relation: AdviceRelation.Before, elapsed: { value: 5, unit: "min" }, locale: "th"
    }
  ])("retains the complete governed activity in $source", ({ source, activity, relation, elapsed, locale, options }) => {
    const parsed = parsePublicSig(source, { ...options, locale });
    const activityStart = source.indexOf(activity);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.route).toBeUndefined();
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "wait" },
        sourceText: source,
        args: [
          { role: AdviceArgumentRole.Duration, quantity: elapsed },
          { role: AdviceArgumentRole.Activity, text: activity, relation,
            span: { start: activityStart, end: activityStart + activity.length } }
        ]
      }]);
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(activity);
    }
  });

  it("preserves the separate quantified spray administration after a governed product", () => {
    const source = "Wait 5 minutes before using the nasal spray, then spray 2 sprays in each nostril daily";
    const parsed = parsePublicSig(source);
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "spray" });
      expect(member.route?.coding?.[0].code).toBe("46713006");
      expect(member.targetCount).toBe(2);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "wait" },
        args: [
          { role: AdviceArgumentRole.Duration, quantity: { value: 5, unit: "min" } },
          { role: AdviceArgumentRole.Activity, text: "using the nasal spray", relation: AdviceRelation.Before }
        ]
      }]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("before using the nasal spray; then spray 2 sprays once daily into each nostril");
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 8, unit: "spray", quantityKind: "scheduled" });
    }
  });

});


describe("preparation ownership across sentence boundaries", () => {
  it.each([
    { preparation: "after cleaning", relation: AdviceRelation.After, activity: "cleaning" },
    { preparation: "after cleaning the wound", relation: AdviceRelation.After, activity: "cleaning the wound" },
    { preparation: "before cleaning", relation: AdviceRelation.Before, activity: "cleaning" }
  ])("keeps $preparation on the application before independent consultation", fixture => {
    const source = "Apply a thin layer to the perineal wound twice daily " + fixture.preparation +
      ". If the wound becomes red or swollen, consult a doctor.";
    const parsed = parsePublicSig(source);
    const original = JSON.stringify(parsed);
    const normalizedTexts = new Map<string, string>();
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.target?.text).toBe("perineal wound");
      expect(member.amounts?.length ?? 0).toBe(0);
      const graph = member.syntax?.instructionGraph;
      const application = graph?.actions.find(action => action.predicate.lemma === "apply");
      expect(application?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Activity, relation: fixture.relation, text: fixture.activity
      }));
      const consultIndex = graph?.actions.findIndex(action => action.predicate.lemma === "consult") ?? -1;
      expect(consultIndex).toBeGreaterThanOrEqual(0);
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.If, toActionIndex: consultIndex
      }));
      expect(graph?.relations?.some(relation =>
        relation.kind === fixture.relation && relation.toActionIndex === consultIndex)).toBe(false);
      expect(application?.args.some(argument => argument.text.includes("consult"))).toBe(false);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const activity = locale === "en" || fixture.activity !== "cleaning" ? fixture.activity : "การทำความสะอาด";
        const site = locale === "en" ? "perineal wound" : "แผลฝีเย็บ";
        const frequency = locale === "en" ? "twice daily" : "วันละ 2 ครั้ง";
        // Placement is a separate oracle from occurrence counts: the cadence
        // and target belong to Apply, before the preparation's own wording.
        expect(text.toLowerCase().indexOf(activity)).toBeGreaterThan(text.indexOf(frequency));
        expect(text.toLowerCase().indexOf(activity)).toBeGreaterThan(text.indexOf(site));
        expect(text.toLowerCase()).toContain(activity);
        expect(text.split(site)).toHaveLength(2);
        expect(text.toLowerCase().split(activity)).toHaveLength(2);
        if (locale === "en") {
          expect(text.match(/twice daily/gu)).toHaveLength(1);
          expect(text.match(/thinly|thin layer/gu)).toHaveLength(1);
          expect(text).toMatch(/^Apply\b/u);
        } else {
          expect(text.match(/วันละ 2 ครั้ง/gu)).toHaveLength(1);
          expect(text).toMatch(/^ทา/u);
        }
        const previous = normalizedTexts.get(locale);
        if (previous !== undefined) expect(text).toBe(previous);
        else normalizedTexts.set(locale, text);
        expect(text).toMatch(locale === "en" ? /consult a doctor/iu : /ปรึกษาแพทย์/u);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps a new-sentence preparation before its following advice", () => {
    const source = "Apply a thin layer to the perineal wound twice daily. After cleaning, consult a doctor.";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.actions.some(action => action.predicate.lemma === "apply" &&
        action.args.some(argument => argument.role === AdviceArgumentRole.Activity &&
          argument.relation === AdviceRelation.After))).toBe(false);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("After cleaning");
      expect(text.toLowerCase().indexOf("after cleaning")).toBeLessThan(text.toLowerCase().indexOf("consult"));
      expect(course.instruction).toBe(source);
    }
  });
});
