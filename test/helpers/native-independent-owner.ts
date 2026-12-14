import "../../src/index";
import { tokenize } from "../../src/parser";
import { AdviceRelation } from "../../src/types";
import { ParserState } from "../../src/parser-state";
import { lexInput } from "../../src/lexer/lex";
import { prepareInstructionCandidates } from "../../src/hpsg/procedural-context";
import { proceduralActionLexicalRule } from "../../src/hpsg/rules/instruction-rules";
import { connectorLexicalRule, doseLexicalRule } from "../../src/hpsg/rules/core-rules";
import { bareSiteLexicalRule } from "../../src/hpsg/rules/site-rules";
import { nativeUnificationContext } from "../../src/hpsg/native-unification-context";
import { EVENT_CONSTITUENT_PHRASE_RULE, eventConstituentLexicalRule } from "../../src/hpsg/event-constituents";
import { UNIFY_ADJACENT } from "../../src/hpsg/clause-parser";
import type { HpsgClauseContext } from "../../src/hpsg/rule-context";
import type { HpsgSign } from "../../src/hpsg/signature";

function required(sign: HpsgSign | undefined, stage: string): HpsgSign {
  if (!sign) throw new TypeError("Native owner fixture did not construct " + stage);
  return sign;
}

/** Two actual, equal-interface source readings whose Site belongs to different
 * current Actions. Every sign comes from the registered lexical/native rules.
 * No chart, reconstructed JSON, invented owner, or copied feature structure. */
export function nativeIndependentOwnerReadings(withSequence = false, withAmount = false, withEvent = false,
  amountText = "1 tablet", trailingSource = "") {
  const bodySource = (withEvent ? "after " : "") + (withAmount ? amountText + " " : "") + (withSequence ? "then " : "") + [
    "clean the skin before rinsing with water",
    "clean the wound after rinsing with warm water",
    "clean the skin before rinsing with water",
    "clean the wound after rinsing with warm water"
  ].join(" and ");
  const source = bodySource + trailingSource;
  const tokens = tokenize(source);
  let bodyEnd = tokens.length;
  for (let i = 0; i < tokens.length; i++) if (tokens[i].sourceStart >= bodySource.length) {
    bodyEnd = i;
    break;
  }
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    options: { locale: "en" }, limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const starts: number[] = [];
  for (let i = 0; i < bodyEnd; i++) if (tokens[i].original === "clean") starts.push(i);
  const bodies: {
    bare: HpsgSign; word: HpsgSign; articleSite: HpsgSign; event: HpsgSign;
    absent: HpsgSign; located: HpsgSign;
  }[] = [];
  const actionRule = proceduralActionLexicalRule(), eventRule = eventConstituentLexicalRule();
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i], end = i + 1 < starts.length ? starts[i + 1] - 1 : bodyEnd;
    const actions = actionRule.match(context, start);
    const word = required(actions.find(s => s.span.end === start + 1), "Action word");
    const bare = required(actions.find(s => s.span.end === start + 3), "Action with lexical Site");
    const eventHead = required(eventRule.match(context, start + 3)
      .find(s => s.synsem.cont.eventSyntax?.kind === "head"), "Event head");
    let event: HpsgSign | undefined;
    for (const nominal of actionRule.match(context, start + 4)) {
      if (nominal.span.end !== end) continue;
      event = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, eventHead, nominal);
      if (event) break;
    }
    const selectedEvent = required(event, "Event with actual qualified Action");
    const site = required(bareSiteLexicalRule().match(context, start + 2)
      .find(s => s.span.end === start + 3), "Site noun");
    let articleSite: HpsgSign | undefined;
    for (const article of eventRule.match(context, start + 1)) {
      const actual = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, article, site);
      if (actual?.synsem.valence.site) { articleSite = actual; break; }
    }
    const selectedSite = required(articleSite, "article and Site");
    const locatedHead = required(UNIFY_ADJACENT.combine(context, word, selectedSite), "Action and selected Site");
    bodies.push({
      bare, word, articleSite: selectedSite, event: selectedEvent,
      absent: required(UNIFY_ADJACENT.combine(context, bare, selectedEvent), "Action and Event"),
      located: required(UNIFY_ADJACENT.combine(context, locatedHead, selectedEvent), "located Action and Event")
    });
  }
  const connectors: HpsgSign[] = [];
  for (let i = 1; i < starts.length; i++) {
    connectors.push(required(connectorLexicalRule().match(context, starts[i] - 1)
      .find(s => s.synsem.cont.coordinationMarker?.coordination === "conjunction"), "AND connector"));
  }
  const arms: {
    owner: number; root: HpsgSign;
    steps: { left: HpsgSign; right: HpsgSign; mother: HpsgSign; marker: HpsgSign; body: HpsgSign }[];
  }[] = [];
  for (const owner of [1, 3]) {
    let left = bodies[0].absent;
    const steps: { left: HpsgSign; right: HpsgSign; mother: HpsgSign; marker: HpsgSign; body: HpsgSign }[] = [];
    for (let i = 1; i < bodies.length; i++) {
      const body = i === owner ? bodies[i].located : bodies[i].absent, marker = connectors[i - 1];
      const right = required(UNIFY_ADJACENT.combine(context, marker, body), "marked Action group");
      const mother = required(UNIFY_ADJACENT.combine(context, left, right), "AND Action group");
      steps.push({ left, right, mother, marker, body });
      left = mother;
    }
    arms.push({ owner, root: left, steps });
  }
  const sequence = withSequence ? required(connectorLexicalRule().match(context, starts[0] - 1)
    .find(s => s.synsem.cont.instructionRelationMarkers?.some(m => m.kind === AdviceRelation.Then)),
    "sequence marker") : undefined;
  let amount: HpsgSign | undefined;
  if (withAmount) {
    const end = starts[0] - Number(withSequence);
    for (const candidate of doseLexicalRule().match(context, withEvent ? 1 : 0)) {
      if (candidate.synsem.head.dose?.unit && candidate.span.end <= end &&
          (!amount || candidate.span.end < amount.span.end)) amount = candidate;
    }
    amount = required(amount, "closed scalar Amount");
  }
  const eventHead = withEvent ? required(eventRule.match(context, 0)
    .find(s => s.synsem.cont.eventSyntax?.kind === "head"), "prefix Event head") : undefined;
  return { source, tokens, context, starts, bodies, connectors, arms, sequence, amount, eventHead, bodyEnd };
}
