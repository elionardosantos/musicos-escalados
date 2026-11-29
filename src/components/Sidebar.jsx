import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export default function Sidebar({ tabs = [], activeTab, busy, select, close, account }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    element.showModal();
    return () => { element.close(); document.body.style.overflow = overflow; };
  }, []);

  return createPortal(<dialog ref={dialog} id="sections-menu" className="sidebar" aria-labelledby="sections-menu-title" onCancel={event => { event.preventDefault(); close(); }} onClick={event => {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
  }}>
    <div className="row between sidebar-heading"><h2 id="sections-menu-title">Menu</h2><button type="button" className="secondary" onClick={close} autoFocus aria-label="Fechar menu">Fechar ×</button></div>
    <nav className="sidebar-nav" aria-label="Seções">{tabs.map(tab => <button type="button" key={tab} disabled={busy} className={tab === activeTab ? 'active' : 'secondary'} aria-current={tab === activeTab ? 'page' : undefined} onClick={() => select(tab)}>{tab}</button>)}</nav>
    <div className="sidebar-account">{account}</div>
  </dialog>, document.body);
}
