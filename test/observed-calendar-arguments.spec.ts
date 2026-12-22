import { expect, it } from "vitest";
import { expectLocalScalpProcedureAndOralHold } from "./scalp-before-restricted-oral.fixture";
import {
  EventTiming, getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig,
  registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

function observedCalendarViews(source: string) {
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({
    ...original,
    bodySiteObject(features) {
      return original.bodySiteObject!(features);
    },
    applyPositiveModality(text, frame, modality) {
      return original.applyPositiveModality(text, frame, modality);
    }
  });
  try {
    const r = parseSig(source, { locale: "en", siteCodeMap: {
      scalp: { text: "scalp", coding: { system: "urn:test:site", code: "s", display: "scalp" } }
    } });
    expect(r.meta.leftoverText).toBeFalsy();
    return [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)];
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
}

it("keeps both scalp modifiers local when a registered Action adapter sees the oral Hold", () => {
  for (const view of observedCalendarViews("Rub into the scalp twice daily as needed Take 1 tablet " +
      "at noon and in the morning and in the evening and at bedtime on Tuesdays and Thursdays hold the morning dose on Tuesday."))
    expectLocalScalpProcedureAndOralHold(view, EventTiming.Morning, "s");
});

it("keeps one Wash before the selected calendar when the held morning separates", () => {
  for (const view of observedCalendarViews("Wash your hands; Take 2 capsules in the morning and in the evening " +
      "and at bedtime on Tuesdays and Thursdays; hold the morning dose on Tuesday.")) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations);
    expect(rows.map(r => r.syntax?.instructionGraph?.actions.filter(a => a.predicate.lemma === "wash").length ?? 0))
      .toEqual([1, 0, 0]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["HS"]]);
    expect(rows.map(r => r.schedule?.recurrence?.dayOfWeek)).toEqual([["thu"], ["tue", "thu"], ["tue", "thu"]]);
    for (const r of rows) expect(r.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
  }
});
