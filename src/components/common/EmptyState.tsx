import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  variant?: 'list' | 'artwork';
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  variant = 'list',
}: EmptyStateProps) {
  return (
    <div className={'empty-state empty-state--' + variant}>
      <div className="empty-state__symbol" aria-hidden="true">
        <Icon size={22} strokeWidth={1.45} />
      </div>
      <div className="empty-state__copy">
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
    </div>
  );
}
