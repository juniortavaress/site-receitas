import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/** "Are you sure?" in the site's own style, replacing the browser's plain confirm box. */
export default function ConfirmDialog({ title, message, confirmLabel = 'Apagar', kicker = 'tem certeza?', onAnswer }) {
  const cancel = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    cancel.current?.focus(); // the safe choice has the focus, so Enter never deletes by accident
    const onKey = (e) => e.key === 'Escape' && onAnswer(false);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onAnswer]);

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onAnswer(false)}>
      <div className="modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title"
        aria-describedby={message ? 'confirm-msg' : undefined}>
        <p className="kicker modal-kicker">{kicker}</p>
        <h2 id="confirm-title" className="h2 sm">{title}</h2>
        {message && <p id="confirm-msg" className="hint confirm-msg">{message}</p>}
        <div className="row modal-actions">
          <button ref={cancel} type="button" className="pill light" onClick={() => onAnswer(false)}>Cancelar</button>
          <button type="button" className="pill danger-solid" onClick={() => onAnswer(true)}>{confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
