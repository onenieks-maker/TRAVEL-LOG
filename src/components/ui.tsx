import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { useBackLayer } from '../lib/backLayer';

// ---------------- Toast ----------------

type ToastType = 'info' | 'success' | 'error';
interface ToastItem {
  id: number;
  msg: string;
  type: ToastType;
}

const ToastCtx = createContext<{ toast: (msg: string, type?: ToastType) => void }>({ toast: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(1);
  const toast = useCallback((msg: string, type: ToastType = 'info') => {
    const id = idRef.current++;
    setItems((prev) => [...prev.slice(-2), { id, msg, type }]);
    setTimeout(() => setItems((prev) => prev.filter((x) => x.id !== id)), 3400);
  }, []);
  const value = useMemo(() => ({ toast }), [toast]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="toast-host" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.type}`} role="status">
            {t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx).toast;
}

// ---------------- Modal ----------------

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  size,
  testId,
  hideClose,
}: {
  title?: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'wide' | 'xwide';
  testId?: string;
  hideClose?: boolean;
}) {
  useBackLayer(true, onClose);
  return (
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`modal ${size || ''}`} role="dialog" aria-modal="true" aria-label={title || 'dialog'} data-testid={testId}>
        {(title || !hideClose) && (
          <div className="modal-head">
            <div>
              {title && <div className="modal-title">{title}</div>}
              {subtitle && <div className="modal-sub">{subtitle}</div>}
            </div>
            {!hideClose && (
              <button className="modal-close" onClick={onClose} aria-label="닫기" type="button">
                <Icon name="close" />
              </button>
            )}
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel = '확인',
  cancelLabel = '취소',
  danger,
  onConfirm,
  onCancel,
  disableConfirm,
  testId = 'confirm-dialog',
}: {
  title: string;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  disableConfirm?: boolean;
  testId?: string;
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      testId={testId}
      footer={
        <>
          <button className="btn btn-white" onClick={onCancel} type="button">
            {cancelLabel}
          </button>
          <button
            className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={disableConfirm}
            type="button"
            data-testid="confirm-ok"
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div style={{ fontSize: 14, color: 'var(--ink-2)', lineHeight: 1.65 }}>{children}</div>
    </Modal>
  );
}

export function EmptyState({
  emoji,
  title,
  sub,
  action,
}: {
  emoji: string;
  title: string;
  sub?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="em-ico">{emoji}</div>
      <div className="em-title">{title}</div>
      {sub && <div className="em-sub">{sub}</div>}
      {action}
    </div>
  );
}
