import type { ReactNode } from 'react';
import { UiButton, UiModal } from '../../components/ui';

export function bytes(value: number): string {
  return `${(value / 1024 / 1024).toFixed(1)} МБ`;
}

export function ago(ts: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (seconds < 60) return `${seconds}с`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}м`;
  return `${Math.floor(seconds / 3600)}ч`;
}

export function Kpi({ label, value }: { label: string; value: string }) {
  return <div className="admin-kpi ui-surface"><span>{label}</span><strong>{value}</strong></div>;
}

export function Skeleton() {
  return <div className="admin-skeleton"><span /><span /><span /></div>;
}

export function ConfirmDialog({
  title,
  description,
  action,
  danger,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string;
  description: string;
  action: string;
  danger?: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <UiModal onClose={onCancel} title={title} ariaLabel={title} className="admin-dialog">
      <p className="admin-muted">{description}</p>
      <div className="admin-actions">
        <UiButton variant="ghost" onClick={onCancel}>Отмена</UiButton>
        <UiButton variant={danger ? 'danger' : 'primary'} disabled={busy} onClick={onConfirm}>
          {busy ? 'Выполняем…' : action}
        </UiButton>
      </div>
    </UiModal>
  );
}

