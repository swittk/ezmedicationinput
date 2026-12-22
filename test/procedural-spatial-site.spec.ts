import { expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { formatSig, getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages, type ParseOptions } from "../src";

function publicReadings(text: string, options?: ParseOptions) {
  const parsed = parseSig(text, options), readings = [];
  for (const input of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(input));
    const member = importCanonicalCourse(wire).stages[0].administrations[0];
    readings.push({ member, action: member.syntax?.instructionGraph?.actions[0],
      thai: formatSig(wire, "long", { locale: "th", realizationMode: "normalized" }) });
  }
  return readings;
}

it.each([
  ["wash around left elbow", "wash", "left elbow", "368148009", "around", "355648006", "ล้างรอบข้อศอกซ้าย."],
  ["rinse underneath right eyelid", "rinse", "right eyelid", "80243003", "under", "351726001", "ล้างใต้เปลือกตาด้านขวา."],
  ["clean outside wound", "clean", "wound", undefined, "outside", "261074009", "ทำความสะอาดด้านนอกแผล."]
] as const)("keeps the selected procedural target and its separate operator in %s",
  (source, verb, head, headCode, qualifier, qualifierCode, thai) => {
    for (const reading of publicReadings(source)) {
      const argument = reading.action?.args[0];
      expect(reading.action?.predicate.lemma).toBe(verb);
      expect(argument?.role).toBe("site");
      expect(argument?.coding).toBeUndefined();
      expect(argument?.components).toMatchObject([{ role: "head", text: head },
        { role: "qualifier", text: qualifier, coding: { code: qualifierCode } }]);
      expect(argument?.components?.[0].coding?.code).toBe(headCode);
      expect(reading.member.syntax?.site).toBeUndefined();
      expect(reading.member.amounts ?? []).toHaveLength(0);
      expect(reading.thai).toBe(thai);
    }
  });

it("accepts a registered uncoded anatomical head without guessing unknown or nonanatomical objects", () => {
  const options = { siteCodeMap: { "bare retinal port": { text: "bare retinal port",
    i18n: { th: "จุดพอร์ต" } } } };
  for (const { action, thai } of publicReadings("wash around bare retinal port", options)) {
    const arg = action?.args[0];
    expect(arg).toMatchObject({ role: "site", components: [{ role: "head", text: "bare retinal port" },
      { role: "qualifier", coding: { code: "355648006" } }] });
    expect(arg?.components?.[0].coding).toBeUndefined();
    expect(thai).toBe("ล้างรอบจุดพอร์ต.");
  }
  for (const source of ["wash around blue orb", "wash under supervision"])
    for (const { action } of publicReadings(source, options)) {
      expect(action?.args[0].role).toBe("object");
      expect(action?.args[0].components).toBeUndefined();
    }
});

it("renders only selected Sites, keeping another locale's anatomical lookup independent of English display", () => {
  const en = getInstructionActionLocaleAdapter("en"), th = getInstructionActionLocaleAdapter("th");
  const source = "Wash below back of head";
  let calls = 0;
  try {
    registerInstructionActionLocaleAdapter({ ...en, bodySiteDisplay(features) {
      calls++;
      return features.kind === "partitive" ? "posterior region of " + features.whole.text : en.bodySiteDisplay!(features);
    } });
    registerInstructionActionLocaleAdapter({ ...th, bodySiteSpatialText(_relation, target) {
      calls++;
      return "ตำแหน่ง" + target;
    } });
    expect(parseClauseSign(source)).toBeDefined();
    expect(calls).toBe(0);
    for (const { action, thai } of publicReadings(source)) {
      expect(action?.args[0].components?.[0]).toMatchObject({ text: "posterior region of head", coding: { code: "182322006" } });
      expect(thai).toBe("ล้างตำแหน่งด้านหลังศีรษะ.");
    }
    expect(calls).toBeGreaterThan(0);
  } finally {
    registerInstructionActionLocaleAdapter({ ...en, bodySiteDisplay: en.bodySiteDisplay });
    registerInstructionActionLocaleAdapter({ ...th, bodySiteSpatialText: th.bodySiteSpatialText });
  }
});

