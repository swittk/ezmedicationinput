import {boundedPort,oneOf} from "../../bounded";
import type {AdviceArgument,AdviceRelation} from "../../../types";
import type {LocalNominal,Source} from "../action/terms";
export const substanceOperand=boundedPort<{warning:"implicit"|"explicit"},LocalNominal>("material.warning-substance",{warning:oneOf("implicit","explicit")});

/** Form noun stated independently (cream, ointment...) or selected by a
 * physical measure. The formulation itself supplies neither dose nor route. */
export type ProductFormKind="general"|"liquid"|"named";
export const productFormKinds=oneOf("general","liquid","named");
export const pharmaceuticalForm=boundedPort<{form:ProductFormKind},LocalNominal>("material.pharmaceutical-form",{form:productFormKinds});

/** An explicitly selected holding surface or vessel is not patient anatomy. */
export const holdingNoun=boundedPort<{},LocalNominal>("product.original-receptacle-noun",{});

/** An explicit WITH relation and its selected nonnumeric substance. The
 * relation supplies no medication, route, schedule or unexpressed predicate. */
export interface GovernedSubstance extends LocalNominal {
 readonly governor:Source; readonly nounSource:Source; readonly dietary:boolean;
 readonly argument:AdviceArgument&{relation:AdviceRelation};
}
export const governedSubstance=boundedPort<{material:"dietary"|"other"},GovernedSubstance>("material.governed-substance",{material:oneOf("dietary","other")});
