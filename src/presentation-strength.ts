import {productStrength} from "./hpsg/lexical-classes.json";
import {getUnitCategory} from "./utils/units";
import {getDoseUnitKind} from "./unit-lexicon";

export function presentationStrengthCoding(unit:string|undefined){
  return getUnitCategory(unit)==="volume"?productStrength.concentrationCoding:
    getDoseUnitKind(unit)==="counted_presentation"?productStrength.coding:undefined;
}
export function presentationStrengthConnector(locale:string){
  return (productStrength.qualifiers as Record<string,string>)[locale.split("-")[0]];
}
