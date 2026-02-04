import { LucideIcon } from "lucide-react";
import { Button } from "./ui/button";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: {
    label: string;
    onClick: () => void;
  };
}

export default function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-4">
      <div className="bg-muted p-4 rounded-full mb-6 relative group">
        <Icon className="h-10 w-10 text-muted-foreground group-hover:text-primary transition-colors duration-300" />
      </div>
      <h3 className="text-xl font-semibold text-foreground mb-2">{title}</h3>
      {description && (
        <p className="text-muted-foreground mb-8 max-w-md">{description}</p>
      )}
      {action && (
        <Button
          onClick={action.onClick}
          size="lg"
          className="shadow-md hover:shadow-lg transition-all"
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}
