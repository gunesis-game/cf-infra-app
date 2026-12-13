import type { ConstructorParameter } from './constructor-parameter.ts';
import type { FoundClass } from './found-class.ts';
import type { FoundData } from './found-data.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { Imported } from './imported.ts';
import type { WiredClass } from './wired-class.ts';

/** Works out what the root passes to an app, and checks that it can. */
export class WiringChecker {
  readonly #contractDir: string;
  readonly #statefulInterface: string;
  readonly #mountInterface: string;

  constructor(contractDir: string, statefulInterface: string, mountInterface: string) {
    this.#contractDir = contractDir;
    this.#statefulInterface = statefulInterface;
    this.#mountInterface = mountInterface;
  }

  /** Takes the file of every interface of the contract, because the names of data must differ from them. */
  check(entries: FoundClass[], data: FoundData[], contract: Map<string, string>): string[] {
    return [
      ...data.flatMap((found, index) => this.#checkName(found, data.slice(0, index), contract).map((problem) => `./${found.file}: ${problem}`)),
      ...entries.flatMap((entry) => this.#checkParameters(entry, data, contract).map((problem) => `./${entry.file}: ${problem}`)),
    ];
  }

  /** Reports classes that implement what only the root may implement. */
  checkClasses(classes: ImplementingClass[], data: FoundData[], contract: Map<string, string>): string[] {
    const stateful = { file: contract.get(this.#statefulInterface), name: this.#statefulInterface };
    const reserved = [stateful, ...data];
    return classes.flatMap(({ name, file, implemented }) => implemented
      .filter((type) => reserved.some((other) => other.file === type.file && other.name === type.name))
      .map((type) => `./${file}: ${name || 'a class'} cannot implement ${type.name}, because the root does; describe the data in an interface that extends ${this.#statefulInterface}`));
  }

  wire(entry: FoundClass, data: FoundData[], contract: Map<string, string>): WiredClass {
    const takes = entry.parameters.flatMap((parameter) => this.#resolve(parameter.type, data, contract) ?? []);
    return { name: entry.name, file: entry.file, takes };
  }

  /** The name identifies the stored data, and says what the constructor takes. */
  #checkName({ name }: FoundData, earlier: FoundData[], contract: Map<string, string>): string[] {
    const problems: string[] = [];
    if (contract.has(name)) problems.push(`${name} extends ${this.#statefulInterface}, so it cannot have the name of an interface in ${this.#contractDir}/`);
    const other = earlier.find((found) => found.name === name);
    if (other) problems.push(`${name} extends ${this.#statefulInterface}, and so does the one in ./${other.file}; give each its own name`);
    return problems;
  }

  #checkParameters(entry: FoundClass, data: FoundData[], contract: Map<string, string>): string[] {
    const problems: string[] = [];
    const taken = new Set<string>();
    for (const parameter of entry.parameters) {
      const name = this.#resolve(parameter.type, data, contract);
      if (name === undefined) problems.push(this.#refusal(entry, parameter));
      else if (taken.has(name)) problems.push(`${entry.name} takes ${name} more than once in its constructor`);
      else taken.add(name);
    }
    for (const { name } of data) {
      if (!taken.has(name)) problems.push(`${entry.name} must take ${name} in its constructor, because ${name} extends ${this.#statefulInterface}`);
    }
    return problems;
  }

  #refusal({ name }: FoundClass, { text }: ConstructorParameter): string {
    return `${name} cannot take "${text}" in its constructor; it can only take ${this.#mountInterface} and interfaces that extend ${this.#statefulInterface}, ` +
      'written as a name and a type, such as "orders: Orders", with the type imported from the file that declares it';
  }

  /** Returns the name of what the root passes, or undefined if it has nothing for this type. */
  #resolve(type: Imported | undefined, data: FoundData[], contract: Map<string, string>): string | undefined {
    if (type === undefined) return undefined;
    const mount = this.#mountInterface;
    if (type.name === mount && type.file === contract.get(mount)) return mount;
    return data.find((found) => found.file === type.file && found.name === type.name)?.name;
  }
}
