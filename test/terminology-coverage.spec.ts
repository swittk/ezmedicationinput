import { bodySiteSelectionIncludes } from "../src/body-site-selection";
import { convertQuantityValue } from "../src/utils/units";
import { getQuantityDurationUnit } from "../src/unit-lexicon";
import { DOSAGE_DOSE_ALLOCATION_EXTENSION_URL } from "../src/fhir";
import { BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL } from "../src/body-site-target";
import { calculateTotalUnits, nextDueDoses, importCanonicalCourse, projectCanonicalCourse, toDosageDetails, toFhirR5Dosages, parseSig as parsePublicSig, buildBodySiteSpatialRelationExtension, parseBodySiteSpatialRelationExtension, lookupBodySite, getBodySiteCode } from "../src/index";
import { describe, expect, it } from "vitest";
import { cloneBodySiteSpatialRelation } from "../src/body-site-spatial";
import { formatSig, resolveMedicationInstructionAction, listMedicationInstructionActions, getMedicationInstructionAction, getMedicationInstructionConcept, parseInstructionActions, buildMedicationInstructionConceptCodeSystem, buildMedicationInstructionActionCodeSystem } from "../src/index";
import { parseSig } from "./helpers/r5-parser";
import { findAdditionalInstructionDefinitionByCoding } from "../src/advice";
import { RouteCode, FhirPeriodUnit, type FhirDosage, type FhirR6Dosage, type FhirR6DosageInstruction, type ParseOptions } from "../src/types";
import { buildInstructionGraphExtension, parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { getDoseQuantityUnit, getStandardDoseUnitCoding, stripUcumAnnotations } from "../src/maps";
import { medicationInstructionConceptCodings, getMedicationInstructionConcept as getInternalInstructionConcept } from "../src/instruction-concept-terminology";
import { getMedicationInstructionAction as getInternalInstructionAction, hasMedicationInstructionSeparableActionLead, resolveMedicationInstructionSeparableAction } from "../src/instruction-action-terminology";

const SNOMED = "http://snomed.info/sct";

// FHIR R5 SNOMEDCTAdministrationMethodCodes exemplar expansion, excluding
// the abstract/root concept 736665006 itself. The library may support more
// methods, but it should never regress below this published baseline.
const FHIR_R5_ADMINISTRATION_METHOD_CODES = [
  "738990001", "738991002", "738992009", "738993004", "738994005",
  "738995006", "738996007", "740666001", "740685003", "764498003",
  "764794000", "782155003", "782168006", "785900008", "823034001",
  "827107003", "1010690008", "1231460007", "58841000052102"
] as const;

const FHIR_R5_ADDITIONAL_INSTRUCTION_CODES = [
  "311501008", "311504000", "417929005", "417980006", "417995008",
  "418071006", "418194009", "418281004", "418443006", "418521000",
  "418577003", "418637003", "418639000", "418693002", "418849000",
  "418850000", "418914006", "418954008", "418991002", "419111009",
  "419115000", "419303009", "419437002", "419439004", "419444006",
  "419473009", "419529008", "419822006", "419974005", "420003005",
  "420082003", "420110001", "420162004", "420652005", "421484000",
  "421769005", "421984009", "422327006", "428579001", "717154004"
] as const;

describe("configured separable action selection", () => {
  it.each([false, true])("preserves first configured match, result copies and stock fallback (%s)", (reversed) => {
    const first = {
      code: "peel-first", display: "Peel first", i18n: { en: "peel first" },
      separableAliases: [{ lead: "ลอก", particle: "ออก" }, { lead: " peel ", particle: " off " }]
    };
    const second = {
      code: "peel-second", display: "Peel second", i18n: { en: "peel second" },
      separableAliases: [{ lead: "ลอก", particle: "ออก" }, { lead: "PEEL", particle: "OFF" }]
    };
    const options: ParseOptions = {
      instructionActionMap: reversed ? { second, first } : { first, second }
    };
    const expected = reversed ? second : first;
    for (const [lead, particle] of [["ลอก", "ออก"], [" PEEL ", " OFF "]]) {
      expect(hasMedicationInstructionSeparableActionLead(lead, options)).toBe(true);
      const selected = resolveMedicationInstructionSeparableAction(lead, particle, options)!;
      const again = resolveMedicationInstructionSeparableAction(lead, particle, options)!;
      expect(selected).toMatchObject({ code: expected.code, display: expected.display, i18n: expected.i18n });
      expect(again).toEqual(selected);
      expect(again).not.toBe(selected);
      expect(again.i18n).not.toBe(selected.i18n);
    }
    expect(hasMedicationInstructionSeparableActionLead("unregistered", options)).toBe(false);
    expect(resolveMedicationInstructionSeparableAction("peel", "unregistered", options)).toBeUndefined();
    expect(resolveMedicationInstructionSeparableAction("เอา", "ออก", options))
      .toBe(getInternalInstructionAction("remove"));
    expect(resolveMedicationInstructionSeparableAction("ลอก", "ออก"))
      .toBe(getInternalInstructionAction("remove"));
  });
});

describe("vendored administration-method terminology coverage", () => {
  it("covers every selectable method in the FHIR R5 exemplar expansion", () => {
    const covered = new Set(
      listMedicationInstructionActions()
        .map((definition) => definition.administrationMethod)
        .filter((coding) => coding?.system === SNOMED && coding.code)
        .map((coding) => coding!.code!)
    );
    for (const code of FHIR_R5_ADMINISTRATION_METHOD_CODES) {
      expect(covered, `missing FHIR R5 administration method ${code}`).toContain(code);
    }
  });

  it.each([
    ["administer 5 mL orally daily", "738990001"],
    ["suck 1 lozenge every 4 hours", "764498003"],
    ["orodisperse 1 tablet daily", "823034001"],
    ["implant 1 implant subcutaneously", "827107003"],
    ["insufflate 1 dose intranasally daily", "1010690008"],
    ["dialysis daily", "1231460007"],
    ["bathe affected area daily", "58841000052102"]
  ])("parses %s as exact coded method %s", (source, code) => {
    const parsed = parseSig(source);
    expect(parsed.fhir.method?.coding?.[0]).toMatchObject({ system: SNOMED, code });
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("realizes newly covered Thai method terminology instead of a generic route verb", () => {
    expect(parseSig("อม 1 เม็ด วันละ 3 ครั้ง", { locale: "th" }).longText)
      .toBe("อมครั้งละ 1 เม็ด วันละ 3 ครั้ง.");
    expect(parseSig("ปล่อยให้ละลายในปาก 1 เม็ด วันละครั้ง", { locale: "th" }).longText)
      .toBe("ปล่อยให้ละลายในปากครั้งละ 1 เม็ด วันละครั้ง.");
    expect(parseSig("ฝัง 1 implant ใต้ผิวหนัง", { locale: "th" }).longText)
      .toBe("ฝังครั้งละ 1 ชิ้น เข้าใต้ผิวหนัง.");
  });

  it("lets a caller add a true administration method declaratively", () => {
    const parsed = parseSig("atomize 2 sprays daily", {
      instructionActionMap: {
        atomize: {
          code: "atomize",
          semanticClass: "administration",
          display: "Atomize",
          procedural: false,
          acceptsAmount: true,
          definesDose: true,
          administrationMethod: {
            system: "https://example.test/CodeSystem/method",
            code: "atomize",
            display: "Atomize"
          },
          verbRouteHint: RouteCode["Nasal route"]
        }
      }
    });
    expect(parsed.fhir.method?.coding?.[0]).toMatchObject({
      system: "https://example.test/CodeSystem/method",
      code: "atomize"
    });
    expect(parsed.fhir.route?.coding?.[0]?.code).toBe(RouteCode["Nasal route"]);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 2, unit: "spray" });
    expect(parsed.meta.leftoverText).toBeUndefined();
  });
});


describe("vendored FHIR additional-instruction terminology coverage", () => {
  it("covers every selectable concept in the FHIR R5 exemplar expansion", () => {
    for (const code of FHIR_R5_ADDITIONAL_INSTRUCTION_CODES) {
      expect(
        findAdditionalInstructionDefinitionByCoding(SNOMED, code),
        `missing FHIR R5 additional instruction ${code}`
      ).toBeDefined();
    }
  });

  it.each([
    ["419444006", "ห้ามหยุดยา เว้นแต่แพทย์แนะนำ"],
    ["419974005", "ยานี้อาจทำให้ปัสสาวะเปลี่ยนสี"],
    ["421769005", "ใช้ตามคำแนะนำ"],
    ["420652005", "ใช้จนหมด"]
  ])("localizes coded FHIR additional instruction %s into Thai", (code, thai) => {
    const text = formatSig({
      additionalInstruction: [{ coding: [{ system: SNOMED, code }] }]
    }, "long", { locale: "th" });
    expect(text).toContain(thai);
  });
});

describe("non-equivalent standardized constituents of local instruction actions", () => {
  it.each([
    ["remain upright 5 minutes", "remain-upright", "target-state", "C86043"],
    ["lie down 5 minutes", "lie-down", "target-state", "102538003"],
    ["spit out", "spit", "activity", "12405001"],
    ["replace the cap", "recap", "target-object", "228254002"],
    ["swab", "swab", "technique", "C17627"],
    ["reapply", "reapply", "operation", "C47886"],
    ["blow nose", "blow-nose", "target-site", "C12756"],
    ["keep ear upward 5 minutes", "keep-ear-upward", "target-site", "C12394"],
    ["keep ear upward 5 minutes", "keep-ear-upward", "orientation", "353734004"],
    ["keep ear dry", "keep-ear-dry", "target-site", "C12394"],
    ["keep ear dry", "keep-ear-dry", "target-state", "13880007"],
    ["rub in", "rub", "mechanism", "263762005"],
    ["press", "press", "operation", "257893003"],
    ["squeeze", "squeeze", "operation", "263720003"],
    ["warm", "warm", "mechanism", "88999006"],
    ["pull", "pull", "operation", "129411004"],
    ["tilt", "tilt", "operation", "257912008"],
    ["moisten", "moisten", "target-state", "17461003"],
    ["part hair", "part", "target-site", "386045008"],
    ["wash hair out", "wash-hair-out", "technique", "C65120"],
    ["wash hair out", "wash-hair-out", "target-site", "386045008"],
    ["close eyes", "close", "target-state", "29179001"]
  ])("preserves local %s while carrying externally coded %s role", (source, actionCode, role, code) => {
    const definition = getMedicationInstructionAction(actionCode)!;
    expect(definition.semanticComponents).toEqual(expect.arrayContaining([
      expect.objectContaining({ role, coding: expect.objectContaining({ code }) })
    ]));
    const frames = parseInstructionActions(source);
    const frame = frames.find(item => item.predicate.lemma === actionCode)!;
    expect(frame, source).toBeDefined();
    expect(frame.predicate.codings).toEqual(expect.arrayContaining([
      expect.objectContaining({ system: "urn:ezmedicationinput:CodeSystem:medication-instruction-action",
        code: actionCode })
    ]));
    expect(frame.predicate.codings?.some(coding => coding.code === code)).toBe(false);
    const signature = (parts: typeof definition.semanticComponents) =>
      parts?.map(part => [part.role, part.coding.system, part.coding.code]);
    expect(signature(frame.predicate.semanticComponents)).toEqual(signature(definition.semanticComponents));
    const extension = buildInstructionGraphExtension({ sourceText: source, actions: [frame] })!;
    const restored = parseInstructionGraphExtension([extension])!.actions[0];
    expect(restored.predicate.codings?.map(coding => [coding.system, coding.code]))
      .toEqual(frame.predicate.codings?.map(coding => [coding.system, coding.code]));
    expect(signature(restored.predicate.semanticComponents)).toEqual(signature(definition.semanticComponents));
    expect(restored.predicate.lemma).toBe(actionCode);
  });

  it("adds an exact Opening-action qualifier without discarding the original local Open code", () => {
    const definition = getMedicationInstructionAction("open")!;
    const frames = parseInstructionActions("open the bottle");
    const frame = frames.find(item => item.predicate.lemma === "open")!;
    expect(frame).toBeDefined();
    expect(frame.predicate.codings?.map(coding => [coding.system, coding.code])).toEqual([
      ["urn:ezmedicationinput:CodeSystem:medication-instruction-action", "open"],
      ["http://snomed.info/sct", "312336005"]
    ]);
    const copy = parseInstructionGraphExtension([buildInstructionGraphExtension({
      actions: [frame], sourceText: "open the bottle"
    })!])!;
    expect(copy.actions[0].predicate.codings?.map(coding => [coding.system, coding.code]))
      .toEqual(frame.predicate.codings?.map(coding => [coding.system, coding.code]));
  });

  it.each([
    ["omit the next dose", "withhold-administration", "421139008"],
    ["do not add a dose", "add", "422106007"],
    ["double the next dose", "double", "1305003"]
  ])("retains the SNOMED fragment for %s as a coded part, not a whole-action equivalent", (source, lemma, fragmentCode) => {
    const definition = getMedicationInstructionAction(lemma)!;
    const frame = parseInstructionActions(source).find(action => action.predicate.lemma === lemma)!;
    expect(frame).toBeDefined();
    expect(frame.predicate.codings).toContainEqual(expect.objectContaining({
      system: "urn:ezmedicationinput:CodeSystem:medication-instruction-action", code: lemma
    }));
    expect(frame.predicate.codings?.some(coding => coding.code === fragmentCode)).toBe(false);
    expect(definition.semanticComponents).toContainEqual(expect.objectContaining({
      role: "operation", coding: expect.objectContaining({ system: SNOMED, code: fragmentCode })
    }));
    expect(frame.predicate.semanticComponents).toContainEqual(expect.objectContaining({
      role: "operation", coding: expect.objectContaining({ system: SNOMED, code: fragmentCode })
    }));
    const restored = parseInstructionGraphExtension([buildInstructionGraphExtension({
      sourceText: source, actions: [frame]
    })!])!;
    expect(restored.actions[0].predicate.codings?.some(coding => coding.code === fragmentCode)).toBe(false);
    expect(restored.actions[0].predicate.semanticComponents).toContainEqual(expect.objectContaining({
      role: "operation", coding: expect.objectContaining({ system: SNOMED, code: fragmentCode })
    }));
  });

  it.each([
    ["pause-use", "operation", "421139008"],
    ["miss", "situation", "1269470004"]
  ])("keeps registered conditional %s separate from entire predicate equivalence", (action, role, code) => {
    const definition = getMedicationInstructionAction(action)!;
    expect(definition.semanticComponents).toEqual(expect.arrayContaining([
      expect.objectContaining({ role, coding: expect.objectContaining({ code, system: SNOMED }) })
    ]));
    const again = getMedicationInstructionAction(action)!;
    expect(again).toEqual(definition);
    const internal = getInternalInstructionAction(action);
    expect(getInternalInstructionAction(action)).toBe(internal);
    expect(internal).toEqual(definition);
    expect(Object.isFrozen(again)).toBe(false);
    expect(getMedicationInstructionAction(action)?.semanticComponents?.[0]?.coding.code).toBe(code);
  });

  it("uses typed arguments for alternating injection sites versus physically rotating a bottle", () => {
    const scenarios = [
      ["rotate injection sites", "administration-site", "49572008"],
      ["rotate bottle", "bottle", "257912008"]
    ] as const;
    for (const [source, argumentConcept, standardCode] of scenarios) {
      const frame = parseInstructionActions(source).find(item => item.predicate.lemma === "rotate")!;
      expect(frame).toBeDefined();
      expect(frame.args.some(argument => argument.conceptId === argumentConcept)).toBe(true);
      expect(frame.predicate.codings?.map(coding => coding.code)).toEqual(["rotate"]);
      expect(frame.predicate.semanticComponents?.map(part => part.coding.code)).toEqual([standardCode]);
      const restored = parseInstructionGraphExtension([buildInstructionGraphExtension({
        sourceText: source, actions: [frame]
      })!])!;
      expect(restored.actions[0].predicate.semanticComponents?.map(part => part.coding.code))
        .toEqual([standardCode]);
    }
    const bare = getMedicationInstructionAction("rotate")!;
    expect(bare.semanticComponents).toBeUndefined();
    expect(bare.contextualSemanticComponents).toHaveLength(2);
    expect(getMedicationInstructionAction("rotate")).toEqual(bare);
    const internal = getInternalInstructionAction("rotate");
    expect(getInternalInstructionAction("rotate")).toBe(internal);
    expect(getMedicationInstructionAction("rotate")!.contextualSemanticComponents![0].component.coding.code)
      .toBe("49572008");
  });

  it("adds breath-holding terminology only when hold actually governs breath", () => {
    const breath = parseInstructionActions("hold breath for 10 seconds")[0]!;
    expect(breath.predicate.lemma).toBe("hold");
    expect(breath.predicate.codings?.map(coding => coding.code))
      .toEqual(["hold", "D062485", "C192566", "oewn-00004492-v"]);
    const other = parseInstructionActions("hold eye closed")[0]!;
    expect(other.predicate.codings?.map(coding => coding.code)).toEqual(["hold"]);
    const restored = parseInstructionGraphExtension([buildInstructionGraphExtension({
      sourceText: "hold breath for 10 seconds", actions: [breath]
    })!])!;
    expect(restored.actions[0].predicate.codings?.map(coding => coding.code))
      .toEqual(["hold", "D062485", "C192566", "oewn-00004492-v"]);
  });

  it("keeps repeat + apply as distinct parts of reapply, and avoids modifying registered definitions", () => {
    const definition = getMedicationInstructionAction("reapply")!;
    expect(definition.semanticComponents?.map(part => part.coding.code)).toEqual(["C47886", "738991002"]);
    expect(getMedicationInstructionAction("reapply")).toEqual(definition);
    const internal = getInternalInstructionAction("reapply");
    expect(getInternalInstructionAction("reapply")).toBe(internal);
    expect(getMedicationInstructionAction("reapply")?.semanticComponents?.[0].coding.code).toBe("C47886");
    expect(getMedicationInstructionAction("tilt")?.semanticComponents?.[0].coding.code).toBe("257912008");
  });
});

describe("gender-neutral external intimate anatomy code", () => {
  it("retains the original local whole-site code and adds exact SNOMED external genitalia", () => {
    const concept = getMedicationInstructionConcept("external_intimate_area")!;
    const codes = medicationInstructionConceptCodings(concept);
    expect(codes.map(coding => [coding.system, coding.code])).toEqual([
      ["urn:ezmedicationinput:CodeSystem:medication-instruction-concept", "external_intimate_area"],
      ["http://snomed.info/sct", "77142006"]
    ]);
    for (const source of [
      "Apply to external intimate area once daily",
      "Apply to external-intimate-area once daily"
    ]) {
      const parsed = parseSig(source);
      expect(parsed.fhir.site?.coding).toEqual(expect.arrayContaining([
        expect.objectContaining({ system: SNOMED, code: "77142006" })
      ]));
      expect(parsed.fhir.route?.coding?.[0]?.code).toBe("6064005");
      expect(parsed.longText).toContain("external intimate area");
    }
  });
});

describe("partial coded clinical concept constituents", () => {
  it.each([
    ["nasal_spray", "qualifier", "738948007"],
    ["absorbed", "head", "C71731"],
    ["dissolved", "head", "C64929"]
  ])("preserves the whole local %s and separately codes only its established constituent", (name, role, code) => {
    const concept = getMedicationInstructionConcept(name)!;
    const codings = medicationInstructionConceptCodings(concept);
    expect(codings.map(item => [item.system, item.code])).toEqual([
      ["urn:ezmedicationinput:CodeSystem:medication-instruction-concept", name]
    ]);
    expect(concept.components).toEqual(expect.arrayContaining([
      expect.objectContaining({ role, coding: expect.objectContaining({ code }) })
    ]));
    expect(buildMedicationInstructionConceptCodeSystem().concept.some(item => item.code === name)).toBe(true);
    expect(getMedicationInstructionConcept(name)).toEqual(concept);
    const internal = getInternalInstructionConcept(name);
    expect(getInternalInstructionConcept(name)).toBe(internal);
    expect(getMedicationInstructionConcept(name)?.components?.[0]?.coding?.code).toBe(code);
  });
});

describe("generic exact external action mappings without optional arguments", () => {
  it.each([
    ["attach", ["C61470"]],
    ["detach", ["C212037"]],
    ["adjust", ["129426002", "C49157"]]
  ])("retains local %s alongside exact generic external codes", (actionCode, standards) => {
    const definition = getMedicationInstructionAction(actionCode)!;
    const expectedCodes = [actionCode, ...standards];
    const localSystem = "urn:ezmedicationinput:CodeSystem:medication-instruction-action";
    expect(definition.coding).toMatchObject({ system: localSystem, code: actionCode });
    expect(buildMedicationInstructionActionCodeSystem().concept
      .some(item => item.code === actionCode)).toBe(true);
    for (const source of [actionCode, `${actionCode} device`]) {
      const frame = parseInstructionActions(source)
        .find(frame => frame.predicate.lemma === actionCode)!;
      expect(frame, source).toBeDefined();
      expect(frame.predicate.codings?.map(coding => coding.code)).toEqual(expectedCodes);
      expect(frame.predicate.codings?.[0]?.system).toBe(localSystem);
      const restored = parseInstructionGraphExtension([buildInstructionGraphExtension({
        actions: [frame], sourceText: source
      })!])!.actions[0];
      expect(restored.predicate.codings?.map(coding => [coding.system, coding.code]))
        .toEqual(frame.predicate.codings?.map(coding => [coding.system, coding.code]));
    }
  });

  it("keeps explicit medication-dose adjustment as an additive contextual specialization", () => {
    const generic = parseInstructionActions("adjust")[0]!;
    const dose = parseInstructionActions("adjust dose if dizzy")[0]!;
    expect(generic.predicate.codings?.map(coding => coding.code))
      .toEqual(["adjust", "129426002", "C49157"]);
    expect(dose.predicate.codings?.map(coding => coding.code))
      .toEqual(["adjust", "129426002", "C49157", "C82495"]);
    expect(dose.args.some(argument => argument.conceptId === "medication-dose")).toBe(true);
  });
});


describe("known plain dose-unit synonyms without standard codings", () => {
  it.each([
    ["squeezes", "squeeze"],
    ["squeeze", "squeeze"],
    ["applications", "application"],
    ["application", "application"],
    ["ribbon", "ribbon"]
  ])("normalizes familiar %s to %s even without a coded unit", (label, canonical) => {
    expect(getStandardDoseUnitCoding(canonical)).toBeUndefined();
    expect(getDoseQuantityUnit({ unit: label })).toBe(canonical);
    expect(getDoseQuantityUnit({ system: "http://snomed.info/sct",
      code: "732936001", unit: label })).toBe(canonical);
  });

  it("does not mistake an unknown opaque code for an established unit", () => {
    const q = { system: "http://snomed.info/sct", code: "732936001" };
    expect(getDoseQuantityUnit({ ...q, unit: "unmappedUnit" })).toBe("unmappedUnit");
    expect(getDoseQuantityUnit({ ...q, unit: "mL" })).toBe("mL");
    expect(getDoseQuantityUnit(q)).toBe("732936001");
  });
});

describe("nebule-compatible respule unit", () => {
  it("codes the single-dose respule as an NCIt nebule, while retaining its quantity label", () => {
    const expected = { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: "C71204" };
    expect(getStandardDoseUnitCoding("respule")).toEqual(expected);
    expect(getStandardDoseUnitCoding("nebule")).toEqual(expected);
    expect(getDoseQuantityUnit({ ...expected, unit: "respule" })).toBe("respule");
    expect(getDoseQuantityUnit({ ...expected, unit: "nebule" })).toBe("nebule");
    expect(getStandardDoseUnitCoding("click")).toBeUndefined();
  });
});

describe("Open English WordNet 2025 exact action sense codings", () => {
  const WORDNET = "https://en-word.net/";
  const LOCAL = "urn:ezmedicationinput:CodeSystem:medication-instruction-action";
  const exact = [
    ["pour", "oewn-02073479-v"],
    ["lather", "oewn-00513124-v"],
    ["leave", "oewn-00136799-v"],
    ["wait", "oewn-02647547-v"],
    ["fold", "oewn-01280538-v"],
    ["pinch", "oewn-01459400-v"],
    ["aim", "oewn-01153576-v"],
    ["touch", "oewn-01208838-v"]
  ] as const;
  it.each(exact)("keeps local %s first, and exports its exact versioned WordNet sense", (action, code) => {
    const definition = getMedicationInstructionAction(action)!;
    const frame = parseInstructionActions(action).find(item => item.predicate.lemma === action)!;
    const codings = frame.predicate.codings!;
    expect(codings[0]).toMatchObject({ system: LOCAL, code: action });
    expect(codings).toContainEqual(expect.objectContaining({
      system: WORDNET, version: "2025", code
    }));
    expect(definition.externalCodings?.[0]).toMatchObject({
      system: WORDNET, version: "2025", code
    });
    expect(buildMedicationInstructionActionCodeSystem().concept.some(item => item.code === action)).toBe(true);
    const wire = buildInstructionGraphExtension({ sourceText: action, actions: [frame] })!;
    const value = wire.extension?.find(item => item.url === "action")?.extension
      ?.filter(item => item.url === "predicateCoding")
      .map(item => item.valueCoding)
      .find(item => item?.system === WORDNET);
    expect(value).toMatchObject({ system: WORDNET, version: "2025", code });
    const restored = parseInstructionGraphExtension([wire])!.actions[0];
    expect(restored.predicate.codings).toContainEqual(expect.objectContaining({
      system: WORDNET, version: "2025", code
    }));
  });

  it("round-trips WordNet's version in a real parsed FHIR dosage", () => {
    const parsed = parseSig("pour 5 mL into a cup");
    const restored = parseInstructionGraphExtension(parsed.fhir.extension)!;
    const codes = restored.actions.map(action => action.predicate.codings ?? [])
      .reduce((all, codings) => all.concat(codings), []);
    expect(codes).toContainEqual(expect.objectContaining({
      system: WORDNET, version: "2025", code: "oewn-02073479-v"
    }));
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(5);
  });

  it.each([
    ["wipe", "oewn-01252288-v", "mechanism"],
    ["draw_up", "oewn-01858118-v", "operation"],
    ["pump", "oewn-01228248-v", "operation"],
    ["blow", "oewn-00007012-v", "operation"],
    ["blow-nose", "oewn-00034941-v", "operation"],
    ["aim-away-from", "oewn-01153576-v", "operation"]
  ])("keeps the partial WordNet sense of %s outside equivalent whole-action codes", (action, code, role) => {
    const frame = parseInstructionActions(action).find(value => value.predicate.lemma === action)!;
    expect(frame).toBeDefined();
    expect(frame.predicate.codings?.some(coding => coding.system === WORDNET)).toBe(false);
    expect(frame.predicate.semanticComponents).toContainEqual({
      role, coding: expect.objectContaining({ system: WORDNET, version: "2025", code })
    });
    const restored = parseInstructionGraphExtension([buildInstructionGraphExtension({
      sourceText: action, actions: [frame]
    })!])!.actions[0];
    expect(restored.predicate.semanticComponents).toContainEqual({
      role, coding: expect.objectContaining({ system: WORDNET, version: "2025", code })
    });
  });

  it("uses different WordNet senses for breath-holding and gripping, not medication withholding", () => {
    const cases = [
      ["hold breath", "oewn-00004492-v"],
      ["hold bottle", "oewn-01219234-v"],
      ["hold inhaler", "oewn-01219234-v"],
      ["hold syringe", "oewn-01219234-v"]
    ] as const;
    for (const [source, code] of cases) {
      const frame = parseInstructionActions(source)[0]!;
      expect(frame.predicate.codings).toContainEqual(expect.objectContaining({
        system: WORDNET, version: "2025", code
      }));
    }
    expect(parseInstructionActions("hold dose")[0]?.predicate.codings?.some(
      coding => coding.system === WORDNET
    )).toBe(false);
    expect(getMedicationInstructionAction("prime")?.externalCodings).toBeUndefined();
    expect(getMedicationInstructionAction("keep")?.externalCodings).toBeUndefined();
  });
});

describe("Open English WordNet 2025 exact nonclinical result senses", () => {
  it.each([
    ["foam", "oewn-09462117-n"],
    ["clean-result", "oewn-00418932-a"]
  ])("preserves the original %s meaning alongside its versioned external sense", (name, code) => {
    const concept = getMedicationInstructionConcept(name)!;
    expect(medicationInstructionConceptCodings(concept).map(coding => [
      coding.system, coding.version, coding.code
    ])).toEqual([
      ["urn:ezmedicationinput:CodeSystem:medication-instruction-concept", undefined, name],
      ["https://en-word.net/", "2025", code]
    ]);
    expect(buildMedicationInstructionConceptCodeSystem().concept.some(item => item.code === name)).toBe(true);
  });
});


describe("single-delimiter SNOMED postcoordination parsing", () => {
  it("roundtrips the supported finding-site, topographical and laterality attributes", async () => {
    const rules = await import("../src/snomed-postcoordination");
    const focus = rules.buildSnomedFindingSitePostcoordinationCode("12345", "67890");
    expect(focus).toBe("12345:363698007=67890");
    expect(rules.parseSnomedFindingSitePostcoordinationCode("12345:363698007=67890"))
      .toEqual({ focusCode: "12345", siteCode: "67890" });
    const topographical = rules.buildSnomedBodySiteTopographicalModifierPostcoordinationCode("12345", "67890");
    expect(topographical).toBe("12345:106233006=67890");
    expect(rules.parseSnomedBodySiteTopographicalModifierPostcoordinationCode("12345:106233006=67890"))
      .toEqual({ siteCode: "12345", modifierCode: "67890" });
    const laterality = rules.buildSnomedBodySiteLateralityPostcoordinationCode("12345", "67890");
    expect(laterality).toBe("12345:272741003=67890");
    expect(rules.parseSnomedBodySiteLateralityPostcoordinationCode("12345:272741003=67890"))
      .toEqual({ siteCode: "12345", lateralityCode: "67890" });
  });
  it("does not reinterpret a nested later attribute as the first top-level relationship", async () => {
    const rules = await import("../src/snomed-postcoordination");
    for (const buildAndParse of [
      [rules.buildSnomedFindingSitePostcoordinationCode, rules.parseSnomedFindingSitePostcoordinationCode],
      [rules.buildSnomedBodySiteTopographicalModifierPostcoordinationCode,
       rules.parseSnomedBodySiteTopographicalModifierPostcoordinationCode],
      [rules.buildSnomedBodySiteLateralityPostcoordinationCode,
       rules.parseSnomedBodySiteLateralityPostcoordinationCode]
    ] as const) {
      const [build, parse] = buildAndParse;
      const valid = build("12345", "67890");
      expect(parse("12345:unexpected=0" + valid.slice(5))).toBeUndefined();
      expect(parse(valid)).toBeDefined();
    }
  });
  it("retains the full parenthesized nested finding-site expression", async () => {
    const rules = await import("../src/snomed-postcoordination");
    const site = "67890:12345=45678";
    const code = rules.buildSnomedFindingSitePostcoordinationCode("12345", site);
    expect(code).toBe("12345:363698007=(67890:12345=45678)");
    expect(rules.parseSnomedFindingSitePostcoordinationCode("12345:363698007=(67890:12345=45678)"))
      .toEqual({ focusCode: "12345", siteCode: site });
  });
});


describe("registered action generated code lookup", () => {
  it.each([undefined, "clinic-clean-applicator"])("resolves the same saved code that registration exposes (explicit code %s)", code => {
    const options = { instructionActionMap: { "clean applicator": {
      ...(code ? { code } : {}), display: "Clean applicator", semanticClass: "clean", procedural: true
    } } };
    const definition = resolveMedicationInstructionAction("clean applicator", options)!;
    expect(definition.code).toBe(code ?? "clean-applicator");
    expect(resolveMedicationInstructionAction(definition.code, options)).toEqual(definition);
    expect(getMedicationInstructionAction(definition.code, options)).toEqual(definition);
    expect(resolveMedicationInstructionAction(definition.code, options, false)).toBeUndefined();
    expect(parseInstructionActions("clean applicator", 0, options)[0].predicate.lemma).toBe(definition.code);
  });
});

// Preserved public-contract regressions in their subject suite.
{


const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));


