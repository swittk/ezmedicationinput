import { expect, it } from "vitest";
import { importCanonicalCourse, toFhirR5Dosages, formatSig, parseInstructionActions, parseSig, parseSigAsync } from "../src";
import { parseClauseSign } from "../src/parser";
import { AdviceArgumentRole } from "../src/types";

it.each([
  ["Pour 3 mL into a cup", "3 mL", "cup", "en"],
  ["Pour 1-2 mL into the cup", "1-2 mL", "cup", "en"],
  ["เท 3 มิลลิลิตรลงในถ้วย", "3 มิลลิลิตร", "ถ้วย", "th"]
])("selects a single measured argument and a separate destination in %s", (text, measure, vessel, locale) => {
  const { valence } = parseClauseSign(text, { locale })!.synsem;
  const destination = valence.instructionActions![0].args.find(a => a.role === AdviceArgumentRole.Destination);
  expect(destination).toBeDefined();
  expect(valence.site?.destination).toBe(destination);
  expect(valence.site?.lookupRequest).toMatchObject({ text: vessel, inputText: text });
  const parsed = parseSig(text, { locale });
  const clause = parsed.meta.canonical.clauses[0];
  const args = clause.instructionGraph!.actions[0].args;
  expect(args.map(a => a.role)).toEqual([AdviceArgumentRole.Destination, AdviceArgumentRole.Amount]);
  expect(args[0].text).toContain(vessel);
  expect(args[1].text).toBe(measure);
  expect(clause.site).toBeUndefined();
  expect(parsed.fhir[0].site).toBeUndefined();
  for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const label = formatSig(view, "long", { locale });
    expect(label.split(vessel)).toHaveLength(2);
    expect(label.split(measure)).toHaveLength(2);
    const translated = formatSig(view, "long", { locale: locale === "en" ? "th" : "en", realizationMode: "normalized" });
    expect(translated.split(locale === "en" ? "ถ้วย" : "cup")).toHaveLength(2);
  }
});

it("keeps the preparation vessel separate from the next administration and its explicit Site", () => {
  const preparation = "Shake bottle before use; pour 3 mL into a cup; ";
  const unspecified = parseSig(preparation + "apply a thin layer twice daily");
  expect(unspecified.fhir[0].site).toBeUndefined();
  expect(unspecified.fhir[0].timing?.repeat?.frequency).toBe(2);
  expect(unspecified.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(3);
  const specified = parseSig(preparation + "apply to the wound twice daily");
  expect(specified.fhir.map(d => d.site?.text).filter(Boolean)).toEqual(["wound"]);
  const palm = parseClauseSign("Pour 3 mL into the palm")!.synsem.valence.site;
  expect(palm?.destination).toBeUndefined();
  expect(palm?.actionOwner).toBeDefined();
  expect(parseSig("Pour 3 mL into the palm").fhir[0].site?.text).toBe("palm");
});

it("preserves an explicit coded Theme on the same span as an Amount", () => {
  const [frame] = parseInstructionActions("Pour 3 mL into the cup", 0, {
    instructionConceptMap: { "3 mL": { code: "clinic-sample", role: AdviceArgumentRole.Theme, display: "3 mL" } }
  });
  expect(frame.args[0]).toMatchObject({ role: AdviceArgumentRole.Theme, conceptId: "clinic-sample" });
});

it("preserves an explicit recipient sharing the destination spelling and the original request", () => {
  const source = "Pour 3 mL into a cup; apply to a cup";
  const recipient = source.lastIndexOf("cup");
  const system = "urn:clinic:sites";
  const requests: { input: string; start: number | undefined; end: number | undefined }[] = [];
  const result = parseSig(source, { siteCodeResolvers: request => {
    const { start, end } = request.range ?? {};
    requests.push({ input: request.inputText, start, end });
    return { text: "cup", coding: { system, code: start === recipient ? "recipient-cup" : "destination-cup" } };
  } });
  expect(requests).toContainEqual({ input: source, start: recipient, end: recipient + 3 });
  const r6 = structuredClone(result.fhirNext);
  for (const view of [result.meta.canonical.course!, result.fhir, r6, toFhirR5Dosages(r6)]) {
    const members = importCanonicalCourse(structuredClone(view)).stages.flatMap(stage => stage.administrations);
    const [receiver] = members.filter(member => member.target?.coding?.some(coding => coding.code === "recipient-cup"));
    expect(receiver?.target).toMatchObject({ text: "cup", coding: [{ system, code: "recipient-cup" }] });
    expect(receiver?.amounts?.[0].quantity).toMatchObject({ value: 3, unit: "mL" });
    expect(receiver?.schedule).toBeUndefined();
    const frames = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    const destination = frames.find(action => action.predicate.lemma === "pour")?.args
      .find(argument => argument.role === AdviceArgumentRole.Destination);
    const site = frames.find(action => action.predicate.lemma === "apply")?.args
      .find(argument => argument.role === AdviceArgumentRole.Site);
    expect(destination?.span?.start).toBe(source.indexOf("a cup"));
    expect(site?.span?.start).toBe(source.lastIndexOf("a cup"));
    expect(destination?.coding?.code).not.toBe("recipient-cup");
  }
});

it("keeps provisional lookups in source order and propagates resolver errors", async () => {
  const source = "Pour 3 mL into a cup; apply to the wound twice daily";
  const sites: string[] = [];
  const result = await parseSigAsync(source, { siteCodeResolvers: async request => {
    sites.push(request.text);
    return undefined;
  } });
  expect(sites).toEqual(["cup", "wound"]);
  expect(result.fhir.map(d => d.site?.text).filter(Boolean)).toEqual(["wound"]);
  const failure = new Error("site resolver failed");
  expect(() => parseSig(source, { siteCodeResolvers: () => { throw failure; } })).toThrow(failure);
});

it.each(["บนฝ่ามือ", "ที่ฝ่ามือ", "บนมือ"])("keeps the full governed Destination %s on the transfer", destination => {
  const source = "ใช้ 2 มล. เช้าเย็น เทลง" + destination + " แล้วล้างหน้า";
  const result = parseSig(source, { locale: "th" });
  expect(result.meta.leftoverText).toBeFalsy();
  expect(result.fhir[0].site).toBeUndefined();
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.syntax?.site).toBeUndefined();
    expect(member.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(["pour", "wash"]);
    const arg = actions[0].args[0];
    expect(arg).toMatchObject({ role: "destination", text: destination });
    expect(source.slice(arg.span!.start, arg.span!.end)).toBe(destination);
  }
});

