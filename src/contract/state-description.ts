import type { StateField } from './state-field.ts';

/** Which data a request is for. The root provides this, and never takes it from the request. */
export interface StateDescription {
  /** The name of the app's package. */
  readonly app: string;
  /** The name of the app's interface that extends `Stateful`. */
  readonly name: string;
  /** What an item looks like in the current version of the app, without `id` and `user`. */
  readonly fields: readonly StateField[];
}