describe("round77 selected procedural definition", () => {
  it("keeps the selected Rinse procedure when another configured action shares its code", () => {
    const instructionActionMap: ParseOptions["instructionActionMap"] = { inspect: {
      code: "rinse", display: "Inspect", aliases: ["inspect"], procedural: false
    } };
    const parsed = parsePublicSig("Rinse the left eye daily", { instructionActionMap });
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.instructionGraph!.actions[0].predicate).toMatchObject({ lemma: "rinse", display: "Rinse" });
    expect(clause.method?.text).toBe("Rinse");
    expect(clause.site?.coding?.code).toBe("1290031003");
    expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(clause.patientInstruction).toBeUndefined();
    for (const input of [persist(parsed.fhir), persist(parsed.fhirNext), persist(toFhirR5Dosages(parsed.fhirNext))]) {
      for (const locale of ["en", "th"] as const) {
        for (const configured of [undefined, instructionActionMap]) {
          const displayOptions: ParseOptions = { locale, realizationMode: "normalized", instructionActionMap: configured };
          const text = formatSig(input, "long", displayOptions);
          expect(text).toContain(locale === "en" ? "Rinse" : "ล้าง");
          expect(text).toContain(locale === "en" ? "left eye" : "ตาซ้าย");
          expect(text).not.toContain("Inspect");
        }
      }
    }
  });
});

