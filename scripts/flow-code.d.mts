// Types for scripts/flow-code.mjs, which is plain Node so that workflows run it before `npm ci`. The shape of the flow
// is apps/admin/map/model.ts's StageMap; here only what the code reads of it.
export interface FlowRule { text: string; locked?: boolean; is?: string }
export interface FlowGroup { to: string; any: FlowRule[] }
export interface FlowExit { id: string; label: string; to: string | null }
export interface FlowStage {
  id: string; kind: string; area: string; name: string; settings: Record<string, unknown>;
  exits: FlowExit[]; rules?: FlowGroup[]; otherwise?: string;
}
export interface Flow { stages: FlowStage[]; launch?: string }
export interface FlowStep { stage: string; exit: string | undefined; rule: string | null; to: string | null }

export declare function stageIn(flow: Flow, id: string): FlowStage | null;
export declare function goesTo(flow: Flow, id: string, exit: string): string | null;
export declare function numberIn(value: unknown): number | null;
export declare const LIMITS: Record<string, Record<string, [least: number, most: number]>>;
export declare function limitOf(flow: Flow, id: string, key: string): number;
export declare function videoTries(flow: Flow): number;
export declare const RULES: Record<string, Record<string, string[]>>;
export declare function decide(flow: Flow, id: string, facts: Record<string, boolean | undefined>): FlowStep;
export declare function walk(flow: Flow, from: string, facts: Record<string, Record<string, boolean | undefined>>): FlowStep[];
export declare function rulesTo(flow: Flow, id: string, to: string): string[];
export declare const LINES: Record<string, Record<string, string[]>>;
export declare const TOLD: string[];
export declare function withRules<T extends Flow>(today: Flow, draft: T): T;
export declare function codeNeeds(today: Flow, draft: Flow): string[];
export declare function flowFaults(flow: Flow): string[];
