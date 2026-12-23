import { port } from "../../kernel";
import type { CompositionSourceContext } from "../../source-context";
export type Enclosure=NonNullable<CompositionSourceContext["tokens"][number]["parenthesis"]>;
export const paired=port<Enclosure>("source.paired-scope",receipt=>[receipt]);
export const preserveScope=[paired];
