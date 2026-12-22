import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { connectorLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { siteLexicalRule } from "../src/hpsg/rules/site-rules";
import { eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { UNIFY_ADJACENT, UTTERANCE_RULE, EVENT_CONSTITUENT_PHRASE_RULE } from "../src/hpsg/clause-parser";
import { registeredNativeDaughter } from "../src/hpsg/daughter-relation";
import { joinLinkedOperands } from "../src/hpsg/closed-native-product";
import type { HpsgSign } from "../src/hpsg/signature";

const prep = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water after use";
const targets = ["wound", "scalp", "arm", "neck", "leg", "hand", "face", "chest"];

function applications(expected: readonly string[]) {
  return expected.map(site => "apply to the " + site).join(" and ") + " after use";
}

function actual<T>(selected: T | undefined, label: string): T {
  if (!selected) throw new Error("Missing original " + label);
  return selected;
}

function wideReading(expected: string[]) {
  const input = applications(expected);
  const context = eventContext(tokenize(input), undefined, { locale: "en" }, input);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const methods = methodLexicalRule(), sites = siteLexicalRule(), connectors = connectorLexicalRule();
  const arms: HpsgSign[] = [], edges: HpsgSign[] = [];
  let at = 0;
  for (const target of expected) {
    const head = actual(methods.match(context, at).find(sign => sign.synsem.head.method?.headClass === "administration"), "Apply head");
    const site = actual(sites.match(context, head.span.end).find(sign => sign.synsem.valence.site?.text === target), "Site");
    const arm = actual(registeredNativeDaughter(UNIFY_ADJACENT, context, head, site), "local Apply Site");
    arms.push(arm);
    at = arm.span.end;
    if (arms.length === expected.length) break;
    const edge = actual(connectors.match(context, at).find(sign =>
      sign.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
      !sign.synsem.cont.coordinationMarker.implicit), "authored conjunction");
    edges.push(edge);
    at = edge.span.end;
  }

  const body = actual(joinLinkedOperands(arms, () => "coordination", (left, index, right) => {
    const marked = actual(registeredNativeDaughter(UTTERANCE_RULE, context, edges[index - 1], right), "marked Apply Site");
    return registeredNativeDaughter(UTTERANCE_RULE, context, left, marked);
  }), "closed Apply conjunction");

  const events = eventConstituentLexicalRule();
  const direction = actual(events.match(context, at).find(sign => sign.synsem.cont.eventSyntax?.kind === "head"), "After");
  const use = actual(events.match(context, direction.span.end).find(sign =>
    sign.span.end === context.limit && sign.synsem.cont.eventSyntax?.kind === "nominal"), "use activity");
  const event = actual(registeredNativeDaughter(EVENT_CONSTITUENT_PHRASE_RULE, context, direction, use), "After-use Event");

  // Verify that the original whole-conjunction receiver can share the single
  // Event; this is a capability, not a required choice in an ambiguous preview.
  const raw = actual(UTTERANCE_RULE.combine(context, body, event), "registered shared Event");
  const compiled = actual(registeredNativeDaughter(UTTERANCE_RULE, context, body, event), "compiled shared Event");
  const source = actual(event.synsem.cont.eventSelections?.[0], "single Event source");
  for (const reading of [raw, compiled]) {
    expect(reading.consumedTokenIndices).toHaveLength(context.limit);
    const members = actual(reading.synsem.cont.utterance, "shared Event application program").members;
    expect(members.map(member => member.synsem.valence.site?.text)).toEqual(expected);
    for (const member of members) {
      expect(member.choice).toBeUndefined();
      expect(member.synsem.head.dose).toBeUndefined();
      expect(member.synsem.head.schedule?.activityTiming).toMatchObject([{ relation: "after", activity: { text: "use" } }]);
      expect(member.synsem.cont.eventSelections?.some(selection => selection.representation === "schedule" &&
        selection.source.start === source.source.start && selection.source.end === source.source.end)).toBe(true);
    }
  }
}

function preview(expected: string[], dayparts?: string[]) {
  const input = prep + " and " + applications(expected) + "; use" +
    (dayparts ? " in the morning in the evening" : "") + ". Do not douche the vagina";
  const parsed = parseSig(input, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.fhir.flatMap(row => row.site?.text ? [row.site.text] : [])).toEqual(expected);

  const scopes = [];
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(expected.length + 2);
    const [prepared, ...recipients] = members;
    const support = recipients.pop()!;
    expect(prepared.amounts).toMatchObject([{ range: { low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } } }]);
    expect(prepared.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma))
      .toEqual(["shake", "pour", "mix", "rub", "clean", "rinse"]);
    expect(recipients.map(row => row.target?.text)).toEqual(expected);
    for (const recipient of recipients) {
      expect(recipient.amounts).toBeUndefined();
      expect(recipient.asNeeded).toBeFalsy();
      expect(recipient.choice).toBeUndefined();
      expect(recipient.schedule?.recurrence?.anchors).toBeUndefined();
    }
    scopes.push(recipients.map(row => row.schedule?.recurrence?.activityTiming?.map(timing =>
      [timing.relation, timing.activity.text]) ?? []));
    expect(support.amounts ?? []).toEqual([]);
    expect(support.asNeeded).toBeFalsy();
    expect(support.choice).toBeUndefined();
    if (!dayparts) expect(support.schedule).toBeUndefined();
    expect(support.schedule?.recurrence?.anchors).toEqual(dayparts);
    expect(support.schedule?.recurrence?.activityTiming).toBeUndefined();
    expect(support.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "douche" }, polarity: "negate" }
    ]);
    expect(nextDueDoses(view, {
      orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3,
      eventClock: { MORN: "08:00", EVE: "20:00" }
    })).toEqual(dayparts ? [
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00", "2027-01-05T08:00:00+00:00"
    ] : []);
  }
  // The single trailing Event can attach to the final application or to the conjunction.
  // The separately authored Use does not disambiguate that attachment.
  const after = [["after", "use"]];
  const [canonical, ...wireScopes] = scopes;
  expect([expected.map((_, i) => i + 1 === expected.length ? after : []), expected.map(() => after)]).toContainEqual(canonical);
  for (const scope of wireScopes) expect(scope).toEqual(canonical);
  expect(parsed.warnings).toEqual(canonical[0].length ? [] :
    ["Incomplete sig: missing timing or PRN qualifier for topical site administration."]);
  return parsed;
}

it.each([3, 8])("keeps the shared Event on all %i distinct recipients without applying it to the independent timing", n => {
  const expected = targets.slice(0, n);
  wideReading(expected);
  preview(expected, ["MORN", "EVE"]);
});

it.each([2, 4, 8])("keeps the separate unqualified support command after %i timed recipients", n => {
  const parsed = preview(targets.slice(0, n));
  expect(parsed.longText).toContain("Use the medication. Do not douche the vagina.");
});

it("retains the one preparation range and the signed warning around independently timed applications", () => {
  preview(targets.slice(0, 2), ["MORN", "EVE"]);
});
