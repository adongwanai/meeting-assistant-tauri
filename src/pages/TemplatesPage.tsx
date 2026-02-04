import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTemplatesStore } from '../store';
import type { Template } from '../types';
import { EmptyState } from '../components';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { FileText, Plus, Pencil, Trash2, Tags } from 'lucide-react';

const emptyForm = {
  name: '',
  description: '',
  defaultTags: '',
  defaultTodos: '',
};

export default function TemplatesPage() {
  const navigate = useNavigate();
  const {
    templates,
    loading,
    fetchTemplates,
    createTemplate,
    updateTemplate,
    deleteTemplate,
    createMeetingFromTemplate,
  } = useTemplatesStore();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formState, setFormState] = useState(emptyForm);
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);
  const [saving, setSaving] = useState(false);
  const [templateToDelete, setTemplateToDelete] = useState<Template | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  useEffect(() => {
    fetchTemplates();
  }, [fetchTemplates]);

  const parseList = (value: string) => value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);

  const openCreate = () => {
    setEditingTemplate(null);
    setFormState(emptyForm);
    setIsFormOpen(true);
  };

  const openEdit = (template: Template) => {
    setEditingTemplate(template);
    setFormState({
      name: template.name,
      description: template.description ?? '',
      defaultTags: template.default_tags.join(', '),
      defaultTodos: template.default_todos.join('\n'),
    });
    setIsFormOpen(true);
  };

  const handleSave = async () => {
    if (!formState.name.trim()) return;

    setSaving(true);
    const payload: Template = {
      name: formState.name.trim(),
      description: formState.description.trim() || undefined,
      icon: editingTemplate?.icon,
      default_tags: parseList(formState.defaultTags),
      default_todos: parseList(formState.defaultTodos),
    };

    try {
      if (editingTemplate?.id) {
        await updateTemplate(editingTemplate.id, { ...payload, id: editingTemplate.id });
      } else {
        await createTemplate(payload);
      }
      setIsFormOpen(false);
      setEditingTemplate(null);
      setFormState(emptyForm);
    } catch (error) {
      alert('保存模板失败：' + (error instanceof Error ? error.message : String(error)));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!templateToDelete?.id) {
      setTemplateToDelete(null);
      return;
    }

    setDeletingId(templateToDelete.id);
    try {
      await deleteTemplate(templateToDelete.id);
    } catch (error) {
      alert('删除失败：' + (error instanceof Error ? error.message : String(error)));
    } finally {
      setDeletingId(null);
      setTemplateToDelete(null);
    }
  };

  const handleCreateMeeting = async (template: Template) => {
    if (!template.id) return;
    try {
      const meetingId = await createMeetingFromTemplate(template.id);
      navigate(`/detail/${meetingId}`);
    } catch (error) {
      alert('生成会议失败：' + (error instanceof Error ? error.message : String(error)));
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="bg-primary/10 p-2 rounded-lg text-primary">
            <FileText className="h-6 w-6" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">会议模板</h2>
        </div>
        <Button className="gap-2" onClick={openCreate}>
          <Plus className="h-4 w-4" /> 新建模板
        </Button>
      </div>

      {loading ? (
        <div className="text-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-muted-foreground mt-4">加载中...</p>
        </div>
      ) : templates.length === 0 ? (
        <Card className="border-dashed py-12">
          <CardContent>
            <EmptyState
              icon={FileText}
              title="还没有模板"
              description="创建模板可以快速生成会议结构"
              action={{
                label: "新建模板",
                onClick: openCreate,
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {templates.map((template) => (
            <Card key={template.id} className="hover:shadow-md transition-shadow">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center justify-between">
                  <span className="line-clamp-1">{template.name}</span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8"
                      onClick={() => handleCreateMeeting(template)}
                    >
                      使用模板
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => openEdit(template)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      onClick={() => setTemplateToDelete(template)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardTitle>
                {template.description && (
                  <p className="text-sm text-muted-foreground line-clamp-2">{template.description}</p>
                )}
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                    <Tags className="h-3 w-3" /> 默认标签
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {template.default_tags.length > 0 ? (
                      template.default_tags.map((tag) => (
                        <Badge key={tag} variant="secondary" className="font-normal">
                          {tag}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">暂无默认标签</span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-2">默认待办</div>
                  {template.default_todos.length > 0 ? (
                    <ul className="text-sm text-foreground space-y-1 list-disc pl-4">
                      {template.default_todos.slice(0, 4).map((todo) => (
                        <li key={todo} className="line-clamp-1">{todo}</li>
                      ))}
                      {template.default_todos.length > 4 && (
                        <li className="text-xs text-muted-foreground">还有 {template.default_todos.length - 4} 条</li>
                      )}
                    </ul>
                  ) : (
                    <span className="text-xs text-muted-foreground">暂无默认待办</span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingTemplate ? '编辑模板' : '新建模板'}</DialogTitle>
            <DialogDescription>
              {editingTemplate ? '更新模板信息以便复用' : '创建模板以快速生成会议结构'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">模板名称</label>
              <Input
                value={formState.name}
                onChange={(e) => setFormState((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="例如：周会模板"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">描述</label>
              <Textarea
                value={formState.description}
                onChange={(e) => setFormState((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="说明模板用途"
                rows={3}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">默认标签</label>
              <Input
                value={formState.defaultTags}
                onChange={(e) => setFormState((prev) => ({ ...prev, defaultTags: e.target.value }))}
                placeholder="用逗号分隔，例如：产品,项目"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">默认待办</label>
              <Textarea
                value={formState.defaultTodos}
                onChange={(e) => setFormState((prev) => ({ ...prev, defaultTodos: e.target.value }))}
                placeholder="每行一条待办"
                rows={4}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsFormOpen(false)} disabled={saving}>
              取消
            </Button>
            <Button onClick={handleSave} disabled={saving || !formState.name.trim()}>
              {saving ? '保存中...' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={templateToDelete !== null}
        onOpenChange={(open) => {
          if (!open && deletingId === null) {
            setTemplateToDelete(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除模板</DialogTitle>
            <DialogDescription>
              确定要删除模板“{templateToDelete?.name}”吗？此操作无法撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateToDelete(null)} disabled={deletingId !== null}>
              取消
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deletingId !== null}>
              {deletingId !== null ? '删除中...' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
