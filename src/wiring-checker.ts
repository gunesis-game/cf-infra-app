import type { ConstructorParameter } from './constructor-parameter.ts';
import type { FoundClass } from './found-class.ts';
import type { FoundCopy } from './found-copy.ts';
import type { ImplementingClass } from './implementing-class.ts';
import type { Imported } from './imported.ts';
import type { RootInterface } from './root-interface.ts';
import type { Wiring } from './wiring.ts';

/** Works out what the root passes to an app, and checks that it can. */
export class WiringChecker {
  readonly #contractDir: string;
  readonly #producerInterface: string;
  readonly #consumerInterface: string;
  readonly #folderInterface: string;
  readonly #userFilesInterface: string;
  readonly #sharedUserFilesInterface: string;
  readonly #childProcessesInterface: string;
  readonly #mountInterface: string;
  readonly #channelInterfaces: string[];

  /** Takes the interfaces that an app can extend or take, and the ones that its class can implement to be on a channel. */
  constructor(
    contractDir: string,
    producerInterface: string,
    consumerInterface: string,
    folderInterface: string,
    userFilesInterface: string,
    sharedUserFilesInterface: string,
    childProcessesInterface: string,
    mountInterface: string,
    channelInterfaces: string[],
  ) {
    this.#contractDir = contractDir;
    this.#producerInterface = producerInterface;
    this.#consumerInterface = consumerInterface;
    this.#folderInterface = folderInterface;
    this.#userFilesInterface = userFilesInterface;
    this.#sharedUserFilesInterface = sharedUserFilesInterface;
    this.#childProcessesInterface = childProcessesInterface;
    this.#mountInterface = mountInterface;
    this.#channelInterfaces = channelInterfaces;
  }

