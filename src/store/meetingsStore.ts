import { create } from 'zustand';
import { Meeting } from '../types';
import { invoke } from '@tauri-apps/api/tauri';

interface MeetingsState {
  meetings: Meeting[];
  currentMeeting: Meeting | null;
  loading: boolean;
  error: string | null;
  
  fetchMeetings: () => Promise<void>;
  fetchMeeting: (id: number) => Promise<void>;
  saveMeeting: (meeting: Meeting) => Promise<number>;
  deleteMeeting: (id: number) => Promise<void>;
  searchMeetings: (query: string) => Promise<void>;
  setCurrentMeeting: (meeting: Meeting | null) => void;
}

export const useMeetingsStore = create<MeetingsState>((set, get) => ({
  meetings: [],
  currentMeeting: null,
  loading: false,
  error: null,

  fetchMeetings: async () => {
    set({ loading: true, error: null });
    try {
      const meetings = await invoke<Meeting[]>('get_meetings_overview');
      set({ meetings, loading: false });
    } catch (error) {
      set({ error: String(error), loading: false });
    }
  },

  fetchMeeting: async (id: number) => {
    set({ loading: true, error: null });
    try {
      const meeting = await invoke<Meeting>('get_meeting', { id });
      set({ currentMeeting: meeting, loading: false });
    } catch (error) {
      set({ error: String(error), loading: false });
    }
  },

  saveMeeting: async (meeting: Meeting) => {
    set({ loading: true, error: null });
    try {
      const id = await invoke<number>('save_meeting', { meeting });
      set({ loading: false });
      await get().fetchMeetings();
      return id;
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  deleteMeeting: async (id: number) => {
    set({ loading: true, error: null });
    try {
      await invoke('delete_meeting', { id });
      set({ loading: false });
      await get().fetchMeetings();
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  searchMeetings: async (query: string) => {
    set({ loading: true, error: null });
    try {
      const meetings = await invoke<Meeting[]>('search_meetings', { query });
      set({ meetings, loading: false });
    } catch (error) {
      set({ error: String(error), loading: false });
    }
  },

  setCurrentMeeting: (meeting: Meeting | null) => {
    set({ currentMeeting: meeting });
  },
}));
