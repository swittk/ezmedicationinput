import { preserveSelectedActionOrigin } from "../../action-origin";
import { connectorLexicalRule, measuredClockSeparator, productLexicalRule } from "./core-rules";
import { combineSigns } from "../unification";
import { intrinsicActionDirective, registerIntrinsicActionDirective, unannotatedCoordinatedArgument } from "../action-binding";
import { actionValencesEndingAtSource, selectedActionValenceAt } from "../procedural-context";
import { selectNativeAdditionalInstruction } from "../instruction-wording";
import { selectedWarningWording, resolveAdviceEllipticalEffectAt,
  resolveAdviceStyleAt, resolveAdviceActionStyleArgument, resolveAdviceNominalArgument, isAdviceNegativeNominalLead,
  resolveCompoundAdviceNominalAt } from "../../advice";
import { argumentFromConceptDefinition, getMedicationInstructionConcept, medicationInstructionConceptSpanLimit, resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import { composeLocalizedRecords } from "../../localization";
import { joinLocalizedTokens } from "../../locale-realization";
import { INSTRUCTION_LEADING_SEPARATORS, isInstructionQuantityNominalConnector, QUALITATIVE_DOSE_MODIFIERS, QUALITATIVE_DOSE_UNITS } from "../lexical-classes";
import { HpsgClauseContext, lexicalRule, normalizeTokenLower, rangeFromTokens,
  tokensAvailable } from "../rule-context";
import { HpsgInstructionFeature, HpsgLexicalRule, HpsgSign, lexicalSign } from "../signature";
import { combineSignFeatureStructures } from "../feature-structure";
import { AdviceArgument, AdviceArgumentRole, AdviceForce, AdviceFrame, AdvicePolarity } from "../../types";

export function isInstructionSeparator(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens[index];
  return Boolean(token && (INSTRUCTION_LEADING_SEPARATORS.has(token.original.trim().toLowerCase()) ||
    measuredClockSeparator(context, index)));
}

/** The lexical daughter and the administration's nominal boundary use
 * the same registered extent. A normalized lookup cannot own a separator
 * it erased. Exact vocabulary entries can explicitly license punctuation. */
export function registeredStyleAtSpan(context: HpsgClauseContext, start: number, end: number) {
  const tokens = tokensAvailable(context, start, end - start);
  if (!tokens?.length) return;
  const text = context.state.input.slice(tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd);
  const exact = resolveMedicationInstructionConcept(text, context.options);
  if (exact) return exact;
  const normalized = tokens.map(normalizeTokenLower);
  for (let index = 0; index < normalized.length; index++)
    if (!normalized[index] && isInstructionSeparator(context, start + index)) return;
  return resolveMedicationInstructionConcept(normalized.join(" "), context.options);
}

/** Elliptical advice is a lexical nominal construction. It neither reparses an
 * action program nor manufactures an independent administration head. */
export function adviceNominalLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  function adviceNominalAt(context: HpsgClauseContext, start: number,
    selectedOwner?: ReturnType<typeof selectedActionValenceAt>): HpsgSign[] {
    const first = context.tokens[start];
    if (!first || context.state.consumed.has(first.index)) return [];
    const effect = resolveAdviceEllipticalEffectAt(context.tokens, start);
    const negative = !effect && isAdviceNegativeNominalLead(normalizeTokenLower(first));
    const nominalStart = start + (negative || effect ? 1 : 0);
    const nominalToken = context.tokens[nominalStart];
    if (!nominalToken) return [];
    let style = negative || effect ? undefined : resolveAdviceStyleAt(context.tokens, nominalStart);
    // Registered manners use the same lexical daughter and actual Action owner
    // as existing styles; a complete coded modifier must not remain unconsumed.
    if (!style && !negative && !effect) {
      const limit = Math.min(context.limit, nominalStart +
        medicationInstructionConceptSpanLimit(normalizeTokenLower(nominalToken), context.options));
      for (let end = limit; end > nominalStart; end--) {
        const definition = registeredStyleAtSpan(context, nominalStart, end);
        if (definition?.role === AdviceArgumentRole.Manner) {
          const text = context.state.input.slice(nominalToken.sourceStart, context.tokens[end - 1].sourceEnd);
          style = { end, argument: argumentFromConceptDefinition(definition, text) };
          break;
        }
      }
    }
    const compound = negative ? resolveCompoundAdviceNominalAt(context.tokens, nominalStart) : undefined;
    const nominal = effect?.argument ?? (negative
      ? compound?.argument ?? resolveAdviceNominalArgument(normalizeTokenLower(nominalToken)) : style?.argument);
    if (!nominal || negative && nominal.role !== AdviceArgumentRole.Substance) return [];
    const end = effect?.end ?? (negative ? compound?.end ?? nominalStart + 1 : style!.end);
    const tokens = tokensAvailable(context, start, end - start);
    if (!tokens) return [];
    const range = rangeFromTokens(tokens)!;
    const argumentSpan = { start: nominalToken.sourceStart, end: tokens[tokens.length - 1].sourceEnd };
    if (negative) {
      // An explicit nominal warning can select both this Substance and an
      // elapsed complement. The shorter elliptical reading would release
      // that complement to the medication's course.
      const selected = selectedActionValenceAt(context, range.start, range.end);
      if (selected?.frame.span.start === range.start && selected.frame.span.end > range.end &&
          selected.definition?.objectLicensedAliases?.[normalizeTokenLower(first)] &&
          selected.complements.some(c => c.argument.role === AdviceArgumentRole.Substance &&
            c.span?.start === argumentSpan.start && c.span.end === argumentSpan.end) &&
          selected.complements.some(c => c.argument.role === AdviceArgumentRole.Duration &&
            c.argument.quantity && c.span && c.span.start >= range.end && c.span.end === selected.frame.span.end)) return [];
    }
    if (effect && context.options?.instructionConceptMap) {
      const text = context.state.input.slice(argumentSpan.start, argumentSpan.end);
      const supplied = resolveMedicationInstructionConcept(text, context.options);
      if (supplied && supplied !== resolveMedicationInstructionConcept(text)) return [];
    }
    const owner = negative || effect ? undefined : selectedOwner ?? selectedActionValenceAt(context, argumentSpan.start, argumentSpan.end);
    // A complete object such as "water slowly" owns its internal style.
    // The lexical style can also be a declared Method-bound Manner in a
    // provisional relational nominal. Keep that candidate with its own span.
    let repeated: AdviceArgument | undefined;
    if (owner) for (const { span, argument } of owner.complements) {
      if (!span || argumentSpan.start < span.start || argumentSpan.end > span.end ||
          argumentSpan.start === span.start && argumentSpan.end === span.end) continue;
      const licenses = owner.definition?.methodBoundMannerConcepts;
      if (!licenses?.length || owner.attachmentClass !== "administration" ||
          argument.role !== AdviceArgumentRole.Object || argument.quantity || !argument.relation ||
          !unannotatedCoordinatedArgument(argument)) return [];
      const term = registeredStyleAtSpan(context, nominalStart, end);
      if (term?.role !== AdviceArgumentRole.Manner || licenses.indexOf(term.code) < 0 ||
          !owner.frame.args.some(arg => arg.role === term.role && arg.conceptId === term.code &&
            arg.span && arg.span.end <= span.start)) return [];
      repeated = { ...argumentFromConceptDefinition(term,
        context.state.input.slice(argumentSpan.start, argumentSpan.end)), span: argumentSpan };
    }
    // A complete registered wording can supply an argument without a surface
    // span (for example, the "thinly" alias of Thin Layer). The nominal daughter
    // retains that unique selected lexical value; its frame owns the exact
    // authored source range independently of the concept's display wording.
    const lexicalArguments = nominal.conceptId ? owner?.frame.args.filter(argument =>
      !argument.span && argument.role === nominal.role && argument.conceptId === nominal.conceptId &&
      (argument.role === AdviceArgumentRole.Manner || argument.role === AdviceArgumentRole.Amount)) : undefined;
    const selectedArgument = repeated ?? owner?.complements.find(complement =>
      complement.span?.start === argumentSpan.start && complement.span.end === argumentSpan.end &&
      (complement.argument.role === AdviceArgumentRole.Manner || complement.argument.role === AdviceArgumentRole.Amount))?.argument ??
      (lexicalArguments?.length === 1 ? lexicalArguments[0] : undefined);
    const argumentText = context.state.input.slice(argumentSpan.start, argumentSpan.end);
    const actionStyle = style && !selectedArgument && nominal.role === AdviceArgumentRole.Free
      ? resolveAdviceActionStyleArgument(tokens.map(normalizeTokenLower).join(" "), argumentText) : undefined;
    // A detached modifier requires its own governor. A bare style can
    // qualify an administration across its cadence within one clause,
    // but it cannot supply an unexpressed command across a delimiter.
    if (!owner && style && (actionStyle ?? nominal).role === AdviceArgumentRole.Manner &&
        isInstructionSeparator(context, start - 1)) return [];
    // The elliptical substance has the same registered identity as
    // its overt nominal. Keep that wording on a coordinated Action too.
    const term = negative && nominal.conceptId && !nominal.i18n
      ? resolveMedicationInstructionConcept(argumentText, context.options) : undefined;
    const substance = term && term.code === nominal.conceptId && term.role === nominal.role
      ? argumentFromConceptDefinition(term, argumentText) : nominal;
    const argument: AdviceArgument = selectedArgument ?? {
      ...(actionStyle ?? substance), text: argumentText, span: argumentSpan };
    const frame: AdviceFrame = {
      ...(owner ? owner.frame : {}),
      force: negative || effect ? AdviceForce.Warning : owner?.frame.force ?? AdviceForce.Instruction,
      polarity: negative ? AdvicePolarity.Negate : owner?.frame.polarity ?? AdvicePolarity.Affirm,
      ...(effect ? { modality: effect.modality } : {}),
      predicate: effect ? { lemma: "cause", semanticClass: "effect" }
        : negative ? { lemma: "drink", semanticClass: "ingest" }
        : owner?.frame.predicate ?? { lemma: "take", semanticClass: "administration" },
      args: [argument], span: range, sourceText: context.state.input.slice(range.start, range.end),
      sequenceIndex: 0, origin: "grammar"
    };
    // A following Site or Time owns its own relation. The administration
    // style has only the link selected by its exact nominal argument.
    if (owner?.attachmentClass === "administration" && selectedArgument?.role === AdviceArgumentRole.Manner)
      frame.relation = selectedArgument.relation;
    if (owner) preserveSelectedActionOrigin(owner.frame, frame);
    // A style daughter on an independent command contributes a qualifier to
    // that complete authored occurrence. Retain its selected head/source in
    // the row; a bare administration style remains an adjunct only.
    const independent = negative || Boolean(effect) || owner?.attachmentClass === "procedure";
    const selectedFrame = independent && owner ? owner.frame : frame;
    const row: HpsgInstructionFeature = {
      ...selectNativeAdditionalInstruction(frame.sourceText, [selectedFrame]),
      attachment: independent ? "independent" : "administration" };
    // An elliptical effect selects the registered nominal wording, but its
    // modality belongs to the actual modal head, not the coding template.
    if (effect && row.coding?.code) {
      const wording = selectedWarningWording(frame, row.coding);
      if (wording && wording !== "avoidance") {
        row.wordingIntent = { kind: "selected-advice-argument-label", label: wording.effect };
        if (row.coding.i18n?.th) row.i18n = { th: row.coding.i18n.th, ...row.i18n };
      }
    }
    if (owner?.attachmentClass === "administration" && selectedArgument?.role === AdviceArgumentRole.Manner) {
      // A caller's own style supplies its missing coding and localized
      // wording. Stock predicates retain their composite advice rules.
      if (!row.coding?.code && selectedArgument.coding?.code && !frame.modality &&
          frame.polarity === AdvicePolarity.Affirm && !frame.relation && context.options?.instructionConceptMap) {
        const concept = resolveMedicationInstructionConcept(argumentText, context.options);
        if (concept?.role === AdviceArgumentRole.Manner && concept.code === selectedArgument.conceptId &&
            concept !== getMedicationInstructionConcept(concept.code)) {
          row.coding = selectedArgument.coding;
          row.i18n = composeLocalizedRecords([frame.predicate.i18n, selectedArgument.i18n],
            ([action, manner], locale) => joinLocalizedTokens(locale, [action, manner]));
        }
      }
      row.evidence = [{ rule: "hpsg.cx.advice-nominal", lexicalCategory: "instruction",
        spans: [{ ...frame.span, text: frame.sourceText }] }];
    }
    if (independent && owner) {
      row.wordingIntent = "selected-action-with-locales";
    }
    // A selected qualitative presentation is a patient direction. The
    // action already carries its complete Manner and Material, so the bare
    // modifier must not generate an additional, objectless imperative.
    const presentation = !independent && !row.coding?.code && owner?.attachmentClass === "administration" &&
      frame.polarity === AdvicePolarity.Affirm && !frame.modality &&
      selectedArgument?.role === AdviceArgumentRole.Manner &&
      selectedArgument.components?.some(part => part.role === "head" && QUALITATIVE_DOSE_UNITS.has(part.text)) &&
      selectedArgument.components.some(part => part.role === "qualifier" && QUALITATIVE_DOSE_MODIFIERS.has(part.text));
    const sign = lexicalSign({ type: "instruction-sign", rule: "hpsg.cx.advice-nominal", tokens,
      synsem: { head: {}, valence: presentation ? {
        patientInstruction: { text: argumentText, sourceRange: argumentSpan, selectedBy: owner.frame.span }
      } : {
        instructions: [row],
        // The overt negative head still governs its selected nominal frame
        // when a coordinator supplies another Activity.
        ...(negative ? { instructionDirectives: [registerIntrinsicActionDirective(selectedFrame, {
          head: { start: first.sourceStart, end: first.sourceEnd }, explicit: true
        })] } : {}),
        ...(owner && argument.role === AdviceArgumentRole.Manner ? {
          instructionManners: [{ frame: owner.frame, argument, instruction: row }]
        } : {})
      }, cont: { clauseKind: "administration" } },
      score: 18 + tokens.length });
    // The selected application already licenses both daughters. Compose
    // the exact connector and lexical product here before either can take
    // an independent schedule, target or another modifier.
    if (!independent && selectedArgument?.role === AdviceArgumentRole.Manner &&
        owner?.definition?.applicationVerb && end + 1 < context.limit &&
        isInstructionQuantityNominalConnector(normalizeTokenLower(context.tokens[end]))) {
      const material = owner.frame.args.find(value => value.role === AdviceArgumentRole.Material &&
        !value.relation && value.span?.start === context.tokens[end + 1].sourceStart);
      if (material?.span) {
        const link = connectorLexicalRule().match(context, end).find(value => value.span.end === end + 1);
        const product = link && productLexicalRule(true).match(context, end + 1).find(value =>
          value.span.start === end + 1 && value.tokens[value.tokens.length - 1].sourceEnd === material.span!.end &&
          value.synsem.head.route?.productFormKey && !value.synsem.head.method);
        const nominal = product && link && combineSigns(link, product, context.deps, "hpsg.cx.action.qualifiedProduct");
        const qualified = nominal && combineSigns(sign, nominal, context.deps, "hpsg.cx.action.productManner");
        if (qualified) return [qualified];
      }
    }
    if (!negative && !effect) return [sign];
    const head = lexicalSign({ type: "instruction-sign",
      rule: effect ? "hpsg.lex.advice-modal-head" : "hpsg.lex.advice-negative-head", tokens: [first],
      synsem: { head: {}, valence: {}, cont: {} } });
    const daughter = lexicalSign({ type: "instruction-sign",
      rule: effect ? "hpsg.lex.advice-effect" : "hpsg.lex.advice-substance", tokens: tokens.slice(1),
      synsem: { head: {}, valence: {}, cont: {} } });
    const fs = combineSignFeatureStructures(head.fs, daughter.fs, "head-complement-phrase", "left", sign.synsem);
    return fs ? [{ ...sign, type: "head-complement-phrase", fs,
      construction: { kind: "head-complement", operation: "unify", headSide: "left",
        leftType: head.type, rightType: daughter.type }, evidence: [...head.evidence, ...daughter.evidence] }] : [];
  }
  return lexicalRule("hpsg.cx.advice-nominal", (context, start) => {
    const signs = adviceNominalAt(context, start);
    const receipt = signs[0]?.synsem.valence.instructionManners?.[0];
    const source = receipt?.argument.span;
    if (!receipt || !source) return signs;
    // A terminal Manner and the following head's preposed style can share
    // an extent. Keep each actual Method's argument, not just its shortest
    // covering Action. Other covering frames have no such terminal claim.
    for (const owner of actionValencesEndingAtSource(context, source.end)) {
      if (owner.frame === receipt.frame) continue;
      const terminal = intrinsicActionDirective(owner.frame)?.terminalMethodManner;
      if (!terminal || terminal.span?.start !== source.start || terminal.span.end !== source.end ||
          owner.frame.args.indexOf(terminal) < 0) continue;
      for (const value of adviceNominalAt(context, start, owner)) signs.push(value);
    }
    return signs;
  });
}
