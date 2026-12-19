import { describe, expect, it } from "vitest";
import { listSymptomDefinitions, resolveSymptomDefinition, suggestSig, parseSig as parsePublicSig,
  importCanonicalCourse, formatSig, toFhirR5Dosages } from "../src";
import { parseSig } from "./helpers/r5-parser";
import { DEFAULT_SYMPTOM_ENTRIES, normalizeSymptomKey } from "../src/symptom-terminology";
import { evaluateMedicationCondition } from "../src";

const SNOMED = "http://snomed.info/sct";

const EXPANDED_SYMPTOMS = [
  ["84229001", "fatigue", "อ่อนเพลีย"],
  ["271594007", "syncope", "เป็นลม"],
  ["267038008", "edema", "บวม"],
  ["43724002", "chills", "หนาวสั่น"],
  ["79890006", "loss of appetite", "เบื่ออาหาร"],
  ["262285001", "weight loss", "น้ำหนักลด"],
  ["40917007", "confusion", "สับสน"],
  ["214264003", "lethargy", "ซึม"],
  ["34095006", "dehydration", "ขาดน้ำ"],
  ["66857006", "hemoptysis", "ไอเป็นเลือด"],
  ["40739000", "dysphagia", "กลืนลำบาก"],
  ["91019004", "paresthesia", "เหน็บชา"],
  ["44077006", "numbness", "ชา"],
  ["91175000", "seizure", "ชัก"],
  ["26079004", "tremor", "มือสั่น"],
  ["111516008", "blurred vision", "ตามัว"],
  ["409668002", "photophobia", "แพ้แสง"],
  ["24982008", "diplopia", "เห็นภาพซ้อน"],
  ["193982009", "epiphora", "น้ำตาไหล"],
  ["60862001", "tinnitus", "หูอื้อ"],
  ["15188001", "hearing loss", "หูตึง"],
  ["50219008", "hoarseness", "เสียงแหบ"],
  ["34436003", "hematuria", "ปัสสาวะเป็นเลือด"],
  ["267064002", "urinary retention", "ปัสสาวะไม่ออก"],
  ["165232002", "urinary incontinence", "กลั้นปัสสาวะไม่อยู่"],
  ["14302001", "amenorrhea", "ประจำเดือนไม่มา"],
  ["386692008", "menorrhagia", "ประจำเดือนออกมาก"],
  ["289530006", "vaginal bleeding", "เลือดออกทางช่องคลอด"]
] as const;

describe("shared symptom terminology", () => {
  it("has no normalized surface collisions across different symptom concepts", () => {
    const ownerBySurface = new Map<string, string>();
    for (const entry of DEFAULT_SYMPTOM_ENTRIES) {
      const code = entry.definition.coding?.code;
      expect(code).toBeDefined();
      for (const term of entry.terms) {
        const key = normalizeSymptomKey(term);
        const existing = ownerBySurface.get(key);
        expect(existing === undefined || existing === code, `collision for ${term}`).toBe(true);
        ownerBySurface.set(key, code!);
      }
    }
  });

  it.each(EXPANDED_SYMPTOMS)(
    "codes %s from English %s and Thai %s through the HPSG symptom slot",
    (code, english, thai) => {
      for (const [source, options] of [
        [`1 tab po prn ${english}`, {}],
        [`1 tab po prn ${thai}`, { locale: "th" }]
      ] as const) {
        const parsed = parseSig(source, options);
        expect(parsed.fhir.asNeededFor?.[0]?.coding?.[0]).toMatchObject({
          system: SNOMED,
          code
        });
        expect(parsed.meta.leftoverText).toBeUndefined();
      }
      expect(resolveSymptomDefinition(english)?.coding?.code).toBe(code);
      expect(resolveSymptomDefinition(thai)?.coding?.code).toBe(code);
    }
  );

  it("lets runtime symptomMap vocabulary flow through parser coding and suggestions", () => {
    const options = {
      symptomMap: {
        "breakthrough symptom": {
          coding: {
            system: "https://example.test/CodeSystem/symptom",
            code: "BTS",
            display: "Breakthrough symptom"
          },
          text: "Breakthrough symptom",
          aliases: ["breakthrough"]
        }
      }
    } as const;
    for (const source of [
      "1 tab po prn breakthrough",
      "when breakthrough take 1 tab po"
    ]) {
      const parsed = parseSig(source, options);
      expect(parsed.fhir.asNeededFor?.[0]?.coding?.[0]).toMatchObject({
        system: "https://example.test/CodeSystem/symptom",
        code: "BTS"
      });
      expect(parsed.meta.leftoverText).toBeUndefined();
    }
    expect(suggestSig("1 tab po prn break", { ...options, limit: 10 }))
      .toContain("1 tab po prn breakthrough symptom");
  });

  it("keeps prnReasonMap as the narrower override over symptomMap", () => {
    const parsed = parseSig("1 tab po prn breakthrough", {
      symptomMap: {
        breakthrough: {
          coding: { system: "https://example.test/symptom", code: "GEN", display: "Generic" },
          text: "Generic"
        }
      },
      prnReasonMap: {
        breakthrough: {
          coding: { system: "https://example.test/prn", code: "PRN", display: "PRN override" },
          text: "PRN override"
        }
      }
    });
    expect(parsed.fhir.asNeededFor?.[0]?.coding?.[0]).toMatchObject({
      system: "https://example.test/prn",
      code: "PRN"
    });
  });
});


