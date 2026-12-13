import { serializeCanonicalContext } from "../src/fhir";
import { expect, it } from "vitest";
import { formatSig, fromFhir, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";

const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };

it.each(["Do not shake", "Do not chew", "Do not drive", "Do not rinse"])(
  "does not turn the timing of %s into an administration", warning => {
    const result = parseSig(warning + " twice daily", { locale: "en" });
    for (const parsed of [result, fromFhir(JSON.parse(JSON.stringify(result.fhirNext)), { locale: "en" })]) {
      const frame = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
      expect(frame.polarity).toBe("negate");
      expect(frame.args.find(v => v.role === "time")?.text).toBe("twice daily");
      expect(parsed.longText).toContain("twice daily");
      for (const course of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext])
        expect(nextDueDosesDetailed(course, query)).toEqual([]);
    }
  });

it.each(["then", "and"])("keeps a separately measured administration after %s", marker => {
  const result = parseSig("Do not shake twice daily " + marker + " take 1 tablet once weekly", { locale: "en" });
  for (const parsed of [result, fromFhir(JSON.parse(JSON.stringify(result.fhirNext)), { locale: "en" })]) {
    for (const course of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const due = nextDueDosesDetailed(course, query);
      expect(due.map(v => v.administration.amounts?.[0].quantity?.value)).toEqual([1, 1, 1]);
      expect(Date.parse(due[1].time) - Date.parse(due[0].time)).toBe(7 * 86400000);
    }
  }
});

it.each([
  ["Do not shake twice daily", "ห้ามเขย่าวันละ 2 ครั้ง"],
  ["Do not swallow twice daily", "ห้ามกลืนวันละ 2 ครั้ง"],
  ["Do not shake twice daily for 5 days", "ห้ามเขย่าวันละ 2 ครั้ง เป็นเวลา 5 วัน"]
])("translates the entire selected prohibition: %s", (source, translation) => {
  const parsed = parseSig(source, { locale: "en" });
  for (const row of [parsed.fhir[0], parsed.fhirNext.step![0].component![0]]) {
    expect(row.additionalInstruction?.[0]._text?.extension).toEqual(expect.arrayContaining([
      expect.objectContaining({ extension: expect.arrayContaining([
        { url: "lang", valueCode: "th" }, { url: "content", valueString: translation }
      ]) })
    ]));
  }
});

it.each(["ห้ามเขย่าวันละ 2 ครั้ง", "ห้ามเขย่าวันละ 2 ครั้ง เป็นเวลา 5 วัน"])(
  "keeps the complete localized warning through R6: %s", source => {
    const result = parseSig(source, { locale: "th" });
    for (const parsed of [result, fromFhir(JSON.parse(JSON.stringify(result.fhirNext)), { locale: "th" })]) {
      expect(parsed.longText).toContain(source);
      expect(nextDueDosesDetailed(parsed.meta.canonical.course!, query)).toEqual([]);
    }
  });

it("leaves a clinic's coded timed warning under its own wording authority", () => {
  const clause = parseSig("Do not shake twice daily", { locale: "en" }).meta.canonical.clauses[0];
  const row = clause.additionalInstructions![0];
  const coding = { system: "urn:clinic", code: "PSA" };
  const project = (i18n?: Record<string, string>) => serializeCanonicalContext({
    ...clause, additionalInstructions: [{ ...row, coding, i18n }]
  }, { includeTranslationExtensions: true }).additionalInstruction![0];
  expect(project()._text).toBeUndefined();
  expect(project({ th: "ข้อความเฉพาะคลินิก" })._text?.extension).toEqual(expect.arrayContaining([
    expect.objectContaining({ extension: expect.arrayContaining([
      { url: "lang", valueCode: "th" }, { url: "content", valueString: "ข้อความเฉพาะคลินิก" }
    ]) })
  ]));
});

it.each([
  ["Do not shake twice daily", "ห้ามเขย่าวันละ 2 ครั้ง"],
  ["Do not swallow twice daily", "ห้ามกลืนวันละ 2 ครั้ง"],
  ["Do not shake twice daily for 5 days", "ห้ามเขย่าวันละ 2 ครั้ง เป็นเวลา 5 วัน"]
])("keeps every selected prohibition argument in both languages and both wires for %s", (en, th) => {
  for (const locale of ["en", "th"] as const) {
    const result = parseSig(locale === "en" ? en : th, { locale });
    for (const source of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const input = JSON.parse(JSON.stringify(source));
      const original = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th + ".");
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(JSON.stringify(input)).toBe(original);
    }
  }
});

it.each([
  ["Do not chew or shake twice daily", "BID", "do not shake twice daily", "ห้ามเขย่าวันละ 2 ครั้ง"],
  ["Do not chew or shake daily for 5 days", "QD", "do not shake once daily for 5 days", "ห้ามเขย่าวันละครั้ง เป็นเวลา 5 วัน"],
  ["Do not crush or shake every morning", "MORN", "do not shake every morning", "ห้ามเขย่าทุกเช้า"]
])("retains the cadence on a coded second warning in %s", (source, time, en, th) => {
  const result = parseSig(source, { locale: "en" });
  const actions = result.meta.canonical.clauses[0].instructionGraph!.actions;
  expect(actions.map(action => action.polarity)).toEqual(["negate", "negate"]);
  expect(actions[1]).toMatchObject({
    polaritySource: "shared", predicate: { lemma: "shake" },
    args: expect.arrayContaining([expect.objectContaining({ role: "time", normalized: time })])
  });
  for (const row of [result.fhir[0], result.fhirNext.step![0].component![0]]) {
    expect(row.additionalInstruction?.[1].coding).toContainEqual(expect.objectContaining({
      system: "http://terminology.hl7.org/CodeSystem/v3-EntityHandling", code: "PSA"
    }));
  }
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir), toFhirR5Dosages(result.fhirNext)]) {
    const input = JSON.parse(JSON.stringify(view));
    expect(nextDueDosesDetailed(input, query)).toEqual([]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(en);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
  }
});
