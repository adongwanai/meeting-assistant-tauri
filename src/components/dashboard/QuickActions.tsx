import { useNavigate } from 'react-router-dom';
import { Mic, Upload } from 'lucide-react';
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";

export function QuickActions() {
    const navigate = useNavigate();

    return (
        <Card className="bg-primary/5 border-primary/10">
            <CardContent className="p-6 flex flex-col md:flex-row items-center gap-4 justify-between">
                <div className="space-y-1 text-center md:text-left">
                    <h3 className="text-lg font-semibold">快速开始</h3>
                    <p className="text-sm text-muted-foreground">记录新会议或整理现有内容</p>
                </div>

                <div className="flex gap-3 w-full md:w-auto">
                    <Button
                        size="lg"
                        className="flex-1 md:flex-none gap-2 shadow-lg shadow-primary/20"
                        onClick={() => navigate('/recording')}
                    >
                        <Mic className="h-5 w-5" />
                        开始会议
                    </Button>
                    <Button
                        size="lg"
                        variant="outline"
                        className="flex-1 md:flex-none gap-2 bg-background"
                        onClick={() => navigate('/recordings')}
                    >
                        <Upload className="h-5 w-5" />
                        导入录音
                    </Button>
                    {/* <Button 
            size="lg" 
            variant="ghost" 
            className="flex-1 md:flex-none gap-2"
            onClick={() => navigate('/note/new')}
          >
            <FileText className="h-5 w-5" />
            新建笔记
          </Button> */}
                </div>
            </CardContent>
        </Card>
    );
}
