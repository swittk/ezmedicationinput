// Runtime module resolution uses the package imports map. These declarations
// expose the original types to the project's classic TypeScript resolver.
declare module "#stock/spellings" {
  export const lexInput: typeof import("./lexer/lex").lexInput;
}
declare module "#stock/symptoms" {
  export const stockSymptoms: typeof import("./stock-symptom-data").stockSymptoms;
}
declare module "#stock/thai" {
  const rows: typeof import("./lexer/locales/th-lexical-tables");
  export = rows;
}
