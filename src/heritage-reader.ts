import type { Heritage } from './heritage.ts';
import type { HeritageType } from './heritage-type.ts';

/** Reads what a class or interface extends or implements, also if those types have type arguments with braces. */
export class HeritageReader {
  /**
   * Takes code with its literals masked, the position after the word "class" or "interface", and the keyword
   * before the types. Returns undefined if no declaration starts there.
   */
  read(code: string, start: number, keyword: 'extends' | 'implements'): Heritage | undefined {
    const end = this.#bodyStart(code, start);
    if (end === undefined) return undefined;
    const head = code.slice(start, end);
    const top = this.#maskBrackets(head);
    const found = new RegExp(`(?<![.\\w$])${keyword}(?![\\w$])`).exec(top);
    const types: HeritageType[] = [];
    if (found) {
      let from = found.index + keyword.length;
      for (const part of top.slice(from).split(',')) {
        types.push(this.#type(head.slice(from, from + part.length), start + from));
        from += part.length + 1;
      }
    }
    return { types, body: end + 1 };
  }

  #type(text: string, start: number): HeritageType {
    const open = text.indexOf('<');
    if (open === -1) return { name: text.trim(), argument: undefined, argumentStart: start };
    return { name: text.slice(0, open).trim(), argument: text.slice(open + 1, text.lastIndexOf('>')), argumentStart: start + open + 1 };
  }

  /** Returns the position of the first brace that is not inside other brackets. */
  #bodyStart(code: string, start: number): number | undefined {
    let depth = 0;
    for (let i = start; i < code.length; i++) {
      if (depth === 0 && code[i] === '{') return i;
      if (depth === 0 && ';:=})]'.includes(code[i])) return undefined;
      depth += this.#step(code, i);
    }
    return undefined;
  }

  #maskBrackets(code: string): string {
    let depth = 0;
    return code.replace(/[^\n]/g, (char, index: number) => {
      const before = depth;
      depth += this.#step(code, index);
      return before === 0 && depth === 0 ? char : ' ';
    });
  }

  /** The end of an arrow does not close anything. */
  #step(code: string, index: number): number {
    if ('<{(['.includes(code[index])) return 1;
    if (code[index] === '>' && code[index - 1] === '=') return 0;
    return '>})]'.includes(code[index]) ? -1 : 0;
  }
}
