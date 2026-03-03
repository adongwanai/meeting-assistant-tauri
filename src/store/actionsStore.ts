import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/tauri';
import { ActionItem, CreateActionItem } from '../types';

interface ActionsState {
  actions: ActionItem[];
  loading: boolean;
  error: string | null;

  fetchActions: () => Promise<void>;
  fetchUpcomingActions: (days: number) => Promise<void>;
  createAction: (action: CreateActionItem) => Promise<number>;
  deleteAction: (id: number) => Promise<void>;
  updateActionStatus: (id: number, status: string) => Promise<void>;
}

export const useActionsStore = create<ActionsState>((set, get) => ({
  actions: [],
  loading: false,
  error: null,

  fetchActions: async () => {
    set({ loading: true, error: null });
    try {
      const actions = await invoke<ActionItem[]>('get_all_action_items');
      set({ actions, loading: false });
    } catch (error) {
      set({ error: String(error), loading: false });
    }
  },

  fetchUpcomingActions: async (days: number) => {
    set({ loading: true, error: null });
    try {
      const actions = await invoke<ActionItem[]>('get_upcoming_action_items', { days });
      set({ actions, loading: false });
    } catch (error) {
      set({ error: String(error), loading: false });
    }
  },

  createAction: async (action: CreateActionItem) => {
    set({ loading: true, error: null });
    try {
      const id = await invoke<number>('create_action_item', { item: action });
      set({ loading: false });
      await get().fetchActions();
      return id;
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  deleteAction: async (id: number) => {
    set({ loading: true, error: null });
    try {
      await invoke('delete_action_item', { id });
      set({ loading: false });
      await get().fetchActions();
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  updateActionStatus: async (id: number, status: string) => {
    set({ loading: true, error: null });
    try {
      await invoke('update_action_item', { id, updates: { status } });
      set({ loading: false });
      await get().fetchActions();
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },
}));