  /**
   * Takes the file of every interface of the contract, because the app's own interfaces must have other names, and the
   * packages that the app depends on.
   */
  check(entries: FoundClass[], classes: ImplementingClass[], copies: FoundCopy[], own: RootInterface[], contract: Map<string, string>, dependencies: string[]): string[] {
    const consumers = this.#extending(own, this.#consumerInterface);
    const onChannel = [...consumers, ...this.#extending(own, this.#sharedUserFilesInterface)];
    return [
      ...own.flatMap((found, index) => this.#checkName(found, own.slice(0, index), contract).map((problem) => `./${found.file}: ${problem}`)),
      ...[consumers, this.#extending(own, this.#childProcessesInterface)].flatMap((found) => this.#checkOnlyOne(found)),
      ...this.#checkCopies(copies, own),
      ...this.#checkPrograms(own, dependencies),
      ...entries.flatMap((entry) => this.#checkParameters(entry, own, contract).map((problem) => `./${entry.file}: ${problem}`)),
      ...entries.flatMap((entry) => this.#checkChannel(entry, onChannel)),
      ...this.#checkClasses(classes, own, contract),
    ];
  }

  wire(entry: FoundClass, own: RootInterface[], contract: Map<string, string>): Wiring {
    const takes = entry.parameters.flatMap((parameter) => this.#resolve(parameter.type, own, contract) ?? []);
    const [consumer] = this.#extending(own, this.#consumerInterface);
    const [childProcesses] = this.#extending(own, this.#childProcessesInterface);
    return {
      app: { name: entry.name, file: entry.file, takes },
      ...(entry.channel && { channel: entry.channel }),
      producers: this.#extending(own, this.#producerInterface).map(({ name, file, channel }) => ({ name, file, channel })),
      ...(consumer && { consumer: { name: consumer.name, file: consumer.file } }),
      folders: this.#extending(own, this.#folderInterface).map(({ name, file }) => ({ name, file })),
      userFiles: this.#extending(own, this.#userFilesInterface).map(({ name, file }) => ({ name, file })),
      sharedUserFiles: this.#extending(own, this.#sharedUserFilesInterface).map(({ name, file }) => ({ name, file })),
      ...(childProcesses && { childProcesses: { name: childProcesses.name, file: childProcesses.file, programs: childProcesses.programs } }),
    };
  }

  #extending(own: RootInterface[], type: string): RootInterface[] {
    return own.filter(({ parent }) => parent === type);
  }

  #checkOnlyOne([first, ...others]: RootInterface[]): string[] {
    return others.map(({ name, file, parent }) => `./${file}: ${name} extends ${parent}, and so does ${first.name} in ./${first.file}; a package can only have one`);
  }

  /** Files are only copied to and from the app's own folders. */
  #checkCopies(copies: FoundCopy[], own: RootInterface[]): string[] {
    if (this.#extending(own, this.#folderInterface).length > 0) return [];
    const files = [...this.#extending(own, this.#userFilesInterface), ...this.#extending(own, this.#sharedUserFilesInterface)];
    return copies.filter(({ type }) => files.some(({ name, file }) => type.name === name && type.file === file)).map(({ file, call }) =>
      `./${file}: ${call} copies a file to or from a folder of the app, so the package also needs an interface that extends ${this.#folderInterface}`);
  }

  /** A program is in a package that is installed with the app, or in a folder that the app has. */
  #checkPrograms(own: RootInterface[], dependencies: string[]): string[] {
    const folders = this.#extending(own, this.#folderInterface).map(({ name }) => name);
    return own.flatMap(({ name, file, programs }) => programs.flatMap((program) => {
      if ((program.from === 'package' ? dependencies : folders).includes(program.name)) return [];
      const text = `./${file}: ${name} names "${program.from}:${program.name}/${program.path}"`;
      if (program.from === 'package') return [`${text}, so ${program.name} must be in "dependencies" in package.json`];
      return [`${text}, so the package also needs an interface ${program.name} that extends ${this.#folderInterface}`];
    }));
  }

  /** An app that is on no channel never gets a message, and has nobody to have files with. */
  #checkChannel({ name, file, implemented, channel }: FoundClass, [first]: RootInterface[]): string[] {
    if (first === undefined || channel !== undefined) return [];
    return [`./${file}: ${name} must implement ${this.#channelInterfaces.join(' or ')} instead of ${implemented.join(' and ')}, because ${first.name} extends ${first.parent}`];
  }

  /** Reports classes that implement what only the root may implement. */
  #checkClasses(classes: ImplementingClass[], own: RootInterface[], contract: Map<string, string>): string[] {
    const parents = this.#parents().map((name) => ({ name, file: contract.get(name), parent: name }));
    return classes.flatMap(({ name, file, implemented }) => implemented.flatMap((type) => {
      const reserved = [...parents, ...own].find((other) => other.file === type.file && other.name === type.name);
      if (reserved === undefined) return [];
      return [`./${file}: ${name || 'a class'} cannot implement ${type.name}, because the root does; the app can take an interface that extends ${reserved.parent} in its constructor`];
    }));
  }

  /** The interfaces that an app's own ones extend, and that only the root implements. */
  #parents(): string[] {
    return [this.#producerInterface, this.#consumerInterface, this.#folderInterface, this.#userFilesInterface, this.#sharedUserFilesInterface, this.#childProcessesInterface];
  }

  /** The name says what the constructor takes, and identifies a folder or files of the user. */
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
    const parents = this.#parents();
    return `${name} cannot take "${text}" in its constructor; it can only take ${this.#mountInterface} and interfaces that extend ${parents.slice(0, -1).join(', ')} or ${parents.at(-1)}, ` +
      'written as a name and a type, such as "notes: Notes", with the type imported from the file that declares it';
  }

  /** Returns the name of what the root passes, or undefined if it has nothing for this type. */
  #resolve(type: Imported | undefined, own: RootInterface[], contract: Map<string, string>): string | undefined {
    if (type === undefined) return undefined;
    const mount = this.#mountInterface;
    if (type.name === mount && type.file === contract.get(mount)) return mount;
    return own.find((found) => found.file === type.file && found.name === type.name)?.name;
  }
}