describe("round78 configured spatial Coding", () => {
  it("keeps declared target identity with a default system", () => {
    const note = { url: "urn:clinic:target-note", valueString: "retain" };
    const targetCoding = { id: "spatial-target", extension: [note], code: "181195007", display: "Entire nose" };
    const marker = buildBodySiteSpatialRelationExtension({ relationText: "below", targetCoding })!;
    const target = marker.extension!.find(item => item.url === "target")!.valueCodeableConcept!;
    expect(target.coding).toEqual([{ id: "spatial-target", extension: [note],
      system: "http://snomed.info/sct", code: "181195007", display: "Entire nose" }]);
    expect(parseBodySiteSpatialRelationExtension({ extension: [persist(marker)] })!.targetCoding)
      .toEqual(target.coding![0]);
    expect(targetCoding.code).toBe("181195007");
    expect(targetCoding.extension).toEqual([note]);
  });
});
}


describe("review51 broader anatomy with selected laterality", () => {
  it.each([
    { code: "16982005", text: "left shoulder", english: "left shoulder", thai: "ไหล่ซ้าย" },
    { code: "91775009", text: undefined, english: "left shoulder", thai: "ไหล่ซ้าย" },
    { code: "91774008", text: undefined, english: "right shoulder", thai: "ไหล่ขวา" }
  ])("keeps the exact anatomy relation for site Coding $code with text $text", ({ code, text, english, thai }) => {
    const row: FhirDosage = {
      method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site: { ...(text ? { text } : {}), coding: [{ system: SNOMED, code }],
        extension: [{ url: "urn:clinic:site-note", valueString: "Retain side wording" }] }
    };
    const before = JSON.stringify(row);
    const rows = JSON.parse(JSON.stringify([row])) as FhirDosage[];
    for (const input of [row, rows, JSON.parse(JSON.stringify(toDosageDetails(rows)))]) {
      const en = formatSig(input, "long", { locale: "en" });
      const th = formatSig(input, "long", { locale: "th" });
      expect(en).toContain(english);
      expect(en).toMatch(/^Apply 1 g(?:\s|$)/u);
      expect(en).not.toMatch(english === "left shoulder" ? /right shoulder|both shoulders/iu : /left shoulder|both shoulders/iu);
      expect(th).toContain(thai);
      expect(th).toMatch(/^ทาครั้งละ 1 g(?:\s|$)/u);
      expect(th).not.toMatch(english === "left shoulder" ? /ไหล่ขวา|ไหล่ทั้งสอง/u : /ไหล่ซ้าย|ไหล่ทั้งสอง/u);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].site?.extension).toEqual(row.site?.extension);
    }
    expect(JSON.stringify(row)).toBe(before);
  });
});


