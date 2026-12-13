/** Checks that the pnpm version which projects must use is old enough for their own minimumReleaseAge. */
export class ReleaseAge {
  readonly #registry: string;
  readonly #request: typeof fetch;

  constructor(registry: string, request: typeof fetch) {
    this.#registry = registry;
    this.#request = request;
  }

  /** Takes a package.json "packageManager" and the minimum age in minutes. */
  async check(packageManager: string, minimumAge: number): Promise<void> {
    const [name, version] = packageManager.split('+', 1)[0].split('@');
    const response = await this.#request(`${this.#registry}/${name}`);
    if (!response.ok) throw new Error(`cf-infra-app: cannot look up the age of ${packageManager}: ${this.#registry} returned ${response.status}`);
    const { time } = await response.json() as { time?: Record<string, string> };
    const published = Date.parse(time?.[version] ?? '');
    if (Number.isNaN(published)) throw new Error(`cf-infra-app: ${this.#registry} does not know when ${packageManager} was published`);
    const allowed = published + minimumAge * 60_000;
    if (Date.now() < allowed) {
      throw new Error(
        `cf-infra-app: packageManager is ${packageManager}, which minimumReleaseAge blocks in every configured project ` +
        `until ${new Date(allowed).toISOString()}; use an older version`,
      );
    }
  }
}
