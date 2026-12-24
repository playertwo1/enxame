import type { Backend } from '../../../../contracts/event-v1';
import { tauriBackend } from './tauri';
import { MemoryBackend, type MemoryTestHandle } from './memory';

export type { MemoryTestHandle };

export interface BackendSelection {
  backend: Backend;
  isDemo: boolean;
  isTest: boolean;
  demoActorCount: number | null;
  memory: MemoryBackend | null;
  testHandle: MemoryTestHandle | null;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function parseUrlFlags(): { demo: boolean; demoActors: number | null; test: boolean } {
  if (typeof window === 'undefined') {
    return { demo: false, demoActors: null, test: false };
  }
  const params = new URLSearchParams(window.location.search);
  const test = params.has('teste');
  const hasDemo = params.has('demo');
  const demoVal = params.get('demo');
  let demoActors: number | null = null;
  if (demoVal !== null && demoVal.trim() !== '') {
    const parsed = Number.parseInt(demoVal, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      demoActors = Math.min(200, parsed);
    }
  }
  return { demo: hasDemo, demoActors, test };
}

let cachedSelection: BackendSelection | null = null;

export function getBackendSelection(): BackendSelection {
  if (cachedSelection) return cachedSelection;

  const flags = parseUrlFlags();
  const useMemory = !isTauriRuntime() || flags.demo || flags.test;

  if (useMemory) {
    const memory = new MemoryBackend(flags.demoActors ?? undefined);
    const testHandle = flags.test ? memory.createTestHandle() : null;
    cachedSelection = {
      backend: memory,
      isDemo: !flags.test || flags.demo,
      isTest: flags.test,
      demoActorCount: flags.demoActors,
      memory,
      testHandle,
    };
    return cachedSelection;
  }

  cachedSelection = {
    backend: tauriBackend,
    isDemo: false,
    isTest: false,
    demoActorCount: null,
    memory: null,
    testHandle: null,
  };
  return cachedSelection;
}

export function createDemoMemoryBackend(actorCount?: number): MemoryBackend {
  return new MemoryBackend(actorCount);
}
