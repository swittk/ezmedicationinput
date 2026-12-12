import { expect, it } from "vitest";
import {
  getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages
} from "../src";

function rows(source: string) {
  const result = parseSig(source, { locale: "en" });
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(s => s.administrations));
}

function checkEyes(link: string) {
  const text = ["Instill 1 drop in the right eye every morning", "instill 2 drops in the left eye at bedtime",
    "instill 1 drop in both eyes at noon"].join(" " + link + " ") + ". Hold the morning dose on Tuesday.";
  for (const members of rows(text)) {
    expect(members.map(m => [m.amounts?.[0].quantity.value, m.amounts?.[0].quantity.unit, m.target?.text,
      m.schedule?.recurrence?.anchors, m.excludedWeekdays ?? []])).toEqual([
      [1, "drop", "right eye", ["MORN"], ["tue"]],
      [2, "drop", "left eye", ["HS"], []],
      [1, "drop", "both eyes", ["NOON"], []]
    ]);
    expect(members[0].schedule?.recurrence?.dayOfWeek).toEqual(["mon", "wed", "thu", "fri", "sat", "sun"]);
    expect(members.slice(1).every(m => !m.schedule?.recurrence?.dayOfWeek?.length)).toBe(true);
    if (link === "or") {
      expect(members.every(m => m.choice?.groupId && m.choice.groupId === members[0].choice?.groupId)).toBe(true);
      expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(3);
    } else expect(members.some(m => m.choice)).toBe(false);
  }
}

it.each(["and", "or"])("keeps the actual eye, amount and targeted weekday with %s", checkEyes);

it("retains independent sites and amounts when an Action adapter observes the hold", () => {
  const adapter = getInstructionActionLocaleAdapter("en");
  const seen: string[] = [];
  registerInstructionActionLocaleAdapter({ ...adapter, applyPositiveModality(text, frame, modality) {
    if (frame.predicate.lemma === "hold") seen.push(text);
    return adapter.applyPositiveModality(text, frame, modality);
  } });
  try {
    checkEyes("or");
    expect(seen).toContain("Hold the morning dose on Tuesday");
  } finally {
    registerInstructionActionLocaleAdapter(adapter);
  }
});

it("binds the indication to its own scheduled application", () => {
  for (const members of rows("Apply to the wound every morning or apply to the scalp at bedtime as needed " +
      "or apply to the arm at noon")) {
    expect(members.map(m => [m.target?.text, !!m.asNeeded, m.schedule?.recurrence?.anchors])).toEqual([
      ["wound", false, ["MORN"]], ["scalp", true, ["HS"]], ["arm", false, ["NOON"]]
    ]);
    expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(3);
  }
});

it("keeps two separately indicated amounts outside the fixed noon and morning administrations", () => {
  for (const members of rows("Take 1 tablet every morning and 2 tablets at bedtime as needed and " +
      "1 tablet at noon and 1 tablet every evening as needed")) {
    expect(members.map(m => [m.amounts?.[0].quantity.value, !!m.asNeeded, m.schedule?.recurrence?.anchors])).toEqual([
      [1, false, ["MORN"]], [2, true, ["HS"]], [1, false, ["NOON"]], [1, true, ["EVE"]]
    ]);
  }
});
