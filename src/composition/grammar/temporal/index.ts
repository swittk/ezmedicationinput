import type { RegisteredRule } from "../../kernel";
import { temporalRules as attachments } from "./productions";
import { recurrenceRules } from "./recurrence";
import { calendarRules } from "./calendar";
import { transitionRules } from "./transitions";
export const temporalRules:readonly RegisteredRule[]=[...attachments,...calendarRules,...recurrenceRules,...transitionRules];
export { timeAtomPort, timePort, bindTime } from "./productions";
export { temporalLexicalReceipts, temporalLexicalPorts } from "./lexicon";
export type { TimeValue } from "./values";
