import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Dialog({ title, onClose, children, closeOnBackdrop = true, actions }: {
  title: string; onClose: () => void; children: ReactNode; closeOnBackdrop?: boolean; actions?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="app-dialog" aria-label={title} onClose={onClose}
    onClick={event => {
      if (!closeOnBackdrop || event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.current?.close();
    }}>
    <div className="dialog-heading"><h2>{title}</h2><div className="dialog-heading-actions">{actions}<button type="button" autoFocus aria-label="Sulje ikkuna" onClick={() => dialog.current?.close()}><X size={19} /></button></div></div>
    <div className="dialog-content" role="region" aria-label={`${title} – sisältö`} tabIndex={0}>{children}</div>
  </dialog>;
}
