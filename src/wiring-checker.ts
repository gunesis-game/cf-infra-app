import type { ConstructorParameter } from './constructor-parameter.ts';
import type { ContractInterface } from './contract-interface.ts';
import type { FoundClass } from './found-class.ts';
import type { WiredClass } from './wired-class.ts';

/** Works out how the root creates an app's classes, and checks that it can. */
export class WiringChecker {
  readonly #contractDir: string;
  readonly #entryInterface: string;
  readonly #statefulInterface: string;
  readonly #mountInterface: string;

  constructor(contractDir: string, entryInterface: string, statefulInterface: string, mountInterface: string) {
    this.#contractDir = contractDir;
    this.#entryInterface = entryInterface;
    this.#statefulInterface = statefulInterface;
    this.#mountInterface = mountInterface;
  }

  /** Takes every interface of the contract, because the names of stateful classes must differ from them. */
  check(classes: FoundClass[], interfaces: Map<string, ContractInterface>): string[] {
    const stateful = this.#stateful(classes);
    return classes.flatMap((found) => {
      const isEntry = found.implemented.includes(this.#entryInterface);
      const isStateful = stateful.includes(found);
      const problems = isStateful ? this.#checkName(found, classes, interfaces) : [];
      if (isEntry && isStateful) problems.push(`${found.name} implements both ${this.#entryInterface} and ${this.#statefulInterface}; use a class for each`);
      else problems.push(...this.#checkParameters(found, isEntry ? stateful : [], interfaces));
      return problems.map((problem) => `./${found.file}: ${problem}`);
    });
  }

  /** The entry comes last, because it takes the others. */
  wire(classes: FoundClass[], interfaces: Map<string, ContractInterface>): WiredClass[] {
    const stateful = this.#stateful(classes);
    const entries = classes.filter((found) => !stateful.includes(found));
    return [...stateful, ...entries].map((found) => ({
      name: found.name,
      file: found.file,
      takes: found.parameters.flatMap((parameter) => this.#resolve(parameter, stateful, interfaces) ?? []),
    }));
  }

  #stateful(classes: FoundClass[]): FoundClass[] {
    return classes.filter((found) => found.implemented.includes(this.#statefulInterface));
  }

  /** The name identifies the saved data, and says what a constructor takes. */
  #checkName({ name, file }: FoundClass, classes: FoundClass[], interfaces: Map<string, ContractInterface>): string[] {
    const problems: string[] = [];
    if (interfaces.has(name)) problems.push(`${name} implements ${this.#statefulInterface}, so it cannot have the name of an interface in ${this.#contractDir}/`);
    const other = classes.find((found) => found.name === name && found.file !== file);
    if (name !== '' && other) problems.push(`${name} implements ${this.#statefulInterface}, so ./${other.file} cannot have a class with the same name`);
    return problems;
  }

  #checkParameters(found: FoundClass, allowed: FoundClass[], interfaces: Map<string, ContractInterface>): string[] {
    const problems: string[] = [];
    const taken = new Set<string>();
    for (const parameter of found.parameters) {
      const name = this.#resolve(parameter, allowed, interfaces);
      if (name === undefined) problems.push(this.#refusal(found, parameter));
      else if (taken.has(name)) problems.push(`${found.name} takes ${name} more than once in its constructor`);
      else taken.add(name);
    }
    for (const { name } of allowed) {
      if (!taken.has(name)) problems.push(`${found.name} must take ${name} in its constructor, because ${name} implements ${this.#statefulInterface}`);
    }
    return problems;
  }

  #refusal({ name, implemented }: FoundClass, parameter: ConstructorParameter): string {
    const start = `${name} cannot take "${parameter.text}" in its constructor;`;
    const form = 'written as a name and a type, such as';
    if (!implemented.includes(this.#entryInterface)) {
      return `${start} a class that implements ${this.#statefulInterface} can only take ${this.#mountInterface}, ${form} "mount: ${this.#mountInterface}"`;
    }
    return `${start} it can only take ${this.#mountInterface} and classes that implement ${this.#statefulInterface}, ` +
      `${form} "players: Players", with the type imported from the file that declares it`;
  }

  /** Returns the name of what the root passes, or undefined if it has nothing for this parameter. */
  #resolve({ type }: ConstructorParameter, allowed: FoundClass[], interfaces: Map<string, ContractInterface>): string | undefined {
    if (type === undefined) return undefined;
    const mount = this.#mountInterface;
    if (type.name === mount && type.file === `${this.#contractDir}/${interfaces.get(mount)?.file}`) return mount;
    return allowed.find((found) => found.file === type.file && (type.name === found.name || type.name === 'default'))?.name;
  }
}
