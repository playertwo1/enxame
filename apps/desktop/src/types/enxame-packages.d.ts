/// <reference types="vite/client" />

declare module '@enxame/core' {
  import type { EnxameEvent, ReadState, RunView } from '../../../../contracts/event-v1';

  export const LIMITS: {
    lineBytes: number;
    labelLen: number;
    idLen: number;
    pathLen: number;
  };

  export const PROHIBITED_FIELDS: readonly string[];

  export function canonical(value: unknown): string;

  export function validateEvent(
    value: unknown,
  ): { ok: true; event: EnxameEvent } | { ok: false; code: string; path: string };

  export interface LineDecoder {
    readonly tail: number;
    push(chunk: Uint8Array): unknown[];
  }

  export function createLineDecoder(): LineDecoder;

  export interface Reader {
    readonly state: ReadState;
    push(input: unknown | unknown[]): void;
    at(seq: number): RunView | null;
  }

  export function createReader(): Reader;
}
