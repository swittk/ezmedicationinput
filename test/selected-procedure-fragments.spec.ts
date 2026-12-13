import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };
const lead = "Take 1 tablet now, retake 2 tablets ";
const thai = "กิน 1 เม็ดทันที, retake 2 เม็ด ";

it.each([
  [lead + "every 8 hours; then stop", "; then"],
  [lead + "at bedtime; then stop", "; then"],
  [lead + "at 18:00; then stop", "; then"],
  [lead + "30 minutes before meals; then stop", "; then"],
  [lead + "every 8 hours for 2 days; then stop", "; then"],
  [lead + "every 8 hours, max 3 doses per day then stop", "then"],
  [lead + "every 8 hours, max 3 doses per day; then stop", "; then"],
  [lead + "max 3 doses per day, every 8 hours, then stop", ", then"],
  [thai + "ทุก 8 ชั่วโมง, ไม่เกิน 3 ครั้งต่อวัน แล้วหยุด", "แล้ว"],
  [thai + "ทุก 8 ชั่วโมง, ไม่เกิน 3 ครั้งต่อวัน, แล้วหยุด", ", แล้ว"]
])("keeps the action link without projecting cadence delimiters as advice in %s", (source, connector) => {
  const p = parseSig(source, { instructionActionMap: { retake } });
  for (const view of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)),
    structuredClone(p.fhirNext)]) {
    const stages = importCanonicalCourse(view).stages;
    const rows = stages[stages.length - 1].administrations;
    const follow = rows[rows.length - 1], graph = follow.syntax?.instructionGraph;
    expect(follow.patientInstruction).toBe(source.startsWith(thai)
      ? "retake 2 เม็ด; แล้วหยุด" : "retake 2 tablets; then stop");
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["retry", "stop"]);
    expect(graph?.connectorSpans?.map(span => span.text)).toEqual([connector]);
    const english = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const translated = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(english.match(/retake/gi)).toHaveLength(1);
    expect(english.match(/stop/gi)).toHaveLength(1);
    expect(translated.match(/retake/gi)).toHaveLength(1);
    expect(translated.match(/หยุด/g)).toHaveLength(1);
  }
});
