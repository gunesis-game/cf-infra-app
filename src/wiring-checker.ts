import type { ConstructorParameter } from './constructor-parameter.ts';
import type { DeclaredHydration } from './declared-hydration.ts';
import type { FoundClass } from './found-class.ts';
import type { FoundData } from './found-data.ts';
import type { FoundStore } from './found-store.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { Imported } from './imported.ts';
import type { RootInterface } from './root-interface.ts';
import type { Wiring } from './wiring.ts';

/** Works out what the root passes to an app, and checks that it can. */
export class WiringChecker {
  readonly #contractDir: string;
  readonly #statefulInterface: string;
  readonly #hydrationInterface: string;
  readonly #storeInterface: string;
  readonly #mountInterface: string;
  readonly #channels: Map<string, 'group' | 'hub'>;

  /** Takes the kind of channel of each entry interface that has one. */
  constructor(
    contractDir: string,
    statefulInterface: string,
    hydrationInterface: string,
    storeInterface: string,
    mountInterface: string,
    channels: Map<string, 'group' | 'hub'>,
  ) {
    this.#contractDir = contractDir;
    this.#statefulInterface = statefulInterface;
    this.#hydrationInterface = hydrationInterface;
    this.#storeInterface = storeInterface;
    this.#mountInterface = mountInterface;
    this.#channels = channels;
  }