describe("review814 current site refinement and spatial identity", () => {
  const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it("retains the supplied sole of foot with a compatible broader Foot code", () => {
    const note = { url: "urn:clinic:site-note", valueString: "sole only" };
    const row: FhirDosage = {
      method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site: { text: "sole of foot", coding: [{ system: SNOMED, code: "56459004" }], extension: [note] }
    };
    const before = JSON.stringify(row);
    const r6 = toDosageDetails([persist(row)]);
    for (const input of [importCanonicalCourse([row]), persist(toFhirR5Dosages(r6)), persist(r6)]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Apply 1 g to the sole of the foot.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ทาครั้งละ 1 g ที่ฝ่าเท้า.");
      const site = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].site!;
      expect(site.text).toBe("sole of foot");
      expect(site.coding).toEqual(row.site!.coding);
      expect(site.extension).toContainEqual(note);
    }
    expect(JSON.stringify(row)).toBe(before);
  });

  it("does not add a system to a supplied local spatial target code", () => {
    const target = { text: "local left canal", coding: [{ code: "EAR-CANAL-L", id: "current-local-code" }] };
    const supplied = { url: "urn:ezmedicationinput:body-site-spatial-relation", extension: [
      { url: "relationText", valueString: "near" },
      { url: "target", valueCodeableConcept: target }
    ] };
    const before = JSON.stringify(supplied);
    const decoded = parseBodySiteSpatialRelationExtension({ extension: [supplied] })!;
    const rebuilt = buildBodySiteSpatialRelationExtension(decoded)!;
    expect(rebuilt.extension!.find(node => node.url === "target")!.valueCodeableConcept).toEqual(target);
    expect(decoded.targetCoding?.system).toBeUndefined();
    expect(JSON.stringify(supplied)).toBe(before);
  });
});


describe("selected anatomical laterality retains its administration count", () => {
  const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC" };
  for (const value of [
    { side: "51440002", expected: 2 },
    { side: "24028007", expected: 1 },
    { side: "7771000", expected: 1 },
    { side: "51440002", expected: 3, explicit: 3 },
    { side: "51440002", expected: 2, codeOnly: true },
    { side: "24028007", expected: 1, codeOnly: true },
    { side: "51440002", expected: 3, explicit: 3, codeOnly: true }
  ]) it.each(["R5", "R6"] as const)(`retains ${value.side} with explicit count ${value.explicit} through %s`, version => {
    const site = { ...(value.codeOnly ? {} : { text: "lower eyelid" }), coding: [{ system: SNOMED,
      code: `${value.codeOnly ? "1832000" : "80243003"}:272741003=${value.side}`, _code: { id: "authored-laterality" } }],
      ...(value.explicit ? { extension: [{
        url: "urn:ezmedicationinput:body-site-administration-target-count", valueInteger: value.explicit
      }] } : {}) };
    const doseAndRate = [{ doseQuantity: { value: 1, unit: "drop" } }];
    const timing = { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["09:00:00"] } };
    // Target counts describe anatomy; this execution fixture separately allocates the dose per target.
    const modifierExtension = [{ url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: "per-target" }];
    const row: FhirDosage = { site, doseAndRate, timing, modifierExtension };
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ site: { concept: site }, doseAndRate, timing, modifierExtension }] }] };
    const input = version === "R5" ? [row] : wire, before = JSON.stringify(input);
    const native = importCanonicalCourse(input), projected = projectCanonicalCourse(native);
    for (const current of [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      expect(calculateTotalUnits({ dosage: current, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: value.expected, unit: "drop" });
    }
    expect(projected.fhir[0].site).toEqual(site);
    expect(projected.fhirNext.step![0].component[0].site?.concept).toEqual(site);
    expect(JSON.stringify(input)).toBe(before);
  });
});


describe("authored spatial text annotations", () => {
  it.each([undefined, "eyelid region"])("retains each string carrier beside target concept text %s", conceptText => {
    const note = { url: "urn:clinic:annotation", valueString: "Keep this field annotation" };
    const target = { coding: [{ system: SNOMED, code: "80243003" }],
      ...(conceptText ? { text: conceptText } : {}) };
    const supplied = { url: "urn:ezmedicationinput:body-site-spatial-relation", extension: [
      { url: "relationText", valueString: "below", id: "relation-text", _valueString: { id: "relation-primitive", extension: [note] } },
      { url: "target", valueCodeableConcept: target },
      { url: "targetText", valueString: "lower eyelid", id: "target-text", _valueString: { id: "target-primitive", extension: [note] } },
      { url: "sourceText", valueString: "below lower eyelid", id: "source-text", _valueString: { id: "source-primitive", extension: [note] } }
    ] };
    const before = JSON.stringify(supplied);
    const decoded = parseBodySiteSpatialRelationExtension({ extension: [supplied] })!;
    const rebuilt = buildBodySiteSpatialRelationExtension(decoded)!;
    expect(rebuilt).toEqual(supplied);
    expect(decoded.targetText).toBe("lower eyelid");
    expect(JSON.stringify(supplied)).toBe(before);
  });
});

describe("annotation-only UCUM divisors retain the dose dimension", () => {
  const system = "http://unitsofmeasure.org";
  const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC" };
  it.each(["mg", "mg{active}", "mg/{dose}", "mg{active}/{dose}",
    "mg{as/base}", "mg/{dose/administration}", "mg{as/base}/{dose/administration}"])("enforces the same 5 mg daily cap for %s", code => {
    const quantity = { value: 5, unit: code, system, code };
    const cap = { numerator: { value: 5, unit: "mg", system, code: "mg" },
      denominator: { value: 24, unit: "h", system, code: "h" } };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: quantity }],
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00", "20:00:00"] } },
      maxDosePerPeriod: [cap] };
    const before = JSON.stringify(row);
    const native = importCanonicalCourse(row), projected = projectCanonicalCourse(native);
    for (const input of [native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const snapshot = JSON.stringify(input);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(5);
      expect(nextDueDoses(input, { ...query, limit: 4 }).filter(value => value.startsWith("2026-12-01")))
        .toEqual(["2026-12-01T08:00:00+00:00"]);
      const current = projectCanonicalCourse(importCanonicalCourse(input));
      expect(current.fhir[0].doseAndRate![0].doseQuantity).toEqual(quantity);
      expect(current.fhir[0].maxDosePerPeriod).toEqual([cap]);
      expect(JSON.stringify(input)).toBe(snapshot);
    }
    expect(getDoseQuantityUnit(quantity, false)).toBe("mg");
    expect(JSON.stringify(row)).toBe(before);
  });
});

describe("equivalent unscoped alcohol prohibitions", () => {
  it.each([
    ["Avoid alcohol.", true], ["Do not drink alcohol.", true],
    ["Drink alcohol.", false], ["Do not drink alcohol if dizzy.", false]
  ] as const)("keeps exact composite warning scope for %s", (tail, expected) => {
    for (const modality of ["May", "Can"]) {
      const source = modality + " cause drowsiness. If affected do not drive or operate machinery. " + tail;
      const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const projected = projectCanonicalCourse(importCanonicalCourse(input));
        const r6Rows: FhirR6Dosage[] = [];
        for (const step of projected.fhirNext.step ?? []) r6Rows.push(...step.component);
        for (const rows of [projected.fhir, r6Rows]) {
          let hasAlcoholWarning = false, hasDrivingWarning = false;
          for (const row of rows) for (const concept of row.additionalInstruction ?? [])
            for (const coding of concept.coding ?? []) {
              if (coding.system !== "http://snomed.info/sct") continue;
              if (coding.code === "418914006") hasAlcoholWarning = true;
              if (coding.code === "418954008") hasDrivingWarning = true;
            }
          expect(hasAlcoholWarning).toBe(expected);
          expect(hasDrivingWarning).toBe(true);
          if (tail === "Do not drink alcohol if dizzy.") {
            let conditionalAlcohol = 0;
            for (const row of rows) {
              const graph = parseInstructionGraphExtension(row.extension);
              if (!graph) continue;
              for (let actionIndex = 0; actionIndex < graph.actions.length; actionIndex++) {
                const action = graph.actions[actionIndex];
                if (action.predicate.lemma !== "drink" ||
                    !action.args.some(argument => argument.conceptId === "alcohol")) continue;
                expect(action.polarity).toBe("negate");
                expect(graph.relations).toContainEqual(expect.objectContaining({
                  kind: "if", toActionIndex: actionIndex, text: "if dizzy"
                }));
                conditionalAlcohol++;
              }
            }
            expect(conditionalAlcohol).toBeGreaterThan(0);
          }
        }
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(before);
    }
  });
});


