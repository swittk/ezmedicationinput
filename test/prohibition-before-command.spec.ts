import { expect, it } from "vitest";
import { fromFhir, parseSig } from "../src";

type Action = [lemma: string, negated: boolean];

function check(source: string, expected: Action[], warning: string, dose?: number) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const p of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)))]) {
    const rows = p.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? []);
    expect(rows.map(a => [a.predicate.lemma, a.polarity === "negate"])).toEqual(expected);
  }
  expect(parsed.fhir[0].additionalInstruction?.[0].text).toBe(warning);
  expect(parsed.fhir[0].asNeededBoolean).toBeUndefined();
  expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(dose);
  if (dose === undefined) expect(parsed.fhir[0].timing?.repeat).toBeUndefined();
}

it.each<[string, Action[], string]>([
  ["Do not shake the bottle. Open the cap.", [["shake", true], ["open", false]], "Do not shake the bottle"],
  ["Do not shake. Open the cap.", [["shake", true], ["open", false]], "Do not shake"],
  ["Do not shake the bottle; wash hands.", [["shake", true], ["wash", false]], "Do not shake the bottle"],
  ["Do not shake the bottle, then open the cap.", [["shake", true], ["open", false]], "Do not shake the bottle"],
  ["Do not shake the bottle for 2 days. Open the cap.", [["shake", true], ["open", false]], "Do not shake the bottle for 2 days"],
  ["Do not leave the bottle open. Open the cap.", [["leave", true], ["open", false]], "Do not leave the bottle open"],
  ["ห้ามเขย่าขวด; ล้างมือ", [["shake", true], ["wash", false]], "ห้ามเขย่าขวด"],
  ["ห้ามเขย่าขวด แล้วล้างมือ", [["shake", true], ["wash", false]], "ห้ามเขย่าขวด"],
  ["ห้ามเขย่าขวด จากนั้นล้างมือ", [["shake", true], ["wash", false]], "ห้ามเขย่าขวด"]
])("keeps a prohibition and the command after it: %s", check);

it("keeps each following command outside the prohibition", () => {
  check("Do not shake the bottle. Open the cap. Wash hands. Dry hands.",
    [["shake", true], ["open", false], ["wash", false], ["dry", false]], "Do not shake the bottle");
});

it.each(["If dizzy, do not drive. Wash hands.", "If dizzy, do not drive; wash hands."])(
  "keeps a fronted condition on the prohibition only: %s", source => {
    check(source, [["drive", true], ["wash", false]], "If dizzy, do not drive");
  });

// The opposite order and a following or preceding medication already
// have a host; the pair must not take their members or measure.
it.each<[string, Action[], string]>([
  ["Do not shake the bottle. Open the cap. Take 1 tablet daily.", [["shake", true], ["open", false]], "Do not shake the bottle"],
  ["Take 1 tablet daily. Do not shake the bottle. Open the cap.", [["shake", true], ["open", false]], "Do not shake the bottle"],
  ["Take 1 tablet daily. If dizzy, do not drive. Wash hands.", [["drive", true], ["wash", false]], "If dizzy, do not drive"]
])("keeps the medication separate: %s", (source, expected, warning) => check(source, expected, warning, 1));

it("does not extend a prohibition's own coordination to a separate command", () => {
  check("Open the cap. Do not shake the bottle.", [["open", false], ["shake", true]], "Do not shake the bottle");
  check("Do not crush or chew.", [["crush", true], ["chew", true]], "Do not crush or chew");
});
