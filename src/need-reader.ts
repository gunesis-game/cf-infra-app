import type { FoundNeed } from './found-need.ts';
import type { Imported } from './imported.ts';
import type { NeedReport } from './need-report.ts';

/** Reads what an app needs to keep data, such as "{ data: Folder; backup: Folder }". */
export class NeedReader {
  readonly #kinds: string[];

  /** Takes the interfaces of the contract that an app can need. */
  constructor(kinds: string[]) {
    this.#kinds = kinds;
  }

  /**
   * Takes the description with its literals masked, and as it was written for the explanations, what its file
   * imports, and the file of every interface of the contract.
   */
  read(code: string, source: string, imported: Map<string, Imported>, contract: Map<string, string>): NeedReport {
    const kinds = this.#kinds.join(' or ');
    const example = `"data: ${this.#kinds[0]}"`;
    const braces = /^\s*\{(.*)\}\s*$/s.exec(code);
    if (!braces) return { problems: [`must describe what it needs between braces, such as "StateStore<{ data: ${this.#kinds[0]} }>"`], needs: [] };
    const start = code.indexOf('{') + 1;
    const body = braces[1];
    const pattern = /\s*(?:readonly\s+)?([$_\p{ID_Start}][$\p{ID_Continue}]*)\s*:\s*([$_\p{ID_Start}][$\p{ID_Continue}]*)[^\S\n]*(?:[;,\n]|$)/uy;
    const problems: string[] = [];
    const needs: FoundNeed[] = [];
    let end = 0;
    while (body.slice(end).trim() !== '') {
      pattern.lastIndex = end;
      const match = pattern.exec(body);
      const type = match ? imported.get(match[2]) : undefined;
      const kind = this.#kinds.find((name) => type?.name === name && type.file === contract.get(name));
      if (!match || kind === undefined) {
        const label = source.slice(start + end, start + body.length).trim().split(/[;\n]/, 1)[0].trim();
        const files = this.#kinds.map((name) => contract.get(name)).join(' or ');
        problems.push(`cannot need "${label}"; it can only need ${kinds}, written as a name and a type, such as ${example}, with the type imported from ${files}`);
        break;
      }
      const name = match[1];
      if (needs.some((need) => need.name === name)) problems.push(`has the need "${name}" more than once`);
      needs.push({ name, kind });
      end = pattern.lastIndex;
    }
    return { problems, needs };
  }
}