describe("UCUM annotations share execution and maximum-selection identity", () => {
  const system = "http://unitsofmeasure.org";
  it.each([
    ["mg{active}/m2", 150], ["mg{as/base}/m2", 150],
    ["mg/m2{BSA/dose}", 150], ["mg/m2/{dose/administration}", 150],
    ["mg/kg", 200], ["mg/M2", 200]
  ] as const)("selects the compatible ceiling for %s without changing authored quantities", (code, expected) => {
    const ceilings = [
      { id: "area-loose", value: 200, unit: "mg/m2", code: "mg/m2", system, _value: { id: "loose-value" } },
      { id: "area-tight", value: 150, unit: "mg per square metre", code, system,
        extension: [{ url: "urn:example:quantity-note", valueString: "authored quantity" }] },
      { id: "absolute", value: 400, unit: "mg", code: "mg", system, _code: { id: "absolute-code" } }
    ];
    for (const order of [[0, 2, 1], [1, 2, 0]]) {
      const limits = order.map(index => ({ scope: "administration" as const, valueQuantity: ceilings[index] }));
      const source: FhirR6DosageInstruction = { step: [{ component: [{
        doseAndRate: [{ doseQuantity: { value: 100, unit: "mg/m2", code: "mg/m2", system } }],
        safety: { doseLimit: limits }
      }] }] };
      const before = JSON.stringify(source), native = importCanonicalCourse(source);
      const projected = projectCanonicalCourse(native);
      for (const row of [toFhirR5Dosages(source)[0], projected.fhir[0],
        toFhirR5Dosages(JSON.parse(JSON.stringify(projected.fhirNext)))[0]]) {
        expect(row.maxDosePerAdministration).toEqual(ceilings[expected === 150 ? 1 : 0]);
      }
      for (const wire of [projected.fhirNext, toDosageDetails(JSON.parse(JSON.stringify(projected.fhir)))]) {
        expect(wire.step![0].component[0].safety?.doseLimit).toEqual(limits);
      }
      expect(JSON.stringify(source)).toBe(before);
    }
  });
});


it("preserves authored lower-eyelid plurality without inventing bilateral administration", async () => {
  const api = await import("../src/index");
  const raw: FhirDosage[] = [{ site: { text: "lower eyelids" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } }];
  const original = structuredClone(raw), native = api.importCanonicalCourse(raw), wire = api.projectCanonicalCourse(native);
  for (const input of [native, JSON.parse(JSON.stringify(wire.fhir)), JSON.parse(JSON.stringify(wire.fhirNext))]) {
    const before = structuredClone(input);
    expect(api.formatSig(input, "long", { locale: "en" })).toContain("lower eyelids");
    expect(api.calculateTotalUnits({ dosage: input, orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z",
      timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 1, unit: "drop" });
    expect(api.projectCanonicalCourse(api.importCanonicalCourse(input)).fhir[0].site?.text).toBe("lower eyelids");
    expect(input).toEqual(before);
  }
  expect(raw).toEqual(original);
});


describe("review65 anatomical selection and spatial carriers", () => {
  const persist = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const pairedSites = [
    { one: "elbow", many: "elbows", parent: "127949000", both: "127949000:272741003=51440002", left: "368148009", right: "368149001" },
    { one: "knee", many: "knees", parent: "72696002", both: "36701003", left: "82169009", right: "6757004" },
    { one: "ankle", many: "ankles", parent: "344001", both: "69948000", left: "51636004", right: "6685009" },
    { one: "eyebrow", many: "eyebrows", parent: "392262008", both: "392262008:272741003=51440002", left: "722011002", right: "722012009" },
    { one: "leg", many: "legs", parent: "61685007", both: "61685007:272741003=51440002", left: "61685007:272741003=7771000", right: "61685007:272741003=24028007" },
    { one: "lower leg", many: "lower legs", parent: "362793004", both: "40927001", left: "213384005", right: "213289002" },
    { one: "breast", many: "breasts", parent: "76752008", both: "63762007", left: "80248007", right: "73056007" },
    { one: "arm", many: "arms", parent: "53120007", both: "53120007:272741003=51440002", left: "53120007:272741003=7771000", right: "53120007:272741003=24028007" },
    { one: "upper arm", many: "upper arms", parent: "40983000", both: "69273007", left: "368208006", right: "368209003" }
  ];
  for (const family of pairedSites) for (const side of ["left", "right"] as const) it.each([
    { postTarget: false, postMember: false }, { postTarget: true, postMember: false },
    { postTarget: false, postMember: true }, { postTarget: true, postMember: true }
  ])("selects only the " + side + " " + family.one + " with target/member identity %j", ({ postTarget, postMember }) => {
    const targetCode = family.parent + ":272741003=51440002";
    const memberCode = family.parent + ":272741003=" + (side === "left" ? "7771000" : "24028007");
    const options: ParseOptions | undefined = postTarget || postMember ? { siteCodeMap: {
      ...(postTarget ? {
        ["both " + family.many]: { text: "both " + family.many, coding: { system: SNOMED, code: targetCode } }
      } : {}),
      ...(postMember ? {
        [side + " " + family.one]: { text: side + " " + family.one, coding: { system: SNOMED, code: memberCode } }
      } : {})
    } } : undefined;
    const beforeOptions = JSON.stringify(options);
    expect(parsePublicSig("Apply to both " + family.many + " daily", options).fhir[0].site?.coding?.[0].code)
      .toBe(postTarget ? targetCode : family.both);
    expect(parsePublicSig("Apply to " + side + " " + family.one + " daily", options).fhir[0].site?.coding?.[0].code)
      .toBe(postMember ? memberCode : family[side]);
    const source = "Apply to both " + family.many + " daily; skip the " + side + "-" + family.one + " dose on Fridays";
    const parsed = parsePublicSig(source, options);
    for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
      const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(2);
      const selected = rows.find(row => row.site?.text === side + " " + family.one)!;
      const opposite = rows.find(row => row.site?.text === (side === "left" ? "right" : "left") + " " + family.one)!;
      expect(selected).toBeDefined(); expect(opposite).toBeDefined();
      expect([family[side], memberCode]).toContain(selected.site?.coding?.[0].code);
      expect(selected.timing?.repeat?.dayOfWeek).toEqual(["mon", "tue", "wed", "thu", "sat", "sun"]);
      expect([family[side === "left" ? "right" : "left"],
        family.parent + ":272741003=" + (side === "left" ? "24028007" : "7771000")])
        .toContain(opposite.site?.coding?.[0].code);
      expect(opposite.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(opposite.timing?.repeat?.dayOfWeek).toBeUndefined();
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.meta.canonical.course?.instruction).toBe(source);
    expect(JSON.stringify(options)).toBe(beforeOptions);
  });


  it.each(["left", "right"] as const)("selects the exact %s shoulder from a coded bilateral target", side => {
    const source = "Apply to both shoulders daily; skip the " + side + "-shoulder dose on Fridays";
    const options: ParseOptions = { siteCodeMap: { "both shoulders": {
      text: "both shoulders", coding: { system: SNOMED, code: "16982005:272741003=51440002" }
    } } };
    const parsed = parsePublicSig(source, options);
    const codes = { left: "91775009", right: "91774008" };
    for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
      const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(2);
      for (const member of ["left", "right"] as const) {
        const row = rows.find(row => row.site?.coding?.[0].code === codes[member])!;
        expect(row?.site?.text).toBe(member + " shoulder");
        expect(formatSig(row, "long", { locale: "en" })).toContain(member + " shoulder");
        expect(formatSig(row, "long", { locale: "th" })).toContain(member === "left" ? "ไหล่ซ้าย" : "ไหล่ขวา");
        if (member === side) expect(row.timing?.repeat?.dayOfWeek).toEqual(["mon", "tue", "wed", "thu", "sat", "sun"]);
        else expect(row.timing?.repeat?.dayOfWeek).toBeUndefined();
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });


  it.each(["left", "right"] as const)("selects the exact %s foot from a coded bilateral target", side => {
    const source = "Apply to both feet daily; skip the " + side + "-foot dose on Fridays";
    const options: ParseOptions = { siteCodeMap: { "both feet": {
      text: "both feet", coding: { system: SNOMED, code: "56459004:272741003=51440002" }
    } } };
    const parsed = parsePublicSig(source, options);
    const codes = { left: "22335008", right: "7769000" };
    for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
      const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(2);
      for (const member of ["left", "right"] as const) {
        const row = rows.find(row => row.site?.coding?.[0].code === codes[member])!;
        expect(row?.site?.text).toBe(member + " foot");
        expect(formatSig(row, "long", { locale: "en" })).toContain(member + " foot");
        if (member === side) expect(row.timing?.repeat?.dayOfWeek).toEqual(["mon", "tue", "wed", "thu", "sat", "sun"]);
        else expect(row.timing?.repeat?.dayOfWeek).toBeUndefined();
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    for (const [selected, system] of [["left heel", SNOMED], ["left foot", "urn:clinic:unidentified-sites"]]) {
      const opposite = parsePublicSig("Apply to both feet daily; skip the " + selected + " dose on Fridays", {
        siteCodeMap: { "both feet": { ...options.siteCodeMap!["both feet"],
          coding: { system, code: "56459004:272741003=51440002" } } }
      });
      expect(opposite.fhir).toHaveLength(1);
      expect(opposite.fhir[0].timing?.repeat?.dayOfWeek).toBeUndefined();
    }
  });

  it.each(pairedSites)("keeps an unselected bilateral $one administration intact", ({ many, both }) => {
    const parsed = parsePublicSig("Apply to both " + many + " daily");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].site?.coding?.[0].code).toBe(both);
    expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  });

  it.each(["left", "right"])("keeps entire upper arm distinct from stock %s upper arm structure", side => {
    const code = "302538001:272741003=51440002";
    const options: ParseOptions = { siteCodeMap: {
      "both arms": { text: "both arms", coding: { system: SNOMED, code } }
    } };
    const beforeOptions = JSON.stringify(options);
    const source = "Apply to both arms daily; skip the " + side + "-arm dose on Fridays";
    const parsed = parsePublicSig(source, options);
    for (const [site, expected] of [["arm", "53120007"], ["upper arm", "40983000"]])
      expect(parsePublicSig("Apply to " + site + " daily").fhir[0].site?.coding?.[0].code).toBe(expected);
    expect(getBodySiteCode("entire upper arm")?.code).toBe("302538001");
    for (const input of [parsed.meta.canonical.course!, persist(parsed.fhir), persist(parsed.fhirNext)]) {
      const before = JSON.stringify(input), rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].site?.coding?.[0].code).toBe(code);
      expect(rows[0].timing?.repeat?.dayOfWeek).toBeUndefined();
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(options)).toBe(beforeOptions);
  });

  it.each([
    { text: "both ears", code: "181178004", en: "both ear canals", th: "ช่องหูทั้งสองข้าง" },
    { text: "both eyes", code: "81745001", en: "both eyes", th: "ตาทั้งสองข้าง" },
    { text: "left ear", code: "181178004", en: "left ear canal", th: "ช่องหูซ้าย" },
    { text: "right ear", code: "181178004", en: "right ear canal", th: "ช่องหูขวา" },
    { text: "ear canal", code: "89644007", en: "left ear canal", th: "ช่องหูซ้าย" },
    { text: "ear canal", code: "25577004", en: "right ear canal", th: "ช่องหูขวา" },
    { text: "left foot", code: "362804005", en: "left heel", th: "ส้นเท้าซ้าย" },
    { text: "right foot", code: "362804005", en: "right heel", th: "ส้นเท้าขวา" },
    { text: "left ear", code: "368566007", en: "right ear canal", th: "ช่องหูขวา" },
    // Opaque authored wording remains complete in either language; coding cannot replace it.
    { text: "clinician-marked area beside the ear", code: "181178004", en: "clinician-marked area beside the ear", th: "clinician-marked area beside the ear" }
  ])("combines compatible anatomy without rewriting $text / $code", ({ text, code, en, th }) => {
    const site = { text, coding: [{ system: SNOMED, code, _code: { id: "authored-site-code" } }],
      extension: [{ url: "urn:clinic:site-note", valueString: "retain both supplied fields" }] };
    const core = { method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] };
    const row: FhirDosage = { ...core, site };
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...core, site: { concept: site } }] }] };
    for (const supplied of [row, wire]) {
      const before = JSON.stringify(supplied), native = importCanonicalCourse(supplied);
      const output = projectCanonicalCourse(native);
      for (const input of [native, persist(output.fhir), persist(output.fhirNext)]) {
        expect(formatSig(input, "long", { locale: "en" })).toContain(en);
        expect(formatSig(input, "long", { locale: "th" })).toContain(th);
        const projected = projectCanonicalCourse(importCanonicalCourse(input));
        expect(projected.fhir[0].site).toEqual(site);
        expect(projected.fhirNext.step![0].component[0].site?.concept).toEqual(site);
      }
      expect(JSON.stringify(supplied)).toBe(before);
    }
  });

  for (const conceptText of [undefined, "", "forearm region"]) it.each(["left forearm", ""])(
    `keeps the separate spatial targetText %s beside concept text ${conceptText}`, targetText => {
      const target = { coding: [{ system: SNOMED, code: "14975008" }],
        ...(conceptText !== undefined ? { text: conceptText } : {}) };
      const supplied = { url: "urn:ezmedicationinput:body-site-spatial-relation", extension: [
        { url: "relationText", valueString: "below" },
        { url: "target", valueCodeableConcept: target },
        { url: "targetText", valueString: targetText },
        { url: "urn:clinic:spatial-note", valueString: "unknown retained child" }
      ] };
      const before = JSON.stringify(supplied), decoded = parseBodySiteSpatialRelationExtension({ extension: [supplied] })!;
      expect(decoded.targetText).toBe(targetText);
      expect(buildBodySiteSpatialRelationExtension(decoded)).toEqual(supplied);
      expect(JSON.stringify(supplied)).toBe(before);
    });

  it("keeps concept-only spatial wording in its original carrier", () => {
    const target = { text: "left forearm", coding: [{ system: SNOMED, code: "14975008" }] };
    const supplied = { url: "urn:ezmedicationinput:body-site-spatial-relation", extension: [
      { url: "relationText", valueString: "below" }, { url: "target", valueCodeableConcept: target }
    ] };
    const decoded = parseBodySiteSpatialRelationExtension({ extension: [supplied] })!;
    expect(decoded.targetText).toBe("left forearm");
    expect(buildBodySiteSpatialRelationExtension(decoded)).toEqual(supplied);
  });
});


