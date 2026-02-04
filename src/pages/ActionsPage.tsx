import { useEffect, useState } from 'react';
import { useActionsStore } from '../store';
import { EmptyState } from '../components';
import type { ActionItem } from '../types';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { CheckSquare, Plus, Trash2, Calendar as CalendarIcon, User } from 'lucide-react';
import { cn } from '../lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "../components/ui/dialog";

export default function ActionsPage() {
  const { actions, loading, fetchActions, fetchUpcomingActions, createAction, updateActionStatus, deleteAction } = useActionsStore();
  const [filter, setFilter] = useState('all');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [actionToDelete, setActionToDelete] = useState<ActionItem | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [newAction, setNewAction] = useState({
    content: '',
    assignee: '',
    due_date: '',
    priority: 'medium',
    status: 'pending'
  });

  useEffect(() => {
    fetchActions();
  }, [fetchActions]);

  useEffect(() => {
    if (filter === 'upcoming') {
      fetchUpcomingActions(7);
    } else {
      fetchActions();
    }
  }, [filter, fetchActions, fetchUpcomingActions]);

  const filteredActions = actions.filter((a) => {
    if (filter === 'all' || filter === 'upcoming') return true;
    return a.status === filter;
  });

  const handleStatusChange = async (id: number, status: string) => {
    await updateActionStatus(id, status);
  };

  const handleDelete = async () => {
    if (!actionToDelete?.id) {
      alert('无效的行动项ID');
      setActionToDelete(null);
      return;
    }

    setDeletingId(actionToDelete.id);
    try {
      await deleteAction(actionToDelete.id);
    } catch (error) {
      const errorMsg = '删除失败：' + (error instanceof Error ? error.message : String(error));
      alert(errorMsg);
    } finally {
      setDeletingId(null);
      setActionToDelete(null);
    }
  };

  const handleCreate = async () => {
    if (!newAction.content.trim()) return;

    try {
      await createAction({
        ...newAction,
        created_at: new Date().toISOString(),
      });

      setIsDialogOpen(false);
      setNewAction({
        content: '',
        assignee: '',
        due_date: '',
        priority: 'medium',
        status: 'pending'
      });
    } catch (error) {
      alert('创建行动项失败：' + (error instanceof Error ? error.message : String(error)));
    }
  };

  const statusMap: Record<string, { label: string, color: string }> = {
    'pending': { label: '待办', color: 'bg-yellow-100 text-yellow-800' },
    'inprogress': { label: '进行中', color: 'bg-blue-100 text-blue-800' },
    'completed': { label: '已完成', color: 'bg-green-100 text-green-800' },
  };

  const priorityMap: Record<string, { label: string, color: string }> = {
    'high': { label: '高', color: 'bg-red-100 text-red-800' },
    'medium': { label: '中', color: 'bg-orange-100 text-orange-800' },
    'low': { label: '低', color: 'bg-slate-100 text-slate-800' },
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="bg-primary/10 p-2 rounded-lg text-primary">
            <CheckSquare className="h-6 w-6" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">行动项追踪</h2>
        </div>
        <Button className="gap-2" onClick={() => setIsDialogOpen(true)}>
          <Plus className="h-4 w-4" /> 新建行动项
        </Button>
      </div>

      <div className="flex gap-2 pb-4 border-b overflow-x-auto">
        {['all', 'pending', 'inprogress', 'completed', 'upcoming'].map((f) => (
          <Button
            key={f}
            variant={filter === f ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setFilter(f)}
            className="rounded-full"
          >
            {f === 'all' ? '全部' : f === 'upcoming' ? '即将到期' : statusMap[f]?.label || f}
          </Button>
        ))}
      </div>

      {loading ? (
        <div className="text-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-muted-foreground mt-4">加载中...</p>
        </div>
      ) : actions.length === 0 ? (
        <Card className="border-dashed py-12">
          <CardContent>
            <EmptyState
              icon={CheckSquare}
              title={filter === 'all' ? "还没有行动项" : "没有符合条件的行动项"}
              description="从会议中创建待办事项或手动添加"
              action={{
                label: "新建行动项",
                onClick: () => setIsDialogOpen(true)
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredActions.map((action) => (
            <Card key={action.id} className="hover:shadow-md transition-shadow">
              <CardContent className="p-5 space-y-4">
                <div>
                  <p className="font-semibold text-foreground mb-2 line-clamp-2">{action.content}</p>
                  <div className="flex flex-col gap-1 text-sm text-muted-foreground">
                    {action.assignee && (
                      <span className="flex items-center gap-1"><User className="h-3 w-3" /> 负责人: {action.assignee}</span>
                    )}
                    {action.due_date && (
                      <span className="flex items-center gap-1"><CalendarIcon className="h-3 w-3" /> 截止: {action.due_date}</span>
                    )}
                  </div>
                </div>

                <div className="flex gap-2">
                  <Badge variant="secondary" className={cn("font-normal border-0", priorityMap[action.priority]?.color)}>
                    {priorityMap[action.priority]?.label || action.priority}
                  </Badge>
                  <Badge variant="secondary" className={cn("font-normal border-0", statusMap[action.status]?.color)}>
                    {statusMap[action.status]?.label || action.status}
                  </Badge>
                </div>

                <div className="pt-4 border-t flex items-center gap-2">
                  <select
                    value={action.status}
                    onChange={(e) => handleStatusChange(action.id!, e.target.value)}
                    className="flex-1 h-9 px-3 rounded-md border border-input bg-background text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                  >
                    <option value="pending">待办</option>
                    <option value="inprogress">进行中</option>
                    <option value="completed">已完成</option>
                  </select>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setActionToDelete(action)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建行动项</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">内容</label>
              <Input
                placeholder="请输入行动项内容"
                value={newAction.content}
                onChange={(e) => setNewAction({ ...newAction, content: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">负责人</label>
                <Input
                  placeholder="负责人"
                  value={newAction.assignee}
                  onChange={(e) => setNewAction({ ...newAction, assignee: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">优先级</label>
                <select
                  className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  value={newAction.priority}
                  onChange={(e) => setNewAction({ ...newAction, priority: e.target.value })}
                >
                  <option value="high">高</option>
                  <option value="medium">中</option>
                  <option value="low">低</option>
                </select>
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">截止日期</label>
              <Input
                type="date"
                value={newAction.due_date}
                onChange={(e) => setNewAction({ ...newAction, due_date: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>取消</Button>
            <Button onClick={handleCreate}>创建</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={actionToDelete !== null}
        onOpenChange={(open) => {
          if (!open && deletingId === null) {
            setActionToDelete(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除行动项</DialogTitle>
            <DialogDescription>
              确定要删除行动项“{actionToDelete?.content}”吗？此操作无法撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setActionToDelete(null)}
              disabled={deletingId !== null}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deletingId !== null}
            >
              {deletingId !== null ? '删除中...' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
