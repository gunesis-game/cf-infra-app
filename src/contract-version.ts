/** Compares versions of this package, which are also the versions of the contract. */
export class ContractVersion {
  /** Explains why this package's version cannot judge a package that was configured by another version. */
  problem(own: string, other: unknown): string | undefined {
    const [ours, theirs] = [this.#parse(own), this.#parse(other)];
    if (ours === undefined) throw new Error(`cf-infra-app: its own version ${own} is not valid`);
    if (theirs === undefined) return 'package.json does not say which contract version the package was made for';
    // Like a caret range: before 1.0.0, the second number changes when existing plugins break.
    const breaking = ours[0] === 0 ? 2 : 1;
    const first = ours.findIndex((part, index) => part !== theirs[index]);
    if (first === -1 || (first >= breaking && theirs[first] < ours[first])) return undefined;
    return `the package was made for contract ${other}, which ${own} cannot check`;
  }

  #parse(version: unknown): number[] | undefined {
    const match = typeof version === 'string' ? /^(\d+)\.(\d+)\.(\d+)$/.exec(version) : null;
    return match?.slice(1).map(Number);
  }
}