describe("anatomy ownership with omitted counts and retained refinements", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    { site: "bilateral eyes", target: "both eyes", count: undefined, codes: ["40638003"], counts: [2], predicateCodes: ["40638003"], predicates: 1, due: 0, withheld: 0, allowed: 4 },
    { site: "bilateral eyes", target: "both eyes", count: 2, codes: ["40638003"], counts: [2], predicateCodes: ["40638003"], predicates: 1, due: 0, withheld: 0, allowed: 4 },
    // An explicitly different configured count remains authoritative.
    { site: "bilateral eyes", target: "both eyes", count: 3, codes: ["40638003"], counts: [3], predicateCodes: [], predicates: 0, due: 2, withheld: undefined, allowed: 6 },
    { site: "bilateral eyes", target: "the left eye", count: undefined, codes: ["1290031003", "1290032005"], counts: [null, null], predicateCodes: ["1290031003"], predicates: 1, due: 2, withheld: 2, allowed: 4 },
    { site: "the left eye", target: "the left eye", count: undefined, codes: ["1290031003"], counts: [null], predicateCodes: ["1290031003"], predicates: 1, due: 0, withheld: 0, allowed: 2 },
    { site: "the left eye", target: "the right eye", count: undefined, codes: ["1290031003"], counts: [null], predicateCodes: [], predicates: 0, due: 2, withheld: 2, allowed: 2 },
  ])("binds the supplied $site count $count hold on $target", fixture => {
    const options: ParseOptions = fixture.site === "bilateral eyes" ? { siteCodeMap: { "bilateral eyes": {
      text: "bilateral eyes", coding: { system: SNOMED, code: "40638003" },
      ...(fixture.count !== undefined ? { administrationTargetCount: fixture.count } : {})
    } } } : {};
    const optionsBefore = structuredClone(options);
    const source = "Instill 1 drop in " + fixture.site + " daily at 08:00 for 2 days. If itchy, do not instill 1 drop in " + fixture.target + ".";
    const parsed = parsePublicSig(source, options), parsedBefore = structuredClone(parsed);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 8 };
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages.map(stage => stage.administrations).reduce((all, members) => all.concat(members), []);
      expect(members.map(member => member.target?.coding?.[0]?.code).sort()).toEqual([...fixture.codes].sort());
      expect(members.map(member => member.targetCount ?? null).sort()).toEqual([...fixture.counts].sort());
      expect(members.filter(member => member.predicate)).toHaveLength(fixture.predicates);
      expect(members.filter(member => member.predicate).map(member => member.target?.coding?.[0]?.code).sort())
        .toEqual([...fixture.predicateCodes].sort());
      for (const member of members) expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      const due = nextDueDoses(input, { ...query, evaluateCondition: () => false });
      expect(due).toHaveLength(fixture.due);
      expect(due).toEqual(fixture.due ? [
        "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"
      ] : []);
      const supply = { dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
      const withheld = () => calculateTotalUnits({ ...supply, evaluateCondition: () => false });
      if (fixture.withheld === undefined) {
        // Both descriptions refer to the same anatomy. The two-target hold
        // cannot be allocated within the configured three-target dose.
        expect(members[0].conditionAllocationUnresolved).toBe(true);
        expect(members[0].conditionTarget).toMatchObject({
          site: { coding: { code: "40638003" }, administrationTargetCount: 2 },
          dose: { value: 1, unit: "drop" },
          condition: { kind: "not", condition: { kind: "state", name: "itchy", expected: true } }
        });
        expect(withheld).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
        expect(() => calculateTotalUnits(supply)).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      } else expect(withheld()).toMatchObject({ totalUnits: fixture.withheld, unit: "drop" });
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
        evaluateCondition: () => true })).toMatchObject({ totalUnits: fixture.allowed, unit: "drop" });
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(parsed).toStrictEqual(parsedBefore);
    expect(options).toStrictEqual(optionsBefore);
  });

  it.each([
    ["palm", "85562004", "palm"],
    ["sole of foot", "56459004", "sole"],
    ["heel", "56459004", "heel"],
    ["hand", "85562004", "hand"],
    ["left eye", "1290032005", "right eye"],
    ["both eyes", "81745001", "both eyes"],
    ["radial side of palm", "85562004", "radial side of palm"],
  ])("preserves the supported authored refinement %s beside code %s", (text, code, expected) => {
    const row: FhirDosage = { method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      site: { text, coding: [{ system: SNOMED, code }] } };
    for (const input of [fresh(row), fresh(toDosageDetails([fresh(row)])), importCanonicalCourse(fresh(row))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(expected);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      const output = projectCanonicalCourse(course);
      expect(output.fhir[0].site).toEqual(row.site);
      expect(output.fhirNext.step![0].component[0].site?.concept).toEqual(row.site);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    ["back of hand", "731077003", false], ["back of hand only", "731077003", true],
    ["back of foot", "731036002", false], ["back of foot only", "731036002", true],
  ] as const)("retains registered whole-constituent focus in %s", (site, code, only) => {
    expect(getBodySiteCode(site)?.code).toBe(code);
    expect(/\bonly\b/u.test(lookupBodySite(site)?.text ?? "")).toBe(only);
    const targetCode = site.includes("hand") ? "85562004" : "56459004";
    expect(lookupBodySite(site)?.spatialRelation?.targetCoding).toMatchObject({ system: SNOMED, code: targetCode });
    const source = "Apply 1 g to " + site + " twice daily", parsed = parsePublicSig(source);
    const saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.target?.coding?.some(coding => coding.code === code)).toBe(true);
      expect(member.siteSpatialRelation?.targetCoding?.code).toBe(targetCode);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(/\bonly\b/u.test(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))).toBe(only);
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed).toStrictEqual(saved);
  });
});

describe("complex first spatial children", () => {
  const spatialUrl = "urn:ezmedicationinput:body-site-spatial-relation";
  const note = { url: "urn:clinic:landmark-note", valueString: "Retain the clinician's marked landmark" };
  const target = { url: "target", valueCodeableConcept: { text: "forearm", coding: [
    { system: SNOMED, code: "14975008", display: "Structure of forearm" }
  ] } };
  const relation = { url: "relation", valueCoding: { system: SNOMED, code: "261122009", display: "Lower" } };
  const rt = { url: "relationText", valueString: "below" };
  const complexTarget = { url: "target", extension: [note] };
  const complexRelation = { url: "relation", extension: [note] };
  const targetText = { url: "targetText", valueString: "marked forearm landmark" };
  it.each([
    { name: "nested target", children: [rt, complexTarget], targetCode: undefined, relationCode: undefined },
    { name: "nested relation", children: [rt, complexRelation, target], targetCode: "14975008", relationCode: undefined },
    { name: "ordinary values", children: [rt, relation, target], targetCode: "14975008", relationCode: "261122009" },
    { name: "unknown sibling", children: [rt, target, note], targetCode: "14975008", relationCode: undefined },
    { name: "first complex target before duplicate", children: [rt, complexTarget, target], targetCode: undefined, relationCode: undefined },
    { name: "first complex relation before duplicate", children: [rt, complexRelation, relation, target], targetCode: "14975008", relationCode: undefined },
    { name: "separate target text", children: [rt, complexTarget, targetText, target], targetCode: undefined, relationCode: undefined },
    { name: "target source without interpreted meaning", children: [complexTarget], targetCode: undefined, relationCode: undefined },
    { name: "relation source without interpreted meaning", children: [complexRelation], targetCode: undefined, relationCode: undefined },
  ])("preserves $name through decoding, clone and native/FHIR projection", ({ children, targetCode, relationCode }) => {
    const supplied = { url: spatialUrl, extension: structuredClone(children) }, before = structuredClone(supplied);
    const decoded = parseBodySiteSpatialRelationExtension({ extension: [supplied] });
    expect(decoded).toBeDefined();
    expect(decoded?.targetCoding?.code).toBe(targetCode);
    expect(decoded?.relationCoding?.code).toBe(relationCode);
    const cloned = cloneBodySiteSpatialRelation(decoded)!;
    for (const field of ["relationSource", "targetSource"] as const) if (decoded?.[field]) {
      expect(cloned[field]).not.toBe(decoded[field]);
      expect(cloned[field]).toStrictEqual(decoded[field]);
      if (decoded[field]!.extension) expect(cloned[field]!.extension).not.toBe(decoded[field]!.extension);
    }
    for (const current of [decoded, cloned]) {
      const rebuilt = buildBodySiteSpatialRelationExtension(current)!;
      expect(rebuilt).toBeDefined();
      for (const child of children) expect(rebuilt.extension).toContainEqual(child);
      for (const url of ["target", "relation", "targetText"]) {
        expect(rebuilt.extension?.filter(child => child.url === url)).toEqual(children.filter(child => child.url === url));
      }
      const reopened = parseBodySiteSpatialRelationExtension({ extension: [rebuilt] });
      expect(reopened?.targetCoding?.code).toBe(targetCode);
      expect(reopened?.relationCoding?.code).toBe(relationCode);
      expect(reopened?.targetText).toBe(decoded?.targetText);
    }
    const core = { method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] };
    const site = { extension: [supplied] };
    const row: FhirDosage = { ...core, site };
    const r6: FhirR6DosageInstruction = { step: [{ component: [{ ...core, site: { concept: site } }] }] };
    for (const input of [row, r6]) {
      const snapshot = structuredClone(input), native = importCanonicalCourse(input), output = projectCanonicalCourse(native);
      for (const projected of [output.fhir[0].site, output.fhirNext.step![0].component[0].site?.concept]) {
        const marker = projected?.extension?.find(extension => extension.url === spatialUrl);
        for (const child of children) expect(marker?.extension).toContainEqual(child);
        const current = parseBodySiteSpatialRelationExtension(projected);
        expect(current?.targetCoding?.code).toBe(targetCode);
        expect(current?.relationCoding?.code).toBe(relationCode);
      }
      expect(input).toStrictEqual(snapshot);
    }
    expect(supplied).toStrictEqual(before);
  });
});


