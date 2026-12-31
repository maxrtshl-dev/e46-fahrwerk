// Kontextmenü am Knopf, schließt bei Klick daneben oder Escape.
import { useEffect, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export function Menu({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => {
      if (!ref.current?.parentElement?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", key);
    ref.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("keydown", key);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div ref={ref} className="menu" role="menu" aria-label={label}>
      {children}
    </div>
  );
}

export function MenuItem({ icon, label, checked, onClick, danger }: { icon?: IconName; label: string; checked?: boolean; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" role={checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={checked} className={danger ? "is-danger" : undefined} onClick={onClick}>
      <span className="menu-check">{checked && <Icon name="haken" size={16} weight={2.4} />}</span>
      <span>{label}</span>
      {icon && <Icon name={icon} size={19} />}
    </button>
  );
}
