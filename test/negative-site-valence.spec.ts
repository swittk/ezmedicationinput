import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("selected site exclusion", () => {
  it.each([
    ["Apply 1 g around wound, not into wound, once daily", "around wound", "into", "wound", "apply", "ห้ามทาเข้าไปในแผล"],
    ["Apply 1 g to skin twice daily, not to eyes", "skin", "to", "eyes", "apply", "ห้ามทาไปยังตา"],
    ["Instill 1 drop into left eye, not into right eye", "left eye", "into", "right eye", "instill", "ห้ามหยอดเข้าไปในตาขวา"]
  ])("selects an affirmative target and a separate omitted verb in %s",
    (source, target, relation, prohibited, predicate, thai) => {
      const sign = parseClauseSign(source);
      const actions = sign.synsem.valence.instructionActions!;
      expect(actions).toHaveLength(2);
      const [positive, negative] = actions;
      expect(positive.predicate.lemma).toBe(predicate);
      expect(positive.span.end).toBeLessThanOrEqual(source.indexOf(","));
      expect(negative).toMatchObject({
        polarity: "negate", predicate: { lemma: predicate }, relation,
        args: [{ role: "site", relation, text: prohibited }]
      });
      expect(source.slice(negative.span.start, negative.span.end)).toBe("not " + relation + " " + prohibited);
      const span = negative.args[0].span!;
      expect(source.slice(span.start, span.end)).toBe(prohibited);
      const parsed = parseSig(source);
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input);
        expect(course.stages[0].administrations).toHaveLength(1);
        expect(course.stages[0].administrations[0]).toMatchObject({
          target: { text: target }, amounts: [{ quantity: { value: 1 } }]
        });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.split("Do not " + predicate + " " + relation + " " + prohibited)).toHaveLength(2);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).replace(/\s/gu, "").split(thai)).toHaveLength(2);
      }
    });

  it.each(["", "."])("keeps the Manner, daily frequency and separate wound exclusion with ending %j", ending => {
    const parsed = parseSig("Apply thin film around wound, not into wound, once daily" + ending);
    expect(parsed.meta.leftoverText?.trim() || "").toBe("");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        target: { text: "around wound" },
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: "d" } }
      });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Apply a thin layer once daily around the wound. Do not apply into wound.");
    }
  });

  it("preserves a second exclusion and a subsequent independent action", () => {
    const source = "Apply around wound, not into wound, and not to eyes";
    const actions = parseClauseSign(source).synsem.valence.instructionActions!;
    expect(actions.filter(action => action.polarity === "negate").map(action => action.args[0].text))
      .toEqual(["wound", "eyes"]);
    const separate = parseClauseSign("Apply to skin, not to eyes, then wash hands");
    const members = separate.synsem.cont.utterance?.members ?? [separate];
    const predicates: string[] = [];
    for (const member of members) for (const frame of member.synsem.valence.instructionActions ?? [])
      predicates.push(frame.predicate.lemma);
    expect(predicates).toEqual(["apply", "apply", "wash"]);
  });

  it.each([
    "Apply twice daily, not into wound",
    "Do not apply around wound, not into wound",
    "Apply a thin film to face, not twice a day",
    "Take 1 tablet daily, not into wound",
    "Apply to skin, do not apply to eyes"
  ])("does not supply a verb without a licensed antecedent in %s", source => {
    expect(parseClauseSign(source).evidence.some(e => e.rule === "hpsg.cx.instruction-site-ellipsis")).toBe(false);
  });
});