  /** Takes the file of every interface of the contract, because the app's own interfaces must have other names. */
  check(
    entries: FoundClass[],
    classes: ImplementingClass[],
    data: FoundData[],
    hydrations: DeclaredHydration[],
    stores: FoundStore[],
    contract: Map<string, string>,
  ): string[] {
    const own = this.#own(data, hydrations, stores);
    return [
      ...own.flatMap((found, index) => this.#checkName(found, own.slice(0, index), contract).map((problem) => `./${found.file}: ${problem}`)),
      ...hydrations.flatMap((found, index) => this.#checkHydration(found, hydrations.slice(0, index), data).map((problem) => `./${found.file}: ${problem}`)),
      ...stores.slice(1).map(({ name, file }) => `./${file}: ${name} extends ${this.#storeInterface}, and so does ${stores[0].name} in ./${stores[0].file}; a package can only have one`),
      ...entries.flatMap((entry) => this.#checkParameters(entry, own, contract).map((problem) => `./${entry.file}: ${problem}`)),
      ...entries.flatMap((entry) => this.#checkChannel(entry, stores)),
      ...this.#checkClasses(classes, own, contract),
    ];
  }

  wire(entry: FoundClass, data: FoundData[], hydrations: DeclaredHydration[], stores: FoundStore[], contract: Map<string, string>): Wiring {
    const own = this.#own(data, hydrations, stores);
    const takes = entry.parameters.flatMap((parameter) => this.#resolve(parameter.type, own, contract) ?? []);
    const app = { name: entry.name, file: entry.file, takes };
    const hydration = hydrations.flatMap((found) => {
      const stateful = this.#source(found, data)?.name;
      return stateful === undefined ? [] : [{ name: found.name, file: found.file, stateful }];
    });
    const channel = this.#channel(entry);
    return { app, ...(channel && { channel }), stateful: data, hydration, ...(stores.length > 0 && { stateStore: stores[0] }) };
  }

  #channel({ implemented }: FoundClass): 'group' | 'hub' | undefined {
    return implemented.map((name) => this.#channels.get(name)).find((channel) => channel !== undefined);
  }

  /** Only one app keeps the data at a time, which is the rule of a hub. */
  #checkChannel({ name, file, implemented }: FoundClass, stores: FoundStore[]): string[] {
    const hubs = [...this.#channels.keys()].filter((type) => this.#channels.get(type) === 'hub');
    if (stores.length === 0 || implemented.some((type) => hubs.includes(type))) return [];
    return [`./${file}: ${name} must implement ${hubs.join(' or ')} instead of ${implemented.join(' and ')}, because ${stores[0].name} extends ${this.#storeInterface}`];
  }

  /** Returns the data that an interface brings back, if the app has it. */
  #source({ stateful }: DeclaredHydration, data: FoundData[]): FoundData | undefined {
    return data.find(({ name, file }) => name === stateful?.name && file === stateful.file);
  }

  #checkHydration(found: DeclaredHydration, earlier: DeclaredHydration[], data: FoundData[]): string[] {
    const source = this.#source(found, data);
    if (source === undefined) {
      return [`${found.name} cannot bring back "${found.text}"; it must name one interface of this package that extends ${this.#statefulInterface}, ` +
        `such as "${this.#hydrationInterface}<Orders>", imported from the file that declares it`];
    }
    const other = earlier.find((hydration) => this.#source(hydration, data) === source);
    return other === undefined ? [] : [`${found.name} brings back ${source.name}, and so does ${other.name} in ./${other.file}; one is enough`];
  }

  #own(data: FoundData[], hydrations: DeclaredHydration[], stores: FoundStore[]): RootInterface[] {
    return [
      ...data.map(({ name, file }) => ({ name, file, parent: this.#statefulInterface })),
      ...hydrations.map(({ name, file }) => ({ name, file, parent: this.#hydrationInterface })),
      ...stores.map(({ name, file }) => ({ name, file, parent: this.#storeInterface })),
    ];
  }

  /** Reports classes that implement what only the root may implement. */
  #checkClasses(classes: ImplementingClass[], own: RootInterface[], contract: Map<string, string>): string[] {
    const instead = new Map([
      [this.#statefulInterface, 'describe the data'],
      [this.#hydrationInterface, 'name the data to bring back'],
      [this.#storeInterface, 'describe what the app needs to keep data'],
    ]);
    const parents = [...instead.keys()].map((name) => ({ name, file: contract.get(name), parent: name }));
    return classes.flatMap(({ name, file, implemented }) => implemented.flatMap((type) => {
      const reserved = [...parents, ...own].find((other) => other.file === type.file && other.name === type.name);
      if (reserved === undefined) return [];
      return [`./${file}: ${name || 'a class'} cannot implement ${type.name}, because the root does; ${instead.get(reserved.parent)} in an interface that extends ${reserved.parent}`];
    }));
  }

  /** The name says what the constructor takes, and identifies stored data. */
  #checkName({ name, parent }: RootInterface, earlier: RootInterface[], contract: Map<string, string>): string[] {
    const problems: string[] = [];
    if (contract.has(name)) problems.push(`${name} extends ${parent}, so it cannot have the name of an interface in ${this.#contractDir}/`);
    const other = earlier.find((found) => found.name === name);
    if (other?.parent === parent) problems.push(`${name} extends ${parent}, and so does the one in ./${other.file}; give each its own name`);
    else if (other) problems.push(`${name} extends ${parent}, but the one in ./${other.file} extends ${other.parent}; give each its own name`);
    return problems;
  }

  #checkParameters(entry: FoundClass, own: RootInterface[], contract: Map<string, string>): string[] {
    const problems: string[] = [];
    const taken = new Set<string>();
    for (const parameter of entry.parameters) {
      const name = this.#resolve(parameter.type, own, contract);
      if (name === undefined) problems.push(this.#refusal(entry, parameter));
      else if (taken.has(name)) problems.push(`${entry.name} takes ${name} more than once in its constructor`);
      else taken.add(name);
    }
    for (const { name, parent } of own) {
      if (!taken.has(name)) problems.push(`${entry.name} must take ${name} in its constructor, because ${name} extends ${parent}`);
    }
    return problems;
  }

  #refusal({ name }: FoundClass, { text }: ConstructorParameter): string {
    return `${name} cannot take "${text}" in its constructor; it can only take ${this.#mountInterface} and interfaces that extend ${this.#statefulInterface}, ${this.#hydrationInterface} or ${this.#storeInterface}, ` +
      'written as a name and a type, such as "orders: Orders", with the type imported from the file that declares it';
  }

  /** Returns the name of what the root passes, or undefined if it has nothing for this type. */
  #resolve(type: Imported | undefined, own: RootInterface[], contract: Map<string, string>): string | undefined {
    if (type === undefined) return undefined;
    const mount = this.#mountInterface;
    if (type.name === mount && type.file === contract.get(mount)) return mount;
    return own.find((found) => found.file === type.file && found.name === type.name)?.name;
  }
}
