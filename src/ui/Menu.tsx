import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export interface MenuItem {
  label: string;
  title?: string;
  disabled?: boolean;
  onSelect: () => void;
}

/**
 * Button with a small drop-down menu (Datei, Startansicht …). Closes on choice, Esc and
 * outside click; arrow keys move between the entries.
 */
export function Menu({
  label,
  items,
  className = 'btn',
  title,
  ariaLabel,
  align = 'end',
  direction = 'down',
}: {
  label: ReactNode;
  items: MenuItem[];
  className?: string;
  title?: string;
  ariaLabel?: string;
  align?: 'start' | 'end';
  direction?: 'down' | 'up';
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        rootRef.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const moveFocus = (step: number) => {
    const entries = [...(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const i = entries.indexOf(document.activeElement as HTMLElement);
    entries[(i + step + entries.length) % entries.length]?.focus();
  };

  return (
    <div className="menu" ref={rootRef}>
      <button
        type="button"
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel}
        title={title}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
      {open && (
        <div
          id={menuId}
          className={`menu__list menu__list--${align} menu__list--${direction}`}
          role="menu"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') moveFocus(1);
            else if (e.key === 'ArrowUp') moveFocus(-1);
            else return;
            e.preventDefault();
          }}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className="menu__item"
              disabled={item.disabled}
              title={item.title}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
