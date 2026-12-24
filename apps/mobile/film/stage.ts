// How a film's script reaches the phone it films (film/README.md, e2e/tutorials/phone-stage.ts): `window.__film`. Only what
// happens round the phone goes through it, such as a card being plugged in; what a person does, the film does on the screen.
import { plug, putFile } from './phoneStorage';
import type { Stage } from './stageTypes';

const stage: Partial<Stage> = {
  plug,
  file: (name, base64) => putFile({ name, bytes: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)) })
};
(globalThis as { __film?: Partial<Stage> }).__film = stage;

/** The parts of the stage other modules add. */
export function addToStage(more: Partial<Stage>): void { Object.assign(stage, more); }
