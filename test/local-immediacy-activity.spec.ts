import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";
import { parseClauseSign } from "../src/parser";
import { selectedActionOrigin } from "../src/hpsg/action-binding";

const bilingual = "Take 1 tablet orally twice daily after breakfast and dinner. " +
  "กินหลังอาหารทันที ดื่มน้ำตามมากๆ ไม่ควรนอนราบทันทีหลังกินยา กินต่อเนื่องจนหมด";

describe("local immediacy beside a governed procedural Activity", () => {
  it.each(["Should not lie down immediately after taking medication", "ไม่ควรนอนราบทันทีหลังกินยา", bilingual])(
    "gives the selected Activity its After without governing the local immediacy: %s", source => {
      const parsed = parseSig(source), original = JSON.stringify(parsed);
      if (source === bilingual) {
        const selected = parseClauseSign(source)!.synsem;
        const owner = selected.head.dose!.actionBinding!.frame;
        const refinement = selected.valence.temporal!.eventAnchors!.find(anchor => anchor.administration?.refines)!;
        expect(refinement.administration!.refines).toEqual(selectedActionOrigin(owner).span);
        const referringHead = selected.valence.instructionActions!.find(action =>
          selectedActionOrigin(action).span.start === refinement.administration!.head.start &&
          selectedActionOrigin(action).span.end === refinement.administration!.head.end)!;
        expect(referringHead).toBeDefined();
        expect(referringHead.args.some(argument => argument.role === AdviceArgumentRole.Time)).toBe(false);
        expect(selectedActionOrigin(referringHead).args.filter(argument => argument.role === AdviceArgumentRole.Time)
          .map(argument => argument.normalized)).toEqual(["C", "IMD"]);
        expect(selected.head.schedule).toMatchObject({ when: ["PCM", "PCV"], offset: 0 });
      }
      for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        const lie = actions.find(action => action.predicate.lemma === "lie-down")!;
        expect(lie).toMatchObject({ polarity: "negate", modality: "should", relation: "after" });
        const time = lie.args.find(arg => arg.role === AdviceArgumentRole.Time);
        const activity = lie.args.find(arg => arg.role === AdviceArgumentRole.Activity);
        expect(time?.conceptId).toBe("immediacy");
        expect(time?.relation).toBeUndefined();
        expect(activity).toMatchObject({ conceptId: "medication-administration", relation: "after" });
        expect(lie.args.some(arg => arg.role === AdviceArgumentRole.Duration)).toBe(false);
        const rows = projectCanonicalCourse(course).fhir;
        expect(rows.every(row => !(row.timing?.repeat?.when ?? []).includes("IMD"))).toBe(true);
        if (source !== bilingual) expect(rows.every(row => !row.doseAndRate?.length && !row.timing)).toBe(true);
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(english).toContain("Should not lie down immediately after taking medication");
        expect(english).not.toContain("after immediately");
        expect(lie.sourceText).toContain(source === bilingual ? "ไม่ควรนอนราบทันทีหลังกินยา" : source);
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(original);
    });

  it.each(["Do not eat for 30 minutes after taking medication", "Do not lie down for 30 minutes after taking medication"])(
    "keeps elapsed precaution duration separate from its Activity: %s", source => {
      const parsed = parseSig(source), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const actions = course.stages.flatMap(stage => stage.administrations)
          .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        const precaution = actions.find(action => action.polarity === "negate")!;
        const duration = precaution.args.find(arg => arg.role === AdviceArgumentRole.Duration);
        expect(duration?.quantity).toMatchObject({ value: 30, unit: "min" });
        expect(duration?.relation).not.toBe("after");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("for 30 minutes after taking medication");
        expect(projectCanonicalCourse(course).fhir.every(row => !row.doseAndRate?.length && !row.timing)).toBe(true);
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(original);
    });
});
