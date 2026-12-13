/** Checks what an app declares about where it is mounted: its path. */
export class MountChecker {
  readonly #field: string;

  /** Takes the package.json field that holds the declaration, for the explanations. */
  constructor(field: string) {
    this.#field = field;
  }

  isMissing(declaration: Record<string, unknown>): boolean {
    return declaration.pathUrl === undefined && declaration.state === undefined;
  }

  check(declaration: Record<string, unknown>): string[] {
    return [
      ...this.#checkPath(declaration.pathUrl).map((problem) => `"${this.#field}.pathUrl" in package.json ${problem}`),
      ...this.#checkState(declaration.state).map((problem) => `"${this.#field}.state" in package.json ${problem}`),
    ];
  }

  #checkPath(value: unknown): string[] {
    if (value === undefined) return ['is missing; declare the path of the app, for example "https://app.invalid/notes/"'];
    const written = typeof value === 'string' ? /^https?:\/\/[^/\\?#]+(.*)$/is.exec(value) : null;
    const url = written && URL.parse(written[0]);
    if (!written || !url) return ['is not a valid URL, such as "https://app.invalid/notes/"'];
    const problems: string[] = [];
    if (url.username !== '' || url.password !== '') problems.push('has a user name or password, which would be lost');
    if (/[?#]/.test(written[1])) problems.push('has a query or fragment, which would be lost');
    const path = written[1].replace(/[?#].*$/s, '');
    if (!path.endsWith('/')) problems.push('has a path that does not end in "/"');
    // The root uses the path as it is, so it may not mean anything else than what is written.
    else if (path !== url.pathname) problems.push(`has a path that would become "${url.pathname}"; write it like that`);
    return problems;
  }

  /** Apps declared this before their interfaces that extend Stateful said it. */
  #checkState(value: unknown): string[] {
    return value === undefined ? [] : ['is no longer used; remove it, because the interfaces that extend Stateful say it'];
  }
}
