import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/tauri';
import { Recording } from '../types';

interface RecordingsState {
  recordings: Recording[];
  currentRecording: Recording | null;
  loading: boolean;
  error: string | null;

  fetchRecordings: () => Promise<void>;
  fetchRecording: (id: number) => Promise<void>;
  saveRecording: (recording: Recording) => Promise<number>;
  deleteRecording: (id: number) => Promise<void>;
  setCurrentRecording: (recording: Recording | null) => void;
}

export const useRecordingsStore = create<RecordingsState>((set, get) => ({
  recordings: [],
  currentRecording: null,
  loading: false,
  error: null,

  fetchRecordings: async () => {
    set({ loading: true, error: null });
    try {
      const recordings = await invoke<Recording[]>('get_recordings_overview');
      set({ recordings, loading: false });
    } catch (error) {
      set({ error: String(error), loading: false });
    }
  },

  fetchRecording: async (id: number) => {
    set({ loading: true, error: null });
    try {
      const recording = await invoke<Recording>('get_recording', { id });
      set({ currentRecording: recording, loading: false });
    } catch (error) {
      set({ error: String(error), loading: false });
    }
  },

  saveRecording: async (recording: Recording) => {
    set({ loading: true, error: null });
    try {
      const id = await invoke<number>('save_recording', { recording });
      set({ loading: false });
      await get().fetchRecordings();
      return id;
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  deleteRecording: async (id: number) => {
    set({ loading: true, error: null });
    try {
      await invoke('delete_recording', { id });
      set({ loading: false });
      await get().fetchRecordings();
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  setCurrentRecording: (recording: Recording | null) => {
    set({ currentRecording: recording });
  },
}));
