import { randomBytes } from 'node:crypto';
import type { LocalOffer } from './local-offer.ts';

/** The offers of all apps of the local root, by the text that stands for each. */
export class LocalOffers {
  readonly #offers = new Map<string, LocalOffer>();
  /** Too many to guess one. */
  readonly #bytes = 32;

  /** Returns the text. The offer is forgotten when it ends. */
  add(offer: LocalOffer): string {
    const text = randomBytes(this.#bytes).toString('base64url');
    this.#offers.set(text, offer);
    offer.ended.addEventListener('abort', () => this.#offers.delete(text), { once: true });
    return text;
  }

  get(text: string): LocalOffer | undefined {
    return this.#offers.get(text);
  }
}
