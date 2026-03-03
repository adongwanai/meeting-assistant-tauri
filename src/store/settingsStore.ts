import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/tauri';

interface Settings {
  asrServiceUrl: string;
  llmServiceUrl: string;
  autoGenerateTitle: boolean;
}

interface SettingsState {
  settings: Settings;
  loading: boolean;
  error: string | null;

  fetchSettings: () => Promise<void>;
  updateSettings: (settings: Partial<Settings>) => Promise<void>;
  discoverServices: () => Promise<any[]>;
}

const defaultSettings: Settings = {
  asrServiceUrl: 'http://localhost:8000/asr',
  llmServiceUrl: 'http://localhost:8080/v1/chat/completions',
  autoGenerateTitle: true,
};

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: defaultSettings,
  loading: false,
  error: null,

  fetchSettings: async () => {
    set({ loading: true, error: null });
    try {
      const settings = await invoke<Settings>('get_settings');
      set({ settings, loading: false });
    } catch (error) {
      set({ settings: defaultSettings, loading: false });
    }
  },

  updateSettings: async (updates: Partial<Settings>) => {
    set({ loading: true, error: null });
    try {
      await invoke('update_settings', { settings: { ...defaultSettings, ...updates } });
      set((state) => ({ settings: { ...state.settings, ...updates }, loading: false }));
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  discoverServices: async () => {
    set({ loading: true, error: null });
    try {
      const services = await invoke<any[]>('discover_local_services');
      set({ loading: false });
      return services;
    } catch (error) {
      set({ error: String(error), loading: false });
      return [];
    }
  },
}));