describe("annotated singleton UCUM groups retain the supported hourly rate", () => {
  it.each(["mL/(h.{infusion})", "mL/h"])("calculates the authored 10 mL/h for two hours: %s", code => {
    const rate = { value: 10, unit: "mL/h", system: "http://unitsofmeasure.org", code };
    const row: FhirDosage = { method: { text: "Infuse" }, doseAndRate: [{ rateQuantity: rate }],
      timing: { repeat: { count: 1, duration: 2, durationUnit: FhirPeriodUnit.Hour } } };
    const before = JSON.stringify(row), native = importCanonicalCourse(row), projected = projectCanonicalCourse(native);
    for (const dosage of [native, projected.fhir, projected.fhirNext]) {
      const snapshot = JSON.stringify(dosage);
      expect(calculateTotalUnits({ dosage, orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 20, unit: "mL" });
      expect(projectCanonicalCourse(importCanonicalCourse(dosage)).fhir[0].doseAndRate?.[0].rateQuantity).toEqual(rate);
      expect(JSON.stringify(dosage)).toBe(snapshot);
    }
    expect(JSON.stringify(row)).toBe(before);
  });

  it.each([
    ["mg/(kg.h){infusion}", "mg/(kg.h)"],
    ["mg/(kg/h){infusion}", "mg/(kg/h)"],
    ["mg/(kg.{patient}.h)", "mg/(kg.h)"]
  ])("preserves substantive dimensional grouping in %s", (code, expected) => {
    expect(stripUcumAnnotations(code)).toBe(expected);
  });
});


describe("annotated missing body-site terminology system", () => {
  it("keeps unknown anatomy separate from the unannotated SNOMED default and authored labels", () => {
    const unknown = { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] };
    // Visit both cache orders; annotations and source text remain on the supplied site.
    for (const [annotated, text] of [[true, undefined], [false, undefined], [true, undefined], [true, "left hand"]] as const) {
      const row: FhirDosage = { method: { text: "Instill" },
        modifierExtension: [{ url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: "per-target" }],
        doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
        site: { ...(text ? { text } : {}), coding: [{ code: "40638003", ...(annotated ? { _system: unknown } : {}) }] } };
      const original = structuredClone(row);
      for (const input of [structuredClone(row), structuredClone(toDosageDetails([row])), importCanonicalCourse(row)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input), projected = projectCanonicalCourse(course);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        if (annotated) expect(en).not.toMatch(/both eyes|each eye/);
        else expect(en).toContain("each eye");
        if (text) expect(en).toContain(text);
        expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
          timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(annotated ? 2 : 4);
        expect(projected.fhir[0].site).toEqual(row.site);
        expect(projected.fhirNext.step![0].component[0].site?.concept).toEqual(row.site);
        expect(input).toStrictEqual(before);
      }
      expect(row).toStrictEqual(original);
    }
  });
});

describe("reviewb89 composed and selected site identity", () => {
  it("retains the composed left palm under focus restriction", () => {
    for (const site of ["left palm", "left palm only", "only left palm"]) {
      const lookup = lookupBodySite(site);
      expect(lookup?.text).toBe(site);
      expect(lookup?.spatialRelation).toMatchObject({ relationText: "left side",
        targetCoding: { code: "731973001" } });
      const source = "Apply 1 g to " + site + " twice daily", parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const row = projectCanonicalCourse(course).fhir[0];
        expect(row.site?.coding?.[0].code).toBe("731973001:106233006=49370004");
        expect(row.site?.text).toBe(site);
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
        expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(site);
        expect(input).toStrictEqual(before);
      }
      expect(parsed.input).toBe(source);
    }
    const exact = lookupBodySite("left palm only", { siteCodeMap: {
      "left palm only": { text: "selected palm only", coding: { system: "urn:clinic", code: "palm-only" } }
    } });
    expect(exact?.coding).toMatchObject({ system: "urn:clinic", code: "palm-only" });
    expect(exact?.text).toBe("selected palm only");
  });

  it.each(["dorsum of hand only", "dorsum of hand"])("retains a selected site label with its focus (%s)", selected => {
    const options: ParseOptions = { siteCodeSelections: { text: "back of hand only", resolution: {
      text: selected, coding: { system: "http://snomed.info/sct", code: "731077003", display: "Dorsum of hand" }
    } } };
    const beforeOptions = structuredClone(options);
    const parsed = parsePublicSig("Apply 1 g to back of hand only daily", options);
    const expected = selected.endsWith("only") ? selected : selected + " only";
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.site?.text).toBe(expected);
      expect(row.site?.coding?.[0]).toMatchObject({ system: "http://snomed.info/sct", code: "731077003" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("only");
      expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(beforeOptions);
  });
});


describe("review5564 annotation operands preserve UCUM operators", () => {
  it.each([
    ["mg/{dose}.mL", "mg.mL"], ["mg/{dose}/mL", "mg/mL"],
    ["mg.{dose}/mL", "mg/mL"], ["{dose}/mL", "1/mL"],
    ["mg/({dose}.mL)", "mg/mL"], ["mg/({dose}/mL)", "mg/(1/mL)"]
  ])("preserves the dimensional identity of %s", (code, expected) => {
    expect(stripUcumAnnotations(code)).toBe(expected);
    const quantity = { value: 5, system: "http://unitsofmeasure.org", code };
    expect(getDoseQuantityUnit(quantity, false)).toBe(expected);
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: quantity }] };
    const output = projectCanonicalCourse(importCanonicalCourse(row));
    expect(output.fhir[0].doseAndRate?.[0].doseQuantity).toEqual(quantity);
    expect(output.fhirNext.step![0].component[0].doseAndRate?.[0].doseQuantity).toEqual(quantity);
  });
});

describe("reviewb03 annotation-only quantity fallback", () => {
  it.each([
    ["{puff}", "inhalation", "inhalation"],
    ["{dose}", "medicated application", "medicated application"],
    ["{tbl}", "tablets", "tab"],
    ["{puff}", undefined, ""],
    ["mg{dose}", "inhalation", "mg"],
    ["ML{solution}", "inhalation", "ML"]
  ])("retains the available display and dimensional identity for %s (%s)", (code, unit, expected) => {
    const quantity = { value: 2, system: "http://unitsofmeasure.org", code, ...(unit ? { unit } : {}) };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: quantity }] };
    const before = JSON.stringify(row);
    expect(getDoseQuantityUnit(quantity, false)).toBe(expected);
    const projected = projectCanonicalCourse(importCanonicalCourse(row));
    for (const output of [projected.fhir[0], projected.fhirNext.step![0].component[0]])
      expect(output.doseAndRate?.[0].doseQuantity).toEqual(quantity);
    for (const wire of [projected.fhir, projected.fhirNext]) {
      const reopened = projectCanonicalCourse(importCanonicalCourse(JSON.parse(JSON.stringify(wire))));
      expect(reopened.fhir[0].doseAndRate?.[0].doseQuantity).toEqual(quantity);
      expect(reopened.fhirNext.step![0].component[0].doseAndRate?.[0].doseQuantity).toEqual(quantity);
    }
    expect(JSON.stringify(row)).toBe(before);
  });

  it("keeps opaque foreign coding out of normalized unit labels without losing its wire identity", () => {
    const quantity = { value: 2, system: "https://example.org/dose-unit", code: "dose-X" };
    expect(getDoseQuantityUnit(quantity, false)).toBe("");
    expect(getDoseQuantityUnit(quantity)).toBe("dose-X");
    expect(getDoseQuantityUnit({ ...quantity, unit: "inhalation" }, false)).toBe("inhalation");
    const annotationQuantity = { value: 2, code: "{puff}", unit: "inhalation" };
    expect(getDoseQuantityUnit(annotationQuantity, false)).toBe("inhalation");
  });
});


describe("singleton numerator groups retain infusion supply dimensions", () => {
  it.each(["mL/h", "(mL)/h", "(mL{solution})/h", "((mL{solution}))/(h)", "({solution}.mL)/(h.{infusion})",
    "(mL){solution}/h", "(mL).{solution}/h"])(
    "calculates a whole container while preserving the authored rate %s", code => {
    const rate = { value: 50, unit: "selected infusion rate", system: "http://unitsofmeasure.org", code,
      extension: [{ url: "urn:clinic:rate-note", valueString: "Retain rate annotation" }] };
    const row = { method: { text: "Infuse" }, doseAndRate: [{ rateQuantity: rate }],
      timing: { repeat: { count: 1, duration: 2, durationUnit: FhirPeriodUnit.Hour } } } satisfies FhirDosage;
    const r6: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    for (const dosage of [row, r6, importCanonicalCourse(row)]) {
      expect(calculateTotalUnits({ dosage, orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day,
        context: { containerValue: 100, containerUnit: "mL" } }))
        .toMatchObject({ totalUnits: 100, unit: "mL", totalContainers: 1 });
      const projected = projectCanonicalCourse(importCanonicalCourse(dosage));
      expect(projected.fhir[0].doseAndRate?.[0].rateQuantity).toEqual(rate);
      expect(projected.fhirNext.step![0].component[0].doseAndRate?.[0].rateQuantity).toEqual(rate);
    }
  });
});

