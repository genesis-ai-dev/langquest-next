// Types for scripts/card-picture.mjs, which is plain Node so that the job and the Workers read the same rules.
export type Look = string;
export interface PicturePart { kind: 'row' | 'button' | 'note' | 'question' | 'code' | 'sound' | 'film' | 'mic' | 'lines' | 'bar'; text?: string; small?: string; look?: Look; mark?: 'ok' | 'no'; full?: number }
export interface PicturePiece { kind: 'phone' | 'computer' | 'box' | 'person' | 'arrow' | 'speech'; text?: string; look?: Look; mark?: 'ok' | 'no'; parts?: PicturePart[] }
export interface PictureSide { scene: PicturePiece[]; caption: string }
/** The picture on an issue's card: a case, what a person sees today, and what they see with the fix. */
export interface CardPicture { say: string; now: PictureSide; fix: PictureSide }
export interface PictureRule { text?: number; must?: boolean; small?: number; full?: boolean; looks: string[]; mark: boolean; parts?: number }
export declare const PIECES: Record<PicturePiece['kind'], PictureRule>;
export declare const PARTS: Record<PicturePart['kind'], PictureRule>;
export declare const PICTURE_LIMITS: { pieces: number; word: number; say: number; caption: number; sentences: number; letters: number };
export declare const PICTURE_BYTES: number;
export declare const MARKS: string[];
export declare function pictureTexts(picture: CardPicture): { at: string; text: string; sentence: boolean; code?: true }[];
export declare function shapeProblems(picture: unknown): string[];
