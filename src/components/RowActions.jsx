import { useEffect, useId, useRef, useState } from 'react';

export default function RowActions({ label, actions, disabled = false }) {
  const id = useId();
  const trigger = useRef(null);
  const menu = useRef(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const close = () => menu.current?.hidePopover();
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  function position(event) {
    const visible = event.newState === 'open';
    setOpen(visible);
    if (!visible) return;
    const rect = trigger.current.getBoundingClientRect();
    const element = menu.current;
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))}px`;
    element.style.top = `${rect.bottom + height + 8 <= window.innerHeight ? rect.bottom + 4 : Math.max(8, rect.top - height - 4)}px`;
  }

  return <>
    <button ref={trigger} type="button" className="secondary row-actions-trigger" popoverTarget={id} aria-label={`Ações de ${label}`} aria-expanded={open} disabled={disabled} title="Ações"><span aria-hidden="true">⋮</span></button>
    <div ref={menu} id={id} popover="auto" className="row-actions-menu" onToggle={position} aria-label={`Ações de ${label}`}>
      {actions.map(action => <button key={action.label} type="button" className={action.danger ? 'row-action-danger' : ''} disabled={disabled} onClick={() => { menu.current.hidePopover(); action.run(); }}>{action.label}</button>)}
    </div>
  </>;
}
