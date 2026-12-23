import type {GrammarFamily} from "../../family";
import {temporalLexicalPorts,temporalLexicalReceipts} from "./lexicon";
import type { RegisteredRule } from "../../kernel";
import { temporalRules as attachments } from "./productions";
import { recurrenceRules } from "./recurrence";
import { displacementRules } from "./position-offset";
import { calendarRules } from "./calendar";
import { transitionRules } from "./transitions";
export const temporalRules:readonly RegisteredRule[]=[...attachments,...calendarRules,...displacementRules,...recurrenceRules,...transitionRules];
export { timeAtomPort, timePort, bindTime } from "./productions";
export { temporalLexicalReceipts, temporalLexicalPorts } from "./lexicon";
export type { TimeValue } from "./values";

export const temporalGrammar: GrammarFamily = {lexicalPorts:temporalLexicalPorts, lexicalReceipts:temporalLexicalReceipts, phraseRules:temporalRules};
