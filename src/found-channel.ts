/** The channel that an app is on. */
export interface FoundChannel {
  /** How messages are delivered: to every subscriber, or to the only one. */
  readonly kind: 'group' | 'hub';
  /** Apps with the same name are on the same channel, whatever package they come from. */
  readonly name: string;
}
