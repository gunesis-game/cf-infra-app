import type { Mount } from '../contract/mount.ts';

/**
 * For testing only.
 * Where the app runs in the test root. Takes its values once, and throws an error on any attempt to change it.
 */
export class TestMount implements Mount {
  declare readonly pathUrl: URL;

  constructor(address: string) {
    // Own properties, because deleting one that is only inherited would silently do nothing.
    Object.defineProperties(this, {
      // A new URL each time, because even a frozen one can be modified.
      pathUrl: { enumerable: true, get: () => new URL(address) },
    });
    Object.freeze(this);
  }
}
