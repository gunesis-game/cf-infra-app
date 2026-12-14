import type { ConstructorParameter } from './constructor-parameter.ts';
import type { Imported } from './imported.ts';
import type { SourceMasker } from './source-masker.ts';

/** Reads what a class's constructor takes. */
export class ConstructorReader {
  readonly #masker: SourceMasker;

  constructor(masker: SourceMasker) {
    this.#masker = masker;
  }

  /**
   * Takes the class body with its literals masked, with everything inside brackets blanked too, and as it was written
   * for the explanations.
   * Returns undefined if the class has no constructor of its own.
   */
  read(code: string, body: string, source: string, imported: Map<string, Imported>): ConstructorParameter[] | undefined {
    const match = /(?<![.\w$#])constructor\s*\(([^)]*)\)\s*\{/d.exec(body);
    if (!match?.indices) return undefined;
    const text = code.slice(...match.indices[1]);
    const written = source.slice(...match.indices[1]);
    const parameters: ConstructorParameter[] = [];
    let start = 0;
    for (const part of this.#maskTypeArguments(this.#masker.maskNested(text)).split(',')) {
      const original = written.slice(start, start + part.length).trim().replace(/\s+/g, ' ');
      const empty = text.slice(start, start + part.length).trim() === '';
      start += part.length + 1;
      if (empty) continue;
      const type = /^\s*(?:[$\p{ID_Continue}]+|\{\s*\})\s*:\s*([$\p{ID_Continue}]+)\s*$/u.exec(part)?.[1];
      parameters.push({ text: original, type: type === undefined ? undefined : imported.get(type) });
    }
    return parameters;
  }

  /** They can have commas. Arrows are blanked first, because they do not close anything. */
  #maskTypeArguments(code: string): string {
    let masked = code.replaceAll('=>', '  ');
    for (let previous = ''; previous !== masked;) {
      previous = masked;
      masked = masked.replace(/<[^<>]*>/g, (text) => ' '.repeat(text.length));
    }
    return masked;
  }
}
