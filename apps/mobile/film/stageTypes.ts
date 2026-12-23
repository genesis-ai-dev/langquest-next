// What a film's script can do round the phone it films. By itself and importing nothing, since the scripts (e2e/tutorials/
// phone-stage.ts) read it without the app's code.

/** `card`: the memory card inside the phone. `stick`: a card or USB stick plugged in to save on, then taken away. */
export type Plugged = 'card' | 'stick';

/** What goes across with a teammate, as the page counts it: changes and recordings, in and out. */
export interface Swapped { changesIn: number; changesOut: number; recordingsIn: number; recordingsOut: number }

/** The new phone joins the Wi-Fi of Give the app, downloads the app from it, or scans the code and asks as `name`. */
export type NewPhoneDid = 'joins' | 'downloads' | 'asks';

export interface Stage {
  plug(what: Plugged, isIn: boolean): void;
  /** A backup on the stick, by its bytes in base64. */
  file(name: string, base64: string): void;
  /** A teammate's phone comes near, and what each lacks goes across. */
  teammate(profileId: string, swapped: Swapped): void;
  /** What the new person's phone does, seen from the phone that lets them in. */
  newPhone(did: NewPhoneDid, name?: string): void;
  /** On the new person's phone: the teammate tapped Let them in. */
  letIn(): void;
}