describe("registered condition wording preserves the selected symptom", () => {
  it.each([
    ["271939006", "vaginal discharge", "ตกขาว"],
    ["34363003", "vaginal itching", "คันช่องคลอด"],
    ["301822002", "abnormal vaginal bleeding", "เลือดออกผิดปกติทางช่องคลอด"]
  ])("retains Thai condition wording for %s / %s", (code, english, thai) => {
    const source = "Take 1 tablet daily; do not take if you have " + english;
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].predicate).toMatchObject({ kind: "not", condition: {
        kind: "state", expected: true, finding: { system: SNOMED, code }
      } });
      // The public state key is the complete authored proposition, not its Coding label.
      const observation = "you have " + english;
      expect.soft(evaluateMedicationCondition(members[0].predicate!, { [observation]: true })).toBe(false);
      expect.soft(evaluateMedicationCondition(members[0].predicate!, { [observation]: false })).toBe(true);
      expect(members[0].asNeeded).not.toBe(true);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).not.toMatch(new RegExp(
        "(?:^|[.;\\n])\\s*Take\\b(?:(?!\\b(?:not|unless)\\b)[^.;\\n])*\\b(?:if|when)\\b[^.;\\n]*" + english, "iu"));
      expect(en).not.toMatch(new RegExp(
        "(?:^|[.;\\n])\\s*(?:If|When)\\b[^.;\\n]*" + english +
        "(?:(?!\\b(?:not|unless)\\b)[^.;\\n])*\\bTake\\b", "iu"));
      expect(th).not.toMatch(new RegExp(
        "(?:^|[.;\\n])\\s*รับประทาน(?:(?!ห้าม|อย่า|งด|ไม่|เว้นแต่)[^.;\\n])*(?:ถ้า|หาก)\\s*(?:มี(?:อาการ)?\\s*)?" + thai, "u"));
      expect(th).not.toMatch(new RegExp(
        "(?:^|[.;\\n])\\s*(?:ถ้า|หาก)\\s*(?:มี(?:อาการ)?\\s*)?" + thai +
        "(?:(?!ห้าม|อย่า|งด|ไม่|เว้นแต่)[^.;\\n])*รับประทาน", "u"));
      // The positive daily administration remains present beside its withholding condition.
      expect(en).toMatch(/(?:^|[.;\n])\s*Take\s+(?:1|one)\s+tablet\b[^.;\n]*\b(?:daily|once (?:a|per) day|every day)\b/i);
      expect(th).toMatch(/(?:^|[.;\n])\s*รับประทาน(?:ยา)?\s*(?:ครั้งละ\s*)?(?:1|หนึ่ง)\s*เม็ด[^.;\n]*(?:วันละ\s*(?:(?:1|หนึ่ง)\s*)?ครั้ง|ทุกวัน)/u);
      expect(en.toLowerCase()).toContain(english);
      expect(th).toContain(thai);
      expect(en).toMatch(new RegExp("(?:unless|do not[^.]*if)[^.]*" + english, "iu"));
      expect(th).toMatch(new RegExp("(?:เว้นแต่|ห้าม[^.]*ถ้า|ห้าม[^.]*หาก)[^.]*" + thai, "u"));
      expect(en).toMatch(new RegExp(
        "(?:^|[.;\\n])\\s*(?:Take\\b(?:(?!\\b(?:not|if)\\b)[^.;\\n])*\\bunless\\b|" +
        "Do not take\\b(?:(?!\\bunless\\b)[^.;\\n])*\\b(?:if|when)\\b)[^.;\\n]*" + english, "iu"));
      expect(th).toMatch(new RegExp(
        "(?:^|[.;\\n])\\s*(?:รับประทาน(?:(?!ห้าม|ไม่|ถ้า|หาก)[^.;\\n])*เว้นแต่|" +
        "(?:ห้าม|อย่า|งด|ไม่)รับประทาน(?:(?!เว้นแต่)[^.;\\n])*(?:ถ้า|หาก))[^.;\\n]*" + thai, "u"));
      expect.soft(en).toMatch(new RegExp("\\b(?:if|when|unless)\\s+(?:(?:you\\s+)?(?:have|experience)\\s+)?" + english, "iu"));
      expect.soft(en).not.toMatch(new RegExp("\\b(?:if|when|unless)\\b[^.;]*(?:do not|don't|does not|without|no)\\s+[^.;]*" + english, "iu"));
      expect.soft(th).toMatch(new RegExp("(?:ถ้า|หาก|เว้นแต่)\\s*(?:มี(?:อาการ)?\\s*)?" + thai, "u"));
      expect.soft(th).not.toMatch(new RegExp("(?:ถ้า|หาก|เว้นแต่)[^.;]*(?:ไม่มี|ไม่)[^.;]*" + thai, "u"));
      expect(th).not.toContain("you have");
      expect(th.toLowerCase()).not.toContain(english);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


it("lists and resolves distinct wound and general itching definitions with the shared code", () => {
  const itching = listSymptomDefinitions().filter(definition =>
    definition.coding?.system === SNOMED && definition.coding?.code === "418363000");
  expect(itching).toEqual(expect.arrayContaining([
    expect.objectContaining({ i18n: expect.objectContaining({ en: "itching", th: "คัน" }) }),
    expect.objectContaining({ i18n: expect.objectContaining({ en: "wound itching", th: "คันแผล" }) })
  ]));
  for (const [english, thai] of [["itching", "คัน"], ["wound itching", "คันแผล"]] as const) {
    const definition = itching.find(item => item.i18n?.en === english);
    expect(definition).toBeDefined();
    expect(resolveSymptomDefinition(english)).toEqual(definition);
    expect(resolveSymptomDefinition(thai)).toEqual(definition);
    expect(definition?.aliases).toContain(thai);
  }
});
