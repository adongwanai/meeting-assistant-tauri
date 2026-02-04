import { LucideIcon } from "lucide-react";
import { Card, CardContent } from "../ui/card";
import { cn } from "../../lib/utils";

interface StatCardProps {
    icon: LucideIcon;
    label: string;
    value: string | number;
    subtext?: string;
    trend?: {
        value: number;
        label: string;
        positive: boolean;
    };
    className?: string;
}

export function StatCard({
    icon: Icon,
    label,
    value,
    subtext,
    trend,
    className
}: StatCardProps) {
    return (
        <Card className={cn("hover:shadow-lg transition-all duration-300 group", className)}>
            <CardContent className="p-6">
                <div className="flex items-start justify-between">
                    <div className="space-y-1">
                        <p className="text-sm font-medium text-muted-foreground">{label}</p>
                        <h3 className="text-2xl font-bold tracking-tight">{value}</h3>
                    </div>
                    <div className="p-2 bg-primary/10 rounded-full text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                        <Icon className="h-5 w-5" />
                    </div>
                </div>

                {(subtext || trend) && (
                    <div className="mt-4 flex items-center gap-2 text-xs">
                        {trend && (
                            <span className={cn(
                                "font-medium px-1.5 py-0.5 rounded",
                                trend.positive
                                    ? "text-green-700 bg-green-100 dark:bg-green-900/30 dark:text-green-400"
                                    : "text-red-700 bg-red-100 dark:bg-red-900/30 dark:text-red-400"
                            )}>
                                {trend.value > 0 ? '+' : ''}{trend.value}%
                            </span>
                        )}
                        {subtext && (
                            <span className="text-muted-foreground">{subtext}</span>
                        )}
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