it("keeps the complete spatial recipient when the Action selects a clock, focus or relative", () => {
  for (const { action, member, thai } of publicReadings("Wash around the left elbow at 08:00.")) {
    expect(action?.args).toMatchObject([{ role: "site", components: [{ role: "head", text: "left elbow" },
      { role: "qualifier", text: "around" }] }, { role: "time", normalized: "08:00:00" }]);
    expect(member.amounts ?? []).toHaveLength(0);
    expect(thai).toContain("ล้างรอบข้อศอกซ้าย");
    expect(thai).toContain("08:00");
  }
  for (const { action, member, thai } of publicReadings("Wash around left elbow only.")) {
    expect(action?.predicate.lemma).toBe("wash");
    expect(member.amounts ?? []).toHaveLength(0);
    expect(thai).toBe("ล้างรอบข้อศอกซ้ายเท่านั้น.");
  }
  for (const { action, member, thai } of publicReadings("Wash around the left elbow where itchy.")) {
    expect(action?.args).toMatchObject([{ role: "site", text: "around the left elbow where itchy" }]);
    expect(member.syntax?.site).toBeUndefined();
    expect(thai).toBe("ล้างรอบข้อศอกซ้ายที่คัน.");
  }
});

it("keeps a provider's spatial daughter beside its verb when the clock also has a structured owner", () => {
  const options = { siteCodeMap: { "bare retinal port": { text: "bare retinal port", i18n: { th: "จุดพอร์ต" } } } };
  for (const [source, target, thai, clock] of [
    ["Wash around bare retinal port at 08:00.", "bare retinal port", "ล้างรอบจุดพอร์ต", "08:00"],
    ["Rinse underneath right eyelid at 09:00.", "right eyelid", "ล้างใต้เปลือกตาด้านขวา", "09:00"]
  ]) for (const reading of publicReadings(source, options)) {
    expect(reading.member.siteSpatialRelation?.targetText).toBe(target);
    expect(reading.member.schedule?.recurrence?.clocks).toEqual([clock + ":00"]);
    expect(reading.thai).toBe(thai + " เวลา " + clock + ".");
  }
});

it("a changed wire target supersedes the source Site even when the old Action and clock are retained", () => {
  const original = parseSig("Wash around the left elbow at 08:00.");
  const edited = parseSig("Rinse underneath right eyelid at 09:00.");
  const r5 = toFhirR5Dosages(original.fhir, original.course);
  r5[0].site = toFhirR5Dosages(edited.fhir, edited.course)[0].site;
  const r6 = structuredClone(original.fhirNext);
  r6.step![0].component![0].site = edited.fhirNext.step![0].component![0].site;
  for (const input of [r5, r6]) {
    const text = formatSig(JSON.parse(JSON.stringify(input)), "long", { locale: "th", realizationMode: "normalized" });
    expect(text).toContain("ล้าง");
    expect(text).toContain("ใต้เปลือกตาด้านขวา");
    expect(text).not.toContain("ข้อศอก");
    expect(text).toContain("08:00");
  }
});

it("an independently supplied Site keeps its translation without inventing a canonical Method", () => {
  const site = { text: "clinic orbital port", _text: { extension: [{
    url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
      { url: "lang", valueCode: "th" }, { url: "content", valueString: "พอร์ตคลินิก" }
    ]
  }] } };
  const parsed = parseSig("Wash around the left elbow at 08:00.");
  const r5 = toFhirR5Dosages(parsed.fhir, parsed.course);
  const r6 = structuredClone(parsed.fhirNext), component = r6.step![0].component![0];
  r5[0].site = site;
  component.site = { concept: site };
  const opts = { locale: "th", realizationMode: "normalized" } as const;
  for (const input of [r5, r6])
    expect(formatSig(input, "long", opts)).toBe("ล้างพอร์ตคลินิก เวลา 08:00.");
  for (const input of [[{ site, timing: r5[0].timing }], { step: [{ component: [{ site: { concept: site }, timing: component.timing }] }] }])
    expect(formatSig(input, "long", opts)).toBe("ใช้ยา เวลา 08:00 ที่พอร์ตคลินิก.");
});

it("does not infer an administration route from an undosed lateral rinse", () => {
  const source = "rinse right eyelid", parsed = parseSig(source);
  const { fhir, fhirNext, course } = parsed;
  for (const wire of [parsed.meta.canonical.course!, fhir, fhirNext, toFhirR5Dosages(fhir, course)]) {
    const input = JSON.parse(JSON.stringify(wire));
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.route).toBeUndefined();
    expect(row.target).toBeUndefined();
    expect(row.amounts ?? []).toHaveLength(0);
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "rinse" },
      args: [{ role: "site", text: "right eyelid" }] }]);
  }
});
