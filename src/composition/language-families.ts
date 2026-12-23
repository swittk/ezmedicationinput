import {baseLanguageTag} from "../localization";
import {changeProvider} from "../native-callbacks";
import type {GrammarFamily} from "./family";
const registered=new Map<string,readonly GrammarFamily[]>(),empty:readonly GrammarFamily[]=[];
/** Replace the language's complete extension declaration. The family and
 * catalog objects are immutable by contract; registration invalidates compiled
 * installations. No compiler or clinical fallback is supplied by a language. */
export function registerMedicationGrammarFamilies(locale:string,families:readonly GrammarFamily[]):void{
 registered.set(baseLanguageTag(locale)??locale,[...families]);changeProvider();
}
export function medicationGrammarFamilies(locale:string):readonly GrammarFamily[]{
 return registered.get(baseLanguageTag(locale)??locale)??empty;
}
