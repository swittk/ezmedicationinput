import { describe, expect, it } from "vitest";
import cases from "./weird-clinician-cases.json";
import {
  TIMING_FREQUENCY_MIN_EXTENSION_URL, formatSig, fromFhirDosage, AdviceArgumentRole,
  parseSig as parsePublicSig, importCanonicalCourse, projectCanonicalCourse,
  type AdviceFrame, type ParseBatchResult
} from "../src/index";
import { parseSig } from "./helpers/r5-parser";

interface WeirdCase {
  name: string;
  input: string;
  locale?: string;
  method?: string;
  route?: string;
  siteCode?: string;
  frequency?: number;
  frequencyMax?: number;
  when?: string[];
  noPrn?: boolean;
  prnReason?: string;
  warningContains?: string;
  actions?: string[];
  durationRange?: [number, number];
  forbidDose?: boolean;
  noLeftover?: boolean;
}

function primaryClause(result: ParseBatchResult) {
  return result.meta.canonical.clauses[0];
}

function graphActions(result: ParseBatchResult): AdviceFrame[] {
  return result.meta.canonical.clauses.reduce<AdviceFrame[]>((all, clause) => {
    all.push(...(clause.instructionGraph?.actions ?? []));
    return all;
  }, []);
}

function conceptContains(
  result: ParseBatchResult,
  kind: "method" | "route",
  expected: string
): boolean {
  const needle = expected.toLowerCase();
  return result.items.some((item) => {
    const concept = kind === "method" ? item.fhir.method : item.fhir.route;
    return [concept?.text, ...(concept?.coding ?? []).map((coding) => coding.display)]
      .filter((text): text is string => Boolean(text))
      .some((text) => text.toLowerCase().includes(needle));
  });
}

function hasSiteCode(result: ParseBatchResult, code: string): boolean {
  return result.items.some((item) =>
    item.fhir.site?.coding?.some((coding) => coding.code === code) ?? false
  );
}

function additionalText(result: ParseBatchResult): string {
  return result.items
    .flatMap((item) => item.fhir.additionalInstruction?.map((instruction) => instruction.text ?? "") ?? [])
    .join(" | ");
}

function prnText(result: ParseBatchResult): string {
  return result.items
    .flatMap((item) => item.fhir.asNeededFor?.map((reason) => reason.text ?? "") ?? [])
    .join(" | ");
}

function hasDurationRange(result: ParseBatchResult, low: number, high: number): boolean {
  return graphActions(result).some((action) =>
    action.args.some((arg) =>
      arg.role === AdviceArgumentRole.Duration &&
      arg.quantity?.range?.low === low &&
      arg.quantity?.range?.high === high
    )
  );
}

