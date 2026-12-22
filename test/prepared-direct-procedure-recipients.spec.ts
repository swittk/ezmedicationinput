import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["en", "Pour 3 mL into the palm; wash the hands and apply to the wound and apply to the scalp. Use in the evening.",
    "the hands", "EVE", undefined],
  ["en", "Pour 3 mL into the palm wash the hands and apply to the wound and apply 1 g to the scalp. Use in the morning.",
    "the hands", "MORN", 1],
  ["th", "เท 3 มิลลิลิตรลงฝ่ามือ; ล้างมือ และทาที่แผล และทาที่หนังศีรษะ. ใช้ในตอนเช้า.",
    "มือ", "MORN", undefined],
  ["th", "เท 3 มิลลิลิตรลงฝ่ามือ; ล้างมือ และทาที่แผล และทา 1 กรัมที่หนังศีรษะ. ใช้ในตอนเย็น.",
    "มือ", "EVE", 1]
] as const)("keeps the local wash and each authored application independent in %s %s",
  (locale, source, hands, anchor, scalpAmount) => {
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const rows = course.stages[0].administrations;
      expect(rows.map(row => row.target?.text)).toEqual([undefined, undefined, "wound", "scalp", undefined]);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([3, undefined, undefined, scalpAmount, undefined]);
      expect(rows[0].amounts![0].quantity?.unit).toBe("mL");
      if (scalpAmount) expect(rows[3].amounts![0].quantity?.unit).toBe("g");
      expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([undefined, undefined, undefined, undefined, [anchor]]);
      expect(rows.some(row => row.choice || row.asNeeded)).toBe(false);
      const [wash] = rows[1].syntax!.instructionGraph!.actions;
      expect(wash.predicate.lemma).toBe("wash");
      expect(wash.args).toMatchObject([{ role: "site", text: hands }]);
      expect(source.slice(wash.args[0].span!.start, wash.args[0].span!.end)).toBe(hands);
    }
  });
