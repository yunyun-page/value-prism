import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';

export interface ModalDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onAfterClose?: () => void;
  readonly ariaLabel?: string;
  readonly ariaLabelledBy?: string;
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  readonly className?: string;
  readonly panelClassName?: string;
  readonly panelStyle?: CSSProperties;
  readonly children: ReactNode;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Reusable accessible modal dialog built on the native HTML `<dialog>` element.
 * Uses `showModal()` / `close()` for browser-managed top-layer stacking,
 * background inertness, and `Escape` dismissal via the native `cancel` event,
 * with `Tab`/`Shift+Tab` boundary wrapping so focus cycles cleanly inside the dialog.
 */
export function ModalDialog({
  open,
  onClose,
  onAfterClose,
  ariaLabel,
  ariaLabelledBy,
  initialFocusRef,
  className,
  panelClassName,
  panelStyle,
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      wasOpenRef.current = true;
      initialFocusRef?.current?.focus();
    } else {
      if (dialog.open) {
        dialog.close();
      }
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        onAfterClose?.();
      }
    }
  }, [open, initialFocusRef, onAfterClose]);

  const dialogClassName = className ? `vp-modal-dialog ${className}` : 'vp-modal-dialog';

  return (
    <dialog
      ref={dialogRef}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={dialogClassName}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Tab') return;
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.tabIndex >= 0 && !el.hasAttribute('hidden') && el.offsetParent !== null,
        );
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || !dialog.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialog.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      {open ? (
        <div className={panelClassName} style={panelStyle}>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
