import type { FoundClass } from './found-class.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { Imported } from './imported.ts';
import type { WiredClass } from './wired-class.ts';

/** Checks the class that keeps the data of all apps, which only one package has, and works out what the root passes to it. */
export class StateStoreChecker {
  readonly #storeInterface: string;
  readonly #foldersInterface: string;

  constructor(storeInterface: string, foldersInterface: string) {
    this.#storeInterface = storeInterface;
    this.#foldersInterface = foldersInterface;
  }

  /** Takes the exported classes, all classes, and the file of every interface of the contract. */
  check(entries: FoundClass[], classes: ImplementingClass[], contract: Map<string, string>): string[] {
    return [
      ...this.#stores(entries).flatMap((store) => this.#checkStore(store, contract).map((problem) => `./${store.file}: ${problem}`)),
      ...this.#checkHidden(entries, classes, contract),
    ];
  }

  /** Returns undefined if the package is not the state store. */
  wire(entries: FoundClass[], contract: Map<string, string>): WiredClass | undefined {
    const [store] = this.#stores(entries);
    if (store === undefined) return undefined;
    const takes = store.parameters.filter(({ type }) => this.#isFolders(type, contract)).map(() => this.#foldersInterface);
    return { name: store.name, file: store.file, takes };
  }

  #checkStore({ name, implemented, parameters }: FoundClass, contract: Map<string, string>): string[] {
    const problems = parameters
      .filter(({ type }) => !this.#isFolders(type, contract))
      .map(({ text }) => `${name} cannot take "${text}" in its constructor; a class that implements ${this.#storeInterface} can only take ${this.#foldersInterface}, ` +
        `written as a name and a type, such as "folders: ${this.#foldersInterface}", with the type imported from ${contract.get(this.#foldersInterface)}`);
    if (parameters.length - problems.length > 1) problems.push(`${name} takes ${this.#foldersInterface} more than once in its constructor`);
    if (implemented.length > 1) problems.push(`${name} cannot implement both ${implemented.join(' and ')}; the root creates them separately, so give each its own class`);
    return problems;
  }

  /** The root would not find these, and would take the package for an ordinary one. */
  #checkHidden(entries: FoundClass[], classes: ImplementingClass[], contract: Map<string, string>): string[] {
    const file = contract.get(this.#storeInterface);
    const exported = this.#stores(entries);
    return classes
      .filter(({ implemented }) => implemented.some((type) => type.name === this.#storeInterface && type.file === file))
      .filter((found) => !exported.some((store) => store.file === found.file && store.name === found.name))
      .map((found) => `./${found.file}: ${found.name || 'a class'} implements ${this.#storeInterface}, so it must be exported, with "export class"`);
  }

  #stores(entries: FoundClass[]): FoundClass[] {
    return entries.filter(({ implemented }) => implemented.includes(this.#storeInterface));
  }

  #isFolders(type: Imported | undefined, contract: Map<string, string>): boolean {
    return type?.name === this.#foldersInterface && type.file === contract.get(this.#foldersInterface);
  }
}
