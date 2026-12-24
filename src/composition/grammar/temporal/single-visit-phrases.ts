import {SINGLE_OCCURRENCE_PHRASES} from "../../../hpsg/lexical-classes";
import {THAI_PHRASES} from "#stock/thai";
// These are explicit single-treatment forms, not the open numerator in
// "once daily". Read the registered original phrase, including a reconstructed
// physical Thai lexeme whose spelling otherwise collapses to the numerator.
export const singlePhrases:readonly (readonly string[])[]=[...SINGLE_OCCURRENCE_PHRASES,
 ...THAI_PHRASES.filter(p=>p.canonical==="once").map(p=>[p.parts.join("")])];
