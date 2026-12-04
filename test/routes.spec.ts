import { parseSig as parseDispensingRegressionSig } from "../src/index";
import { describe, expect, it } from "vitest";
import { fromFhirDosage, formatSig, importCanonicalCourse } from "../src/index";
import { parseSig } from "./helpers/r5-parser";
import {
  DEFAULT_ROUTE_SYNONYMS,
  DEFAULT_UNIT_BY_NORMALIZED_FORM,
  KNOWN_DOSAGE_FORMS_TO_DOSE,
  KNOWN_TMT_DOSAGE_FORM_TO_SNOMED_ROUTE,
  ROUTE_BY_SNOMED,
  ROUTE_SNOMED,
  ROUTE_TEXT
} from "../src/maps";
import { toFhir } from "../src/fhir";
import { normalizeDosageForm, inferUnitFromContext } from "../src/context";
import { ParserState } from "../src/parser-state";
import {
  RouteCode,
  SNOMEDCTRouteCodes
} from "../src/types";

const SNOMED_SYSTEM = "http://snomed.info/sct";
const INTRAVITREAL_WARNING =
  "Intravitreal administrations require an eye site (e.g., OD/OS/OU).";

describe("SNOMED route coverage", () => {
  it("exposes metadata for every RouteCode", () => {
    const allCodes = Object.values(RouteCode);
    expect(allCodes.length).toBeGreaterThan(0);
    for (const code of allCodes) {
      const routeCode = code as RouteCode;
      const meta = ROUTE_SNOMED[routeCode];
      expect(meta, `missing metadata for ${code}`).toBeDefined();
      expect(meta.code).toBe(routeCode);
      expect(meta.display.length).toBeGreaterThan(0);
      const text = ROUTE_TEXT[routeCode];
      expect(text.length).toBeGreaterThan(0);
      expect(ROUTE_BY_SNOMED[meta.code]).toBe(routeCode);
    }
  });

  it("round-trips every SNOMED coding through FHIR helpers", () => {
    for (const code of Object.values(SNOMEDCTRouteCodes)) {
      const routeCode = code as RouteCode;
      const state = new ParserState("", []);
      state.routeCode = routeCode;
      state.routeText = ROUTE_TEXT[routeCode];
      const fhir = toFhir(state);
      const coding = fhir.route?.coding?.[0];
      expect(coding).toEqual({
        system: SNOMED_SYSTEM,
        code,
        display: ROUTE_SNOMED[routeCode].display
      });
      const parsed = fromFhirDosage(fhir);
      expect(parsed.meta.normalized.route).toBe(routeCode);
    }
  });

  it("interprets FHIR routes without accompanying text", () => {
    for (const code of Object.values(SNOMEDCTRouteCodes)) {
      const dosage = {
        route: {
          coding: [
            {
              system: SNOMED_SYSTEM,
              code
            }
          ]
        }
      };
      const parsed = fromFhirDosage(dosage);
      expect(parsed.meta.normalized.route).toBe(code);
    }
  });

  it("parses every default route synonym without conflicting tokens", () => {
    const entries = Object.entries(DEFAULT_ROUTE_SYNONYMS);
    expect(entries.length).toBeGreaterThan(0);

    const warningExpectations: Partial<Record<RouteCode, string[]>> = {
      [RouteCode["Intravitreal route (qualifier value)"]]: [INTRAVITREAL_WARNING]
    };

    for (const [phrase, synonym] of entries) {
      const sig = `1 tab ${phrase} q12h`;
      const result = parseSig(sig, {
        context: { defaultUnit: "tab" }
      });

      const { fhir } = result;
      const dose = fhir.doseAndRate?.[0]?.doseQuantity;
      expect(dose?.value).toBe(1);
      expect(dose?.unit).toBe("tab");

      const coding = fhir.route?.coding?.[0];
      expect(coding, `missing SNOMED coding for "${phrase}"`).toBeDefined();
      expect(coding?.system).toBe(SNOMED_SYSTEM);
      expect(coding?.code).toBe(synonym.code);
      expect(coding?.display).toBe(ROUTE_SNOMED[synonym.code].display);
      if (phrase === "iv drip") {
        // This existing multiword reading realizes the technique as its method.
        expect(fhir.method?.coding).toContainEqual(expect.objectContaining({
          system: SNOMED_SYSTEM, code: "764794000"
        }));
        expect(fhir.route?.text).toBe("intravenous");
      } else {
        expect(fhir.route?.text).toBe(synonym.text);
      }

      const timing = fhir.timing;
      expect(timing?.code?.coding).toBeUndefined();
      expect(timing?.code?.text).toBe("Q12H");
      expect(timing?.repeat?.period).toBe(12);
      expect(timing?.repeat?.periodUnit).toBe("h");

      const expectedWarnings = warningExpectations[synonym.code] ?? [];
      expect(result.warnings).toEqual(expectedWarnings);

      expect(result.meta.normalized.route).toBe(synonym.code);
      expect(result.meta.normalized.unit).toBe("tab");
      // Ensure route phrases are fully consumed so no stray tokens masquerade
      // as body-site hints (e.g., OS/OD) in downstream parsing.
      expect(
        result.meta.leftoverText,
        `unexpected leftover for "${phrase}": ${result.meta.leftoverText}`
      ).toBeUndefined();
    }
  });

  it("parses SNOMED display phrases for every route code", () => {
    const warningExpectations: Partial<Record<RouteCode, string[]>> = {
      [RouteCode["Intravitreal route (qualifier value)"]]: [INTRAVITREAL_WARNING]
    };

    for (const routeCode of Object.values(RouteCode)) {
      const display = ROUTE_SNOMED[routeCode].display.toLowerCase();
      const result = parseSig(`1 tab ${display} q12h`, {
        context: { defaultUnit: "tab" }
      });

      const coding = result.fhir.route?.coding?.[0];
      expect(coding?.system).toBe(SNOMED_SYSTEM);
      expect(coding?.code).toBe(routeCode);
      expect(coding?.display).toBe(ROUTE_SNOMED[routeCode].display);
      expect(result.fhir.route?.text).toBe(ROUTE_TEXT[routeCode]);
      expect(result.meta.normalized.route).toBe(routeCode);

      const dose = result.fhir.doseAndRate?.[0]?.doseQuantity;
      expect(dose?.value).toBe(1);
      expect(dose?.unit).toBe("tab");

      expect(result.meta.leftoverText).toBeUndefined();
      const expectedWarnings = warningExpectations[routeCode] ?? [];
      expect(result.warnings).toEqual(expectedWarnings);
    }
  });

  it("consumes representative route synonyms with compatible units", () => {
    const entries = Object.entries(DEFAULT_ROUTE_SYNONYMS);

    const fixtures: Array<{
      routeCode: RouteCode;
      units: Array<[string, string]>;
    }> = [
      {
        routeCode: RouteCode["Oral route"],
        units: [
          ["tab", "tab"],
          ["capsules", "cap"],
          ["millilitres", "mL"],
          ["milligrams", "mg"],
          ["teaspoon", "tsp"],
          ["tablespoons", "tbsp"]
        ]
      },
      {
        routeCode: RouteCode["Respiratory tract route (qualifier value)"],
        units: [["puffs", "puff"]]
      },
      {
        routeCode: RouteCode["Nasal route"],
        units: [["spray", "spray"]]
      },
      {
        routeCode: RouteCode["Per rectum"],
        units: [["suppository", "suppository"]]
      },
      {
        routeCode: RouteCode["Transdermal route"],
        units: [["patch", "patch"]]
      },
      {
        routeCode: RouteCode["Topical route"],
        units: [["grams", "g"]]
      }
    ];

    for (const { routeCode, units } of fixtures) {
      const baseText = ROUTE_TEXT[routeCode];
      const synonyms = entries
        .filter(([, synonym]) => synonym.code === routeCode)
        .slice(0, 5);

      expect(synonyms.length).toBeGreaterThan(0);

      for (const [phrase] of synonyms) {
        for (const [unitPhrase, canonicalUnit] of units) {
          const sig = `1 ${unitPhrase} ${phrase} ${baseText} q12h`;
          const result = parseSig(sig, {
            context: { defaultUnit: canonicalUnit }
          });

          const coding = result.fhir.route?.coding?.[0];
          expect(coding?.system).toBe(SNOMED_SYSTEM);
          expect(coding?.code).toBe(routeCode);
          expect(coding?.display).toBe(ROUTE_SNOMED[routeCode].display);
          expect(result.fhir.route?.text).toBe(ROUTE_TEXT[routeCode]);
          expect(result.meta.normalized.route).toBe(routeCode);

          const dose = result.fhir.doseAndRate?.[0]?.doseQuantity;
          expect(dose?.value).toBe(1);
          expect(dose?.unit).toBe(canonicalUnit);

          expect(result.warnings).toEqual([]);
          expect(result.meta.leftoverText).toBeUndefined();
        }
      }
    }
  });
});

