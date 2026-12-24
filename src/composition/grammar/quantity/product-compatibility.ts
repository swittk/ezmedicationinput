import {getDoseUnitKind,medicationPresentationUnits} from "../../../unit-lexicon";
import type {ProductFormKind} from "../material/operand";
import type {ActionSlots,ProductMeasure} from "../action/certified-ports";

/** A tablet/capsule/etc names a discrete pharmaceutical form in its own
 * right. A volume, active mass, drop or actuation can quantify a liquid
 * without converting the authored quantity to mL. A contextual ribbon
 * length consumes a semisolid presentation, not a liquid or an unknown drug. */
export const distinctPresentations=medicationPresentationUnits.filter(u=>getDoseUnitKind(u)==="counted_presentation");
export const otherMeasures=[null,...medicationPresentationUnits.filter(u=>getDoseUnitKind(u)!=="counted_presentation")];
export const formMeasures:Readonly<Record<ProductFormKind,readonly ProductMeasure[]>>={
 liquid:["measure"],general:["measure","distinct-form","length"],named:["measure","distinct-form"]
};
function unitsFor<T extends string>(classes:readonly T[],values:(key:T)=>readonly ProductMeasure[]){
 const pairs:(readonly [T,ProductMeasure])[]=[];
 for(const key of classes)for(const value of values(key))pairs.push([key,value]);return pairs;
}
export const compatibleForms=unitsFor(Object.keys(formMeasures) as ProductFormKind[],form=>formMeasures[form]);
// Prior selected Theme and a measured appositive share the same restriction.
// A head with no restrictive liquid Theme takes the original completed NP.
const themes:ActionSlots["medicationTheme"][]=["empty","stated","anaphoric","occupied-other","liquid"];
export const themeMeasures={left:"medicationTheme",right:"physical",rows:
 unitsFor(themes,t=>t==="liquid"?formMeasures.liquid:formMeasures.general)};
