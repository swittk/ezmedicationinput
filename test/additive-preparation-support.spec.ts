import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const origin = "2027-01-04T00:00:00Z";
const target = (text: string) => ({ text, coding: { system: "urn:example:site", code: text, display: text } });
const preparation = "Shake bottle before use, pour product 1-2 mL into the palm, mix with a small amount of water, " +
  "rub to form foam, clean external intimate area, then rinse with clean water after use and ";

it.each([
  { name: "independent events", source: preparation + "apply to the wound after use and apply to the scalp before use, " +
    "use in the morning. Do not douche the vagina", guarded: false, mapped: true },
  { name: "guarded support", source: preparation + "apply to the wound and apply to the scalp after use; " +
    "use in the morning only if sore. Do not douche the vagina", guarded: true, mapped: true },
  { name: "adjacent Thai support", source: "เท 2 มล. ลงบนฝ่ามือ ผสมน้ำ แล้วล้างด้วยน้ำสะอาดและทาที่แผลและทาที่หนังศีรษะ ใช้ตอนเช้า",
    guarded: false, mapped: false }
])("retains one preparation and both target sites with $name", ({ source, guarded, mapped }) => {
  const parsed = parseSig(source, mapped ? { locale: "en", siteCodeMap: {
    wound: target("wound"), scalp: target("scalp")
  } } : {});
  const saved = JSON.stringify(parsed);
  for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const input = JSON.parse(JSON.stringify(value));
    const before = JSON.stringify(input);
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.target?.text)).toEqual([undefined, "wound", "scalp", undefined]);
    expect(rows.map(row => row.amounts?.length ?? 0)).toEqual([1, 0, 0, 0]);
    expect(rows.every(row => !row.choice)).toBe(true);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions[graph.primaryOwnership!.dose!.actionIndex].predicate.lemma).toBe("pour");
    expect(graph.actions.some(action => action.predicate.lemma === "rinse")).toBe(true);
    expect(rows[3].schedule?.recurrence?.anchors).toEqual(["MORN"]);
    const due = (sore: boolean) => nextDueDoses(input, {
      orderedAt: origin, from: origin, timeZone: "UTC", eventClock: { MORN: "08:00" },
      evaluateCondition: () => sore, limit: 4
    });
    const mornings = [4, 5, 6, 7].map(day => "2027-01-0" + day + "T08:00:00+00:00");
    expect(due(true)).toEqual(mornings);
    expect(due(false)).toEqual(guarded ? [] : mornings);
    expect(JSON.stringify(input)).toBe(before);
  }
  expect(JSON.stringify(parsed)).toBe(saved);
});
