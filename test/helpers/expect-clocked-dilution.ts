import { expect } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses } from "../../src";

function currentLabel(label: string, source: string, prefix: string, separator: string) {
  if (!label.startsWith(prefix)) return label;
  const boundary = label.indexOf(separator);
  expect(boundary).toBeGreaterThan(prefix.length);
  expect(label.slice(boundary + separator.length)).toBe(source);
  return label.slice(prefix.length, boundary);
}

export function expectClockedDilution(
  input: Parameters<typeof importCanonicalCourse>[0], source: string
) {
  const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
  expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
  expect(rows.some(row => row.schedule?.recurrence || row.schedule?.explicitEvents?.length)).toBe(false);
  const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
  expect(actions.map(action => action.predicate.lemma)).toEqual(["dilute"]);
  expect(actions[0].args).toContainEqual(expect.objectContaining({
    role: "amount", quantity: { value: 1, unit: "mL" }
  }));
  expect(actions[0].args).toContainEqual(expect.objectContaining({
    role: "time", text: "08:00", normalized: "08:00:00", span: { start: 15, end: 20 }
  }));

  const authoredExclamation = source.endsWith("!");
  for (const [locale, text, prefix, separator] of [
    ["en", "Dilute 1 mL at 08:00:00", "Current: ", "; original directions: "],
    ["th", "เจือจาง 1 มิลลิลิตร เวลา 08:00:00", "ปัจจุบัน: ", "; ข้อความเดิม: "]
  ] as const) {
    const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
    const allowed = authoredExclamation ? [text + ".", text + "!", text + "; !"] : [text + "."];
    expect(allowed).toContain(currentLabel(label, source, prefix, separator));
  }

  const from = "2027-01-01T00:00:00Z";
  expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", limit: 4 })).toEqual([]);
}
