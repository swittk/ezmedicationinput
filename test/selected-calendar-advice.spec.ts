import { expect, it } from "vitest";
import { parseClauseSign, tokenize } from "../src/parser";

const regimen = "Instill 1 drop in the right eye at 06:00 and 1 drop in the left eye at 19:00. ";
const hold = "Skip the drops in the left eye on Tuesdays";
it.each([
  { text: "Arrange a ride home", registered: false },
  { text: "Stay indoors", registered: true }
])("keeps $text separate from a prohibition and the selected calendar", ({ text, registered }) => {
  const source = regimen + hold + ". Do not drive. " + text + ".";
  const siteCodeMap = registered ? {
    "left eye": { text: "left eye", coding: { code: "1290031003", display: "Custom L" } },
    "right eye": { text: "right eye", coding: { code: "1290032005", display: "Custom R" } }
  } : undefined;
  const selected = parseClauseSign(source, { locale: "en", siteCodeMap });
  expect(selected?.consumedTokenIndices).toHaveLength(tokenize(source).length);
  const members = selected?.synsem.cont.utterance?.members.map(m => m.synsem) ?? [];
  expect(members.map(m => m.head.schedule?.timeOfDay)).toEqual([["06:00:00"], ["19:00:00"]]);
  expect(members.map(m => m.cont.clinicalAdjunct?.excludedWeekdays)).toEqual([undefined, ["tue"]]);
  const v = members[1].valence;
  if (registered) expect(v.site?.coding?.display).toBe("Custom L");
  expect(v.patientInstruction?.text).toBe(hold + ". Do not drive. " + text);
  expect(v.instructions?.map(i => i.text)).toEqual([hold, "Do not drive", text]);
  expect(v.instructions?.[2].frames).toEqual([]);
  expect(v.instructionActions?.map(a => a.predicate.lemma)).toEqual(["withhold-administration", "drive"]);
  expect(v.instructionActions?.[1]).toMatchObject({
    polarity: "negate", args: [], span: { start: source.indexOf("Do not drive"), end: source.indexOf("Do not drive") + 12 }
  });
});

it("retains both independent texts after the last signed action", () => {
  const parts = [hold, "Do not drive", "Stay indoors", "Arrange a ride home"];
  const selected = parseClauseSign(regimen + parts.join(". ") + ".");
  const v = selected?.synsem.cont.utterance?.members[1].synsem.valence;
  expect(v?.patientInstruction?.text).toBe(parts.join(". "));
  expect(v?.instructions?.map(i => i.text)).toEqual(parts);
  expect(v?.instructionActions?.map(a => a.predicate.lemma)).toEqual(["withhold-administration", "drive"]);
});
