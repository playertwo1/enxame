import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type {
  Backend,
  Batch,
  Prefs,
  RunRef,
  SourceRoot,
} from '../../../../contracts/event-v1';

export const WATCH_EVENT_NAME = 'enxame://watch-changed';

export const tauriBackend: Backend = {
  pickSource(): Promise<SourceRoot | null> {
    return invoke<SourceRoot | null>('pick_source');
  },

  listSources(): Promise<SourceRoot[]> {
    return invoke<SourceRoot[]>('list_sources');
  },

  revokeSource(sourceId: string): Promise<void> {
    return invoke<void>('revoke_source', { sourceId });
  },

  listRuns(sourceId: string): Promise<RunRef[]> {
    return invoke<RunRef[]>('list_runs', { sourceId });
  },

  readBatch(a: {
    sourceId: string;
    runKey: string;
    file: 'events' | 'state' | 'board';
    offset: number;
    maxBytes: number;
  }): Promise<Batch> {
    return invoke<Batch>('read_batch', a);
  },

  watch(a: {
    sourceId: string;
    runKey: string;
    generation: number;
  }): Promise<void> {
    return invoke<void>('watch', a);
  },

  unwatch(): Promise<void> {
    return invoke<void>('unwatch');
  },

  onChange(cb: (e: { generation: number }) => void): Promise<() => void> {
    return listen<{ generation: number }>(WATCH_EVENT_NAME, (event) => {
      cb(event.payload);
    });
  },

  getPrefs(): Promise<Prefs> {
    return invoke<Prefs>('get_prefs');
  },

  setPrefs(p: Prefs): Promise<void> {
    return invoke<void>('set_prefs', { prefs: p });
  },

  saveExport(a: {
    suggestedName: string;
    format: 'html' | 'json';
    contents: string;
  }): Promise<'saved' | 'cancelled'> {
    return invoke<'saved' | 'cancelled'>('save_export', a);
  },

  notify(a: { kind: 'human' | 'quota' | 'blocked' | 'signal' }): Promise<void> {
    return invoke<void>('notify', a);
  },
};

export default tauriBackend;