it("retains the later treatment Site when transfer selects a governed anatomical phrase", () => {
  const source = "เขย่าขวดก่อนใช้ เท 2 มล. ลงบนฝ่ามือ แล้วทาที่แขนวันละ 2 ครั้ง";
  const result = parseSig(source, { locale: "th" });
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const member = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations[0];
    expect(member.syntax?.site?.text).toBe("arm");
    expect(member.schedule?.recurrence?.frequency).toBe(2);
    expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(member.syntax?.instructionGraph?.actions[1].args).toContainEqual(
      expect.objectContaining({ role: "destination", text: "บนฝ่ามือ" }));
  }
});

it.each([
  ["บนฝ่ามือ", "palm", "ฝ่ามือ"],
  ["บนมือซ้าย", "left hand", "มือซ้าย"]
])("retains the governed nominal %s as a single bilingual Destination", (text, en, th) => {
  const source = "เท 2 มล. ลง" + text;
  const result = parseSig(source, { locale: "th" });
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const destination = member.syntax!.instructionGraph!.actions[0].args.find(a => a.role === AdviceArgumentRole.Destination)!;
    expect(destination).toMatchObject({ text, normalized: en });
    expect(destination.coding?.code).toBeTruthy();
    expect(source.slice(destination.span!.start, destination.span!.end)).toBe(text);
    const english = formatSig(input, "long", { locale: "en" });
    expect(english.split(en)).toHaveLength(2);
    expect(english).not.toContain(th);
    expect(formatSig(input, "long", { locale: "th" }).split(th)).toHaveLength(2);
  }
});

it("retains a transfer Destination and handling Site without relocating the measured Use", () => {
  const source = "Use 2 mL in the morning and evening pour into a cup then wash the face";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  const r6 = JSON.parse(JSON.stringify(result.fhirNext));
  for (const view of [result.meta.canonical.course!, result.fhir, r6, toFhirR5Dosages(r6)]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    const [member] = members;
    expect(member.syntax?.site).toBeUndefined();
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(member.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(["pour", "wash"]);
    expect(actions[0].args).toMatchObject([{ role: AdviceArgumentRole.Destination, text: "a cup" }]);
    expect(actions[1].args).toMatchObject([{ role: AdviceArgumentRole.Site, text: "the face" }]);
  }
});