describe("weird TH/EN clinician instructions", () => {
  for (const value of cases as WeirdCase[]) {
    it(value.name, () => {
      const result = parseSig(value.input, { locale: value.locale });
      const clause = primaryClause(result);
      expect(result.count).toBeGreaterThan(0);
      expect(result.longText.trim().length).toBeGreaterThan(0);

      if (value.method) expect(conceptContains(result, "method", value.method), "expected method").toBe(true);
      if (value.route) expect(conceptContains(result, "route", value.route), "expected route").toBe(true);
      if (value.siteCode) expect(hasSiteCode(result, value.siteCode), "expected site code").toBe(true);
      if (value.frequency !== undefined) expect(clause?.schedule?.frequency, "frequency").toBe(value.frequency);
      if (value.frequencyMax !== undefined) expect(clause?.schedule?.frequencyMax, "frequencyMax").toBe(value.frequencyMax);
      if (value.when) expect(clause?.schedule?.when, "event timing").toEqual(value.when);
      if (value.noPrn) expect(result.fhir.asNeeded, "must not become PRN").not.toBe(true);
      if (value.prnReason) expect(prnText(result).toLowerCase(), "PRN reason").toContain(value.prnReason.toLowerCase());
      if (value.warningContains) expect(additionalText(result).toLowerCase(), "warning text").toContain(value.warningContains.toLowerCase());
      if (value.forbidDose) expect(result.fhir.doseAndRate, "frequency range must not become a dose").toBeUndefined();
      if (value.noLeftover) expect((result.meta.leftoverText ?? "").trim(), "unexpected leftovers").toBe("");

      const actions = graphActions(result).map((action) => action.predicate.lemma);
      for (const expected of value.actions ?? []) {
        expect(actions, `expected action ${expected}`).toContain(expected);
      }
      if (value.durationRange) {
        expect(hasDurationRange(result, value.durationRange[0], value.durationRange[1]), "duration range").toBe(true);
      }
    });
  }


  it.each([
    { source: "instill both eyes once daily at bedtime; if irritation occurs consult a doctor", locale: "en" as const },
    { source: "หยอด OU วันละครั้ง HS if irritation consult doctor", locale: "th" as const }
  ])("retains undosed positioned administration and separate guarded consultation: $locale", ({ source, locale }) => {
    const parsed = parsePublicSig(source, { locale });
    expect(parsed.meta.leftoverText ?? "").toBe("");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const [row, ...rest] = projectCanonicalCourse(course).fhir;
      expect(rest).toHaveLength(0);
      expect(row.method?.coding?.[0]?.code).toBe("738994005");
      expect(row.route?.coding?.[0]?.code).toBe("54485002");
      expect(row.site?.coding?.[0]?.code).toBe("40638003");
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", when: ["HS"] });
      expect(row.doseAndRate ?? []).toEqual([]);
      expect(row.asNeeded).not.toBe(true);
      expect(row.asNeededFor ?? []).toEqual([]);
      expect(row.additionalInstruction?.some(item => item.text?.match(/if irritation.*consult/i))).toBe(true);
    }
  });

  it("preserves the explicit zero lower frequency bound through FHIR", () => {
    const parsed = parseSig(
      "หยอดตาทั้งสองข้าง วันละ 0-2 ครั้ง ปรับตามช่วงที่มีอาการคันตา",
      { locale: "th" }
    );
    const repeat = parsed.fhir.timing?.repeat;
    expect(repeat?.frequency).toBeUndefined();
    expect(repeat?.frequencyMax).toBe(2);
    expect(repeat?.extension?.find((extension) =>
      extension.url === TIMING_FREQUENCY_MIN_EXTENSION_URL
    )?.valueInteger).toBe(0);

    const dosage = JSON.parse(JSON.stringify(parsed.fhir));
    const restored = fromFhirDosage(dosage, { locale: "th" });
    expect(restored.meta.canonical.clauses[0]?.schedule).toMatchObject({
      frequency: 0,
      frequencyMax: 2,
      period: 1,
      periodUnit: "d"
    });
    expect(formatSig(dosage, "long", { locale: "th" })).toContain("0 ถึง 2");
  });

  it("keeps safety conditions separate from PRN across FHIR round-trip", () => {
    const parsed = parseSig(
      "หยอดสองตาวันละครั้งก่อนนอน หากมีอาการเคืองตาควรปรึกษาแพทย์",
      { locale: "th" }
    );
    expect(parsed.fhir.asNeeded).not.toBe(true);
    expect(parsed.fhir.additionalInstruction?.map((item) => item.text)).toContain(
      "หากมีอาการเคืองตาควรปรึกษาแพทย์"
    );
    const restored = fromFhirDosage(JSON.parse(JSON.stringify(parsed.fhir)), { locale: "th" });
    expect(restored.fhir.asNeeded).not.toBe(true);
    expect(restored.longText).toContain("ปรึกษาแพทย์");
  });
});


describe("negated conditional PRN lead ownership", () => {
  const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
  it.each([
    { source: "apply patch to site of pain, not if having period", warning: "not if having period", dose: false },
    { source: "Take 1 tablet daily, not when nauseated", warning: "not when nauseated", dose: true },
    { source: "Take 1 tablet daily, not when pain begins", warning: "not when pain begins", dose: true },
    { source: "รับประทาน 1 เม็ด วันละครั้ง ไม่ เมื่อมีอาการปวด", warning: "ไม่ เมื่อมีอาการปวด", dose: true }
  ])("retains the complete negative qualifier without positive PRN: $source", fixture => {
    const parsed = parsePublicSig(fixture.source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeeded).not.toBe(true);
      expect(rows[0].asNeededFor ?? []).toEqual([]);
      if (fixture.dose) {
        expect(rows[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
        expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain(fixture.warning);
      expect(course.instruction).toBe(fixture.source);
    }
  });

  it("keeps an independent positive indication separate from the negative unknown qualifier", () => {
    const source = "1 tab po prn pain; not if having period", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].asNeededFor).toHaveLength(1);
      expect(rows[0].asNeededFor![0]).toMatchObject({ text: "pain", coding: [{ code: "22253000" }] });
      expect(rows[0].additionalInstruction).toContainEqual({ text: "not if having period" });
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.instruction).toBe(source);
    }
  });

  it.each([
    { source: "apply patch to site of pain if having period", reason: "having period", code: undefined },
    { source: "Take 1 tablet when pain begins", reason: "pain", code: "22253000" }
  ])("retains the opposing positive indication: $source", fixture => {
    const parsed = parsePublicSig(fixture.source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].asNeededFor?.[0].text).toBe(fixture.reason);
      expect(rows[0].asNeededFor?.[0].coding?.[0].code).toBe(fixture.code);
      expect(course.instruction).toBe(fixture.source);
    }
  });
});
