import { useEffect, useMemo, useState } from 'react';
import { useTagsStore } from '../store';
import type { Tag } from '../types';
import { buildTagName, splitTagName } from '../lib/tagging';
import { EmptyState, Tag as TagBadge } from '../components';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Tags, Plus, Pencil, Trash2 } from 'lucide-react';

const emptyForm = {
  group: '默认',
  name: '',
  color: '#3B82F6',
};

export default function TagsPage() {
  const { tags, loading, fetchTags, createTag, updateTag, deleteTag } = useTagsStore();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [formState, setFormState] = useState(emptyForm);
  const [editingTag, setEditingTag] = useState<Tag | null>(null);
  const [tagToDelete, setTagToDelete] = useState<Tag | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchTags();
  }, [fetchTags]);

  const groupedTags = useMemo(() => {
    const groups = new Map<string, Tag[]>();
    tags.forEach((tag) => {
      const { group } = splitTagName(tag.name);
      const list = groups.get(group) ?? [];
      list.push(tag);
      groups.set(group, list);
    });
    return Array.from(groups.entries());
  }, [tags]);

  const openCreate = () => {
    setEditingTag(null);
    setFormState(emptyForm);
    setDialogOpen(true);
  };

  const openEdit = (tag: Tag) => {
    const { group, label } = splitTagName(tag.name);
    setEditingTag(tag);
    setFormState({
      group: group || '默认',
      name: label,
      color: tag.color || '#3B82F6',
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const name = buildTagName(formState.group, formState.name);
    if (!name) return;

    setSaving(true);
    const payload: Tag = {
      name,
      color: formState.color || '#3B82F6',
    };

    try {
      if (editingTag?.id) {
        await updateTag(editingTag.id, { ...payload, id: editingTag.id });
      } else {
        await createTag(payload);
      }
      setDialogOpen(false);
      setEditingTag(null);
      setFormState(emptyForm);
    } catch (error) {
      alert('保存标签失败：' + (error instanceof Error ? error.message : String(error)));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!tagToDelete?.id) return;
    setDeletingId(tagToDelete.id);
    try {
      await deleteTag(tagToDelete.id);
    } catch (error) {
      alert('删除标签失败：' + (error instanceof Error ? error.message : String(error)));
    } finally {
      setDeletingId(null);
      setTagToDelete(null);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="bg-primary/10 p-2 rounded-lg text-primary">
            <Tags className="h-6 w-6" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">标签管理</h2>
        </div>
        <Button className="gap-2" onClick={openCreate}>
          <Plus className="h-4 w-4" /> 新建标签
        </Button>
      </div>

      {loading ? (
        <div className="text-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-muted-foreground mt-4">加载中...</p>
        </div>
      ) : tags.length === 0 ? (
        <Card className="border-dashed py-12">
          <CardContent>
            <EmptyState
              icon={Tags}
              title="还没有标签"
              description="创建标签可以用于会议分类与检索"
              action={{
                label: '新建标签',
                onClick: openCreate,
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {groupedTags.map(([group, groupTags]) => (
            <Card key={group}>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{group}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {groupTags.map((tag) => {
                  const { label } = splitTagName(tag.name);
                  return (
                    <div key={tag.id} className="flex items-center justify-between">
                      <TagBadge label={label} color={tag.color} />
                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => openEdit(tag)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => setTagToDelete(tag)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingTag ? '编辑标签' : '新建标签'}</DialogTitle>
            <DialogDescription>支持分组/颜色，方便后续检索。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="tag-group">分组</Label>
              <Input
                id="tag-group"
                value={formState.group}
                onChange={(event) => setFormState((prev) => ({ ...prev, group: event.target.value }))}
                placeholder="例如：项目/部门"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tag-name">标签名称</Label>
              <Input
                id="tag-name"
                value={formState.name}
                onChange={(event) => setFormState((prev) => ({ ...prev, name: event.target.value }))}
                placeholder="例如：研发"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tag-color">颜色</Label>
              <div className="flex items-center gap-3">
                <input
                  id="tag-color"
                  type="color"
                  value={formState.color}
                  onChange={(event) => setFormState((prev) => ({ ...prev, color: event.target.value }))}
                />
                <TagBadge label={formState.name || '预览'} color={formState.color} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? '保存中...' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={tagToDelete !== null} onOpenChange={(open) => !open && setTagToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除标签</DialogTitle>
            <DialogDescription>确认删除标签“{tagToDelete?.name}”？</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTagToDelete(null)}>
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
