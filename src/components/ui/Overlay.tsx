import { HelpCircle, XClose } from "@untitledui/icons";
import type { ReactNode } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { Tooltip, TooltipTrigger } from "@/components/base/tooltip/tooltip";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";
import { BackgroundPattern } from "@/components/shared-assets/background-patterns";
import { cn } from "@/lib/cn";
import { Button } from "./Button";

/**
 * Untitled UI React Aria SlideOver (`ModalOverlay` + `Modal` + `Dialog`)
 * with smooth backdrop fade + right-edge drawer slide transitions, focus trapping,
 * scroll locking, and Escape/backdrop dismissal.
 */
export function SlideOver({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  widthClass = "max-w-xl",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  widthClass?: string;
}) {
  return (
    <ModalOverlay
      isOpen={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      isDismissable
      className={({ isEntering, isExiting }) =>
        cn(
          "fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]",
          isEntering &&
            "animate-[fd-overlay-in_240ms_cubic-bezier(0.16,1,0.3,1)_both]",
          isExiting && "animate-[fd-overlay-out_180ms_ease-in_both]",
        )
      }
    >
      <Modal
        className={({ isEntering, isExiting }) =>
          cn(
            "relative z-10 flex h-full w-full flex-col border-l border-border bg-card text-card-foreground shadow-2xl outline-none will-change-transform",
            widthClass,
            isEntering &&
              "animate-[fd-drawer-in_280ms_cubic-bezier(0.16,1,0.3,1)_both]",
            isExiting && "animate-[fd-drawer-out_200ms_ease-in_both]",
          )
        }
      >
        <Dialog className="flex h-full flex-col outline-none">
          <div className="flex items-start justify-between gap-3 border-b border-border px-6 py-4">
            <div className="min-w-0">
              <Heading
                slot="title"
                className="text-base font-semibold text-foreground"
              >
                {title}
              </Heading>
              {description && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {description}
                </p>
              )}
            </div>
            <Button
              variant="ghost"
              size="xs"
              onClick={onClose}
              aria-label="Close"
              className="size-8 p-0"
            >
              <XClose className="size-4" />
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer && (
            <div className="flex items-center justify-between gap-3 border-t border-border bg-sidebar/80 px-6 py-4">
              {footer}
            </div>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

/**
 * Untitled UI React Aria centred modal (`ModalOverlay` + `Modal` + `Dialog`)
 * with the same overlay, focus trapping and Escape/backdrop dismissal as
 * `SlideOver`.
 */
export function ModalDialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  widthClass = "max-w-2xl",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  widthClass?: string;
}) {
  return (
    <ModalOverlay
      isOpen={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      isDismissable
      className={({ isEntering, isExiting }) =>
        cn(
          "fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4 backdrop-blur-[2px]",
          isEntering &&
            "animate-[fd-overlay-in_180ms_cubic-bezier(0.16,1,0.3,1)_both]",
          isExiting && "animate-[fd-overlay-out_140ms_ease-in_both]",
        )
      }
    >
      <Modal
        className={({ isEntering, isExiting }) =>
          cn(
            "flex max-h-[80vh] w-full flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl outline-none will-change-transform",
            widthClass,
            isEntering &&
              "animate-[fd-modal-in_200ms_cubic-bezier(0.16,1,0.3,1)_both]",
            isExiting && "animate-[fd-modal-out_140ms_ease-in_both]",
          )
        }
      >
        <Dialog className="flex min-h-0 flex-col outline-none">
          <div className="flex items-start justify-between gap-3 border-b border-border px-6 py-4">
            <div className="min-w-0">
              <Heading
                slot="title"
                className="text-base font-semibold text-foreground"
              >
                {title}
              </Heading>
              {description && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {description}
                </p>
              )}
            </div>
            <Button
              variant="ghost"
              size="xs"
              onClick={onClose}
              aria-label="Close"
              className="size-8 p-0"
            >
              <XClose className="size-4" />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {children}
          </div>
          {footer && (
            <div className="flex items-center justify-between gap-3 border-t border-border bg-sidebar/80 px-6 py-4">
              {footer}
            </div>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

/**
 * Subtle inline help-circle icon backed by official Untitled UI `Tooltip`
 * so dense explanations stay tucked into clean hover hints.
 */
export function InfoTooltip({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <Tooltip title={title} description={description} arrow delay={180}>
      <TooltipTrigger
        aria-label={title}
        className="inline-flex cursor-help items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <HelpCircle className="size-3.5" />
      </TooltipTrigger>
    </Tooltip>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="relative flex flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-border bg-background/40 px-6 py-12 text-center">
      <div className="relative mb-4 flex items-center justify-center">
        <BackgroundPattern
          pattern="circle"
          size="sm"
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-border-secondary opacity-60"
        />
        <FeaturedIcon
          theme="modern"
          color="gray"
          size="lg"
          icon={icon}
          className="relative z-10"
        />
      </div>
      <h4 className="relative z-10 text-sm font-semibold text-foreground">
        {title}
      </h4>
      <p className="relative z-10 mt-1 max-w-sm text-xs text-muted-foreground">
        {description}
      </p>
      {action && <div className="relative z-10 mt-4">{action}</div>}
    </div>
  );
}