describe("dosage form normalization coverage", () => {
  it("normalizes every known dosage form and infers default units", () => {
    const entries = Object.entries(KNOWN_DOSAGE_FORMS_TO_DOSE);
    expect(entries.length).toBeGreaterThan(0);

    for (const [rawForm, normalizedForm] of entries) {
      const normalized = normalizeDosageForm(rawForm);
      expect(normalized).toBe(normalizedForm);

      const inferredUnit = inferUnitFromContext({ dosageForm: rawForm });
      const expectedUnit = DEFAULT_UNIT_BY_NORMALIZED_FORM[normalizedForm];
      expect(inferredUnit).toBe(expectedUnit);
    }
  });

  it("maps every known dosage form to a SNOMED route", () => {
    for (const rawForm of Object.keys(KNOWN_DOSAGE_FORMS_TO_DOSE)) {
      const routeCode = KNOWN_TMT_DOSAGE_FORM_TO_SNOMED_ROUTE[rawForm];
      expect(routeCode, `missing SNOMED route for ${rawForm}`).toBeDefined();
    }
  });
});


describe("registered route aliases retain lexical ownership", () => {
  it.each([
    { name: "conventional ophthalmic label", source: "1 drop for ophthalmic use q12h",
      phrase: "for ophthalmic use", route: RouteCode["Ophthalmic route"], unit: "drop", prn: false },
    { name: "separate dry-eye indication", source: "1 drop for ophthalmic use q12h as needed for dry eyes",
      phrase: "for ophthalmic use", route: RouteCode["Ophthalmic route"], unit: "drop", prn: true, reason: "dry eyes" },
    { name: "independent pain indication", source: "1 tab po q12h for pain",
      phrase: "po", route: RouteCode["Oral route"], unit: "tab", prn: true, reason: "pain" },
  ])("preserves $name through native and fresh wire forms", fixture => {
    const result = parseSig(fixture.source);
    const native = result.meta.canonical?.course;
    expect(native).toBeDefined();
    expect(native?.instruction).toBe(fixture.source);
    const clause = result.meta.canonical?.clauses[0];
    expect(clause?.rawText).toBe(fixture.source);
    if (fixture.prn) expect(result.fhir.asNeededFor?.map(reason => reason.text).join(" ").toLowerCase())
      .toBe(fixture.reason);
    expect.soft(clause?.evidence.some(item => item.rule === "hpsg.lex.route" &&
      item.spans.some(span => span.text === fixture.phrase))).toBe(true);
    const forms = [native!, JSON.parse(JSON.stringify([result.fhir])), JSON.parse(JSON.stringify(result.fhirNext))];
    for (const input of forms) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect.soft(member.route?.coding?.[0].code).toBe(fixture.route);
      expect.soft(Boolean(member.asNeeded)).toBe(fixture.prn);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: fixture.unit });
      expect(member.schedule?.recurrence).toMatchObject({ period: 12, periodUnit: "h" });
      if (fixture.route === RouteCode["Ophthalmic route"]) {
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect.soft(preview).toMatch(/^หยอด/u);
        expect.soft(preview).toContain("ที่ดวงตา");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("review490 dispensing text and rectal route", () => {
  it.each(["Supply 30 tablets", "Take 1 tablet daily for a 30-day supply"])(
    "does not derive a rectal route from %s", source => {
      const batch = parseDispensingRegressionSig(source);
      for (const row of batch.fhir) expect(row.route?.coding?.some(coding => coding.code === "37161004")).not.toBe(true);
      for (const step of batch.fhirNext.step ?? []) for (const component of step.component ?? [])
        expect(component.route?.coding?.some(coding => coding.code === "37161004")).not.toBe(true);
    }
  );

  it.each(["rectally", "PR", "supp"])("retains the established rectal form %s", route => {
    const batch = parseDispensingRegressionSig("Insert 1 suppository " + route + " daily");
    expect(batch.fhir[0].route?.coding?.[0].code).toBe("37161004");
    expect(batch.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
    expect(batch.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  });
});
