import { expect, it } from "vitest";
import {
  getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig,
  registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

function observedCalendar(source: string) {
  const original = getInstructionActionLocaleAdapter("en");
  const sites: string[] = [], held: string[] = [];
  registerInstructionActionLocaleAdapter({
    ...original,
    bodySiteObject(features) {
      const site = original.bodySiteObject!(features);
      sites.push(site);
      return site;
    },
    applyPositiveModality(text, frame, modality) {
      if (frame.predicate.lemma === "hold") held.push(source.slice(frame.span.start, frame.span.end));
      return original.applyPositiveModality(text, frame, modality);
    }
  });
  try {
    const r = parseSig(source, { locale: "en", siteCodeMap: {
      scalp: { text: "scalp", coding: { system: "urn:test:site", code: "s", display: "scalp" } }
    } });
    expect(r.meta.leftoverText).toBeFalsy();
    expect(sites.length).toBeGreaterThan(0);
    expect(held.length).toBeGreaterThan(0);
    expect(new Set(held)).toEqual(new Set(["hold the morning dose on Tuesday"]));
    return [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)].map(view =>
      importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations));
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
}

it("keeps both scalp modifiers local when a registered Action adapter sees the oral Hold", () => {
  for (const [first, ...oral] of observedCalendar("Rub into the scalp twice daily as needed Take 1 tablet " +
      "at noon and in the morning and in the evening and at bedtime on Tuesdays and Thursdays hold the morning dose on Tuesday.")) {
    expect(first.asNeeded).toBe(true);
    expect(first.target?.text).toBe("scalp");
    expect(first.schedule?.recurrence?.frequency).toBe(2);
    expect(oral.map(r => r.schedule?.recurrence?.anchors)).toEqual([["NOON"], ["MORN"], ["EVE"], ["HS"]]);
    for (const r of oral) {
      expect(r.asNeeded).toBeFalsy();
      expect(r.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(r.schedule?.recurrence?.frequency).not.toBe(2);
      const held = r.schedule?.recurrence?.anchors?.includes("MORN");
      expect(r.schedule?.recurrence?.dayOfWeek).toEqual(held ? ["thu"] : ["tue", "thu"]);
    }
  }
});

it("keeps one Wash before the selected calendar when the held morning separates", () => {
  for (const rows of observedCalendar("Wash your hands; Take 2 capsules in the morning and in the evening " +
      "and at bedtime on Tuesdays and Thursdays; hold the morning dose on Tuesday.")) {
    expect(rows.map(r => r.syntax?.instructionGraph?.actions.filter(a => a.predicate.lemma === "wash").length ?? 0))
      .toEqual([1, 0, 0]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["HS"]]);
    expect(rows.map(r => r.schedule?.recurrence?.dayOfWeek)).toEqual([["thu"], ["tue", "thu"], ["tue", "thu"]]);
    for (const r of rows) expect(r.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
  }
});
