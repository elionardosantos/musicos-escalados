import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

export default function Modal({ title, busy = false, close, children, className = '' }) {
  const dialog = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    element.showModal();
    return () => { element.close(); document.body.style.overflow = overflow; };
  }, []);
  return createPortal(<dialog ref={dialog} className={`modal ${className}`} aria-labelledby={titleId} aria-busy={busy} onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <div className="row between modal-heading"><h2 id={titleId}>{title}</h2><button type="button" className="text" disabled={busy} onClick={close}>Fechar</button></div>
    {children}
  </dialog>, document.body);
}
