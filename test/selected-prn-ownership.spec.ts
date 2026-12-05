import { describe, expect, it } from "vitest";
import {
  formatSig, importCanonicalCourse, parseSig, parseSigAsync, projectCanonicalCourse,
  toFhirR5Dosages, type ParseOptions, type PrnReasonLookupRequest
} from "../src";
import { parseClauseState } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { applyPrnReasonCoding, applyPrnReasonCodingAsync } from "../src/prn-reason-coding";

const triggerUrl = "urn:ezmedicationinput:StructureDefinition:medication-prn-trigger-phase";
const providerCoding = { system: "urn:clinic:symptom", code: "clinic-migraine", display: "Clinic migraine" };
const providerDefinition = {
  text: "migraine", coding: providerCoding,
  i18n: { en: "migraine", th: "ไมเกรนของคลินิก" }
};

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

function reasonRequest(text: string, start: number, inputText: string, triggerPhase?: "onset"): PrnReasonLookupRequest {
  return {
    originalText: text, text, normalized: text, canonical: text, triggerPhase,
    isProbe: false, inputText, sourceText: text, range: { start, end: start + text.length }
  };
}

describe("selected PRN indication ownership", () => {
  it.each([
    { async: false, reversed: false }, { async: false, reversed: true },
    { async: true, reversed: false }, { async: true, reversed: true }
  ])("equal indication wording keeps its own phase and source ($async, $reversed)", async fixture => {
    const source = "migraine or migraine";
    const onset = reasonRequest("migraine", 0, source, "onset");
    const ordinary = reasonRequest("migraine", 12, source);
    const requests = fixture.reversed ? [ordinary, onset] : [onset, ordinary];
    const state = new ParserState(source, []);
    state.prnReasonLookupRequests = requests;
    const received: PrnReasonLookupRequest[] = [];
    const resolve = (request: PrnReasonLookupRequest) => {
      received.push(request);
      return providerDefinition;
    };
    const before = JSON.stringify(requests);
    if (fixture.async) await applyPrnReasonCodingAsync(state, { prnReasonResolvers: async request => resolve(request) });
    else applyPrnReasonCoding(state, { prnReasonResolvers: resolve });
    expect(received).toEqual(requests);
    expect(received.map(request => source.slice(request.range!.start, request.range!.end)))
      .toEqual(["migraine", "migraine"]);
    expect(state.asNeededReasons?.map(reason => ({ text: reason.text, phase: reason.triggerPhase, coding: reason.coding })))
      .toEqual(requests.map(request => ({ text: "migraine", phase: request.triggerPhase,
        coding: { ...providerCoding, i18n: providerDefinition.i18n } })));
    expect(JSON.stringify(requests)).toBe(before);
  });

  it.each([false, true])("public provider resolution retains the selected onset in every view (async=%s)", async asyncMode => {
    const source = "Take 1 tablet at onset of migraine";
    const received: PrnReasonLookupRequest[] = [];
    const resolve = (request: PrnReasonLookupRequest) => {
      received.push(request);
      return providerDefinition;
    };
    const options: ParseOptions = { prnReasonResolvers: asyncMode ? async request => resolve(request) : resolve };
    const parsed = asyncMode ? await parseSigAsync(source, options) : parseSig(source, options);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      text: "migraine", triggerPhase: "onset",
      range: { start: source.indexOf("migraine"), end: source.length }
    });
    expect(parsed.meta.canonical.clauses[0].prn?.reason).toMatchObject({
      text: "migraine", triggerPhase: "onset", coding: providerCoding
    });
    for (const input of views(parsed)) {
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      const reasons = projected.fhirNext.step[0].component[0].asNeededFor!;
      expect(reasons).toHaveLength(1);
      expect(reasons[0].coding).toContainEqual(expect.objectContaining(providerCoding));
      expect(reasons[0].extension).toContainEqual({ url: triggerUrl, valueCode: "onset" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("at onset of migraine");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เมื่อเริ่มไมเกรนของคลินิก");
    }
  });

  it.each([false, true])("direct single-request resolution keeps a selected onset (async=%s)", async asyncMode => {
    const state = parseClauseState("Take 1 tablet at onset of migraine");
    const request = state.prnReasonLookupRequest!;
    expect(request.triggerPhase).toBe("onset");
    state.prnReasonLookupRequests = undefined;
    state.asNeededReasons = undefined;
    const received: PrnReasonLookupRequest[] = [];
    const resolve = (selected: PrnReasonLookupRequest) => {
      received.push(selected);
      return providerDefinition;
    };
    if (asyncMode) await applyPrnReasonCodingAsync(state, { prnReasonResolvers: async selected => resolve(selected) });
    else applyPrnReasonCoding(state, { prnReasonResolvers: resolve });
    expect(received).toEqual([request]);
    expect(state.primaryClause.prn?.reason).toMatchObject({
      text: "migraine", triggerPhase: "onset", coding: providerCoding
    });
  });

  it.each([false, true])("an unresolved selected indication remains whole at the single-request entry (async=%s)", async asyncMode => {
    const text = "hot or cold sensation";
    const state = new ParserState(text, []);
    state.asNeededReason = text;
    state.prnReasonLookupRequest = reasonRequest(text, 0, text);
    const received: PrnReasonLookupRequest[] = [];
    const resolve = (selected: PrnReasonLookupRequest) => { received.push(selected); return undefined; };
    if (asyncMode) await applyPrnReasonCodingAsync(state, { prnReasonResolvers: async selected => resolve(selected) });
    else applyPrnReasonCoding(state, { prnReasonResolvers: resolve });
    expect(received).toEqual([state.prnReasonLookupRequest]);
    expect(state.asNeededReason).toBe(text);
    expect(state.asNeededReasonCoding).toBeUndefined();
    expect(state.asNeededReasons).toBeUndefined();
  });

  it.each([
    { reversed: false, ordinary: "headache", code: "25064002", thai: "ใช้เมื่อปวดศีรษะ" },
    { reversed: true, ordinary: "headache", code: "25064002", thai: "ใช้เมื่อปวดศีรษะ" },
    { reversed: false, ordinary: "migraine", code: "37796009", thai: "ใช้เมื่อมีอาการไมเกรน" },
    { reversed: true, ordinary: "migraine", code: "37796009", thai: "ใช้เมื่อมีอาการไมเกรน" }
  ])("mixed onset and ordinary reasons retain their own phase from source ($ordinary, $reversed)", fixture => {
    const ordinaryPhrase = "as needed for " + fixture.ordinary;
    const phrase = fixture.reversed ? ordinaryPhrase + " or at onset of migraine"
      : "at onset of migraine or " + ordinaryPhrase;
    const parsed = parseSig("Take 1 tablet " + phrase);
    const onset = { text: "migraine", code: "37796009", phase: "onset" };
    const ordinary = { text: fixture.ordinary, code: fixture.code, phase: undefined };
    const expected = fixture.reversed ? [ordinary, onset] : [onset, ordinary];
    for (const input of views(parsed)) {
      const reasons = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor!;
      expect(reasons.map(reason => ({
        text: reason.text, code: reason.coding?.[0].code,
        phase: reason.extension?.find(extension => extension.url === triggerUrl)?.valueCode
      }))).toEqual(expected);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(phrase);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(fixture.reversed
        ? fixture.thai + "หรือเมื่อเริ่มมีอาการไมเกรน"
        : "เมื่อเริ่มมีอาการไมเกรนหรือ" + fixture.thai);
    }
  });

  it("preserves independent reason text translations on fresh R5 and R6 imports", () => {
    const textElement = { extension: [{
      url: "http://hl7.org/fhir/StructureDefinition/translation",
      extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString: "ไมเกรนของคลินิก" }]
    }] };
    const row = {
      asNeeded: true, asNeededFor: [{
        text: "migraine", _text: textElement, coding: [providerCoding],
        extension: [{ url: triggerUrl, valueCode: "onset" }]
      }],
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
    };
    for (const input of [row, { step: [{ component: [row] }] }]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const projection = projectCanonicalCourse(course);
      const reasons = projection.fhirNext.step[0].component[0].asNeededFor!;
      expect(reasons).toHaveLength(1);
      expect(reasons[0]._text).toMatchObject(textElement);
      expect(reasons[0].coding).toContainEqual(expect.objectContaining(providerCoding));
      expect(reasons[0].extension).toContainEqual({ url: triggerUrl, valueCode: "onset" });
      for (const view of [course, projection.fhir, projection.fhirNext]) {
        expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("เมื่อเริ่มไมเกรนของคลินิก");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
