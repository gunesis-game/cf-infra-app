/** The signed-in user. The root provides this after verifying it; an app never creates one. */
export interface Identity {
  /** An ID that stays the same for this user. It is not a name to display. */
  readonly user: string;
  readonly email: string;
}
