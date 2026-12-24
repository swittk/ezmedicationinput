import {providerRevision} from "../native-callbacks";
import type {ParseOptions} from "../types";
/** Keys only original registered dictionary surfaces, never patient input. */
export function spellingKey(surface:string, options?:ParseOptions):string|undefined {
  if (options && Object.keys(options).some(k=>k!=="locale")) return;
  return JSON.stringify([providerRevision,options?.locale,surface]);
}
