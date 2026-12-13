import { dirname, resolve } from 'node:path';
import type { ContractInterface } from './contract-interface.ts';
import type { EntryReport } from './entry-report.ts';
import type { SourceMasker } from './source-masker.ts';
import type { TextFiles } from './text-files.ts';

/** Checks that a file only exports one class, which implements contract interfaces. */
export class EntryChecker {
  readonly #files: TextFiles;
  readonly #masker: SourceMasker;
  readonly #contractDir: string;

  constructor(files: TextFiles, masker: SourceMasker, contractDir: string) {
    this.#files = files;
    this.#masker = masker;
    this.#contractDir = contractDir;
  }

  check(dir: string, path: string, interfaces: Map<string, ContractInterface>): EntryReport {
    const source = this.#files.read(path);
    const code = this.#masker.maskLiterals(source);
    const top = this.#masker.maskNested(code);
    const imported = this.#importedInterfaces(dir, path, source, code, interfaces);
    const problems: string[] = [];
    const implemented: string[] = [];
    let classes = 0;

    for (const match of top.matchAll(/(?<![.\w$])export(?![\w$])/g)) {
      const declaration = /^export\s+(?:default\s+)?class\b([^{]*)\{/.exec(top.slice(match.index));
      const names = /\bimplements\s+(.+)$/s.exec(declaration?.[1] ?? '')?.[1].split(',') ?? [];
      const contracts = names.flatMap((name) => imported.get(name.trim()) ?? []);
      const label = source.slice(match.index).split('\n', 1)[0].trim();
      if (!declaration || contracts.length === 0) {
        problems.push(`"${label}" is not allowed; only export the class that implements ${[...interfaces.keys()].join(' or ')} from ${this.#contractDir}/`);
        continue;
      }
      // The root takes the only export, so that the class can have any name.
      if (++classes > 1) problems.push(`"${label}" is not allowed; only export one class per file`);
      const open = match.index + declaration[0].length;
      const body = this.#masker.maskNested(code.slice(open, top.indexOf('}', open)));
      for (const name of contracts) {
        implemented.push(name);
        const missing = interfaces.get(name)?.members.filter((member) => !this.#declares(body, member)) ?? [];
        problems.push(...missing.map((member) => `"${label}" does not implement ${name}.${member}`));
      }
      if (this.#requiresArguments(code.slice(open), body)) problems.push(`"${label}" has a constructor that needs arguments; the root calls it without any`);
    }
    return { problems, implemented };
  }

  /** Maps each local name to the contract interface it was imported from. */
  #importedInterfaces(
    dir: string,
    path: string,
    source: string,
    code: string,
    interfaces: Map<string, ContractInterface>,
  ): Map<string, string> {
    const imported = new Map<string, string>();
    for (const match of code.matchAll(/\bimport\s+(?:type\s+)?\{([^}]*)\}\s*from\s*(['"])/g)) {
      const start = match.index + match[0].length;
      const file = resolve(dirname(path), source.slice(start, code.indexOf(match[2], start)));
      for (const item of match[1].split(',')) {
        const [name, alias = name] = item.trim().replace(/^type\s+/, '').split(/\s+as\s+/);
        const known = interfaces.get(name);
        if (known && file === resolve(dir, this.#contractDir, known.file)) imported.set(alias, name);
      }
    }
    return imported;
  }

  /** Takes the class body as it is, and with everything inside brackets blanked. */
  #requiresArguments(code: string, body: string): boolean {
    const match = /(?<![.\w$#])constructor\s*\(([^)]*)\)\s*\{/d.exec(body);
    if (!match?.indices) return false;
    // Arrows are blanked so that only defaults have an equals sign, and type arguments because they can have commas.
    let parameters = this.#masker.maskNested(code.slice(...match.indices[1])).replaceAll('=>', '  ');
    for (let previous = ''; previous !== parameters;) {
      previous = parameters;
      parameters = parameters.replace(/<[^<>]*>/g, '');
    }
    return parameters.split(',').some((parameter) => parameter.trim() !== '' && !/^\s*(?:\.\.\.|[\w$]+\s*\?)|=/.test(parameter));
  }

  #declares(classBody: string, member: string): boolean {
    return new RegExp(`(?<![.\\w$#])${member}\\s*[(<=:;!]`).test(classBody);
  }
}
