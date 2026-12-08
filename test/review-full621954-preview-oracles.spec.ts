import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, parseSig, importCanonicalCourse, toFhirR5Dosages, formatSig,
  parseInstructionActions, realizeInstructionGraph, nextDueDosesDetailed,
  calculateTotalUnits, evaluateMedicationCondition
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = ["native", "r5", "r6"] as const;
function formOf(parsed: ReturnType<typeof parseSig>, form: typeof forms[number]) {
  return form === "native" ? parsed.meta.canonical.course!
    : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
}
const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 3
};

describe("FULL621954 complete clinical preview oracles", () => {
  it.each([
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am, then spit out",
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am, then immediately spit out",
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am or 8 pm, then spit out",
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am and 8 pm, then spit out"
  ])("binds the complete amount and seconds duration to swish in %s", source => {
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const form of forms) {
      const input = formOf(parsed, form), saved = structuredClone(input);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en"
          ? /\bswish\s+(?<![\d.])5\s*mL\b(?:(?![.;]|\btak(?:e|ing)\b|\bspit\b).)*?\bfor\s+(?<![\d.])30\s+seconds\b/iu
          : /กลั้วปาก\s*(?:ครั้งละ\s*)?(?<![\d.])5\s*มิลลิลิตร(?:(?![.;]|รับประทาน|บ้วนทิ้ง).)*?นาน\s*(?<![\d.])30\s*วินาที/u);
      }
      expect(input).toStrictEqual(saved);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("renders exactly one complete one-patch quantity in direct and public previews", () => {
    const source = "แปะ 1 แผ่น", actions = parseInstructionActions(source), actionBefore = structuredClone(actions);
    const parsed = parseSig(source), parsedBefore = structuredClone(parsed);
    expect(actions[0].args.filter(argument => argument.role === AdviceArgumentRole.Amount))
      .toMatchObject([{ quantity: { value: 1, unit: "patch" } }]);
    for (const locale of ["en", "th"]) {
      const quantity = locale === "en" ? /(?<![\d.])(\d+(?:\.\d+)?)\s*patch(?:es)?\b/giu
        : /(?<![\d.])(\d+(?:\.\d+)?)\s*แผ่น(?:แปะ)?/gu;
      const direct = realizeInstructionGraph({ sourceText: source, actions }, locale) ?? "";
      expect(Array.from(direct.matchAll(quantity), match => Number(match[1]))).toEqual([1]);
      for (const form of forms) {
        const input = formOf(parsed, form), saved = structuredClone(input);
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(Array.from(text.matchAll(quantity), match => Number(match[1]))).toEqual([1]);
        expect(input).toStrictEqual(saved);
      }
    }
    expect(actions).toStrictEqual(actionBefore);
    expect(parsed).toStrictEqual(parsedBefore);
  });

  it.each(forms)("keeps the complete 100 threshold with each call instruction in %s", form => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    for (const member of members) {
      const graph = member.syntax!.instructionGraph!, call = graph.actions.findIndex(action => action.predicate.lemma === "call");
      expect(call).toBeGreaterThanOrEqual(0);
      expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: call,
        text: expect.stringMatching(/systolic BP is over (?<![\d.])100(?!\d|\.\d)/u)
      }));
      const single = { kind: "course" as const, stages: [{ administrations: [member] }] };
      const text = formatSig(single, "long", { locale: "en", realizationMode: "normalized" });
      const guard = "(?:if|when)[^.;]*(?:systolic\\s+(?:BP|blood pressure)|SBP)[^.;]*(?:over|above|>)[^.;]*(?<![\\d.])100(?!\\d|\\.\\d)";
      expect(text).toMatch(new RegExp("(?:" + guard + "[^.;]*call the clinic|call the clinic[^.;]*" + guard + ")", "iu"));
    }
    expect(input).toStrictEqual(saved);
  });

  it.each(forms)("binds each timing option to both complete eye doses in the %s preview", form => {
    const source = "Instill 1 drop in the left eye and 2 drops in the right eye 30 minutes before or 60 minutes after breakfast";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      const options = Array.from(text.matchAll(/\(([^()]*)\)/gu), match => match[1]);
      expect(options).toHaveLength(2);
      const selectedPlans = Array.from(text.matchAll(/\(([^()]*)\)/gu));
      expect(text).toContain(locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ");
      expect(text.slice(selectedPlans[0].index! + selectedPlans[0][0].length, selectedPlans[1].index).trim())
        .toBe(locale === "en" ? "or" : "หรือ");
      for (const [index, option] of options.entries()) {
        if (locale === "en") {
          const timing = index === 0 ? "30 minutes before breakfast" : "(?:1 hour|60 minutes) after breakfast";
          expect(option).toMatch(new RegExp("\\bInstill\\s+(?<![\\d.])1\\s+drop\\s+" + timing + "\\s+in the left eye\\b", "iu"));
          expect(option).toMatch(new RegExp("\\bInstill\\s+(?<![\\d.])2\\s+drops\\s+" + timing + "\\s+in the right eye\\b", "iu"));
          expect(Array.from(option.matchAll(new RegExp("\\bInstill\\s+(?<![\\d.])1\\s+drop\\s+" + timing + "\\s+in the left eye\\b", "giu")))).toHaveLength(1);
          expect(Array.from(option.matchAll(new RegExp("\\bInstill\\s+(?<![\\d.])2\\s+drops\\s+" + timing + "\\s+in the right eye\\b", "giu")))).toHaveLength(1);
          expect(option.match(/\bInstill\b/giu)).toHaveLength(2);
        } else {
          const timing = index === 0 ? "ก่อนอาหารเช้า\\s*30\\s*นาที" : "หลังอาหารเช้า\\s*(?:1\\s*ชั่วโมง|60\\s*นาที)";
          expect(option).toMatch(new RegExp("หยอดตาซ้าย\\s*ครั้งละ\\s*(?<![\\d.])1\\s*หยด\\s*" + timing, "u"));
          expect(option).toMatch(new RegExp("หยอดตาขวา\\s*ครั้งละ\\s*(?<![\\d.])2\\s*หยด\\s*" + timing, "u"));
          expect(Array.from(option.matchAll(new RegExp("หยอดตาซ้าย\\s*ครั้งละ\\s*(?<![\\d.])1\\s*หยด\\s*" + timing, "gu")))).toHaveLength(1);
          expect(Array.from(option.matchAll(new RegExp("หยอดตาขวา\\s*ครั้งละ\\s*(?<![\\d.])2\\s*หยด\\s*" + timing, "gu")))).toHaveLength(1);
          expect(option.match(/หยอดตา/gu)).toHaveLength(2);
        }
      }
    }
    expect(input).toStrictEqual(saved);
  });

  it.each(forms)("keeps eye-pain observations distinct from generic pain for both choices in %s", form => {
    const source = "Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye.";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(4);
    for (const [index, clock] of ["07:30", "09:00"].entries()) {
      const choice = members[index].choice!;
      for (const eyePain of [false, true]) {
        const observations = { "eye pain": eyePain, pain: !eyePain };
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, observations) };
        const due = nextDueDosesDetailed(input, selected), firstDay = due.filter(dose => dose.time.startsWith("2027-01-01T"));
        expect(firstDay.map(dose => dose.time)).toEqual(Array(eyePain ? 1 : 2).fill("2027-01-01T" + clock + ":00+00:00"));
        expect(firstDay.map(dose => dose.administration.target?.coding?.[0].code))
          .toEqual(eyePain ? ["1290031003"] : ["1290031003", "1290032005"]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: eyePain ? 1 : 2, unit: "drop" });
      }
    }
    expect(input).toStrictEqual(saved);
  });
});


describe("FULL622901 complete affirmative SBP call guards", () => {
  it.each(forms)("binds the positive over-100 guard to every Call in %s", form => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    const guard = /(?:if|when)\s+(?:your\s+)?(?:systolic\s+(?:BP|blood pressure)|SBP)\s+(?:is\s+)?(?:over|above|greater\s+than|>)\s*(?<![\d.])100(?!\d|\.\d)/iu.source;
    const positive = new RegExp(guard, "iu");
    expect("If SBP is over 100, call the clinic.").toMatch(positive);
    expect("If SBP is not over 100, call the clinic.").not.toMatch(positive);
    expect("If SBP is over 1000, call the clinic.").not.toMatch(positive);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    for (const member of members) {
      const text = formatSig({ kind: "course", stages: [{ administrations: [member] }] }, "long",
        { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(new RegExp("(?:" + guard + "[^.;]*\\bcall the clinic\\b|\\bcall the clinic\\b[^.;]*" + guard + ")", "iu"));
    }
    expect(input).toStrictEqual(saved);
  });
});
