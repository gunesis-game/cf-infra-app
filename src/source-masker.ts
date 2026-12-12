/** Blanks parts of source code, keeping every offset, so that the rest can be searched safely. */
export class SourceMasker {
  readonly #regexAfter = /(?:^|[(,=:[!&|?{};+\-*%~^<>]|(?<![.\w$])(?:return|typeof|case|in|of|await|yield))$/;

  /** Blanks comments and the contents of strings, templates and regexes. */
  maskLiterals(source: string): string {
    const out = source.split('');
    this.#scan(source, out, 0, false);
    return out.join('');
  }

  /** Blanks everything inside brackets. Literals must be masked first. */
  maskNested(code: string): string {
    let depth = 0;
    return code.replace(/[^\n]/g, (char) => {
      if ('{(['.includes(char)) return depth++ === 0 ? char : ' ';
      if ('})]'.includes(char)) return --depth === 0 ? char : ' ';
      return depth === 0 ? char : ' ';
    });
  }

  /** Returns the end of the source or, inside a template, the closing brace. */
  #scan(source: string, out: string[], from: number, inTemplate: boolean): number {
    let depth = 0;
    for (let i = from; i < source.length; i++) {
      const char = source[i];
      let end: number | undefined;
      if (source.startsWith('//', i)) {
        end = this.#indexOrEnd(source, '\n', i);
        this.#blank(out, i, end);
        i = end - 1;
      } else if (source.startsWith('/*', i)) {
        end = this.#indexOrEnd(source, '*/', i + 2) + 2;
        this.#blank(out, i, end);
        i = end - 1;
      } else if (char === "'" || char === '"' || (char === '/' && this.#startsRegex(out, i))) {
        end = this.#literalEnd(source, i + 1, char);
        this.#blank(out, i + 1, end);
        i = end;
      } else if (char === '`') {
        end = this.#templateEnd(source, out, i + 1);
        this.#blank(out, i + 1, end);
        i = end;
      } else if (char === '{') {
        depth++;
      } else if (char === '}' && depth-- === 0 && inTemplate) {
        return i;
      }
    }
    return source.length;
  }

  #indexOrEnd(source: string, text: string, from: number): number {
    const index = source.indexOf(text, from);
    return index === -1 ? source.length : index;
  }

  /** A slash divides after a value, and starts a regex anywhere else. */
  #startsRegex(out: string[], index: number): boolean {
    let end = index;
    while (end > 0 && /\s/.test(out[end - 1])) end--;
    return this.#regexAfter.test(out.slice(Math.max(0, end - 10), end).join(''));
  }

  #literalEnd(source: string, from: number, quote: string): number {
    let i = from;
    let inClass = false;
    while (i < source.length && (source[i] !== quote || inClass)) {
      if (source[i] === '\\') i++;
      else if (quote === '/' && source[i] === '[') inClass = true;
      else if (quote === '/' && source[i] === ']') inClass = false;
      i++;
    }
    return i;
  }

  #templateEnd(source: string, out: string[], from: number): number {
    let i = from;
    while (i < source.length && source[i] !== '`') {
      if (source[i] === '\\') i += 2;
      else if (source.startsWith('${', i)) i = this.#scan(source, out, i + 2, true) + 1;
      else i++;
    }
    return i;
  }

  #blank(out: string[], from: number, to: number): void {
    for (let i = from; i < Math.min(to, out.length); i++) if (out[i] !== '\n') out[i] = ' ';
  }
}
