import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { cn } from '../lib/utils';

interface SearchBoxProps {
  placeholder?: string;
  onSearch: (query: string) => void;
  className?: string;
  debounceMs?: number;
  value?: string;
  onChange?: (query: string) => void;
}

export default function SearchBox({
  placeholder = "搜索...",
  onSearch,
  className,
  debounceMs = 300,
  value,
  onChange,
}: SearchBoxProps) {
  const [query, setQuery] = useState(value ?? '');
  const onSearchRef = useRef(onSearch);
  const effectiveQuery = value ?? query;

  useEffect(() => {
    onSearchRef.current = onSearch;
  }, [onSearch]);

  useEffect(() => {
    if (value === undefined) return;
    setQuery(value);
  }, [value]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      onSearchRef.current(effectiveQuery);
    }, debounceMs);

    return () => window.clearTimeout(timer);
  }, [effectiveQuery, debounceMs]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchRef.current(effectiveQuery);
  };

  const updateQuery = (nextValue: string) => {
    if (value === undefined) {
      setQuery(nextValue);
    }
    onChange?.(nextValue);
  };

  return (
    <form onSubmit={handleSubmit} className={cn("relative", className)}>
      <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
      <Input
        type="text"
        value={effectiveQuery}
        onChange={(e) => {
          updateQuery(e.target.value);
        }}
        placeholder={placeholder}
        className="pl-9 pr-8"
      />
      {effectiveQuery && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => {
            updateQuery('');
            onSearch('');
          }}
          className="absolute right-1 top-1/2 transform -translate-y-1/2 h-7 w-7 text-muted-foreground hover:text-foreground"
        >
          <X className="h-3 w-3" />
        </Button>
      )}
    </form>
  );
}
