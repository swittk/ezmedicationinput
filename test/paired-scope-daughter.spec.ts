import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import { parseClauseSign } from "../src/parser";

describe("paired site dose scope", () => {
  it.each([
    ["หยอดตาข้างละ 1 หยด ให้ครบทั้งสองข้าง วันละ 2 ครั้ง.", "both eyes", "drop"],
    ["หยอดหูข้างละ 1 หยด ให้ครบทั้งสองข้าง วันละ 2 ครั้ง.", "both ears", "drop"],
    ["พ่นวันละ 2 ครั้ง เข้ารูจมูกข้างละ 1 ครั้ง ให้ครบทั้งสองข้าง.", "both nostrils", "spray"],
    ["ทาบริเวณเข่าข้างละ 1 ปั๊ม ให้ครบทั้งสองข้าง วันละ 2 ครั้ง.", "both knees", "pump"]
  ])("selects a dose modifier without a second command in %s", (source, site, unit) => {
    const sign = parseClauseSign(source);
    expect(sign.synsem.head.dose).toMatchObject({ value: 1, unit, allocation: "per-target" });
    expect(sign.synsem.valence.instructionActions).toHaveLength(1);
    const evidence = sign.evidence.find(value => value.rule === "hpsg.lex.dose.paired-scope")!;
    const tokens = sign.tokens.filter(token => evidence.tokenIndices.includes(token.index));
    expect(source.slice(tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd)).toBe("ให้ครบทั้งสองข้าง");
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const first = course.stages[0].administrations[0];
      expect(first).toMatchObject({ target: { text: site }, targetCount: 2, doseAllocation: "per-target",
        amounts: [{ quantity: { value: 1, unit } }], schedule: { recurrence: { frequency: 2, period: 1, periodUnit: "d" } } });
      expect(first.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "give")).toBeFalsy();
      expect(first.schedule?.recurrence?.count).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).not.toContain("then give");
      expect(en).not.toContain("ครบ");
      expect(calculateTotalUnits({ dosage: course, durationValue: 2, durationUnit: "d",
        orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(8);
    }
  });

  it.each([
    ["ให้", "check", "Check", "ครบทั้งสองข้าง"],
    ["ให้", "give", "Observe", "ครบทั้งสองข้าง"],
    ["ให้ครบ", "record", "Record", "ทั้งสองข้าง"]
  ])("preserves the supplied %s predicate %s even with a plain Object", (word, code, display, text) => {
    const source = "หยอดตาข้างละ 1 หยด ให้ครบทั้งสองข้าง วันละ 2 ครั้ง";
    const options = { instructionActionMap: { [word]: { code, display } } };
    const sign = parseClauseSign(source, options);
    expect(sign.evidence.some(value => value.rule === "hpsg.lex.dose.paired-scope")).toBe(false);
    const parsed = parseSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const first = importCanonicalCourse(input).stages[0].administrations[0];
      expect(first.syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: code, display }, args: [{ role: "object", text }], sourceText: "ให้ครบทั้งสองข้าง"
      }]);
    }
  });

  it.each(["ให้ครบทั้งสองข้าง", "ให้ ครบ ทั้ง สอง ข้าง"])(
    "retains a complete configured bare action for the original surface %s", alias => {
      const source = "หยอดตาข้างละ 1 หยด ให้ครบทั้งสองข้าง วันละ 2 ครั้ง";
      const options = { instructionActionMap: { record: { code: "record", display: "Record",
        localeAliases: { th: [alias] } } } };
      const sign = parseClauseSign(source, options);
      expect(sign.evidence.some(value => value.rule === "hpsg.lex.dose.paired-scope")).toBe(false);
      expect(sign.synsem.valence.instructionActions?.[1]).toMatchObject({
        predicate: { lemma: "record" }, args: [], sourceText: "ให้ครบทั้งสองข้าง"
      });
      const parsed = parseSig(source, options);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const first = importCanonicalCourse(input).stages[0].administrations[0];
        expect(first.syntax?.instructionGraph?.actions).toMatchObject([{
          predicate: { lemma: "record" }, args: [], sourceText: "ให้ครบทั้งสองข้าง"
        }]);
      }
    });

  it("leaves the Event or a separate Stop outside the modifier", () => {
    const eye = parseSig("หยอดตาข้างละ 1 หยด ให้ครบทั้งสองข้างก่อนนอน");
    expect(eye.meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual(["HS"]);
    const gel = parseSig("ทาบริเวณเข่าข้างละ 1 ปั๊ม ให้ครบทั้งสองข้าง วันละ 2 ครั้ง แล้วหยุด");
    const actions = gel.meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.predicate.lemma)).toEqual(["stop"]);
  });

  it.each([
    "ทาบริเวณเข่าข้างละ 1 ปั๊ม ให้ครบทั้งสองข้าง วันละ 2 ครั้ง แล้วหยุด.",
    "ทาบริเวณเข่าข้างละ 1 ปั๊ม ให้ครบทั้งสองข้าง วันละ 2 ครั้ง. หยุด.",
    "Take 1 tablet twice daily then stop."
  ])("retains a terminal Stop without introducing a treatment duration: %s", source => {
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!,
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
      const [stage] = importCanonicalCourse(view).stages;
      expect(stage.administrations).toHaveLength(1);
      const [row] = stage.administrations;
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(row.schedule?.course).toBeUndefined();
      const graph = row.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.semanticClass)).toEqual(["stop"]);
      expect(graph?.actions[0].args).toEqual([]);
      expect(graph?.relations?.find(relation => relation.kind === "then"))
        .toMatchObject({ administrationSource: true, toActionIndex: 0 });
      expect(row.syntax?.leftovers).toEqual([]);
    }
  });

  it("retains a genuine Give and refuses to distribute a unilateral dose", () => {
    const give = parseSig("หยอดตาข้างละ 1 หยด แล้วให้ 1 เม็ด วันละ 2 ครั้ง.");
    const members = give.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0]).toMatchObject({ target: { text: "both eyes" }, targetCount: 2,
      doseAllocation: "per-target", amounts: [{ quantity: { value: 1, unit: "drop" } }] });
    expect(give.fhir[0].timing?.repeat).toBeUndefined();
    expect(give.fhir[1].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const one = parseClauseSign("หยอดตาซ้าย 1 หยด ให้ครบทั้งสองข้าง วันละ 2 ครั้ง.");
    expect(one.synsem.head.dose?.allocation).toBeUndefined();
    expect(one.synsem.valence.instructionActions?.some(frame => frame.predicate.lemma === "give")).toBe(true);
  });

  it("keeps one per-nostril amount before an independent duration", () => {
    const source = "พ่นเข้ารูจมูกข้างละ 2 ครั้ง ให้ครบทั้งสองข้าง 3 วัน";
    const parsed = parseSig(source);
    for (const row of [parsed.fhir[0], parsed.fhirNext.step![0].component[0]]) {
      expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 3, code: "d" });
      expect(row.timing?.repeat?.count).toBeUndefined();
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2 });
    }
    expect(parseClauseSign(source).synsem.head.dose?.allocation).toBe("per-target");
  });

  it("keeps both explicit Events after the paired marker", () => {
    const parsed = parseSig("หยอดตาข้างละ 1 หยด ให้ครบทั้งสองข้าง เช้า เย็น");
    expect(parsed.fhir[0].timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    expect(parsed.fhirNext.step![0].component[0].timing?.repeat?.when).toEqual(["MORN", "EVE"]);
  });

  it("keeps the following authored dose and refuses a longer opaque object", () => {
    const head = "หยอดตาข้างละ 1 หยด ให้ครบทั้งสองข้าง";
    const parsed = parseSig(head + " แล้วให้ 1 เม็ด วันละ 2 ครั้ง");
    expect(parsed.fhir).toHaveLength(2);
    expect(parsed.fhir[1].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.fhir[1].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    for (const source of [head + " ของขวด", "ทาบริเวณเข่าข้างละ 1 กรัม ให้ครบทั้งสองข้าง วันละ 2 ครั้ง"]) {
      const sign = parseClauseSign(source);
      expect(sign.evidence.some(value => value.rule === "hpsg.lex.dose.paired-scope")).toBe(false);
    }
  });
});
