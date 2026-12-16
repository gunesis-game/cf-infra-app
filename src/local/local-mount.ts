import type { Mount } from '../contract/mount.ts';

/** Where the app runs locally. Takes its values once, and throws an error on any attempt to change it. */
export class LocalMount implements Mount {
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
