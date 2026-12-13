import type { ContractInterface } from './contract-interface.ts';
import type { SourceMasker } from './source-masker.ts';

/** Finds the interfaces, and the members each one requires, in the contract's source. */
export class InterfaceReader {
  readonly #masker: SourceMasker;

  constructor(masker: SourceMasker) {
    this.#masker = masker;
  }

  read(contract: Map<string, string>): Map<string, ContractInterface> {
    const own = new Map<string, ContractInterface>();
    const parents = new Map<string, string[]>();
    for (const [file, source] of contract) {
      const code = this.#masker.maskLiterals(source);
      const top = this.#masker.maskNested(code);
      for (const match of top.matchAll(/\bexport\s+interface\s+(\w+)(?:<(?:[^<>]|<[^<>]*>)*>)?(?:\s+extends\s+([^{]+))?\s*\{/g)) {
        const open = match.index + match[0].length;
        const body = this.#masker.maskNested(code.slice(open, top.indexOf('}', open)));
        const members = [...body.matchAll(/(?:^|;)\s*(?:readonly\s+)?(\w+)\s*[(:<]/g)].map((member) => member[1]);
        own.set(match[1], { file, members });
        parents.set(match[1], match[2]?.split(',').map((name) => name.trim()) ?? []);
      }
    }
    return new Map([...own].map(([name, { file }]) => [name, { file, members: this.#members(name, own, parents) }]));
  }

  #members(name: string, own: Map<string, ContractInterface>, parents: Map<string, string[]>): string[] {
    const inherited = (parents.get(name) ?? []).flatMap((parent) => this.#members(parent, own, parents));
    return [...(own.get(name)?.members ?? []), ...inherited];
  }
}
