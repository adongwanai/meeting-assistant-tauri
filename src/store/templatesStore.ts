import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/tauri';
import { Template } from '../types';

interface TemplatesState {
  templates: Template[];
  loading: boolean;
  error: string | null;

  fetchTemplates: () => Promise<void>;
  createTemplate: (template: Template) => Promise<number>;
  updateTemplate: (id: number, template: Template) => Promise<void>;
  deleteTemplate: (id: number) => Promise<void>;
  createMeetingFromTemplate: (templateId: number) => Promise<number>;
}

export const useTemplatesStore = create<TemplatesState>((set, get) => ({
  templates: [],
  loading: false,
  error: null,

  fetchTemplates: async () => {
    set({ loading: true, error: null });
    try {
      const templates = await invoke<Template[]>('get_templates');
      set({ templates, loading: false });
    } catch (error) {
      set({ error: String(error), loading: false });
    }
  },

  createTemplate: async (template: Template) => {
    set({ loading: true, error: null });
    try {
      const id = await invoke<number>('create_template', { template });
      set({ loading: false });
      await get().fetchTemplates();
      return id;
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  updateTemplate: async (id: number, template: Template) => {
    set({ loading: true, error: null });
    try {
      await invoke('update_template', { id, template });
      set({ loading: false });
      await get().fetchTemplates();
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  deleteTemplate: async (id: number) => {
    set({ loading: true, error: null });
    try {
      await invoke('delete_template', { id });
      set({ loading: false });
      await get().fetchTemplates();
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },

  createMeetingFromTemplate: async (templateId: number) => {
    set({ loading: true, error: null });
    try {
      const meetingId = await invoke<number>('create_meeting_from_template', { templateId });
      set({ loading: false });
      return meetingId;
    } catch (error) {
      set({ error: String(error), loading: false });
      throw error;
    }
  },
}));