describe("registered anatomy selection and multiplicity", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    { site: "both ears", target: "the left ear canal", heldCodes: ["89644007"], withheld: 2, allowed: 4 },
    { site: "both ear canals", target: "the left ear", heldCodes: ["368588007"], withheld: 2, allowed: 4 },
    { site: "both ears", target: "the right external auditory canal", heldCodes: ["25577004"], withheld: 2, allowed: 4 },
    { site: "both ear canals", target: "the right ear", heldCodes: ["368566007"], withheld: 2, allowed: 4 },
    { site: "the left ear", target: "the left ear canal", heldCodes: ["89644007"], withheld: 0, allowed: 2 },
    { site: "the left ear", target: "the right ear canal", heldCodes: [], withheld: 2, allowed: 2 },
    { site: "both ears", target: "the left nostril", heldCodes: [], withheld: 4, allowed: 4 },
    { site: "both ears", target: "the left ear", heldCodes: ["89644007"], withheld: 2, allowed: 4 }
  ])("selects $target within $site using declared anatomy", fixture => {
    const source = "Instill 1 drop in " + fixture.site + " daily at 08:00 for 2 days. If itchy, do not instill in " + fixture.target + ".";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 8 };
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.map(stage => stage.administrations).reduce((all, members) => all.concat(members), []);
      expect(members.filter(member => member.predicate).map(member => member.target?.coding?.[0]?.code).sort())
        .toEqual([...fixture.heldCodes].sort());
      for (const member of members) expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual(fixture.withheld ? [
        "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"
      ] : []);
      for (const [enabled, total] of [[false, fixture.withheld], [true, fixture.allowed]] as const)
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
          evaluateCondition: () => enabled })).toMatchObject({ totalUnits: total, unit: "drop" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps sibling anatomy, opposite sides and incompatible multiplicities distinct", () => {
    const site = (code: string, administrationTargetCount?: number) => ({
      coding: { system: SNOMED, code }, administrationTargetCount
    });
    const leftHeel = site("362804005:272741003=7771000"), leftSole = site("731075006:272741003=7771000");
    expect(bodySiteSelectionIncludes(leftHeel, leftSole)).toBe(false);
    expect(bodySiteSelectionIncludes(leftSole, leftHeel)).toBe(false);
    expect(bodySiteSelectionIncludes(site("22335008"), leftHeel)).toBe(false);
    expect(bodySiteSelectionIncludes(leftHeel, site("22335008"))).toBe(false);
    expect(bodySiteSelectionIncludes(site("368588007"), site("25577004"))).toBe(false);
    expect(bodySiteSelectionIncludes(site("34338003", 3), site("181178004", 2))).toBe(false);
  });

  // These independent wire rows state an administration total. Anatomical
  // multiplicity, including its explicit count extension, does not assert
  // per-target dose allocation.
  it.each([
    { text: "both heels", code: "362804005", explicit: undefined, count: 2, unit: "patch", total: 2 },
    { text: "heels", code: "362804005", explicit: undefined, count: 2, unit: "patch", total: 2 },
    { text: "both soles", code: "731075006", explicit: undefined, count: 2, unit: "patch", total: 2 },
    { text: "soles", code: "731075006", explicit: undefined, count: 2, unit: "patch", total: 2 },
    { text: undefined, code: "362804005", explicit: undefined, count: undefined, unit: "patch", total: 2 },
    { text: "heel", code: "362804005", explicit: undefined, count: undefined, unit: "patch", total: 2 },
    { text: "both heels", code: "362804005", explicit: 3, count: 3, unit: "patch", total: 2 },
    { text: "both heels", code: "362804005", explicit: undefined, count: 2, unit: "g", total: 2 }
  ])("retains target multiplicity for $text / $unit with explicit count $explicit", fixture => {
    const note = { url: "urn:clinic:site-note", valueString: "Keep the selected anatomy" };
    const site = { ...(fixture.text ? { text: fixture.text } : {}),
      coding: [{ system: SNOMED, code: fixture.code }], extension: [note,
        ...(fixture.explicit === undefined ? [] : [{
          url: BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL, valueInteger: fixture.explicit
        }])]
    };
    const row: FhirDosage = { method: { text: "Apply" }, site,
      doseAndRate: [{ doseQuantity: { value: 1, unit: fixture.unit } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } };
    const r6: FhirR6DosageInstruction = { step: [{ component: [{ ...row, site: { concept: site } }] }] };
    for (const input of [fresh(row), fresh(r6), importCanonicalCourse(fresh(row))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.targetCount).toBe(fixture.count);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: fixture.unit });
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
        timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(fixture.total);
      const projected = projectCanonicalCourse(course);
      expect(projected.fhir[0].site?.coding).toEqual(site.coding);
      expect(projected.fhir[0].site?.extension).toContainEqual(note);
      expect(projected.fhirNext.step![0].component[0].doseAndRate).toEqual(row.doseAndRate);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("recognized UCUM unity presentation identity", () => {
  it.each(["tablet", "tablets", "drop", "capsule", undefined])(
    "keeps a second-stage %s identity distinct or equivalent to tablets", secondUnit => {
    const quantities = [{ value: 2, unit: "tablet", system: "http://unitsofmeasure.org", code: "1" },
      { value: 3, ...(secondUnit ? { unit: secondUnit } : {}), system: "http://unitsofmeasure.org", code: "1" }];
    const input: FhirR6DosageInstruction = { step: quantities.map(quantity => ({ component: [{
      doseAndRate: [{ doseQuantity: quantity }], timing: { repeat: { count: 1 } }
    }] })) };
    const before = JSON.stringify(input);
    const native = importCanonicalCourse(input);
    for (const dosage of [input, native, toFhirR5Dosages(input)]) {
      const calculate = () => calculateTotalUnits({ dosage, orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day });
      if (secondUnit === "tablet" || secondUnit === "tablets")
        expect(calculate()).toMatchObject({ totalUnits: 5, unit: "tab" });
      else expect(calculate).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
      const output = projectCanonicalCourse(importCanonicalCourse(dosage));
      expect(output.fhir.map(row => row.doseAndRate?.[0].doseQuantity)).toEqual(quantities);
      expect(output.fhirNext.step!.map(step => step.component[0].doseAndRate?.[0].doseQuantity)).toEqual(quantities);
    }
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe("whole-expression UCUM rate grouping", () => {
  it.each(["mL/h", "(mL/h)", "((mL/h))", "(mL{solution}/(h.{infusion}))", "((mL)/h){infusion}"])(
    "calculates the fixed scalar infusion while retaining %s", code => {
    const rate = { value: 10, unit: "selected rate", system: "http://unitsofmeasure.org", code,
      extension: [{ url: "urn:clinic:rate-note", valueString: "authored" }] };
    const row: FhirDosage = { doseAndRate: [{ rateQuantity: rate }],
      timing: { repeat: { count: 1, duration: 2, durationUnit: FhirPeriodUnit.Hour } } };
    for (const dosage of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
      expect(calculateTotalUnits({ dosage, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 20, unit: "mL" });
      const projected = projectCanonicalCourse(importCanonicalCourse(dosage));
      expect(projected.fhir[0].doseAndRate?.[0].rateQuantity).toEqual(rate);
      expect(projected.fhirNext.step![0].component[0].doseAndRate?.[0].rateQuantity).toEqual(rate);
    }
  });

  it("retains a substantive grouped denominator and standalone scalar identity", () => {
    expect(stripUcumAnnotations("mg/(kg.h)")).toBe("mg/(kg.h)");
    expect(stripUcumAnnotations("mg/(kg/h)")).toBe("mg/(kg/h)");
    expect(stripUcumAnnotations("(mL/h)2")).toBe("(mL/h)2");
    expect(stripUcumAnnotations("(mL/h)(g)")).toBe("(mL/h)(g)");
    expect(stripUcumAnnotations("(mg)")).toBe("(mg)");
    expect(stripUcumAnnotations("(mg.{dose})")).toBe("(mg)");
  });
});


describe("annotation-only operands after whole UCUM rate groups", () => {
  it.each([
    ["(mL/h)/{infusion}", 10, "mL"], ["(mL/h).{infusion}", 10, "mL"],
    ["({dose}.mL/h)/{infusion}.{route}", 10, "mL"], ["(mL/h)", 10, "mL"],
    ["(mg/h).{infusion}", 5, "mg"], ["(mg/h)/{infusion}", 5, "mg"]
  ] as const)("uses the existing hourly dimension without changing %s", (code, value, unit) => {
    expect(stripUcumAnnotations(code)).toBe(unit + "/h");
    const rate = { value, unit: "selected infusion", system: "http://unitsofmeasure.org", code };
    const row: FhirDosage = { doseAndRate: [{ rateQuantity: rate }],
      timing: { repeat: { count: 1, duration: 2, durationUnit: FhirPeriodUnit.Hour } } };
    for (const dosage of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
      expect(calculateTotalUnits({ dosage, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: value * 2, unit });
      const output = projectCanonicalCourse(importCanonicalCourse(dosage));
      expect(output.fhir[0].doseAndRate?.[0].rateQuantity).toEqual(rate);
      expect(output.fhirNext.step?.[0].component[0].doseAndRate?.[0].rateQuantity).toEqual(rate);
    }
  });
  it.each(["(mL/h)/kg", "(mL/h).g", "(mL/h)2", "mg/(kg.h)"])(
    "preserves substantive operands and grouped dimensions in %s", code => {
    expect(stripUcumAnnotations(code)).toBe(code);
  });
});

describe("singleton UCUM quantity cap comparison", () => {
  it.each(["(mL)", "((mL))", "(mL.{solution})", "mL"])(
    "enforces the same rolling volume cap for %s while retaining authored fields", code => {
    const dose = { value: 5, unit: "mL", system: "http://unitsofmeasure.org", code,
      extension: [{ url: "urn:clinic:quantity-note", valueString: "retain" }] };
    const limit = { numerator: { value: 5, unit: "mL", system: "http://unitsofmeasure.org", code: "mL" },
      denominator: { value: 48, system: "http://unitsofmeasure.org", code: "h" } };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: dose }], maxDosePerPeriod: [limit],
      timing: { repeat: { timeOfDay: ["08:00:00"], frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    for (const dosage of [row, toDosageDetails([row]), importCanonicalCourse(row)]) {
      const query = { dosage, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
      expect(nextDueDoses(dosage, { ...query, limit: 3 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-03T08:00:00+00:00", "2027-01-05T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(10);
      const output = projectCanonicalCourse(importCanonicalCourse(dosage));
      expect(output.fhir[0].doseAndRate?.[0].doseQuantity).toEqual(dose);
      expect(output.fhir[0].maxDosePerPeriod).toEqual([limit]);
    }
  });
});


it("keeps singleton comparison case-sensitive and compound dimensions distinct", () => {
  const system = "http://unitsofmeasure.org";
  const millilitres = { system, code: "mL", unit: "mL" };
  for (const code of ["(ML)", "(mL/h)", "(mL.h)"])
    expect(convertQuantityValue(5, { system, code, unit: "mL" }, millilitres)).toBeNull();
  for (const code of ["(h)", "((h))", "(h.{elapsed})"])
    expect(getQuantityDurationUnit({ system, code })).toBe(FhirPeriodUnit.Hour);
  expect(getQuantityDurationUnit({ system, code: "(H)" })).toBeUndefined();
  expect(getQuantityDurationUnit({ system, code: "(h.d)" })).toBeUndefined();
});
