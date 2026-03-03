import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/tauri';
import type { Tag } from '../types';

interface TagsState {
  tags: Tag[];
  loading: boolean;
  error: string | null;

  fetchTags: () => Promise<void>;
  createTag: (tag: Tag) => Promise<number>;
  updateTag: (id: number, tag: Tag) => Promise<void>;
  deleteTag: (id: number) => Promise<void>;
}

export const useTagsStore = create<TagsState>((set, get) => ({
  tags: [],
  loading: false,
  error: null,

  fetchTags: async () => {
    set({ loading: true, error: null });
    try {
      const tags = await invoke<Tag[]>('get_tags');
      set({ tags, loading: false });
    } catch (error) {
      set({ error: String(error), loading: false });
    }
  },

  createTag: async (tag: Tag) => {
    set({ loading: true, error: null });
    try {
      const id = await invoke<number>('create_tag', { tag });
      set({ loading: false });
      await get().fetchTags();
      return id;
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  updateTag: async (id: number, tag: Tag) => {
    set({ loading: true, error: null });
    try {
      await invoke('update_tag', { id, tag });
      set({ loading: false });
      await get().fetchTags();
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  deleteTag: async (id: number) => {
    set({ loading: true, error: null });
    try {
      await invoke('delete_tag', { id });
      set({ loading: false });
      await get().fetchTags();
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },
}));
