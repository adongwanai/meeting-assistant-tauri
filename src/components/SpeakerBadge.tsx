import { Badge } from "./ui/badge";
import { cn } from "../lib/utils";

interface SpeakerBadgeProps {
  name: string;
  color?: string;
  className?: string;
}

const speakerColors = [
  'bg-blue-100 text-blue-800 hover:bg-blue-100',
  'bg-green-100 text-green-800 hover:bg-green-100',
  'bg-yellow-100 text-yellow-800 hover:bg-yellow-100',
  'bg-red-100 text-red-800 hover:bg-red-100',
  'bg-purple-100 text-purple-800 hover:bg-purple-100',
  'bg-pink-100 text-pink-800 hover:bg-pink-100',
];

export default function SpeakerBadge({ name, color, className }: SpeakerBadgeProps) {
  const colorIndex = name.length % speakerColors.length;
  const defaultColorClass = speakerColors[colorIndex];

  return (
    <Badge
      variant="secondary"
      className={cn(
        "gap-1.5 px-2.5 py-0.5 font-medium border-0",
        color ? "" : defaultColorClass,
        className
      )}
      style={color ? { backgroundColor: color + '20', color: color } : undefined}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70"></span>
      {name}
    </Badge>
  );
}
