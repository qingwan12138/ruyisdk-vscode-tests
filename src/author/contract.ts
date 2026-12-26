// Public types supplied to the isolated TypeScript author. No runtime handles cross this boundary.
export type SearchView = {message:string;roots:string[];children:string[];falseEmpty:boolean};
export interface SearchDriver {
 index():Promise<{name:string;category:string}[]>;
 click(label:"Search Packages"|"Clear Package Search"):Promise<void>;
 fill(locator:"input"|"input[role=combobox]"|"input[type=text]"|"input[type=search]"|"input[role=searchbox]"|".monaco-inputbox input",value:"  QeMu  "|"zZ-P3-Not-In-Index-491"):Promise<void>;
 confirm():Promise<void>;
 expand(name:"emulator"):Promise<void>;
 observe(stage:"start"|"match"|"expanded"|"absent"|"restored"):Promise<SearchView>;
 equal(actual:unknown,expected:unknown):void;
}
