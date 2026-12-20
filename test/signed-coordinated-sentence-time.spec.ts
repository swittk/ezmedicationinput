import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const due = { from: "2026-12-20T00:00:00Z", orderedAt: "2026-12-20T00:00:00Z", timeZone: "UTC", limit: 3 };
const clinic = {
  instructionActionMap: {
    crimp: { code: "crimp", display: "Crimp", semanticClass: "manipulate" as const,
      procedural: true, acceptsAmount: true, definesDose: true,
      argumentParserConfig: { directObjectRole: "object" as const } }
  }
};
function readings(text: string, options?: Parameters<typeof parseSig>[1]) {
  const parsed = parseSig(text, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(wire => {
      const input = structuredClone(wire);
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      return { input, rows, warnings: rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.polarity === "negate") };
    });
}

it.each([
  ["Do not chew or swallow twice daily.", "chew", "swallow", "BID", "en"],
  ["Do not chew or shake twice daily.", "chew", "shake", "BID", "en"],
  ["Do not crush or crimp twice daily.", "crush", "crimp", "BID", "en"],
  ["ห้ามเคี้ยว หรือเขย่าวันละ 2 ครั้ง.", "chew", "shake", "BID", "th"]
] as const)("retains both actual warning verbs and the peer cadence: %s", (source, lead, peer, cadence, locale) => {
  const options = peer === "crimp" ? { ...clinic, locale } : { locale };
  for (const { input, rows, warnings } of readings(source, options)) {
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(input, due)).toEqual([]);
    expect(warnings.map(w => w.predicate.lemma)).toEqual([lead, peer]);
    expect(warnings[1].polaritySource).toBe("shared");
    expect(warnings[1].args.find(a => a.role === "time")?.normalized).toBe(cadence);
  }
});

it("does not let separate hard sentences share a cadence or duration", () => {
  const source = "Do not chew or shake twice daily. Do not crush or swallow once daily for 5 days.";
  for (const { input, warnings } of readings(source)) {
    expect(nextDueDosesDetailed(input, due)).toEqual([]);
    expect(warnings.map(w => w.predicate.lemma)).toEqual(["chew", "shake", "crush", "swallow"]);
    expect(warnings[1].args.find(a => a.role === "time")?.normalized).toBe("BID");
    expect(warnings[1].args.some(a => a.role === "duration")).toBe(false);
    expect(warnings[3].args.find(a => a.role === "time")?.normalized).toBe("QD");
    expect(warnings[3].args.find(a => a.role === "duration")?.quantity).toMatchObject({ value: 5, unit: "d" });
  }
});

it("keeps every distinct prescription and each preceding warning", () => {
  const chunks: string[] = [];
  for (let i = 2; i < 6; i++) chunks.push("Do not chew or shake twice daily. Take " + i + " mL daily.");
  for (const { rows, warnings } of readings(chunks.join(" "))) {
    expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity.value)).toEqual([2, 3, 4, 5]);
    expect(warnings.filter(w => w.predicate.lemma === "shake").map(w => w.args.find(a => a.role === "time")?.normalized))
      .toEqual(["BID", "BID", "BID", "BID"]);
  }
});

it("preserves both genuine positive choices independently of the warning", () => {
  for (const { rows, warnings } of readings("Do not chew or shake twice daily. Take 2 mL daily or take 3 mL at bedtime.")) {
    expect(warnings.map(w => w.predicate.lemma)).toEqual(["chew", "shake"]);
    const alternatives = rows.filter(row => row.amounts?.length);
    expect(alternatives.map(row => row.amounts?.[0].quantity.value)).toEqual([2, 3]);
    expect(alternatives[0].choice?.groupId).toBeDefined();
    expect(alternatives[1].choice?.groupId).toBe(alternatives[0].choice?.groupId);
    expect(alternatives[1].choice?.branchId).not.toBe(alternatives[0].choice?.branchId);
  }
});
