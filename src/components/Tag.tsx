import { clsx } from 'clsx';

interface TagProps {
  label: string;
  color?: string;
  onRemove?: () => void;
  className?: string;
}

const defaultColors = [
  '#3B82F6', '#10B981', '#F59E0B', '#EF4444',
  '#8B5CF6', '#EC4899', '#06B6D4', '#84CC16'
];

export default function Tag({ label, color, onRemove, className }: TagProps) {
  const tagColor = color || defaultColors[Math.floor(Math.random() * defaultColors.length)];

  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm font-medium text-white",
        className
      )}
      style={{ backgroundColor: tagColor }}
    >
      {label}
      {onRemove && (
        <button
          onClick={onRemove}
          className="ml-1 hover:opacity-80 transition-opacity"
        >
          ✕
        </button>
      )}
    </span>
  );
}
